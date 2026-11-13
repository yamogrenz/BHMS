const express = require('express');
const { authenticateToken } = require('../../shared/auth');
const { db } = require('../../shared/http-helpers');
const { manilaToday,buildReminders } = require('./rent-reminders');
const router = express.Router();
const reminderQuery = require('./rent-reminder-query');
router.get('/reminders',authenticateToken,async (req,res) => {
  if (req.user.role !== 'tenant') return res.status(403).json({ message:'Rent reminders are available only to the paying tenant.' });
  try {
    const today = manilaToday();
    const result = await db.query(reminderQuery,[req.user.sub,today]);
    res.set('Cache-Control','no-store');
    res.json(buildReminders(result.rows,today));
  } catch { res.status(503).json({ message:'Could not load upcoming rent reminders. Check your payment history before paying.' }); }
});
module.exports = { router,reminderQuery };
