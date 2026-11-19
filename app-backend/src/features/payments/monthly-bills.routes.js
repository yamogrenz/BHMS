const receiving=require('./receiving-accounts');
const express = require('express'),
  { randomUUID } = require('node:crypto');
const { authenticateToken } = require('../../shared/auth');
const { db } = require('../../shared/http-helpers');
const { cents } = require('./payment-fields');
const { validReceipt } = require('./receipt-image');
const { validDataImage } = require('../images/image-processing');
const { loadInvoices, groupedDetails } = require('./monthly-bills');
const router = express.Router();
router.use(authenticateToken);
router.use((req, res, next) =>
  req.user.role === 'tenant'
    ? next()
    : res.status(403).json({ message: 'Only tenants can submit monthly bill receipts.' }),
);
router.get('/', async (req, res) => {
  try {
    res.set('Cache-Control', 'no-store').json(await loadInvoices(db, req.user.sub));
  } catch {
    res.status(503).json({ message: 'Could not load outstanding bills. Please try again.' });
  }
});
router.post('/receipt', async (req, res) => {
  const { itemIds, amount, paymentMethod, proofImage, groupKey } = req.body;
  const reference =
    typeof req.body.referenceNumber === 'string'
      ? req.body.referenceNumber.replace(/[\s-]/g, '').toUpperCase()
      : '';
  if (
    typeof groupKey !== 'string' ||
    groupKey.length > 300 ||
    !Array.isArray(itemIds) ||
    !itemIds.length ||
    itemIds.length > 120 ||
    new Set(itemIds).size !== itemIds.length ||
    !itemIds.every(
      (id) => typeof id === 'string' && /^(rent:\d+:20\d{2}-(0[1-9]|1[0-2])|utility:\d+)$/.test(id),
    ) ||
    !['gcash', 'cash', 'bank_transfer'].includes(paymentMethod) ||
    !Number.isFinite(cents(amount)) ||
    (reference && !/^[A-Z0-9]{6,100}$/.test(reference))
  )
    return res
      .status(400)
      .json({ message: 'Choose valid bills, a payment method and an optional receipt reference.' });
  if (!validReceipt(proofImage) || !(await validDataImage(proofImage)))
    return res.status(400).json({ message: 'Upload a valid JPG, PNG or WebP receipt up to 5 MB.' });
  let client;
  try {
    client = await db.connect();
    await client.query('BEGIN');
    // Match the locks used by individual rent/utility/cash submissions. Stable order prevents deadlocks.
    await client.query(
      `SELECT bh.id FROM boarding_houses bh WHERE bh.id IN (
    SELECT r.boarding_house_id FROM bookings b JOIN rooms r ON r.id=b.room_id WHERE b.tenant_id=$1
    UNION SELECT r.boarding_house_id FROM room_utility_charges c JOIN room_utility_bills ub ON ub.id=c.bill_id JOIN rooms r ON r.id=ub.room_id WHERE c.tenant_id=$1) ORDER BY bh.id FOR UPDATE`,
      [req.user.sub],
    );
    const groups = await loadInvoices(client, req.user.sub);
    const group = groups.find(
      (g) =>
        g.key === groupKey &&
        itemIds.every((id) => g.items.some((item) => item.id === id && item.can_pay)),
    );
    if (!group)
      throw Object.assign(
        new Error(
          'The bills changed, are awaiting review, or belong to different receiving accounts. Reopen the bill summary.',
        ),
        { status: 409 },
      );
    const items = group.items.filter((i) => itemIds.includes(i.id)),
      total = items.reduce((sum, i) => sum + cents(i.amount), 0);
    if (total !== cents(amount) || total <= 0)
      throw Object.assign(new Error('The balance changed. Reload your bills before submitting.'), {
        status: 409,
      });
    const groupId = randomUUID();
    let first;
    for (let index = 0; index < items.length; index++) {
      const item = items[index];
      const payment = (
        await client.query(
          `INSERT INTO payments(booking_id,utility_charge_id,amount,payment_for,payment_method,reference_number,payment_status,submitted_by_role,rent_month,proof_image,gcash_account_name,gcash_number,receipt_group_id)
    VALUES($1,$2,$3,$4,$5,$6,'pending','tenant',$7::date,$8,$9,$10,$11) RETURNING *`,
          [
            item.booking_id,
            item.utility_charge_id || null,
            item.amount,
            item.type,
            paymentMethod,
            index === 0 ? reference || null : null,
            item.month + '-01',
            index === 0 ? proofImage : null,
            paymentMethod === 'gcash' ? group.gcash_account_name : null,
            paymentMethod === 'gcash' ? group.gcash_number : null,
            groupId,
          ],
        )
      ).rows[0];
      await receiving.capture(client,payment);
      first ??= payment;
    }
    const result = await groupedDetails(client, first);
    await client.query('COMMIT');
    res.status(201).json(result);
  } catch (error) {
    if (client) await client.query('ROLLBACK');
    res.status(error.status || (['23505', '40P01'].includes(error.code) ? 409 : 500)).json({
      message: error.status
        ? error.message
        : error.code === '23505'
          ? 'A bill or receipt reference is already pending or paid.'
          : 'Could not submit this receipt. No bills were changed.',
    });
  } finally {
    client?.release();
  }
});
module.exports = router;
