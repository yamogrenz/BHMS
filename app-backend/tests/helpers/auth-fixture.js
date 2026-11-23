// Auth fixtures use only connection-local TEMP objects, never public account data.
const fs = require('node:fs'),
  path = require('node:path');
const { digest, open } = require('../../src/shared/secret-box');
const sid = (id) => '00000000-0000-4000-8000-' + String(id).padStart(12, '0');
async function install(client) {
  const table = (
    await client.query("SELECT relpersistence FROM pg_class WHERE oid='users'::regclass")
  ).rows[0];
  if (table.relpersistence !== 't') throw Error('Authentication fixtures require temporary users');
  await client.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS session_version INTEGER DEFAULT 0,
  ADD COLUMN IF NOT EXISTS public_id UUID NOT NULL DEFAULT gen_random_uuid(),
  ADD COLUMN IF NOT EXISTS owner_onboarding_required BOOLEAN DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS email_verified_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS onboarding_profile JSONB DEFAULT '{}';`);
  await client.query(
    fs
      .readFileSync(
        path.join(__dirname, '../../database/migrations/20261109-auth-security.sql'),
        'utf8',
      )
      .replaceAll('CREATE TABLE IF NOT EXISTS', 'CREATE TEMP TABLE IF NOT EXISTS'),
  );
  await client.query(fs.readFileSync(require('node:path').join(__dirname, '../../database/migrations/20261120-login-passkeys.sql'),'utf8').replaceAll('CREATE TABLE IF NOT EXISTS','CREATE TEMP TABLE IF NOT EXISTS'));
  await require('./legal-fixture').install(client);
  process.env.AUTH_DATA_KEY = '77'.repeat(32);
}
async function seed(client) {
  await client.query(`INSERT INTO auth_sessions(id,user_id,refresh_hash,version,origin,expires_at)
  SELECT ('00000000-0000-4000-8000-'||lpad(id::text,12,'0'))::uuid,id,'fixture-'||id,COALESCE(session_version,0),'http://localhost:4200',NOW()+INTERVAL '8 hours' FROM users ON CONFLICT DO NOTHING`);
}
function token(claims, secret = process.env.JWT_SECRET) {
  return require('jsonwebtoken').sign({ ...claims, sid: sid(claims.sub) }, secret, {
    issuer: 'kalirent',
    audience: 'kalirent-api',
  });
}
async function session(client, user) {
  const id = require('node:crypto').randomUUID();
  await client.query(
    "INSERT INTO auth_sessions(id,user_id,refresh_hash,version,origin,expires_at) VALUES($1,$2,$3,$4,'http://localhost:4200',NOW()+INTERVAL '8 hours')",
    [id, user.id, digest(id), user.session_version || 0],
  );
  return require('../../src/shared/auth').createAccessToken(user, id);
}
async function registration(client, response, verify) {
  const job = (
    await client.query(
      "SELECT * FROM auth_mail_outbox WHERE kind='registration' AND delivered_at IS NULL ORDER BY created_at DESC LIMIT 1",
    )
  ).rows[0];
  const payload = JSON.parse(open(job.payload, 'auth-mail:' + job.id));
  return verify({ challenge: response.challenge, code: payload.code });
}
module.exports = { install, seed, token, session, registration };
