# Railway setup for the existing KALIrent repository

These steps prepare a staging deployment. Local files do not configure a Railway
account automatically. Do not expose the site to public users until the hosted
checks at the end pass.

## 1. Commit the deployment files

Both services use the same repository and branch. Their roots are `/app-ui` and
`/app-backend`. Commit the frontend Dockerfile, Caddyfile and .dockerignore, plus
the backend Dockerfile, .dockerignore and scripts/deployment/docker-entrypoint.sh.
Keep .env, .private, uploads and backups out of Git and container build contexts.

Railway builds the images; Docker Desktop is optional for local testing. Leave
custom build and start command overrides empty so each Dockerfile is used.

The backend image installs production npm dependencies, ffprobe through ffmpeg,
and PostgreSQL command-line tools. The default client major version is 18. Check
the hosted server with `SHOW server_version;`; if it is newer than 18, set the
Backend build variable PG_MAJOR to that major version and rebuild. A pg_dump
client cannot dump a server newer than itself. Restore into the same or a newer
server version, and rehearse the restore before relying on backups.

## 2. Add Backend storage

Attach a volume to Backend, mounted at `/data`. The Postgres volume is separate.
The backend entrypoint initializes `/data/uploads` and `/data/backups`, then runs
the application as the non-root node user. Keep the Dockerfile's default entrypoint.

Backend variables:

```env
PORT=5000
NODE_ENV=production
UPLOAD_DIRECTORY=/data/uploads
BACKUP_DIRECTORY=/data/backups
```

Do not set RAILWAY_RUN_UID to an unprivileged UID before the first volume
initialization: the entrypoint needs permission to create the storage directories.
The Node application itself drops root privileges. No volume is required for
Frontend. Volume data is unavailable to build and pre-deploy commands.

Backups in /data/backups survive deployments but are on the same volume as uploads.
They do not replace scheduled backups copied to another failure domain. Enable
Railway volume backups and rehearse database plus upload restoration separately.
The application does not automatically schedule its npm backup command.

## 3. Configure the database certificate

Keep `DB_SSL=true`. SSL enabled does not by itself establish trust in a private CA.
The backend verifies the certificate chain and the database hostname.

In the Postgres service console, use the current deployment's public CA certificate.
For the standard Railway postgres-ssl template, the documented implementation uses:

```sh
cat /var/lib/postgresql/data/certs/root.crt
```

Copy the entire PUBLIC certificate (BEGIN CERTIFICATE through END CERTIFICATE)
into a multiline Backend variable `DB_SSL_CA_PEM`. Do not copy server.key or root.key.
If the file does not exist, inspect the actual template's SSL configuration rather
than guessing a certificate. The entrypoint validates the PEM and writes a temporary
file for DB_SSL_CA_FILE. Do not also set DB_SSL_CA_FILE to a local Windows path.

Use the database's private hostname `${{Postgres.PGHOST}}`. Its name must be in the
certificate's Subject Alternative Names. Older images may have only localhost in
the certificate. A hostname mismatch needs a certificate corrected for that private
hostname; adding a CA alone will not fix it. Do not disable certificate verification.
Template renewals can replace the CA, so update this variable when the CA changes.

## 4. Initialize the schema with a separate migration service

Create a temporary empty Railway service named `Database Setup`, connect the same
repository and use root `/app-backend`. It uses the backend Dockerfile. Do not attach
a public domain or the Backend upload volume. Set restart policy to Never for this
one-shot job and remove any HTTP health check. A successful command exits normally;
this job is not a long-running web server.

Configure these job variables through Railway, not through committed .env files:

```env
DB_HOST=${{Postgres.PGHOST}}
DB_PORT=${{Postgres.PGPORT}}
DB_DATABASE=${{Postgres.PGDATABASE}}
DB_SSL=true
MIGRATION_DB_USER=${{Postgres.PGUSER}}
MIGRATION_DB_PASSWORD=${{Postgres.PGPASSWORD}}
```

