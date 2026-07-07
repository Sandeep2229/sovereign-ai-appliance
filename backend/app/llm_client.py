"""
Single interface to the local LLM. Every other module calls into this file only.
To swap the model: change MODEL_NAME in config.py (or SOVEREIGN_MODEL_NAME env var).
To swap the entire backend (e.g. Ollama -> llama.cpp later): only this file changes.
"""

from typing import AsyncGenerator
import ollama

from app.config import settings


class LLMClient:
    def __init__(self):
        self.model_name = settings.model_name
        self.client = ollama.AsyncClient(host=settings.ollama_host)

    async def is_model_available(self) -> bool:
        """
        Confirms the model is usable by attempting a minimal real generation,
        rather than trusting /api/tags or /api/show. Both of those metadata
        endpoints were found to return stale/incomplete results against a live
        Ollama 0.31.1 server in testing -- /api/tags omitted models that
        /api/generate served correctly. A real generation call is the actual
        capability the appliance depends on, so it can't give a false negative
        the way the metadata endpoints did. See TESTING.md.
        """
        try:
            response = await self.client.chat(
                model=self.model_name,
                messages=[{"role": "user", "content": "hi"}],
                stream=False,
                options={"num_predict": 1},
            )
            return bool(response.get("message", {}).get("content") is not None)
        except Exception:
            return False

    async def generate_stream(
        self, prompt: str, system: str = ""
    ) -> AsyncGenerator[str, None]:
        """Streams response tokens as they're generated."""
        messages = []
        if system:
            messages.append({"role": "system", "content": system})
        messages.append({"role": "user", "content": prompt})

        async for chunk in await self.client.chat(
            model=self.model_name,
            messages=messages,
            stream=True,
        ):
            content = chunk.get("message", {}).get("content", "")
            if content:
                yield content

    async def generate(self, prompt: str, system: str = "") -> str:
        """Non-streaming variant, used internally where a full response is needed first."""
        full = ""
        async for token in self.generate_stream(prompt, system):
            full += token
        return full


llm_client = LLMClient()
