import { CurrencyPipe, DatePipe, TitleCasePipe } from '@angular/common';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Component, DestroyRef, ElementRef, Injector, afterNextRender, computed, inject, input, output, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { LeaseRecord } from './lease-records';
import { ResponsiveFiltersComponent } from './responsive-filters.component';
import { ScrollableTableDirective } from './scrollable-table.directive';

interface LeaseRoom {
  id: number; boarding_house_id?: number; boarding_house_name?: string; room_number: string;
  status: string; capacity: number; monthly_rate: number; room_type?: string;
}
interface LeaseProperty { id: number; name: string; status: string; rules?: string; }

@Component({
  selector: 'app-owner-leases',
  imports: [CurrencyPipe, DatePipe, TitleCasePipe, FormsModule, ResponsiveFiltersComponent, ScrollableTableDirective],
  templateUrl: './owner-leases.component.html',
  styleUrl: './owner-leases.component.css',
})
export class OwnerLeasesComponent {
  readonly leases = input.required<LeaseRecord[]>();
  readonly rooms = input.required<LeaseRoom[]>();
  readonly properties = input.required<LeaseProperty[]>();
  readonly token = input.required<string>();
  readonly recordSelected = output<{ lease: LeaseRecord; event: Event }>();
  readonly deleteRequested = output<{ lease: LeaseRecord; event: Event }>();
  readonly created = output<LeaseRecord>();
  private readonly http = inject(HttpClient);
  private readonly destroyRef = inject(DestroyRef);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  readonly search = signal('');
  readonly status = signal('all');
  readonly property = signal('all');
  readonly roomFilter = signal('all');
  readonly roomOptions = computed(() => {
    const options = new Map<string, { key: string; label: string }>();
    for (const lease of this.leases()) {
      if (this.property() !== 'all' && lease.boarding_house_name !== this.property()) continue;
      const key = this.roomKey(lease);
      options.set(key, { key, label: `${this.roomName(lease)} · ${lease.boarding_house_name}` });
    }
    return [...options.values()].sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true, sensitivity: 'base' }));
  });
  readonly filtered = computed(() => this.leases().filter(lease =>
    (this.status() === 'all' || lease.status === this.status()) &&
    (this.property() === 'all' || lease.boarding_house_name === this.property()) &&
    (this.roomFilter() === 'all' || this.roomKey(lease) === this.roomFilter()) &&
    [lease.tenant_name, lease.tenant_email, lease.tenant_phone, lease.room_number, lease.boarding_house_name,
      lease.booking_reference].join(' ').toLowerCase().includes(this.search().trim().toLowerCase())));
  readonly summary = computed(() => {
    const room = this.roomOptions().find(option => option.key === this.roomFilter());
    return `${this.filtered().length} leases · ${this.status() === 'all' ? 'All statuses' : this.status()}${room ? ' · ' + room.label : ''}`;
  });
  readonly editorOpen = signal(false);
  readonly saving = signal(false);
  readonly error = signal('');
  readonly success = signal('');
  readonly availableRooms = computed(() => this.rooms().filter(room => room.status === 'available' &&
    this.properties().some(property => String(property.id) === String(room.boarding_house_id) && property.status === 'approved')));
  roomId = '';
  tenantEmail = '';
  startDate = '';
  endDate = '';
  monthlyRate: number | null = null;
  depositAmount: number | null = 0;
  occupants = 1;
  notes = '';
  termsConfirmed = false;
  private trigger?: HTMLElement;

  reset(): void { this.search.set(''); this.status.set('all'); this.property.set('all'); this.roomFilter.set('all'); }
  roomKey(lease: LeaseRecord): string {
    return lease.room_id != null ? `id:${lease.room_id}` : `legacy:${JSON.stringify([lease.boarding_house_name, lease.room_number])}`;
  }
  setProperty(value: string): void {
    this.property.set(value);
    if (!this.roomOptions().some(option => option.key === this.roomFilter())) this.roomFilter.set('all');
  }
  roomName(lease: Pick<LeaseRecord, 'room_type' | 'room_number'>): string {
    const number = lease.room_number;
    return /^(room|bedspace)\b/i.test(number) ? number : `${lease.room_type === 'bedspace' ? 'Bedspace' : 'Room'} ${number}`;
  }
  dueLabel(day?: number): string {
    if (!day) return 'Not recorded';
    const suffix = day % 100 >= 11 && day % 100 <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' }[day % 10] || 'th');
    return `Every ${day}${suffix}`;
  }
  paymentLabel(lease: LeaseRecord): string {
    return ({ paid: 'Paid', pending: 'Pending verification', overdue: 'Overdue', unpaid: 'Unpaid', not_due: 'Not due' } as Record<string, string>)[lease.current_payment_status || ''] || 'Not available';
  }
  select(lease: LeaseRecord, event: Event): void { event.stopPropagation(); this.recordSelected.emit({ lease, event }); }
  requestDelete(lease: LeaseRecord, event: Event): void {
    event.stopPropagation();
    if (lease.status === 'ended') this.deleteRequested.emit({ lease, event });
  }
  onRecordKey(lease: LeaseRecord, event: KeyboardEvent): void {
    if (event.target !== event.currentTarget || !['Enter', ' '].includes(event.key)) return;
    event.preventDefault(); this.select(lease, event);
  }
  openEditor(event: Event): void {
    this.trigger = event.currentTarget as HTMLElement;
    this.roomId = ''; this.tenantEmail = ''; this.startDate = ''; this.endDate = '';
    this.monthlyRate = null; this.depositAmount = 0; this.occupants = 1; this.notes = ''; this.termsConfirmed = false;
    this.error.set(''); this.success.set(''); this.editorOpen.set(true);
    afterNextRender(() => { if (this.editorOpen()) this.host.nativeElement.querySelector<HTMLElement>('#lease-tenant-email')?.focus(); }, { injector: this.injector });
  }
  closeEditor(): void {
    if (this.saving()) return;
    this.editorOpen.set(false);
    afterNextRender(() => { if (!this.editorOpen()) this.trigger?.focus(); }, { injector: this.injector });
  }
  selectedRoom(): LeaseRoom | undefined { return this.availableRooms().find(room => String(room.id) === String(this.roomId)); }
  selectRoom(): void { this.monthlyRate = Number(this.selectedRoom()?.monthly_rate ?? 0); this.occupants = 1; }
  propertyRules(): string { return this.properties().find(property => String(property.id) === String(this.selectedRoom()?.boarding_house_id))?.rules || 'No additional property rules recorded.'; }
  save(): void {
    if (this.saving()) return;
    const room = this.selectedRoom();
    if (!room || !this.tenantEmail.trim() || !this.startDate || (this.endDate && this.endDate <= this.startDate) ||
        this.monthlyRate === null || this.monthlyRate < 0 || this.depositAmount === null || this.depositAmount < 0 ||
        !Number.isInteger(this.occupants) || this.occupants < 1 || this.occupants > room.capacity || !this.termsConfirmed) {
      this.error.set('Complete the required fields, check the dates and occupant count, and confirm the tenant agreement.'); return;
    }
    this.saving.set(true); this.error.set('');
    const sessionToken = this.token();
    this.http.post<LeaseRecord>('http://localhost:5000/api/leases', {
      roomId: Number(this.roomId), tenantEmail: this.tenantEmail.trim(), startDate: this.startDate,
      endDate: this.endDate || null, monthlyRate: this.monthlyRate, depositAmount: this.depositAmount,
      numberOfOccupants: this.occupants, notes: this.notes, termsConfirmed: this.termsConfirmed,
    }, { headers: new HttpHeaders({ Authorization: `Bearer ${sessionToken}` }) })
      .pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
        next: lease => { this.saving.set(false); if (sessionToken !== this.token()) { this.closeEditor(); return; } this.reset(); this.closeEditor(); this.success.set('Lease added successfully. The tenant can now view it in My leases.'); this.created.emit(lease); },
        error: error => { this.saving.set(false); if (sessionToken !== this.token()) { this.closeEditor(); return; } this.error.set(error.error?.message || 'Could not add the lease. Please try again.');
          afterNextRender(() => this.host.nativeElement.querySelector<HTMLElement>('.lease-create-error')?.focus(), { injector: this.injector }); },
      });
  }
  editorKey(event: KeyboardEvent): void {
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); this.closeEditor(); }
    if (event.key !== 'Tab') return;
    const nodes = Array.from((event.currentTarget as HTMLElement).querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),[tabindex="0"]'));
    const first = nodes[0], last = nodes[nodes.length - 1];
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
  }
}
