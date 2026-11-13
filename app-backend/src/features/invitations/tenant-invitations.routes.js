const express = require('express');
const db = require('../../config/database');
const { passwordProblem, createPasswordHash } = require('../../shared/passwords');
const { createAccessToken, ROLE_PERMISSIONS } = require('../../shared/auth');
const {
  tokenHash,
  validToken,
  lockEmail,
  invitationError,
  rateLimit,
} = require('./invitation-mail');
const { limit: persistentLimit } = require('../../shared/persistent-rate-limit');
const router = express.Router();
const legalPolicy = require('../legal/legal-policy');
const roomPhotosSelect = `(SELECT COALESCE(array_agg(photo.file_url ORDER BY photo.created_at DESC,photo.id DESC),ARRAY[]::text[])
  FROM (SELECT im.id,im.file_url,im.created_at FROM images im
    WHERE im.room_id=r.id AND im.image_type='room' AND im.file_url IS NOT NULL
    ORDER BY im.created_at DESC,im.id DESC LIMIT 5) photo) AS room_image_urls`;
const invitationSelect = `SELECT i.id,i.tenant_id,i.lease_id,i.used_at,i.expires_at,u.email,u.account_status,u.role,
  l.status AS lease_status,r.room_number,bh.name AS boarding_house_name,bh.rules AS property_rules,
  to_char(l.start_date,'YYYY-MM-DD') AS start_date,to_char(l.end_date,'YYYY-MM-DD') AS end_date,b.deposit_amount,b.deposit_months,l.monthly_rate,l.rent_due_timing,to_char(l.rent_due_date,'YYYY-MM-DD') AS rent_due_date,${roomPhotosSelect}
  FROM tenant_lease_invitations i JOIN users u ON u.id=i.tenant_id JOIN leases l ON l.id=i.lease_id
  JOIN bookings b ON b.id=l.booking_id JOIN rooms r ON r.id=l.room_id JOIN boarding_houses bh ON bh.id=r.boarding_house_id WHERE i.token_hash=$1`;
function assertInvitation(record) {
  if (
    !record ||
    record.used_at ||
    new Date(record.expires_at).getTime() <= Date.now() ||
    record.account_status !== 'pending_invitation' ||
    record.role !== 'tenant' ||
    record.lease_status !== 'pending_verification'
  )
    throw invitationError(
      410,
      'This invitation is invalid, expired, or already claimed. Ask your property owner to resend it.',
    );
}
const pendingSelect = `SELECT l.id,l.booking_id,l.room_id,l.tenant_id,b.tenant_id AS booking_tenant_id,b.room_id AS booking_room_id,
  b.status AS booking_status,bh.status AS property_status,r.status AS room_status,r.room_number,bh.name AS boarding_house_name,
  bh.rules AS property_rules,to_char(l.start_date,'YYYY-MM-DD') AS start_date,to_char(l.end_date,'YYYY-MM-DD') AS end_date,b.deposit_amount,b.deposit_months,l.monthly_rate,l.rent_due_timing,to_char(l.rent_due_date,'YYYY-MM-DD') AS rent_due_date,${roomPhotosSelect}
  FROM leases l JOIN bookings b ON b.id=l.booking_id JOIN rooms r ON r.id=l.room_id
  JOIN boarding_houses bh ON bh.id=r.boarding_house_id WHERE l.tenant_id=$1 AND l.status='pending_verification' ORDER BY l.id`;
