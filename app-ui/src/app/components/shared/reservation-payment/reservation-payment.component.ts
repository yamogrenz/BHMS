import { backgroundRefresh } from '../../../services/background-refresh';
import { LoadingSkeletonComponent } from '../loading-skeleton/loading-skeleton.component';
import { timeout } from 'rxjs';
import {BookingCancellationComponent} from './booking-cancellation.component';
import {Router} from '@angular/router';
import {ReceivingDetails, receivingMethods, preferredReceivingMethod, receivingMethodLabel, reservationReceivingAccount} from '../../../services/receiving-accounts';
import {ReceivingInstructionsComponent} from '../receiving-instructions/receiving-instructions.component';
import {paymentTimeRemaining} from '../../../services/payment-time-remaining';
import {TransientStayComponent} from './transient-stay.component';
import { photoDataUrl, photoSelectionError, photoPreparationError } from '../../../services/photo-preparation';
import { CommonModule } from '@angular/common';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import {
  Component,
  DestroyRef,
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
import { credentialIdentity } from '../../../services/session-identity';
import { AuthSessionService } from '../../../services/auth-session.service';
import { ActionConfirmationComponent } from '../../dashboard/shared/action-confirmation/action-confirmation.component';
interface Reservation {
  whole_room_capacity?: number | null;
 reservation_receiving_accounts?:ReceivingDetails;
  stay_type?:string;tenant_scheduled?:boolean;refund_due_cents?:number;
  id: number;
  move_in_date: string;
  status: string;
  reservation_fee_cents: number;
  reservation_credit_cents: number;
  reservation_credit_month: string;
  reservation_refund_policy: string;
  reservation_policy_note: string;
  reservation_state: string;
  reservation_expires_at: string;
  reservation_review_due_at: string;
  reservation_hold_hours: number;
  reservation_account_name: string;
  reservation_account_number: string;
  can_manage: boolean;
  review_overdue: boolean;
  payments: { public_reference?: string; id: number; payment_status: string; proof_image?: string; review_note?: string }[];
  history: { action: string; note: string; created_at: string }[];
}
type Action = 'receipt' | 'approve' | 'decline' | 'record' | 'refund';
@Component({
  selector: 'app-reservation-payment',
  imports: [LoadingSkeletonComponent, BookingCancellationComponent,ReceivingInstructionsComponent,TransientStayComponent,CommonModule, FormsModule, ActionConfirmationComponent],
  templateUrl: './reservation-payment.component.html',
  styleUrl: './reservation-payment.component.css',
})
export class ReservationPaymentComponent {
  readonly bookingId = input.required<number>();
  readonly changed = output<void>();
  readonly reservation = signal<Reservation | null>(null);
  readonly now = signal(Date.now());
  readonly remaining = computed(()=>paymentTimeRemaining(this.reservation()?.reservation_expires_at,this.now()));
  readonly busy = signal(false);
  readonly loading = signal(false);
  readonly error = signal('');
  readonly success = signal('');
  readonly action = signal<Action | null>(null);
  readonly confirming = signal(false);
  readonly cancelling=signal(false);
  cancellationSaved(){this.cancelling.set(false);this.success.set('Reservation cancelled. Availability released; any payment review or refund remains open.');this.load();this.changed.emit();}
  canSubmitProof(){const r=this.reservation();return !!r&&!r.can_manage&&['awaiting_payment','expired','cancelled'].includes(r.status)&&!r.payments.some(p=>['pending','paid','refunded'].includes(p.payment_status))&&(r.status!=='cancelled'||!!r.reservation_expires_at)&&!['refund_review','refund_required','refunded'].includes(r.reservation_state);}
  readonly proof = signal('');
  readonly reading = signal(false);
  private readonly router=inject(Router);
  viewPayments():void{void this.router.navigate(['/dashboard'],{queryParams:{tab:'payments'}});}
  hasVerifiedPayment():boolean{return !!this.reservation()?.payments.some(payment=>['paid','refunded'].includes(payment.payment_status));}
  private readonly http = inject(HttpClient);
  private readonly session = inject(AuthSessionService);
  private readonly destroy = inject(DestroyRef);
  private version = 0;
  private readonly api = 'http://localhost:5000/api/bookings/';
  private readonly credential = computed(() => credentialIdentity(this.session.token()));
 readonly methodLabel=receivingMethodLabel;
 receiving(){return reservationReceivingAccount(this.reservation());}
 availableMethods(){return this.reservation()?.can_manage?['gcash','bank_transfer','cash'] as const:receivingMethods(this.receiving());}
 preferredMethod(){return preferredReceivingMethod(this.receiving());}
   method = 'gcash';
  reference = '';
  note = '';
  verified = false;
  constructor() {
    effect(() => {
      const id = this.bookingId();
      this.credential();
      untracked(() => {
        const token = this.session.token();
        this.version++;
        this.busy.set(false);
        this.reading.set(false);
        this.confirming.set(false);this.cancelling.set(false);
        this.error.set('');
        this.success.set('');
        this.reservation.set(null);
        this.action.set(null);
        this.proof.set('');
        if (id && token) this.load();
      });
    });
    const timer = setInterval(() => {
      this.now.set(Date.now());
      if (!this.busy() && !this.action() && document.visibilityState === 'visible') backgroundRefresh(() => this.load());
    }, 60000);
    this.destroy.onDestroy(() => {
      clearInterval(timer);
      this.version++;
    });
  }
  private headers() {
    return { headers: new HttpHeaders({ Authorization: 'Bearer ' + this.session.token() }) };
  }
  load() {
    if (!this.session.token()) return;
    const version = this.version;
    this.loading.set(true);
    this.http
      .get<Reservation>(this.api + this.bookingId() + '/reservation', this.headers())
      .pipe(timeout(15000), takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (r) => {
          if (version === this.version) {
            this.reservation.set(r);
            this.loading.set(false);
          }
        },
        error: (e) => {
          if (version === this.version) { this.loading.set(false); this.error.set(e.error?.message || 'Could not load reservation.'); }
        },
      });
  }
  label(value: string) {
    return value.replaceAll('_', ' ');
  }
  amount() {
    return Number(this.reservation()?.reservation_fee_cents || 0) / 100;
  }
  canCancel() {
    if(this.reservation()?.can_manage && this.reservation()?.status==='pending')return false;
    if(this.reservation()?.stay_type==='transient')return ['pending','awaiting_payment','payment_review','confirmed'].includes(this.reservation()!.status);
    const r = this.reservation();
    const today = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Manila',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
    return (
      !!r &&
      (r.status !== 'confirmed' || r.move_in_date > today) &&
      ['pending', 'awaiting_payment', 'payment_review', 'confirmed'].includes(r.status)
    );
  }
  request(action: Action | 'cancel') {
    if (this.busy()) return;
    if(action==='cancel'){if(this.canCancel())this.cancelling.set(true);return;}
    this.action.set(action);
    this.confirming.set(false);
    this.error.set('');
    this.note = '';
    this.reference = '';
    this.verified = false;
    this.method = preferredReceivingMethod(this.receiving());
  }
  title() {
    const a = this.action();
    return a === 'approve'
      ? 'Confirm payment received?'
      : a === 'decline'
        ? 'Decline receipt?'
        : a === 'record'
          ? 'Record payment?'
          : a === 'refund'
              ? 'Record full refund?'
              : 'Submit payment proof?';
  }
  description() {
    const r = this.reservation();
    if (this.action() === 'refund') return 'Confirm the full amount was returned outside KALIrent.';
    if (['approve', 'record'].includes(this.action() || ''))
      return 'Verify the funds in your account before confirming.';
    return this.action() === 'decline'
      ? 'The tenant can correct and resubmit the receipt.'
      : r?.status === 'expired'
        ? 'Late payments receive refund review. No spot is held.'
        : 'The owner will verify this receipt. Do not pay again.';
  }
  valid() {
    const a = this.action();
    return (
      !!a &&
      !this.reading() &&
      (a!=='receipt'||this.availableMethods().includes(this.method as 'gcash'|'bank_transfer'|'cash')) &&
      (!['decline', 'refund'].includes(a) || this.note.trim().length >= 5) &&
      (!['approve', 'record', 'refund'].includes(a) || this.verified) &&
      (a !== 'refund' || this.reference.trim().length >= 3) &&
      (a !== 'receipt' || !!this.proof())
    );
  }
  async choose(event:Event):Promise<void>{
    const input=event.target as HTMLInputElement,file=input.files?.[0];input.value='';if(!file || this.busy() || this.reading())return;
    this.error.set('');const error=photoSelectionError(file);if(error){this.error.set(error);return;}
    const version=this.version;this.reading.set(true);
    try{const photo=await photoDataUrl(file);if(version===this.version)this.proof.set(photo);}
    catch(error){if(version===this.version)this.error.set(photoPreparationError(error));}
    finally{if(version===this.version)this.reading.set(false);}
  }
  save() {
    const a = this.action();
    if (!a || this.busy() || !this.valid()) return;
    this.busy.set(true);
    this.error.set('');
    const version = this.version;
    const endpoint = a === 'approve' || a === 'decline' ? 'review' : a;
    this.http
      .post(
        this.api + this.bookingId() + '/reservation/' + endpoint,
        {
          action: a,
          amount: this.amount(),
          paymentMethod: this.method,
          referenceNumber: this.reference,
          note: this.note,
          proofImage: this.proof(),
          confirmAction: true,
          receivedConfirmed: this.verified,
          refundedConfirmed: this.verified,
        },
        this.headers(),
      )
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: () => {
          if (version !== this.version) return;
          this.busy.set(false);
          this.action.set(null);
          this.confirming.set(false);
          this.proof.set('');
          this.success.set(a==='receipt'?'Payment proof submitted. The owner will verify the funds; do not pay again.':a==='approve'||a==='record'?'Funds verified. Review the updated booking and acknowledgment in Payments.':a==='decline'?'Proof declined with your reason. The tenant can review the new deadline.':a==='refund'?'Refund recorded. Payment history is preserved.':'Reservation cancelled. Review any refund due.');
          this.load();
          this.changed.emit();
        },
        error: (e) => {
          if (version !== this.version) return;
          this.busy.set(false);
          this.error.set(e.error?.message || 'Could not save. Refresh and try again.');
        },
      });
  }
}
