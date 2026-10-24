// Retired endpoint: older clients must not bypass the lease-only lifecycle flow.
module.exports = () => async (req, res) => {
  if (req.user.role !== 'owner') return res.status(403).json({ message: 'Only property owners can manage their leases.' });
  return res.status(409).json({ message: 'Booking cancellation and termination are no longer available here. Open the Leases tab and use End lease. No records were changed.' });
};
