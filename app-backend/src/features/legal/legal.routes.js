const express = require('express');
const db = require('../../config/database');
const { authenticateToken } = require('../../shared/auth');
const { limit } = require('../../shared/persistent-rate-limit');
const policy = require('./legal-policy');
const router = express.Router();
router.use((_req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});
router.get('/acknowledgments', authenticateToken, async (req, res, next) => {
  try {
    res.json(await policy.read(db, req.user.sub));
  } catch (error) {
    next(error);
  }
});
router.post(
  '/acknowledgments',
  authenticateToken,
  limit('legal-acknowledgment', 20, 60000, (req) => req.user.sub),
  async (req, res, next) => {
    let client;
    try {
      const versions = policy.validateAcknowledgment(req.body?.legal);
      client = await db.connect();
      await client.query('BEGIN');
      await policy.recordAcknowledgment(client, req.user.sub, versions, 'account_settings');
      const rows = await policy.read(client, req.user.sub);
      await client.query('COMMIT');
      res.json(rows);
    } catch (error) {
      if (client) await client.query('ROLLBACK');
      next(error);
    } finally {
      client?.release();
    }
  },
);
module.exports = router;
