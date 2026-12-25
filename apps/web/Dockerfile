# syntax=docker/dockerfile:1
# TWIGGY web app — Next.js 16 standalone output.
# NEXT_PUBLIC_* values are baked in at build time, so pass the PUBLIC URLs of your deployed API/Genie:
#   docker build -f apps/web/Dockerfile \
#     --build-arg NEXT_PUBLIC_API_URL=https://twiggy-api.onrender.com \
#     --build-arg NEXT_PUBLIC_GENIE_URL=https://twiggy-genie.onrender.com \
#     -t twiggy-web .
FROM node:22-bookworm-slim AS builder

WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

COPY . .
RUN npm ci

ARG NEXT_PUBLIC_API_URL=http://localhost:4000
ARG NEXT_PUBLIC_GENIE_URL=http://localhost:4002
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL
ENV NEXT_PUBLIC_GENIE_URL=$NEXT_PUBLIC_GENIE_URL

# prebuild runs scripts/fix-tailwind-esm.mjs (Next 16 require-hook vs ESM-only nested magic-string).
RUN npm run build -w @twiggy/web

FROM node:22-bookworm-slim AS runner

WORKDIR /app
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3000
ENV HOSTNAME=0.0.0.0

# Monorepo standalone output: server lives at /app/apps/web/server.js, node_modules at /app/node_modules.
COPY --from=builder /app/apps/web/.next/standalone ./
COPY --from=builder /app/apps/web/.next/static ./apps/web/.next/static

EXPOSE 3000

CMD ["node", "apps/web/server.js"]
