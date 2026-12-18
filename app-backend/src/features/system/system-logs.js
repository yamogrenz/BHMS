const express = require('express');
const { authenticateToken } = require('../../shared/auth');
const { audit, fingerprint } = require('../../shared/persistent-rate-limit');
const { logError } = require('../../shared/security');

const categories = {
  activity: ['payments','reservations','permits','owner_verification','maintenance','leases','property_management'],
  security: ['authentication','log_access'],
  errors: ['system'],
};
function filters(query) {
  const tab = query.tab ?? 'activity', category = query.category ?? 'all', result = query.result ?? 'all';
  if (typeof tab !== 'string' || !Object.hasOwn(categories,tab) || typeof category !== 'string' || (category !== 'all' && !categories[tab].includes(category)) || !['all','success','failure'].includes(result)) throw Error('Invalid log filters.');
  const q = query.q ?? '';
  if (typeof q !== 'string' || q.length > 80) throw Error('Search must be 80 characters or fewer.');
  const today = new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Manila',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  const from = query.from ?? new Date(Date.parse(today)-29*86400000).toISOString().slice(0,10), to = query.to ?? today;
  const valid = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0,10) === value;
  if (!valid(from) || !valid(to) || from > to || Date.parse(to)-Date.parse(from) > 366*86400000) throw Error('Choose a valid date range of up to 366 days.');
  let cursor = null;
  if (query.cursor !== undefined) {
    if (typeof query.cursor !== 'string' || query.cursor.length > 300) throw Error('Invalid page cursor.');
    try { cursor = JSON.parse(Buffer.from(query.cursor,'base64url').toString()); } catch { throw Error('Invalid page cursor.'); }
    if (!Array.isArray(cursor) || cursor.length !== 3 || !cursor.every(item => typeof item === 'string') || !/^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/.test(cursor[0]) || !Number.isFinite(Date.parse(cursor[0])) || !/^[a-z_]{1,20}$/.test(cursor[1]) || !/^[0-9]{1,20}$/.test(cursor[2])) throw Error('Invalid page cursor.');
  }
  const group = query.group;
  if (group !== undefined && (tab !== 'security' || typeof group !== 'string' || !/^[1-9]\d{0,18}$/.test(group) || BigInt(group)>9223372036854775807n))
    throw Error('Invalid access group.');
  return {tab,category,result,q:q.trim(),from,to,cursor,group};
}
const fields = `e.source||':'||e.event_id AS id,e.source,e.event_id,e.tab,e.category,
  to_char(e.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at,
  u.public_id::text AS actor_reference,COALESCE(u.full_name,CASE WHEN e.actor_id IS NULL THEN 'System / unidentified' ELSE 'Former account' END) AS actor_name,
  e.action,e.result,e.record_reference,e.details`;
const source = 'FROM admin_system_log_entries e LEFT JOIN users u ON u.id=e.actor_id';
async function access(db, req, action, tab, target = null) {
  if (action === 'logs_viewed' && req.user.sid) {
    // Skip sequence allocation for polls. The unique index handles simultaneous first reads.
    await db.query(`INSERT INTO system_log_access_events(actor_id,action,log_tab,session_fingerprint)
      SELECT $1,'logs_viewed',$2,$3 WHERE NOT EXISTS (
        SELECT 1 FROM system_log_access_events WHERE action='logs_viewed'
          AND actor_id=$1 AND log_tab=$2 AND session_fingerprint=$3
      ) ON CONFLICT (actor_id,log_tab,session_fingerprint)
        WHERE action='logs_viewed' AND session_fingerprint IS NOT NULL DO NOTHING`,
      [req.user.sub,tab,fingerprint('log-session:'+req.user.sid)]);
    return;
  }
  await db.query('INSERT INTO system_log_access_events(actor_id,action,log_tab,target_event) VALUES($1,$2,$3,$4)',[req.user.sub,action,tab,target]);
}

