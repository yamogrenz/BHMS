const express = require('express');
const { authenticateToken } = require('../../shared/auth');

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
  return {tab,category,result,q:q.trim(),from,to,cursor};
}
const selection = `SELECT e.source||':'||e.event_id AS id,e.source,e.event_id,e.tab,e.category,
  to_char(e.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at,
  u.public_id::text AS actor_reference,COALESCE(u.full_name,CASE WHEN e.actor_id IS NULL THEN 'System / unidentified' ELSE 'Former account' END) AS actor_name,
  e.action,e.result,e.record_reference,e.details FROM admin_system_log_entries e LEFT JOIN users u ON u.id=e.actor_id`;
async function access(db, req, action, tab, target = null) {
  await db.query('INSERT INTO system_log_access_events(actor_id,action,log_tab,target_event) VALUES($1,$2,$3,$4)',[req.user.sub,action,tab,target]);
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
      const matching = `WHERE e.tab=$1 AND ($2='all' OR e.category=$2) AND ($3='all' OR e.result=$3)
        AND e.created_at >= ($4::date::timestamp AT TIME ZONE 'Asia/Manila') AND e.created_at < (($5::date+1)::timestamp AT TIME ZONE 'Asia/Manila')
        AND ($6='' OR u.full_name ILIKE '%'||$6||'%' OR u.public_id::text ILIKE '%'||$6||'%' OR e.action ILIKE '%'||$6||'%' OR e.record_reference ILIKE '%'||$6||'%')`;
      // Count all filtered matches without the cursor, in the same snapshot as the page.
      // LEFT JOIN preserves the total even when the requested page is empty.
      const rows = (await db.query(`SELECT page.*,totals.total_entries FROM
        (SELECT COUNT(*) AS total_entries FROM admin_system_log_entries e LEFT JOIN users u ON u.id=e.actor_id ${matching}) totals
        LEFT JOIN LATERAL (${selection} ${matching}
        AND ($7::timestamptz IS NULL OR (e.created_at,e.source,e.event_id) < ($7::timestamptz,$8::text,$9::text))
        ORDER BY e.created_at DESC,e.source DESC,e.event_id DESC LIMIT 26) page ON true
        ORDER BY page.created_at DESC,page.source DESC,page.event_id DESC`,
      [f.tab,f.category,f.result,f.from,f.to,search,...(f.cursor || [null,null,null])])).rows;
      const totalEntries = Number(rows[0]?.total_entries ?? 0);
      const matches = rows.filter(row=>row.id);
      const entries = matches.slice(0,25).map(({total_entries,...entry})=>entry), last = entries.at(-1);
      // Fail closed: viewing security data must leave an access record.
      await access(db,req,'logs_viewed',f.tab);
      res.json({entries,nextCursor:matches.length>25?Buffer.from(JSON.stringify([last.created_at,last.source,last.event_id])).toString('base64url'):null,totalEntries,totalPages:Math.max(1,Math.ceil(totalEntries/25)),pageSize:25,from:f.from,to:f.to});
    } catch(error) { next(error); }
  });
  router.get('/:source/:id',async(req,res,next) => {
    if (!['payment','reservation','permit','owner','maintenance','lease','lease_change','auth','access','error','property_team'].includes(req.params.source) || !/^[0-9]{1,20}$/.test(req.params.id)) return res.status(400).json({message:'Invalid log reference.'});
    try {
      const entry = (await db.query(`${selection} WHERE e.source=$1 AND e.event_id=$2`,[req.params.source,req.params.id])).rows[0];
      if (!entry) return res.status(404).json({message:'Log entry not found.'});
      await access(db,req,'log_details_viewed',entry.tab,entry.id);
      res.json(entry);
    } catch(error) { next(error); }
  });
  return router;
};
module.exports.filters = filters;
