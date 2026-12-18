const router = require('express').Router();
const { authenticateToken } = require('../../shared/auth');
const { db } = require('../../shared/http-helpers');
const { report } = require('./property-reports');

router.get('/', authenticateToken, async (req, res, next) => {
  let client;
  try {
    client = await db.connect();
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const data = await report(client, req.user, req.query);
    await client.query('COMMIT');
    res.set('Cache-Control', 'private, no-store').json(data);
  } catch (error) {
    if (client) await client.query('ROLLBACK').catch(() => {});
    next(error);
  } finally {
    client?.release();
  }
});
module.exports = router;
