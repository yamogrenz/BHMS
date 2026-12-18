import { TenantReviewComponent } from '../../../reviews/tenant-review.component';
import { BookingRentSummaryComponent } from '../booking-rent-schedule.component';
import {BookingGuidanceComponent} from '../booking-guidance.component';
import {bookingStatusLabel, nextBookingAction} from '../booking-guidance';
import {paymentTimeRemaining} from '../../../../services/payment-time-remaining';
import {RoomPricePipe} from '../../../../services/room-price.pipe';
import { ReservationPaymentComponent } from '../../../shared/reservation-payment/reservation-payment.component';
import {
  recordMessageFor,
  type OwnerMessageRequest,
} from '../../../shared/message-owner/owner-message';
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
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { transientMessage } from '../../../../services/transient-message';
import type { LeaseRecord } from '../../leases/lease-records';
import { backendUrl } from '../../../../services/backend-origin.interceptor';
import { RoomPhotosComponent } from '../../shared/room-photos/room-photos.component';

export interface TenantBookingRecord {
  rent_due_timing?: import('../../leases/rent-schedule').RentDueTiming;
  rent_due_date?: string | null;
  whole_room_capacity?: number | null;
  tenant_archived_at?: string | null;
  tenant_archive_eligible?: boolean;
  tenant_archive_block_reason?: string | null;
  tenant_has_payment_history?: boolean;
  nightly_rate_cents?:number;stay_type?:string;tenant_scheduled?:boolean;stay_nights?:number;stay_total_cents?:number;check_in_time?:string;check_out_time?:string;

