FROM python:3.12-slim

WORKDIR /app

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY app ./app
COPY static ./static

ENV SOVEREIGN_OLLAMA_HOST=http://ollama:11434
ENV SOVEREIGN_DATA_DIR=/data
ENV SOVEREIGN_UPLOADS_DIR=/data/uploads
ENV SOVEREIGN_CHROMA_DIR=/data/chroma

EXPOSE 8080

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8080"]
