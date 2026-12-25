# Sovereign AI Appliance

A private, offline, air-gapped AI assistant for enterprise documents. Upload PDFs or text files, ask questions, and get grounded answers with citations, all running entirely on your own machine or network. No external API calls, no telemetry, no data leaves the appliance.

## Review the offline workflow

Follow the [design decisions](DECISIONS.md), [test procedure](TESTING.md) and [offline checks](attest.sh). After setup, open http://localhost:8080, upload a sample document and compare a cited answer with its source. Repeat with networking disabled.

## Prerequisites

- Docker Desktop (or Docker Engine + Docker Compose on Linux), version 20.10 or later
- At least 16GB of RAM available to Docker
- At least 10GB of free disk space (for model weights and document storage)
- No internet connection required after initial setup, though the first run needs internet access once to download the model weights

## Install

From a fresh clone of this repository:

```bash
git clone https://github.com/Sandeep2229/sovereign-ai-appliance.git
cd sovereign-ai-appliance
./setup.sh
```

This single command:
1. Builds the backend container image
2. Starts the backend and the local Ollama model server
3. Downloads the required model weights into the Ollama container (several GB, first run only)
4. Waits for the appliance to report healthy
5. Prints the URL to open once ready

Once complete, open **http://localhost:8080** in your browser. No further setup is required.

## Verify

To confirm the appliance is running correctly:

```bash
curl http://localhost:8080/api/health
```

A healthy response looks like:

```json
{"model_name":"qwen2.5:7b-instruct","model_loaded":true,"document_count":0,"uptime_seconds":123.4,"disk_used_mb":..., "memory_used_mb":0.0}
```

`model_loaded: true` confirms the language model is ready to answer questions.

### Verifying zero external network access

Run the included attestation script to formally verify the appliance operates correctly with no internet connection:

```bash
./attest.sh
```

Follow the on-screen prompt to disconnect your network (turn off Wi-Fi or unplug Ethernet), then press Enter. The script verifies the disconnection is real, runs a full smoke test (upload, ask, delete) against the live appliance, and writes a timestamped `readiness-report.txt` that a security team can review.

## Update

To update to a new version once available:

```bash
git pull
docker compose up -d --build
```

This rebuilds only the backend image; your uploaded documents and settings (stored in a separate Docker volume) are preserved across the update.

### Rollback

If an update causes a problem, roll back to the previous version with standard git and Docker commands:

```bash
git log --oneline           # find the previous commit hash
git checkout <previous-commit-hash>
docker compose up -d --build
```

Your data volumes are unaffected by rolling back the application code.

## Troubleshooting

**`docker: command not found`**
Install Docker Desktop from https://www.docker.com/products/docker-desktop and ensure it's running before running `./setup.sh`.

**Setup hangs at "Waiting for the appliance to become healthy"**
Check container logs for errors:
```bash
docker compose logs app
docker compose logs ollama
```

**Model pull fails or times out**
The first run needs internet access to download model weights (several GB). Ensure the machine has an internet connection during initial setup only; it can be fully disconnected afterward. Retry with:
```bash
docker exec sovereign-ollama ollama pull qwen2.5:7b-instruct
docker exec sovereign-ollama ollama pull nomic-embed-text
```

**Upload fails with a "cryptography" error**
Some PDFs (particularly those with security/permissions settings applied by professional PDF tools) require the `cryptography` Python package to read. This is already included in the Docker image; if you see this error running the backend natively rather than in Docker, run `pip install cryptography` inside the backend's virtual environment.

**Port 8080 already in use**
Another process is using port 8080. Check what's running with `lsof -i :8080` (Mac/Linux) and stop it, or change the port mapping in `docker-compose.yml`.

**Multiple containers or processes running simultaneously causing confusing behavior**
Verify only one instance of the appliance is running before troubleshooting further:
```bash
docker ps
ps aux | grep uvicorn
```
Stop any duplicates with `docker compose down` and/or killing the extra process, then restart cleanly.

## Architecture

- **Backend**: FastAPI (Python), serving both the REST API and the built frontend
- **Model serving**: Ollama, running a local open-weights language model (`qwen2.5:7b-instruct` by default, swappable via config) and a local embedding model (`nomic-embed-text`)
- **Vector storage**: ChromaDB, embedded in-process
- **Metadata storage**: SQLite
- **Frontend**: React, built to static files and served by the backend

See `DECISIONS.md` for detailed architecture reasoning and known limitations, and `TESTING.md` for how each requirement was verified.

## Data & Privacy

All document content, embeddings, and conversation data stay on this machine (or your private network, if self-hosted elsewhere). No document content, questions, or answers are ever sent to any external service. This is verifiable via the included `attest.sh` script.

## Architecture at a glance

```mermaid
flowchart TD
    A["Ingest local documents"] --> B["Retrieve relevant passages"] --> C["Generate cited answers locally"]
```
