# Build from the repository root: docker build -f apps/web/Dockerfile -t ppl-web .
# In AWS the load balancer sends /api to the API. Behind another proxy, set API_INTERNAL_URL at build time.
FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN npm ci -w @ppl/web -w @ppl/shared --include-workspace-root
COPY packages/shared packages/shared
COPY apps/web apps/web
ARG API_INTERNAL_URL
ENV API_INTERNAL_URL=$API_INTERNAL_URL NEXT_TELEMETRY_DISABLED=1
RUN npm run build:shared && npm run build -w @ppl/web

FROM node:22-bookworm-slim
WORKDIR /app
COPY --from=build --chown=node:node /app/apps/web/.next/standalone ./
COPY --from=build --chown=node:node /app/apps/web/.next/static apps/web/.next/static
ENV NODE_ENV=production PORT=3100 HOSTNAME=0.0.0.0 NEXT_TELEMETRY_DISABLED=1
USER node
EXPOSE 3100
CMD ["node", "apps/web/server.js"]
