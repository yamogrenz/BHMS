export interface BookingFlowRecord {
  status: string;
  stay_type?: string;
  reservation_fee_cents?: number;
  reservation_state?: string;
  reservation_expires_at?: string;
  decline_reason?: string | null;
}
export function bookingStatusLabel(status: string): string {
  return ({pending:'Pending',awaiting_payment:'Awaiting payment',payment_review:'Payment under review',confirmed:'Confirmed',checked_in:'Checked in',completed:'Completed',rejected:'Declined',cancelled:'Cancelled',expired:'Expired'} as Record<string,string>)[status] || status.replaceAll('_',' ');
}
export function nextBookingAction(record: BookingFlowRecord, owner = false): string {
  if (record.reservation_state === 'refund_required') return owner ? 'Return funds and record the refund' : 'View your refund status';
  if (record.reservation_state === 'refund_review') return owner ? 'Review the received payment' : 'Payment needs review; no spot is held';
  if (record.status === 'pending') return owner ? 'Review dates, availability and agreed price' : 'Awaiting owner approval · No payment due yet';
  if (record.status === 'awaiting_payment') return owner ? 'Waiting for payment proof' : 'Pay the agreed amount and submit proof';
  if (record.status === 'payment_review') return owner ? 'Check your transaction history and verify funds' : 'Proof submitted · Do not pay again';
  if (record.status === 'confirmed') return record.stay_type === 'transient' ? 'Review the remaining balance before move-in' : owner ? 'Prepare the room and review the lease' : 'Review your lease and move-in plans';
  if (record.status === 'checked_in') return owner ? 'Manage this stay until check-out' : 'View your stay details';
  if (record.status === 'rejected') return 'View the reason from the owner';
  if (record.status === 'expired') return 'The unpaid hold ended · No spot is held';
  return 'View booking and payment history';
}
