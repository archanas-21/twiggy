# syntax=docker/dockerfile:1
# TWIGGY MCP server — official MCP SDK, Streamable HTTP at POST /mcp, Bearer auth.
# Build from the repository root:
#   docker build -f apps/mcp-server/Dockerfile -t twiggy-mcp .
FROM node:22-bookworm-slim

WORKDIR /app

RUN apt-get update -y \
  && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*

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
COPY apps/mcp-server ./apps/mcp-server
COPY scripts ./scripts
COPY data ./data

RUN npm run db:generate

ENV NODE_ENV=production
ENV MCP_PORT=4001
EXPOSE 4001

CMD ["npm", "run", "start", "-w", "@twiggy/mcp"]
