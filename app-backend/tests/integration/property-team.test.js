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
    app.use('/rooms', require('../../src/features/rooms/rooms.routes'));
    app.use('/leases', require('../../src/features/leases/leases.routes'));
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
    try {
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
      assert.deepEqual(await ok('GET', `/${a.id}/overview`, manager), { bookings: 3, visits: 0, maintenance: 1 });
      assert.equal((await request('GET', `/${b.id}/overview`, manager)).status, 403);
      for (const [kind, count] of [['bookings', 3], ['visits', 0], ['maintenance', 1]]) {
        const queue = await ok('GET', `/${a.id}/records/${kind}?filter=overview`, manager);
        assert.equal(queue.records.length, count);
      }
      await pool.query(`INSERT INTO visit_requests(room_id,tenant_id,preferred_visit_date,preferred_visit_time,status)
        VALUES($1,$2,(NOW() AT TIME ZONE 'Asia/Manila')::date,'09:15','approved')`, [roomA.id, tenant2.id]);
      assert.equal((await ok('GET', `/${a.id}/overview`, manager)).visits, 1);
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
      const thread = await ok('POST', `/${a.id}/threads`, tenant, {});
      const question = await ok('POST', `/${a.id}/threads/${thread.id}/messages`, tenant, {
        body: 'Property team question',
      });
      assert.equal(
        (await request('GET', `/${a.id}/threads/${thread.id}`, tenant2)).status,
        404,
        'other tenants cannot read this thread',
      );
      await ok('POST', `/${a.id}/threads/${thread.id}/messages`, manager, {
        body: 'Assigned manager reply',
        replyToId: question.id,
      });
      const msgs = await ok('GET', `/${a.id}/threads/${thread.id}`, tenant);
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
      assert(team.events.some(entry => entry.action === 'manager_invited' && entry.invited_email === manager.email));
      assert(team.events.some(entry => entry.action === 'permissions_changed' && entry.subject_name === 'Manager'));
      const leaseRoom = await room(a, '102');
      await pool.query('UPDATE rooms SET capacity=2 WHERE id=$1', [leaseRoom.id]);
      const registeredTenant = await user('ManagerLeaseTenant', 'tenant');
      const leaseRequest = (method, link, body) => fetch(new URL('/leases' + link, origin), {
        method, headers: { ...headers, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body),
      });
      const leaseOptions = `/properties/${a.id}/rooms`;
      const scope = '?propertyId=' + a.id;
      const terms = { roomId: leaseRoom.id, tenantEmail: registeredTenant.email,
        startDate: '2026-12-15', monthlyRate: 1200, termsConfirmed: true };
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
      const notification = (await pool.query('SELECT recipient_id,message,target FROM account_notifications WHERE event_key=$1',
        [`manager-lease-created:${active.id}`])).rows[0];
      assert.equal(Number(notification.recipient_id), Number(owner.id));
      assert.match(notification.message, /Manager added a lease for Room 102/);
      assert.deepEqual(notification.target, { type: 'lease', recordId: Number(active.id) });
      assert.equal((await leaseRequest('PUT', '/' + active.id, { confirmEdit: true, expectedVersion: '0'.repeat(32),
        monthlyRate: 1200, numberOfOccupants: 1 })).status, 404);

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
      assert.equal((await leaseRequest('GET', leaseOptions)).status, 403);
      assert.equal((await leaseRequest('POST', scope, terms)).status, 403);
      assert((await ok('GET', `/${a.id}/records/leases`, manager)).records.some(record => Number(record.id) === Number(active.id)));
      await ok('PATCH', `/${a.id}/members/${member.id}`, owner, {
        revoke: false,
        permissions: ['rooms'],
      });
      assert.equal((await request('GET', `/${a.id}/records/payments`, manager)).status, 403);
      assert.deepEqual(await ok('GET', `/${a.id}/overview`, manager), {});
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
      assert.equal((await request('GET', `/${a.id}/records/rooms`, manager)).status, 403);
      assert.equal((await ok('GET', '/properties', manager)).length, 0);
      assert.equal(
        (await ok('GET', `/${a.id}/threads/${thread.id}`, tenant)).messages.length,
        2,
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
        1,
      );
      await pool.query(
        "UPDATE property_memberships SET revoked_at=NULL,expires_at=NOW()-INTERVAL '1 second' WHERE id=$1",
        [member.id],
      );
      assert.equal(
        (await request('GET', `/${a.id}/records/rooms`, manager)).status,
        403,
        'expired membership is not an authorization',
      );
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
