import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { TenantOverviewComponent } from './tenant-overview.component';
import {
  currentStays,
  manilaDay,
  rentMilestones,
  separateRequests,
  tenantMilestones,
} from './tenant-overview.data';
import type { LeaseRecord } from '../../leases/lease-records';
import type { Booking } from '../../bookings/booking';
import type { VisitRequest } from '../../visits/visit-request';
import type { RentReminder } from '../../payments/rent-reminder';

const now = new Date('2026-10-31T04:00:00Z');
const lease: LeaseRecord = {
  id: 4,
  booking_id: 10,
  owner_id: 7,
  room_id: 7,
  room_number: '101',
  boarding_house_name: 'Sunset House',
  start_date: '2026-10-14',
  end_date: null,
  monthly_rate: 2000,
  status: 'active',
  billing_month: '2026-10',
  current_due_date: '2026-10-14',
  current_payment_status: 'paid',
  current_remaining_amount: 0,
};
const booking: Booking = {
  id: 11,
  room_id: 7,
  booking_reference: 'BK-NEW',
  room_number: '101',
  boarding_house_name: 'Sunset House',
  move_in_date: '2026-11-05',
  status: 'pending',
  monthly_rate: 2000,
  created_at: '2026-10-31T03:00:00Z',
};
const visit: VisitRequest = {
  id: 8,
  room_number: '102',
  boarding_house_name: 'Second House',
  status: 'approved',
  preferred_visit_date: '2026-11-01',
  preferred_visit_time: '10:00:00',
  created_at: '2026-10-30',
};
const reminder: RentReminder = {
  id: '10:2026-11',
  reminder_key: 'rent',
  booking_id: 10,
  lease_id: 4,
  rent_month: '2026-11',
  due_date: '2026-11-14',
  room_number: '101',
  boarding_house_name: 'Sunset House',
  amount: 2000,
  remaining_amount: 2000,
  days_until_due: 14,
  status: 'unpaid',
  can_pay: true,
  message: '',
  payment_id: null,
  payment_provider: null,
  has_unallocated_payments: false,
};

