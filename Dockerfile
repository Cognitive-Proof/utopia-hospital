# Utopia Hospital: Express (the API, sign-in and DIDComm) in front of Next.js.
#
# The DIDComm kit is a sibling folder, not a published package, so it is a second build context:
#   docker build --build-context kit=../utopia-didcomm-kit -t utopia-hospital .
FROM node:22-bookworm-slim AS build
ENV NEXT_TELEMETRY_DISABLED=1
WORKDIR /utopia-didcomm-kit
COPY --from=kit package.json package-lock.json ./
RUN npm ci --ignore-scripts
COPY --from=kit tsconfig.json tsconfig.build.json ./
COPY --from=kit src ./src
COPY --from=kit bin ./bin
COPY --from=kit contexts ./contexts
RUN npm run build

WORKDIR /app
COPY package.json package-lock.json ./
# Installing a linked package builds it again, so the kit keeps its development packages until this is done
RUN npm ci
COPY . .
RUN npx next build && npm prune --omit=dev
RUN cd /utopia-didcomm-kit && npm prune --omit=dev --ignore-scripts

FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production PORT=8080 NEXT_TELEMETRY_DISABLED=1
COPY --from=build /utopia-didcomm-kit /utopia-didcomm-kit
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
