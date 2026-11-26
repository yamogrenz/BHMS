import { buildOwnerReport, manilaDate, monthLabel, ownerReportCsv, ReportLease, ReportPayment, shiftMonth } from './owner-overview.data';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { OwnerOverviewComponent } from './owner-overview.component';

describe('Owner overview report calculations', () => {
  const now = new Date('2026-10-25T05:00:00Z');
  const houses = [{id: 1, name: 'Greenview'}, {id: 2, name: 'Second house'}];
  const rooms = [{id: 10, boarding_house_id: 1, capacity: 5, available_slots: 2, status: 'available'}, {id: 20, boarding_house_id: 2, capacity: 2, leased_occupants: 2, status: 'occupied'}];
  const payment = (overrides: Partial<ReportPayment> = {}): ReportPayment => ({id: 1, amount: 1200, payment_for: 'rent', payment_status: 'paid', created_at: '2026-10-10T04:00:00Z', boarding_house_id: 1, ...overrides});
  const lease = (overrides: Partial<ReportLease> = {}): ReportLease => ({id: 1, booking_id: 8, room_id: 10, room_number: '101', boarding_house_name: 'Greenview', monthly_rate: 1200, status: 'active', booking_status: 'confirmed', start_date: '2026-10-01', ...overrides});
  const report = (payments: ReportPayment[] = [], leases: ReportLease[] = []) => buildOwnerReport(houses, rooms, payments, leases, [{id: 1, status: 'pending'}], [{id: 2, status: 'pending'}], '2026-10', now);
  it('separates verified collections, deposits, pending, refunds, failed and test transactions', () => {
    const data = report([payment(), payment({id: 2, amount: '500.25', payment_for: 'utility'}), payment({id: 3, amount: 3000, payment_for: 'deposit'}), payment({id: 4, payment_status: 'pending'}), payment({id: 5, payment_status: 'refunded'}), payment({id: 6, payment_status: 'failed'}), payment({id: 7, gateway_livemode: false}), payment({id: 8, gateway_livemode: false, payment_status: 'pending'})]);
    expect(data.rent).toBe(1200); expect(data.utilities).toBe(500.25); expect(data.other).toBe(0); expect(data.collections).toBe(1700.25);
    expect(data.deposits).toBe(3000); expect(data.receipts).toBe(4700.25); expect(data.paidCount).toBe(3);
    expect(data.pendingPayments).toBe(1); expect(data.testPayments).toBe(2);
  });
  it('includes verified transient deposits and balances once, excludes pending and refunded stay money',()=>{
    const data=report([payment({payment_for:'reservation',stay_type:'transient',amount:1000}),payment({id:2,payment_for:'transient_balance',stay_type:'transient',amount:2000}),payment({id:3,payment_for:'transient_balance',payment_status:'pending',amount:2000}),payment({id:4,payment_for:'reservation',stay_type:'transient',payment_status:'refunded',amount:1000})]);expect(data.collections).toBe(3000);expect(data.rent).toBe(3000);expect(data.trend.at(-1)?.rent).toBe(3000);expect(data.byProperty[0].rent).toBe(3000);
  });
  it('reconciles utilities, other collections and advances without treating security deposits as collections for the trend', () => {
    const data = report([
      payment({amount: 1000.25}),
      payment({id: 2, amount: 200.1, payment_for: 'utility'}),
      payment({id: 3, amount: 50.05, payment_for: 'other'}),
      payment({id: 4, amount: 300.2, payment_for: 'reservation'}),
      payment({id: 5, amount: 400.3, payment_for: 'reservation', stay_type: 'transient'}),
      payment({id: 6, amount: 500.4, payment_for: 'transient_balance', stay_type: 'transient'}),
      payment({id: 7, amount: 2000, payment_for: 'deposit'}),
      payment({id: 8, amount: 0.01, payment_for: 'other', boarding_house_id: 999}),
      payment({id: 9, amount: 2451.31, payment_for: 'reservation', paid_at: '2026-09-10T05:00:00Z'}),
    ]);
    expect(data.rent).toBe(1900.95);
    expect(data.utilities).toBe(200.1);
    expect(data.other).toBe(50.06);
    expect(data.advances).toBe(300.2);
    expect(data.collections).toBe(2451.31);
    expect(data.receipts).toBe(4451.31);
    expect(data.change).toBe(0);
    expect(data.byProperty[0]).toMatchObject({rent:1900.95, utilities:200.1, other:50.05, advances:300.2, deposits:2000, receipts:4451.3});
    expect(data.trend.at(-1)).toMatchObject({rent:1900.95, utilities:200.1, other:50.06, advances:300.2, collections:2451.31});
    const csv = ownerReportCsv(data, '2026-10');
    expect(csv).toContain('Utilities collected (PHP)');
    expect(csv).toContain('Reservation advances (PHP)');
    expect(csv).toContain('"2451.31"');
    expect(csv).toContain('"4451.31"');
    expect(csv).not.toContain('Income collected');
  });
  it('uses paid_at in Philippines time rather than record or billing month', () => {
    const data = report([payment({paid_at: '2026-09-30T16:15:00Z', created_at: '2026-09-28T01:00:00Z'}), payment({id: 2, paid_at: '2026-10-31T16:01:00Z'}), payment({id: 3, paid_at: 'invalid'})]);
    expect(data.rent).toBe(1200); expect(data.paidCount).toBe(1);
    expect(manilaDate(new Date('2026-12-31T16:01:00Z'))).toBe('2027-01-01');
  });
  it('handles year boundaries, six month buckets, and zero-based comparisons honestly', () => {
    expect(shiftMonth('2026-01', -1)).toBe('2025-12'); expect(monthLabel('2026-01')).toContain('Jan');
    const data = report([payment(), payment({id: 2, amount: 600, paid_at: '2026-09-10T05:00:00Z'})]);
    expect(data.trend.map(p => p.month)).toEqual(['2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10']);
    expect(data.trend[5].rent).toBe(1200); expect(data.change).toBe(100); expect(report().change).toBeNull(); expect(report().chartMax).toBe(1);
  });
  it('counts slots rather than rooms and does not invent unknown capacity', () => {
    const data = report(); expect(data.total).toBe(7); expect(data.available).toBe(2); expect(data.filled).toBe(5); expect(data.occupancy).toBe(71);
    const unknown = buildOwnerReport([], [{id: 1, capacity: 2, status: 'available'}], [], [], [], [], '2026-10', now);
    expect(unknown.capacityComplete).toBe(false); expect(unknown.occupancy).toBeNull();
  });
  it('keeps current lease run rate separate from cash and excludes future, ended, and unclaimed leases', () => {
    const data = report([], [lease(), lease({id: 2, status: 'pending_verification'}), lease({id: 3, start_date: '2026-11-01'}), lease({id: 4, end_date: '2026-10-25'}), lease({id: 5, status: 'ended'}), lease({id: 6, booking_status: 'cancelled'})]);
    expect(data.runRate).toBe(1200); expect(data.activeLeases).toBe(1); expect(data.collections).toBe(0); expect(data.invitations).toBe(1);
  });
  it('uses only server-calculated current-month balances, flags missing balances, and keeps overdue separate', () => {
    const data = report([], [lease({billing_month: '2026-10', current_due_date: '2026-10-01', current_payment_status: 'overdue', current_remaining_amount: '700.25'}), lease({id: 2, billing_month: '2026-10', current_due_date: '2026-10-28', current_payment_status: 'unpaid', current_remaining_amount: 1200}), lease({id: 3, billing_month: '2026-09', current_due_date: '2026-09-01', current_remaining_amount: 9000}), lease({id: 4, billing_month: '2026-10', current_due_date: '2026-10-01', current_payment_status: 'pending'})]);
    expect(data.outstanding).toBe(1900.25); expect(data.overdue).toBe(700.25); expect(data.incompleteBalances).toBe(true);
  });
  it('groups properties using stable ids, supports legacy lease joins, and does not guess duplicate names', () => {
    const data = report([payment(), payment({id: 2, boarding_house_id: undefined, booking_id: 8}), payment({id: 3, boarding_house_id: undefined, boarding_house_name: 'Second house'}), payment({id: 4, boarding_house_id: 99})], [lease()]);
    expect(data.byProperty[0].rent).toBe(2400); expect(data.byProperty[1].rent).toBe(1200); expect(data.unmatched).toBe(1);
    const duplicate = buildOwnerReport([{id: 1, name: 'Same'}, {id: 2, name: 'Same'}], [], [payment({boarding_house_id: undefined, boarding_house_name: 'Same'})], [], [], [], '2026-10', now);
    expect(duplicate.unmatched).toBe(1); expect(duplicate.collections).toBe(1200); expect(duplicate.byProperty.every(p => p.rent === 0)).toBe(true);
  });
  it('deduplicates ids and ignores corrupt or negative amounts instead of emitting NaN', () => {
    const data = report([payment(), payment({id: '1'}), payment({id: 2, amount: 'not money'}), payment({id: 3, amount: -10}), payment({id: 4, amount: Infinity})]);
    expect(data.rent).toBe(1200); expect(data.excludedPaid).toBe(3); expect(Number.isFinite(data.collections)).toBe(true); expect(data.pendingBookings).toBe(1); expect(data.pendingVisits).toBe(1);
  });
  it('creates spreadsheet-safe CSV with selected-month totals and a current-snapshot disclaimer', () => {
    const data = report([payment()]); data.byProperty[0].name = '=HYPERLINK("bad")';
    const csv = ownerReportCsv(data, '2026-10');
    expect(csv).toContain('"\'=HYPERLINK(""bad"")"'); expect(csv).toContain('1200.00'); expect(csv).toContain('2026-10'); expect(csv).toContain('2026-10-25'); expect(csv).toContain('not historical month-end'); expect(csv).not.toContain('owner@example.com');
  });
});

