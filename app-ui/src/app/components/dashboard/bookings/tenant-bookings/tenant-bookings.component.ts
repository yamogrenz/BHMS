import {ReservationPaymentComponent} from '../../../shared/reservation-payment/reservation-payment.component';
import { ownerMessageFor, type OwnerMessageRequest } from '../../../shared/message-owner/owner-message';
import { credentialIdentity, sameCredentials } from '../../../../services/session-identity';
import { ResponsiveFiltersComponent } from '../../shared/responsive-filters/responsive-filters.component';
import { UpfrontCostsComponent } from '../../../shared/upfront-costs/upfront-costs.component';
import { CurrencyPipe, DatePipe, TitleCasePipe } from '@angular/common';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import {
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { transientMessage } from '../../../../services/transient-message';
import type { LeaseRecord } from '../../leases/lease-records';
import { backendUrl } from '../../../../services/backend-origin.interceptor';
import { RoomPhotosComponent } from '../../shared/room-photos/room-photos.component';

export interface TenantBookingRecord {
  available_slots?:number|null; room_status?:string;
  reservation_fee_cents?: number;reservation_refund_policy?: string;reservation_policy_note?: string;reservation_hold_hours?: number;reservation_state?:string;reservation_credit_cents?:number;reservation_credit_month?:string;

  tenant_profile_image?: string | null;
  owner_profile_image?: string | null;
  id: number;
  booking_reference: string;
  boarding_house_name: string;
  room_number: string;
  move_in_date: string;
  move_out_date?: string | null;
  monthly_rate: number;
  status: string;
  room_type?: string;
  room_thumbnail?: string | null;
  room_image_urls?: string[];
  owner_id?: number;
  length_of_stay_months?: number | null;
  number_of_occupants?: number;
  deposit_amount?: number;
  deposit_months?: number | null;
  notes?: string;
  primary_purpose?: string;
  created_at?: string;
  house_rules_accepted?: boolean;
}
@Component({
  selector: 'app-tenant-bookings',
  imports: [ReservationPaymentComponent,
    ResponsiveFiltersComponent,
    UpfrontCostsComponent,
    CurrencyPipe,
    DatePipe,
    TitleCasePipe,
    FormsModule,
    RoomPhotosComponent,
  ],
  templateUrl: './tenant-bookings.component.html',
  styleUrls: ['./tenant-bookings.component.css','./tenant-bookings.component-section-2.css','./tenant-bookings.component-section-3.css', '../../shared/mobile-record-cards.css'],
})
export class TenantBookingsComponent {
  failedBookingReference(id:number):string { return this.bookings().find(record=>record.id===id)?.booking_reference || 'Booking request'; }
  readonly bookings = input.required<readonly TenantBookingRecord[]>();
  readonly detailsOnly = input(false);
  readonly record = input<TenantBookingRecord | null>(null);
  readonly recordClosed = output<void>();
  readonly leases = input<readonly LeaseRecord[]>([]);
  readonly token = input.required<string>();
  readonly changed = output<void>();
  readonly messageRequested = output<OwnerMessageRequest>();
  readonly search = signal('');
  readonly status = signal('all');
  readonly selectedId = signal<number | null>(null);
  readonly leaseMode = signal(false);
  readonly confirming = signal(false);
  readonly saving = signal(false);
  readonly error = signal('');
  readonly success = transientMessage();
  readonly failedImages = signal(new Set<string>());
  readonly checkedIds = signal(new Set<number>());
  readonly bulkIds = signal<number[]>([]);
  readonly bulkErrors = signal<{ id: number; message: string }[]>([]);
  readonly bulkResult = signal('');
  readonly deletion = signal<TenantBookingRecord[]>([]);
  readonly deleteError = signal('');
  private readonly deletedIds = signal(new Set<number>());
  readonly pendingVisible = computed(() =>
    this.filtered().filter((record) => record.status === 'pending'&&!record.reservation_fee_cents),
  );
  readonly checkedPending = computed(() =>
    this.pendingVisible().filter((record) => this.checkedIds().has(Number(record.id))),
  );
  readonly selectable = computed(() =>
    this.filtered().filter((record) => record.status === 'pending' || this.canDelete(record)),
  );
  readonly checkedDeletable = computed(() =>
    this.filtered().filter(
      (record) => this.canDelete(record) && this.checkedIds().has(Number(record.id)),
    ),
  );
  readonly allChecked = computed(
    () =>
      this.selectable().length > 0 &&
      this.selectable()
        .slice(0, 100)
        .every((record) => this.checkedIds().has(Number(record.id))),
  );
  private sessionVersion = 0;
  private readonly cancellations = signal(new Set<number>());
  readonly records = computed(() =>
    this.bookings()
      .filter((record) => !this.deletedIds().has(Number(record.id)))
      .map((record) =>
        this.cancellations().has(Number(record.id)) ? { ...record, status: 'cancelled' } : record,
      ),
  );
  readonly filtered = computed(() => {
    const query = this.search().trim().toLocaleLowerCase();
    return this.records().filter(
      (record) =>
        (this.status() === 'all' || record.status === this.status()) &&
        (!query ||
          `${this.propertyName(record)} ${record.boarding_house_name} ${record.room_number} ${record.booking_reference}`
            .toLocaleLowerCase()
            .includes(query)),
    );
  });
  readonly selected = computed(
    () => this.records().find((record) => Number(record.id) === this.selectedId()) ?? null,
  );
  readonly selectedLease = computed(() => this.leaseFor(this.selected()));
  private readonly http = inject(HttpClient);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private trigger?: HTMLElement;
  private readonly credential = computed(() => credentialIdentity(this.token()));
  constructor() {
    effect(() => {
      this.credential();
      this.sessionVersion++;
      this.cancellations.set(new Set());
      this.deletedIds.set(new Set());
      this.deletion.set([]);
      this.deleteError.set('');
      this.checkedIds.set(new Set());
      this.bulkIds.set([]);
      this.bulkErrors.set([]);
      this.bulkResult.set('');
      this.selectedId.set(null);
      this.saving.set(false);
      this.confirming.set(false);
      this.error.set('');
      this.success.set('');
    });
    effect(() => {
      const record = this.record();
      if (record) untracked(() => this.open(record));
    });
    effect(() => {
      this.search();
      this.status();
      this.checkedIds.set(new Set());
    });
    effect(() => {
      const allowed = new Set(
          this.records()
            .filter((record) => record.status === 'pending' || this.canDelete(record))
            .map((record) => Number(record.id)),
        ),
        checked = this.checkedIds();
      const kept = new Set([...checked].filter((id) => allowed.has(id)));
      if (kept.size !== checked.size) this.checkedIds.set(kept);
    });
  }
  toggle(record: TenantBookingRecord): void {
    if ((record.status !== 'pending' && !this.canDelete(record)) || this.saving()) return;
    const id = Number(record.id),
      checked = new Set(this.checkedIds());
    if (checked.has(id)) checked.delete(id);
    else if (checked.size < 100) checked.add(id);
    this.checkedIds.set(checked);
  }
  toggleAll(): void {
    if (!this.saving())
      this.checkedIds.set(
        this.allChecked()
          ? new Set()
          : new Set(
              this.selectable()
                .slice(0, 100)
                .map((record) => Number(record.id)),
            ),
      );
  }
  canDelete(record: TenantBookingRecord): boolean {
    return !Number(record.reservation_fee_cents)&&['cancelled', 'rejected'].includes(record.status) && !this.leaseFor(record);
  }
  requestDelete(records: TenantBookingRecord[], event?: Event): void {
    if (
      this.saving() ||
      !records.length ||
      records.length > 100 ||
      records.some((record) => !this.canDelete(record))
    )
      return;
    this.trigger = event?.currentTarget instanceof HTMLElement ? event.currentTarget : undefined;
    this.selectedId.set(null);
    this.confirming.set(false);
    this.deletion.set(records.map((record) => ({ ...record })));
    this.deleteError.set('');
    this.focus('.tenant-delete-keep');
  }
  closeDelete(): void {
    if (!this.saving()) {
      this.deletion.set([]);
      this.deleteError.set('');
      this.focus('.tenant-booking-records');
    }
  }
  confirmDelete(): void {
    const records = this.deletion(),
      token = this.token(),
      version = this.sessionVersion;
    if (
      this.saving() ||
      !token ||
      !records.length ||
      records.some((record) => !this.canDelete(record))
    )
      return;
    this.saving.set(true);
    this.deleteError.set('');
    this.http
      .post<{ deletedIds: number[] }>(
        'http://localhost:5000/api/bookings/mine/deletions',
        {
          confirmDeletion: true,
          bookings: records.map((record) => ({
            id: Number(record.id),
            expectedStatus: record.status,
          })),
        },
        { headers: new HttpHeaders({ Authorization: `Bearer ${token}` }) },
      )
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (result) => {
          if (!sameCredentials(token, this.token()) || version !== this.sessionVersion) return;
          this.saving.set(false);
          if (
            !Array.isArray(result.deletedIds) ||
            result.deletedIds.length !== records.length ||
            records.some((record) => !result.deletedIds.map(Number).includes(Number(record.id)))
          ) {
            this.deleteError.set(
              'Deletion could not be confirmed. Refresh your bookings before trying again.',
            );
            this.changed.emit();
            return;
          }
          const ids = new Set(result.deletedIds.map(Number));
          this.deletedIds.update((current) => new Set([...current, ...ids]));
          this.checkedIds.update((current) => new Set([...current].filter((id) => !ids.has(id))));
          this.closeDelete();
          this.success.set(`${ids.size} booking${ids.size === 1 ? '' : 's'} permanently deleted.`);
          this.changed.emit();
        },
        error: (error) => {
          if (!sameCredentials(token, this.token()) || version !== this.sessionVersion) return;
          this.saving.set(false);
          this.deleteError.set(
            error.error?.message || 'Could not delete bookings. Nothing was deleted.',
          );
          this.focus('.tenant-delete-keep');
          if ([404, 409].includes(error.status)) this.changed.emit();
        },
      });
  }
  openFromRow(record: TenantBookingRecord, event: Event): void {
    if ((event.target as HTMLElement).closest('button,input,label')) return;
    this.open(record, event);
  }
  rowKey(record: TenantBookingRecord, event: KeyboardEvent): void {
    if (event.target !== event.currentTarget || !['Enter', ' '].includes(event.key)) return;
    event.preventDefault();
    this.open(record, event);
  }
  requestBulkCancel(event?: Event): void {
    if (this.saving() || !this.checkedPending().length) return;
    this.trigger = event?.currentTarget instanceof HTMLElement ? event.currentTarget : undefined;
    this.bulkIds.set(
      this.checkedPending()
        .slice(0, 100)
        .map((record) => Number(record.id)),
    );
    this.bulkErrors.set([]);
    this.bulkResult.set('');
    this.focus('.tenant-bulk-keep');
  }
  closeBulk(): void {
    if (this.saving()) return;
    this.bulkIds.set([]);
    this.bulkErrors.set([]);
    this.bulkResult.set('');
    this.focus(
      '.tenant-bulk-cancel:not(:disabled),.tenant-booking-select-all:not(:disabled),.tenant-booking-records',
    );
  }
  confirmBulkCancel(): void {
    const ids = [...this.bulkIds()],
      token = this.token();
    if (!ids.length || ids.length > 100 || !token || this.saving()) return;
    this.saving.set(true);
    this.bulkErrors.set([]);
    this.bulkResult.set('');
    const session = this.sessionVersion,
      queue = [...ids],
      results: { id: number; message: string }[] = [];
    const finish = (result: { id: number; message: string }) => {
      if (!sameCredentials(token, this.token()) || session !== this.sessionVersion) return;
      results.push(result);
      if (results.length < ids.length) {
        next();
        return;
      }
      const completed = results.filter((result) => !result.message).map((result) => result.id),
        failed = results.filter((result) => result.message);
      this.cancellations.update((values) => new Set([...values, ...completed]));
      this.checkedIds.update(
        (values) => new Set([...values].filter((id) => !completed.includes(id))),
      );
      this.saving.set(false);
      const summary = `${completed.length} booking request${completed.length === 1 ? '' : 's'} cancelled. Booking history was kept.`;
      if (failed.length) {
        this.bulkIds.set(failed.map((result) => result.id));
        this.bulkErrors.set(failed);
        this.bulkResult.set(summary);
        this.focus('.tenant-bulk-keep');
      } else {
        this.closeBulk();
        this.success.set(summary);
      }
      this.changed.emit();
    };
    // Reuse the protected single-record endpoint, with at most three requests in flight.
    // Queued requests never start after an account/session change.
    const next = () => {
      if (!sameCredentials(token, this.token()) || session !== this.sessionVersion) return;
      const id = queue.shift();
      if (id === undefined) return;
      this.http
        .post(
          `http://localhost:5000/api/bookings/${id}/cancel`,
          { confirmCancellation: true },
          { headers: new HttpHeaders({ Authorization: `Bearer ${token}` }) },
        )
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({
          next: () => finish({ id, message: '' }),
          error: (error) =>
            finish({
              id,
              message: error.error?.message || 'Could not cancel this request. Please try again.',
            }),
        });
    };
    for (let worker = 0; worker < Math.min(3, ids.length); worker++) next();
  }
  propertyName(record: TenantBookingRecord): string {
    const name = record.boarding_house_name?.trim();
    if (!name) return 'Property not recorded';
    return /^[a-z0-9]+(?:_[a-z0-9]+)+$/.test(name)
      ? name
          .split('_')
          .map((word) => word[0].toUpperCase() + word.slice(1))
          .join(' ')
      : name;
  }
  roomName(record: TenantBookingRecord): string {
    return /^(room|bedspace)\b/i.test(record.room_number)
      ? record.room_number
      : `Room ${record.room_number || 'not recorded'}`;
  }
  duration(record: TenantBookingRecord): string {
    return record.length_of_stay_months
      ? `${record.length_of_stay_months} month${record.length_of_stay_months === 1 ? '' : 's'}`
      : record.move_out_date
        ? 'Fixed term'
        : 'Open ended';
  }
  leaseFor(record: TenantBookingRecord | null): LeaseRecord | undefined {
    return record
      ? this.leases().find((lease) => Number(lease.booking_id) === Number(record.id))
      : undefined;
  }
  thumbnail(record: TenantBookingRecord): string | null {
    const value = record.room_thumbnail;
    if (!value || this.failedImages().has(value)) return null;
    if (value.startsWith('/uploads/'))
      return backendUrl(`http://localhost:5000${value}`, window.location);
    try {
      const parsed = new URL(value);
      return ['http:', 'https:'].includes(parsed.protocol)
        ? backendUrl(value, window.location)
        : null;
    } catch {
      return null;
    }
  }
  imageFailed(record: TenantBookingRecord): void {
    if (record.room_thumbnail)
      this.failedImages.update((values) => new Set([...values, record.room_thumbnail!]));
  }
  open(record: TenantBookingRecord, event?: Event, cancel = false): void {
    if (this.saving()) return;
    this.trigger = event?.currentTarget instanceof HTMLElement ? event.currentTarget : undefined;
    this.selectedId.set(Number(record.id));
    this.leaseMode.set(false);
    this.confirming.set(cancel && record.status === 'pending');
    this.error.set('');
    this.focus(cancel ? '.tenant-cancel-keep' : '.tenant-booking-close');
  }
  showLease(): void {
    if (this.selectedLease()) {
      this.leaseMode.set(true);
      this.focus('.tenant-booking-close');
    }
  }
  close(): void {
    if (this.saving()) return;
    this.selectedId.set(null);
    this.confirming.set(false);
    this.error.set('');
    if (this.trigger?.isConnected) this.trigger.focus();
    this.recordClosed.emit();
  }
  keep(): void {
    if (!this.saving()) {
      this.confirming.set(false);
      this.error.set('');
      this.focus('.tenant-booking-close');
    }
  }
  requestCancel(): void {
    if (this.selected()?.status === 'pending' && !this.saving()) {
      this.leaseMode.set(false);
      this.confirming.set(true);
      this.error.set('');
      this.focus('.tenant-cancel-keep');
    }
  }
  confirmCancel(): void {
    const record = this.selected(),
      token = this.token();
    if (!record || record.status !== 'pending' || !this.confirming() || this.saving() || !token)
      return;
    this.saving.set(true);
    this.error.set('');
    this.focus('.tenant-booking-dialog');
    this.http
      .post<TenantBookingRecord>(
        `http://localhost:5000/api/bookings/${record.id}/cancel`,
        { confirmCancellation: true },
        { headers: new HttpHeaders({ Authorization: `Bearer ${token}` }) },
      )
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          if (!sameCredentials(token, this.token())) return;
          this.cancellations.update((ids) => new Set([...ids, Number(record.id)]));
          this.saving.set(false);
          this.confirming.set(false);
          this.success.set('Booking request cancelled. Your booking history has been kept.');
          this.close();
          this.changed.emit();
        },
        error: (error) => {
          if (!sameCredentials(token, this.token())) return;
          this.saving.set(false);
          this.error.set(error.error?.message || 'Could not cancel the request. Please try again.');
          this.focus('.tenant-cancel-keep');
          if ([404, 409].includes(error.status)) this.changed.emit();
        },
      });
  }
  message(record: TenantBookingRecord): void {
    if (record.owner_id && !this.saving()) this.messageRequested.emit(ownerMessageFor(record));
  }
  private focus(selector: string): void {
    afterNextRender(() => this.host.nativeElement.querySelector<HTMLElement>(selector)?.focus(), {
      injector: this.injector,
    });
  }
  onKey(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      this.deletion().length
        ? this.closeDelete()
        : this.bulkIds().length
          ? this.closeBulk()
          : this.confirming()
            ? this.keep()
            : this.close();
      return;
    }
    if (event.key !== 'Tab') return;
    const modal = event.currentTarget as HTMLElement;
    const controls = [...modal.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),summary')];
    const first = controls[0],
      last = controls.at(-1);
    if (!first || !last) {
      event.preventDefault();
      modal.focus();
    } else if (
      !modal.contains(document.activeElement) ||
      (!event.shiftKey && document.activeElement === last)
    ) {
      event.preventDefault();
      first.focus();
    } else if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    }
  }
}
