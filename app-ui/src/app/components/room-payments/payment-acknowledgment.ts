import type { PaymentRecord } from './room-payments.component';
export function printAcknowledgment(payment: PaymentRecord): boolean {
  if (payment.payment_status !== 'paid' || payment.gateway_livemode === false) return false;
  const popup = window.open('', '_blank', 'width=720,height=850');
  if (!popup) return false;
  popup.opener = null;
  const doc = popup.document;
  doc.title = 'KALIrent payment acknowledgment';
  const style = doc.createElement('style');
  style.textContent =
    'body{font:15px system-ui,sans-serif;color:#172e32;margin:40px;line-height:1.6}h1{font-size:24px}dl{display:grid;grid-template-columns:150px 1fr;gap:12px}dt{color:#526967}dd{margin:0;font-weight:600}footer{margin-top:35px;border-top:1px solid #ccdcd4;padding-top:15px;font-size:12px}@media print{button{display:none}}';
  doc.head.append(style);
  const title = doc.createElement('h1');
  title.textContent = 'KALIrent · Payment acknowledgment';
  doc.body.append(title);
  const subtitle = doc.createElement('p');
  subtitle.textContent = (payment.public_reference || 'Payment record') + ' · Confirmed by the property owner';
  doc.body.append(subtitle);
  const list = doc.createElement('dl');
  for (const [key, value] of [
    ['Tenant', payment.tenant_name || 'Not provided'],
    ['Property', payment.boarding_house_name || 'Not provided'],
    ['Room', payment.room_number || 'Not provided'],
    ['Payment for', payment.payment_for === 'combined' ? 'Monthly bill (rent & utilities)' : payment.payment_for === 'deposit' ? 'Room deposit' : payment.payment_for === 'utility' ? 'Electricity & water' : payment.payment_for],
    ['Billing month', payment.payment_for === 'deposit' ? 'One-time payment' : payment.rent_month || 'Not provided'],
    [
      'Amount',
      new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' }).format(
        Number(payment.amount),
      ),
    ],
    ['Method', payment.payment_method || 'Not provided'],
    ['Reference', payment.reference_number || 'Not provided'],
    [
      'Confirmed',
      payment.paid_at ? new Date(payment.paid_at).toLocaleDateString('en-PH') : 'Not provided',
    ],
  ]) {
    const term = doc.createElement('dt'),
      description = doc.createElement('dd');
    term.textContent = key;
    description.textContent = value;
    list.append(term, description);
  }
  doc.body.append(list);
  if(payment.allocations?.length){const heading=doc.createElement('h2');heading.textContent='Bill breakdown';doc.body.append(heading);for(const item of payment.allocations){const line=doc.createElement('p');line.textContent=(item.room_number||'Room')+' · '+item.payment_for+' · '+item.rent_month+' · '+new Intl.NumberFormat('en-PH',{style:'currency',currency:'PHP'}).format(Number(item.amount));doc.body.append(line);}}

  const footer = doc.createElement('footer');
  footer.textContent =
    'This acknowledges an owner-confirmed payment recorded in KALIrent. It is not a tax invoice or proof of an automated bank transfer.';
  doc.body.append(footer);
  const button = doc.createElement('button');
  button.textContent = 'Print / Save PDF';
  button.onclick = () => popup.print();
  doc.body.append(button);
  popup.focus();
  popup.print();
  return true;
}
