# Build from the repository root:
#   docker build -f apps/api/Dockerfile --target runtime -t ppl-api .
#   docker build -f apps/api/Dockerfile --target tools   -t ppl-api:tools .   (migrations, seed, import)
FROM node:22-bookworm-slim AS base
# OpenSSL is needed by Prisma. The Amazon RDS certificate authorities join the system trust store,
# so that sslaccept=strict can verify the database server.
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates curl \
 && curl -fsSL https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem -o /tmp/rds.pem \
 && awk '/BEGIN CERT/{n++} {print > ("/usr/local/share/ca-certificates/rds-" n ".crt")}' /tmp/rds.pem \
 && update-ca-certificates && rm /tmp/rds.pem && apt-get purge -y curl && apt-get autoremove -y && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/

FROM base AS tools
RUN npm ci -w @ppl/api -w @ppl/shared --include-workspace-root
COPY packages/shared packages/shared
COPY apps/api apps/api
RUN npm run build:shared && npm run build -w @ppl/api
ENV NODE_ENV=production
WORKDIR /app/apps/api
USER node
CMD ["sh", "-c", "npx prisma migrate deploy && npx tsx prisma/seed.ts"]

FROM base AS runtime
RUN npm ci --omit=dev -w @ppl/api -w @ppl/shared && npm cache clean --force
COPY --from=tools /app/node_modules/.prisma node_modules/.prisma
COPY --from=tools /app/packages/shared/dist packages/shared/dist
COPY --from=tools /app/apps/api/dist apps/api/dist
ENV NODE_ENV=production PORT=4100
WORKDIR /app/apps/api
USER node
EXPOSE 4100
CMD ["node", "dist/main.js"]