describe('Tenant overview milestones', () => {
  it('shows the next rent date beyond the reminder window after this month was paid', () => {
    const rows = rentMilestones([lease], [], '2026-10-31');
    expect(rows[0].date).toBe('2026-11-14');
    expect(rows[0].title).toBe('Next rent due in 14 days');
    expect(rows[0].urgent).toBe(false);
  });
  it('clamps month-end billing and handles leap years and December rollover', () => {
    const endOfMonth = {
      ...lease,
      start_date: '2026-01-31',
      billing_month: '2026-01',
      current_due_date: '2026-01-31',
    };
    expect(rentMilestones([endOfMonth], [], '2026-01-31')[0].date).toBe('2026-02-28');
    expect(
      rentMilestones(
        [{ ...endOfMonth, start_date: '2028-01-31', billing_month: '2028-01' }],
        [],
        '2028-01-31',
      )[0].date,
    ).toBe('2028-02-29');
    expect(
      rentMilestones(
        [{ ...lease, start_date: '2026-12-14', billing_month: '2026-12' }],
        [],
        '2026-12-31',
      )[0].date,
    ).toBe('2027-01-14');
  });
  it('never advances an overdue unpaid balance to a future reminder', () => {
    const unpaid = { ...lease, current_payment_status: 'overdue', current_remaining_amount: 500 };
    const rows = rentMilestones([unpaid], [reminder], '2026-10-31');
    expect(rows).toHaveLength(1);
    expect(rows[0].date).toBe('2026-10-14');
    expect(rows[0].title).toBe('Rent 17 days overdue');
    expect(rows[0].urgent).toBe(true);
  });
  it('shows pending receipts as owner review and partial payments as a balance review', () => {
    const pending = rentMilestones(
      [lease],
      [{ ...reminder, status: 'pending', can_pay: false }],
      '2026-10-31',
    )[0];
    expect(pending.title).toBe('Rent receipt awaiting review');
    expect(pending.action).toBe('View receipt');
    expect(pending.urgent).toBe(false);
    expect(
      rentMilestones([], [{ ...reminder, status: 'partial', can_pay: false }], '2026-10-31')[0]
        .action,
    ).toBe('Review balance');
  });
  it('does not schedule rent on or after move-out and separates future stays', () => {
    expect(rentMilestones([{ ...lease, end_date: '2026-11-14' }], [], '2026-10-31')).toHaveLength(
      0,
    );
    expect(currentStays([{ ...lease, end_date: '2026-10-31' }], '2026-10-31')).toHaveLength(0);
    const future = {
      ...lease,
      start_date: '2026-11-05',
      current_due_date: null,
      current_payment_status: 'not_due',
    };
    expect(currentStays([future], '2026-10-31')).toHaveLength(0);
    expect(
      tenantMilestones([future], [], [], [], now).some((row) => row.title === 'Move-in in 5 days'),
    ).toBe(true);
  });
  it('keeps a separate request for the same room while hiding its linked lease booking', () => {
    expect(
      separateRequests([{ ...booking, id: 10, status: 'confirmed' }, booking], [lease]).map(
        (row) => row.id,
      ),
    ).toEqual([11]);
  });
  it('distinguishes approved visits from preferred pending dates and excludes cancelled and elapsed visits', () => {
    const rows = tenantMilestones(
      [],
      [],
      [
        visit,
        { ...visit, id: 9, status: 'pending', preferred_visit_date: '2026-11-02' },
        { ...visit, id: 10, status: 'cancelled' },
        { ...visit, id: 12, preferred_visit_date: '2026-10-30' },
        { ...visit, id: 13, preferred_visit_date: '2026-10-31', preferred_visit_time: '09:00' },
      ],
      [],
      now,
    );
    expect(rows.map((row) => row.title)).toEqual([
      'Upcoming visit tomorrow',
      'Requested visit in 2 days',
    ]);
    expect(rows[1].detail).toContain('Awaiting owner approval');
  });
  it('orders urgent rent ahead of upcoming visits, limits milestones and ignores invalid dates', () => {
    const rows = tenantMilestones(
      [{ ...lease, current_payment_status: 'overdue' }],
      [],
      [
        visit,
        { ...visit, id: 9, preferred_visit_date: '2026-11-03' },
        { ...visit, id: 10, preferred_visit_date: '2026-11-04' },
        { ...visit, id: 11, preferred_visit_date: 'bad' },
      ],
      [],
      now,
    );
    expect(rows).toHaveLength(3);
    expect(rows[0].urgent).toBe(true);
    expect(rows[1].id).toBe('visit:8');
  });
});

