const assert = require('node:assert/strict');
const { test } = require('node:test');
const express = require('express');
const jwt = require('jsonwebtoken');

test('visit confirmations enforce overlap and tenants control proposed changes', {
  skip: !/^kalirent_integration_[a-f0-9]{32}$/.test(process.env.DB_DATABASE || ''),
}, async t => {
  const db = require('../../src/config/database');
  process.env.JWT_SECRET = 'visit-scheduling-integration-only';
  const app = express();
  app.use(express.json());
  app.use('/visits', require('../../src/features/visits/visits.routes'));
  app.use('/team', require('../../src/features/property-team/property-team.routes')(db));
  app.use('/notifications', require('../../src/features/system/notifications.routes').router);
  app.use((error, req, res, next) => res.status(error.status || 500).json({ message: error.message }));
  const server = app.listen(0, '127.0.0.1');
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await db.end();
  });
  await new Promise(resolve => server.once('listening', resolve));

  async function user(name, role = 'owner') {
    return (await db.query(
      `INSERT INTO users(full_name,email,password_hash,role,email_verified_at,owner_verification_status)
       VALUES($1,$2,'fixture',$3,now(),$4) RETURNING id,role,full_name`,
      [name, name.toLowerCase().replaceAll(' ', '.') + '@visit-scheduling.test', role, role === 'owner' ? 'approved' : 'not_required'],
    )).rows[0];
  }
  const [owner, manager, tenant, otherTenant] = await Promise.all([
    user('Scheduling Owner'), user('Scheduling Manager'), user('Scheduling Tenant', 'tenant'),
    user('Other Scheduling Tenant', 'tenant'),
  ]);
  async function room(name) {
    return (await db.query(
      `WITH property AS (
        INSERT INTO boarding_houses(owner_id,name,address_line,barangay,status)
        VALUES($1,$2,'Test address','Estancia','approved') RETURNING id
       )
       INSERT INTO rooms(boarding_house_id,room_number,room_type,monthly_rate,capacity)
       SELECT id,'101','bedspace',1000,5 FROM property RETURNING id,boarding_house_id`,
      [owner.id, name],
    )).rows[0];
  }
  const firstRoom = await room('Schedule test A');
  const secondRoom = await room('Schedule test B');
  const day = (await db.query("SELECT to_char((now() AT TIME ZONE 'Asia/Manila')::date + 2,'YYYY-MM-DD') AS date")).rows[0].date;
  async function visit(room, time, account = tenant) {
    const { rows: [row] } = await db.query(
      `INSERT INTO visit_requests(room_id,tenant_id,preferred_visit_date,preferred_visit_time)
       VALUES($1,$2,$3,$4) RETURNING id`, [room.id, account.id, day, time],
    );
    return Number(row.id);
  }
  async function request(method, path, actor, body) {
    const response = await fetch('http://127.0.0.1:' + server.address().port + path, {
      method,
      headers: {
        Authorization: 'Bearer ' + jwt.sign({ sub: actor.id, role: actor.role }, process.env.JWT_SECRET),
        'Content-Type': 'application/json',
      },
      body: body && JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() };
  }
  const approve = (...ids) => request('PATCH', '/visits/status', owner, { ids, status: 'approved' });
  const noon = await visit(firstRoom, '12:00');
  const overlap = await visit(secondRoom, '12:15', otherTenant);

  assert.equal((await approve(noon, overlap)).status, 409, 'The conflicting bulk approval rolls back.');
  const decisions = await Promise.all([approve(noon), approve(overlap)]);
  assert.deepEqual(decisions.map(r => r.status).sort(), [200, 409]);
  const winner = decisions[0].status === 200 ? noon : overlap;
  const pending = winner === noon ? overlap : noon;
  const pendingTenant = winner === noon ? otherTenant : tenant;
  const forbiddenTenant = winner === noon ? tenant : otherTenant;
  const after = await request('GET', '/visits', owner);
  assert.equal(after.body.find(row => Number(row.id) === pending).schedule_conflict, true);
  const conflict = await request('PUT', `/visits/${pending}/proposal`, owner, {
    date: day, time: winner === noon ? '12:15' : '12:00',
  });
  assert.equal(conflict.status, 409);
  assert.deepEqual(conflict.body.suggestion, {
    date: day, time: winner === noon ? '12:30' : '12:45', minutesLater: winner === noon ? 15 : 45,
  });
  const past = await request('PUT', `/visits/${pending}/proposal`, owner, { date: '2020-01-01', time: '12:00' });
  assert.equal(past.status, 409);
  assert.match(past.body.message, /current Philippine time/);
  assert.equal(past.body.suggestion, undefined);
  const offered = await request('PUT', `/visits/${pending}/proposal`, owner, { date: day, time: '13:00' });
  assert.equal(offered.status, 200, JSON.stringify(offered.body));
  async function current(id, actor) {
    const response = await request('GET', '/visits', actor);
    assert.equal(response.status, 200);
    return response.body.find(row => Number(row.id) === id);
  }
  const proposal = (await current(pending, pendingTenant)).visit_proposal_id;
  const responsePath = `/visits/mine/${pending}/proposal`;
  assert.equal((await request('POST', responsePath, forbiddenTenant, { proposalId: proposal, accept: true })).status, 409);
  assert.equal((await approve(pending)).status, 409);

  const intervening = await visit(firstRoom, '13:15');
  assert.equal((await approve(intervening)).status, 200);
  assert.equal((await request('POST', responsePath, pendingTenant, { proposalId: proposal, accept: true })).status, 409);
  assert.equal((await current(pending, pendingTenant)).status, 'pending');
  assert.equal((await request('PUT', `/visits/${pending}/proposal`, owner, { date: day, time: '14:00' })).status, 200);
  assert.equal((await request('POST', responsePath, pendingTenant, { proposalId: proposal, accept: true })).status, 409);
  const latest = (await current(pending, pendingTenant)).visit_proposal_id;
  const accepted = await request('POST', responsePath, pendingTenant, { proposalId: latest, accept: true });
  assert.equal(accepted.status, 200, JSON.stringify(accepted.body));
  const confirmed = await current(pending, pendingTenant);
  assert.equal(confirmed.status, 'approved');
  assert.equal(confirmed.confirmed_visit_time, '14:00:00');
  assert.equal(confirmed.visit_proposal_id, null);

  await db.query(
    `WITH invitation AS (
       INSERT INTO property_manager_invitations(property_id,owner_id,email,token_hash,permissions,accepted_at)
       SELECT $1,$2,email,'scheduling-test',ARRAY['visits','manage_visits'],now() FROM users WHERE id=$3
       RETURNING id
     )
     INSERT INTO property_memberships(property_id,owner_id,manager_id,permissions,invitation_id)
     SELECT $1,$2,$3,ARRAY['visits','manage_visits'],id FROM invitation`, [secondRoom.boarding_house_id, owner.id, manager.id],
  );
  const managerVisit = await visit(secondRoom, '13:30');
  const teamPath = `/team/${secondRoom.boarding_house_id}/visits/${managerVisit}`;
  assert.equal((await request('PATCH', teamPath, manager, { status: 'approved' })).status, 200);
  assert.equal(String((await current(managerVisit, owner)).visit_host_id), String(manager.id));
  const ownerByRoom = await visit(secondRoom, '13:45', otherTenant);
  assert.equal((await approve(ownerByRoom)).status, 409, 'Different hosts cannot show the same room at once.');

  const notifications = await db.query("SELECT event_key FROM account_notifications WHERE kind='visit' AND record_id=$1 AND event_key LIKE 'visit-time-%'", [pending]);
  assert.equal(notifications.rowCount, 3);
  assert.deepEqual(notifications.rows.map(row => row.event_key).sort(),
    ['visit-time-offered:' + proposal, 'visit-time-offered:' + latest, 'visit-time-response:' + latest].sort());
  const { rows: [acceptAlert] } = await db.query(
    'SELECT message,target FROM account_notifications WHERE recipient_id=$1 AND event_key=$2',
    [owner.id, 'visit-time-response:' + latest],
  );
  assert.equal(acceptAlert.message, `${pendingTenant.full_name} accepted the proposed visit time for Room 101 (Bedspace).`);
  assert.deepEqual(acceptAlert.target, { type: 'visit', recordId: pending });

  // Simulate overlapping approvals from before the migration.
  const [legacyA, legacyB] = await Promise.all([
    visit(firstRoom, '15:00'), visit(firstRoom, '15:00', otherTenant),
  ]);
  const legacyClient = await db.connect();
  try {
    await legacyClient.query('BEGIN');
    await legacyClient.query('ALTER TABLE visit_requests DISABLE TRIGGER visit_schedule_check');
    await legacyClient.query("UPDATE visit_requests SET status='approved' WHERE id=ANY($1::bigint[])", [[legacyA, legacyB]]);
    await legacyClient.query('ALTER TABLE visit_requests ENABLE TRIGGER visit_schedule_check');
    await legacyClient.query('COMMIT');
  } catch (error) {
    await legacyClient.query('ROLLBACK');
    throw error;
  } finally {
    legacyClient.release();
  }
  assert.equal((await current(legacyA, owner)).schedule_conflict, true);
  const laterRequest = await visit(secondRoom, '15:20');
  assert.equal((await approve(laterRequest)).status, 409);
  const nextVisit = await visit(secondRoom, '15:30');
  assert.equal((await approve(nextVisit)).status, 200);
  const consecutive = await request('PUT', `/visits/${laterRequest}/proposal`, owner, { date: day, time: '15:03' });
  assert.equal(consecutive.status, 409);
  assert.deepEqual(consecutive.body.suggestion, { date: day, time: '16:00', minutesLater: 57 });
  const legacyProposalPath = `/visits/${legacyB}/proposal`;
  assert.equal((await request('PUT', legacyProposalPath, owner, { date: day, time: '16:00' })).status, 200);
  const legacyProposal = (await current(legacyB, otherTenant)).visit_proposal_id;
  assert.equal((await request('POST', `/visits/mine/${legacyB}/proposal`, otherTenant, {
    proposalId: legacyProposal, accept: false,
  })).status, 200);
  const { rows: [declineAlert] } = await db.query(
    'SELECT message FROM account_notifications WHERE recipient_id=$1 AND event_key=$2',
    [owner.id, 'visit-time-response:' + legacyProposal],
  );
  const expectedDecline = `${otherTenant.full_name} declined the proposed visit time for Room 101 (Bedspace).`;
  assert.equal(declineAlert.message, expectedDecline);

  const { rows: [oldAlert] } = await db.query(
    `INSERT INTO account_notifications(recipient_id,event_key,kind,record_id,message,target,read_at)
     VALUES($1,'visit-time-response:legacy-fixture','visit',$2,
       'The tenant declined the proposed visit time for Schedule test A.',$3,NOW())
     RETURNING id`, [owner.id, legacyB, { type: 'visit', recordId: legacyB }],
  );
  const feed = await request('GET', '/notifications', owner);
  assert.equal(feed.status, 200);
  const history = feed.body.find(row => row.id === Number(oldAlert.id));
  assert.equal(history.message, expectedDecline);
  assert.equal(history.read, true);
  assert.deepEqual(history.target, { type: 'visit', recordId: legacyB });
  assert.equal((await current(legacyA, owner)).schedule_conflict, true);
  assert.equal((await request('PUT', legacyProposalPath, owner, { date: day, time: '16:00' })).status, 200);
  assert.equal((await request('POST', `/visits/mine/${legacyB}/proposal`, otherTenant, {
    proposalId: (await current(legacyB, otherTenant)).visit_proposal_id, accept: true,
  })).status, 200);
  assert.equal((await current(legacyA, owner)).schedule_conflict, false);
  assert.equal((await current(legacyB, otherTenant)).confirmed_visit_time, '16:00:00');
});
