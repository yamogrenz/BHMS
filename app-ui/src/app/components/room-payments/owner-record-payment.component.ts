import { LoadingSkeletonComponent } from '../shared/loading-skeleton/loading-skeleton.component';
import { sessionInputChanges, sameCredentials } from '../../services/session-identity';
import { ActionConfirmationComponent } from '../dashboard/shared/action-confirmation/action-confirmation.component';
import { CommonModule } from '@angular/common';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import {
  Component,
  ElementRef,
  EventEmitter,
  Input,
  OnChanges,
  OnDestroy,
  Output,
  ViewChild,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';

interface LeaseOption {
 reservation_credit_cents?:number;reservation_credit_month?:string;
  booking_id: number | string;
  tenant_name: string;
  tenant_email: string;
  room_number: string;
  boarding_house_name: string;
  monthly_rate: string;
  start_month: string;
  end_month?: string;
}
interface DepositOption extends LeaseOption {amount:string;can_pay:boolean;payment_status:string;}
interface UtilityOption {
  id: number | string;
  booking_id: number | string;
  tenant_name: string;
  tenant_email: string;
  room_number: string;
  boarding_house_name: string;
  billing_month: string;
  amount: string;
}
interface RecordOptions {
  leases: LeaseOption[];
  utilities: UtilityOption[];
  balances: { booking_id: number | string; rent_month: string; paid: string; pending: boolean }[];
}
@Component({
  selector: 'app-owner-record-payment',
  imports: [LoadingSkeletonComponent, CommonModule, FormsModule, ActionConfirmationComponent],
  templateUrl: './owner-record-payment.component.html',
  styleUrl: './owner-record-payment.component.css',
})
export class OwnerRecordPaymentComponent implements OnChanges, OnDestroy {
  @Input({ required: true }) token = '';
  @Output() recorded = new EventEmitter<string>();
  @ViewChild('paymentDialog', { static: true }) dialog!: ElementRef<HTMLDialogElement>;
  private readonly http = inject(HttpClient);
  private readonly api = 'http://localhost:5000/api/payments/record';
  readonly options = signal<RecordOptions>({ leases: [], utilities: [], balances: [] });
  readonly deposits=signal<DepositOption[]>([]);
  readonly loading = signal(false);
  readonly confirming = signal(false);
  readonly busy = signal(false);
  readonly error = signal('');
  tenantEmail = '';
  kind = '';
  bookingId = '';
  chargeId = '';
  month = '';
  method = '';
  reference = '';
  note = '';
  confirmed = false;
  private version = 0;
  ngOnChanges(changes?: import('@angular/core').SimpleChanges): void {
    changes = sessionInputChanges(changes, this.token);
    if (changes && !changes['token'] && !changes['user']) return;
    this.version++;
    this.confirming.set(false);
    this.busy.set(false);
    this.dialog?.nativeElement.close?.();
  }
  ngOnDestroy(): void {
    this.version++;
    this.dialog?.nativeElement.close?.();
  }
  private headers(): HttpHeaders {
    return new HttpHeaders({ Authorization: 'Bearer ' + this.token });
  }
  open(): void {
    if (this.busy()) return;
    this.confirming.set(false);
    this.tenantEmail = '';
    this.kind = '';
    this.bookingId = '';
    this.chargeId = '';
    this.month = '';
    this.method = '';
    this.reference = '';
    this.note = '';
    this.confirmed = false;
    this.error.set('');
    this.options.set({ leases: [], utilities: [], balances: [] });this.deposits.set([]);
    this.loading.set(true);
    this.dialog.nativeElement.showModal();
    const version = ++this.version;
    this.http.get<RecordOptions>(this.api, { headers: this.headers() }).subscribe({
      next: (options) => {
        if (version !== this.version) return;
        this.options.set(options);
        this.loading.set(false);
      },
      error: (error) => {
        if (version === this.version) {
          this.loading.set(false);
          this.error.set(
            error.error?.message || 'Could not load tenants. Close this card and try again.',
          );
        }
      },
    });
  }
  close(): void {
    if (this.busy()) return;
    this.version++;
    this.confirming.set(false);
    this.dialog.nativeElement.close();
  }
  cancel(event: Event): void {
    event.preventDefault();
    this.close();
  }
  tenants(): { email: string; name: string }[] {
    const tenants = new Map<string, { email: string; name: string }>();
    for (const record of [...this.options().leases, ...this.options().utilities]) {
      if (record.tenant_email)
        tenants.set(record.tenant_email, {
          email: record.tenant_email,
          name: record.tenant_name || record.tenant_email,
        });
    }
    return [...tenants.values()].sort((a, b) => a.name.localeCompare(b.name));
  }
  roomsForTenant(): (LeaseOption | UtilityOption)[] {
    const rooms = new Map<string, LeaseOption | UtilityOption>();
    const records =
      this.kind === 'rent'
        ? this.options().leases
        : this.kind === 'deposit' ? this.deposits() : this.kind === 'utility'
          ? this.options().utilities
          : [];
    for (const record of records)
      if (record.tenant_email === this.tenantEmail) rooms.set(String(record.booking_id), record);
    return [...rooms.values()];
  }
  roomLabel(room: LeaseOption | UtilityOption): string {
    const label = room.room_number + ' · ' + room.boarding_house_name;
    return 'start_month' in room
      ? label + ' · ' + room.start_month + (room.end_month ? ' to ' + room.end_month : ' onward')
      : label;
  }
  lease(): LeaseOption | undefined {
    return this.options().leases.find(
      (lease) =>
        String(lease.booking_id) === this.bookingId && lease.tenant_email === this.tenantEmail,
    );
  }
  utility(): UtilityOption | undefined {
    return this.options().utilities.find(
      (charge) =>
        String(charge.id) === this.chargeId &&
        charge.tenant_email === this.tenantEmail &&
        String(charge.booking_id) === this.bookingId &&
        charge.billing_month === this.month,
    );
  }
  deposit():DepositOption|undefined {return this.deposits().find(row=>String(row.booking_id)===this.bookingId&&row.tenant_email===this.tenantEmail);}
  selected(): LeaseOption | UtilityOption | undefined {
    return this.kind === 'deposit' ? this.deposit() : this.kind === 'rent'
      ? this.lease()
      : this.kind === 'utility'
        ? this.utility()
        : undefined;
  }
  selectTenant(): void {
    this.selectKind();
  }
  selectKind(): void {
    if(this.kind==='deposit'){
      const version=this.version;this.loading.set(true);this.deposits.set([]);
      this.http.get<DepositOption[]>('http://localhost:5000/api/payments/deposits',{headers:this.headers()}).subscribe({next:rows=>{if(version===this.version){this.deposits.set(rows);this.loading.set(false);}},error:error=>{if(version===this.version){this.loading.set(false);this.error.set(error.error?.message||'Could not load deposits.');}}});
    }
    this.bookingId = '';
    this.chargeId = '';
    this.month = '';
    this.resetConsent();
  }
  selectLease(): void {
    this.month = '';
    this.chargeId = '';
    this.resetConsent();
  }
  selectMonth(): void {
    this.chargeId =
      this.kind === 'utility'
        ? String(
            this.options().utilities.find(
              (charge) =>
                charge.tenant_email === this.tenantEmail &&
                String(charge.booking_id) === this.bookingId &&
                charge.billing_month === this.month,
            )?.id ?? '',
          )
        : '';
    this.resetConsent();
  }
  monthChoices(): string[] {
    if (this.kind === 'utility')
      return [
        ...new Set(
          this.options()
            .utilities.filter(
              (charge) =>
                charge.tenant_email === this.tenantEmail &&
                String(charge.booking_id) === this.bookingId,
            )
            .map((charge) => charge.billing_month),
        ),
      ]
        .sort()
        .reverse();
    const lease = this.lease();
    if (this.kind !== 'rent' || !lease || !/^20\d{2}-(0[1-9]|1[0-2])$/.test(lease.start_month))
      return [];
    const ordinal = (month: string) =>
      Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1;
    const start = ordinal(lease.start_month),
      today = ordinal(
        new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' })
          .format(new Date())
          .slice(0, 7),
      );
    const end = lease.end_month ? ordinal(lease.end_month) : Math.max(start, today) + 12;
    const months: string[] = [];
    for (let index = Math.min(end, 2099 * 12 + 11); index >= start; index--)
      months.push(Math.floor(index / 12) + '-' + String((index % 12) + 1).padStart(2, '0'));
    const current = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' })
      .format(new Date())
      .slice(0, 7);
    return months.sort((a, b) =>
      a <= current && b <= current
        ? b.localeCompare(a)
        : a > current && b > current
          ? a.localeCompare(b)
          : a <= current
            ? -1
            : 1,
    );
  }
  monthStatus(month: string): string {
    if (this.kind !== 'rent') return '';
    const balance = this.options().balances.find(
      (balance) => String(balance.booking_id) === this.bookingId && balance.rent_month === month,
    );
    if (balance?.pending) return 'Pending review';
    if (Number(balance?.paid || 0) >= Number(this.lease()?.monthly_rate || Infinity)) return 'Paid';
    return Number(balance?.paid || 0) > 0 ? 'Partly paid' : '';
  }
  alreadyPaid(): number {
    return Number(
      this.options().balances.find(
        (balance) =>
          String(balance.booking_id) === this.bookingId && balance.rent_month === this.month,
      )?.paid || 0,
    );
  }
  billingReady(): boolean {
    if (this.kind === 'deposit') return !!this.deposit();
    if (this.kind === 'utility') return !!this.utility();
    const lease = this.lease();
    return this.kind === 'rent' && !!lease && this.monthChoices().includes(this.month);
  }
  resetConsent(): void {
    this.confirmed = false;
    this.error.set('');
  }
  pending(): boolean {
    if(this.kind==='deposit')return this.deposit()?.payment_status==='pending';
    return (
      this.kind === 'rent' &&
      !!this.options().balances.find(
        (balance) =>
          String(balance.booking_id) === this.bookingId && balance.rent_month === this.month,
      )?.pending
    );
  }
  amount(): number {
    if (!this.billingReady()) return 0;
    if (this.kind === 'deposit') return this.deposit()?.can_pay ? Number(this.deposit()?.amount || 0) : 0;
    if (this.kind === 'utility') return Number(this.utility()?.amount || 0);
    const paid = Number(
      this.options().balances.find(
        (balance) =>
          String(balance.booking_id) === this.bookingId && balance.rent_month === this.month,
      )?.paid || 0,
    );
    return (
      Math.max(
        0,
        Math.round(Number(this.lease()?.monthly_rate || 0) * 100) - Math.round(paid * 100) - (String(this.lease()?.reservation_credit_month||'').slice(0,7)===this.month?Number(this.lease()?.reservation_credit_cents||0):0),
      ) / 100
    );
  }
  valid(): boolean {
    const lease = this.lease();
    return (
      this.billingReady() &&
      ['cash', 'gcash', 'bank_transfer'].includes(this.method) &&
      this.amount() > 0 &&
      !this.pending() &&
      this.confirmed &&
      !this.loading() &&
      !this.busy() &&
      (this.kind === 'deposit' || this.kind === 'utility' ||
        !!(
          lease &&
          /^20\d{2}-(0[1-9]|1[0-2])$/.test(this.month) &&
          this.month >= lease.start_month &&
          (!lease.end_month || this.month <= lease.end_month)
        ))
    );
  }
  confirmationSummary():string {
    const bill=this.kind==='utility'?this.utility():this.kind==='deposit'?this.deposit():this.lease();
    return new Intl.NumberFormat('en-PH',{style:'currency',currency:'PHP'}).format(this.amount())+' · '+(bill?.tenant_name||'Tenant')+' · '+(bill?.room_number||'Room');
  }
  requestSubmit():void {
    if(!this.valid()||this.confirming())return;
    this.error.set('');this.confirming.set(true);
  }
  cancelConfirmation():void {if(!this.busy())this.confirming.set(false);}
  submit(): void {
    if (!this.confirming() || !this.valid()) return;
    this.busy.set(true);
    this.error.set('');
    const version = ++this.version;
    this.http
      .post(
        this.kind==='deposit' ? 'http://localhost:5000/api/payments/deposits/'+this.bookingId+'/record' : this.api,
        {
          bookingId: this.bookingId,
          rentMonth: this.month,
          utilityChargeId: this.chargeId,
          paymentFor: this.kind,
          paymentMethod: this.method,
          amount: this.amount().toFixed(2),
          referenceNumber: this.reference.trim(),
          note: this.note.trim(),
          receivedConfirmed: this.confirmed,
        },
        { headers: this.headers() },
      )
      .subscribe({
        next: () => {
          if (version !== this.version) return;
          this.busy.set(false);
          this.close();
          this.recorded.emit(
            'Payment recorded as paid. The tenant’s payment record has been updated.',
          );
        },
        error: (error) => {
          if (version === this.version) {
            this.busy.set(false);
            this.error.set(
              error.error?.message || 'Could not record the payment. Please try again.',
            );
          }
        },
      });
  }
}
