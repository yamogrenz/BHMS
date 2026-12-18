const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');

test('verified tenant reviews respect stay eligibility, privacy, delegation and moderation', {
  skip: !/^kalirent_integration_[a-f0-9]{32}$/.test(process.env.DB_DATABASE || ''),
}, async (t) => {
  const db = require('../../src/config/database');
  const express = require('express');
  const jwt = require('jsonwebtoken');
  process.env.JWT_SECRET = 'reviews-integration-fixture';
  const one = async (sql, values = []) => (await db.query(sql, values)).rows[0];

  const user = (role) => one(`
    INSERT INTO users(full_name,email,password_hash,role,email_verified_at,owner_verification_status)
    VALUES('Review fixture',$1,'fixture',$2,NOW(),$3) RETURNING id,email,role`,
    [randomUUID() + '@example.test', role, role === 'owner' ? 'approved' : 'not_required']);
  const [owner, manager, outsider, tenant, stranger, admin] = await Promise.all([
    user('owner'), user('owner'), user('owner'), user('tenant'), user('tenant'), user('admin'),
  ]);
  const house = await one(`
    INSERT INTO boarding_houses(owner_id,name,address_line,barangay,status,permit_verified_year)
    VALUES($1,'Reviews House','Fixture street','Estancia','approved',
      EXTRACT(YEAR FROM NOW() AT TIME ZONE 'Asia/Manila')::int) RETURNING id`, [owner.id]);
  const room = await one(`
    INSERT INTO rooms(boarding_house_id,room_number,room_type,monthly_rate,capacity)
    VALUES($1,'R-101','single',1000,1) RETURNING id`, [house.id]);
  const invitation = await one(`
    INSERT INTO property_manager_invitations(property_id,owner_id,email,token_hash,permissions,accepted_at)
    VALUES($1,$2,$3,$4,ARRAY['rooms'],NOW()) RETURNING id`,
    [house.id, owner.id, manager.email, randomUUID()]);
  await db.query(`
    INSERT INTO property_memberships(property_id,owner_id,manager_id,invitation_id,permissions)
    VALUES($1,$2,$3,$4,ARRAY['rooms'])`, [house.id, owner.id, manager.id, invitation.id]);

  async function monthly(status, endDaysAgo, leaseStatus = 'ended') {
    const booking = await one(`
      INSERT INTO bookings(booking_reference,room_id,tenant_id,move_in_date,monthly_rate,status)
      VALUES($1,$2,$3,CURRENT_DATE-60,1000,$4) RETURNING id`,
      ['RV-' + randomUUID().slice(0, 20), room.id, tenant.id, status]);
    if (leaseStatus) await db.query(`
      INSERT INTO leases(booking_id,tenant_id,owner_id,room_id,start_date,end_date,monthly_rate,status)
      VALUES($1,$2,$3,$4,CURRENT_DATE-60,(NOW() AT TIME ZONE 'Asia/Manila')::date-$5::int,1000,$6)`,
      [booking.id, tenant.id, owner.id, room.id, endDaysAgo, leaseStatus]);
    return '/eligibility/monthly/' + booking.id;
  }

  const transient = await one(`
    INSERT INTO bookings(booking_reference,room_id,tenant_id,move_in_date,move_out_date,monthly_rate,status,
      stay_type,nightly_rate_cents,stay_nights,stay_total_cents,check_in_time,check_out_time,reservation_fee_cents)
    VALUES($1,$2,$3,CURRENT_DATE-2,CURRENT_DATE-1,0,'completed','transient',50000,1,50000,'14:00','12:00',50000)
    RETURNING id`, ['RV-' + randomUUID().slice(0, 20), room.id, tenant.id]);
  const verifiedStay = '/eligibility/transient/' + transient.id;
  const verifiedLease = await monthly('completed', 0);
  const expiredLease = await monthly('completed', 32);
  const activeLease = await monthly('confirmed', -10, 'active');
  const cancelled = await monthly('cancelled', 0, null);
  const pending = await monthly('pending', 0, null);

  const app = express();
  app.use(express.json());
  app.use('/reviews', require('../../src/features/reviews/reviews.routes')(db));
  app.use((error, _req, res, _next) => res.status(error.status || 500).json({ message: error.message }));
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    await db.end();
  });
  async function request(path, actor, method = 'GET', body) {
    const headers = actor ? {
      Authorization: 'Bearer ' + jwt.sign({ sub: actor.id, role: actor.role }, process.env.JWT_SECRET),
    } : {};
    const response = await fetch('http://127.0.0.1:' + server.address().port + '/reviews' + path, {
      method, headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() };
  }

  assert.equal((await request(verifiedLease, stranger)).status, 404);
  assert.equal((await request(verifiedLease, owner)).status, 403);
  assert.equal((await request(verifiedLease)).status, 401);
  assert.equal((await request(expiredLease, tenant)).body.state, 'expired');
  for (const path of [verifiedStay, activeLease, pending, cancelled]) {
    assert.equal((await request(path, tenant)).body.state, 'unavailable');
    assert.equal((await request(path, tenant, 'POST', { propertyRating: 5 })).status, 409);
  }
  assert.equal((await request(verifiedLease, tenant)).body.state, 'eligible');
  assert.equal((await request(verifiedLease, tenant, 'POST', { propertyRating: 0 })).status, 400);
  assert.equal((await request(verifiedLease, tenant, 'POST', { propertyRating: 5, roomRating: 6 })).status, 400);
  assert.equal((await request(verifiedLease, tenant, 'POST', { propertyRating: 5, comment: 'Contact a@example.test.' })).status, 400);

  const ratings = { propertyRating: 5, roomRating: 3, comment: 'Clean shared areas, noisy room.' };
  const [first, duplicate] = await Promise.all([
    request(verifiedLease, tenant, 'POST', ratings), request(verifiedLease, tenant, 'POST', ratings),
  ]);
  assert.deepEqual([first.status, duplicate.status].sort(), [201, 409]);
  const review = first.status === 201 ? first.body.id : duplicate.body.id;
  assert.equal((await request(verifiedLease, tenant)).body.state, 'submitted');

  await db.query(`
    INSERT INTO reservation_audit_events(booking_id, actor_id, action, note)
    VALUES($1,$2,'completed','Guest checked out.')`, [transient.id, owner.id]);
  assert.equal((await request(verifiedStay, tenant)).body.state, 'eligible');
  assert.equal((await request(verifiedStay, tenant, 'POST', { propertyRating: 2 })).status, 201);
  const houseUrl = '/properties/' + house.id, roomUrl = '/rooms/' + room.id;
  const publicHouse = (await request(houseUrl)).body;
  assert.deepEqual(publicHouse.summary, { average: 3.5, count: 2 });
  assert.deepEqual(publicHouse.records.map(row => row.stayType).sort(), ['monthly', 'transient']);
  const publicRoom = (await request(roomUrl)).body;
  assert.deepEqual(publicRoom.summary, { average: 3, count: 1 });
  assert.deepEqual(Object.keys(publicRoom.records[0]).sort(), ['comment', 'id', 'month', 'rating', 'stayType']);
  await db.query('UPDATE rooms SET is_public=FALSE WHERE id=$1', [room.id]);
  assert.equal((await request(roomUrl)).status, 404);
  assert.equal((await request(houseUrl)).body.summary.count, 2);
  await db.query('UPDATE rooms SET is_public=TRUE WHERE id=$1', [room.id]);

  assert.equal((await request('/management', outsider)).body.records.length, 0);
  assert.equal((await request('/management', owner)).body.records.length, 2);
  assert.equal((await request('/management?property=' + house.id, manager)).status, 403);
  assert.equal((await request('/' + review + '/report', manager, 'POST', { reason: 'spam' })).status, 403);
  await db.query("UPDATE property_memberships SET permissions=ARRAY['rooms','reviews'] WHERE manager_id=$1 AND property_id=$2", [manager.id, house.id]);
  assert.equal((await request('/management?property=' + house.id, manager)).body.records.length, 2);
  assert.equal((await request('/management?property=' + house.id, outsider)).status, 403);
  const reportUrl = '/' + review + '/report', moderationUrl = '/' + review + '/moderation';
  assert.equal((await request(reportUrl, outsider, 'POST', { reason: 'spam' })).status, 403);
  assert.equal((await request(reportUrl, manager, 'POST', { reason: 'other', details: 'Please check this.' })).status, 201);
  assert.equal((await request(reportUrl, manager, 'POST', { reason: 'other' })).status, 409);
  const reported = (await request('/management', owner)).body.records.find(row => row.id === review);
  assert.equal(reported.manager_activity[0].action, 'review_reported');
  const activity = await require('../../src/features/property-team/activity-details').activityDetails(
    db, house.id, reported.manager_activity[0].id, { role: 'owner', sub: owner.id },
  );
  assert.equal(activity.record.report_details, 'Please check this.');
  const alerts = await db.query("SELECT message FROM account_notifications WHERE recipient_id=$1 AND kind='review'", [owner.id]);
  assert.equal(alerts.rowCount, 1);
  assert.match(alerts.rows[0].message, /reported a review/);
  assert.equal((await request('/moderation', manager)).status, 403);
  assert.equal((await request(moderationUrl, owner, 'PATCH', { decision: 'hidden', note: 'Unauthorized' })).status, 403);
  assert.equal((await request('/moderation', admin)).body.records[0].reports.length, 1);
  assert.equal((await request(moderationUrl, admin, 'PATCH', { decision: 'dismissed', note: 'No violation in this review.' })).status, 200);
  assert.equal((await request(houseUrl)).body.summary.count, 2);
  assert.equal((await request(reportUrl, owner, 'POST', { reason: 'private_information' })).status, 201);
  assert.equal((await request(moderationUrl, admin, 'PATCH', { decision: 'hidden', note: 'Contains private personal information.' })).status, 200);
  assert.deepEqual((await request(houseUrl)).body.summary, { average: 2, count: 1 });
  assert.deepEqual((await request(roomUrl)).body.summary, { average: null, count: 0 });
  assert.equal((await request('/moderation', admin)).body.records.length, 0);
  assert.equal((await request(verifiedLease, tenant, 'POST', ratings)).status, 409);
  await db.query('UPDATE property_memberships SET revoked_at=NOW() WHERE manager_id=$1', [manager.id]);
  assert.equal((await request('/management?property=' + house.id, manager)).status, 403);
});
