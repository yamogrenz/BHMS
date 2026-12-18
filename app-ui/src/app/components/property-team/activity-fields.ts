import { formatDate } from '@angular/common';

export interface ActivityField { label: string; value: string; wide?: boolean }
export type ActivityRecord = Record<string, string | number | boolean | null>;

// Visit schedules and calendar dates are wall-clock values in the Philippines.
// Only timestamps with an offset should be converted to Philippine time.
export function visitTime(value: string): string {
  return formatDate(value + 'Z', 'MMM d, y, h:mm a', 'en-US', 'UTC') + ' PHT';
}
const humanize = (value: string) => value.replaceAll('_', ' ').replace(/^./, c => c.toUpperCase());
const pesos = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' });

export function activityFields(row: ActivityRecord): ActivityField[] {
  const fields: ActivityField[] = [];
  const add = (label: string, raw: unknown, wide = false) => {
    if (raw != null && String(raw).trim()) fields.push({label, value: String(raw), wide});
  };
  const choice = (key: string) => row[key] ? humanize(String(row[key])) : '';
  const date = (value: unknown) => formatDate(value + 'T00:00:00Z', 'MMM d, y', 'en-US', 'UTC');
  const timestamp = (label: string, key: string) => {
    if (row[key]) add(label, formatDate(String(row[key]), 'MMM d, y, h:mm a', 'en-US', '+0800') + ' PHT');
  };
  const amount = (label: string, key: string) => {
    if (row[key] != null) add(label, pesos.format(Number(row[key]) / (key.endsWith('_cents') ? 100 : 1)));
  };
  add('Property name', row['name']);
  add('Street address', row['address_line']);
  add('Barangay', row['barangay']);
  add('Rules', row['rules'], true);
  add('Billing month', row['billing_month']);
  add('Tenant count', row['tenant_count']);
  amount('Electricity', 'electricity_cents');
  amount('Water', 'water_cents');
  amount('Amount', 'amount');
  add('Payment method', choice('payment_method'));
  add('Payment for', choice('payment_for'));
  add('Tenant', row['tenant_name']);
  if (row['room_number']) {
    const number = String(row['room_number']);
    add('Room', [/^room\b/i.test(number) ? number : 'Room ' + number, choice('room_type')].filter(Boolean).join(' · '));
  }
  if (row['preferred_date']) {
    add('Preferred visit', row['preferred_time'] ? visitTime(row['preferred_date'] + 'T' + row['preferred_time']) : date(row['preferred_date']));
  }
  if (row['confirmed_time']) add('Confirmed visit', visitTime(String(row['confirmed_time'])));
  if (row['pending_proposal']) add('Awaiting tenant response', visitTime(String(row['pending_proposal'])));
  add('Reference', row['public_reference'] || row['booking_reference']);
  timestamp('Requested', 'requested_at');
  add('Tenant email', row['tenant_email']);
  add('Mobile number', row['tenant_phone']);
  add('Request', row['title'], true);
  add('Category', choice('category'));
  add('Priority', choice('priority'));
  timestamp('Repair schedule', 'scheduled_at');
  add('Stay type', choice('stay_type'));
  add('Occupants', row['number_of_occupants']);
  add('Purpose', choice('primary_purpose'));
  if (row['move_in']) {
    add('Move-in', date(row['move_in']));
    add('Move-out', row['move_out'] ? date(row['move_out']) : 'Open-ended');
  }
  if (row['start_date']) {
    add('Lease start', date(row['start_date']));
    add('Lease end', row['end_date'] ? date(row['end_date']) : 'Open-ended');
  }
  add('Rent due', choice('rent_due_timing'));
  if (row['rent_due_date']) add('First due date', date(row['rent_due_date']));
  if (row['whole_room_capacity']) {
    add('Rental setup', 'Entire room');
    add('Maximum occupants', row['whole_room_capacity']);
  } else {
    add('Capacity', row['capacity']);
  }
  if (row['is_public'] != null) add('Visibility', row['is_public'] ? 'Public' : 'Hidden');
  if (row['is_furnished'] != null) add('Furnished', row['is_furnished'] ? 'Yes' : 'No');
  add('Gender preference', choice('gender_preference'));
  add('Room photos', row['photo_count']);
  if (row['room_type'] !== 'transient') amount('Monthly rent', 'monthly_rate');
  amount('Daily rate', 'nightly_rate_cents');
  amount('Stay total', 'stay_total_cents');
  amount('Security deposit', 'security_deposit');
  amount('Deposit', 'deposit_amount');
  add('Reservation status', choice('reservation_state'));
  amount('Reservation payment', 'reservation_fee_cents');
  if (Number(row['reservation_fee_cents']) > 0 && row['reservation_hold_hours']) add('Payment window', row['reservation_hold_hours'] + ' hours');
  if (row['property_rating']) add('Property rating', row['property_rating'] + ' / 5');
  if (row['room_rating']) add('Room rating', row['room_rating'] + ' / 5');
  add('Report reason', choice('report_reason'));
  add('Report decision', choice('report_decision'));
  timestamp('Edited', 'edited_at');
  timestamp('Message unsent', 'unsent_at');
  for (const [key, label] of Object.entries({
    message: 'Message', description: 'Description', notes: 'Notes', decline_reason: 'Reason for declining',
    owner_response: 'Latest response', comment: 'Review', report_details: 'Report details',
  })) add(label, row[key], true);
  return fields;
}
