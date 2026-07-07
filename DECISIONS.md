# DECISIONS.md — Sovereign AI Appliance

## Model & Stack Choices

**LLM: qwen2.5:7b-instruct** (swappable via `SOVEREIGN_MODEL_NAME` / `config.py`)
Chosen over llama3.1:8b after a direct, deliberate A/B test late in development (see TESTING.md). On the exact same document, exact same question, exact same full-context pipeline: Qwen correctly said "I don't have enough information," while Llama fabricated two confident, detailed, fully incorrect answers — including inventing note titles and numbers that do not exist anywhere in the source document. For a product whose entire value proposition is "grounded, never invents facts," this was decisive. A model that refuses when unsure is strictly safer than one that guesses convincingly, even if the refusing model is occasionally over-cautious.

**Embeddings: nomic-embed-text**, served locally through the same Ollama instance as the LLM. No external embedding API, no internet call, consistent with the zero-egress requirement.

**Vector store: ChromaDB**, embedded in-process (not a separate service). Simpler deployment, one fewer moving part, still fully local.

**Backend: FastAPI.** Serves both the JSON API and the built React frontend from a single process/port in production (see Packaging below), so the whole appliance is one URL.

**Frontend: React + Vite + Tailwind v4**, built to static files and served by the backend in production; runs as a separate dev server (port 5173) during development only.

## Answering Strategy: Full-Document-Context First, Retrieval as Fallback

Originally built as pure chunk-based similarity search (split document into ~800-char pieces, embed each, retrieve top-k by cosine distance). This works, but has a structural weakness: a fact can get split across a chunk boundary — the label lands in one chunk, the number in the next — and neither chunk alone answers the question, even though retrieval "worked" in the sense of finding relevant text.

Fixed by adding `_get_full_document_context()` in `rag.py`: if all uploaded documents together fit within ~80,000 characters (a rough token budget leaving headroom in Qwen's 32K context), the model receives the *entire* document, reassembled in original chunk order (via a stored `chunk_index` field added to each chunk's metadata), instead of a handful of retrieved fragments. This eliminates the entire class of chunk-boundary failures for any document that fits — which is the large majority of real-world business documents (policies, contracts, resumes, single reports).

Falls back to similarity-search retrieval (`_retrieve()`) only for documents too large to fit in context. That fallback path is inherently less reliable for cross-referencing facts spread across a very large document — a known, accepted limitation, not yet solved.

## Bugs Found and Fixed Tonight (in chronological order)

1. **Python 3.14 incompatibility.** `pydantic-core` and other native-extension packages had no prebuilt wheels for Python 3.14 (very new at time of writing) and failed compiling from source. Fixed by pinning the venv to Python 3.12.

2. **chromadb telemetry attempted network calls even with `ANONYMIZED_TELEMETRY=False`**, a known upstream bug in chromadb 0.5.20's PostHog integration. Fixed by monkeypatching `Posthog.capture` to a no-op directly at import time in `documents.py`, so no network attempt is made at all, not merely suppressed after failing. Verified by absence of any "Failed to send telemetry" log line.

3. **Ollama unreachable via `localhost`, reachable via `127.0.0.1`.** On this machine, `localhost` resolved to `::1` (IPv6) first, and something on that address (not the real Ollama server) returned 404 "model not found" for every request, while `127.0.0.1` (IPv4) reached the actual, correctly-configured Ollama server. Root-caused via `curl -v` showing the actual connected address, confirmed by forcing `-4`. Fixed by hardcoding `ollama_host` to `http://127.0.0.1:11434` explicitly rather than relying on `localhost` resolution.

4. **Ollama's `/api/tags` and `/api/show` metadata endpoints returned stale/incomplete results** against a live 0.31.1 server — omitting a model that `/api/generate` served correctly moments later. Fixed `is_model_available()` to confirm readiness via a minimal real generation call instead of trusting metadata endpoints.

5. **Chroma's default distance metric is squared L2, not cosine** — for `nomic-embed-text`'s embeddings this produced raw distance values in the hundreds even for a perfect match, making our first threshold (`1.0`) meaningless. Fixed by explicitly configuring the collection with `metadata={"hnsw:space": "cosine"}` and re-deriving a sane threshold from real, observed distances (~0.4–0.5 for genuine matches).