describe('Tenant overview', () => {
  let fixture: ComponentFixture<TenantOverviewComponent>;
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    vi.setSystemTime(now);
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    fixture = TestBed.createComponent(TenantOverviewComponent);
  });
  afterEach(() => {
    fixture.destroy();
    vi.useRealTimers();
  });
  it('shows useful empty states and no fabricated rent or unread counts', async () => {
    fixture.componentRef.setInput('paymentCount', 3);
    await fixture.whenStable();
    const root: HTMLElement = fixture.nativeElement;
    expect(root.textContent).toContain('No current lease');
    expect(root.textContent).toContain('3 receipt records');
    expect(root.querySelectorAll('.tenant-overview-metrics article')).toHaveLength(4);
    expect(root.textContent).toContain('Your next home starts here');
    expect(root.querySelector('.tenant-unread-count')).toBeNull();
  });
  it('renders a real rent countdown and a tomorrow visit instead of the old blank rent message', async () => {
    fixture.componentRef.setInput('leases', [lease]);
    fixture.componentRef.setInput('visits', [visit]);
    await fixture.whenStable();
    const text = fixture.nativeElement.textContent;
    expect(text).toContain('Next rent due in 14 days');
    expect(text).toContain('Upcoming visit tomorrow');
    expect(text).not.toContain('No rent reminder needs your attention');
  });
  it('labels the current tenancy and separate pending application for the same room explicitly', async () => {
    fixture.componentRef.setInput('leases', [lease]);
    fixture.componentRef.setInput('bookings', [
      { ...booking, id: 10, status: 'confirmed' },
      booking,
    ]);
    await fixture.whenStable();
    const root: HTMLElement = fixture.nativeElement;
    expect(root.querySelectorAll('.tenant-overview-booking')).toHaveLength(1);
    expect(root.textContent).toContain('separate from your current lease');
    expect(root.querySelector('.tenant-overview-booking')?.textContent).toContain('BK-NEW');
    expect(root.querySelector('.tenant-current-stay')?.textContent).toContain('Active lease');
    expect(fixture.componentInstance.pending()).toBe(1);
  });
  it('uses live unread, receipt and repair counts and routes shortcuts to their tabs', async () => {
    const navigate = vi.fn(), message = vi.fn();
    fixture.componentInstance.navigateRequested.subscribe(navigate);
    fixture.componentInstance.messageRequested.subscribe(message);
    fixture.componentRef.setInput('ownerUnreadCount', 2);
    fixture.componentRef.setInput('payments', [
      { payment_status: 'pending' },
      { payment_status: 'paid' },
    ]);
    fixture.componentRef.setInput('maintenance', [
      { id: 1, status: 'pending', title: 'Leak' },
      { id: 2, status: 'resolved', title: 'Done' },
    ]);
    fixture.componentRef.setInput('leases', [lease]);
    await fixture.whenStable();
    const root: HTMLElement = fixture.nativeElement;
    expect(root.querySelectorAll('.tenant-shortcut-count')).toHaveLength(4);
    expect(root.querySelector('.tenant-unread-count')?.textContent).toBe('2');
    for (const button of root.querySelectorAll<HTMLButtonElement>(
      '.tenant-overview-actions button',
    ))
      button.click();
    expect(navigate.mock.calls.map((call) => call[0])).toEqual([
      'payments',
      'maintenance',
      'leases',
    ]);
    expect(message).toHaveBeenCalledWith({record:expect.objectContaining({kind:'lease'}),ownerId:7,context:'Sunset House · Room 101'});
    fixture.componentRef.setInput('ownerUnreadCount', 0);
    await fixture.whenStable();
    expect(root.querySelector('.tenant-unread-count')).toBeNull();
  });
  it('shows review status without presenting submitted receipts as another payment to make', async () => {
    fixture.componentRef.setInput('leases', [
      { ...lease, current_payment_status: 'pending', current_remaining_amount: 2000 },
    ]);
    fixture.componentRef.setInput('reminders', [
      { ...reminder, status: 'pending', can_pay: false },
    ]);
    await fixture.whenStable();
    expect(fixture.componentInstance.rentBalance()).toBe(0);
    expect(fixture.nativeElement.textContent).toContain('In review');
    expect(fixture.nativeElement.textContent).not.toContain('Pay rent');
  });
  it('shows only pending applications in the preview and keeps the full booking count available', async () => {
    fixture.componentRef.setInput('bookings', [
      booking,
      { ...booking, id: 12, status: 'cancelled' },
      { ...booking, id: 13, status: 'rejected' },
      { ...booking, id: 14, status: 'completed' },
    ]);
    await fixture.whenStable();
    expect(fixture.componentInstance.pending()).toBe(1);
    expect(fixture.nativeElement.querySelectorAll('.tenant-overview-booking')).toHaveLength(1);
  });
  it('counts future visits without cancelled, invalid, or elapsed appointments', async () => {
    fixture.componentRef.setInput('visits', [
      visit,
      { ...visit, id: 9, status: 'pending' },
      { ...visit, id: 10, status: 'cancelled' },
      { ...visit, id: 11, preferred_visit_date: 'invalid' },
      { ...visit, id: 12, preferred_visit_date: '2026-10-31', preferred_visit_time: '09:00' },
    ]);
    await fixture.whenStable();
    expect(fixture.componentInstance.upcomingVisits()).toHaveLength(2);
    expect(fixture.componentInstance.approvedVisits()).toBe(1);
    const navigate = vi.fn();
    fixture.componentInstance.navigateRequested.subscribe(navigate);
    fixture.nativeElement
      .querySelector('.tenant-overview-metrics article:nth-child(2) button')
      .click();
    expect(navigate).toHaveBeenCalledWith('visits');
  });
  it('opens the current room lease in place, follows refreshed details, and keeps My leases as navigation', async () => {
    fixture.componentRef.setInput('leases', [lease, { ...lease, id: 9, room_number: '107', start_date: '2026-09-01' }]);
    await fixture.whenStable();
    const navigate = vi.fn();
    fixture.componentInstance.navigateRequested.subscribe(navigate);
    const root = fixture.nativeElement as HTMLElement;
    const room = root.querySelector<HTMLButtonElement>('.tenant-current-stay')!;
    room.focus(); room.click(); await fixture.whenStable();
    expect(root.querySelector('.tenant-lease-dialog')?.textContent).toContain('Room 101');
    expect(root.querySelector('.tenant-lease-dialog')?.textContent).not.toContain('Room 107');
    expect(root.querySelector('.tenant-leases-card')).toBeNull();
    expect(navigate).not.toHaveBeenCalled();
    fixture.componentRef.setInput('leases', [{ ...lease, notes: 'Updated tenancy note' }]);
    await fixture.whenStable();
    expect(root.querySelector('.tenant-lease-dialog')?.textContent).toContain('Updated tenancy note');
    root.querySelector<HTMLButtonElement>('.lease-close')!.click(); await fixture.whenStable();
    expect(root.querySelector('.tenant-lease-dialog')).toBeNull();
    expect(root.querySelector('.tenant-overview')?.hasAttribute('inert')).toBe(false);
    expect(document.activeElement).toBe(room);
    room.click(); await fixture.whenStable();
    root.querySelector('.tenant-lease-dialog')!.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', bubbles: true}));
    await fixture.whenStable();
    expect(root.querySelector('.tenant-lease-dialog')).toBeNull();
    root.querySelector<HTMLButtonElement>('.tenant-panel-heading button')!.click();
    expect(navigate).toHaveBeenCalledWith('leases');
  });
  it('opens the clicked booking in a details card and restores focus without changing tabs', async () => {
    fixture.componentRef.setInput('token', 'overview-test');
    fixture.componentRef.setInput('bookings', [
      booking,
      { ...booking, id: 12, booking_reference: 'BK-SECOND', room_number: '107' },
    ]);
    await fixture.whenStable();
    const navigate = vi.fn();
    fixture.componentInstance.navigateRequested.subscribe(navigate);
    const root = fixture.nativeElement as HTMLElement;
    const button = [...root.querySelectorAll<HTMLButtonElement>('.tenant-overview-booking')].find(
      (row) => row.textContent?.includes('BK-NEW'),
    )!;
    button.focus();
    button.click();
    await fixture.whenStable();
    expect(root.querySelector('.tenant-booking-dialog')?.textContent).toContain('BK-NEW');
    expect(root.querySelector('.tenant-booking-dialog')?.textContent).not.toContain('BK-SECOND');
    expect(root.querySelector('.tenant-bookings-card')).toBeNull();
    expect(navigate).not.toHaveBeenCalled();
    root.querySelector<HTMLButtonElement>('.tenant-booking-close')!.click();
    await fixture.whenStable();
    expect(root.querySelector('.tenant-booking-dialog')).toBeNull();
    expect(document.activeElement).toBe(button);
    root.querySelector<HTMLButtonElement>('.tenant-requests-heading button')!.click();
    expect(navigate).toHaveBeenCalledWith('bookings');
  });
  it('loads the matching submitted receipt in place and leaves overview navigation unchanged', async () => {
    fixture.componentRef.setInput('user', {
      id: 2,
      role: 'tenant',
      full_name: 'Maria',
      email: 'tenant@example.test',
    });
    fixture.componentRef.setInput('token', 'overview-test');
    fixture.componentRef.setInput('leases', [lease]);
    fixture.componentRef.setInput('reminders', [
      { ...reminder, status: 'pending', can_pay: false, payment_id: 90 },
    ]);
    fixture.componentRef.setInput('payments', [
      {
        id: 90,
        booking_id: 10,
        amount: 2000,
        payment_for: 'rent',
        payment_status: 'pending',
        rent_month: '2026-11',
        created_at: '2026-10-31',
      },
    ]);
    await fixture.whenStable();
    const navigate = vi.fn();
    fixture.componentInstance.navigateRequested.subscribe(navigate);
    const root = fixture.nativeElement as HTMLElement,
      button = root.querySelector<HTMLButtonElement>('.tenant-milestone-record')!;
    button.focus();
    button.click();
    await fixture.whenStable();
    TestBed.inject(HttpTestingController).expectOne('http://localhost:5000/api/payments/monthly-bills').flush([{key:'owner:7',owner_id:7,total:'0.00',items:[{id:'rent:10:2026-11',type:'rent',booking_id:10,room_number:'101',boarding_house_name:'Sunset House',month:'2026-11',due_date:'2026-11-14',amount:'2000.00',status:'pending',can_pay:false,payment_id:90}]}]);
    await fixture.whenStable();
    expect(root.querySelector('.tenant-bill-card')?.textContent).toContain('Pending verification');
    expect(root.querySelector('.tenant-bill-submit')).toBeNull();
    root.querySelector<HTMLButtonElement>('.tenant-bill-proof')!.click();await fixture.whenStable();
    TestBed.inject(HttpTestingController)
      .expectOne('http://localhost:5000/api/payments/90')
      .flush({
        id: 90,
        booking_id: 10,
        booking_reference: 'BK-RECEIPT-90',
        amount: 2000,
        payment_for: 'rent',
        payment_status: 'pending',
        rent_month: '2026-11',
        created_at: '2026-10-31',
      });
    await fixture.whenStable();
    expect(root.querySelector('.payment-details-card')?.textContent).toContain('BK-RECEIPT-90');
    expect(navigate).not.toHaveBeenCalled();
    root.querySelector<HTMLButtonElement>('.payment-modal-close')!.click();
    await fixture.whenStable();
    TestBed.inject(HttpTestingController).expectOne('http://localhost:5000/api/payments/monthly-bills').flush([]);await fixture.whenStable();
    expect(root.querySelector('.payment-details-card')).toBeNull();
    expect(root.querySelector('.tenant-bill-card')).not.toBeNull();
    root.querySelector<HTMLButtonElement>('.tenant-bill-close')!.click();await fixture.whenStable();
    expect(document.activeElement).toBe(button);
    root.querySelector<HTMLButtonElement>('.tenant-payments-view-all')!.click();
    expect(navigate).toHaveBeenCalledWith('payments');
    TestBed.inject(HttpTestingController).verify();
  });
  it('shows upcoming bill details instead of an unrelated receipt for a different month', async () => {
    fixture.componentRef.setInput('leases', [lease]);
    fixture.componentRef.setInput('payments', [
      {
        id: 91,
        booking_id: 10,
        amount: 2000,
        payment_for: 'rent',
        payment_status: 'paid',
        rent_month: '2026-10',
        created_at: '2026-10-31',
      },
    ]);
    await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;
    root.querySelector<HTMLButtonElement>('.tenant-milestone-record')!.click();
    await fixture.whenStable();
    expect(root.querySelector('.tenant-bill-card')?.textContent).toContain('November 2026');
    expect(root.querySelector('.payment-details-card')).toBeNull();
    TestBed.inject(HttpTestingController).expectNone((req) => req.url.includes('/api/payments/'));
    root.querySelector<HTMLButtonElement>('.tenant-bill-close')!.click();
    await fixture.whenStable();
    expect(root.querySelector('.tenant-bill-card')).toBeNull();
  });
  it('updates countdowns across midnight in Manila and stops the clock when destroyed', async () => {
    vi.setSystemTime(new Date('2026-10-31T15:59:30Z'));
    fixture.componentRef.setInput('visits', [visit]);
    fixture.componentInstance.clock.set(new Date());
    await fixture.whenStable();
    expect(fixture.nativeElement.textContent).toContain('Upcoming visit tomorrow');
    vi.advanceTimersByTime(60_000);
    await fixture.whenStable();
    expect(manilaDay(fixture.componentInstance.clock())).toBe('2026-11-01');
    expect(fixture.nativeElement.textContent).toContain('Upcoming visit today');
    const clock = fixture.componentInstance.clock();
    fixture.destroy();
    vi.advanceTimersByTime(60_000);
    expect(fixture.componentInstance.clock()).toBe(clock);
  });
});
