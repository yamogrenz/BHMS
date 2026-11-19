import { MonthlyBillsComponent } from '../../../monthly-bills/monthly-bills.component';
import { groupReceipts } from '../../../room-payments/group-receipts';
import { DepositPaymentsComponent } from '../../../deposit-payments/deposit-payments.component';
import { DepositPaymentRequest } from '../../../room-payments/room-payments.component';
import { UtilityBillsComponent } from '../../../utility-bills/utility-bills.component';
import { CommonModule } from '@angular/common';
import {
  Component,
  ElementRef,
  OnDestroy,
  ViewChild,
  computed,
  input,
  output,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { User } from '../../../../models';
import {
  RoomPaymentsComponent,
  RentPaymentRequest,
} from '../../../room-payments/room-payments.component';
import { ResponsiveFiltersComponent } from '../../shared/responsive-filters/responsive-filters.component';
import { RecordActivityDirective } from '../../shared/record-activity/record-activity.directive';
import { Payment } from '../payment';
import { RentReminder } from '../rent-reminder';

@Component({
  selector: 'app-tenant-payments',
  imports: [
    MonthlyBillsComponent,
    DepositPaymentsComponent,
    CommonModule,
    FormsModule,
    RoomPaymentsComponent,
    ResponsiveFiltersComponent,
    RecordActivityDirective,
  ],
  templateUrl: './tenant-payments.component.html',
  styleUrls: ['./tenant-payments.component.css','./tenant-payments-refresh.css'],
})
export class TenantPaymentsComponent implements OnDestroy {
  @ViewChild('paymentSearch') private searchInput?: ElementRef<HTMLInputElement>;
  @ViewChild('searchToggle') private searchToggle?: ElementRef<HTMLButtonElement>;
  readonly searchExpanded = signal(false);
  private searchFocusTimer?: ReturnType<typeof setTimeout>;
  readonly user = input.required<User>();
  readonly token = input.required<string>();
  readonly records = input<Payment[]>([]);
  readonly reminders = input<RentReminder[]>([]);
  readonly reminderError = input('');
  readonly highlightChargeId = input<number | null>(null);
  readonly requestedDeposit = input<DepositPaymentRequest | null>(null);
  readonly selectedPayment = input<Payment | null>(null);
  readonly requestedPayment = input<RentPaymentRequest | null>(null);
  readonly recordSelected = output<{ payment: Payment; event: Event }>();
  readonly recordClosed = output<void>();
  readonly changed = output<string>();
  readonly paymentRequestClosed = output<void>();
  readonly rentRequested = output<RentReminder>();
  readonly reminderSelected = output<RentReminder>();
  readonly search = signal('');
  readonly status = signal('all');
  readonly filtered = computed(() => {
    const query = this.search().trim().toLowerCase();
    return groupReceipts(this.records()).filter(
      (payment) =>
        (this.status() === 'all' || payment.payment_status === this.status()) &&
        (!query ||
          [payment, ...(payment.allocations || [])].some((p) =>
            [
              p.room_number,
              p.boarding_house_name,
              p.reference_number,
              p.public_reference,
              p.booking_reference,
              p.rent_month,
            ].some((value) =>
              String(value ?? '')
                .toLowerCase()
                .includes(query),
            ),
          )),
    );
  });
  readonly counts = computed(() => ({
    pending: groupReceipts(this.records()).filter((p) => p.payment_status === 'pending').length,
    paid: groupReceipts(this.records()).filter((p) => p.payment_status === 'paid').length,
    declined: groupReceipts(this.records()).filter((p) => p.payment_status === 'failed').length,
  }));
  toggleSearch(): void {
    if (this.searchExpanded()) {
      this.closeSearch();
      return;
    }
    this.searchExpanded.set(true);
    if (this.searchFocusTimer) clearTimeout(this.searchFocusTimer);
    this.searchFocusTimer = setTimeout(() => this.searchInput?.nativeElement.focus({ preventScroll: true }));
  }
  closeSearch(): void {
    if (this.searchFocusTimer) clearTimeout(this.searchFocusTimer);
    this.searchExpanded.set(false);
    this.searchToggle?.nativeElement.focus({ preventScroll: true });
  }
  ngOnDestroy(): void {
    if (this.searchFocusTimer) clearTimeout(this.searchFocusTimer);
  }
  reset(): void {
    this.search.set('');
    this.status.set('all');
  }
  roomLabel(room?: string): string {
    const name = room?.trim();
    return name === 'Multiple rooms / bills'
      ? name
      : name
        ? /^room\b/i.test(name)
          ? name.replace(/^room\b/i, 'Room')
          : 'Room ' + name
        : 'Room';
  }
  methodLabel(method?: string): string {
    return method === 'gcash'
      ? 'GCash'
      : method === 'bank_transfer'
        ? 'Bank transfer'
        : method === 'cash'
          ? 'Cash'
          : method === 'card'
            ? 'Card'
            : 'Not recorded';
  }
  statusLabel(payment: Payment): string {
    const label =
      payment.payment_status === 'pending'
        ? 'Pending verification'
        : payment.payment_status === 'failed'
          ? 'Declined'
          : payment.payment_status === 'paid'
            ? 'Paid'
            : payment.payment_status === 'refunded'
              ? 'Refunded'
              : payment.payment_status;
    return payment.gateway_livemode === false ? 'TEST · ' + label : label;
  }
  filterSummary(): string {
    return this.status() === 'all'
      ? 'All payments'
      : this.status() === 'pending'
        ? 'Pending verification'
        : this.status() === 'failed'
          ? 'Declined'
          : this.status() === 'paid'
            ? 'Paid'
            : 'Refunded';
  }
}
