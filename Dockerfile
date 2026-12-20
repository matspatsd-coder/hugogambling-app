# Stage 1: Build Vite React/TypeScript frontend
FROM node:20-alpine AS builder

WORKDIR /app

ARG ASSETS_ARCHIVE_URL="https://huggingface.co/Ma0tex/hugogambling-app/resolve/main/public-assets.tar.gz"

COPY package*.json ./
RUN npm ci

COPY index.html tsconfig.json vite.config.ts ./
COPY src ./src

# Fetch pre-bundled static assets archive over HTTPS via low-RAM streaming (no git-lfs needed!)
RUN mkdir -p /app/public \
  && node -e "const fs=require('node:fs'),{Readable}=require('node:stream'),{pipeline}=require('node:stream/promises');(async()=>{const r=await fetch(process.env.ASSETS_ARCHIVE_URL||'${ASSETS_ARCHIVE_URL}');if(!r.ok)throw new Error('HTTP '+r.status);await pipeline(Readable.fromWeb(r.body),fs.createWriteStream('/tmp/public-assets.tar.gz'));})()" \
  && tar -xzf /tmp/public-assets.tar.gz -C /app/public \
  && rm -f /tmp/public-assets.tar.gz

RUN npm run build

# Stage 2: Minimal hardened production runtime (non-root uid 1000)
FROM node:20-alpine AS runtime

WORKDIR /app

ENV NODE_ENV=production
ENV PORT=10000

COPY package*.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY --from=builder /app/dist ./dist
COPY --from=builder /app/public ./public
COPY server ./server

# Ensure clean writable encrypted data dir owned by non-root `node` user
RUN rm -rf /app/server/data && mkdir -p /app/server/data && chown -R node:node /app

USER node

EXPOSE 10000

HEALTHCHECK --interval=30s --timeout=5s --start-period=25s --retries=3 \
  CMD node -e "const p=process.env.PORT||10000;fetch('http://127.0.0.1:'+p+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "server/index.js"]
