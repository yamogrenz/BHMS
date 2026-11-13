const { test } = require('node:test');
const assert = require('node:assert/strict');
const { splitUtilities } = require('../../src/features/payments/utility-billing');
test('1000 electricity and 500 water split among five tenants is 300 each', () => {
  assert.deepEqual(
    splitUtilities('1000', '500', 5),
    Array(5).fill({ electricity_cents: 20000, water_cents: 10000 }),
  );
});
test('three occupants pay the entire bill, regardless of five-slot capacity', () => {
  const shares = splitUtilities('1000', '500', 3);
  assert.deepEqual(
    shares.map((s) => s.electricity_cents + s.water_cents),
    [50000, 50000, 50000],
  );
  assert.equal(
    shares.reduce((sum, s) => sum + s.electricity_cents, 0),
    100000,
  );
  assert.equal(
    shares.reduce((sum, s) => sum + s.water_cents, 0),
    50000,
  );
});
test('rounding conserves both totals, remains deterministic and differs by at most a centavo', () => {
  for (let count = 1; count <= 50; count++)
    for (let electric = 0; electric < 103; electric += 7)
      for (let water = 0; water < 103; water += 11) {
        if (electric + water < count) continue;
        const shares = splitUtilities((electric / 100).toFixed(2), (water / 100).toFixed(2), count);
        assert.equal(
          shares.reduce((sum, s) => sum + s.electricity_cents, 0),
          electric,
        );
        assert.equal(
          shares.reduce((sum, s) => sum + s.water_cents, 0),
          water,
        );
        const combined = shares.map((s) => s.electricity_cents + s.water_cents);
        assert(Math.min(...combined) > 0);
        assert(Math.max(...combined) - Math.min(...combined) <= 1);
      }
});
test('vacant rooms, invalid totals, insufficient and overflowing amounts are rejected', () => {
  for (const args of [
    [100, 50, 0],
    [-1, 50, 3],
    ['1.001', 0, 1],
    [0, 0, 1],
    ['0.01', 0, 2],
    ['9999999999.99', '0.01', 1],
    [1, 1, 1.5],
  ])
    assert.throws(() => splitUtilities(...args));
  assert.deepEqual(splitUtilities(0, '1.00', 1), [{ electricity_cents: 0, water_cents: 100 }]);
});
