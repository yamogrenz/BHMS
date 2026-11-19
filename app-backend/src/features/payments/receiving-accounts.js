const { createHash } = require('node:crypto');
const fields = ['gcash_account_name', 'gcash_number', 'bank_name', 'bank_account_name', 'bank_account_number', 'preferred_payment_method', 'cash_enabled'];
const select = (alias = 'bh') => fields.map((field) => `${alias}.${field}`).join(',');
const fail = (message) => Object.assign(new Error(message), { status: 409 });
function config(row = {}) {
  return Object.fromEntries(fields.map((field) => [field, field === 'cash_enabled' ? row[field] !== false : row[field] || null]));
}
function methods(row = {}) {
  return [row.gcash_account_name && row.gcash_number && 'gcash', row.bank_name && row.bank_account_name && row.bank_account_number && 'bank_transfer', row.cash_enabled !== false && 'cash'].filter(Boolean);
}
function validate(body = {}) {
  const clean = (value) => typeof value === 'string' ? value.trim() : '';
  const value = {
    gcash_account_name: clean(body.accountName),
    gcash_number: clean(body.accountNumber).replace(/[\s-]/g, '').replace(/^\+?63/, '0'),
    bank_name: clean(body.bankName),
    bank_account_name: clean(body.bankAccountName),
    bank_account_number: clean(body.bankAccountNumber).replace(/[\s-]/g, ''),
    cash_enabled: body.cashEnabled !== false,
    preferred_payment_method: clean(body.preferredMethod),
  };
  if ((value.gcash_account_name || value.gcash_number) && !(value.gcash_account_name.length >= 2 && value.gcash_account_name.length <= 120 && /^09\d{9}$/.test(value.gcash_number)))
    return { error: 'Complete the GCash account name and an 11-digit mobile number starting with 09, or clear both fields.' };
  if ((value.bank_name || value.bank_account_name || value.bank_account_number) && !(value.bank_name.length >= 2 && value.bank_name.length <= 100 && value.bank_account_name.length >= 2 && value.bank_account_name.length <= 120 && /^\d{6,34}$/.test(value.bank_account_number)))
    return { error: 'Complete the bank name, account name and account number (6–34 digits), or clear all bank fields.' };
  const available = methods(value);
  if (!available.length) return { error: 'Add a receiving account or allow cash with receipt.' };
  value.preferred_payment_method ||= available[0];
  if (!available.includes(value.preferred_payment_method)) return { error: 'Choose a preferred method with complete receiving details.' };
  return { value: config(value) };
}
function groupKey(row) {
  // Opaque key: account numbers need not appear in identifiers, URLs or logs.
  return String(row.owner_id) + ':' + createHash('sha256').update(JSON.stringify(config(row))).digest('hex').slice(0, 32);
}
async function capture(client, payment) {
  const row = (await client.query(`SELECT p.payment_for,p.payment_method,p.submitted_by_role,b.reservation_receiving_accounts,${select()} FROM payments p JOIN bookings b ON b.id=p.booking_id JOIN rooms r ON r.id=b.room_id JOIN boarding_houses bh ON bh.id=r.boarding_house_id WHERE p.id=$1 FOR UPDATE OF bh`, [payment.id])).rows[0];
  if (!row) throw fail('Payment context changed. Reopen the payment form.');
  const receiving = ['reservation', 'transient_balance'].includes(row.payment_for) && row.reservation_receiving_accounts ? row.reservation_receiving_accounts : config(row);
  if (row.submitted_by_role === 'tenant' && !methods(receiving).includes(row.payment_method))
    throw fail('This payment method is unavailable. Reopen the form for the owner’s receiving details. If you already transferred money, contact the owner before paying again.');
  const snapshot = {
    gcash_account_name: row.payment_method === 'gcash' ? receiving.gcash_account_name : null,
    gcash_number: row.payment_method === 'gcash' ? receiving.gcash_number : null,
    bank_name: row.payment_method === 'bank_transfer' ? receiving.bank_name : null,
    bank_account_name: row.payment_method === 'bank_transfer' ? receiving.bank_account_name : null,
    bank_account_number: row.payment_method === 'bank_transfer' ? receiving.bank_account_number : null,
  };
  await client.query('UPDATE payments SET gcash_account_name=$2,gcash_number=$3,bank_name=$4,bank_account_name=$5,bank_account_number=$6 WHERE id=$1', [payment.id, ...Object.values(snapshot)]);
  Object.assign(payment, snapshot);
}
module.exports = { fields, select, config, methods, validate, groupKey, capture };
