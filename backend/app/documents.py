import os
os.environ["ANONYMIZED_TELEMETRY"] = "False"
os.environ["CHROMA_TELEMETRY_IMPL"] = "chromadb.telemetry.product.posthog.Posthog"

import shutil
import sqlite3
import uuid
from datetime import datetime
from pathlib import Path

import chromadb
from chromadb.telemetry.product.posthog import Posthog

# chromadb 0.5.20 attempts telemetry even with ANONYMIZED_TELEMETRY=False due to a
# known upstream bug. We disable it explicitly at the source so no network attempt
# is made at all, not just suppressed after failing. Verified in TESTING.md.
Posthog.capture = lambda *args, **kwargs: None
from fastapi import HTTPException, UploadFile
from pypdf import PdfReader

from app.config import settings
from app.llm_client import llm_client
from app.models import DocumentMeta

DB_PATH = settings.data_dir / "metadata.db"
chroma_client = chromadb.PersistentClient(
    path=str(settings.chroma_dir),
    settings=chromadb.Settings(anonymized_telemetry=False),
)
collection = chroma_client.get_or_create_collection(
    "documents", metadata={"hnsw:space": "cosine"}
)


def _init_db():
    conn = sqlite3.connect(DB_PATH)
    conn.execute("""
        CREATE TABLE IF NOT EXISTS documents (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            size_bytes INTEGER NOT NULL,
            uploaded_at TEXT NOT NULL,
            chunk_count INTEGER NOT NULL,
            file_path TEXT NOT NULL
        )
    """)
    conn.commit()
    conn.close()


_init_db()


def _extract_text(file_path: Path, extension: str) -> str:
    if extension == ".txt":
        return file_path.read_text(errors="ignore")
    elif extension == ".pdf":
        reader = PdfReader(str(file_path))
        return "\n".join(page.extract_text() or "" for page in reader.pages)
    raise ValueError(f"Unsupported extension: {extension}")


def _chunk_text(text: str, chunk_size: int, overlap: int) -> list[str]:
    chunks = []
    start = 0
    while start < len(text):
        end = start + chunk_size
        chunks.append(text[start:end])
        start += chunk_size - overlap
    return [c.strip() for c in chunks if c.strip()]


async def _embed(texts: list[str]) -> list[list[float]]:
    """Embeds text using the local nomic-embed-text model via Ollama. No internet call."""
    embeddings = []
    for text in texts:
        result = await llm_client.client.embeddings(
            model="nomic-embed-text", prompt=text
        )
        embeddings.append(result["embedding"])
    return embeddings


async def save_document(file: UploadFile) -> DocumentMeta:
    extension = Path(file.filename).suffix.lower()
    if extension not in settings.allowed_extensions:
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported file type '{extension}'. Allowed: {settings.allowed_extensions}",
        )

    contents = await file.read()
    size_mb = len(contents) / (1024 * 1024)
    if size_mb > settings.max_upload_mb:
        raise HTTPException(
            status_code=400,
            detail=f"File too large ({size_mb:.1f}MB). Max is {settings.max_upload_mb}MB.",
        )

    doc_id = str(uuid.uuid4())
    file_path = settings.uploads_dir / f"{doc_id}{extension}"
    file_path.write_bytes(contents)

    try:
        text = _extract_text(file_path, extension)
    except Exception as e:
        file_path.unlink(missing_ok=True)
        raise HTTPException(status_code=400, detail=f"Could not read file: {e}")

    if not text.strip():
        file_path.unlink(missing_ok=True)
        raise HTTPException(status_code=400, detail="No extractable text found in file.")

    chunks = _chunk_text(text, settings.chunk_size, settings.chunk_overlap)
    embeddings = await _embed(chunks)

    collection.add(
        ids=[f"{doc_id}_{i}" for i in range(len(chunks))],
        embeddings=embeddings,
        documents=chunks,
        metadatas=[
            {"document_id": doc_id, "document_name": file.filename, "chunk_index": i}
            for i in range(len(chunks))
        ],
    )

    uploaded_at = datetime.utcnow()
    conn = sqlite3.connect(DB_PATH)
    conn.execute(
        "INSERT INTO documents (id, name, size_bytes, uploaded_at, chunk_count, file_path) VALUES (?, ?, ?, ?, ?, ?)",
        (doc_id, file.filename, len(contents), uploaded_at.isoformat(), len(chunks), str(file_path)),
    )
    conn.commit()
    conn.close()

    return DocumentMeta(
        id=doc_id,
        name=file.filename,
        size_bytes=len(contents),
        uploaded_at=uploaded_at,
        chunk_count=len(chunks),
    )


def list_documents() -> list[DocumentMeta]:
    conn = sqlite3.connect(DB_PATH)
    rows = conn.execute(
        "SELECT id, name, size_bytes, uploaded_at, chunk_count FROM documents ORDER BY uploaded_at DESC"
    ).fetchall()
    conn.close()
    return [
        DocumentMeta(
            id=r[0], name=r[1], size_bytes=r[2],
            uploaded_at=datetime.fromisoformat(r[3]), chunk_count=r[4],
        )
        for r in rows
    ]


def delete_document(doc_id: str) -> bool:
    conn = sqlite3.connect(DB_PATH)
    row = conn.execute("SELECT file_path FROM documents WHERE id = ?", (doc_id,)).fetchone()
    if not row:
        conn.close()
        return False

    file_path = Path(row[0])
    file_path.unlink(missing_ok=True)

    existing = collection.get(where={"document_id": doc_id})
    if existing["ids"]:
        collection.delete(ids=existing["ids"])

    conn.execute("DELETE FROM documents WHERE id = ?", (doc_id,))
    conn.commit()
    conn.close()
    return True


def document_count() -> int:
    conn = sqlite3.connect(DB_PATH)
    count = conn.execute("SELECT COUNT(*) FROM documents").fetchone()[0]
    conn.close()
    return count
