// Owner booking actions exclude cancellation; tenancies are ended from Leases.
export const canDeleteBooking = (record: {status:string;reservation_fee_cents?:number}): boolean => !Number(record.reservation_fee_cents)&&['rejected','cancelled'].includes(record.status);
export const canSelectBooking = (record: {status:string}): boolean => record.status === 'pending' || canDeleteBooking(record);
