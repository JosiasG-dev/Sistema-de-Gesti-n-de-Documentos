FROM node:22-alpine AS base

# Install PostgreSQL 16 client tools (pg_dump / pg_restore) matching postgres:16-alpine
RUN apk add --no-cache postgresql16-client tzdata

WORKDIR /app

FROM base AS test
COPY package.json package-lock.json ./
RUN npm ci
COPY src ./src
COPY tests ./tests
CMD ["npm", "test"]

FROM base AS runtime
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY src ./src
COPY docker-entrypoint.sh ./docker-entrypoint.sh

# Normalize LF line endings in case the repository was checked out with CRLF on Windows
RUN sed -i 's/\r$//' ./docker-entrypoint.sh \
  && chmod +x ./docker-entrypoint.sh \
  && mkdir -p /app/storage /app/storage/tmp /app/backups \
  && chown -R node:node /app

USER node

EXPOSE 4000

HEALTHCHECK --interval=10s --timeout=5s --start-period=20s --retries=10 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 4000) + '/api/v1/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

ENTRYPOINT ["./docker-entrypoint.sh"]
CMD ["node", "src/index.js"]
