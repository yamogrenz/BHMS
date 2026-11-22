const express = require('express');
const db = require('../../config/database');
const { authenticateToken, authorize } = require('../../shared/auth');

const router = express.Router();
router.use('/logs', require('./system-logs')(db));

// GET /api/system/test-db
router.get('/test-db', async (req, res) => {
  try {
    await db.query('SELECT 1');
    res.json({status:'ok'});
  } catch (error) {
    console.error('Database test error:', error.message);
    res.status(500).json({ message: 'Server Error' });
  }
});
router.get('/health', (req,res)=>res.json({status:'ok'}));
router.get('/ready', async(req,res)=>{try{
  if(process.env.NODE_ENV==='production')await require('../../shared/schema-readiness').assertSchemaReady(db);
  else await db.query('SELECT 1');
  res.set('Cache-Control','no-store').json({status:'ok'});
}catch{res.status(503).json({message:'Service is not ready.'});}});

// GET /api/system/admin/example
router.get('/admin/example', authenticateToken, authorize('users:manage'), (req, res) => {
  res.json({ message: 'Admin permission verified.' });
});

module.exports = router;
