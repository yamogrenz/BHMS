const attempts = new Map();
const windowMs = 10 * 60 * 1000;
function merchantMutationLimit(req,res,next) {
  const now = Date.now();
  for (const [id,state] of attempts) if (state.until <= now) attempts.delete(id);
  const id = String(req.user.sub);
  const state = attempts.get(id) || { count:0,until:now+windowMs };
  if (state.count >= 10) {
    res.set('Retry-After',String(Math.ceil((state.until-now)/1000)));
    return res.status(429).json({ message:'Too many merchant configuration attempts. Wait a few minutes before trying again.' });
  }
  state.count++; attempts.set(id,state); next();
}
// Internal test helper, not exposed as an HTTP endpoint.
const clearMerchantMutationLimits = () => attempts.clear();
module.exports = { merchantMutationLimit,clearMerchantMutationLimits };