router.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});
router.post(
  '/preview',
  persistentLimit('invitation-preview', 30, 60000, (req) => req.ip),
  async (req, res) => {
    if (!validToken(req.body?.token))
      return res
        .status(410)
        .json({
          message: 'This invitation is invalid or expired. Ask your property owner to resend it.',
        });
    try {
      const record = (await db.query(invitationSelect, [tokenHash(req.body.token)])).rows[0];
      assertInvitation(record);
      const leases = (await db.query(pendingSelect, [record.tenant_id])).rows.map(
        ({
          id,
          room_number,
          boarding_house_name,
          property_rules,
          start_date,
          end_date,
          monthly_rate,
          deposit_amount,
          deposit_months,
          rent_due_timing,
          rent_due_date,
          room_image_urls = [],
        }) => ({
          id,
          room_number,
          boarding_house_name,
          property_rules,
          start_date,
          end_date,
          monthly_rate,
          deposit_amount,
          deposit_months,
          rent_due_timing,
          rent_due_date,
          room_image_urls,
        }),
      );
      res.json({
        email: record.email,
        room_number: record.room_number,
        boarding_house_name: record.boarding_house_name,
        start_date: record.start_date,
        end_date: record.end_date,
        monthly_rate: record.monthly_rate,
        deposit_amount: record.deposit_amount,
        deposit_months: record.deposit_months,
        rent_due_timing: record.rent_due_timing,
        rent_due_date: record.rent_due_date,
        property_rules: record.property_rules,
        room_image_urls: record.room_image_urls || [],
        expires_at: record.expires_at,
        leases,
      });
    } catch (error) {
      res
        .status(error.status || 503)
        .json({
          message: error.status
            ? error.message
            : 'Could not load this invitation. Try again shortly.',
        });
    }
  },
);
router.post(
  '/claim',
  persistentLimit('invitation-claim', 8, 60000, (req) => req.ip),
  async (req, res) => {
    const { token, fullName, password, phoneNumber, termsAccepted, leaseIds } = req.body || {};
    if (!validToken(token))
      return res.status(410).json({ message: 'This invitation is invalid or expired.' });
    if (
      typeof fullName !== 'string' ||
      !fullName.trim() ||
      fullName.trim().length > 150 ||
      typeof password !== 'string' ||
      typeof phoneNumber !== 'string' ||
      !phoneNumber.trim() ||
      phoneNumber.trim().length > 30 ||
      termsAccepted !== true ||
      !Array.isArray(leaseIds) ||
      !leaseIds.length ||
      leaseIds.length > 100 ||
      leaseIds.some((id) => !Number.isSafeInteger(id) || id < 1) ||
      new Set(leaseIds).size !== leaseIds.length
    )
      return res
        .status(400)
        .json({
          message: 'Enter your name, phone number, and password, and accept the lease terms.',
        });
    const problem = passwordProblem(password, { fullName });
    if (problem) return res.status(400).json({ message: problem });
    let client;
    try {
      const versions = legalPolicy.validateAcknowledgment(req.body.legal);
      const initial = (await db.query(invitationSelect, [tokenHash(token)])).rows[0];
      assertInvitation(initial);
      const passwordHash = await createPasswordHash(password, { fullName, email: initial.email });
      client = await db.connect();
      await client.query('BEGIN');
      await lockEmail(client, initial.email);
      // The same email advisory lock is acquired by creation/resend. No new pending
      // lease can appear between discovering the rooms and activating the account.
      const roomIds = (
        await client.query(
          "SELECT DISTINCT room_id FROM leases WHERE tenant_id=$1 AND status='pending_verification' ORDER BY room_id",
          [initial.tenant_id],
        )
      ).rows.map((row) => Number(row.room_id));
      await client.query('SELECT id FROM rooms WHERE id=ANY($1::bigint[]) ORDER BY id FOR UPDATE', [
        roomIds,
      ]);
      const current = (
        await client.query(invitationSelect + ' FOR UPDATE OF i,u', [tokenHash(token)])
      ).rows[0];
      assertInvitation(current);
      const pending = (
        await client.query(pendingSelect + ' FOR UPDATE OF l,b,bh', [current.tenant_id])
      ).rows;
      if (
        pending.length !== leaseIds.length ||
        pending.some((lease) => !leaseIds.includes(Number(lease.id)))
      )
        throw invitationError(
          409,
          'Your reserved leases changed. Reload the invitation and review the updated list before continuing.',
        );
      if (
        !pending.length ||
        pending.some(
          (lease) =>
            !roomIds.includes(Number(lease.room_id)) ||
            lease.property_status !== 'approved' ||
            !['available', 'occupied'].includes(lease.room_status) ||
            lease.booking_status !== 'confirmed' ||
            Number(lease.booking_tenant_id) !== Number(current.tenant_id) ||
            Number(lease.booking_room_id) !== Number(lease.room_id),
        )
      )
        throw invitationError(
          409,
          'A reserved room or lease changed. Contact the property owner before claiming your account. No changes were saved.',
        );
      const overbooked = (
        await client.query(
          `SELECT r.id FROM rooms r WHERE r.id=ANY($1::bigint[]) AND r.capacity <
      (SELECT COALESCE(SUM(b.number_of_occupants),0) FROM leases l JOIN bookings b ON b.id=l.booking_id
      WHERE l.room_id=r.id AND l.status IN ('active','pending_verification') AND b.status IN ('confirmed','checked_in'))`,
          [roomIds],
        )
      ).rows;
      if (overbooked.length)
        throw invitationError(
          409,
          'Room capacity changed. Ask the property owner to review the reserved slots. No changes were saved.',
        );
      const user = (
        await client.query(
          `UPDATE users SET full_name=$2,password_hash=$3,phone_number=$4,is_active=TRUE,
      account_status='active',updated_at=NOW() WHERE id=$1 AND role='tenant' AND account_status='pending_invitation'
      RETURNING id,full_name,email,phone_number,role,owner_verification_status`,
          [current.tenant_id, fullName.trim(), passwordHash, phoneNumber.trim()],
        )
      ).rows[0];
      if (!user)
        throw invitationError(409, 'This account has already been claimed. Please sign in.');
      await legalPolicy.recordAcknowledgment(client, user.id, versions, 'invitation');
      await client.query(
        "UPDATE leases SET status='active' WHERE tenant_id=$1 AND status='pending_verification'",
        [user.id],
      );
      await client.query(
        'UPDATE tenant_lease_invitations SET used_at=NOW() WHERE tenant_id=$1 AND used_at IS NULL',
        [user.id],
      );
      await client.query('UPDATE users SET email_verified_at=NOW() WHERE id=$1', [user.id]);
      const result = await require('../auth/sessions').issue(client, req, res, user);
      await client.query('COMMIT');
      res.status(201).json(result);
    } catch (error) {
      if (client) await client.query('ROLLBACK');
      res
        .status(error.status || 500)
        .json({
          message: error.status
            ? error.message
            : 'Could not claim the account. No changes were saved. Try again.',
        });
    } finally {
      client?.release();
    }
  },
);
module.exports = router;
