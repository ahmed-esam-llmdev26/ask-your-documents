# Hugging Face Space wrapper.
# The Space repository holds this file and a README with `sdk: docker` and
# `app_port: 7860`. The build clones the project from GitHub, so a push to main
# is what changes the live demo.
FROM node:22-alpine
RUN apk add --no-cache git

ARG REPO=https://github.com/ahmed-esam-llmdev26/ask-your-documents.git
ARG REF=main

WORKDIR /src
RUN git clone --depth 1 --branch "$REF" "$REPO" . \
 && cd app && npm ci && npm run build && npm cache clean --force

FROM node:22-alpine AS run
WORKDIR /app
ENV NODE_ENV=production \
    PORT=7860 \
    RAG_LOCAL_STORE=/data/store.json \
    RAG_LOCAL_FILES=/data/files \
    RAG_LIMITS_FILE=/data/limits.json \
    RAG_SAMPLES_DIR=/app/samples \
    RATE_LIMIT_CHAT_PER_MIN=10 \
    DAILY_CHAT_CAP=250 \
    RATE_LIMIT_UPLOAD_PER_MIN=4 \
    DAILY_UPLOAD_CAP=30
COPY --from=0 /src/app ./
RUN mkdir -p /data && chown -R node:node /data
USER node
EXPOSE 7860
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s \
  CMD wget -qO- "http://127.0.0.1:${PORT}/api/health" > /dev/null || exit 1
CMD ["sh", "-c", "exec npx next start -H 0.0.0.0 -p ${PORT:-7860}"]
