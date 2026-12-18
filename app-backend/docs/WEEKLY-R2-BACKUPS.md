# Weekly R2 backups

`npm run backup:r2` creates an encrypted archive of the configured PostgreSQL
database and uploads folder. It verifies the archive before uploading it to
`weekly/` in the private R2 bucket, then downloads the object and checks its size and SHA-256 hash.
Temporary backup files are removed when the command exits.

## KALIrent on Railway

The production project uses three services built from `/app-backend`.

- **Database Setup** runs the migrations. With `BACKUP_ROLE_VERIFIER` set to a
  PostgreSQL SCRAM-SHA-256 verifier (32,768 iterations and a 16-byte salt), it
  provisions `kalirent_backup` with read access to public tables and sequences.
- **Backend** uses `KALIRENT_JOB=uploads`, `UPLOAD_HOST_KEY` and
  `UPLOAD_CLIENT_PUBLIC_KEY`. Its private SSH listener on port 2222 exports
  only the contents of `/data/uploads`. Keep this port private.
- **Backups** uses `KALIRENT_JOB=backup`, `UPLOAD_CLIENT_KEY`,
  `UPLOAD_HOST_PUBLIC_KEY` and `UPLOAD_EXPORT_HOST=${{Backend.RAILWAY_PRIVATE_DOMAIN}}`.
  The two OpenSSH Ed25519 key pairs authenticate the client and server.
  Reference Backend's database host, port, database name and `DB_SSL_CA_PEM`,
  set `DB_SSL=true`, and supply the backup login and its own password.
  Reference `${{shared.BACKUP_ENCRYPTION_KEY}}` and set the four R2 variables
  described below. Start with `/usr/local/bin/kalirent-entrypoint npm run backup:r2`
  and set restart policy to Never. The weekly cron expression is `0 19 * * 6`.

Run `railway cron run --service Backups --environment production --yes` from
the linked project to test. Check the run logs for the upload count and
verified archive name. The dump and file export run sequentially, so uploads
can change between them. If the export fails or contains no files, the job
stops before publishing. The first restore step is to extract the tar file.

## Configure the backup runner

Use a machine that stays online at the scheduled time, with Node.js, PostgreSQL
client tools matching the hosted server's major version, AWS CLI and `tar`
installed. The runner needs database read access and read access to the complete
uploads folder for the same deployment. For the live Railway site, uploads
are mounted at `/data/uploads` on Backend. Another Railway service has its own
filesystem and needs a separate way to receive the uploads. A local KALIrent
database and uploads folder back up local data only.

Set the following in the runner's environment.

| Setting | Value |
| --- | --- |
| `DB_HOST`, `DB_PORT`, `DB_DATABASE`, `DB_USER`, `DB_PASSWORD` | Connection details for the database being backed up |
| `DB_SSL`, `DB_SSL_CA_FILE` | Verified TLS settings for the hosted database |
| `UPLOAD_DIRECTORY` | Complete uploads directory for that deployment |
| `BACKUP_ENCRYPTION_KEY` | Existing backup encryption key from secure recovery storage |
| `R2_BACKUP_BUCKET` | Private R2 bucket name |
| `R2_S3_ENDPOINT` | HTTPS S3 endpoint shown in Cloudflare |
| `AWS_PROFILE` | Named AWS CLI profile for R2, if using a saved profile |

For a dedicated backup service, inject the R2 key pair as `AWS_ACCESS_KEY_ID`
and `AWS_SECRET_ACCESS_KEY`. Keep it and the backup encryption key in the
runner's private configuration. The live Backend rejects backup keys at startup.
The runner also needs sufficient temporary disk space for the dump and archive.

## Schedule and verify

1. Run `npm run backup:r2` once using the same account and environment that
   will run the schedule. Confirm the new archive is visible under `weekly/`
   in R2.
2. Schedule `npm run backup:r2` from the backend working directory. For
   a scheduler that uses UTC, `0 19 * * 6` runs every Sunday at 3 AM in the
   Philippines. For Windows Task Scheduler on a machine set to Philippine
   time, use a weekly trigger for Sunday at 3 AM and enable running after
   a missed start. Use the account that owns the AWS CLI profile.
3. Keep the decryption key separately from the bucket. Download and extract a
   sample archive into a temporary folder and run
   `npm run backup:verify -- --source <extracted-folder>` with the same key.

See the [Railway cron documentation](https://docs.railway.com/cron-jobs) for
UTC scheduling and [Cloudflare's AWS CLI setup](https://developers.cloudflare.com/r2/examples/aws/aws-cli/)
for creating the R2 profile.