6. **Retrieval threshold too strict, acting as a hard gate before the model ever saw the question.** A purely mechanical distance cutoff (0.6) could veto a question the model would have answered correctly, including casual/spoken phrasing that embeds slightly further from the source text than clean written language. Loosened to a permissive safety net (1.5) and moved the real answerability judgment to the model itself, via the `NOT_ANSWERABLE` instruction in the system prompt.

7. **`cryptography` package missing** for reading AES-encrypted-permissions PDFs (common output from professional PDF-generation tools, e.g. CPA firm software). `pypdf` requires it but it wasn't in `requirements.txt`. Added to both native venv and Docker image.

8. **Docker networking: `SOVEREIGN_OLLAMA_HOST` must point to the Docker service name (`ollama`), not `127.0.0.1`,** since containers on the same Docker network resolve each other by service name, not localhost. Set via `docker-compose.yml` environment override.

9. **Multiple backend processes running simultaneously on overlapping ports** (native uvicorn, a fresh Docker container, and a 36-hour-old orphaned Docker container) caused confusing, inconsistent behavior — uploads going to one process, diagnostic queries hitting another. Resolved by explicitly stopping all but one process before further testing. Lesson: always verify exactly one backend is running (`ps aux | grep uvicorn`, `docker ps`) before diagnosing "weird" behavior.

## Known Limitations (Honest, As of Tonight)

