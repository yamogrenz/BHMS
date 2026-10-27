const bcrypt = require('bcrypt');
const db = require('../../src/config/database');

const SYSTEM_ADMIN = {
  fullName: 'BHMS System Administrator',
  email: 'admin_bhms@gmail.com',
  password: 'CORELINK2026',
  role: 'admin',
};

async function seedAdmin() {
  try {
    const passwordHash = await bcrypt.hash(SYSTEM_ADMIN.password, 12);
    const result = await db.query(
      `INSERT INTO users (full_name, email, password_hash, role, is_active)
       VALUES ($1, $2, $3, $4, TRUE)
       ON CONFLICT (email) DO UPDATE
       SET full_name = EXCLUDED.full_name,
           password_hash = EXCLUDED.password_hash,
           role = EXCLUDED.role,
           is_active = TRUE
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
