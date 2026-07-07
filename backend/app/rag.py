"""
Answering logic for the appliance.

Primary strategy: if all uploaded documents together fit comfortably inside
the model's context window, give the model the ENTIRE text of every document,
reassembled in original order -- no chunk search, no fragments, no risk of a
number getting split away from its label in a table. This is the strategy
used for the vast majority of real-world documents (reports, policies,
resumes, contracts), and it eliminates the whole class of retrieval-boundary
failures found during testing.

Fallback strategy: for documents too large to fit in context, fall back to
similarity-search-based chunk retrieval. This is inherently less reliable for
cross-referencing facts split across a large document, and is a known,
documented limitation. See DECISIONS.md.
"""

from typing import AsyncGenerator

from app.config import settings
from app.documents import collection
from app.llm_client import llm_client
from app.models import Citation

# Chroma distance above this is treated as "almost certainly irrelevant" and
# dropped -- a loose safety net only used in the fallback (chunk retrieval)
# path. See DECISIONS.md.
MAX_RELEVANT_DISTANCE = 1.5  # cosine distance: 0=identical, 1=unrelated, 2=opposite

# Rough guardrail for the full-document strategy: ~4 chars per token, leaving
# headroom in a 32K context for the system prompt, the question, and the
# model's own answer.
MAX_FULL_CONTEXT_CHARS = 80000

SYSTEM_PROMPT = """You are a document assistant for a private, offline enterprise system.
You answer ONLY using facts found in the provided document excerpts below. Do not use any
outside knowledge and do not invent facts that are not in the excerpts.

The question may be phrased casually, using spoken-style references like "the guy," "this
person," "they," or vague time phrases like "recently" or "previous year." Use ordinary
reading comprehension to resolve these naturally to whoever or whatever the excerpts are
actually about -- do not treat casual phrasing itself as a reason to refuse.

If the excerpts contain tables or financial statements, read numbers carefully alongside
their row and column labels (e.g. year headers) before answering, and note that a fact may
appear as a specific number even if the question uses different wording for the same
concept (e.g. "total revenue" may appear in the source as "total revenue, support, and
gains").

Only respond with NOT_ANSWERABLE if the excerpts genuinely do not contain the factual
information needed to answer, not because the question was informally worded or used
different terminology.

If the excerpts do not contain enough information to answer, respond with exactly:
NOT_ANSWERABLE"""


async def _get_full_document_context() -> list[dict] | None:
    """
    Returns one "chunk" per uploaded document, containing its complete text
    reassembled in original chunk order, if the combined size fits within
    MAX_FULL_CONTEXT_CHARS. Returns None if there's nothing uploaded, or if
    the combined text is too large, signaling the caller to fall back to
    similarity-search retrieval instead.
    """
    all_docs = collection.get()
    if not all_docs["ids"]:
        return None

    by_document: dict[str, list[tuple[int, str]]] = {}
    for doc_text, metadata in zip(all_docs["documents"], all_docs["metadatas"]):
        idx = metadata.get("chunk_index", 0)
        by_document.setdefault(metadata["document_name"], []).append((idx, doc_text))

    combined = []
    total_chars = 0
    for name, pieces in by_document.items():
        ordered_text = "".join(text for _, text in sorted(pieces, key=lambda p: p[0]))
        combined.append({"text": ordered_text, "document_name": name, "distance": 0.0})
        total_chars += len(ordered_text)

    if total_chars > MAX_FULL_CONTEXT_CHARS:
        return None

    return combined


async def _retrieve(question: str) -> list[dict]:
    """Fallback: similarity-search-based chunk retrieval for documents too
    large to fit in the model's context all at once."""
    query_embedding = (
        await llm_client.client.embeddings(model="nomic-embed-text", prompt=question)
    )["embedding"]

    results = collection.query(
        query_embeddings=[query_embedding],
        n_results=settings.top_k_chunks,
    )

    if not results["ids"] or not results["ids"][0]:
        return []

    retrieved = []
    for doc_text, metadata, distance in zip(
        results["documents"][0], results["metadatas"][0], results["distances"][0]
    ):
        if distance <= MAX_RELEVANT_DISTANCE:
            retrieved.append(
                {
                    "text": doc_text,
                    "document_name": metadata["document_name"],
                    "distance": distance,
                }
            )
    return retrieved


def _build_prompt(question: str, chunks: list[dict]) -> str:
    context_blocks = "\n\n".join(
        f"[Excerpt from {c['document_name']}]\n{c['text']}" for c in chunks
    )
    return f"""Document excerpts:

{context_blocks}

Question: {question}

Answer using only the excerpts above."""


async def answer_question(question: str) -> AsyncGenerator[dict, None]:
    """
    Yields dicts of the shape {"type": "token", "content": str}
    or {"type": "final", "answer": str, "citations": [...], "answerable": bool}
    """
    chunks = await _get_full_document_context()
    if chunks is None:
        chunks = await _retrieve(question)

    if not chunks:
        yield {
            "type": "final",
            "answer": "I don't have enough information in the uploaded documents to answer that.",
            "citations": [],
            "answerable": False,
        }
        return

    prompt = _build_prompt(question, chunks)
    full_answer = ""

    async for token in llm_client.generate_stream(prompt, system=SYSTEM_PROMPT):
        full_answer += token
        yield {"type": "token", "content": token}

    stripped = full_answer.strip()
    if stripped == "NOT_ANSWERABLE" or stripped.startswith("NOT_ANSWERABLE"):
        yield {
            "type": "final",
            "answer": "I don't have enough information in the uploaded documents to answer that.",
            "citations": [],
            "answerable": False,
        }
        return

    citations = [
        Citation(document=c["document_name"], excerpt=c["text"][:300])
        for c in chunks
    ]

    yield {
        "type": "final",
        "answer": full_answer,
        "citations": [c.model_dump() for c in citations],
        "answerable": True,
    }
