import { groupReceipts } from './group-receipts';
describe('Combined receipt history', () => {
  it('retains one receipt total and original allocations without changing report inputs', () => {
    const rows = [
      { id: 92, amount: 500, receipt_group_id: 'same', payment_for: 'utility', room_number: '101' },
      { id: 91, amount: 1500, receipt_group_id: 'same', payment_for: 'rent', room_number: '106' },
      { id: 93, amount: 3000, payment_for: 'deposit', room_number: '106' },
    ];
    const grouped = groupReceipts(rows);
    expect(grouped).toHaveLength(2);
    expect(grouped[0]).toMatchObject({ id: 91, amount: 2000, payment_for: 'combined' });
    expect(rows[0].amount).toBe(500);
    expect(grouped[1].payment_for).toBe('deposit');
  });
});
