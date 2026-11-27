import { LoadingSkeletonComponent } from '../../../shared/loading-skeleton/loading-skeleton.component';
import { UpfrontCostsComponent } from "../../../shared/upfront-costs/upfront-costs.component";
import { firstRentDue, rentDueLabel, validRentSchedule, RentDueTiming } from '../rent-schedule';
import { ProfileAvatarComponent } from '../../../shared/profile-avatar/profile-avatar.component';
import { CurrencyPipe, DatePipe, TitleCasePipe } from '@angular/common';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Component, DestroyRef, ElementRef, Injector, afterNextRender, computed, inject, input, output, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { LeaseRecord } from '../lease-records';
import { ResponsiveFiltersComponent } from '../../shared/responsive-filters/responsive-filters.component';
import { ScrollableTableDirective } from '../../shared/scrollable-table/scrollable-table.directive';
import { roomCapacityLabel, roomCapacityState } from '../../../../services/room-capacity';
import { RecordActivityDirective } from '../../shared/record-activity/record-activity.directive';
import { transientMessage } from '../../../../services/transient-message';

interface LeaseRoom {
  id: number; boarding_house_id?: number; boarding_house_name?: string; room_number: string;
  status: string; capacity: number; monthly_rate: number; deposit_months?: number | null; room_type?: string;
  available_slots?: number | string | null; leased_occupants?: number | string | null;
}
interface LeaseProperty { id: number; name: string; status: string; rules?: string; }