- **Dense multi-column financial tables can fail even with the full document in context.** Root-caused on a real audited financial statement (Folds of Honor Foundation, FY2017): the correct figure ("Total revenue, support, and gains — $25,805,247") was present, correctly labeled, in the exact text sent to the model — but immediately adjacent text had a PDF-extraction artifact (two unrelated table sections' text fused together with no separator, e.g. "Expens3,172,008"), which appears to reduce the model's confidence in that region of text, causing it to decline rather than answer. This is a text-extraction quality issue, not a retrieval or context-size issue. Not yet fixed. Next step: a table-aware or layout-aware extraction/cleanup pass for PDFs, inserting clear row/section separators before handing text to the model.
- **Multi-document or multi-year comparison questions are not yet reliably verified.** The full-context strategy should help significantly (both years' data now typically arrives in one prompt instead of split across separate retrieved chunks), but this has only been tested against one real financial document tonight, not a representative sample.
- **Casual/colloquial phrasing occasionally causes safe over-refusal** rather than an unsafe guess — e.g., "what's the guy's previous year experience" failed to resolve "the guy" confidently, while "what companies has this person worked at" succeeded. This is the safe failure direction (refuse rather than guess), and not further tuned tonight, since it's a minor UX rough edge rather than a correctness risk.
- **Browser-based voice dictation was implemented, then deliberately removed.** The Web Speech API in Chrome streams audio to Google's servers for transcription — it is not on-device — which directly conflicts with the appliance's zero-egress requirement. A future on-device speech-to-text (e.g. local Whisper via Ollama) would be a legitimate way to reintroduce this feature; browser-native dictation is not.
- **Docker on macOS runs without GPU acceleration** (Docker Desktop's Linux VM has no Metal passthrough), so the containerized version is meaningfully slower than running the backend natively on the same Mac. This is a Mac-specific limitation; a Linux server deployment with proper GPU passthrough (--gpus all) would not have this problem. Worth noting explicitly to any evaluator testing the Docker path on a Mac.

## Packaging

`docker-compose.yml` defines two services: `ollama` (official image, named volume for model storage) and `app` (this repo's backend, built from `backend/Dockerfile`, serving the built frontend as static files). `setup.sh` wraps `docker compose up -d --build`, waits for Ollama, pulls the required models inside the container, and polls `/api/health` until ready — the entire "one-click" install path from a fresh clone.

## Attestation

`attest.sh` requires the operator to manually disconnect all network interfaces, then verifies disconnection with a real external request (rather than trusting the operator remembered), before running a smoke suite (health check, upload, ask, delete) against the live appliance and writing a timestamped, versioned `readiness-report.txt`. Successfully run once tonight: 5/5 checks passed with the host fully and verifiably disconnected from the network.

## Week 2 / Future Work

- Table-aware PDF text extraction/cleanup to fix the financial-table limitation above
- Broader test coverage across multiple real financial/report documents, not just one
- Admin console (Priority 3): health metrics, error log, diagnostic bundle export
- Air-gapped update system (Priority 4): signed bundles, checksum verification, automatic rollback on failed health check
- Native .dmg/.exe installer (bundling Ollama binary + model weights + compiled backend) for genuinely non-technical, no-terminal, no-Docker installation
- On-device speech-to-text as a zero-egress-compliant replacement for the removed browser dictation feature

## Native Desktop App Progress (Tauri)

Built and verified a working Tauri v2 desktop shell:
- Compiled the FastAPI backend into a standalone executable via PyInstaller (`backend/run_server.py`, built with `--onefile --collect-all chromadb --collect-all onnxruntime --collect-all tokenizers`). Key gotcha: uvicorn's string-based app reference (`"app.main:app"`) is invisible to PyInstaller's static analysis and silently produces a broken build missing the entire app package; fixed by importing the app object directly instead.
- Wired the compiled binary into Tauri as a sidecar process (`tauri-plugin-shell`, `externalBin` in `tauri.conf.json`, spawned in `src-tauri/src/lib.rs`), so the backend starts automatically when the native window opens -- no manual terminal step required.
- Fixed a CORS rejection between Tauri's webview origin (`http://127.0.0.1:1430` in dev, `tauri://localhost` in production) and the backend's allowed-origins list.
- Verified end-to-end: double-clicking/launching the Tauri app opens a native window, the backend sidecar starts automatically, and the real Documents/Ask app loads and functions inside the native window.

**Not yet done, required before distributing to another machine:**
- Ollama itself is not bundled or auto-started by the app; it currently relies on Ollama already being installed and running on the host machine.
- Model weights are not bundled or auto-downloaded.
- No code signing/notarization; Gatekeeper will block the app on any Mac other than the one it was built on.
- Data directory paths need a proper production location (e.g. Application Support) rather than the development-time relative path.

## Native Desktop App: Ollama Bundling Resolved

Completed the remaining gap from the earlier native-app entry: bundled Ollama itself as a second Tauri sidecar, alongside the compiled backend.

Key findings while getting this working:
- Ollama's own binary (`/opt/homebrew/bin/ollama`) is genuinely self-contained in terms of dynamically linked libraries (verified via `otool -L`; everything resolves to standard Apple system frameworks, no Homebrew-specific paths) -- but it is NOT self-contained in terms of companion binaries. It shells out at runtime to a separate `llama-server` binary (and `llama-quantize`, and a `mlx_metal_v3` folder of Metal shader resources) that Homebrew installs alongside it at `Cellar/ollama/<version>/libexec/lib/ollama/`, not at the top-level `bin/` path. Missing these caused Ollama to start and accept requests, but fail with "llama-server binary not found" the moment any actual inference was attempted -- a failure that only surfaces on first real use, not at startup, which made it easy to miss initially.
- Copied the entire `lib/ollama/` directory (not just `llama-server`) into the sidecar bundle, preserving the exact relative path Ollama's own binary searches for (`lib/ollama/llama-server` relative to wherever `ollama` itself is running from).
- Tauri's `tauri dev` runs sidecar binaries from `src-tauri/target/debug/`, not from `src-tauri/binaries/` (`binaries/` is only consulted for the final bundled app via `externalBin`). Support files need to exist in both locations during development; `externalBin` handles this automatically for production builds.
- Verified working end-to-end after the fix: on a full fresh launch, the app automatically starts Ollama and the compiled backend as sidecars, pulls both required models from the internet on first run only, and serves a fully functional native RAG application with correct answers and citations, all without any manual terminal step.

Remaining, honestly stated, before this should be sent to another machine:
- Only tested on the development machine so far; a genuinely fresh machine could surface an as-yet-undiscovered missing dependency.
- The app is unsigned. macOS Gatekeeper will block a normal double-click on any Mac other than the one it was built on. Workaround: right-click the app -> Open -> Open, once, after which normal double-clicks work. This needs to be communicated explicitly to anyone receiving the app.
- First launch requires internet access to pull ~5GB of model weights; this is the one point at which the "zero-egress" property does not yet hold for the native app specifically (the Docker-packaged version pulls models at build/setup time instead, which is a meaningful difference worth being clear about).
