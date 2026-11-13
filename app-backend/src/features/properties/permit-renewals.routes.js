const express = require('express'),
  { createHash } = require('node:crypto');
const { authenticateToken } = require('../../shared/auth'),
  { db } = require('../../shared/http-helpers');
const { positiveId } = require('../payments/payment-fields'),
  { manilaToday } = require('../payments/rent-reminders');
const { permitDetails } = require('./mayors-permit'),
  { validatePhotos } = require('./property-photos');
const { normalizeImage } = require('../images/image-processing');
const { state, current, audit, notify, fail } = require('./permit-compliance');
const router = express.Router();
router.use('/:id/permit', authenticateToken, (req, res, next) => {
  if (!positiveId(req.params.id) || !['owner', 'admin'].includes(req.user.role))
    return next(fail('Only property owners and administrators can manage permits.', 403));
  next();
});
async function property(client, id, user, lock = false) {
  const p = (
    await client.query(
      `SELECT * FROM boarding_houses WHERE id=$1 AND ($3='admin' OR owner_id=$2)${lock ? ' FOR UPDATE' : ''}`,
      [id, user.sub, user.role],
    )
  ).rows[0];
  if (!p) throw fail('Property not found in your account.', 404);
  return p;
}
async function transaction(work, res, next) {
  let client;
  try {
    client = await db.connect();
    await client.query('BEGIN');
    const value = await work(client);
    await client.query('COMMIT');
    res.json(value || { saved: true });
  } catch (error) {
    if (client) await client.query('ROLLBACK');
    next(error);
  } finally {
    client?.release();
  }
}
router.get('/:id/permit', async (req, res, next) => {
  try {
    const p = await property(db, req.params.id, req.user);
    const submissions = (
      await db.query(
        'SELECT * FROM property_permit_submissions WHERE property_id=$1 ORDER BY id DESC LIMIT 20',
        [p.id],
      )
    ).rows;
    const events = (
      await db.query(
        'SELECT id,action,note,created_at,(evidence IS NOT NULL) AS has_documents FROM property_permit_events WHERE property_id=$1 ORDER BY id DESC LIMIT 100',
        [p.id],
      )
    ).rows;
    res.set('Cache-Control', 'no-store').json({
      property_id: p.id,
      property_name: p.name,
      property_status: p.status,
      revision: p.permit_revision,
      permit_details: p.permit_details,
      permit_images: p.permit_images || [],
      ...state(
        p,
        submissions.some((s) => s.status === 'pending'),
      ),
      submissions,
      history: events,
      can_review: req.user.role === 'admin',
    });
  } catch (error) {
    next(error);
  }
});
router.get('/:id/permit/history/:eventId', async (req, res, next) => {
  try {
    if (!positiveId(req.params.eventId)) throw fail('Choose a valid permit history record.');
    await property(db, req.params.id, req.user);
    const row = (
      await db.query(
        'SELECT evidence FROM property_permit_events WHERE id=$1 AND property_id=$2 AND evidence IS NOT NULL',
        [req.params.eventId, req.params.id],
      )
    ).rows[0];
    if (!row) throw fail('Retained permit not found.', 404);
    res.set('Cache-Control', 'no-store').json(row.evidence);
  } catch (error) {
    next(error);
  }
});
router.post('/:id/permit/submissions', async (req, res, next) => {
  if (req.user.role !== 'owner')
    return next(fail('The property owner must submit the renewal.', 403));
  let details, photos;
  try {
    await property(db, req.params.id, req.user);
    details = permitDetails(req.body.permitDetails);
    const today = manilaToday(),
      year = Number(today.slice(0, 4));
    if (details.permitYear < year || details.permitYear > year + 1 || details.issuedDate > today)
      throw fail(
        'Submit a permit for this year or next year, with an issue date no later than today.',
      );
    photos = await validatePhotos(req.body.permitImages, "Mayor's Permit photos");
    const normalized = [];
    for (const photo of photos)
      normalized.push(
        'data:image/webp;base64,' +
          (await normalizeImage(Buffer.from(photo.split(',')[1], 'base64'))).toString('base64'),
      );
    photos = normalized;
  } catch (error) {
    return next(error);
  }
  const key = req.body.clientRequestId;
  if (
    typeof key !== 'string' ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(key)
  )
    return next(fail('Reopen the renewal form and try again.'));
  const hash = createHash('sha256')
    .update(JSON.stringify([details, photos]))
    .digest('hex');
  await transaction(
    async (client) => {
      const p = await property(client, req.params.id, req.user, true);
      const retry = (
        await client.query(
          'SELECT * FROM property_permit_submissions WHERE property_id=$1 AND client_request_id=$2',
          [p.id, key],
        )
      ).rows[0];
      if (retry) {
        if (retry.payload_hash !== hash)
          throw fail(
            'This submission reference was already used. Reopen the form before changing the documents.',
            409,
          );
        return retry;
      }
      if (p.permit_verified_year && details.permitYear <= Number(p.permit_verified_year))
        throw fail('Submit a newer permit year than the currently verified permit.', 409);
      if (details.permitYear > Number(manilaToday().slice(0, 4)) && !current(p))
        throw fail("Verify the current-year permit before submitting next year's renewal.", 409);
      if (
        (
          await client.query(
            "SELECT 1 FROM property_permit_submissions WHERE property_id=$1 AND status='pending'",
            [p.id],
          )
        ).rowCount
      )
        throw fail('A permit is already under review. Wait for the admin decision.', 409);
      const submission = (
        await client.query(
          'INSERT INTO property_permit_submissions(property_id,submitted_by,client_request_id,payload_hash,permit_year,permit_details,permit_images,expected_revision) VALUES($1,$2,$3,$4,$5,$6::jsonb,$7::jsonb,$8) RETURNING *',
          [
            p.id,
            req.user.sub,
            key,
            hash,
            details.permitYear,
            JSON.stringify(details),
            JSON.stringify(photos),
            p.permit_revision,
          ],
        )
      ).rows[0];
      await client.query('UPDATE boarding_houses SET updated_at=NOW() WHERE id=$1', [p.id]);
      const event = await audit(
        client,
        p.id,
        req.user.sub,
        'renewal_submitted',
        'Permit ' + details.permitYear + ' submitted for admin review.',
        submission.id,
      );
      await notify(
        client,
        p.id,
        'permit-submission:' + event.id,
        p.name + ': permit renewal ready for review.',
        req.user.sub,
        true,
      );
      return submission;
    },
    res,
    next,
  );
});
router.post('/:id/permit/submissions/:submissionId/review', async (req, res, next) => {
  const { decision, confirmReview, expectedRevision } = req.body || {},
    note = typeof req.body.note === 'string' ? req.body.note.trim() : '';
  if (req.user.role !== 'admin') return next(fail('Only administrators can verify permits.', 403));
  if (
    !positiveId(req.params.submissionId) ||
    confirmReview !== true ||
    !['approve', 'decline'].includes(decision) ||
    !Number.isSafeInteger(expectedRevision) ||
    note.length > 500 ||
    (decision === 'decline' && note.length < 5) ||
    (decision === 'approve' && req.body.documentsChecked !== true)
  )
    return next(
      fail(
        'Confirm the permit decision, check the documents, and provide a reason when declining.',
      ),
    );
  await transaction(
    async (client) => {
      const p = await property(client, req.params.id, req.user, true);
      const s = (
        await client.query(
          'SELECT * FROM property_permit_submissions WHERE id=$1 AND property_id=$2 FOR UPDATE',
          [req.params.submissionId, p.id],
        )
      ).rows[0];
      if (
        !s ||
        s.status !== 'pending' ||
        Number(p.permit_revision) !== expectedRevision ||
        Number(s.expected_revision) !== expectedRevision
      )
        throw fail('The permit changed or was already reviewed. Refresh before continuing.', 409);
      if (decision === 'approve') {
        const details = permitDetails(s.permit_details);
        if (details.expiryDate < manilaToday() || details.issuedDate > manilaToday())
          throw fail(
            'This permit is expired or not issued yet. Ask the owner for a current document.',
            409,
          );
        await audit(
          client,
          p.id,
          req.user.sub,
          'previous_permit_retained',
          'Accepted permit retained before renewal.',
          s.id,
          { permit_details: p.permit_details, permit_images: p.permit_images },
        );
        await client.query(
          'UPDATE boarding_houses SET permit_details=$2::jsonb,permit_images=$3::jsonb,permit_previous_verified_year=permit_verified_year,permit_verified_year=$4,permit_revision=permit_revision+1,updated_at=NOW() WHERE id=$1',
          [p.id, JSON.stringify(details), JSON.stringify(s.permit_images), s.permit_year],
        );
        // Append documents so private image references in the retained history remain readable.
        for (const photo of s.permit_images)
          await client.query(
            "INSERT INTO images(owner_id,property_id,image_type,file_url,original_name,mime_type) SELECT $1,$2,'permit',$3,'renewed-permit','image/webp' WHERE NOT EXISTS(SELECT 1 FROM images WHERE property_id=$2 AND image_type='permit' AND file_url=$3)",
            [p.owner_id, p.id, photo],
          );
      }
      const updated = (
        await client.query(
          'UPDATE property_permit_submissions SET status=$2,reviewed_by=$3,review_note=$4,reviewed_at=NOW() WHERE id=$1 RETURNING *',
          [s.id, decision === 'approve' ? 'approved' : 'declined', req.user.sub, note],
        )
      ).rows[0];
      if (decision === 'decline')
        await client.query('UPDATE boarding_houses SET updated_at=NOW() WHERE id=$1', [p.id]);
      const event = await audit(
        client,
        p.id,
        req.user.sub,
        decision === 'approve' ? 'renewal_approved' : 'renewal_declined',
        note || 'Permit verified through December 31, ' + s.permit_year + '.',
        s.id,
      );
      await notify(
        client,
        p.id,
        'permit-review:' + event.id,
        p.name +
          ': permit renewal ' +
          (decision === 'approve' ? 'approved.' : 'needs correction. ' + note),
        req.user.sub,
      );
      return updated;
    },
    res,
    next,
  );
});
router.use((error, req, res, next) =>
  res.status(error.status || (error.code === '23505' ? 409 : 500)).json({
    message: error.status
      ? error.message
      : error.code === '23505'
        ? 'A permit submission already exists. Refresh before retrying.'
        : 'Could not update this permit. No changes were saved.',
  }),
);
module.exports = router;
