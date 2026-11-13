const { limit } = require('./persistent-rate-limit');
const account = (req) =>
  String(req.body?.email || '')
    .trim()
    .toLowerCase()
    .slice(0, 254) +
  ':' +
  req.ip;
module.exports = {
  loginThrottle: [
    limit('login-ip', 60, 15 * 60000, (req) => req.ip),
    limit('login-account-ip', 10, 15 * 60000, account),
  ],
  signupThrottle: [limit('signup-ip', 30, 15 * 60000, (req) => req.ip)],
};
