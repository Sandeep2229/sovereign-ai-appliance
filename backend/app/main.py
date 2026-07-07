import os
import time
from pathlib import Path

from fastapi import FastAPI, File, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, FileResponse
from fastapi.staticfiles import StaticFiles

import json
from fastapi.responses import StreamingResponse

from app.config import settings
from app.models import AskRequest, DocumentListResponse, HealthResponse
from app.documents import save_document, list_documents, delete_document, document_count
from app.llm_client import llm_client
from app.rag import answer_question

app = FastAPI(title="Sovereign AI Appliance")

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://localhost:8080",
        "http://127.0.0.1:1430",
        "tauri://localhost",
    ],
    allow_methods=["*"],
    allow_headers=["*"],
)

STATIC_DIR = Path(__file__).parent.parent / "static"

START_TIME = time.time()


@app.post("/api/documents")
async def upload_document(file: UploadFile = File(...)):
    doc = await save_document(file)
    return doc


@app.get("/api/documents", response_model=DocumentListResponse)
async def get_documents():
    return DocumentListResponse(documents=list_documents())


@app.delete("/api/documents/{doc_id}")
async def remove_document(doc_id: str):
    deleted = delete_document(doc_id)
    if not deleted:
        return JSONResponse(status_code=404, content={"detail": "Document not found"})
    return {"deleted": True, "id": doc_id}


@app.post("/api/ask")
async def ask_question(request: AskRequest):
    async def event_stream():
        async for event in answer_question(request.question):
            yield f"data: {json.dumps(event)}\n\n"

    return StreamingResponse(event_stream(), media_type="text/event-stream")


@app.get("/api/health", response_model=HealthResponse)
async def health():
    import shutil

    model_loaded = await llm_client.is_model_available()
    disk = shutil.disk_usage(settings.data_dir)

    return HealthResponse(
        model_name=settings.model_name,
        model_loaded=model_loaded,
        document_count=document_count(),
        uptime_seconds=time.time() - START_TIME,
        disk_used_mb=(disk.used) / (1024 * 1024),
        memory_used_mb=0.0,  # placeholder, wired properly in the admin console step
    )


if STATIC_DIR.exists():
    app.mount("/assets", StaticFiles(directory=STATIC_DIR / "assets"), name="assets")

    @app.get("/{full_path:path}")
    async def serve_frontend(full_path: str):
        """
        Serves the built React app for any route not matched by an API
        endpoint above. This makes the backend the single entry point for
        the whole appliance -- one process, one port, one URL -- rather
        than requiring a separate frontend dev server in production.
        """
        index_path = STATIC_DIR / "index.html"
        return FileResponse(index_path)
