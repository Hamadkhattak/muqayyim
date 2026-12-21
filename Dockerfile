FROM python:3.11-slim

# System deps + Node.js 22 LTS
RUN apt-get update && apt-get install -y --no-install-recommends \
    curl ca-certificates gnupg build-essential \
    && curl -fsSL https://deb.nodesource.com/setup_22.x | bash - \
    && apt-get install -y --no-install-recommends nodejs \
    && rm -rf /var/lib/apt/lists/*

# Non-root user
RUN useradd -m -u 1000 user
WORKDIR /app

# Install lightweight Python deps (AIServices + InterviewService; fastembed ONNX instead of PyTorch)
COPY deploy/requirements-docker.txt /app/deploy/requirements-docker.txt
RUN pip install --no-cache-dir -r /app/deploy/requirements-docker.txt \
    && python -m spacy download en_core_web_sm

# Pre-cache bge-small ONNX embedding model inside image for fast, low-RAM startup
ENV EMBEDDING_CACHE_DIR=/app/AIServices/backend/models \
    EMBEDDING_BACKEND=fastembed \
    MALLOC_ARENA_MAX=2 \
    OMP_NUM_THREADS=1 \
    OPENBLAS_NUM_THREADS=1
RUN mkdir -p /app/AIServices/backend/models \
    && python -c "from fastembed import TextEmbedding; list(TextEmbedding('BAAI/bge-small-en-v1.5', cache_dir='/app/AIServices/backend/models', threads=1).embed(['warmup']))"

# Install Node.js production deps for API Gateway & CoreServices
COPY ["API Gateway/package.json", "API Gateway/package-lock.json", "/app/API Gateway/"]
COPY ["CoreServices/package.json", "CoreServices/package-lock.json", "/app/CoreServices/"]
RUN cd "/app/API Gateway" && npm ci --omit=dev \
    && cd /app/CoreServices && npm ci --omit=dev

# Copy all 4 backend microservices & startup supervisor
COPY ["API Gateway", "/app/API Gateway"]
COPY CoreServices /app/CoreServices
COPY AIServices /app/AIServices
COPY InterviewService /app/InterviewService
COPY deploy/start.sh /app/deploy/start.sh

RUN sed -i 's/\r$//' /app/deploy/start.sh \
    && chmod +x /app/deploy/start.sh \
    && mkdir -p /app/AIServices/backend/uploads /app/AIServices/data/index \
    && chown -R user:user /app

USER user
ENV HOME=/home/user \
    PATH="/home/user/.local/bin:${PATH}" \
    PORT=10000

EXPOSE 10000
CMD ["/app/deploy/start.sh"]
