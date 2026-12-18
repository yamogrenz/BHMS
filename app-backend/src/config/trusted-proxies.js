const { isIP } = require('node:net');

// Caddy forwards one validated client address. Never trust arbitrary hop
// counts, private networks, or values supplied by a directly connected client.
function trustedProxies(value = process.env.TRUSTED_PROXY_IPS) {
  if (!value?.trim()) return 'loopback';
  const addresses = value.split(',').map(ip => ip.trim());
  if (addresses.some(ip => !isIP(ip) || ip === '0.0.0.0' || ip === '::' || ip.includes('%')))
    throw Error('TRUSTED_PROXY_IPS requires individual proxy IP addresses.');
  return addresses;
}
module.exports = { trustedProxies };
