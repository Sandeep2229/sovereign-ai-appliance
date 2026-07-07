# Sovereign AI Appliance - Project Handoff / Continuation Brief

## What this project is

A private, offline, air-gapped enterprise AI appliance: upload PDFs/text documents, ask questions, get grounded answers with citations. Built for a take-home-style brief but now being taken further as a real product. Core requirement: zero external network calls at runtime, fully local model inference via Ollama.

Repo: https://github.com/Sandeep2229/sovereign-ai-appliance (pushed, working, one commit so far)

## Current architecture (fully working and tested)

**Backend:** FastAPI (Python 3.12), in backend/app/:
- config.py -- pydantic-settings config, model name swappable via SOVEREIGN_MODEL_NAME env var, currently qwen2.5:7b-instruct
- llm_client.py -- wraps Ollama client, is_model_available() confirms via real generation call (not metadata endpoints, which were found unreliable)
- documents.py -- PDF/TXT upload, chunking, embedding via nomic-embed-text (also through Ollama), ChromaDB storage, SQLite metadata
- rag.py -- answering logic. Uses _get_full_document_context() first (sends entire document to model if it fits ~80k chars), falls back to _retrieve() (chunk-based cosine similarity search) only for oversized documents
- main.py -- FastAPI routes (/api/documents, /api/ask with SSE streaming, /api/health), serves built frontend as static files for production, CORS configured for dev server + Tauri origins
- models.py -- pydantic request/response models

**Frontend:** React + Vite + Tailwind v4, in frontend/src/:
- pages/Documents.jsx -- upload/list/delete UI, glass/mesh-background styling
- pages/Ask.jsx -- question input, SSE streaming answer display, citation cards, framer-motion animations
- components/StatusBar.jsx -- polls /api/health, shows model + doc count
- components/ui/ -- Button, LiquidButton (glossy gradient CTA), mesh-background (paper-design shaders)

**Packaging:**
- docker-compose.yml + backend/Dockerfile + setup.sh -- working one-command Docker install (./setup.sh builds, starts Ollama + backend containers, pulls models, waits for health)
- attest.sh -- zero-egress attestation script (operator disconnects network, script verifies disconnection with a live external request, then runs upload/ask/delete smoke suite, writes readiness-report.txt). Successfully run for real tonight, 5/5 passed.
- README.md, DECISIONS.md, TESTING.md -- written, real, in the repo

**Native desktop app (Tauri) -- IN PROGRESS, this is the active work:**
- Located in sovereign-desktop/ (separate from main repo currently, not yet committed)
- Tauri v2 project scaffolded, src/index.html + src/main.js replaced with a splash screen that polls http://localhost:8080/api/health and redirects into the real app once healthy
- Backend compiled to a standalone executable via PyInstaller: backend/run_server.py is the entry point (imports from app.main import app directly -- critical gotcha: uvicorn's string form "app.main:app" is invisible to PyInstaller's static analysis and produces a broken build missing the whole app package)
- Build command that works:
  pyinstaller --name sovereign-backend --onefile --add-data "static:static" \
    --hidden-import uvicorn.logging --hidden-import uvicorn.loops --hidden-import uvicorn.loops.auto \
    --hidden-import uvicorn.protocols --hidden-import uvicorn.protocols.http --hidden-import uvicorn.protocols.http.auto \
    --hidden-import uvicorn.protocols.websockets --hidden-import uvicorn.protocols.websockets.auto \
    --hidden-import uvicorn.lifespan --hidden-import uvicorn.lifespan.on \
    --collect-all chromadb --collect-all onnxruntime --collect-all tokenizers \
    run_server.py
- Compiled binary copied to sovereign-desktop/src-tauri/binaries/sovereign-backend-aarch64-apple-darwin (Tauri sidecar naming convention: <name>-<rust-target-triple>)
- tauri.conf.json has "externalBin": ["binaries/sovereign-backend"] added under bundle
- src-tauri/Cargo.toml has tauri-plugin-shell = "2" added
- src-tauri/src/lib.rs spawns the sidecar in .setup() using app.shell().sidecar("sovereign-backend")
- src-tauri/capabilities/default.json has a shell:allow-execute permission added for the sidecar
- CORS in backend/app/main.py includes http://127.0.0.1:1430 (Tauri dev origin) and tauri://localhost (Tauri production origin)
- VERIFIED WORKING: npm run tauri dev opens a native window, the compiled backend sidecar launches automatically (no manual terminal step), splash screen detects health and redirects into the real Documents/Ask app running natively.

