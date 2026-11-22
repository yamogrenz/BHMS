import { reconcileRecords } from '../../services/live-records';
import { LoadingSkeletonComponent } from '../shared/loading-skeleton/loading-skeleton.component';
import { sessionInputChanges, sameCredentials } from '../../services/session-identity';
import { CommonModule } from '@angular/common';
import {
  Component,
  Input,
  Output,
  EventEmitter,
  OnChanges,
  OnDestroy,
  inject,
  signal,
} from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { timeout } from 'rxjs';
import { User } from '../../models';
import { automaticRefresh } from '../../services/automatic-refresh';
import {
  RoomPaymentsComponent,
  DepositPaymentRequest,
  PaymentRecord,
} from '../room-payments/room-payments.component';
export interface DepositBalance {
  booking_id: number;
  room_number: string;
  boarding_house_name: string;
  deposit_amount: string;
  amount: string;
  paid_amount: string;
  payment_status: string;
  payment_id: number | null;
  can_pay: boolean;
}
@Component({
  selector: 'app-deposit-payments',
  imports: [LoadingSkeletonComponent, CommonModule, RoomPaymentsComponent],
  templateUrl: './deposit-payments.component.html',
  styleUrls: ['./deposit-payments.component.css','./deposit-payment-theme.css'],
})
export class DepositPaymentsComponent implements OnChanges, OnDestroy {
  @Input({ required: true }) user!: User;
  @Input({ required: true }) token = '';
  @Output() changed = new EventEmitter<string>();
  readonly rows = signal<DepositBalance[]>([]);
  readonly error = signal('');
  readonly loading = signal(false);
  readonly requested = signal<DepositPaymentRequest | null>(null);
  readonly selected = signal<PaymentRecord | null>(null);
  private readonly http = inject(HttpClient);
  private stop?: () => void;
  private version = 0;
  private fetching = false;
  private initialLoadComplete = false;
  private requestId = 0;
  ngOnChanges(changes?: import('@angular/core').SimpleChanges): void {
    changes = sessionInputChanges(changes, this.token, this.user);
    if (changes && !changes['token'] && !changes['user']) return;
    this.stop?.();
    this.version++;
    this.fetching = false;
    this.initialLoadComplete = false;
    this.loading.set(false);
    this.error.set('');
    this.rows.set([]);
    this.requested.set(null);
    this.selected.set(null);
    if (this.token && this.user?.role === 'tenant') {
      this.load();
      this.stop = automaticRefresh(() => this.load());
    }
  }
  ngOnDestroy(): void {
    this.version++;
    this.stop?.();
  }
  outstandingAmount(): number {
    return (
      this.rows()
        .filter((row) => row.can_pay)
        .reduce((sum, row) => sum + Math.round(Number(row.amount) * 100), 0) / 100
    );
  }
  pendingCount(): number {
    return this.rows().filter((row) => row.payment_status === 'pending').length;
  }
  heldAmount(): number {
    return (
      this.rows()
        .filter((row) => row.payment_status === 'paid')
        .reduce((sum, row) => sum + Math.round(Number(row.paid_amount) * 100), 0) / 100
    );
  }
  roomLabel(value: string): string {
    return /^room\b/i.test(value) ? value.replace(/^room\b/i, 'Room') : 'Room ' + value;
  }
  load(): void {
    if (this.fetching) return;
    this.fetching = true;
    this.loading.set(!this.initialLoadComplete);
    const version = this.version;
    this.http
      .get<DepositBalance[]>('http://localhost:5000/api/payments/deposits', {
        headers: new HttpHeaders({ Authorization: 'Bearer ' + this.token }),
      })
      .pipe(timeout(12000))
      .subscribe({
        next: (rows) => {
          if (version !== this.version) return;
          this.initialLoadComplete = true;
          this.rows.update(previous => reconcileRecords(previous, rows, row => row.booking_id));
          this.fetching = false;
          this.loading.set(false);
          this.error.set('');
        },
        error: (error) => {
          if (version !== this.version) return;
          this.initialLoadComplete = true;
          this.fetching = false;
          this.loading.set(false);
          this.error.set(error.error?.message || 'Could not load deposit balances.');
        },
      });
  }
  pay(row: DepositBalance): void {
    if (row.can_pay && !this.error()) {
      this.selected.set(null);
      this.requested.set({ requestId: ++this.requestId, bookingId: Number(row.booking_id) });
    }
  }
  view(row: DepositBalance): void {
    if (row.payment_id) {
      this.requested.set(null);
      this.selected.set({
        id: row.payment_id,
        booking_id: row.booking_id,
        amount: row.deposit_amount,
        payment_for: 'deposit',
        payment_status: row.payment_status,
        created_at: '',
      });
    }
  }
  saved(message: string): void {
    this.requested.set(null);
    this.load();
    this.changed.emit(message);
  }
}
