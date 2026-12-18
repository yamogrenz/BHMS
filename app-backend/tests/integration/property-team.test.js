const { test } = require('node:test'),
  assert = require('node:assert/strict');
const { randomUUID, randomBytes } = require('node:crypto');
require('../helpers/password-breach-mock');
test(
  'property delegation enforces invitation identity, property scope, permissions, true ownership and immediate revocation',
  {
    skip: !/^kalirent_integration_[a-f0-9]{32}$/.test(process.env.DB_DATABASE || ''),
  },
  async (t) => {
    const pool = require('../../src/config/database'),
      express = require('express'),
      jwt = require('jsonwebtoken');
    const fs = require('node:fs/promises');
    const path = require('node:path');
    const os = require('node:os');
    const previousUploadDirectory = process.env.UPLOAD_DIRECTORY;
    const uploadDirectory = await fs.mkdtemp(path.join(os.tmpdir(), 'kalirent-team-photos-'));
    process.env.UPLOAD_DIRECTORY = uploadDirectory;
    const unique = randomUUID().slice(0, 8);
    let server;
    t.after(async () => {
      if (server) await new Promise((resolve) => server.close(resolve));
      await pool.end();
      if (previousUploadDirectory === undefined) delete process.env.UPLOAD_DIRECTORY;
      else process.env.UPLOAD_DIRECTORY = previousUploadDirectory;
      await fs.rm(uploadDirectory, { recursive: true });
    });
    process.env.JWT_SECRET = 'property-team-integration-only-secret';
    process.env.AUTH_DATA_KEY = '11'.repeat(32);
    process.env.APP_PUBLIC_URL = 'http://localhost:4200';
    process.env.RESEND_API_KEY = 'test-no-delivery';
    process.env.INVITATION_EMAIL_FROM = 'test@example.test';
    async function user(name, role = 'owner', approved = true) {
      return (
        await pool.query(
          `INSERT INTO users(full_name,email,password_hash,role,email_verified_at,owner_verification_status)
  VALUES($1,$2,'fixture',$3,NOW(),$4) RETURNING id,email,role`,
          [
            name,
            (unique + '-' + name + '@example.test').toLowerCase(),
            role,
            role === 'owner' ? (approved ? 'approved' : 'pending') : 'not_required',
          ],
        )
      ).rows[0];
    }
    const owner = await user('Owner'),
      manager = await user('Manager'),
      other = await user('OtherOwner'),
      pending = await user('Applicant', 'owner', false),
      tenant = await user('Tenant', 'tenant'),
      tenant2 = await user('SecondTenant', 'tenant');
    async function property(actor, name) {
      return (
        await pool.query(
          `INSERT INTO boarding_houses(owner_id,name,address_line,barangay,status,permit_verified_year)
 VALUES($1,$2,'Fixture street','Estancia','approved',EXTRACT(YEAR FROM NOW() AT TIME ZONE 'Asia/Manila')::int) RETURNING id`,
          [actor.id, name],
        )
      ).rows[0];
    }
    const a = await property(owner, 'TEAM-A-' + unique),
      b = await property(other, 'TEAM-B-' + unique);
    async function room(property, number) {
      return (
        await pool.query(
          "INSERT INTO rooms(boarding_house_id,room_number,room_type,monthly_rate,capacity) VALUES($1,$2,'bedspace',1000,5) RETURNING id",
          [property.id, number],
        )
      ).rows[0];
    }
    const roomA = await room(a, '101'),
      roomB = await room(b, '201');
    async function booking(room, actor) {
      return (
        await pool.query(
          `INSERT INTO bookings(booking_reference,room_id,tenant_id,move_in_date,monthly_rate)
 VALUES($1,$2,$3,CURRENT_DATE+30,1000) RETURNING id`,
          ['BK-' + randomBytes(9).toString('hex'), room.id, actor.id],
        )
      ).rows[0];
    }
    const first = await booking(roomA, tenant),
      second = await booking(roomA, tenant2),
      foreign = await booking(roomB, tenant2);
    const visit = (
      await pool.query(
        "INSERT INTO visit_requests(room_id,tenant_id,preferred_visit_date,preferred_visit_time) VALUES($1,$2,CURRENT_DATE+5,'11:00') RETURNING id",
        [roomA.id, tenant.id],
      )
    ).rows[0];
    const history = await booking(roomA, tenant);
    const historyLease = (
      await pool.query(
        `INSERT INTO leases(booking_id,tenant_id,owner_id,room_id,start_date,end_date,monthly_rate,status) VALUES($1,$2,$3,$4,CURRENT_DATE-60,CURRENT_DATE-30,1000,'ended') RETURNING id`,
        [history.id, tenant.id, owner.id, roomA.id],
      )
    ).rows[0];
    const maintenance = (
      await pool.query(
        `INSERT INTO maintenance_requests(lease_id,tenant_id,owner_id,room_id,client_request_id,title,description,category,priority) VALUES($1,$2,$3,$4,$5,'Leaking tap','Fixture issue','plumbing','normal') RETURNING id`,
        [historyLease.id, tenant.id, owner.id, roomA.id, randomUUID()],
      )
    ).rows[0];
    const app = express();
    app.use(express.json());
    app.use('/auth', require('../../src/features/auth/registration.routes'));
    app.use('/users', require('../../src/features/users/users.routes'));
    app.use('/team', require('../../src/features/property-team/property-team.routes')(pool));
    app.use('/messages', require('../../src/features/messages/messages.routes'));
    app.use('/bookings', require('../../src/features/bookings/bookings.routes'));
    app.use('/visits', require('../../src/features/visits/visits.routes'));
    app.use('/maintenance', require('../../src/features/maintenance/maintenance.routes'));
    app.use('/notifications', require('../../src/features/system/notifications.routes').router);
    app.use('/rooms', require('../../src/features/rooms/rooms.routes'));
    app.use('/leases', require('../../src/features/leases/leases.routes'));
    app.use('/payments', require('../../src/features/payments/payments.routes'));
    app.use('/images', require('../../src/features/images/images.routes'));
    app.use((error, req, res, next) => {
      if (!error.status) console.error('property-team-test:', error.message);
      res.status(error.status || 500).json({ message: error.message });
    });
    server = app.listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    const origin = 'http://127.0.0.1:' + server.address().port + '/team';
    async function request(method, path, actor = owner, body) {
      const res = await fetch(origin + path, {
        method,
        headers: {
          Authorization:
            'Bearer ' + jwt.sign({ sub: actor.id, role: actor.role }, process.env.JWT_SECRET),
          'Content-Type': 'application/json',
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      return { status: res.status, body: await res.json() };
    }
    async function ok(method, path, actor, body) {
      const res = await request(method, path, actor, body);
      assert.equal(res.status, 200, JSON.stringify(res.body));
      return res.body;
    }
    const all = Object.keys(require('../../src/features/property-team/access').capabilities);
    const recordAudience = {ownerId:owner.id, record:{kind:'booking', id:first.id}};
    const audience = () => ok('POST','/message-audience',tenant,recordAudience);
    try {
      const solo = await audience();
      assert.equal(solo.hasManager,false);
      assert.equal(solo.owner.full_name,'Owner');
      assert.equal((await request('POST','/message-audience',tenant2,recordAudience)).status,404);
      assert.equal((await request('POST','/message-audience',manager,recordAudience)).status,403);
      assert.equal((await request('POST','/record-inquiries',tenant,{
        ...recordAudience,body:'Private only',inquiryKey:randomUUID(),
      })).body.code,'OWNER_ONLY');
      assert.equal((await request('POST','/'+a.id+'/threads',tenant,{})).status,409);
      const privateChat = await ok('POST','/../messages/conversations',tenant2,{contactId:solo.owner.public_id});
      const privatePath = '/../messages/conversations/'+privateChat.id+'/messages';
      assert.equal((await request('POST',privatePath,tenant2,{body:'Before delegation',clientMessageId:randomUUID()})).status,201);
      assert.equal((await request('GET', `/${a.id}/records/rooms`, manager)).status, 403);
      assert.equal(
        (
          await request('POST', `/${a.id}/invitations`, other, {
            email: manager.email,
            permissions: all,
          })
        ).status,
        403,
      );
      assert.equal(
        (
          await request('POST', `/${a.id}/invitations`, owner, {
            email: manager.email,
            permissions: ['refunds'],
          })
        ).status,
        400,
      );
      assert.equal(
        (
          await request('POST', `/${a.id}/invitations`, owner, {
            email: manager.email,
            permissions: ['edit_rooms'],
          })
        ).status,
        400,
      );
      await ok('POST', `/${a.id}/invitations`, owner, { email: manager.email, permissions: all });
      const invitation = (await ok('GET', '/invitations/pending', manager))[0];
      assert.equal(Number(invitation.property_id), Number(a.id));
      assert.equal((await ok('GET', '/invitations/pending', other)).length, 0);
      assert.equal(
        (await request('POST', '/invitations/accept', other, { invitationId: invitation.id }))
          .status,
        409,
      );
      assert.equal(
        (await request('POST', '/invitations/accept', pending, { invitationId: invitation.id }))
          .status,
        403,
      );
      const outbox = (
        await pool.query(
          "SELECT id,payload FROM auth_mail_outbox WHERE kind='notice' ORDER BY created_at DESC",
        )
      ).rows;
      const { open } = require('../../src/shared/secret-box');
      const payload = outbox
        .map((job) => JSON.parse(open(job.payload, 'auth-mail:' + job.id).toString()))
        .find((job) => job.email === manager.email);
      assert(payload.text.includes('/manager-invitation#invitation='));
      const token = /invitation=([A-Za-z0-9_-]{43})/.exec(payload.text)[1];
      const newEmail=unique+'-new-manager@example.test';
      await ok('POST',`/${a.id}/invitations`,owner,{email:newEmail,permissions:['rooms']});
      const job=(await pool.query("SELECT id,payload FROM auth_mail_outbox WHERE kind='notice' ORDER BY created_at DESC LIMIT 1")).rows[0];
      const newToken=/invitation=([A-Za-z0-9_-]{43})/.exec(JSON.parse(open(job.payload,'auth-mail:'+job.id)).text)[1];
      const signup={email:newEmail,fullName:'Invited Example',phoneNumber:'09171234567',password:'invited-sunrise-river-passphrase',role:'owner',managerInvitation:newToken,legal:require('../helpers/legal-fixture').acknowledgment()};
      async function registration(path,body){const r=await fetch(origin.replace('/team','')+'/auth/'+path,{method:'POST',headers:{'Content-Type':'application/json',Origin:'http://localhost:4200','X-KALIrent-Session':'1'},body:JSON.stringify(body)});return {status:r.status,body:await r.json()};}
      assert.equal((await registration('signup',{...signup,email:unique+'-wrong@example.test'})).status,409);
      assert.equal((await registration('signup',{...signup,role:'tenant'})).status,400);
      const pendingSignup=await registration('signup',signup);
      assert.equal(pendingSignup.status,202,JSON.stringify(pendingSignup.body));
      const created=await require('../helpers/auth-fixture').registration(pool,pendingSignup.body,body=>registration('verify-registration',body));
      assert.equal(created.status,201,JSON.stringify(created.body));
      assert.equal(created.body.user.account_type,'manager');
      assert.equal(created.body.user.role,'owner');
      const admin = await user('DirectoryAdmin', 'admin');
      const adminHeaders = { Authorization: 'Bearer ' + jwt.sign({sub:admin.id,role:'admin'},process.env.JWT_SECRET) };
      const directoryResponse = await fetch(origin.replace('/team','')+'/users', {headers:adminHeaders});
      assert.equal(directoryResponse.status,200);
      const directory = await directoryResponse.json();
      const listedManager = directory.find(account=>Number(account.id)===Number(created.body.user.id));
      assert.equal(listedManager.account_type,'manager');
      assert.equal(listedManager.onboarding_profile,undefined);
      assert.equal(directory.find(account=>Number(account.id)===Number(owner.id)).account_type,'owner');
      const detailResponse = await fetch(origin.replace('/team','')+'/users/'+created.body.user.public_id, {headers:adminHeaders});
      assert.equal(detailResponse.status,200);
      assert.equal((await detailResponse.json()).account_type,'manager');
      assert.equal((await pool.query('SELECT onboarding_profile FROM users WHERE email=$1',[newEmail])).rows[0].onboarding_profile.applicantType,'manager');
      assert.equal((await pool.query('SELECT 1 FROM property_memberships WHERE manager_id=$1',[created.body.user.id])).rowCount,0);
      assert.equal((await request('POST','/invitations/preview',owner,{token:'invalid'})).status,400);
      const preview = await ok('POST','/invitations/preview',owner,{token});
      assert.equal(preview.email,manager.email);
      assert.deepEqual([...preview.permissions].sort(), [...all].sort());
      assert(preview.expires_at);
      assert.equal(preview.token_hash,undefined);
      assert.equal((await request('POST','/invitations/prepare',pending,{invitationId:invitation.id})).status,409);
      await ok('POST',`/${a.id}/invitations`,owner,{email:pending.email,permissions:['rooms']});
      const pendingInvite=(await ok('GET','/invitations/pending',pending))[0];
      await pool.query("UPDATE users SET owner_application_status='draft' WHERE id=$1",[pending.id]);
      await ok('POST','/invitations/prepare',pending,{invitationId:pendingInvite.id});
      assert.equal((await pool.query('SELECT onboarding_profile FROM users WHERE id=$1',[pending.id])).rows[0].onboarding_profile.applicantType,'manager');
      assert.equal((await request('GET',`/${a.id}/records/rooms`,pending)).status,403,'Preparing identity verification does not grant access');
      await ok('DELETE',`/${a.id}/invitations/${pendingInvite.id}`,owner);
      assert.equal((await request('POST','/invitations/prepare',pending,{invitationId:pendingInvite.id})).status,409);
      assert.equal(
        (
          await pool.query('SELECT 1 FROM property_manager_invitations WHERE token_hash=$1', [
            token,
          ])
        ).rowCount,
        0,
        'plain token is never stored',
      );
      await ok('POST', '/invitations/accept', manager, { token });
      assert.equal((await request('POST','/invitations/preview',owner,{token})).status,409);
      assert.equal(
        (await request('POST', '/invitations/accept', manager, { token })).status,
        409,
        'single-use invitation',
      );
      let mine = await ok('GET', '/properties', manager);
      assert.equal(mine.length, 1);
      assert.equal(mine[0].relationship, 'manager');
      assert.equal(mine[0].owner_name, 'Owner');
      const badges = `/${a.id}/tab-counts`;
      const initial = await ok('GET', badges, manager);
      assert.deepEqual(initial.counts, { rooms: 0, bookings: 0, visits: 0, maintenance: 0,
        leases: 0, payments: 0, messages: 0, reviews: 0 }, 'pre-invitation records are not new');
      assert.equal((await request('GET', badges, owner)).status, 403);
      assert.equal((await request('GET', `/${b.id}/tab-counts`, manager)).status, 403);
      assert.equal((await request('POST', badges + '/seen', manager, { section: 'overview', through: initial.through })).status, 400);
      assert.deepEqual(await ok('GET', `/${a.id}/overview`, manager), { bookings: 3, visits: 0, maintenance: 1 });
      assert.equal((await request('GET', `/${b.id}/overview`, manager)).status, 403);
      for (const [kind, count] of [['bookings', 3], ['visits', 0], ['maintenance', 1]]) {
        const queue = await ok('GET', `/${a.id}/records/${kind}?filter=overview`, manager);
        assert.equal(queue.records.length, count);
      }
      await pool.query(`INSERT INTO visit_requests(room_id,tenant_id,preferred_visit_date,preferred_visit_time,status)
        VALUES($1,$2,(NOW() AT TIME ZONE 'Asia/Manila')::date,'09:15','approved')`, [roomA.id, tenant2.id]);
      assert.equal((await ok('GET', `/${a.id}/overview`, manager)).visits, 1);
      const acknowledge = through => ok('POST', badges + '/seen', manager, { section: 'visits', through });
      await acknowledge(initial.through);
      const visitBadges = await ok('GET', badges, manager);
      assert.equal(visitBadges.counts.visits, 1, 'a late acknowledgment preserves newer visits');
      await acknowledge(visitBadges.through);
      await acknowledge(initial.through);
      assert.equal((await ok('GET', badges, manager)).counts.visits, 0);
      const today = await ok('GET', `/${a.id}/records/visits?filter=overview`, manager);
      assert.equal(today.records.length, 1);
      assert.equal(today.records[0].tenant_name, 'SecondTenant');
      const rooms = await ok('GET', `/${a.id}/records/rooms`, manager);
      assert.equal(rooms.records.length, 1);
      assert.equal(rooms.records[0].available_slots, 5);
      assert.deepEqual(rooms.records[0].image_urls, []);
      for (const kind of ['bookings', 'visits', 'maintenance', 'leases', 'payments'])
        await ok('GET', `/${a.id}/records/${kind}`, manager);
      assert.equal((await request('GET', `/${b.id}/records/rooms`, manager)).status, 403);
      assert.equal((await request('GET', `/${a.id}/team`, manager)).status, 403);
      assert.equal(
        (
          await request('PATCH', `/${a.id}/rooms/${roomB.id}`, manager, {
            description: 'Wrong property',
            isPublic: false,
          })
        ).status,
        404,
      );
      assert.equal(
        (
          await request('PATCH', `/${a.id}/rooms/${roomA.id}`, manager, {
            description: 'Attempt price override',
            isPublic: true,
            monthly_rate: 1,
          })
        ).status,
        400,
      );
      await ok('PATCH', `/${a.id}/rooms/${roomA.id}`, manager, {
        description: 'Updated by assigned manager',
        isPublic: false,
      });
      assert.equal((await request('PATCH', `/${a.id}/rooms/${roomA.id}`, manager, {
        description: 'Attempt to publish without a photo',
        isPublic: true,
      })).status, 400);
      assert.equal(
        (await pool.query('SELECT monthly_rate FROM rooms WHERE id=$1', [roomA.id])).rows[0]
          .monthly_rate,
        '1000.00',
      );
      assert.equal(
        (
          await request('POST', `/${a.id}/bookings/${foreign.id}/review`, manager, {
            status: 'confirmed',
          })
        ).status,
        404,
      );
      await pool.query('UPDATE bookings SET number_of_occupants=2 WHERE id=$1', [first.id]);
      await ok('POST', `/${a.id}/bookings/${first.id}/review`, manager, { status: 'confirmed' });
      const lease = (await pool.query('SELECT * FROM leases WHERE booking_id=$1', [first.id]))
        .rows[0];
      assert.equal(Number(lease.owner_id), Number(owner.id));
      assert.equal(lease.status, 'active');
      await pool.query(`INSERT INTO images(owner_id,room_id,image_type,file_url) VALUES
        ($1,$2,'room','/uploads/room/team-first.webp'), ($1,$2,'room','/uploads/room/team-second.webp'),
        ($1,$2,'other','/uploads/other/team-document.webp'), ($3,$4,'room','/uploads/room/other-property.webp')`,
        [owner.id, roomA.id, other.id, roomB.id]);
      const occupiedRooms = await ok('GET', `/${a.id}/records/rooms`, manager);
      assert.equal(occupiedRooms.records.length, 1);
      assert.equal(occupiedRooms.records[0].leased_occupants, 2);
      assert.equal(occupiedRooms.records[0].available_slots, 3);
      assert.deepEqual(occupiedRooms.records[0].image_urls, ['/uploads/room/team-second.webp', '/uploads/room/team-first.webp']);
      const headers = { Authorization: 'Bearer ' + jwt.sign({ sub: manager.id, role: 'owner' }, process.env.JWT_SECRET) };
      const editRoom = (room, body) => fetch(new URL('/rooms/' + room.id + '?delegated=1', origin), {
        method: 'PUT', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      });
      const uploadPhoto = (room) => {
        const form = new FormData();
        form.append('imageType', 'room');
        form.append('roomId', String(room.id));
        form.append('image', new Blob([Buffer.from(
          'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAEklEQVQImWMQn1QtPqmaAUIBAB5uBJEL43hQAAAAAElFTkSuQmCC',
          'base64',
        )], { type: 'image/png' }), 'fixture.png');
        return fetch(new URL('/images?delegated=1', origin), { method: 'POST', headers, body: form });
      };
      const deletePhoto = (room, fileUrl) => fetch(new URL('/images/room/' + room.id + '?delegated=1', origin), {
        method: 'DELETE', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify({ fileUrl }),
      });
      assert.equal((await editRoom(roomB, { monthlyRate: 1750 })).status, 403);
      assert.equal((await uploadPhoto(roomB)).status, 403);
      assert.equal((await deletePhoto(roomB, '/uploads/room/other-property.webp')).status, 403);
      assert.equal((await editRoom(roomA, { capacity: 1 })).status, 409);
      const roomEdit = await editRoom(roomA, { monthlyRate: 1750, depositMonths: 2, status: 'maintenance', capacity: 4, isPublic: true });
      const updated = await roomEdit.json();
      assert.equal(roomEdit.status, 200, JSON.stringify(updated));
      assert.equal(Number(updated.monthly_rate), 1750);
      assert.equal(Number(updated.security_deposit), 3500);
      assert.equal(updated.capacity, 4);
      assert.equal(updated.status, 'maintenance');
      assert.equal(Number((await pool.query('SELECT monthly_rate FROM leases WHERE id=$1', [lease.id])).rows[0].monthly_rate), 1000);
      const photo = await uploadPhoto(roomA);
      const uploaded = await photo.json();
      assert.equal(photo.status, 201, JSON.stringify(uploaded));
      assert.equal(Number(uploaded.owner_id), Number(owner.id));
      assert.equal((await deletePhoto(roomA, uploaded.file_url)).status, 204);
      assert.equal((await deletePhoto(roomA, '/uploads/room/team-second.webp')).status, 204);
      assert.equal((await deletePhoto(roomA, '/uploads/room/team-first.webp')).status, 400);
      assert.equal((await editRoom(roomA, { status: 'available' })).status, 200);
      await ok('PATCH', `/${a.id}/members/${(await ok('GET', `/${a.id}/team`, owner)).members[0].id}`, owner, {
        revoke: false,
        permissions: all.filter(permission => permission !== 'edit_rooms_full'),
      });
      assert.equal((await editRoom(roomA, { monthlyRate: 500 })).status, 403);
      assert.equal((await uploadPhoto(roomA)).status, 403);
      assert.equal((await deletePhoto(roomA, '/uploads/room/team-first.webp')).status, 403);
      assert.equal(
        (await pool.query('SELECT status FROM bookings WHERE id=$1', [second.id])).rows[0].status,
        'pending',
      );
      await ok('PATCH', `/${a.id}/visits/${visit.id}`, manager, { status: 'approved' });
      const m = await ok('GET', `/${a.id}/records/maintenance`, manager);
      await ok('PATCH', `/${a.id}/maintenance/${maintenance.id}`, manager, {
        status: 'in_progress',
        note: 'Plumber scheduled',
        expectedVersion: m.records[0].version,
      });
      assert.equal(
        (
          await request('PATCH', `/${a.id}/maintenance/${maintenance.id}`, manager, {
            status: 'resolved',
            note: 'Old version',
            expectedVersion: m.records[0].version,
          })
        ).status,
        409,
      );
      assert.equal(
        (await ok('GET', `/${a.id}/maintenance/${maintenance.id}/photos`, manager)).photos.length,
        0,
      );
      const proposedDate = (await pool.query("SELECT to_char(CURRENT_DATE+8,'YYYY-MM-DD') AS day")).rows[0].day;
      await ok('PUT', '/../visits/' + visit.id + '/proposal', manager, { date: proposedDate, time: '14:30' });
      const ownerAlerts = await ok('GET', '/../notifications', owner);
      const managerAlerts = ownerAlerts.filter(alert => alert.message.includes('Manager Manager ') && alert.message.includes('TEAM-A-'));
      for (const [type, recordId, count, tab] of [
        ['booking', first.id, 1, 'bookings'], ['visit', visit.id, 2, 'visits'],
        ['maintenance', maintenance.id, 1, 'maintenance'], ['room', roomA.id, 6, 'rooms'],
      ]) {
        const alerts = managerAlerts.filter(alert => alert.target.type === type);
        assert.equal(alerts.length, count, JSON.stringify(managerAlerts));
        assert(alerts.every(alert => alert.target.recordId === Number(recordId) && alert.tab === tab && !alert.read));
      }
      assert.equal((await pool.query(`SELECT 1 FROM account_notifications WHERE event_key LIKE 'manager-record:%'
        AND recipient_id IN ($1,$2,$3)`, [manager.id, tenant.id, other.id])).rowCount, 0);
      for (const [path, recordId, action] of [
        ['bookings', first.id, 'booking_accepted'], ['leases', lease.id, 'booking_accepted'],
        ['visits', visit.id, 'visit_time_proposed'], ['rooms/mine', roomA.id, 'room_updated'],
      ]) {
        const rows = await ok('GET', '/../' + path, owner);
        const activity = rows.find(row => Number(row.id) === Number(recordId)).manager_activity;
        assert.equal(activity[0].actor_name, 'Manager');
        assert.equal(activity[0].action, action);
        assert(Date.parse(activity[0].created_at));
        if (path === 'visits') assert.equal(activity[1].action, 'visit_approved');
      }
      const response = (await ok('GET', '/../maintenance/' + maintenance.id, owner)).events.at(-1);
      assert.equal(response.actor_role, 'manager');
      assert.equal(response.actor_name, 'Manager');
      assert((await ok('GET', '/../visits', tenant)).every(row => !('manager_activity' in row)));
      assert.equal((await audience()).hasManager,true);
      assert.equal((await audience()).canReply,true);
      assert.equal((await request('GET',privatePath,manager)).status,404);
      assert.deepEqual(await ok('GET','/'+a.id+'/threads',manager),[]);
      const thread = await ok('POST', `/${a.id}/threads`, tenant, {});
      const question = await ok('POST', `/${a.id}/threads/${thread.id}/messages`, tenant, {
        body: 'Property team question',
      });
      const threads = '/' + a.id + '/threads', chat = threads + '/' + thread.id;
      assert.equal((await ok('GET', threads+'?filter=unanswered', manager))[0].status,'unanswered');
      assert.equal(Number((await ok('GET', threads, owner))[0].unanswered_count),1);
      assert.equal((await request('POST',chat+'/handling',tenant,{action:'claim'})).status,403);
      await ok('POST',chat+'/handling',manager,{action:'claim'});
      assert.equal((await ok('GET',threads+'?filter=mine',manager))[0].assigned_to_me,true);
      assert.equal((await request('POST',chat+'/handling',owner,{action:'claim'})).status,409);
      await ok('POST',chat+'/handling',manager,{action:'typing'});
      const handling = (await ok('GET',chat,owner)).thread;
      assert.equal(handling.handler_name,'Manager');
      assert.equal(handling.typing_name,'Manager');
      await ok('POST',chat+'/notes',manager,{body:'Discuss before confirming'});
      assert.equal((await ok('GET',chat+'/notes',owner))[0].body,'Discuss before confirming');
      assert.equal((await request('GET',chat+'/notes',tenant)).status,403);
      assert.equal((await request('POST',chat+'/notes',tenant,{body:'Hidden'})).status,403);
      const visible = await ok('GET',chat,tenant);
      assert.equal(visible.messages.length,1);
      assert(!('typing_name' in visible.thread) && !('handler_name' in visible.thread));
      assert.equal((await request('GET',chat+'/notes',tenant2)).status,403);
      await ok('POST',chat+'/handling',manager,{action:'release'});
      await ok('POST',chat+'/handling',owner,{action:'claim'});
      assert.equal((await request('POST',chat+'/messages',manager,{body:'Competing reply'})).status,409);
      await ok('POST',chat+'/handling',owner,{action:'release'});
      assert.equal(
        (await request('GET', `/${a.id}/threads/${thread.id}`, tenant2)).status,
        404,
        'other tenants cannot read this thread',
      );
      await ok('POST', `/${a.id}/threads/${thread.id}/messages`, manager, {
        body: 'Assigned manager reply',
        latestId: question.id,
        replyToId: question.id,
      });
      const msgs = await ok('GET', `/${a.id}/threads/${thread.id}`, tenant);
      assert.equal((await ok('GET',threads+'?filter=replied',owner))[0].sender_name,'Manager');
      assert.equal((await request('POST',chat+'/messages',owner,{body:'Duplicate',latestId:question.id})).status,409);
      await ok('POST',chat+'/handling',owner,{action:'resolve'});
      assert.equal((await ok('GET',threads+'?filter=resolved',manager))[0].status,'resolved');
      await ok('POST',chat+'/handling',manager,{action:'reopen'});
      assert.equal(Number((await ok('GET',threads,manager))[0].unanswered_count),0);
      assert.equal((await ok('GET', badges, manager)).counts.messages, 1, 'exclude own replies');
      assert.equal(msgs.messages[1].reply.body, 'Property team question');
      assert.deepEqual(
        msgs.messages.map((x) => x.sender_role),
        ['Tenant', 'Manager'],
      );
      assert.deepEqual(
        msgs.messages.map((x) => x.mine),
        [true, false],
      );
      const managerMsgs = await ok('GET', `/${a.id}/threads/${thread.id}`, manager);
      assert.deepEqual(
        managerMsgs.messages.map((x) => x.mine),
        [false, true],
      );
      const managerMessage = `/${a.id}/threads/${thread.id}/messages/${msgs.messages[1].id}`;
      assert.equal((await request('DELETE', managerMessage, owner)).status, 404);
      const edited = await ok('PATCH', managerMessage, manager, { body: 'Edited manager reply', revision: 0 });
      assert.equal(edited.message_revision, 1);
      assert.equal((await ok('GET', `/${a.id}/threads/${thread.id}`, tenant)).messages[1].body, 'Edited manager reply');
      const reacted = await ok('PUT', managerMessage + '/reaction', tenant, { emoji: '👍' });
      assert.deepEqual(reacted.reactions, [{ emoji: '👍', count: 1 }]);
      const unsent = await ok('DELETE', managerMessage, manager);
      assert(unsent.unsent_at);
      assert.equal((await ok('GET', `/${a.id}/threads/${thread.id}`, tenant)).messages[1].body, 'Message unsent');
      const team = await ok('GET', `/${a.id}/team`, owner),
        member = team.members[0];
      const historyPath = `/${a.id}/team/activity`;
      const allEvents = async () => {
        const firstPage = await ok('GET', historyPath, owner);
        const events = [...firstPage.events];
        for (let page = 2; page <= Math.ceil(firstPage.total / 10); page++) {
          events.push(...(await ok('GET', historyPath + '?page=' + page + '&through=' + firstPage.through, owner)).events);
        }
        assert.equal(new Set(events.map(row => row.id)).size, firstPage.total);
        return events;
      };
      const history = await allEvents();
      assert.equal(team.eventCount, history.length);
      assert.deepEqual(team.events, history.slice(0,5));
      const messages = history.filter(entry => entry.action === 'team_message_sent');
      assert(messages.length > 1);
      const sentEvent = messages[0];
      assert.match(sentEvent.record_uuid, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
      assert.equal(sentEvent.record_reference, 'CHAT-' + sentEvent.record_uuid.slice(0,8).toUpperCase());
      assert(messages.every(item => item.record_uuid === sentEvent.record_uuid));
      for (const query of [sentEvent.record_reference.toLowerCase(), sentEvent.record_uuid]) {
        assert.deepEqual((await ok('GET', historyPath + '?q=' + query, owner)).events, messages);
        assert.equal((await ok('GET', `/${b.id}/team/activity?q=${query}`, other)).total, 0);
      }
      for (const [action, prefix] of [['room_updated','RM'], ['booking_accepted','BK'], ['visit_approved','VIS']]) {
        const item = history.find(entry => entry.action === action);
        assert.equal(item.record_reference, prefix + '-' + item.record_uuid.slice(0,8).toUpperCase());
      }
      for (const account of [manager, other, tenant])
        assert.equal((await request('GET', historyPath, account)).status, 403);
      for (const invalid of ['page=0','role=admin','category=unknown','period=custom&from=2026-02-30&to=2026-03-01','period=custom&from=2026-02-09&to=2026-02-08'])
        assert.equal((await request('GET', historyPath + '?' + invalid, owner)).status, 400);
      const detailsPath = eventId => `/${a.id}/team/activity/${eventId}`;
      const readActivity = async action => {
        const entry = history.find(entry => entry.action === action);
        assert.equal(entry.actor_role, 'Manager');
        return (await ok('GET', detailsPath(entry.id), owner)).record;
      };
      const visitRecord = await readActivity('visit_approved');
      assert.equal(visitRecord.tenant_name, 'Tenant');
      assert.equal(visitRecord.room_number, '101');
      assert.equal(visitRecord.preferred_time, '11:00:00');
      assert.match(visitRecord.confirmed_time, /T11:00$/);
      assert.equal(visitRecord.pending_proposal, proposedDate + 'T14:30');
      assert.equal((await readActivity('booking_accepted')).number_of_occupants, 2);
      assert.equal((await readActivity('room_updated')).capacity, 4);
      assert.equal((await readActivity('maintenance_updated')).owner_response, 'Plumber scheduled');
      const sent = await readActivity('team_message_sent');
      assert(sent.unsent_at && !sent.message);
      const legacy = (await pool.query(`INSERT INTO property_team_events(property_id,actor_id,action,record_reference)
        VALUES($1,$2,'visit_approved',$3),($1,$2,'booking_accepted',$4),($1,$2,'room_updated','Room 101') RETURNING id`,
        [a.id, manager.id, 'Visit ' + visit.id, 'Booking ' + foreign.id])).rows;
      assert.deepEqual((await ok('GET', detailsPath(legacy[0].id), owner)).record, visitRecord);
      const visitUuid = history.find(entry => entry.action === 'visit_approved').record_uuid;
      assert((await ok('GET', historyPath + '?q=' + visitUuid, owner)).events.some(row => row.id === legacy[0].id));
      for (const entry of legacy.slice(1)) assert.equal((await ok('GET', detailsPath(entry.id), owner)).record, null);
      for (const account of [manager, other, tenant])
        assert.equal((await request('GET', detailsPath(legacy[0].id), account)).status, 403);
      assert.equal((await request('GET', `/${b.id}/team/activity/${legacy[0].id}`, other)).status, 404);
      assert(history.some(entry => entry.action === 'manager_invited' && entry.invited_email === manager.email));
      assert(history.some(entry => entry.action === 'permissions_changed' && entry.subject_name === 'Manager'));
      const leaseRoom = await room(a, '102');
      await pool.query('UPDATE rooms SET capacity=2 WHERE id=$1', [leaseRoom.id]);
      const registeredTenant = await user('ManagerLeaseTenant', 'tenant');
      const leaseRequest = (method, link, body) => fetch(new URL('/leases' + link, origin), {
        method, headers: { ...headers, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body),
      });
      const leaseOptions = `/properties/${a.id}/rooms`;
      const scope = '?propertyId=' + a.id;
      const { lease_start, lease_end } = (await pool.query(`SELECT
        to_char((NOW() AT TIME ZONE 'Asia/Manila')::date-1,'YYYY-MM-DD') AS lease_start,
        to_char(NOW() AT TIME ZONE 'Asia/Manila','YYYY-MM-DD') AS lease_end`)).rows[0];
      const billingMonth = lease_end.slice(0,7);
      const terms = { roomId: leaseRoom.id, tenantEmail: registeredTenant.email,
        startDate: lease_start, monthlyRate: 1200, termsConfirmed: true };
      assert.equal((await leaseRequest('GET', leaseOptions)).status, 200);
      const options = await (await leaseRequest('GET', leaseOptions)).json();
      assert.equal(Number(options.property.id), Number(a.id));
      assert(options.rooms.some(option => Number(option.id) === Number(leaseRoom.id)));
      assert.equal((await leaseRequest('GET', `/properties/${b.id}/rooms`)).status, 403);
      assert.equal((await leaseRequest('POST', scope, { ...terms, roomId: roomB.id })).status, 404);
      assert.equal((await leaseRequest('POST', '', terms)).status, 404);
      const activeResponse = await leaseRequest('POST', scope, terms);
      const active = await activeResponse.json();
      assert.equal(activeResponse.status, 201, JSON.stringify(active));
      assert.equal(active.status, 'active');
      assert.equal(active.tenant_phone, undefined);
      const storedLease = (await pool.query('SELECT owner_id,tenant_id FROM leases WHERE id=$1', [active.id])).rows[0];
      assert.equal(Number(storedLease.owner_id), Number(owner.id));
      assert.equal(Number(storedLease.tenant_id), Number(registeredTenant.id));
      assert.equal((await leaseRequest('POST', scope, terms)).status, 409);
      const auditEntry = (await ok('GET', `/${a.id}/team`, owner)).events.find(entry => entry.action === 'lease_created');
      assert.equal(auditEntry.actor_name, 'Manager');
      assert.equal(Number(auditEntry.details.leaseId), Number(active.id));
      const leaseDetail = (await ok('GET', detailsPath(auditEntry.id), owner)).record;
      assert.equal(leaseDetail.room_number, '102');
      assert.equal(leaseDetail.tenant_name, 'ManagerLeaseTenant');
      const notification = (await pool.query('SELECT recipient_id,message,target FROM account_notifications WHERE event_key=$1',
        [`manager-lease-created:${active.id}`])).rows[0];
      assert.equal(Number(notification.recipient_id), Number(owner.id));
      assert.match(notification.message, /Manager added a lease for Room 102/);
      assert.deepEqual(notification.target, { type: 'lease', recordId: Number(active.id) });
      assert.equal((await leaseRequest('PUT', '/' + active.id, { confirmEdit: true, expectedVersion: '0'.repeat(32),
        monthlyRate: 1200, numberOfOccupants: 1 })).status, 404);

      const management = `/${a.id}/management`;
      const memberPath = `/${a.id}/members/${member.id}`;
      await t.test('listing inquiry before a booking stays in one property inbox and identifies the responder', async () => {
        const prospect = await user('Prospect', 'tenant');
        const url = '/' + a.id + '/inquiries';
        const inquiry = { roomId: leaseRoom.id, propertyOnly: false, inquiryKey: randomUUID(), body: 'Can I visit?' };
        assert.equal((await request('GET', threads, prospect)).status, 403);
        assert.equal((await request('POST', url, manager, inquiry)).status, 403);
        assert.equal((await request('POST', url, prospect, {...inquiry, roomId:roomB.id})).status, 404);
        await pool.query('UPDATE rooms SET is_public=false WHERE id=$1', [leaseRoom.id]);
        assert.equal((await request('POST', url, prospect, inquiry)).status, 404);
        assert.deepEqual(await ok('GET', '/properties', prospect), []);
        await pool.query('UPDATE rooms SET is_public=true WHERE id=$1', [leaseRoom.id]);
        const listingAudience = {ownerId:owner.id,propertyId:a.id,roomId:leaseRoom.id};
        assert.equal((await ok('POST','/message-audience',prospect,listingAudience)).hasManager,true);
        const soloListing = {ownerId:other.id,propertyId:b.id,roomId:roomB.id};
        await pool.query('UPDATE rooms SET is_public=true WHERE id=$1', [roomB.id]);
        assert.equal((await ok('POST','/message-audience',prospect,soloListing)).hasManager,false);
        assert.equal((await request('POST','/'+b.id+'/inquiries',prospect,{...inquiry,roomId:roomB.id})).body.code,'OWNER_ONLY');
        assert.equal((await request('POST','/'+b.id+'/threads/1/messages',prospect,{body:'No access'})).status,403);
        assert.equal((await request('POST','/message-audience',prospect,{...listingAudience,ownerId:other.id})).status,404);
        const [first, retry] = await Promise.all([ok('POST', url, prospect, inquiry), ok('POST', url, prospect, inquiry)]);
        assert.equal(first.threadId, retry.threadId);
        const path = threads + '/' + first.threadId;
        assert.equal((await ok('GET', '/properties', prospect))[0].id, a.id);
        assert.equal((await request('GET', chat, prospect)).status, 404);
        assert.equal((await request('GET', path, tenant)).status, 404);
        assert.equal((await request('GET', path, other)).status, 403);
        const received = await ok('GET', path, owner);
        assert.equal(received.messages.length, 1);
        assert.match(received.messages[0].body, /Room 102\n\nCan I visit\?/);
        assert.equal(received.thread.source, 'Inquiry');
        assert.equal(received.thread.room_number, '102');
        const notified = await pool.query("SELECT recipient_id FROM account_notifications WHERE event_key=$1",
          ['property-team-message:' + received.messages[0].id]);
        assert.deepEqual(new Set(notified.rows.map(row=>Number(row.recipient_id))), new Set([Number(owner.id),Number(manager.id)]));
        await ok('POST', path + '/handling', manager, {action:'claim'});
        await ok('POST', path + '/messages', manager, {body:'Yes, tomorrow.'});
        const answer = (await ok('GET', path, prospect)).messages[1];
        assert.equal(answer.sender_name, 'Manager');
        assert.equal(answer.sender_role, 'Manager');
        const followUp = await ok('POST', url, prospect, {...inquiry, propertyOnly:true, inquiryKey:randomUUID(), body:'Is parking available?'});
        assert.equal(followUp.threadId, first.threadId);
        assert.doesNotMatch((await ok('GET', path, owner)).messages[2].body, /Room 102/);
        await ok('POST', path + '/messages', owner, {body:'Yes.'});
        assert.equal((await ok('GET', path, prospect)).messages[3].sender_role, 'Owner');
      });
      const linkedRecord = '/' + a.id + '/message-records/visit/' + visit.id;
      await t.test('record messages use the tenant thread, verify the source and keep private replies separate', async () => {
        const sendRecord = (kind,id) => ({ownerId:owner.id, record:{kind,id}, inquiryKey:randomUUID(), body:'About this record'});
        for (const [kind, id] of [['visit',visit.id], ['lease',historyLease.id], ['booking',first.id]]) {
          const payload = sendRecord(kind,id);
          assert.equal((await request('POST','/record-inquiries',tenant2,payload)).status,404);
          assert.equal((await request('POST','/record-inquiries',tenant,{...payload, ownerId:other.id})).status,404);
          const result = await ok('POST','/record-inquiries',tenant,payload);
          assert.equal(result.threadId,thread.id);
          assert.equal(result.propertyId,a.id);
          await ok('POST','/record-inquiries',tenant,payload);
          const row = (await ok('GET',chat,manager)).messages.at(-1).record_context;
          assert.equal(row.kind,kind);
          assert.equal(row.room,'101');
          assert(row.reference && row.date);
          if (kind==='visit') assert.match(row.time,/^\d\d:\d\d$/);
          assert.deepEqual(await ok('GET','/'+a.id+'/message-records/'+kind+'/'+id,manager),row);
        }
        assert.equal((await request('GET',linkedRecord,tenant2)).status,404);
        assert.equal((await request('GET',linkedRecord,other)).status,403);
        const publicId = (await pool.query('SELECT public_id FROM users WHERE id=$1',[owner.id])).rows[0].public_id;
        const dm = await ok('POST','/../messages/conversations',tenant,{contactId:publicId});
        const url = '/../messages/conversations/'+dm.id+'/messages';
        const payload = {record:{kind:'visit',id:visit.id},body:'Private question',clientMessageId:randomUUID()};
        assert.equal((await request('POST',url,tenant,payload)).status,201);
        assert.equal((await ok('GET',url,owner))[0].record_context.kind,'visit');
        assert.equal((await request('GET',url,manager)).status,404);
        assert.equal((await ok('GET',chat,manager)).messages.length,5);
      });
      await ok('POST',chat+'/handling',manager,{action:'claim'});
      assert.equal((await request('PATCH',memberPath,owner,{revoke:false,permissions:['reply_messages']})).status,400);
      await ok('PATCH',memberPath,owner,{revoke:false,permissions:['messages']});
      assert.equal((await audience()).hasManager,true);
      assert.equal((await audience()).canReply,false);
      assert.equal((await request('GET',linkedRecord,manager)).status,403);
      assert((await ok('GET',chat,manager)).messages.every(row=>!row.record_context));
      assert.equal((await ok('GET',chat,manager)).thread.status,'unanswered');
      assert.equal((await ok('GET',chat+'/notes',manager)).length,1);
      for (const [method,url,body] of [
        ['POST',threads,{tenantId:tenant.id}],['POST',chat+'/notes',{body:'No'}],
        ['POST',chat+'/messages',{body:'No'}],['POST',chat+'/handling',{action:'claim'}],
        ['PUT',managerMessage+'/reaction',{emoji:'👍'}],['DELETE',managerMessage],
      ]) assert.equal((await request(method,url,manager,body)).status,403,url);
      const password = 'owner-test-confirmation-password';
      await pool.query('UPDATE users SET password_hash=$2 WHERE id=$1',
        [owner.id, await require('../../src/shared/passwords').hashPassword(password)]);
      const grantFull = { revoke: false, accessLevel: 'full', currentPassword: password };
      assert.equal((await request('GET', management + '/property', manager)).status, 403);
      assert.equal((await request('PATCH', management + '/property', manager, { propertyImages: [] })).status, 403);
      assert.equal((await request('PATCH', memberPath, owner, { revoke:false, permissions:['full_management'] })).status, 400);
      assert.equal((await request('PATCH', memberPath, owner, { ...grantFull, currentPassword:'wrong' })).status, 403);
      await ok('PATCH', memberPath, owner, grantFull);
      assert.equal((await request('GET', `/${b.id}/management/property`, manager)).status, 403);
      assert.equal((await request('GET', `/${a.id}/team`, manager)).status, 403);
      assert.equal((await request('PATCH', management + '/property', manager, { bank_account_number:'123' })).status, 400);
      await ok('PATCH', management + '/property', manager, { rules:'No loud music' });
      assert.equal((await ok('GET', management + '/property', manager)).rules, 'No loud music');
      const propertyPath = management + '/property';
      const kept = '/uploads/keep.png', removed = '/uploads/old.png';
      const newPhoto = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAEklEQVQImWMQn1QtPqmaAUIBAB5uBJEL43hQAAAAAElFTkSuQmCC';
      await pool.query('UPDATE boarding_houses SET property_images=$1, permit_images=$2 WHERE id=$3',
        [JSON.stringify([removed, kept]), JSON.stringify(['/uploads/private.png']), a.id]);
      const listing = await ok('GET', propertyPath, manager);
      assert.deepEqual(listing.property_images, [removed, kept]);
      assert.equal(listing.permit_images, undefined);
      const photosBody = { propertyImages:[kept, newPhoto], photoRevision:listing.photoRevision };
      for (const invalid of [[], [kept, kept], ['/uploads/private.png'], [newPhoto + 'invalid'], Array(6).fill(kept)]) {
        assert.equal((await request('PATCH', propertyPath, manager, { ...photosBody, propertyImages:invalid, rules:'Invalid change' })).status, 400);
      }
      assert.equal((await request('PATCH', propertyPath, manager, { ...photosBody, permitImages:[newPhoto] })).status, 400);
      assert.equal((await request('PATCH', `/${b.id}/management/property`, manager, photosBody)).status, 403);
      const simultaneous = await Promise.all([request('PATCH', propertyPath, manager, photosBody),
        request('PATCH', propertyPath, manager, photosBody)]);
      assert.deepEqual(simultaneous.map(r => r.status).sort(), [200,409]);
      const updatedListing = await ok('GET', propertyPath, manager);
      assert.equal(updatedListing.rules, 'No loud music');
      assert.deepEqual(updatedListing.property_images, [kept, newPhoto]);
      await ok('PATCH', propertyPath, manager, { photoRevision:updatedListing.photoRevision, propertyImages:[newPhoto, kept] });
      assert.deepEqual((await ok('GET', propertyPath, manager)).property_images, [newPhoto, kept]);
      const metadata = (await pool.query("SELECT owner_id,file_url FROM images WHERE property_id=$1 AND image_type='property'",[a.id])).rows;
      assert.deepEqual(metadata.map(row=>row.file_url).sort(), [kept, newPhoto].sort());
      assert(metadata.every(row=>Number(row.owner_id)===Number(owner.id)));
      const photoEvents = (await ok('GET', `/${a.id}/team`, owner)).events.filter(e=>e.details?.photos);
      assert.equal(photoEvents.length, 2);
      assert.deepEqual(photoEvents[1].details.photos, {added:1,removed:1,total:2,coverChanged:true});
      assert.deepEqual(photoEvents[0].details.photos, {added:0,removed:0,total:2,coverChanged:true});
      assert(!JSON.stringify(photoEvents).includes('base64'));
      const alert = await pool.query('SELECT message FROM account_notifications WHERE event_key=$1 AND recipient_id=$2',
        ['manager-record:'+photoEvents[0].id, owner.id]);
      assert.match(alert.rows[0].message, /Manager .*updated the property photos/);
      const managerPost = async (url, body, status = 201) => {
        const response = await fetch(new URL(url, origin), {method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify(body)});
        const result = await response.json();
        assert.equal(response.status, status, JSON.stringify(result));
        return result;
      };
      const roomBody = { boardingHouseId:a.id, roomType:'single', roomNumber:'Full 103', monthlyRate:900 };
      await managerPost('/rooms?delegated=1', {...roomBody,boardingHouseId:b.id},403);
      await managerPost('/rooms?delegated=1',roomBody);
      const leaseDetails = await (await leaseRequest('GET','/management/'+active.id+scope)).json();
      assert.equal(leaseDetails.tenant_name, 'ManagerLeaseTenant');
      const managedEdit = await leaseRequest('PUT','/'+active.id+scope,{confirmEdit:true,expectedVersion:leaseDetails.edit_version,
        monthlyRate:1250,numberOfOccupants:1,notes:'Updated by full manager'});
      assert.equal(managedEdit.status,200,await managedEdit.text());
      const bill = (await ok('GET',management+'/bills?month='+billingMonth,manager)).find(item=>Number(item.booking_id)===Number(leaseDetails.booking_id));
      assert.equal(bill.amount,1250);
      const recorded = await managerPost('/payments/record'+scope,{bookingId:bill.booking_id,rentMonth:billingMonth,
        amount:1250,receivedConfirmed:true});
      assert.equal(Number(recorded.reviewed_by),Number(manager.id));
      assert.equal((await ok('GET',management+'/payments/'+recorded.id,manager)).length,1);
      const report = await ok('GET',management+'/report?month='+billingMonth,manager);
      assert.equal(Number(report.find(row => row.payment_for === 'rent').total),1250);
      const occupants = await ok('GET',management+'/occupants',manager);
      const occupied = occupants.find(room => Number(room.id) === Number(leaseRoom.id));
      assert.equal(occupied.tenants[0].tenant_name, 'ManagerLeaseTenant');
      await managerPost('/payments/utilities'+scope,{roomId:leaseRoom.id,billingMonth,
        electricity:100,water:50,expectedTenantIds:[registeredTenant.id]});
      const receipt = (await pool.query(`INSERT INTO payments(booking_id,amount,payment_for,payment_method,
        payment_status,submitted_by_role,rent_month,proof_image) VALUES($1,1250,'rent','gcash','pending',
        'tenant',$2::date + INTERVAL '1 month','data:image/png;base64,dGVzdA==') RETURNING id`,[bill.booking_id,billingMonth+'-01'])).rows[0];
      const paymentReview = management+'/payments/'+receipt.id+'/review';
      const decision = {decision:'paid',confirmed:true,reason:''};
      assert.equal((await request('POST', paymentReview, manager, {...decision,confirmed:false})).status,400);
      await ok('POST',paymentReview,manager,decision);
      assert.equal((await request('POST',paymentReview,manager,decision)).status,409);
      assert.equal((await request('GET',`/${b.id}/management/payments/${receipt.id}`,manager)).status,403);
      const end = await leaseRequest('POST','/'+active.id+'/end'+scope,{endDate:lease_end});
      assert.equal(end.status,200,await end.text());
      const leaseAlert = await pool.query(`SELECT message FROM account_notifications
        WHERE recipient_id=$1 AND kind='lease' AND record_id=$2 AND event_key LIKE 'lease-ended:%'`,
        [registeredTenant.id,active.id]);
      assert.equal(leaseAlert.rowCount,1);
      assert.match(leaseAlert.rows[0].message,/Your property manager ended your lease/);
      const resume = await leaseRequest('POST','/'+active.id+'/reactivate'+scope,{confirmReactivation:true});
      assert.equal(resume.status,200,await resume.text());
      const log = await allEvents();
      for (const action of ['lease_updated','payment_recorded','room_created','property_updated',
        'utility_bill_created','payment_verified','lease_ended','lease_reactivated']) {
        const entry = log.find(item => item.action === action && item.actor_name === 'Manager');
        assert(entry, action);
        assert((await ok('GET',detailsPath(entry.id),owner)).record, action);
        assert.equal((await pool.query('SELECT 1 FROM account_notifications WHERE event_key=$1 AND recipient_id=$2',
          ['manager-record:'+entry.id,owner.id])).rowCount,1,action);
      }
      await ok('PATCH', memberPath, owner, { revoke:false, permissions:all });
      assert.equal((await request('GET',management+'/property',manager)).status,403);
      await managerPost('/rooms?delegated=1',roomBody,403);

      const mailKey = process.env.RESEND_API_KEY;
      delete process.env.RESEND_API_KEY;
      try {
        const invitedResponse = await leaseRequest('POST', scope, { ...terms, tenantEmail: `${unique}-new-lease@example.test` });
        const invited = await invitedResponse.json();
        assert.equal(invitedResponse.status, 201, JSON.stringify(invited));
        assert.equal(invited.status, 'pending_verification');
        assert(invited.invitation);
        assert.equal((await leaseRequest('POST', `/${invited.id}/invitation/cancel`, { confirmCancel: true })).status, 404);
      } finally {
        process.env.RESEND_API_KEY = mailKey;
      }
      assert(!(await (await leaseRequest('GET', leaseOptions)).json()).rooms.some(option => Number(option.id) === Number(leaseRoom.id)));
      assert.equal((await leaseRequest('POST', scope, { ...terms, tenantEmail: `${unique}-overflow@example.test` })).status, 409);

      await ok('PATCH', `/${a.id}/members/${member.id}`, owner, { revoke: false, permissions: ['leases'] });
      assert.equal((await audience()).hasManager,false);
      assert.equal((await request('POST',chat+'/messages',tenant,{body:'Stale draft'})).body.code,'OWNER_ONLY');
      assert.equal((await ok('GET',chat,tenant)).thread.has_manager,false);
      assert.equal((await leaseRequest('GET', leaseOptions)).status, 403);
      assert.equal((await leaseRequest('POST', scope, terms)).status, 403);
      assert((await ok('GET', `/${a.id}/records/leases`, manager)).records.some(record => Number(record.id) === Number(active.id)));
      await ok('PATCH', `/${a.id}/members/${member.id}`, owner, {
        revoke: false,
        permissions: ['rooms'],
      });
      assert.equal((await request('GET', `/${a.id}/records/payments`, manager)).status, 403);
      assert.deepEqual(await ok('GET', `/${a.id}/overview`, manager), {});
      assert.deepEqual(Object.keys((await ok('GET', badges, manager)).counts), ['rooms']);
      assert.equal((await request('POST', badges + '/seen', manager, { section: 'visits', through: visitBadges.through })).status, 403);
      assert.equal((await request('GET', `/${a.id}/threads/${thread.id}`, manager)).status, 403);
      assert.equal((await request('DELETE', managerMessage, manager)).status, 403);
      assert.equal(
        (
          await request('POST', `/${a.id}/bookings/${second.id}/review`, manager, {
            status: 'confirmed',
          })
        ).status,
        403,
      );
      await ok('PATCH', `/${a.id}/members/${member.id}`, owner, { revoke: true });
      const prior = await ok('GET', historyPath + '?role=Manager&category=bookings&q=MANager&period=7', owner);
      assert(prior.events.some(row => row.action === 'booking_accepted' && row.actor_name === 'Manager'));
      const historical = await pool.query(`INSERT INTO property_team_events(property_id,actor_id,action,record_reference,created_at)
        SELECT $1,$2,'room_updated','History '||n,'2025-01-01 16:00:00+00'::timestamptz + (n-1) * INTERVAL '1 minute'
        FROM generate_series(0,101) n RETURNING id`,[a.id,manager.id]);
      const filtered = historyPath + '?role=Manager&category=rooms&q=History&period=custom&from=2025-01-02&to=2025-01-02';
      const firstHistory = await ok('GET', filtered, owner);
      assert.equal(firstHistory.events.length,10);
      assert.equal(firstHistory.total,101);
      const lastHistory = await ok('GET',filtered + '&page=11&through=' + firstHistory.through,owner);
      assert.deepEqual(lastHistory.events.map(row=>row.id),[historical.rows[1].id]);
      assert.equal((await ok('GET',historyPath + '?q=history%20101&role=Owner',owner)).total,0);
      assert.equal((await ok('GET',`/${b.id}/team/activity?q=History`,other)).total,0);
      assert.equal((await ok('GET',historyPath + '?q=history%20101&category=rooms',owner)).total,1);
      assert.equal((await audience()).hasManager,false);
      assert.equal((await request('GET', badges, manager)).status, 403);
      assert.equal((await request('GET', `/${a.id}/records/rooms`, manager)).status, 403);
      assert.equal((await ok('GET', '/properties', manager)).length, 0);
      assert.equal(
        (await ok('GET', `/${a.id}/threads/${thread.id}`, tenant)).messages.length,
        5,
        'revocation preserves records',
      );
      const audit = (
        await pool.query(
          "SELECT * FROM property_team_events WHERE property_id=$1 AND action='booking_accepted'",
          [a.id],
        )
      ).rows[0];
      assert.equal(Number(audit.actor_id), Number(manager.id));
      assert.equal(
        (
          await pool.query(
            "SELECT 1 FROM admin_system_log_entries WHERE source='property_team' AND event_id=$1",
            [String(audit.id)],
          )
        ).rowCount,
        1,
      );
      await assert.rejects(
        pool.query('DELETE FROM property_team_events WHERE id=$1', [audit.id]),
        (e) => e.code === '23514',
      );
      assert.equal(
        (await pool.query('SELECT owner_id FROM boarding_houses WHERE id=$1', [a.id])).rows[0]
          .owner_id,
        owner.id,
      );
      const notifications = (
        await pool.query(
          "SELECT * FROM account_notifications WHERE recipient_id=$1 AND kind='property_team'",
          [tenant.id],
        )
      ).rows;
      assert(notifications.some((n) => n.target.type === 'property_team'));
      const fullInvite = { email:manager.email, accessLevel:'full' };
      assert.equal((await request('POST',`/${a.id}/invitations`,owner,fullInvite)).status,400);
      await ok('POST',`/${a.id}/invitations`,owner,{...fullInvite,currentPassword:password});
      const fullPending = (await ok('GET','/invitations/pending',manager))[0];
      assert(fullPending.permissions.includes('full_management'));
      await ok('POST','/invitations/accept',manager,{invitationId:fullPending.id});
      await ok('GET',management+'/property',manager);
      await ok('PATCH', memberPath, owner, { revoke:true });
      assert.equal((await request('GET',management+'/property',manager)).status,403);
      await ok('POST', `/${a.id}/invitations`, owner, {
        email: manager.email,
        permissions: ['rooms'],
      });
      let next = (await ok('GET', '/invitations/pending', manager))[0];
      await pool.query(
        "UPDATE property_manager_invitations SET expires_at=NOW()-INTERVAL '1 second' WHERE id=$1",
        [next.id],
      );
      assert.equal(
        (await request('POST', '/invitations/accept', manager, { invitationId: next.id })).status,
        409,
      );
      const {
        propertyCounts,
        userCounts,
      } = require('../../src/features/property-team/linked-records');
      assert.equal((await propertyCounts(pool, a.id))['manager access history'], 1);
      assert.equal(
        (await userCounts(pool, [manager.id])).get(Number(manager.id))['property team messages'],
        2, // One reply to an existing tenant and one to a listing inquiry.
      );
      await pool.query(
        "UPDATE property_memberships SET permissions=ARRAY['rooms','messages'],revoked_at=NULL,expires_at=NOW()-INTERVAL '1 second' WHERE id=$1",
        [member.id],
      );
      assert.equal(
        (await request('GET', `/${a.id}/records/rooms`, manager)).status,
        403,
        'expired membership is not an authorization',
      );
      assert.equal((await audience()).hasManager,false);
      assert.equal((await request('GET', threads, manager)).status, 403);
      assert.equal((await request('POST', chat + '/messages', manager, {body:'Expired'})).status, 403);
      await pool.query(
        "UPDATE property_memberships SET expires_at=NOW()+INTERVAL '1 day' WHERE id=$1",
        [member.id],
      );
      await pool.query('UPDATE users SET email_verified_at=NULL WHERE id=$1', [manager.id]);
      assert.equal(
        (await request('GET', `/${a.id}/records/rooms`, manager)).status,
        403,
        'manager email must remain verified',
      );
      await pool.query('UPDATE users SET email_verified_at=NOW() WHERE id=$1', [manager.id]);
      await pool.query('UPDATE users SET is_active=FALSE WHERE id=$1', [owner.id]);
      assert.equal(
        (await request('GET', `/${a.id}/records/rooms`, manager)).status,
        404,
        'deactivated owner invalidates delegated access',
      );
      await pool.query('UPDATE users SET is_active=TRUE WHERE id=$1', [owner.id]);
      await ok('POST', `/${a.id}/invitations`, owner, {
        email: manager.email,
        permissions: ['rooms'],
      });
      next = (await ok('GET', '/invitations/pending', manager))[0];
      await ok('DELETE', `/${a.id}/invitations/${next.id}`, owner);
      assert.equal(
        (await request('POST', '/invitations/accept', manager, { invitationId: next.id })).status,
        409,
        'revoked invitation cannot be accepted',
      );
    } finally {
      /* Cleanup is registered before fixture creation. */
    }
  },
);
