# Stage 1: Cached dependency layer (only rebuilds when package*.json changes)
FROM node:24-slim AS deps
WORKDIR /app

COPY package*.json ./
RUN npm ci

# Stage 2: Typecheck + compile (tsc) and run unit tests (avoids duplicate tsc pass)
FROM deps AS builder

COPY tsconfig.json ./
COPY src ./src
COPY tests ./tests
RUN npm run build && npm test

# Stage 3: Minimal Production Runtime
FROM node:24-slim AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV PORT=8080

COPY package*.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY --from=builder /app/dist ./dist

# Run as non-root user for Cloud Run security hardening
USER node
EXPOSE 8080

CMD ["node", "dist/index.js"]
