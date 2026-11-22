const crypto = require('node:crypto');
const { AsyncLocalStorage } = require('node:async_hooks');
const requestContext = new AsyncLocalStorage();
function securityHeaders(req, res, next) {
  const id = crypto.randomUUID();
  res.set({
    'X-Request-Id': id,
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(self)',
    'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
    'Cross-Origin-Resource-Policy': 'same-site',
  });
  if (process.env.NODE_ENV === 'production')
    res.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  const started = Date.now();
  res.on('finish', () => {
    if (res.statusCode >= 500)
      void require('./system-logger').error('request_failed', {
          requestId: id,
          method: req.method,
          endpoint: typeof req.route?.path === 'string' ? (req.baseUrl || '') + req.route.path : '/unmatched',
          status: res.statusCode,
          durationMs: Date.now() - started,
        });
  });
  requestContext.run({ id }, next);
}
function logError(error) {
  console.error(
    JSON.stringify({
      level: 'error',
      requestId: requestContext.getStore()?.id,
      code: error?.code || 'UNEXPECTED',
      type: error?.name || 'Error',
    }),
  );
}
function safeErrorResponses(req, res, next) {
  const json = res.json.bind(res);
  res.json = (body) =>
    res.statusCode >= 500
      ? json({
          message: 'The request could not be completed. Please try again.',
          requestId: res.get('X-Request-Id'),
        })
      : json(body);
  next();
}
module.exports = { securityHeaders, safeErrorResponses, logError };
