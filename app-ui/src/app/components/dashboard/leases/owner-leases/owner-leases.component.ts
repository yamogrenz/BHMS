import { settlementLabel } from '../lease-records';
import { rentDueLabel } from '../rent-schedule';
import { ProfileAvatarComponent } from '../../../shared/profile-avatar/profile-avatar.component';
import { CurrencyPipe, DatePipe, TitleCasePipe } from '@angular/common';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Component, DestroyRef, ElementRef, Injector, afterNextRender, computed, inject, input, output, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { LeaseRecord } from '../lease-records';
import { ResponsiveFiltersComponent } from '../../shared/responsive-filters/responsive-filters.component';
import { ScrollableTableDirective } from '../../shared/scrollable-table/scrollable-table.directive';
import { RecordActivityDirective } from '../../shared/record-activity/record-activity.directive';
import { transientMessage } from '../../../../services/transient-message';

import { LeaseCreateComponent, LeaseProperty, LeaseRoom } from '../lease-create/lease-create.component';

@Component({
  selector: 'app-owner-leases',
  imports: [LeaseCreateComponent,ProfileAvatarComponent,CurrencyPipe, DatePipe, TitleCasePipe, FormsModule, ResponsiveFiltersComponent, ScrollableTableDirective, RecordActivityDirective],
  templateUrl: './owner-leases.component.html',
  styleUrls: ['./owner-leases.component.css','./owner-leases.component-section-2.css','./owner-leases.component-section-3.css', '../lease-dialog.css','./owner-lease-list-refresh.css'],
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
  readonly leaseEditor = viewChild.required(LeaseCreateComponent);
  readonly success = transientMessage();
  readonly deliveryWarning = transientMessage();
  readonly inviteBusy = signal<number|null>(null);
  readonly cancelInvite = signal<LeaseRecord|null>(null);
  readonly inviteCancelling = signal(false);
  readonly inviteCancelError = signal('');
  private trigger?: HTMLElement;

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
  dueLabel(day?: number): string {
    if (!day) return 'Not recorded';
    const suffix = day % 100 >= 11 && day % 100 <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' }[day % 10] || 'th');
    return `Every ${day}${suffix}`;
  }
  paymentLabel(lease: LeaseRecord): string {
    if (lease.status === 'ended') return settlementLabel(lease);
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
  leaseCreated(lease: LeaseRecord): void {
    this.reset();
    this.deliveryWarning.set('');
    if (lease.status === 'pending_verification') {
      const sent = lease.invitation?.delivery_status === 'sent';
      this.showSuccess(sent ? 'Lease saved as Pending verification. An invitation was sent to the tenant.' : 'Lease saved as Pending verification.');
      if (!sent) this.deliveryWarning.set('Invitation could not be sent. Configure Resend, then use Resend invitation on this lease. Do not create another lease.');
    } else {
      this.showSuccess('Lease added successfully. The tenant can now view it in My leases.');
    }
    this.created.emit(lease);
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
  editorKey(event: KeyboardEvent): void {
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); this.keepInvitation(); }
    if (event.key !== 'Tab') return;
    const nodes = Array.from((event.currentTarget as HTMLElement).querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),[tabindex="0"]'));
    const first = nodes[0], last = nodes[nodes.length - 1];
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
  }
}
