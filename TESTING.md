# TESTING.md — Sovereign AI Appliance

## Priority 1 — Core Application

**Fresh clone → one command → working app**
Verified via `./setup.sh` from a clean state: builds the backend image, starts both containers, pulls both required models inside the container (fresh, even though already present on the host machine, since Docker containers do not share host Ollama state), and polls `/api/health` until it reports ready. Confirmed working end-to-end through the browser at http://localhost:8080 — Documents and Ask pages both functional, served entirely from the container.

**Model runs fully locally; swap possible via config alone**
Verified twice: once swapping qwen2.5:7b-instruct to llama3.1:8b and back, changing only `model_name` in `config.py`/`SOVEREIGN_MODEL_NAME`, no other code touched. Both swaps took effect immediately (confirmed via `/api/health`) and the app functioned with each model without further changes.

**Upload/list/delete works; bad files rejected cleanly**
Verified via the UI and direct curl calls: PDF and TXT upload succeed with correct metadata (id, name, size, chunk count, timestamp); list reflects uploads accurately; delete removes both the SQLite record and the associated Chroma vectors (confirmed via subsequent empty list). An AES-encrypted PDF initially failed with a clear, specific error (cryptography>=3.1 is required) rather than a silent failure or crash; fixed by adding the missing dependency, re-verified working after fix.

**Answers stream, with at least one real citation excerpt per answer**
Verified via the UI: token-by-token streaming visible in real time on the Ask page; citation cards appear below the answer with correct document names and excerpt text taken verbatim from the source, confirmed by direct comparison against the original document text.

**Unanswerable questions return answerable: false; UI shows it distinctly**
Verified multiple times, both against genuinely out-of-scope questions and against in-scope-but-ambiguously-phrased questions. The system consistently prefers refusal over fabrication — most rigorously demonstrated by a direct A/B comparison: the same document and question given to qwen2.5:7b-instruct correctly produced "I don't have enough information," while llama3.1:8b produced two fully fabricated, confidently-stated answers with invented note references. UI renders a visually distinct yellow "not answerable" state, separate from the normal grounded-answer state.

**Zero external calls at runtime**
Formally attested via attest.sh, run for real: operator manually disconnected Wi-Fi; script verified disconnection with a live external HTTP request (which failed as expected) before proceeding; full smoke suite (health check, document upload, ask, delete) then ran successfully against the live appliance with the host genuinely and verifiably offline. Result: 5/5 checks passed. Report archived at readiness-report.txt, timestamped 2026-07-07T16:01:50Z.

Additionally, chromadb's telemetry attempt (a known upstream behavior even with telemetry nominally disabled) was found and eliminated at the source via a monkeypatch, verified by the absence of any "Failed to send telemetry" log line after the fix — an example of verifying zero-egress at the library level, not just the application level.

**Data survives container restart**
Verified twice: once via a full process kill/restart of the native backend, and again implicitly across the multiple container rebuilds performed during dependency fixes (docker compose up -d --build) — uploaded documents and their chunk counts remained intact and queryable after each restart, confirming both the SQLite metadata store and the Chroma vector store persist correctly via their mounted volumes.

## Priority 2 — Zero-Egress Attestation

Covered above under "Zero external calls at runtime." Full detail in readiness-report.txt.

## RAG Quality — Additional Testing Beyond the Checklist

Two real documents were used for testing, deliberately chosen for different failure characteristics:

**Document A: a resume/CV (prose + light tabular data — education, work history).**
- Clean-phrased factual questions ("What companies has this person worked at?") succeeded: correct, cited, accurate.
- A question implying a single "overall GPA" was correctly refused, because the source document lists two separate GPAs (Master's: 3.7, Bachelor's: 3.5) with no combined figure; the system declined to fabricate an average rather than silently inventing one. Confirmed as correct behavior, not a bug, by rephrasing to "What are this person's GPA values?" which succeeded with both real numbers and citations.
- A casually-phrased question ("what is the guy's previous year experience") was refused. Root-caused via direct retrieval inspection: the correct chunk was retrieved, but ambiguous casual phrasing combined with a strict system prompt led to over-caution. Assessed as a minor, safe-direction limitation, not pursued further given limited time and its low relevance to the actual enterprise use case.

**Document B: a real 20-page audited nonprofit financial statement (Folds of Honor Foundation, FY2017), including consolidated statements of financial position, activities, functional expenses, cash flows, and notes.**
- Notes-section (prose) questions were answered correctly and accurately.
- A specific balance-sheet/statement-of-activities figure question ("What was total revenue, support, and gains in 2017?") initially failed under the original 800-character chunking (the figure was split across a chunk boundary, confirmed via direct chunk inspection). After increasing chunk size (800 to 1500) and overlap (150 to 400) and re-uploading, the same question succeeded with the exact correct figure ($25,805,247) and accurate citations.
- A cross-year comparison question ("How did total revenue, support, and gains change from 2016 to 2017?") still failed after the chunking fix; direct inspection showed one year's figure was retrieved intact but the other year's chunk was truncated before reaching its total. Motivated the architectural change to full-document-context (see DECISIONS.md).
- After implementing full-document-context: confirmed via direct inspection that the complete document (56,422 characters, well under the ~80,000-character budget) was being sent to the model, in correct original order, with the correct figure verifiably present in the exact text received. The model still failed to locate it, root-caused to a text-extraction artifact immediately adjacent to the correct figure (two unrelated table sections' text fused together with no separator). Documented as a known, understood limitation rather than left as an unexplained failure.
- The same test, run against llama3.1:8b instead, produced two fully fabricated numeric answers with invented citations — used as the deciding evidence to keep qwen2.5:7b-instruct as the production model rather than switch.

## Environment / Process Hygiene

Multiple backend processes (native uvicorn + fresh Docker container + a 36-hour-old orphaned Docker container) were found running simultaneously on overlapping ports during testing, causing uploads and diagnostic queries to silently hit different, disconnected data stores. Resolved by explicitly auditing running processes (ps aux | grep uvicorn, docker ps) before further debugging. Documented as a process to repeat whenever backend behavior seems inexplicable — verify there is exactly one backend running before assuming a code-level bug.

## Not Yet Tested

- Behavior under a large document that exceeds the full-context budget and must fall back to chunk retrieval
- Multiple simultaneous documents queried together
- Concurrent users / simultaneous requests
- Admin console, diagnostic bundle export, air-gapped update system (not yet built — see DECISIONS.md, Week 2 / Future Work)
