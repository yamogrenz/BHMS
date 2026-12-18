import { LoadingSkeletonComponent } from '../../../shared/loading-skeleton/loading-skeleton.component';
import { recordMessageFor, type OwnerMessageRequest } from '../../../shared/message-owner/owner-message';
import { TenantLeasesComponent, type LeaseRentRequest } from '../../leases/tenant-leases/tenant-leases.component';
import { TenantBookingsComponent } from '../../bookings/tenant-bookings/tenant-bookings.component';
import { TenantRentDetailsComponent } from './tenant-rent-details.component';
import type { Payment } from '../../payments/payment';
import { CurrencyPipe, DatePipe } from '@angular/common';
import {
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import type { User } from '../../../../models';
import { automaticRefresh } from '../../../../services/automatic-refresh';
import type { Booking } from '../../bookings/booking';
import type { LeaseRecord } from '../../leases/lease-records';
import type { RentReminder } from '../../payments/rent-reminder';
import type { VisitRequest } from '../../visits/visit-request';
import {
  upcomingVisitRequests,
  currentStays,
  manilaDay,
  rentMilestones,
  roomName,
  separateRequests,
  tenantMilestones,
  type TenantDestination,
  type TenantMilestone,
} from './tenant-overview.data';

@Component({
  selector: 'app-tenant-overview',
  imports: [LoadingSkeletonComponent, CurrencyPipe, DatePipe, TenantBookingsComponent, TenantRentDetailsComponent, TenantLeasesComponent],
  templateUrl: './tenant-overview.component.html',
  styleUrls: ['./tenant-overview.component.css', './tenant-overview-details.css', './tenant-overview-design.css', './tenant-overview-viewport.css'],
})
export class TenantOverviewComponent {
  readonly role = input<User['role']>('tenant');
  readonly user = input<User | null>(null);
  readonly token = input('');
  readonly paymentError = input('');
  readonly payRequested = output<LeaseRentRequest>();
  readonly depositRequested = output<number>();
  readonly messageRequested = output<OwnerMessageRequest>();
  readonly bookings = input<readonly Booking[]>([]);
  readonly paymentCount = input(0);
  readonly payments = input<readonly Payment[]>([]);
  readonly leases = input<readonly LeaseRecord[]>([]);
  readonly reminders = input<readonly RentReminder[]>([]);
  readonly visits = input<readonly VisitRequest[]>([]);
  readonly ownerUnreadCount = input(0);
  readonly maintenance = input<readonly { id: number; status: string; title: string }[]>([]);
  readonly loading = input(false);
  readonly refreshRequested = output<void>();
  readonly navigateRequested = output<TenantDestination>();
  readonly selectedLease = signal<LeaseRecord | null>(null);
  readonly selectedBooking = signal<Booking | null>(null);
  readonly selectedBill = signal<TenantMilestone | null>(null);
  readonly modalOpen = computed(
    () => !!(this.selectedLease() || this.selectedBooking() || this.selectedBill()),
  );
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  private recordTrigger?: HTMLElement;
  readonly clock = signal(new Date());
  readonly today = computed(() => manilaDay(this.clock()));
  readonly stays = computed(() => currentStays(this.leases(), this.today()));
  readonly stay = computed<LeaseRecord | null>(() => this.stays()[0] ?? null);
  readonly messageTarget = computed(() => [this.stay(), ...this.leases(), ...this.bookings(), ...this.visits()].find(record => record && Number(record.owner_id) > 0) ?? null);
  messageOwner(): void {
    const record = this.messageTarget();
    if (record) this.messageRequested.emit(recordMessageFor(record, 'start_date' in record ? 'lease' : 'move_in_date' in record ? 'booking' : 'visit'));
  }
  readonly requests = computed(() => separateRequests(this.bookings(), this.leases()));
  readonly pendingRequests = computed(() =>
    this.requests().filter((row) => row.status === 'pending'),
  );
  readonly upcomingVisits = computed(() => upcomingVisitRequests(this.visits(), this.clock()));
  readonly approvedVisits = computed(
    () => this.upcomingVisits().filter((row) => row.status === 'approved').length,
  );
  readonly pending = computed(
    () => this.requests().filter((row) => row.status === 'pending').length,
  );
  readonly openIssues = computed(() =>
    this.maintenance().filter((row) => ['pending', 'in_progress'].includes(row.status)),
  );
  readonly pendingReceipts = computed(
    () => this.payments().filter((row) => row.payment_status === 'pending').length,
  );
  readonly activeLeases = computed(
    () =>
      this.leases().filter(
        (row) =>
          row.status === 'active' && (!row.end_date || row.end_date.slice(0, 10) > this.today()),
      ).length,
  );
  readonly milestones = computed(() =>
    tenantMilestones(this.leases(), this.reminders(), this.visits(), this.bookings(), this.clock()),
  );
  readonly nextRent = computed<TenantMilestone | null>(
    () => rentMilestones(this.leases(), this.reminders(), this.today())[0] ?? null,
  );
  readonly due = computed<RentReminder | null>(
    () =>
      [...this.reminders()]
        .filter((row) => row.status !== 'pending')
        .sort((a, b) => a.due_date.localeCompare(b.due_date))[0] ?? null,
  );
  readonly rentBalance = computed(() => {
    const outstanding = this.stays().filter(
      (row) =>
        row.billing_month === this.today().slice(0, 7) &&
        ['unpaid', 'overdue'].includes(row.current_payment_status || ''),
    );
    const covered = new Set(outstanding.map((row) => String(row.id)));
    return (
      outstanding.reduce(
        (sum, row) => sum + Math.max(0, Number(row.current_remaining_amount) || 0),
        0,
      ) +
      this.reminders()
        .filter((row) => row.status !== 'pending' && !covered.has(String(row.lease_id)))
        .reduce((sum, row) => sum + Math.max(0, Number(row.remaining_amount) || 0), 0)
    );
  });
  openLease(record: LeaseRecord, event?: Event): void {
    this.rememberTrigger(event);
    this.selectedLease.set(record);
  }
  openBooking(record: Booking, event?: Event): void {
    this.rememberTrigger(event);
    this.selectedBooking.set(record);
  }
  openPayment(item: TenantMilestone | null, event?: Event): void {
    if (!item) return;
    this.rememberTrigger(event);
    this.selectedBill.set(item);
  }
  openMilestone(item: TenantMilestone, event?: Event): void {
    if (item.kind === 'rent') this.openPayment(item, event);
    else if (item.kind === 'request' && this.pendingRequests()[0])
      this.openBooking(this.pendingRequests()[0], event);
    else this.navigateRequested.emit(item.target);
  }
  closeRecord(): void {
    this.selectedLease.set(null);
    this.selectedBooking.set(null);
    this.selectedBill.set(null);
    const trigger = this.recordTrigger;
    afterNextRender(() => {
      if (trigger?.isConnected) trigger.focus({ preventScroll: true });
    }, { injector: this.injector });
  }
  private rememberTrigger(event?: Event): void {
    this.recordTrigger =
      event?.currentTarget instanceof HTMLElement
        ? event.currentTarget
        : document.activeElement instanceof HTMLElement
          ? document.activeElement
          : undefined;
  }
  readonly room = roomName;
  constructor() {
    inject(DestroyRef).onDestroy(automaticRefresh(() => this.clock.set(new Date()), 60_000));
  }
}
