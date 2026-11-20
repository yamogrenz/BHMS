const { randomBytes } = require('node:crypto');
const { digest, seal, open } = require('../../shared/secret-box');
const { activeSessionSql } = require('../../shared/session-policy');
const validToken = (value) => typeof value === 'string' && /^[\w-]{43}$/.test(value);
const failure = (status, message, code = 'VERIFICATION_REQUIRED') =>
  Object.assign(new Error(message), { status, code });
async function account(client, req) {
  const user = (
    await client.query(
      `SELECT u.* FROM users u JOIN auth_sessions s ON s.user_id=u.id
    WHERE u.id=$1 AND s.id=$2 AND s.version=$3 AND s.origin=$4 AND ${activeSessionSql} FOR UPDATE OF u,s`,
      [req.user.sub, req.user.sid, req.user.ver, req.sessionOrigin],
    )
  ).rows[0];
  if (!user) throw failure(401, 'Your session has expired. Sign in again.');
  return user;
}
async function create(client, req, kind, data, user = null, action = '', sessionId = null) {
  const token = randomBytes(32).toString('base64url'),
    hash = digest(token);
  await client.query(
    `INSERT INTO auth_proofs(token_hash,user_id,version,origin,session_id,kind,action,secret,expires_at)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,NOW()+INTERVAL '5 minutes')`,
    [
      hash,
      user?.id || null,
      user?.session_version ?? null,
      req.sessionOrigin,
      sessionId,
      kind,
      action,
      seal(Buffer.from(JSON.stringify(data)), 'auth-proof:' + hash),
    ],
  );
  return token;
}
// Burn an attempt outside the verification transaction, so failed verification cannot roll it back.
async function attempt(db, token, kind, origin) {
  if (!validToken(token)) throw failure(400, 'Verification expired. Please start again.');
  const row = (
    await db.query(
      `UPDATE auth_proofs SET attempts=attempts+1 WHERE token_hash=$1
    AND kind=$2 AND origin=$3 AND used_at IS NULL AND expires_at>clock_timestamp() AND attempts<5 RETURNING token_hash`,
      [digest(token), kind, origin],
    )
  ).rows[0];
  if (!row) throw failure(400, 'Verification expired or too many attempts. Please start again.');
}
async function load(client, req, token, kind, user = null, action = null) {
  if (!validToken(token)) throw failure(403, 'Verify your identity before continuing.');
  const row = (
    await client.query(
      `SELECT * FROM auth_proofs WHERE token_hash=$1 AND kind=$2 AND origin=$3
    AND used_at IS NULL AND expires_at>clock_timestamp() AND attempts<=5 FOR UPDATE`,
      [digest(token), kind, req.sessionOrigin],
    )
  ).rows[0];
  if (
    !row ||
    (user &&
      (Number(row.user_id) !== Number(user.id) ||
        Number(row.version) !== Number(user.session_version) ||
        row.session_id !== req.user.sid)) ||
    (action !== null && row.action !== action)
  )
    throw failure(403, 'Verification expired. Verify your identity again.');
  return { ...row, data: JSON.parse(open(row.secret, 'auth-proof:' + row.token_hash).toString()) };
}
async function use(client, row) {
  await client.query('UPDATE auth_proofs SET used_at=NOW() WHERE token_hash=$1', [row.token_hash]);
}
async function grant(client, req, action, supplied) {
  const user = await account(client, req);
  const row = await load(client, req, supplied, 'grant', user, action);
  await use(client, row);
  return user;
}
module.exports = { account, create, attempt, load, use, grant, failure, validToken };