describe('Owner overview interface', () => {
  let fixture: ComponentFixture<OwnerOverviewComponent>;
  const ready = Object.fromEntries(['properties', 'rooms', 'payments', 'leases', 'bookings', 'visits'].map(key => [key, 'ready']));
  const element = () => fixture.nativeElement as HTMLElement;
  beforeEach(() => { TestBed.configureTestingModule({imports: [OwnerOverviewComponent]}); fixture = TestBed.createComponent(OwnerOverviewComponent); fixture.componentRef.setInput('now', new Date('2026-10-25T05:00:00Z')); });
  it('keeps unloaded and failed data distinct from an empty portfolio', () => {
    fixture.detectChanges(); expect(element().querySelector('app-loading-skeleton[aria-busy="true"]')).not.toBeNull(); expect(element().querySelector('.income > strong')).toBeNull();
    fixture.componentRef.setInput('sources', ready); fixture.detectChanges();
    expect(element().querySelector('.income > strong')?.textContent).toContain('0'); expect(element().querySelector('.property-panel')?.textContent).toContain('No properties yet');
    fixture.componentRef.setInput('sources', {...ready, payments: 'error'}); fixture.detectChanges();
    expect(element().querySelector('[role="alert"]')?.textContent).toContain('payments'); expect(element().querySelector('.income > strong')?.textContent?.trim()).toBe('—'); expect(element().querySelector('.collection-chart')).toBeNull();
  });
  it('selects report months, opens exact chart data, and emits review navigation without a refresh button', () => {
    fixture.componentRef.setInput('sources', ready); fixture.detectChanges();
    const dialog = element().querySelector('dialog')!;
    const show = vi.fn(() => dialog.setAttribute('open', '')); Object.defineProperty(dialog,'showModal',{configurable:true,writable:true,value:show});
    element().querySelector<HTMLButtonElement>('.chart-data-trigger')!.click(); fixture.detectChanges();
    expect(element().querySelectorAll('.chart-data tbody tr')).toHaveLength(6);
    const select = element().querySelector('select')!; select.value = '2026-09'; select.dispatchEvent(new Event('change')); fixture.detectChanges();
    expect(fixture.componentInstance.month()).toBe('2026-09'); fixture.componentInstance.setMonth('not a month'); expect(fixture.componentInstance.month()).toBe('2026-09');
    const navigate = vi.fn(); fixture.componentInstance.navigateRequested.subscribe(navigate);
    element().querySelector<HTMLButtonElement>('.attention-list button')!.click();
    expect(navigate).toHaveBeenCalledWith('bookings'); expect(element().querySelector('.refresh')).toBeNull(); expect(show).toHaveBeenCalledOnce();
  });
  it('retains one completed snapshot while the next polling batch is in flight, without clearing charts or month selection', () => {
    fixture.componentRef.setInput('sources', ready);
    fixture.componentRef.setInput('payments', [{id: 1, amount: 100, payment_for: 'rent', payment_status: 'paid', created_at: '2026-10-20T00:00:00Z'}]); fixture.detectChanges();
    expect(fixture.componentInstance.data().collections).toBe(100);
    fixture.componentRef.setInput('sources', {...ready, payments: 'loading'}); fixture.detectChanges();
    fixture.componentRef.setInput('payments', [{id: 2, amount: 200, payment_for: 'rent', payment_status: 'paid', created_at: '2026-10-20T00:00:00Z'}]); fixture.detectChanges();
    expect(fixture.componentInstance.data().collections).toBe(100); expect(element().querySelector('.collection-chart')).not.toBeNull(); expect(element().querySelector('.income > strong')?.textContent).toContain('100');
    fixture.componentRef.setInput('sources', ready); fixture.detectChanges(); expect(fixture.componentInstance.data().collections).toBe(200);
    fixture.componentInstance.setMonth('2026-09'); fixture.componentRef.setInput('sources', {...ready, leases: 'loading'}); fixture.detectChanges();
    expect(fixture.componentInstance.month()).toBe('2026-09'); expect(fixture.componentInstance.ready('payments')).toBe(true);
  });
  it('downloads a formatted report from the selected snapshot and prevents duplicate exports', async () => {
    const create = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:excel');
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    try {
      await fixture.componentInstance.downloadExcel(); expect(create).not.toHaveBeenCalled();
      fixture.componentRef.setInput('sources', ready); fixture.detectChanges();
      expect(element().querySelector('.export')?.textContent).toContain('Export Excel');
      const first = fixture.componentInstance.downloadExcel();
      const duplicate = fixture.componentInstance.downloadExcel();
      expect(fixture.componentInstance.exporting()).toBe(true);
      fixture.componentInstance.setMonth('2026-09');
      await Promise.all([first, duplicate]);
      expect(create).toHaveBeenCalledOnce();
      expect(create.mock.calls[0][0]).toMatchObject({ type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      expect((click.mock.instances[0] as HTMLAnchorElement).download).toBe('KALIrent-collections-2026-10.xlsx');
      expect(fixture.componentInstance.exporting()).toBe(false); expect(fixture.componentInstance.exportError()).toBe('');
    } finally { create.mockRestore(); click.mockRestore(); }
  }, 30_000);
  it('recovers from export failures with a clear retry message', async () => {
    const create = vi.spyOn(URL, 'createObjectURL').mockImplementation(() => { throw Error('Download unavailable'); });
    try {
      fixture.componentRef.setInput('sources', ready); fixture.detectChanges();
      await fixture.componentInstance.downloadExcel(); fixture.detectChanges();
      expect(fixture.componentInstance.exporting()).toBe(false);
      expect(element().querySelector('[role="alert"]')?.textContent).toContain('Please try again');
    } finally { create.mockRestore(); }
  }, 30_000);
  it('exports only ready reports as a downloadable CSV without account or network writes', () => {
    const create = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:report'), click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    fixture.componentInstance.download(); expect(create).not.toHaveBeenCalled();
    fixture.componentRef.setInput('sources', ready); fixture.detectChanges(); fixture.componentInstance.download();
    expect(create).toHaveBeenCalledOnce(); expect((click.mock.instances[0] as HTMLAnchorElement).download).toBe('KALIrent-collections-2026-10.csv');
    create.mockRestore(); click.mockRestore();
  });
});
