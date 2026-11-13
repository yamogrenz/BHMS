process.env.KALIRENT_DATABASE_ADMIN='1';
const db = require('../../src/config/database');
const { createPasswordHash } = require('../../src/shared/passwords');

const SYSTEM_ADMIN = {
  fullName: 'BHMS System Administrator',
  email: 'corelink.bhms@gmail.com',
  password: process.env.ADMIN_PASSWORD,
  role: 'admin',
};

async function seedAdmin() {
  try {
    if (!SYSTEM_ADMIN.password)
      throw new Error(
        'Set ADMIN_PASSWORD to a unique password of 15–128 characters before seeding.',
      );
    const passwordHash = await createPasswordHash(SYSTEM_ADMIN.password, {
      email: SYSTEM_ADMIN.email,
      fullName: SYSTEM_ADMIN.fullName,
    });
    const result = await db.query(
      `INSERT INTO users (full_name, email, password_hash, role, is_active)
       VALUES ($1, $2, $3, $4, TRUE)
       ON CONFLICT (email) DO UPDATE
       SET full_name = EXCLUDED.full_name,
           password_hash = EXCLUDED.password_hash,
           role = EXCLUDED.role,
           is_active = TRUE,
           session_version=users.session_version+1
       RETURNING id, full_name, email, role, created_at`,
      [SYSTEM_ADMIN.fullName, SYSTEM_ADMIN.email, passwordHash, SYSTEM_ADMIN.role],
    );

    console.log('System administrator is ready:', result.rows[0].email);
  } catch (error) {
    console.error('Unable to seed system administrator:', error.message);
    process.exitCode = 1;
  } finally {
    await db.end();
  }
}

seedAdmin();
