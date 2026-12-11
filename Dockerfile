FROM node:22-alpine

# Install libc6-compat and curl required for Bun on Alpine
RUN apk add --no-cache libc6-compat curl bash

WORKDIR /app

COPY package.json bun.lock ./
RUN npm install -g bun
RUN bun install --frozen-lockfile

COPY . .
RUN bun run build

ENV NODE_ENV=production
ENV PORT=3000
ENV LINGUAFLOW_DB_PATH=/var/data/linguaflow.sqlite

EXPOSE 3000

CMD ["npx", "tsx", "server.ts"]
