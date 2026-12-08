# App image: Next.js UI + adapter backend (backend lives in app/backend).
# All adapters default to local; set env vars (see .env.example) to switch.
# The app writes its JSON store, uploaded files and the daily-limit counter
# under /data, which is owned by the unprivileged runtime user.
FROM node:22-alpine AS deps
WORKDIR /app
COPY app/package.json app/package-lock.json ./
RUN npm ci

FROM node:22-alpine AS build
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY app/ ./
RUN npm run build

FROM node:22-alpine AS run
WORKDIR /app
ENV NODE_ENV=production \
    PORT=3000 \
    RAG_LOCAL_STORE=/data/store.json \
    RAG_LOCAL_FILES=/data/files \
    RAG_LIMITS_FILE=/data/limits.json \
    RAG_SAMPLES_DIR=/app/samples
COPY --from=build /app ./
RUN mkdir -p /data && chown -R node:node /data
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=25s \
  CMD wget -qO- "http://127.0.0.1:${PORT}/api/health" > /dev/null || exit 1
# Hosts that assign a port (Hugging Face Spaces uses 7860) pass PORT through.
CMD ["sh", "-c", "exec npx next start -H 0.0.0.0 -p ${PORT:-3000}"]
