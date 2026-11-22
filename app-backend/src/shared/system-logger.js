// Keep operational diagnostics out of business history. Never accept raw errors,
// request bodies, headers, query strings or email provider responses here.
const events = new Set(['request_failed','auth_mail_failed','owner_mail_failed','reservation_worker_failed','permit_worker_failed','waitlist_worker_failed']);
function createLogger({ db = null, output = console, now = Date.now } = {}) {
  let pending = 0, budgetStart = now(), written = 0, warned = false;
  return {
    async error(event, context = {}) {
      if (!events.has(event)) return;
      const entry = {level:'error',event};
      if (/^[0-9a-f-]{36}$/i.test(context.requestId || '')) entry.requestId = context.requestId;
      if (['GET','POST','PUT','PATCH','DELETE','HEAD','OPTIONS'].includes(context.method)) entry.method = context.method;
      // Route templates supplied by Express, not the requested URL.
      if (typeof context.endpoint === 'string' && /^\/[a-zA-Z0-9_/:.-]{0,160}$/.test(context.endpoint)) entry.endpoint = context.endpoint;
      if (Number.isInteger(context.status) && context.status >= 500 && context.status <= 599) entry.status = context.status;
      if (Number.isFinite(context.durationMs) && context.durationMs >= 0) entry.durationMs = Math.min(2147483647,Math.floor(context.durationMs));
      output.error(JSON.stringify(entry));
      if (now()-budgetStart >= 60000) { budgetStart=now(); written=0; }
      // Console still records every failure; bound DB writes during an outage/attack.
      if (!db || pending >= 4 || written >= 60) return;
      pending++; written++;
      try {
        await db.query(`INSERT INTO system_error_events(event,request_id,method,endpoint,status,duration_ms)
          VALUES($1,$2,$3,$4,$5,$6)`,[event,entry.requestId || null,entry.method || null,entry.endpoint || null,entry.status || null,entry.durationMs ?? null]);
        warned=false;
      } catch {
        if (!warned) output.error(JSON.stringify({level:'error',event:'system_log_storage_unavailable'}));
        warned=true;
      } finally { pending--; }
    },
  };
}
let logger = createLogger();
module.exports = {
  createLogger,
  configure(db) { logger = createLogger({db}); },
  error(event,context) { return logger.error(event,context); },
  async cleanup(db) {
    await db.query("DELETE FROM system_error_events WHERE created_at<NOW()-INTERVAL '90 days'");
    await db.query("DELETE FROM system_log_access_events WHERE created_at<NOW()-INTERVAL '90 days'");
  },
};
