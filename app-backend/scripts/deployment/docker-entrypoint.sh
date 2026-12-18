#!/bin/sh
set -eu
umask 077

# Railway mounts volumes at runtime as root. Initialize only these two known
# storage directories, never recursively change ownership of existing files.
runtime_uid="$(id -u)"
if [ "$runtime_uid" = '0' ]; then
    for directory in /data/uploads /data/backups; do
        if [ -L "$directory" ]; then
            echo 'Refusing a symbolic link as a deployment storage directory.' >&2
            exit 1
        fi
        install -d -m 0700 -o node -g node "$directory"
    done
    exec gosu node /bin/sh "$0" "$@"
fi

# Supply the database's public CA certificate as a multiline Railway variable.
# The existing API and backup commands already support DB_SSL_CA_FILE.
if [ -n "${DB_SSL_CA_PEM:-}" ]; then
    node -e 'new (require("node:crypto").X509Certificate)(process.env.DB_SSL_CA_PEM)' >/dev/null
    DB_SSL_CA_FILE="$(mktemp /tmp/kalirent-db-ca.XXXXXX)"
    printf '%s\n' "$DB_SSL_CA_PEM" > "$DB_SSL_CA_FILE"
    export DB_SSL_CA_FILE
fi

if [ "$#" -eq 0 ]; then
    set -- node src/server.js
fi
if [ "${KALIRENT_JOB:-}" = "uploads" ] && [ "$*" = "node src/server.js" ]; then
    # Use an isolated, unprivileged SSH listener with one fixed export command.
    keydir="$(mktemp -d /home/node/kalirent-export.XXXXXX)"
    printf '%s\n' "$UPLOAD_HOST_KEY" | tr -d '\r' > "$keydir/host"
    printf 'restrict %s\n' "$UPLOAD_CLIENT_PUBLIC_KEY" | tr -d '\r' > "$keydir/authorized_keys"
    unset UPLOAD_HOST_KEY UPLOAD_CLIENT_PUBLIC_KEY
    env -i PATH=/usr/bin:/bin /usr/sbin/sshd -e -f /app/scripts/deployment/uploads-sshd.conf \
        -h "$keydir/host" -o "AuthorizedKeysFile=$keydir/authorized_keys" \
        -o "PidFile=$keydir/sshd.pid" || echo "Upload export unavailable" >&2
fi
exec "$@"