  available_slots?: number | null;
  room_status?: string;
  reservation_fee_cents?: number;
  reservation_refund_policy?: string;
  reservation_policy_note?: string;
  reservation_hold_hours?: number;
  reservation_expires_at?: string;
  decline_reason?: string | null;
  reservation_state?: string;
  reservation_credit_cents?: number;
  reservation_credit_month?: string;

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
  imports:[BookingRentSummaryComponent,TenantReviewComponent,BookingGuidanceComponent,RoomPricePipe,
    ReservationPaymentComponent,
    ResponsiveFiltersComponent,
    UpfrontCostsComponent,
    CurrencyPipe,
    DatePipe,
    TitleCasePipe,
    FormsModule,
    RoomPhotosComponent,
  ],
  templateUrl: './tenant-bookings.component.html',
  styleUrls: [
    './tenant-bookings.component.css',
    './tenant-bookings.component-section-2.css',
    './tenant-bookings.component-section-3.css',
    '../../shared/mobile-record-cards.css',
    './tenant-booking-details.css',
    './tenant-booking-refresh.css','./tenant-booking-archive.css','../../shared/detail-header-actions.css',
  ],
})
export class TenantBookingsComponent {
  readonly bookingStatusLabel=bookingStatusLabel; readonly nextBookingAction=nextBookingAction;
  failedBookingReference(id: number): string {
    return (
      this.bookings().find((record) => record.id === id)?.booking_reference || 'Booking request'
    );
  }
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
  readonly archiveView = signal<'active' | 'archived'>('active');
  readonly archiveConfirmation = signal<{records: TenantBookingRecord[]; archived: boolean} | null>(null);
  readonly archiveError = signal('');
  private readonly archiveChanges = signal(new Map<number, string | null>());
  readonly activeRecords = computed(() => this.records().filter(record => !this.isArchived(record)));
  readonly archivedRecords = computed(() => this.records().filter(record => this.isArchived(record)));
  readonly viewRecords = computed(() => this.archiveView() === 'archived' ? this.archivedRecords() : this.activeRecords());
  readonly checkedArchivable = computed(() => this.filtered().filter(record => this.canArchive(record) && this.checkedIds().has(Number(record.id))));
  readonly checkedRestorable = computed(() => this.filtered().filter(record => this.isArchived(record) && this.checkedIds().has(Number(record.id))));
  readonly selectedId = signal<number | null>(null);
  readonly leaseMode = signal(false);
  readonly photosExpanded = signal(false);
  togglePhotos(): void {
    this.photosExpanded.update(expanded => !expanded);
    if (this.photosExpanded()) afterNextRender(() => {
      if (this.photosExpanded()) this.host.nativeElement
        .querySelector<HTMLElement>('#tenant-booking-photo-gallery')?.scrollIntoView?.({block: 'nearest'});
    }, {injector: this.injector});
  }
  private readonly reservationCancelRequested = signal(false);
  private readonly reservationPayment = viewChild(ReservationPaymentComponent);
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
    this.filtered().filter(
      (record) => this.canBulkCancel(record),
    ),
  );
  readonly checkedPending = computed(() =>
    this.pendingVisible().filter((record) => this.checkedIds().has(Number(record.id))),
  );
  readonly selectable = computed(() =>
    this.filtered().filter((record) => this.canSelect(record)),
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
        ({ ...record,
          reservation_fee_cents: Number(record.reservation_fee_cents ?? 0),
          ...(this.cancellations().has(Number(record.id)) ? {status:'cancelled'} : {}),
          ...(this.archiveChanges().has(Number(record.id)) ? {tenant_archived_at:this.archiveChanges().get(Number(record.id))} : {}),
        }),
      ),
  );
  readonly filtered = computed(() => {
    const query = this.search().trim().toLocaleLowerCase();
    return this.viewRecords().filter(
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
  readonly deadlineNow = signal(Date.now());
  paymentRemaining(record: TenantBookingRecord){return paymentTimeRemaining(record.reservation_expires_at,this.deadlineNow());}
  constructor() {
    effect(() => { this.bookings(); this.archiveChanges.set(new Map()); });
    const deadlineTimer=setInterval(()=>this.deadlineNow.set(Date.now()),60000);
    this.destroyRef.onDestroy(()=>clearInterval(deadlineTimer));
    effect(() => {
      const requested = this.reservationCancelRequested();
      const record = this.selected();
      const payment = this.reservationPayment();
      const reservation = payment?.reservation();
      if (
        !requested ||
        !record ||
        !payment ||
        !reservation ||
        Number(reservation.id) !== Number(record.id)
      )
        return;
      untracked(() => {
        this.reservationCancelRequested.set(false);
        if (!reservation.can_manage && payment.canCancel()) {
          payment.request('cancel');
          afterNextRender(
            () => {
              const reason = this.host.nativeElement.querySelector<HTMLTextAreaElement>(
                '.cancellation-reason textarea',
              );
              reason?.focus();
              reason?.scrollIntoView({ block: 'nearest' });
            },
            { injector: this.injector },
          );
        } else
          this.error.set(
            'This booking can no longer be cancelled. Please review its current status.',
          );
      });
    });
    effect(() => {
      this.credential();
      this.sessionVersion++;
      this.cancellations.set(new Set());
      this.deletedIds.set(new Set());
      this.archiveChanges.set(new Map());
      this.archiveView.set('active');
      this.archiveConfirmation.set(null);
      this.archiveError.set('');
      this.deletion.set([]);
      this.deleteError.set('');
      this.checkedIds.set(new Set());
      this.bulkIds.set([]);
      this.bulkErrors.set([]);
      this.bulkResult.set('');
      this.selectedId.set(null);
      this.photosExpanded.set(false);
      this.reservationCancelRequested.set(false);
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
      this.archiveView();
      this.checkedIds.set(new Set());
    });
    effect(() => {
      const allowed = new Set(
          this.records()
            .filter((record) => this.canSelect(record))
            .map((record) => Number(record.id)),
        ),
        checked = this.checkedIds();
      const kept = new Set([...checked].filter((id) => allowed.has(id)));
      if (kept.size !== checked.size) this.checkedIds.set(kept);
    });
  }
  toggle(record: TenantBookingRecord): void {
    if (!this.canSelect(record) || this.saving()) return;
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
  canCancel(record: TenantBookingRecord): boolean {
    if (!Number(record.reservation_fee_cents)) return record.status === 'pending';
    const today = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Manila',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
    return (
      ['pending', 'awaiting_payment', 'payment_review', 'confirmed'].includes(record.status) &&
      (record.status !== 'confirmed' || record.move_in_date.slice(0, 10) > today)
    );
  }
  canDelete(record: TenantBookingRecord): boolean {
    return (
      !Number(record.reservation_fee_cents) &&
      !record.tenant_has_payment_history &&
      ['cancelled', 'rejected'].includes(record.status) &&
      !this.leaseFor(record)
    );
  }
  isArchived(record: TenantBookingRecord): boolean {
    return !!record.tenant_archived_at && record.tenant_archive_eligible === true;
  }
  canArchive(record: TenantBookingRecord): boolean {
    return !record.tenant_archived_at && record.tenant_archive_eligible === true &&
      ['cancelled','rejected','expired','completed'].includes(record.status);
  }
  canBulkCancel(record: TenantBookingRecord): boolean {
    return record.status === 'pending' && !Number(record.reservation_fee_cents);
  }
  selectionHint(record: TenantBookingRecord): string {
    if (this.canSelect(record)) return '';
    return record.status === 'pending' && Number(record.reservation_fee_cents) > 0
      ? 'Use Cancel request to review the reservation terms and cancel this booking individually.'
      : 'This booking has no bulk action available. Open its details to review it.';
  }
  canSelect(record: TenantBookingRecord): boolean {
    return this.archiveView() === 'archived' ? this.isArchived(record) :
      !this.isArchived(record) && (this.canBulkCancel(record) || this.canDelete(record) || this.canArchive(record));
  }
  setArchiveView(view: 'active' | 'archived'): void {
    if (this.saving()) return;
    this.archiveView.set(view);
    this.checkedIds.set(new Set());
    this.status.set('all');
    this.search.set('');
  }
  requestArchive(records: TenantBookingRecord[], archived: boolean, event?: Event): void {
    if (this.saving() || !records.length || records.length > 100 ||
      records.some(record => archived ? !this.canArchive(record) : !this.isArchived(record))) return;
    this.trigger = event?.currentTarget instanceof HTMLElement ? event.currentTarget : undefined;
    this.selectedId.set(null);
    this.confirming.set(false);
    this.archiveError.set('');
    this.archiveConfirmation.set({records:records.map(record => ({...record})),archived});
    this.focus('.tenant-archive-keep');
  }
  closeArchive(): void {
    if(this.saving()) return;
    this.archiveConfirmation.set(null);
    this.archiveError.set('');
    afterNextRender(() => {
      if(this.trigger?.isConnected) this.trigger.focus();
      else this.host.nativeElement.querySelector<HTMLElement>('.tenant-booking-records')?.focus();
    }, {injector:this.injector});
  }
  confirmArchive(): void {
    const action = this.archiveConfirmation(), token = this.token(), version = this.sessionVersion;
    if(!action || !token || this.saving()) return;
    if(action.records.some(record => {
      const current=this.records().find(item => Number(item.id) === Number(record.id));
      return !current || current.status !== record.status ||
        (action.archived ? !this.canArchive(current) : !this.isArchived(current));
    })) { this.archiveError.set('A selected booking changed. Close this card and review it again.'); return; }
    this.saving.set(true);
    this.archiveError.set('');
    this.http.post<{bookings:{id:number;tenant_archived_at:string|null}[];archived:boolean}>(
      'http://localhost:5000/api/bookings/mine/archive',
      {archived:action.archived,confirmAction:true,bookings:action.records.map(record => ({id:Number(record.id),expectedStatus:record.status}))},
      {headers:new HttpHeaders({Authorization:'Bearer '+token})},
    ).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next:result => {
        if(!sameCredentials(token,this.token()) || version !== this.sessionVersion) return;
        this.saving.set(false);
        if(result.archived !== action.archived || !Array.isArray(result.bookings) ||
          result.bookings.length !== action.records.length ||
          new Set(result.bookings.map(record => Number(record.id))).size !== action.records.length ||
          action.records.some(record => !result.bookings.some(item => Number(item.id) === Number(record.id) &&
            (action.archived ? !!item.tenant_archived_at : item.tenant_archived_at === null)))) {
          this.archiveError.set('The update could not be confirmed. Refresh your bookings before trying again.');
          this.changed.emit(); return;
        }
        this.archiveChanges.update(current => new Map([...current,...result.bookings.map(record => [Number(record.id),record.tenant_archived_at] as const)]));
        this.checkedIds.set(new Set());
        this.closeArchive();
        this.success.set(action.records.length+' booking'+(action.records.length === 1 ? '' : 's')+
          (action.archived ? ' archived. Find them in Archived; history is preserved.' : ' restored to Active.'));
        if(this.detailsOnly()) this.recordClosed.emit();
        this.changed.emit();
      },
      error:error => {
        if(!sameCredentials(token,this.token()) || version !== this.sessionVersion) return;
        this.saving.set(false);
        this.archiveError.set(error.error?.message || 'Could not update your archive. Nothing was changed.');
        this.focus('.tenant-archive-keep');
        if([404,409].includes(error.status)) this.changed.emit();
      },
    });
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
    this.photosExpanded.set(false);
    this.reservationCancelRequested.set(false);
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
  formatStayTime(time?:string):string {
    if(!time||!/^([01]\d|2[0-3]):[0-5]\d/.test(time))return '';
    const hour=Number(time.slice(0,2));return (hour%12||12)+time.slice(2,5)+(hour>=12?' pm':' am');
  }
  duration(record: TenantBookingRecord): string {
    if(record.stay_type==='transient')return record.stay_nights+' '+(record.tenant_scheduled?'day':'night')+(Number(record.stay_nights)===1?'':'s');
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
    this.photosExpanded.set(false);
    const cancelling = cancel && this.canCancel(record);
    this.reservationCancelRequested.set(cancelling && !!Number(record.reservation_fee_cents));
    this.confirming.set(cancelling && !Number(record.reservation_fee_cents));
    this.error.set('');
    this.focus(this.confirming() ? '.tenant-cancel-keep' : '.tenant-booking-close');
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
    const record = this.selected();
    if (record && !record.reservation_fee_cents && this.canCancel(record) && !this.saving()) {
      this.leaseMode.set(false);
      this.confirming.set(true);
      this.error.set('');
      this.focus('.tenant-cancel-keep');
    }
  }
  confirmCancel(): void {
    const record = this.selected(),
      token = this.token();
    if (
      !record ||
      record.reservation_fee_cents ||
      record.status !== 'pending' ||
      !this.confirming() ||
      this.saving() ||
      !token
    )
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
    if (record.owner_id && !this.saving()) this.messageRequested.emit(recordMessageFor(record, 'booking'));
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
      this.archiveConfirmation()
        ? this.closeArchive()
        : this.deletion().length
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
    const controls = [
      ...modal.querySelectorAll<HTMLElement>(
        'button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),summary',
      ),
    ];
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
