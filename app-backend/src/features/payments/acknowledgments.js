const path = require('node:path');
const PDFDocument = require('pdfkit');
const { positiveId } = require('./payment-fields');
const db = require('../../config/database');

async function loadAcknowledgment(paymentId, user, database = db) {
  if (!positiveId(paymentId)) throw Object.assign(new Error('Invalid payment.'), { status: 400 });
  if (!['tenant', 'owner', 'admin'].includes(user.role))
    throw Object.assign(new Error('Payment acknowledgment not found.'), { status: 404 });
  const result = await database.query(
    `SELECT a.* FROM payment_acknowledgments a JOIN payment_acknowledgment_items i ON i.acknowledgment_id=a.id
     WHERE i.payment_id=$1 AND ($2='admin' OR ($2='tenant' AND a.tenant_id=$3) OR ($2='owner' AND a.owner_id=$3))`,
    [paymentId, user.role, user.sub],
  );
  if (!result.rowCount)
    throw Object.assign(new Error('No confirmed payment acknowledgment is available.'), {
      status: 404,
    });
  const row = result.rows[0];
  const items = (
    await database.query(
      `SELECT i.snapshot,p.payment_status AS status,
      COALESCE((SELECT jsonb_agg(jsonb_build_object('date',e.created_at,'reason',e.note) ORDER BY e.id)
        FROM payment_audit_events e WHERE e.payment_id=i.payment_id AND e.to_status='refunded'),'[]'::jsonb) AS refunds
      FROM payment_acknowledgment_items i JOIN payments p ON p.id=i.payment_id
      WHERE i.acknowledgment_id=$1 ORDER BY i.payment_id`,
      [row.id],
    )
  ).rows;
  const year = new Intl.DateTimeFormat('en', { year: 'numeric', timeZone: 'Asia/Manila' }).format(
    row.issued_at,
  );
  return {
    number: `ACK-${year}-${String(row.id).padStart(8, '0')}`,
    issuedAt: row.issued_at,
    historical: row.historical,
    ...row.party_snapshot,
    amount: (
      items.reduce((sum, i) => sum + Math.round(Number(i.snapshot.amount) * 100), 0) / 100
    ).toFixed(2),
    status: items.every((i) => i.status === 'refunded')
      ? 'refunded'
      : items.some((i) => i.status === 'refunded')
        ? 'partially_refunded'
        : 'confirmed',
    items: items.map((i) => ({ ...i.snapshot, status: i.status, refunds: i.refunds })),
  };
}
const money = (value) =>
  'PHP ' +
  Number(value).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const date = (value) =>
  value
    ? new Intl.DateTimeFormat('en-PH', {
        dateStyle: 'medium',
        timeStyle: 'short',
        timeZone: 'Asia/Manila',
      }).format(new Date(value))
    : 'Not recorded';
const label = (value) =>
  ({
    rent: 'Rent',
    deposit: 'Room deposit',
    reservation: 'Reservation payment',
    transient_balance: 'Transient stay balance',
    utility: 'Electricity and water',
    other: 'Other payment',
  })[value] || value;

function acknowledgmentPdf(record) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margin: 44,
      bufferPages: true,
      info: {
        Title: record.number + ' - Payment acknowledgment',
        Author: 'KALIrent',
        CreationDate: new Date(record.issuedAt),
        ModDate: new Date(record.issuedAt),
      },
    });
    const chunks = [];
    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    try {
      doc.font(path.resolve(__dirname, '../../assets/fonts/NotoSans.ttf'));
      const text = (value, size = 10, color = '#233c3c') =>
        doc.fillColor(color).fontSize(size).text(String(value), { lineGap: 3 });
      const field = (name, value) => text(name + ': ' + (value || 'Not recorded'));
      const room = (item) =>
        /^room\b/i.test(item.room || '') ? item.room : 'Room ' + (item.room || 'Not recorded');
      text('KALIrent', 23, '#11756b');
      text('Payment acknowledgment', 17);
      text(record.number, 11);
      text(
        'Status: ' + record.status.replaceAll('_', ' ').toUpperCase(),
        11,
        record.status === 'confirmed' ? '#11756b' : '#a13f3f',
      );
      doc.moveDown();
      field('Issued', date(record.issuedAt));
      field('Tenant', record.tenant);
      field('Received by', record.owner);
      field('Confirmed by', record.confirmedBy);
      field(
        'Method',
        { gcash: 'GCash', bank_transfer: 'Bank transfer', cash: 'Cash' }[record.method] ||
          record.method,
      );
      field('Transaction reference', record.reference);
      doc.moveDown();
      text('Amount received: ' + money(record.amount), 16, '#11756b');
      doc.moveDown();
      for (const item of record.items) {
        if (doc.y > 620) doc.addPage();
        text(label(item.paymentFor) + ' - ' + money(item.amount), 12);
        text((item.property || 'Property') + ' · ' + room(item));
        field('Booking', item.bookingReference);
        field('Billing period', item.period || 'One-time / not allocated to a month');
        field('Payment recorded', date(item.paidAt));
        field('Confirmed', date(item.confirmedAt));
        if (item.utility)
          text(
            'Electricity: ' +
              money(item.utility.electricity) +
              ' · Water: ' +
              money(item.utility.water),
          );
        if (Number(item.reservationCredit) > 0)
          text('Reservation credit applied: ' + money(item.reservationCredit));
        if (item.remaining != null)
          text('Remaining bill balance at confirmation: ' + money(item.remaining));
        else text('Remaining bill balance at confirmation: not available', 9, '#627773');
        for (const refund of item.refunds || [])
          text(
            'REFUND RECORDED ' +
              date(refund.date) +
              ': ' +
              (refund.reason || 'See payment history'),
            10,
            '#a13f3f',
          );
        if (item.status === 'refunded' && !item.refunds?.length)
          text('REFUNDED - see payment history for details.', 10, '#a13f3f');
        doc.moveDown();
      }
      if (record.historical)
        text(
          'Historical payment: this acknowledgment was created from existing records. Party details reflect the records available at issuance; the original remaining balance could not be reconstructed.',
          9,
          '#627773',
        );
      text(
        'Acknowledges the amount received, not payment of every outstanding bill. This is a payment acknowledgment, not a tax invoice. Original payment details are preserved; later refunds are listed separately.',
        9,
        '#627773',
      );
      const pages = doc.bufferedPageRange();
      for (let i = 0; i < pages.count; i++) {
        doc.switchToPage(i);
        doc
          .fillColor('#627773')
          .fontSize(8)
          .text(record.number + '  ·  ' + (i + 1) + '/' + pages.count, 44, doc.page.height - 35, {
            lineBreak: false,
          });
      }
      doc.end();
    } catch (error) {
      doc.destroy();
      reject(error);
    }
  });
}
module.exports = { loadAcknowledgment, acknowledgmentPdf };
