# KALIrent security update • 18 December 2026

## Existing development installations

1. Run `npm ci` in both `app-backend` and `app-ui`. npm scripts use the project copy of Node.js 24.24.0. On Windows, check it with `.\node_modules\.bin\node.cmd --version` in each project. A plain `node` command may still use an older machine installation.
2. For a local PostgreSQL setup that still has maintenance credentials in the backend `.env`, run `.\node_modules\.bin\node.cmd scripts/operations/split-local-secrets.js` once. This has already been done on the audited workstation. The utility checks both destination files against the original configuration before replacing the API environment file.
3. Restrict `.env`, `.private/migration.env`, `.private/backup.env` and the backup directory to their authorized Windows accounts. Keep the secret files and archives outside source control and container images. Protect the backup directory before running the first backup, as PostgreSQL may write temporary files there.
4. Use a separate runtime login in `DB_USER`. After provisioning, migrations or restore, run `npm run db:permissions` from the backend as the migration job. Update `scripts/database/runtime-grants.js` for new tables and operations. Then run `npm run preflight -- --local` as the API user. Restart any previously running development API to load the new environment.

## Hosted deployments

Follow [Railway setup](RAILWAY-SETUP.md). Use separate service identities and inject secrets into each job directly. Local files provide no isolation from another process running under the same OS identity.

| Workload | Required separation |
| --- | --- |
| API | Use the restricted database login. Remove migration credentials, the admin mode flag and the backup key. The API rejects enabled maintenance credentials at startup. |
| Database setup | Supply `MIGRATION_DB_USER` and `MIGRATION_DB_PASSWORD`. For the permissions command set `DB_USER` to the restricted login that receives the grants. |
| Backup and recovery | Supply `BACKUP_ENCRYPTION_KEY` only here. Keep a protected independent copy of the key needed for existing archives. Verify backups and rehearse restores in an isolated database. |
| Caddy and Express | Set `TRUSTED_EDGE_CIDRS` on Caddy to verified ingress ranges separated by spaces. Set `TRUSTED_PROXY_IPS` on Express to the exact Caddy addresses separated by commas. Recheck after networking changes. |

Build the updated containers. Run `npm run preflight` with the production API configuration. Check that two independent staging clients have distinct IP fingerprints and that direct requests cannot override their address with forwarded headers. Check the deployed runtime and container images separately.

## Repeat verification

Run `npm audit` and `npm audit --omit=dev` in each project with access to the registry. Run `npm test`, `npm run test:integration` and `npm run test:tooling` in the backend. Build the frontend with `npm run build` and run `npm run test:e2e` in the backend with a local test setup and a separate restricted runtime role. Use a disposable database for recovery drills.
