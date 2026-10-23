import { CurrencyPipe, DatePipe, TitleCasePipe } from '@angular/common';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Component, DestroyRef, ElementRef, Injector, afterNextRender, computed, effect, inject, input, output, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import type { LeaseRecord } from './lease-records';
import { backendUrl } from '../../services/backend-origin.interceptor';

export interface TenantBookingRecord {
  id: number; booking_reference: string; boarding_house_name: string; room_number: string;
  move_in_date: string; move_out_date?: string | null; monthly_rate: number; status: string;
  room_type?: string; room_thumbnail?: string | null; owner_id?: number;
  length_of_stay_months?: number | null; number_of_occupants?: number; deposit_amount?: number;
  notes?: string; primary_purpose?: string; created_at?: string; house_rules_accepted?: boolean;
}
@Component({
  selector: 'app-tenant-bookings',
  imports: [CurrencyPipe, DatePipe, TitleCasePipe, FormsModule],
  templateUrl: './tenant-bookings.component.html',
  styleUrl: './tenant-bookings.component.css',
})
export class TenantBookingsComponent {
  readonly bookings = input.required<TenantBookingRecord[]>();
  readonly leases = input<LeaseRecord[]>([]);
  readonly token = input.required<string>();
  readonly changed = output<void>();
  readonly messageRequested = output<number>();
  readonly browseRequested = output<void>();
  readonly search = signal('');
  readonly status = signal('all');
  readonly selectedId = signal<number | null>(null);
  readonly leaseMode = signal(false);
  readonly confirming = signal(false);
  readonly saving = signal(false);
  readonly error = signal('');
  readonly success = signal('');
  readonly failedImages = signal(new Set<string>());
  private readonly cancellations = signal(new Set<number>());
  readonly records = computed(() => this.bookings().map(record => this.cancellations().has(Number(record.id)) ? { ...record, status: 'cancelled' } : record));
  readonly filtered = computed(() => {
    const query = this.search().trim().toLocaleLowerCase();
    return this.records().filter(record => (this.status() === 'all' || record.status === this.status()) &&
      (!query || `${this.propertyName(record)} ${record.boarding_house_name} ${record.room_number} ${record.booking_reference}`.toLocaleLowerCase().includes(query)));
  });
  readonly selected = computed(() => this.records().find(record => Number(record.id) === this.selectedId()) ?? null);
  readonly selectedLease = computed(() => this.leaseFor(this.selected()));
  private readonly http = inject(HttpClient);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private trigger?: HTMLElement;
  constructor() {
    effect(() => { this.token(); this.cancellations.set(new Set()); this.selectedId.set(null); this.saving.set(false); this.confirming.set(false); this.error.set(''); this.success.set(''); });
  }
  propertyName(record: TenantBookingRecord): string {
    const name = record.boarding_house_name?.trim();
    if (!name) return 'Property not recorded';
    return /^[a-z0-9]+(?:_[a-z0-9]+)+$/.test(name) ? name.split('_').map(word => word[0].toUpperCase() + word.slice(1)).join(' ') : name;
  }
  roomName(record: TenantBookingRecord): string { return /^(room|bedspace)\b/i.test(record.room_number) ? record.room_number : `Room ${record.room_number || 'not recorded'}`; }
  duration(record: TenantBookingRecord): string { return record.length_of_stay_months ? `${record.length_of_stay_months} month${record.length_of_stay_months === 1 ? '' : 's'}` : record.move_out_date ? 'Fixed term' : 'Open ended'; }
  leaseFor(record: TenantBookingRecord | null): LeaseRecord | undefined { return record ? this.leases().find(lease => Number(lease.booking_id) === Number(record.id)) : undefined; }
  thumbnail(record: TenantBookingRecord): string | null {
    const value = record.room_thumbnail;
    if (!value || this.failedImages().has(value)) return null;
    if (value.startsWith('/uploads/')) return backendUrl(`http://localhost:5000${value}`, window.location);
    try { const parsed = new URL(value); return ['http:', 'https:'].includes(parsed.protocol) ? backendUrl(value, window.location) : null; } catch { return null; }
  }
  imageFailed(record: TenantBookingRecord): void { if (record.room_thumbnail) this.failedImages.update(values => new Set([...values, record.room_thumbnail!])); }
  open(record: TenantBookingRecord, event?: Event, cancel = false): void {
    if (this.saving()) return;
    this.trigger = event?.currentTarget instanceof HTMLElement ? event.currentTarget : undefined;
    this.selectedId.set(Number(record.id)); this.leaseMode.set(false); this.confirming.set(cancel && record.status === 'pending'); this.error.set('');
    this.focus(cancel ? '.tenant-cancel-keep' : '.tenant-booking-close');
  }
  showLease(): void { if (this.selectedLease()) { this.leaseMode.set(true); this.focus('.tenant-booking-close'); } }
  close(): void {
    if (this.saving()) return;
    this.selectedId.set(null); this.confirming.set(false); this.error.set('');
    if (this.trigger?.isConnected) this.trigger.focus();
  }
  keep(): void { if (!this.saving()) { this.confirming.set(false); this.error.set(''); this.focus('.tenant-booking-close'); } }
  requestCancel(): void { if (this.selected()?.status === 'pending' && !this.saving()) { this.leaseMode.set(false); this.confirming.set(true); this.error.set(''); this.focus('.tenant-cancel-keep'); } }
  confirmCancel(): void {
    const record = this.selected(), token = this.token();
    if (!record || record.status !== 'pending' || !this.confirming() || this.saving() || !token) return;
    this.saving.set(true); this.error.set(''); this.focus('.tenant-booking-dialog');
    this.http.post<TenantBookingRecord>(`http://localhost:5000/api/bookings/${record.id}/cancel`, { confirmCancellation: true }, { headers: new HttpHeaders({ Authorization: `Bearer ${token}` }) })
      .pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
        next: () => {
          if (token !== this.token()) return;
          this.cancellations.update(ids => new Set([...ids, Number(record.id)])); this.saving.set(false); this.confirming.set(false);
          this.success.set('Booking request cancelled. Your booking history has been kept.'); this.close(); this.changed.emit();
        },
        error: error => { if (token !== this.token()) return; this.saving.set(false); this.error.set(error.error?.message || 'Could not cancel the request. Please try again.'); this.focus('.tenant-cancel-keep'); if ([404,409].includes(error.status)) this.changed.emit(); },
      });
  }
  message(record: TenantBookingRecord): void { if (record.owner_id && !this.saving()) this.messageRequested.emit(Number(record.owner_id)); }
  private focus(selector: string): void { afterNextRender(() => this.host.nativeElement.querySelector<HTMLElement>(selector)?.focus(), { injector: this.injector }); }
  onKey(event: KeyboardEvent): void {
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); this.confirming() ? this.keep() : this.close(); return; }
    if (event.key !== 'Tab') return;
    const modal = event.currentTarget as HTMLElement;
    const controls = [...modal.querySelectorAll<HTMLElement>('button:not(:disabled)')];
    const first = controls[0], last = controls.at(-1);
    if (!first || !last) { event.preventDefault(); modal.focus(); }
    else if (!modal.contains(document.activeElement) || (!event.shiftKey && document.activeElement === last)) { event.preventDefault(); first.focus(); }
    else if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
  }
}
