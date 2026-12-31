# Images for running the whole application locally with Docker Compose.
FROM node:24.22.1-alpine AS base
RUN npm install --global pnpm@10.34.11
WORKDIR /repo
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/

FROM base AS build
# Prisma's migration engine needs OpenSSL.
RUN apk add --no-cache openssl
RUN pnpm install --frozen-lockfile --network-concurrency=6 --fetch-timeout=300000
COPY tsconfig.base.json ./
COPY infrastructure/database infrastructure/database
COPY apps apps
RUN pnpm db:generate && pnpm build

FROM base AS api-dependencies
RUN pnpm install --frozen-lockfile --prod --filter @digiprescriber/api \
  --network-concurrency=6 --fetch-timeout=300000

# Creates the roles and applies migrations, then exits. The only image that uses administrator access.
FROM build AS migrate
COPY infrastructure/docker/with-database-host.sh /usr/local/bin/
WORKDIR /repo/apps/api
USER node
ENTRYPOINT ["sh", "/usr/local/bin/with-database-host.sh"]
CMD ["sh", "-c", "node scripts/database-setup.ts && node_modules/.bin/prisma migrate deploy"]

FROM node:24.22.1-alpine AS api
ENV NODE_ENV=production
WORKDIR /repo/apps/api
COPY --from=api-dependencies /repo/node_modules /repo/node_modules
COPY --from=api-dependencies /repo/apps/api/node_modules ./node_modules
COPY apps/api/package.json ./
COPY --from=build /repo/apps/api/dist ./dist
COPY infrastructure/docker/with-database-host.sh /usr/local/bin/
USER node
ENTRYPOINT ["sh", "/usr/local/bin/with-database-host.sh"]
CMD ["node", "dist/main.js"]

FROM caddy:2.11-alpine AS web
COPY infrastructure/docker/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /repo/apps/web/dist /srv
USER 1000:1000
