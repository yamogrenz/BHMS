const express = require("express");
const { authenticateToken } = require("../../shared/auth");
const db = require("../../config/database");
const router = express.Router();
const fingerprints = {
  profiles: `SELECT u.id,u.profile_image,u.full_name FROM users u WHERE u.id=$1 OR $2='admin'
    OR EXISTS(SELECT 1 FROM bookings b JOIN rooms r ON r.id=b.room_id JOIN boarding_houses bh ON bh.id=r.boarding_house_id WHERE (b.tenant_id=$1 AND bh.owner_id=u.id) OR (bh.owner_id=$1 AND b.tenant_id=u.id))
    OR EXISTS(SELECT 1 FROM visit_requests v JOIN rooms r ON r.id=v.room_id JOIN boarding_houses bh ON bh.id=r.boarding_house_id WHERE (v.tenant_id=$1 AND bh.owner_id=u.id) OR (bh.owner_id=$1 AND v.tenant_id=u.id))
    OR EXISTS(SELECT 1 FROM maintenance_requests m JOIN rooms r ON r.id=m.room_id JOIN boarding_houses bh ON bh.id=r.boarding_house_id WHERE (m.tenant_id=$1 AND bh.owner_id=u.id) OR (bh.owner_id=$1 AND m.tenant_id=u.id))`,
  bookings: `SELECT b.id,b.status,b.room_id,b.move_in_date,b.move_out_date,b.monthly_rate,b.deposit_amount,b.deposit_months,b.notes,b.number_of_occupants,b.updated_at FROM bookings b JOIN rooms r ON r.id=b.room_id JOIN boarding_houses bh ON bh.id=r.boarding_house_id WHERE ($2='owner' AND bh.owner_id=$1) OR ($2='tenant' AND b.tenant_id=$1)`,
  visits: `SELECT v.* FROM visit_requests v JOIN rooms r ON r.id=v.room_id JOIN boarding_houses bh ON bh.id=r.boarding_house_id WHERE ($2='owner' AND bh.owner_id=$1) OR ($2='tenant' AND v.tenant_id=$1)`,
  payments: `SELECT p.id,p.payment_status,p.amount,p.rent_month,p.reviewed_at,p.review_note,p.reference_number FROM payments p JOIN bookings b ON b.id=p.booking_id JOIN rooms r ON r.id=b.room_id JOIN boarding_houses bh ON bh.id=r.boarding_house_id WHERE ($2='owner' AND bh.owner_id=$1) OR ($2='tenant' AND b.tenant_id=$1)`,
  leases: `SELECT l.* FROM leases l WHERE ($2='owner' AND l.owner_id=$1) OR ($2='tenant' AND l.tenant_id=$1)`,
  properties: `SELECT bh.id,bh.name,bh.status,bh.updated_at,bh.gcash_account_name,bh.gcash_number,(SELECT max(i.id) FROM images i WHERE i.property_id=bh.id) AS image_version FROM boarding_houses bh WHERE $2='admin' OR ($2='owner' AND bh.owner_id=$1)`,
  rooms: `SELECT r.*, (SELECT count(*) FROM images i WHERE i.room_id=r.id) AS image_count,(SELECT max(i.id) FROM images i WHERE i.room_id=r.id) AS image_version FROM rooms r JOIN boarding_houses bh ON bh.id=r.boarding_house_id WHERE $2='owner' AND bh.owner_id=$1`,
  users: `SELECT u.id,u.full_name,u.email,u.phone_number,u.role,u.is_active,u.owner_verification_status,u.session_version,u.owner_application_status,u.owner_application_version FROM users u WHERE $2='admin'`,
  maintenance: `SELECT m.id,m.version,m.status,m.updated_at FROM maintenance_requests m JOIN rooms r ON r.id=m.room_id JOIN boarding_houses bh ON bh.id=r.boarding_house_id WHERE ($2='owner' AND bh.owner_id=$1) OR ($2='tenant' AND m.tenant_id=$1)`,
};
router.get("/revision", authenticateToken, async (req, res) => {
  try {
    const capability = (
      await db.query(
        "SELECT EXISTS(SELECT 1 FROM pg_class r JOIN pg_class u ON u.oid=to_regclass('users') WHERE r.oid=to_regclass('dashboard_revisions') AND r.relnamespace=u.relnamespace) AS ready",
      )
    ).rows[0]?.ready;
    const result = capability
      ? {
          rows: [
            Object.fromEntries(
              Object.keys(fingerprints).map((key) => [key, "0"]),
            ),
          ],
        }
      : await db.query(
          "SELECT " +
            Object.entries(fingerprints)
              .map(
                ([key, query]) =>
                  `(SELECT md5(COALESCE(jsonb_agg(to_jsonb(record) ORDER BY record.id),'[]'::jsonb)::text) FROM (${query}) record) AS "${key}"`,
              )
              .join(","),
          [req.user.sub, req.user.role],
        );
    if (capability) {
      const rows = (
        await db.query(
          "SELECT topic,version::text AS version FROM dashboard_revisions WHERE user_id=$1",
          [req.user.sub],
        )
      ).rows;
      for (const row of rows)
        if (Object.hasOwn(result.rows[0], row.topic))
          result.rows[0][row.topic] = row.version;
    }
    res.set("Cache-Control", "no-store").json({
      ...result.rows[0],
      billingDay: new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Manila",
      }).format(new Date()),
    });
  } catch {
    res
      .status(503)
      .json({ message: "Live update checks are temporarily unavailable." });
  }
});
module.exports = router;
