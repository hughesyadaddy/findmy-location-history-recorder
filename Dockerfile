# Build static Next.js export, serve with Caddy (see docker-compose.yml).

FROM node:22-bookworm-slim AS builder
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY . .

ARG NEXT_PUBLIC_BASE_PATH=
ARG NEXT_PUBLIC_USE_MOCK=0
ENV NEXT_PUBLIC_BASE_PATH=$NEXT_PUBLIC_BASE_PATH
ENV NEXT_PUBLIC_USE_MOCK=$NEXT_PUBLIC_USE_MOCK
ENV NEXT_TELEMETRY_DISABLED=1

RUN npm run build

FROM caddy:2-alpine
COPY --from=builder /app/out /srv/www