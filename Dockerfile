FROM python:3.11-slim

# System deps + Node.js 22 LTS
RUN apt-get update && apt-get install -y --no-install-recommends \
    curl ca-certificates gnupg build-essential \
    && curl -fsSL https://deb.nodesource.com/setup_22.x | bash - \
    && apt-get install -y --no-install-recommends nodejs \
    && rm -rf /var/lib/apt/lists/*

# Hugging Face Spaces expects a non-root user with UID 1000
RUN useradd -m -u 1000 user
WORKDIR /app

# Install Python deps (AIServices + InterviewService)
COPY deploy/requirements-docker.txt /app/deploy/requirements-docker.txt
RUN pip install --no-cache-dir -r /app/deploy/requirements-docker.txt \
    && python -m spacy download en_core_web_sm

# Pre-cache bge-small embedding model inside image for fast startup
ENV EMBEDDING_CACHE_DIR=/app/AIServices/backend/models
RUN mkdir -p /app/AIServices/backend/models \
    && python -c "from sentence_transformers import SentenceTransformer; SentenceTransformer('BAAI/bge-small-en-v1.5', cache_folder='/app/AIServices/backend/models')"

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
COPY deploy/start-hf.sh /app/deploy/start-hf.sh

RUN sed -i 's/\r$//' /app/deploy/start-hf.sh \
    && chmod +x /app/deploy/start-hf.sh \
    && mkdir -p /app/AIServices/backend/uploads /app/AIServices/data/index \
    && chown -R user:user /app

USER user
ENV HOME=/home/user \
    PATH="/home/user/.local/bin:${PATH}" \
    PORT=7860

EXPOSE 7860
CMD ["/app/deploy/start-hf.sh"]
