import { DatePipe } from '@angular/common';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Component, DestroyRef, ElementRef, Injector, afterNextRender, computed, inject, input, output, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { roomCapacityLabel, roomCapacityState } from '../../../../services/room-capacity';
import { LoadingSkeletonComponent } from '../../../shared/loading-skeleton/loading-skeleton.component';
import { UpfrontCostsComponent } from '../../../shared/upfront-costs/upfront-costs.component';
import { LeaseRecord } from '../lease-records';
import { firstRentDue, validRentSchedule, RentDueTiming } from '../rent-schedule';

export interface LeaseRoom {
  id: number; boarding_house_id?: number; boarding_house_name?: string; room_number: string;
  whole_room_capacity?: number | null;
  status: string; capacity: number; monthly_rate: number; deposit_months?: number | null; room_type?: string;
  available_slots?: number | string | null; leased_occupants?: number | string | null;
}
export interface LeaseProperty { id: number; name: string; status: string; rules?: string; }

@Component({
  selector: 'app-lease-create',
  imports: [DatePipe, FormsModule, LoadingSkeletonComponent, UpfrontCostsComponent],
  templateUrl: './lease-create.component.html',
  styleUrls: ['../lease-dialog.css', './lease-create.component.css'],
})
export class LeaseCreateComponent {
  private readonly api = 'http://localhost:5000/api/leases';
  private readonly http = inject(HttpClient);
  private readonly destroyRef = inject(DestroyRef);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  readonly rooms = input<LeaseRoom[]>([]);
  readonly properties = input<LeaseProperty[]>([]);
  readonly authToken = input.required<() => string>();
  readonly propertyId = input<number>();
  readonly created = output<LeaseRecord>();
  readonly editorOpen = signal(false);
  readonly saving = signal(false);
  readonly error = signal('');
  readonly tenantLookup = signal<{status:string;emailConfigured:boolean}|null>(null);
  readonly checkingTenant = signal(false);
  readonly roomsLoading = signal(false);
  private readonly managerRooms = signal<LeaseRoom[]>([]);
  private readonly managerProperty = signal<LeaseProperty | null>(null);
  private roomLoadVersion = 0;
  readonly availableRooms = computed(() => {
    const rooms = this.propertyId() ? this.managerRooms() : this.rooms();
    const properties = this.leaseProperties();
    return rooms.filter(room => room.status === 'available' && room.room_type !== 'transient' &&
      (roomCapacityState(room).available ?? 0) > 0 &&
      properties.some(property => String(property.id) === String(room.boarding_house_id) && property.status === 'approved'));
  });
  private leaseProperties(): LeaseProperty[] {
    if (!this.propertyId()) return this.properties();
    const property = this.managerProperty();
    return property ? [property] : [];
  }
  roomId = '';
  tenantEmail = '';
  existingTenancy = false;
  rentDueTiming: RentDueTiming | '' = '';
  customRentDueDate = '';
  startDate = '';
  endDate = '';
  monthlyRate: number | null = null;
  depositMonths: number = 0;
  notes = '';
  termsConfirmed = false;
  private trigger?: HTMLElement;
  private lookupVersion=0;

  get selectedRentTiming(): RentDueTiming | undefined {
    return this.existingTenancy ? 'custom' : this.rentDueTiming || undefined;
  }

