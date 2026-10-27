const express = require('express');
const db = require('../../config/database');
const { authenticateToken, authorize } = require('../../shared/auth');

const router = express.Router();

// GET /api/system/test-db
router.get('/test-db', async (req, res) => {
  try {
    const result = await db.query('SELECT id, full_name, email, role FROM users LIMIT 1');
    res.json(result.rows);
  } catch (error) {
    console.error('Database test error:', error.message);
    res.status(500).json({ message: 'Server Error' });
  }
});

// GET /api/system/admin/example
router.get('/admin/example', authenticateToken, authorize('users:manage'), (req, res) => {
  res.json({ message: 'Admin permission verified.' });
});

module.exports = router;
