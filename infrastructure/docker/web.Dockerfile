FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package*.json ./
COPY apps ./apps
COPY packages ./packages
ENV SENTINEL_CONTAINER=1 NEXT_TELEMETRY_DISABLED=1 GATEWAY_URL=http://gateway:8000
RUN npm ci && npm run build

FROM node:24-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 GATEWAY_URL=http://gateway:8000
COPY --from=build --chown=node:node /app/apps/dashboard/.next/standalone/ ./
COPY --from=build --chown=node:node /app/apps/dashboard/.next/static/ ./apps/dashboard/.next/static/
USER node
EXPOSE 3000
ENV HOSTNAME=0.0.0.0 PORT=3000
CMD ["node","apps/dashboard/server.js"]