## Known bugs found and fixed (full detail in DECISIONS.md, do not re-debug these)

1. Python 3.14 incompatible with pydantic-core wheels -- pin venv to 3.12
2. chromadb telemetry attempts network calls even when disabled -- monkeypatched Posthog.capture to no-op
3. localhost resolved to a dead IPv6 endpoint on this machine, 127.0.0.1 worked -- Ollama host hardcoded to 127.0.0.1:11434
4. Ollama's /api/tags and /api/show unreliable/stale on this server version -- model availability checked via real generation call instead
5. Chroma's default distance metric is squared L2 not cosine -- explicitly set metadata={"hnsw:space": "cosine"}
6. Distance threshold was too strict as a hard gate -- loosened to a loose safety net (1.5), real answerability judgment left to the model's own NOT_ANSWERABLE instruction
7. cryptography package missing for AES-encrypted PDFs -- added to requirements.txt
8. Docker networking: containers must reference each other by service name (ollama), not 127.0.0.1
9. Multiple backend processes running simultaneously on overlapping ports caused confusing bugs -- always verify ps aux | grep uvicorn + docker ps show exactly one instance before debugging "weird" behavior
10. PyInstaller + uvicorn string-based app reference -- see above, import the app object directly

## Known unsolved limitation (documented, not a bug to "fix" blindly)

Dense multi-column financial tables can fail to answer even with the full document in context. Root-caused on a real audited financial statement: the correct figure was present and correctly labeled in the exact text sent to the model, but adjacent text had a PDF-extraction artifact (two table sections' text fused together with no separator, e.g. "Expens3,172,008"), which appears to reduce model confidence in that region and causes refusal rather than a wrong answer (the safe failure direction). Confirmed via a deliberate A/B test that qwen2.5:7b-instruct refuses safely here while llama3.1:8b fabricates confident wrong answers on the same input -- this is why Qwen was kept as the production model. Next real fix: table-aware/layout-aware PDF text extraction, not more prompt tuning.

## What's explicitly NOT done yet for the Tauri desktop app (the real remaining work)

1. Ollama is not bundled. The app currently only works because Ollama happens to already be installed and running on this development machine. On a fresh machine, there is no Ollama at all, and the app would fail. This needs the same sidecar treatment we just did for the backend -- bundle Ollama's actual binary and spawn it the same way.
2. Model weights are not bundled or auto-downloaded. Even with Ollama bundled, qwen2.5:7b-instruct and nomic-embed-text need to either ship inside the app package or be pulled automatically on first launch (which needs internet for that one-time step).
3. No code signing/notarization. Unsigned apps trigger a Gatekeeper warning on macOS. Workaround that IS acceptable for now: right-click the app -> "Open" (not double-click) -> confirm in the dialog. This only needs to be done once per machine. Real code signing requires an Apple Developer account ($99/year, not instant to set up) -- treat as future work, not tonight's blocker.
4. Data directory path is currently a relative dev-time path; needs to point to a proper OS application-support directory for a real distributed app.
5. The sovereign-desktop/ Tauri project has not yet been committed to git.

## Immediate next steps, in priority order

1. Bundle Ollama as a second sidecar binary, spawned the same way as the backend
2. Handle model weight distribution (bundle vs. first-run download -- first-run download is more realistic for tonight given app size constraints)
3. Fix the data directory path for production use (e.g., Tauri's app_data_dir() API)
4. Build the actual .dmg via npm run tauri build (not just tauri dev) and test opening it via right-click -> Open on a machine without the dev environment
5. Commit sovereign-desktop/ to the git repo (add a .gitignore for node_modules/, src-tauri/target/, and the large binary in src-tauri/binaries/ if it shouldn't be tracked directly)
6. Once basic Tauri distribution works, revisit Priority 3 (admin console) and Priority 4 (air-gapped update system) from the original take-home brief, which have not been started

## Working style notes for continuing this

- User prefers being given exact terminal commands to run and reporting back output, rather than doing things themselves
- Verify claims with real command output before declaring something fixed -- this session repeatedly caught real bugs by insisting on evidence rather than assumption
- Always check ps aux | grep uvicorn and docker ps first if behavior seems inexplicable -- this exact confusion happened multiple times tonight
