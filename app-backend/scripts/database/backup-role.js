// The setup job receives a PostgreSQL SCRAM verifier. The login password
// belongs only to the backup runner.
module.exports = async function provisionBackupRole(client, verifier) {
  if (!/^SCRAM-SHA-256\$32768:[a-zA-Z0-9+/]{22}==\$[a-zA-Z0-9+/]{43}=:[a-zA-Z0-9+/]{43}=$/.test(verifier))
    throw new Error("Invalid backup role verifier.");
  await client.query("BEGIN");
  try {
    const { rows } = await client.query(
      "SELECT rolpassword = $1 AS matches FROM pg_authid WHERE rolname = 'kalirent_backup'",
      [verifier],
    );
    if (rows.length && !rows[0].matches)
      throw new Error("Backup role already exists with different credentials.");
    if (!rows.length) {
      await client.query(
        "CREATE ROLE kalirent_backup LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD " +
        require("pg").escapeLiteral(verifier),
      );
      await client.query("ALTER ROLE kalirent_backup SET default_transaction_read_only = on");
    }
    await client.query("GRANT USAGE ON SCHEMA public TO kalirent_backup");
    for (const kind of ["TABLES", "SEQUENCES"]) {
      await client.query(`GRANT SELECT ON ALL ${kind} IN SCHEMA public TO kalirent_backup`);
      await client.query(`ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON ${kind} TO kalirent_backup`);
    }
    await client.query("COMMIT");
    console.log("Read-only backup login ready.");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  }
};