  leaseToday(): string {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date());
  }

  firstDueDate(): string {
    const timing = this.selectedRentTiming;
    return timing ? firstRentDue({
      start_date: this.startDate,
      rent_due_timing: timing,
      rent_due_date: this.customRentDueDate,
    }) : '';
  }

  setExistingTenancy(existing: boolean): void {
    this.existingTenancy = existing;
    this.rentDueTiming = '';
    this.customRentDueDate = '';
    this.termsConfirmed = false;
    this.error.set('');
  }
  roomName(lease: Pick<LeaseRecord, 'room_type' | 'room_number'>): string {
    const number = lease.room_number;
    return /^(room|bedspace)\b/i.test(number) ? number : `${lease.room_type === 'bedspace' ? 'Bedspace' : 'Room'} ${number}`;
  }
  openEditor(event: Event): void {
    this.trigger = event.currentTarget as HTMLElement;
    this.roomId = ''; this.tenantEmail = ''; this.startDate = ''; this.endDate = '';
    this.setExistingTenancy(false);
    this.monthlyRate = null; this.depositMonths = 0; this.notes = '';
    this.tenantEmailChanged();
    this.editorOpen.set(true);
    const propertyId = this.propertyId();
    if (propertyId) this.loadRooms(propertyId);
    afterNextRender(() => { if (this.editorOpen()) this.host.nativeElement.querySelector<HTMLElement>('#lease-tenancy-type')?.focus(); }, { injector: this.injector });
  }
  closeEditor(): void {
    if (this.saving()) return;
    this.editorOpen.set(false);
    this.roomLoadVersion++;
    this.roomsLoading.set(false);
    afterNextRender(() => { if (!this.editorOpen()) this.trigger?.focus(); }, { injector: this.injector });
  }
  selectedRoom(): LeaseRoom | undefined { return this.availableRooms().find(room => String(room.id) === String(this.roomId)); }
  capacityLabel(room: LeaseRoom): string { return roomCapacityLabel(room); }
  selectRoom(): void { this.monthlyRate = Number(this.selectedRoom()?.monthly_rate ?? 0); this.depositMonths = this.selectedRoom()?.deposit_months ?? 0; }
  propertyRules(): string { return this.leaseProperties().find(property => String(property.id) === String(this.selectedRoom()?.boarding_house_id))?.rules || 'No additional property rules recorded.'; }
  tenantEmailChanged():void {this.lookupVersion++;this.tenantLookup.set(null);this.checkingTenant.set(false);}
  checkTenantEmail():void {
    if (this.propertyId()) return;
    const email=this.tenantEmail.trim(),token=this.currentToken(),version=++this.lookupVersion;this.tenantLookup.set(null);
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return;
    this.checkingTenant.set(true);
    this.http.get<{status:string;emailConfigured:boolean}>('http://localhost:5000/api/leases/tenant-status',{
      params:{email},headers:new HttpHeaders({Authorization:`Bearer ${token}`}),
    }).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({next:result=>{if(version===this.lookupVersion&&email===this.tenantEmail.trim()&&token===this.currentToken()){this.tenantLookup.set(result);this.checkingTenant.set(false);}},error:()=>{if(version===this.lookupVersion)this.checkingTenant.set(false);}});
  }

  private currentToken(): string { return this.authToken()(); }

  private loadRooms(propertyId: number): void {
    const token = this.currentToken();
    const version = ++this.roomLoadVersion;
    this.roomsLoading.set(true);
    this.managerRooms.set([]);
    this.managerProperty.set(null);
    this.http.get<{ property: LeaseProperty; rooms: LeaseRoom[] }>(this.api + '/properties/' + propertyId + '/rooms', {
      headers: new HttpHeaders({ Authorization: `Bearer ${token}` }),
    }).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: result => {
        if (version !== this.roomLoadVersion || propertyId !== this.propertyId()) return;
        if (token !== this.currentToken()) {
          this.roomsLoading.set(false);
          this.error.set('The session changed. Close this form and try again.');
          return;
        }
        this.managerProperty.set(result.property);
        this.managerRooms.set(result.rooms);
        this.roomsLoading.set(false);
      },
      error: error => {
        if (version !== this.roomLoadVersion || propertyId !== this.propertyId()) return;
        if (token !== this.currentToken()) {
          this.roomsLoading.set(false);
          this.error.set('The session changed. Close this form and try again.');
          return;
        }
        this.error.set(error.error?.message || 'Could not load rooms. Close this form and try again.');
        this.roomsLoading.set(false);
      },
    });
  }

  save(): void {
    if (this.saving() || this.roomsLoading()) return;
    const room = this.selectedRoom();
    const rentDueTiming = this.selectedRentTiming;
    const validSchedule = validRentSchedule({
      start_date: this.startDate,
      end_date: this.endDate,
      rent_due_timing: rentDueTiming,
      rent_due_date: this.customRentDueDate,
    });
    if (this.existingTenancy && (this.startDate > this.leaseToday() || !validSchedule)) {
      this.error.set('Enter the original start date and choose the first rent date to bill in KALIrent.');
      return;
    }
    if (!room || !validSchedule || !this.tenantEmail.trim() || !this.startDate || (this.endDate && this.endDate <= this.startDate) ||
        this.monthlyRate === null || this.monthlyRate < 0 || ![0,1,2].includes(this.depositMonths) ||
        room.capacity < 1 || !this.termsConfirmed) {
      this.error.set('Complete the required fields, check the dates and room availability, and confirm the tenant agreement.'); return;
    }
    this.saving.set(true); this.error.set('');
    const sessionToken = this.currentToken();
    const propertyId = this.propertyId();
    this.http.post<LeaseRecord>(this.api, {
      roomId: Number(this.roomId), tenantEmail: this.tenantEmail.trim(), startDate: this.startDate,
      endDate: this.endDate || null, monthlyRate: this.monthlyRate, depositMonths: this.depositMonths,
      ...(room.whole_room_capacity ? {rentalMode:'entire_room'} : {}),
      numberOfOccupants: 1, notes: this.notes, termsConfirmed: this.termsConfirmed,
      rentDueTiming, rentDueDate: rentDueTiming === 'custom' ? this.customRentDueDate : null,
      ...(this.existingTenancy ? { existingTenancy: true } : {}),
    }, {
      headers: new HttpHeaders({ Authorization: `Bearer ${sessionToken}` }),
      ...(propertyId ? { params: { propertyId } } : {}),
    })
      .pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
        next: lease => {
          this.saving.set(false);
          this.closeEditor();
          if (sessionToken === this.currentToken()) this.created.emit(lease);
        },
        error: error => { this.saving.set(false); if (sessionToken !== this.currentToken()) { this.closeEditor(); return; } this.error.set(error.error?.message || 'Could not add the lease. Please try again.');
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
