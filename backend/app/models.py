from datetime import datetime
from typing import Optional
from pydantic import BaseModel, ConfigDict


class DocumentMeta(BaseModel):
    id: str
    name: str
    size_bytes: int
    uploaded_at: datetime
    chunk_count: int


class DocumentListResponse(BaseModel):
    documents: list[DocumentMeta]


class AskRequest(BaseModel):
    question: str


class Citation(BaseModel):
    document: str
    excerpt: str


class AskResponse(BaseModel):
    answer: str
    citations: list[Citation]
    answerable: bool


class HealthResponse(BaseModel):
    model_config = ConfigDict(protected_namespaces=())

    model_name: str
    model_loaded: bool
    document_count: int
    uptime_seconds: float
    disk_used_mb: float
    memory_used_mb: float
