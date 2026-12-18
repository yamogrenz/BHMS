FROM node:24.24.0-bookworm-slim AS dependencies

WORKDIR /app
RUN apt-get update \
    && apt-get install -y --no-install-recommends python3 make g++ \
    && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

FROM node:24.24.0-bookworm-slim AS runtime

# Match this to the hosted PostgreSQL major version. Version 18 clients can
# also dump older supported servers; they cannot dump a newer major version.
ARG PG_MAJOR=18
ARG KALIRENT_JOB
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates curl ffmpeg gosu \
    && install -d /usr/share/postgresql-common/pgdg \
    && curl --fail --silent --show-error --location \
       https://www.postgresql.org/media/keys/ACCC4CF8.asc \
       --output /usr/share/postgresql-common/pgdg/apt.postgresql.org.asc \
    && echo "deb [signed-by=/usr/share/postgresql-common/pgdg/apt.postgresql.org.asc] https://apt.postgresql.org/pub/repos/apt bookworm-pgdg main" > /etc/apt/sources.list.d/pgdg.list \
    && apt-get update \
    && apt-get install -y --no-install-recommends "postgresql-client-${PG_MAJOR}" tar \
    && if [ "$KALIRENT_JOB" = "backup" ]; then \
         apt-get install -y --no-install-recommends awscli openssh-client; \
       elif [ "$KALIRENT_JOB" = "uploads" ]; then \
         apt-get install -y --no-install-recommends openssh-server && \
         rm -f /etc/ssh/ssh_host_* && install -d -m 0755 /run/sshd; \
       fi \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
ENV NODE_ENV=production \
    PORT=5000 \
    UPLOAD_DIRECTORY=/data/uploads \
    BACKUP_DIRECTORY=/data/backups \
    FFPROBE_PATH=/usr/bin/ffprobe \
    PG_BIN=/usr/lib/postgresql/${PG_MAJOR}/bin

COPY --from=dependencies /app/node_modules ./node_modules
COPY package.json package-lock.json ./
COPY src ./src
COPY database ./database
COPY scripts ./scripts
COPY scripts/deployment/docker-entrypoint.sh /usr/local/bin/kalirent-entrypoint
# Keep the entrypoint usable when checked out on Windows with CRLF endings.
RUN sed -i 's/\r$//' /usr/local/bin/kalirent-entrypoint \
    && chmod 755 /usr/local/bin/kalirent-entrypoint

EXPOSE 5000
# Only the entrypoint initializes the root-owned Railway volume. It then drops
# privileges before running Node, including migration/preflight commands.
ENTRYPOINT ["/usr/local/bin/kalirent-entrypoint"]
CMD ["node", "src/server.js"]
