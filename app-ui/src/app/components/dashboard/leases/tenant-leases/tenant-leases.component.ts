import { LeaseSettlementComponent } from '../lease-settlement.component';
import { settlementLabel } from '../lease-records';
import { TenantReviewComponent } from '../../../reviews/tenant-review.component';
import { recordMessageFor, type OwnerMessageRequest } from '../../../shared/message-owner/owner-message';
import {Payment} from '../../payments/payment';
import { UpfrontCostsComponent } from "../../../shared/upfront-costs/upfront-costs.component";
import { firstRentDue, rentDueLabel } from '../rent-schedule';
import { CurrencyPipe, DatePipe, TitleCasePipe } from '@angular/common';
import { Component, ElementRef, Injector, afterNextRender, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import type { LeaseRecord } from '../lease-records';
import { RecordActivityDirective } from '../../shared/record-activity/record-activity.directive';
import { RecordActivityService } from '../../../../services/record-activity.service';
import { ResponsiveFiltersComponent } from '../../shared/responsive-filters/responsive-filters.component';

export interface LeaseRentRequest { booking_id: number; rent_month: string; can_pay: boolean; }

@Component({
  selector: 'app-tenant-leases',
  imports: [LeaseSettlementComponent, TenantReviewComponent, UpfrontCostsComponent,CurrencyPipe, DatePipe, TitleCasePipe, FormsModule, RecordActivityDirective, ResponsiveFiltersComponent],
  templateUrl: './tenant-leases.component.html',
  styleUrls: ['./tenant-leases.component.css','./tenant-leases-refresh.css','./tenant-leases-detail-refresh.css','../../shared/detail-header-actions.css'],
})
export class TenantLeasesComponent {
  readonly rentDueLabel = rentDueLabel;
  readonly firstRentDue = firstRentDue;
  readonly leases = input.required<readonly LeaseRecord[]>();
  readonly detailsOnly = input(false);
  readonly record = input<LeaseRecord | null>(null);
  readonly recordClosed = output<void>();
  readonly paymentRecords = input<readonly Payment[]>([]);
  readonly depositRequested=output<number>();
  readonly paymentError = input('');
  readonly payRequested = output<LeaseRentRequest>();
  readonly messageRequested = output<OwnerMessageRequest>();
  readonly paymentsRequested = output<void>();
  readonly search = signal('');
  readonly status = signal('all');
  readonly selectedId = signal<number | null>(null);
  readonly selected = computed(() => this.leases().find(lease => Number(lease.id) === this.selectedId()) ?? null);
  readonly active = computed(() => this.leases().filter(lease => lease.status === 'active'));
  readonly monthlyRent = computed(() => this.active().reduce((sum, lease) => sum + Number(lease.monthly_rate || 0), 0));
  readonly balance = computed(() => this.active().reduce((sum, lease) => sum + Number(lease.current_remaining_amount || 0), 0));
  readonly filtered = computed(() => {
    const query = this.search().trim().toLocaleLowerCase();
    return this.leases().filter(lease => (this.status() === 'all' || lease.status === this.status()) &&
      (!query || `${lease.room_number} ${lease.room_type} ${lease.boarding_house_name} ${lease.public_reference || ''} ${lease.booking_reference || ''}`.toLocaleLowerCase().includes(query)))
      .slice().sort((a, b) => Number(b.status === 'active') - Number(a.status === 'active') || b.start_date.localeCompare(a.start_date) || b.id - a.id);
  });
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  private readonly activity = inject(RecordActivityService);
  private trigger?: HTMLElement;

  constructor() {
    effect(() => {
      const record = this.record();
      if (record) untracked(() => this.openDetails(record));
    });
  }
  private openDetails(lease: LeaseRecord): void {
    this.activity.open('lease', lease.id);
    this.selectedId.set(Number(lease.id));
    afterNextRender(() => this.host.nativeElement.querySelector<HTMLButtonElement>('.lease-close')?.focus({ preventScroll: true }), { injector: this.injector });
  }
  roomName(lease: LeaseRecord): string { return /^(room|bedspace)\b/i.test(lease.room_number) ? lease.room_number : `Room ${lease.room_number || 'not recorded'}`; }
  rentStatus(lease: LeaseRecord): string {
    if (lease.status === 'ended') return settlementLabel(lease);
    if (['unpaid', 'overdue'].includes(lease.current_payment_status || '') && Number(lease.current_paid_amount) > 0 && Number(lease.current_remaining_amount) > 0) return 'Partially paid';
    return ({ paid: 'Paid', pending: 'Payment pending', overdue: 'Overdue', unpaid: 'Unpaid', not_due: 'Not due' } as Record<string, string>)[lease.current_payment_status || ''] || 'Not available';
  }
  canPay(lease: LeaseRecord): boolean {
    return !this.paymentError() && lease.status === 'active' && ['confirmed', 'checked_in'].includes(lease.booking_status || '') &&
      Number(lease.booking_id) > 0 && ['unpaid', 'overdue'].includes(lease.current_payment_status || '') &&
      Number(lease.current_remaining_amount) > 0 && !Number(lease.current_paid_amount || 0) && !!lease.current_due_date && /^\d{4}-(0[1-9]|1[0-2])$/.test(lease.billing_month || '');
  }
  depositBalance(lease:LeaseRecord):{remaining:number;status:string;canPay:boolean}{
    const records=this.paymentRecords().filter(p=>Number(p.booking_id)===Number(lease.booking_id)&&p.payment_for==='deposit'&&p.gateway_livemode!==false);
    const refunded=records.some(p=>p.payment_status==='refunded'),pending=records.some(p=>p.payment_status==='pending');
    const paid=records.filter(p=>['paid','refunded'].includes(p.payment_status)).reduce((sum,p)=>sum+Math.round(Number(p.amount)*100),0);
    const remaining=refunded?0:Math.max(0,Math.round(Number(lease.deposit_amount||0)*100)-paid)/100;
    return{remaining,status:refunded?'Refund recorded':remaining===0?'Paid':pending?'Pending verification':'Unpaid',canPay:lease.status==='active'&&['confirmed','checked_in'].includes(lease.booking_status||'')&&remaining>0&&!pending};
  }
  payDeposit(lease:LeaseRecord):void{if(this.depositBalance(lease).canPay){this.close();this.depositRequested.emit(Number(lease.booking_id));}}
  pay(lease: LeaseRecord): void {
    if (!this.canPay(lease)) return;
    this.close();
    this.payRequested.emit({ booking_id: Number(lease.booking_id), rent_month: lease.billing_month!, can_pay: true });
  }
  message(lease: LeaseRecord): void {
    if (!(Number(lease.owner_id) > 0)) return;
    this.messageRequested.emit(recordMessageFor(lease, 'lease'));
  }
  payments(): void { this.close(); this.paymentsRequested.emit(); }
  open(lease: LeaseRecord, event: Event): void {
    if ((event.target as HTMLElement).closest('button,input,select')) return;
    this.trigger = event.currentTarget as HTMLElement;
    this.openDetails(lease);
  }
  rowKey(lease: LeaseRecord, event: KeyboardEvent): void {
    if (event.target !== event.currentTarget || !['Enter', ' '].includes(event.key)) return;
    event.preventDefault(); this.open(lease, event);
  }
  close(): void {
    this.selectedId.set(null);
    const trigger = this.trigger;
    afterNextRender(() => { if (!this.selected() && trigger?.isConnected) trigger.focus({ preventScroll: true }); }, { injector: this.injector });
    this.recordClosed.emit();
  }
  modalKey(event: KeyboardEvent): void {
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); this.close(); return; }
    if (event.key !== 'Tab') return;
    const modal = event.currentTarget as HTMLElement;
    const controls = [...modal.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),textarea:not(:disabled),summary')].filter(control => control.getClientRects().length);
    const first = controls[0], last = controls.at(-1);
    if (!first || !last) { event.preventDefault(); modal.focus(); }
    else if (!modal.contains(document.activeElement) || (!event.shiftKey && document.activeElement === last)) { event.preventDefault(); first.focus(); }
    else if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
  }
}
