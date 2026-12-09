const { ownerActiveSql }=require('./property-availability');
const express = require('express');

// This projection intentionally excludes permits, owner contact details and identity documents.
module.exports = (db) => {
  const router = express.Router();
  router.get('/discover', async (_req, res) => {
    try {
      const result = await db.query(`
        SELECT bh.id, bh.name, bh.description, bh.address_line, bh.barangay,
               bh.municipality, bh.province, bh.rules, bh.property_images,
               COALESCE((SELECT array_agg(a.name ORDER BY a.name)
                 FROM boarding_house_amenities bha JOIN amenities a ON a.id=bha.amenity_id
                 WHERE bha.boarding_house_id=bh.id), ARRAY[]::text[]) AS amenities
        FROM boarding_houses bh WHERE bh.status='approved' AND ${ownerActiveSql()}
        ORDER BY bh.name, bh.id`);
      res.json(result.rows);
    } catch (_error) {
      res.status(503).json({ message: 'Properties are temporarily unavailable. Please try again.' });
    }
  });
  return router;
};
