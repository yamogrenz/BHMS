export interface IssuedAcknowledgment {
  number: string;
  issuedAt: string;
  historical: boolean;
  tenant: string;
  tenantEmail?: string;
  owner: string;
  confirmedBy?: string;
  method?: string;
  reference?: string;
  amount: string;
  status: 'confirmed' | 'refunded' | 'partially_refunded';
  items: {
    paymentId: number;
    bookingReference?: string;
    property: string;
    room: string;
    paymentFor: string;
    period?: string;
    amount: number | string;
    billed?: number | string;
    remaining?: number | string | null;
    reservationCredit?: number;
    paidAt: string;
    confirmedAt: string;
    utility?: { electricity: number; water: number };
    status: string;
    refunds: { date: string; reason?: string }[];
  }[];
}
export function printIssuedAcknowledgment(record: IssuedAcknowledgment, popup: Window): void {
  const doc = popup.document;
  doc.body.replaceChildren();
  doc.title = record.number + ' - Payment acknowledgment';
  const style = doc.createElement('style');
  style.textContent =
    'body{font:14px/1.5 system-ui,sans-serif;color:#203a3a;max-width:750px;margin:32px auto;padding:0 20px}h1{font-size:23px;color:#11756b}h2{font-size:17px}p{margin:6px 0}section{border-top:1px solid #d6e4df;padding:14px 0;break-inside:avoid}.total{font-size:20px;font-weight:700}.note{font-size:12px;color:#647a73}.refund{color:#a13f3f}@media print{button{display:none}body{margin:0}}';
  doc.head.append(style);
  const text = (tag: string, value: string, parent: HTMLElement = doc.body, className = '') => {
    const el = doc.createElement(tag);
    el.textContent = value;
    el.className = className;
    parent.append(el);
    return el;
  };
  const money = (value: number | string) =>
    new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' }).format(Number(value));
  const date = (value: string) =>
    new Intl.DateTimeFormat('en-PH', {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: 'Asia/Manila',
    }).format(new Date(value));
  text('h1', 'KALIrent · Payment acknowledgment');
  text('p', record.number);
  text(
    'p',
    record.status.replaceAll('_', ' ').toUpperCase(),
    doc.body,
    record.status === 'confirmed' ? '' : 'refund',
  );
  text('p', 'Issued: ' + date(record.issuedAt));
  text('p', 'Tenant: ' + record.tenant);
  text('p', 'Received by: ' + record.owner);
  text('p', 'Confirmed by: ' + (record.confirmedBy || 'Not recorded'));
  text('p', 'Method: ' + (record.method || 'Not recorded'));
  text('p', 'Transaction reference: ' + (record.reference || 'Not recorded'));
  text('p', 'Amount received: ' + money(record.amount), doc.body, 'total');
  for (const item of record.items) {
    const section = text('section', '');
    text('h2', item.paymentFor + ' · ' + money(item.amount), section);
    text(
      'p',
      item.property + ' · ' + (/^room\b/i.test(item.room) ? item.room : 'Room ' + item.room),
      section,
    );
    text('p', 'Booking: ' + (item.bookingReference || 'Not recorded'), section);
    text('p', 'Billing period: ' + (item.period || 'One-time / not allocated to a month'), section);
    text('p', 'Payment recorded: ' + date(item.paidAt), section);
    text('p', 'Confirmed: ' + date(item.confirmedAt), section);
    if (item.utility)
      text(
        'p',
        'Electricity: ' +
          money(item.utility.electricity) +
          ' · Water: ' +
          money(item.utility.water),
        section,
      );
    if (Number(item.reservationCredit) > 0)
      text('p', 'Reservation credit applied: ' + money(item.reservationCredit!), section);
    text(
      'p',
      'Remaining bill balance at confirmation: ' +
        (item.remaining == null ? 'not available' : money(item.remaining)),
      section,
    );
    for (const refund of item.refunds || [])
      text(
        'p',
        'REFUND RECORDED ' + date(refund.date) + ': ' + (refund.reason || 'See payment history'),
        section,
        'refund',
      );
    if (item.status === 'refunded' && !item.refunds?.length)
      text('p', 'REFUNDED · See payment history.', section, 'refund');
  }
  if (record.historical)
    text(
      'p',
      'Created from historical payment records. Party details reflect the records available at issuance; the original remaining balance could not be reconstructed.',
      doc.body,
      'note',
    );
  text(
    'p',
    'Acknowledges the amount received, not payment of every outstanding bill. This is a payment acknowledgment, not a tax invoice. Original details are preserved; refunds are listed separately.',
    doc.body,
    'note',
  );
  const button = text('button', 'Print') as HTMLButtonElement;
  button.onclick = () => popup.print();
  popup.focus();
  popup.print();
}
