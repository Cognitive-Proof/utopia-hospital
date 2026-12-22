# syntax=docker/dockerfile:1
# Utopia Hospital: Express (the API, sign-in and DIDComm) in front of Next.js.
#
# The DIDComm kit is a private package on GitHub Packages: NODE_AUTH_TOKEN is a GitHub token with read:packages.
#   docker build --secret id=NODE_AUTH_TOKEN,env=NODE_AUTH_TOKEN -t utopia-hospital .
FROM node:22-bookworm-slim AS build
ENV NEXT_TELEMETRY_DISABLED=1
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
RUN --mount=type=secret,id=NODE_AUTH_TOKEN,env=NODE_AUTH_TOKEN npm ci
COPY . .
RUN npx next build && npm prune --omit=dev

FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production PORT=8080 NEXT_TELEMETRY_DISABLED=1
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/.next ./.next
COPY --from=build /app/package.json /app/next.config.ts /app/server.ts /app/tsconfig.json ./
COPY --from=build /app/lib ./lib
COPY --from=build /app/public ./public
COPY --from=build /app/vocab ./vocab
# fakes/ is left out on purpose: a deployed hospital can't load what it doesn't have
USER node
EXPOSE 8080
CMD ["node_modules/.bin/tsx", "server.ts"]
