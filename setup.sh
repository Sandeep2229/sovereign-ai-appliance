#!/usr/bin/env bash
set -euo pipefail

MODEL_NAME="${SOVEREIGN_MODEL_NAME:-qwen2.5:7b-instruct}"
EMBED_MODEL="nomic-embed-text"

echo "Sovereign AI Appliance -- setup starting"

if ! command -v docker &> /dev/null; then
    echo "Docker is required but not installed. Install Docker Desktop first: https://www.docker.com/products/docker-desktop"
    exit 1
fi

echo "Building and starting containers..."
docker compose up -d --build

echo "Waiting for Ollama to be ready..."
for i in $(seq 1 30); do
    if docker exec sovereign-ollama ollama list &> /dev/null; then
        break
    fi
    sleep 2
done

echo "Pulling required models (first run only, this takes a few minutes)..."
docker exec sovereign-ollama ollama pull "$MODEL_NAME"
docker exec sovereign-ollama ollama pull "$EMBED_MODEL"

echo "Waiting for the appliance to become healthy..."
for i in $(seq 1 60); do
    if curl -sf http://localhost:8080/api/health > /dev/null 2>&1; then
        echo ""
        echo "=================================================="
        echo " Sovereign AI Appliance is ready"
        echo " Open http://localhost:8080 in your browser"
        echo "=================================================="
        exit 0
    fi
    sleep 2
done

echo "Timed out waiting for health check. Run 'docker compose logs' to debug."
exit 1
