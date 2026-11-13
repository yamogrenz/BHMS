export function groupReceipts<
  T extends {
    id: number;
    amount: number;
    receipt_group_id?: string | null;
    payment_for: string;
    room_number?: string;
    rent_month?: string;
    boarding_house_name?: string;
  },
>(records: T[]): T[] {
  const seen = new Set<string>();
  return records.flatMap((record) => {
    if (!record.receipt_group_id) return [record];
    if (seen.has(record.receipt_group_id)) return [];
    seen.add(record.receipt_group_id);
    const items = records
      .filter((p) => p.receipt_group_id === record.receipt_group_id)
      .sort((a, b) => a.id - b.id);
    return [
      {
        ...items[0],
        amount: items.reduce((n, p) => n + Math.round(Number(p.amount) * 100), 0) / 100,
        payment_for: 'combined',
        rent_month:
          new Set(items.map((i) => i.rent_month)).size === 1 ? record.rent_month : undefined,
        room_number: items.length > 1 ? 'Multiple rooms / bills' : record.room_number,
        allocations: items,
      },
    ];
  });
}