@Component({
  selector: 'app-owner-leases',
  imports: [LoadingSkeletonComponent, UpfrontCostsComponent,ProfileAvatarComponent,CurrencyPipe, DatePipe, TitleCasePipe, FormsModule, ResponsiveFiltersComponent, ScrollableTableDirective, RecordActivityDirective],
  templateUrl: './owner-leases.component.html',
  styleUrls: ['./owner-leases.component.css','./owner-leases.component-section-2.css','./owner-leases.component-section-3.css', './owner-add-lease.component.css','./owner-lease-list-refresh.css'],
})
export class OwnerLeasesComponent {
  readonly leases = input.required<LeaseRecord[]>();
  readonly rooms = input.required<LeaseRoom[]>();
  readonly properties = input.required<LeaseProperty[]>();
  readonly token = input.required<string>();
  readonly recordSelected = output<{ lease: LeaseRecord; event: Event }>();
  readonly archiveRequested = output<{ lease: LeaseRecord; event: Event }>();
  readonly created = output<LeaseRecord>();
  private readonly http = inject(HttpClient);
  private readonly destroyRef = inject(DestroyRef);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  readonly search = signal('');
  readonly archiveView = signal(false);
  readonly archivedCount = computed(() => this.leases().filter(lease => !!lease.owner_archived_at).length);
  readonly listedCount = computed(() => this.leases().length - this.archivedCount());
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
    (!!lease.owner_archived_at === this.archiveView()) &&
    (this.status() === 'all' || lease.status === this.status()) &&
    (this.property() === 'all' || lease.boarding_house_name === this.property()) &&
    (this.roomFilter() === 'all' || this.roomKey(lease) === this.roomFilter()) &&
    [lease.tenant_name, lease.tenant_email, lease.tenant_phone, lease.room_number, lease.boarding_house_name,
      lease.public_reference, lease.booking_reference].join(' ').toLowerCase().includes(this.search().trim().toLowerCase())));
  readonly activeLeases = computed(() => this.leases().filter(lease => lease.status === 'active'));
  readonly activeMonthlyRent = computed(() => this.activeLeases().reduce((sum,lease) => sum + Number(lease.monthly_rate || 0),0));
  readonly currentRemaining = computed(() => this.activeLeases().reduce((sum,lease) => sum + Number(lease.current_remaining_amount || 0),0));
  readonly summary = computed(() => {
    const room = this.roomOptions().find(option => option.key === this.roomFilter());
    return `${this.filtered().length} leases · ${this.status() === 'all' ? 'All statuses' : this.status()}${room ? ' · ' + room.label : ''}`;
  });
  readonly editorOpen = signal(false);
  readonly saving = signal(false);
  readonly error = signal('');
  readonly success = transientMessage();
  readonly deliveryWarning = transientMessage();
  readonly inviteBusy = signal<number|null>(null);
  readonly cancelInvite = signal<LeaseRecord|null>(null);
  readonly inviteCancelling = signal(false);
  readonly inviteCancelError = signal('');
  readonly tenantLookup = signal<{status:string;emailConfigured:boolean}|null>(null);
  readonly checkingTenant = signal(false);
  readonly availableRooms = computed(() => this.rooms().filter(room => room.status === 'available' &&
    (roomCapacityState(room).available ?? 0) > 0 &&
    this.properties().some(property => String(property.id) === String(room.boarding_house_id) && property.status === 'approved')));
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

  constructor() { this.destroyRef.onDestroy(() => this.dismissFeedback()); }
  showSuccess(message: string): void {
    this.success.set(message);
  }
  dismissFeedback(): void {
    this.success.set(''); this.deliveryWarning.set('');
  }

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
  rentDueLabel(lease: LeaseRecord): string { return lease.rent_due_timing && lease.rent_due_timing !== 'lease_start' ? rentDueLabel(lease) : this.dueLabel(lease.due_day); }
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
  dueLabel(day?: number): string {
    if (!day) return 'Not recorded';
    const suffix = day % 100 >= 11 && day % 100 <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' }[day % 10] || 'th');
    return `Every ${day}${suffix}`;
  }
  paymentLabel(lease: LeaseRecord): string {
    if(lease.status==='pending_verification') return 'Awaiting account';
    return ({ paid: 'Paid', pending: 'Pending verification', overdue: 'Overdue', unpaid: 'Unpaid', not_due: 'Not due' } as Record<string, string>)[lease.current_payment_status || ''] || 'Not available';
  }
  select(lease: LeaseRecord, event: Event): void { event.stopPropagation(); this.recordSelected.emit({ lease, event }); }
  requestArchive(lease: LeaseRecord, event: Event): void {
    event.stopPropagation();
    if (lease.owner_archived_at || lease.status === 'ended') this.archiveRequested.emit({ lease, event });
  }
  onRecordKey(lease: LeaseRecord, event: KeyboardEvent): void {
    if (event.target !== event.currentTarget || !['Enter', ' '].includes(event.key)) return;
    event.preventDefault(); this.select(lease, event);
  }
  openEditor(event: Event): void {
    this.trigger = event.currentTarget as HTMLElement;
    this.roomId = ''; this.tenantEmail = ''; this.startDate = ''; this.endDate = '';
    this.setExistingTenancy(false);
    this.monthlyRate = null; this.depositMonths = 0; this.notes = '';
    this.showSuccess(''); this.deliveryWarning.set(''); this.tenantLookup.set(null); this.editorOpen.set(true);
    afterNextRender(() => { if (this.editorOpen()) this.host.nativeElement.querySelector<HTMLElement>('#lease-tenancy-type')?.focus(); }, { injector: this.injector });
  }
  closeEditor(): void {
    if (this.saving()) return;
    this.editorOpen.set(false);
    afterNextRender(() => { if (!this.editorOpen()) this.trigger?.focus(); }, { injector: this.injector });
  }
  selectedRoom(): LeaseRoom | undefined { return this.availableRooms().find(room => String(room.id) === String(this.roomId)); }
  capacityLabel(room: LeaseRoom): string { return roomCapacityLabel(room); }
  selectRoom(): void { this.monthlyRate = Number(this.selectedRoom()?.monthly_rate ?? 0); this.depositMonths = this.selectedRoom()?.deposit_months ?? 0; }
  propertyRules(): string { return this.properties().find(property => String(property.id) === String(this.selectedRoom()?.boarding_house_id))?.rules || 'No additional property rules recorded.'; }
  tenantEmailChanged():void {this.lookupVersion++;this.tenantLookup.set(null);this.checkingTenant.set(false);}
  checkTenantEmail():void {
    const email=this.tenantEmail.trim(),token=this.token(),version=++this.lookupVersion;this.tenantLookup.set(null);
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return;
    this.checkingTenant.set(true);
    this.http.get<{status:string;emailConfigured:boolean}>('http://localhost:5000/api/leases/tenant-status',{
      params:{email},headers:new HttpHeaders({Authorization:`Bearer ${token}`}),
    }).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({next:result=>{if(version===this.lookupVersion&&email===this.tenantEmail.trim()&&token===this.token()){this.tenantLookup.set(result);this.checkingTenant.set(false);}},error:()=>{if(version===this.lookupVersion)this.checkingTenant.set(false);}});
  }
  resendInvitation(lease:LeaseRecord,event:Event):void {
    event.stopPropagation();if(this.inviteBusy()!==null || lease.status!=='pending_verification') return;
    const token=this.token();this.inviteBusy.set(lease.id);this.deliveryWarning.set('');this.showSuccess('');
    this.http.post<{invitation:{delivery_status:string}}>(`http://localhost:5000/api/leases/${lease.id}/invitation`,{},{headers:new HttpHeaders({Authorization:`Bearer ${token}`})})
      .pipe(takeUntilDestroyed(this.destroyRef)).subscribe({next:result=>{this.inviteBusy.set(null);if(token!==this.token())return;
        const sent=result.invitation.delivery_status==='sent';this.showSuccess(sent?'Invitation sent. The tenant can finish registration from their email.':'The lease remains saved as Pending verification.');
        if(!sent)this.deliveryWarning.set('Invitation could not be sent. Check Resend configuration and try again. Do not create another lease.');
        this.created.emit({...lease,invitation_delivery_status:result.invitation.delivery_status});
      },error:error=>{this.inviteBusy.set(null);if(token===this.token())this.deliveryWarning.set(error.error?.message || 'Could not resend the invitation. The lease is unchanged.');}});
  }
  requestCancelInvitation(lease:LeaseRecord,event:Event):void {
    event.stopPropagation();if(lease.status!=='pending_verification'||this.inviteBusy()!==null)return;
    this.trigger=event.currentTarget as HTMLElement;this.inviteCancelError.set('');this.cancelInvite.set({...lease});
    afterNextRender(()=>this.host.nativeElement.querySelector<HTMLElement>('.keep-invitation')?.focus(),{injector:this.injector});
  }
  keepInvitation():void {if(!this.inviteCancelling()){this.cancelInvite.set(null);afterNextRender(()=>this.trigger?.focus(),{injector:this.injector});}}
  confirmCancelInvitation():void {
    const lease=this.cancelInvite(),token=this.token();if(!lease || this.inviteCancelling())return;
    this.inviteCancelling.set(true);this.inviteCancelError.set('');
    this.http.post(`http://localhost:5000/api/leases/${lease.id}/invitation/cancel`,{confirmCancel:true},{headers:new HttpHeaders({Authorization:`Bearer ${token}`})})
      .pipe(takeUntilDestroyed(this.destroyRef)).subscribe({next:()=>{this.inviteCancelling.set(false);this.cancelInvite.set(null);if(token!==this.token())return;this.deliveryWarning.set('');this.showSuccess('Invitation cancelled. Reserved slots were released; lease history was kept.');this.created.emit({...lease,status:'cancelled'});},error:error=>{this.inviteCancelling.set(false);if(token===this.token())this.inviteCancelError.set(error.error?.message||'Could not cancel the invitation. No changes were saved.');}});
  }
  save(): void {
    if (this.saving()) return;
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
    const sessionToken = this.token();
    this.http.post<LeaseRecord>('http://localhost:5000/api/leases', {
      roomId: Number(this.roomId), tenantEmail: this.tenantEmail.trim(), startDate: this.startDate,
      endDate: this.endDate || null, monthlyRate: this.monthlyRate, depositMonths: this.depositMonths,
      numberOfOccupants: 1, notes: this.notes, termsConfirmed: this.termsConfirmed,
      rentDueTiming, rentDueDate: rentDueTiming === 'custom' ? this.customRentDueDate : null,
      ...(this.existingTenancy ? { existingTenancy: true } : {}),
    }, { headers: new HttpHeaders({ Authorization: `Bearer ${sessionToken}` }) })
      .pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
        next: lease => { this.saving.set(false); if (sessionToken !== this.token()) { this.closeEditor(); return; } this.reset(); this.closeEditor();
          this.deliveryWarning.set('');
          if(lease.status==='pending_verification'){
            this.showSuccess(lease.invitation?.delivery_status==='sent'?'Lease saved as Pending verification. An invitation was sent to the tenant.':'Lease saved as Pending verification.');
            if(lease.invitation?.delivery_status!=='sent')this.deliveryWarning.set('Invitation could not be sent. Configure Resend, then use Resend invitation on this lease. Do not create another lease.');
          } else this.showSuccess('Lease added successfully. The tenant can now view it in My leases.'); this.created.emit(lease); },
        error: error => { this.saving.set(false); if (sessionToken !== this.token()) { this.closeEditor(); return; } this.error.set(error.error?.message || 'Could not add the lease. Please try again.');
          afterNextRender(() => this.host.nativeElement.querySelector<HTMLElement>('.lease-create-error')?.focus(), { injector: this.injector }); },
      });
  }
  editorKey(event: KeyboardEvent): void {
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); this.cancelInvite() ? this.keepInvitation() : this.closeEditor(); }
    if (event.key !== 'Tab') return;
    const nodes = Array.from((event.currentTarget as HTMLElement).querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),[tabindex="0"]'));
    const first = nodes[0], last = nodes[nodes.length - 1];
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
  }
}