Also supply DB_SSL_CA_PEM from step 3. Keep elevated credentials on this job, not
the Backend service. The migration scripts select them automatically.

Choose exactly one start command for the job:

| Database state | Start command |
| --- | --- |
| Fresh and empty | `/usr/local/bin/kalirent-entrypoint npm run db:setup` |
| Existing schema, including a restored KALIrent database | `/usr/local/bin/kalirent-entrypoint npm run db:migrate` |

Railway's custom Docker start command replaces the image ENTRYPOINT, so include
the wrapper explicitly. A bare npm command bypasses certificate preparation and
privilege dropping. DB_SSL_CA_PEM alone is not read by the database pool: the
wrapper must write it to DB_SSL_CA_FILE before Node starts. Keep DB_SSL=true and
certificate verification enabled. If connection logs report a self-signed
certificate chain, confirm the wrapper is used and the CA matches the current
Postgres service. See [Railway start commands](https://docs.railway.com/deployments/start-command).

Confirm the command exits successfully. Do not run fresh setup against an existing
schema. Do not set db:setup as the Backend's normal start or recurring pre-deploy
command. On future releases, run db:migrate with migration credentials before
starting the updated API. Restore existing data only through the documented,
reviewed backup/restore procedure; fresh setup does not import local accounts.

## 5. Create the restricted API user

From the Postgres service console, open an interactive psql session using the
database administrator account:

```sh
psql -U "$PGUSER" -d "$PGDATABASE"
```

For a NEW database role only, enter:

```sql
CREATE ROLE kalirent_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;
```

Then use psql's password prompt, which avoids a password in SQL text/history:

```text
\password kalirent_app
```

Choose a new strong password and save it securely as Backend DB_PASSWORD. If the
role already exists, verify its settings and use its existing password; do not
reset it casually or create a second copy. In the same psql session, grant access:

```sql
GRANT CONNECT ON DATABASE :"DBNAME" TO kalirent_app;
GRANT USAGE ON SCHEMA public TO kalirent_app;
```

In the migration job, set DB_USER to the restricted API role and keep
MIGRATION_DB_USER and MIGRATION_DB_PASSWORD set to the migration credentials.
Run `npm run db:permissions` after setup, after migrations and after a restore.
The command replaces the API role's grants in KALIrent's dedicated public schema.
Add new tables to scripts/database/runtime-grants.js when introducing migrations.
Run preflight with the runtime credentials. The API role must not own the schema
or receive administrator membership.

Keep BACKUP_ENCRYPTION_KEY only on the backup and recovery jobs. Preserve the
existing key for old archives and keep a separate protected recovery copy.
Use an independent 32-byte random key encoded as 64 hexadecimal characters.
Before switching to the hardened API, remove the migration and backup secrets
from the API service and restart it. The server rejects maintenance secrets.

## 6. Complete Backend variables

```env
DB_HOST=${{Postgres.PGHOST}}
DB_PORT=${{Postgres.PGPORT}}
DB_DATABASE=${{Postgres.PGDATABASE}}
DB_USER=kalirent_app
DB_PASSWORD=THE_PASSWORD_FROM_STEP_5
DB_SSL=true
APP_PUBLIC_URL=https://YOUR_ACTUAL_FRONTEND_HOSTNAME
CORS_ORIGINS=https://YOUR_ACTUAL_FRONTEND_HOSTNAME
JWT_SECRET=AT_LEAST_64_RANDOM_HEX_CHARACTERS
AUTH_DATA_KEY=64_RANDOM_HEX_CHARACTERS
RESEND_API_KEY=YOUR_RESEND_KEY
INVITATION_EMAIL_FROM=KALIrent <accounts@YOUR_VERIFIED_SENDER_DOMAIN>
```

Include storage variables from step 2 and DB_SSL_CA_PEM from step 3. Placeholder
values above are not working values. Each secret must be independent. Configure
real keys privately in Railway Variables; never put them in screenshots or Git.
When restoring existing encrypted data, retain its AUTH_DATA_KEY and backup
decryption key. Replacing encryption keys makes existing encrypted data unreadable.

Use the temporary Frontend Railway HTTPS hostname while testing, and switch both
origin variables to https://kalirent.com after its DNS and HTTPS are connected.
Do not use localhost for a deployed browser. A domain purchase alone does not
connect DNS or verify a Resend sender. Do not add migration credentials or
KALIRENT_DATABASE_ADMIN=1 to Backend.

For a fresh installation with no administrator, run a SEPARATE one-shot job with
migration credentials, a privately configured ADMIN_PASSWORD and start command
`/usr/local/bin/kalirent-entrypoint npm run db:seed-admin`. The existing script creates corelink.bhms@gmail.com and
RESETS that account's password if it already exists. Do not run it on each deploy
or against an existing admin casually. Remove ADMIN_PASSWORD and the one-shot job
after completion. Finish administrator authenticator setup at first login.

## 7. Configure Frontend and deploy

```env
PORT=8080
BACKEND_UPSTREAM=http://${{Backend.RAILWAY_PRIVATE_DOMAIN}}:5000
```

On Frontend, set TRUSTED_EDGE_CIDRS to the space-separated, verified ingress
proxy ranges supplied by the hosting provider. Caddy uses strict right-to-left
parsing and passes one client IP to Express. On Backend, set TRUSTED_PROXY_IPS
to the comma-separated IP addresses of the Caddy instances that connect to the
API. Defaults trust loopback only. If addresses change, update the allowlist
before traffic switches. Never use a blanket network or unverified headers.
If verified addresses are unavailable, retain the restricted default and
enforce per-client rate limiting at the edge until attribution is verified.

Frontend serves Angular and proxies /api and /uploads to Backend. Only Frontend
needs a public HTTP domain. Set its public domain target port to 8080. If the
dashboard requires a first deployment before generating a domain, deploy Frontend
first to obtain that hostname, then configure Backend's exact HTTPS origin.

After schema setup and restricted-role provisioning succeed, deploy Backend with
health-check path `/api/system/ready`. Review staged changes before applying them.
Verify Frontend requests reach the same-origin /api endpoints and login cookies
are Secure. Leave custom frontend and backend start overrides empty.

In Backend's running service console, run:

```sh
npm run preflight
```

All checks must pass. Unlike the container entrypoint, an interactive console does
not necessarily inherit its temporary DB_SSL_CA_FILE environment variable. If
DB_SSL_CA_PEM is supplied, run preflight THROUGH the entrypoint:

```sh
/usr/local/bin/kalirent-entrypoint npm run preflight
```

Do the same for manual backup/restore commands that need the certificate.

## Hosted acceptance checks before public launch

- Verify sign-in, administrator MFA and real email OTP/reservation notices.
- Upload a synthetic photo, redeploy Backend, and confirm it still loads.
- Verify pending migrations, role privileges, tools and storage using preflight.
- Create and restore a backup in a separate test environment; keep keys separately.
- Verify tenant/owner authorization, payments and booking flows on the hosted site.
- Verify the Railway edge -> Caddy -> Express forwarded-IP trust configuration.
  The existing API trusts loopback only; do not change it to blanket trust of all
  client-supplied forwarded headers. Confirm separate clients do not share one
  proxy IP for login limiting, and spoofed forwarded headers cannot bypass limits.
- Confirm GitHub CI and hosted security checks before accepting public users.

The files do not solve hosted proxy trust automatically. Configure and test that
controlled ingress chain separately; these steps do not certify production readiness.

## Official references

- https://docs.railway.com/deployments/monorepo
- https://docs.railway.com/builds/dockerfiles
- https://docs.railway.com/volumes
- https://docs.railway.com/databases/postgresql
- https://github.com/railwayapp-templates/postgres-ssl/blob/master/init-ssl.sh
- https://www.postgresql.org/download/linux/debian/
- https://www.postgresql.org/docs/current/app-pgdump.html
