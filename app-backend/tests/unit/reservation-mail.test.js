const { test, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const {
  queueAcceptance,
  deliverAcceptance,
} = require('../../src/features/bookings/reservation-mail');
const { open } = require('../../src/shared/secret-box');
const keys = [
  'APP_PUBLIC_URL',
  'RESEND_API_KEY',
  'INVITATION_EMAIL_FROM',
  'NODE_ENV',
  'AUTH_DATA_KEY',
];
const saved = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
const originalFetch = global.fetch;
beforeEach(() =>
  Object.assign(process.env, {
    APP_PUBLIC_URL: 'https://kalirent.example',
    RESEND_API_KEY: 'test-only',
    INVITATION_EMAIL_FROM: 'KALIrent <alerts@example.test>',
    NODE_ENV: 'production',
    AUTH_DATA_KEY: 'a9'.repeat(32),
  }),
);
after(() => {
  global.fetch = originalFetch;
  for (const key of keys) {
    if (saved[key] === undefined) delete process.env[key];
    else process.env[key] = saved[key];
  }
});
const row = {
  id: 4,
  status: 'awaiting_payment',
  booking_reference: 'BK-TEST',
  reservation_fee_cents: 100000,
  reservation_hold_hours: 4,
  reservation_expires_at: '2099-12-01T15:00:00.000Z',
  stay_type: 'transient',
  email: 'tenant@example.test',
  room_number: '302',
  property_name: 'Garden House',
};

test('acceptance queues an encrypted job until its actual payment deadline', async () => {
  let insert;
  await queueAcceptance(
    {
      query: async (sql, args) => {
        insert = { sql, args };
      },
    },
    row,
  );
  assert.match(insert.sql, /INSERT INTO auth_mail_outbox/);
  const [id, kind, encrypted, expiry] = insert.args;
  assert.equal(kind, 'booking-payment');
  assert.equal(expiry, row.reservation_expires_at);
  assert.deepEqual(JSON.parse(open(encrypted, 'auth-mail:' + id)), {
    bookingId: row.id,
    deadline: row.reservation_expires_at,
  });
  assert(!encrypted.includes(row.booking_reference));
});

test('no reservation email is queued for rejected, pending, or fee-free bookings', async () => {
  let calls = 0;
  const client = {
    query: async () => {
      calls++;
    },
  };
  for (const status of ['pending', 'rejected', 'confirmed', 'expired'])
    await queueAcceptance(client, { ...row, status });
  await queueAcceptance(client, { ...row, reservation_fee_cents: 0 });
  assert.equal(calls, 0);
});

for (const stay_type of ['transient', 'monthly']) {
  test(`${stay_type} email includes amount, reference, configured hours and exact Philippine deadline`, async () => {
    let mail, options;
    global.fetch = async (url, request) => {
      assert.equal(url, 'https://api.resend.com/emails');
      mail = JSON.parse(request.body);
      options = request;
      return { ok: true };
    };
    assert.equal(
      await deliverAcceptance(
        {
          query: async (_sql, args) => {
            assert.deepEqual(args, [4, row.reservation_expires_at]);
            return { rows: [{ ...row, stay_type, property_name: 'Garden\nHouse' }] };
          },
        },
        { bookingId: 4, deadline: row.reservation_expires_at },
        'auth-stable-job',
      ),
      true,
    );
    assert.deepEqual(mail.to, [row.email]);
    assert.match(mail.subject, /Booking accepted.*Room 302/);
    assert.match(mail.text, /Garden House/);
    assert.match(mail.text, /BK-TEST/);
    assert.match(mail.text, /PHP\s*1,000\.00/);
    assert.match(mail.text, /4 hours after acceptance/);
    assert.match(mail.text, /Dec 1, 2099.*11:00 pm/i);
    assert.match(mail.text, /Philippine time, UTC\+8/);
    assert.match(mail.text, /https:\/\/kalirent.example\/dashboard\?tab=bookings/);
    assert.match(mail.text, /confirmed after the owner verifies/);
    assert.match(mail.text, /unpaid reservation expires/);
    assert.equal(mail.text.includes('before move-in if sooner'), stay_type === 'transient');
    assert.equal(options.headers['Idempotency-Key'], 'auth-stable-job');
  });
}

test('stale jobs are consumed without sending an outdated payment request', async () => {
  let calls = 0;
  global.fetch = async () => {
    calls++;
  };
  assert.equal(
    await deliverAcceptance(
      { query: async () => ({ rows: [] }) },
      { bookingId: 4, deadline: row.reservation_expires_at },
      'job',
    ),
    true,
  );
  assert.equal(calls, 0);
});

test('provider rejection and network failures are reported for retry', async () => {
  const db = { query: async () => ({ rows: [row] }) };
  for (const send of [
    async () => ({ ok: false }),
    async () => {
      throw Error('offline');
    },
  ]) {
    global.fetch = send;
    assert.equal(
      await deliverAcceptance(db, { bookingId: 4, deadline: row.reservation_expires_at }, 'job'),
      false,
    );
  }
});

test('unsafe public URLs and invalid recipient addresses never reach the provider', async () => {
  let calls = 0;
  global.fetch = async () => {
    calls++;
  };
  const db = { query: async () => ({ rows: [row] }) };
  process.env.APP_PUBLIC_URL = 'http://unsafe.example';
  assert.equal(await deliverAcceptance(db, {}, 'job'), false);
  process.env.APP_PUBLIC_URL = 'https://kalirent.example';
  assert.equal(
    await deliverAcceptance(
      { query: async () => ({ rows: [{ ...row, email: 'invalid' }] }) },
      {},
      'job',
    ),
    false,
  );
  assert.equal(calls, 0);
});
