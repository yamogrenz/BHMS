// Owner booking actions exclude cancellation; tenancies are ended from Leases.
export const canDeleteBooking = (record: {status:string}): boolean => ['rejected','cancelled'].includes(record.status);
export const canSelectBooking = (record: {status:string}): boolean => record.status === 'pending' || canDeleteBooking(record);
