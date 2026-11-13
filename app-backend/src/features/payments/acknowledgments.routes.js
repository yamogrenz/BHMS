const express = require('express');
const { authenticateToken } = require('../../shared/auth');
const { loadAcknowledgment, acknowledgmentPdf } = require('./acknowledgments');
const router = express.Router();
router.get('/:id/acknowledgment', authenticateToken, async (req, res) => {
  try {
    const record = await loadAcknowledgment(req.params.id, req.user);
    res.set('Cache-Control', 'private, no-store');
    res.set('X-Content-Type-Options', 'nosniff');
    if (req.query.format === 'pdf') {
      const pdf = await acknowledgmentPdf(record);
      res.type('application/pdf');
      res.set('Access-Control-Expose-Headers', 'Content-Disposition');
      res.set('Content-Disposition', 'attachment; filename="' + record.number + '.pdf"');
      return res.send(pdf);
    }
    res.json(record);
  } catch (error) {
    res
      .status(error.status || 500)
      .json({
        message: error.status
          ? error.message
          : 'Could not prepare the payment acknowledgment. Try again.',
      });
  }
});
module.exports = router;
