# syntax=docker/dockerfile:1
# TWIGGY API — Fastify + Prisma (runs TypeScript directly through tsx, no separate build step).
# Build from the repository root:
#   docker build -f apps/api/Dockerfile -t twiggy-api .
FROM node:22-bookworm-slim

WORKDIR /app

# Prisma's query engine needs OpenSSL on Debian slim images.
RUN apt-get update -y \
  && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*

# Install dependencies first (workspace manifests only) so Docker layer caching works.
COPY package.json package-lock.json ./
COPY packages/config/package.json packages/config/
COPY packages/core/package.json packages/core/
COPY packages/database/package.json packages/database/
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
COPY apps/mcp-server/package.json apps/mcp-server/
COPY apps/genie/package.json apps/genie/
COPY apps/web/package.json apps/web/
RUN npm ci

COPY tsconfig.base.json ./
COPY packages ./packages
COPY apps/api ./apps/api
COPY scripts ./scripts
COPY data ./data

# Generates the Prisma client for the schema currently active in packages/database/prisma/schema.prisma.
RUN npm run db:generate

ENV NODE_ENV=production
ENV PORT=4000
EXPOSE 4000

CMD ["npm", "run", "start", "-w", "@twiggy/api"]