// Group only routine list views. Use the latest original entry as the stable
// record link and keep the same date boundaries as the filters.
function listSource(f) {
  if (f.group) return {
    prefix: '', count: '1 AS view_count',
    from: `${source} JOIN system_log_access_events anchor ON anchor.id=$10
      AND anchor.action='logs_viewed' AND e.source='access' AND e.action='logs_viewed'
      AND e.actor_id=anchor.actor_id AND e.details->>'Log tab'=anchor.log_tab
      AND (e.created_at AT TIME ZONE 'Asia/Manila')::date=(anchor.created_at AT TIME ZONE 'Asia/Manila')::date`,
  };
  if (f.tab !== 'security' || f.category === 'authentication' || f.result === 'failure')
    return { prefix:'', count:'1 AS view_count', from:source };
  return {
    prefix: `WITH views AS (
      SELECT id::text AS event_id, count(*) OVER per_day AS view_count,
        row_number() OVER (per_day ORDER BY created_at DESC,id DESC) AS position
      FROM system_log_access_events WHERE action='logs_viewed'
        AND created_at >= ($4::date::timestamp AT TIME ZONE 'Asia/Manila')
        AND created_at < (($5::date+1)::timestamp AT TIME ZONE 'Asia/Manila')
      WINDOW per_day AS (PARTITION BY actor_id,log_tab,(created_at AT TIME ZONE 'Asia/Manila')::date)
    )`,
    count: 'COALESCE(v.view_count,1)::int AS view_count',
    from: `${source} LEFT JOIN views v ON e.source='access' AND v.event_id=e.event_id`,
    condition: "AND (e.action <> 'logs_viewed' OR v.position=1)",
  };
}
module.exports = function systemLogs(db) {
  const router = express.Router();
  router.use(authenticateToken,(req,res,next) => {
    res.set('Cache-Control','no-store');
    if (req.user.role !== 'admin') return res.status(403).json({message:'System logs are available only to administrators.'});
    next();
  });
  router.get('/',async(req,res,next) => {
    let f; try { f = filters(req.query); } catch(error) { return res.status(400).json({message:error.message}); }
    try {
      const search = f.q.replace(/[\\%_]/g,'\\$&');
      const list = listSource(f);
      const matching = `WHERE e.tab=$1 AND ($2='all' OR e.category=$2) AND ($3='all' OR e.result=$3)
        ${list.condition || ''}
        AND e.created_at >= ($4::date::timestamp AT TIME ZONE 'Asia/Manila') AND e.created_at < (($5::date+1)::timestamp AT TIME ZONE 'Asia/Manila')
        AND ($6='' OR u.full_name ILIKE '%'||$6||'%' OR u.public_id::text ILIKE '%'||$6||'%' OR e.action ILIKE '%'||$6||'%' OR e.record_reference ILIKE '%'||$6||'%')`;
      // Count all filtered matches without the cursor, in the same snapshot as the page.
      // LEFT JOIN preserves the total even when the requested page is empty.
      const rows = (await db.query(`${list.prefix} SELECT page.*,totals.total_entries,totals.failures FROM
        (SELECT COUNT(*) AS total_entries,COUNT(*) FILTER (WHERE e.result='failure') AS failures ${list.from} ${matching}) totals
        LEFT JOIN LATERAL (SELECT ${fields},${list.count} ${list.from} ${matching}
        AND ($7::timestamptz IS NULL OR (e.created_at,e.source,e.event_id) < ($7::timestamptz,$8::text,$9::text))
        ORDER BY e.created_at DESC,e.source DESC,e.event_id DESC LIMIT 26) page ON true
        ORDER BY page.created_at DESC,page.source DESC,page.event_id DESC`,
      [f.tab,f.category,f.result,f.from,f.to,search,...(f.cursor || [null,null,null]),...(f.group?[f.group]:[])])).rows;
      const totalEntries = Number(rows[0]?.total_entries ?? 0);
      const matches = rows.filter(row=>row.id);
      const entries = matches.slice(0,25).map(({total_entries,failures,...entry})=>entry), last = entries.at(-1);
      // Fail closed: viewing security data must leave an access record.
      await access(db,req,'logs_viewed',f.tab);
      res.json({entries,failures:Number(rows[0]?.failures ?? 0),nextCursor:matches.length>25?Buffer.from(JSON.stringify([last.created_at,last.source,last.event_id])).toString('base64url'):null,totalEntries,totalPages:Math.max(1,Math.ceil(totalEntries/25)),pageSize:25,from:f.from,to:f.to});
    } catch(error) { next(error); }
  });
  router.get('/:source/:id',async(req,res,next) => {
    if (!['payment','reservation','permit','owner','maintenance','lease','lease_change','auth','access','error','property_team'].includes(req.params.source) || !/^[0-9]{1,20}$/.test(req.params.id)) return res.status(400).json({message:'Invalid log reference.'});
    try {
      const entry = (await db.query(`SELECT ${fields} ${source} WHERE e.source=$1 AND e.event_id=$2`,[req.params.source,req.params.id])).rows[0];
      if (!entry) return res.status(404).json({message:'Log entry not found.'});
      await access(db,req,'log_details_viewed',entry.tab,entry.id);
      res.json(entry);
    } catch(error) { next(error); }
  });
  return router;
};
module.exports.filters = filters;
module.exports.auditDenials = db => (req,res,next) => {
  res.once('finish', () => {
    if (res.statusCode === 401 || res.statusCode === 403)
      void audit(db,req,'log_access_denied',req.sessionUser?.id ?? req.user?.sub ?? null).catch(logError);
  });
  next();
};
