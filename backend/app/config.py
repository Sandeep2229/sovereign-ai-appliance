from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="SOVEREIGN_", protected_namespaces=())

    # Model config — change model_name to swap models, nothing else in the code changes
    model_name: str = "qwen2.5:7b-instruct"
    ollama_host: str = "http://127.0.0.1:11434"

    # Storage
    data_dir: Path = Path("../data")
    uploads_dir: Path = Path("../data/uploads")
    chroma_dir: Path = Path("../data/chroma")

    # Limits
    max_upload_mb: int = 10
    allowed_extensions: tuple = (".pdf", ".txt")

    # Chunking
    chunk_size: int = 1500
    chunk_overlap: int = 400
    top_k_chunks: int = 4


settings = Settings()
settings.uploads_dir.mkdir(parents=True, exist_ok=True)
settings.chroma_dir.mkdir(parents=True, exist_ok=True)
