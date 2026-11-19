function declineReason(body) {
  const reason = body?.declineReason;
  if (typeof reason !== 'string' || reason.trim().length < 5 || reason.trim().length > 500) {
    throw Object.assign(new Error('Tell the tenant why this booking was declined (5–500 characters).'), { status: 400 });
  }
  return reason.trim();
}
module.exports = declineReason;
