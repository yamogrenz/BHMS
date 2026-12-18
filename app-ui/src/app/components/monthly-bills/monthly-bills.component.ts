import { reconcileRecords } from '../../services/live-records';
import { LoadingSkeletonComponent } from '../shared/loading-skeleton/loading-skeleton.component';
import { UtilityBillReceiptsComponent } from '../utility-bills/utility-bill-receipts.component';
import { sessionInputChanges, sameCredentials } from '../../services/session-identity';
import { CommonModule } from '@angular/common';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import {
  afterNextRender,
  ElementRef,
  Injector,
  Component,
  Input,
  Output,
  EventEmitter,
  OnChanges,
  OnDestroy,
  inject,
  signal,
} from '@angular/core';
import { timeout } from 'rxjs';
import { User } from '../../models';
import { automaticRefresh } from '../../services/automatic-refresh';
import { RoomPaymentsComponent, PaymentRecord } from '../room-payments/room-payments.component';
import { MonthlyInvoice, MonthlyBillItem, MonthlyPaymentRequest } from './monthly-bill';
@Component({
  selector: 'app-monthly-bills',
  imports: [LoadingSkeletonComponent, UtilityBillReceiptsComponent,CommonModule, RoomPaymentsComponent],
  templateUrl: './monthly-bills.component.html',
  styleUrls: ['./monthly-bills.component.css','./monthly-bills-theme.css'],
})
export class MonthlyBillsComponent implements OnChanges, OnDestroy {
  @Input({ required: true }) user!: User;
  @Input({ required: true }) token = '';
  @Input() highlightChargeId: number | null = null;
  @Output() changed = new EventEmitter<string>();
  readonly invoices = signal<MonthlyInvoice[]>([]);
  readonly loading = signal(false);
  readonly error = signal('');
  readonly requested = signal<MonthlyPaymentRequest | null>(null);
  readonly selected = signal<PaymentRecord | null>(null);
  readonly expandedInvoice = signal<string | null>(null);
  readonly breakdown = signal<string | null>(null);
  private readonly http = inject(HttpClient);
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  private pendingCharge: number | null = null;
  private stop?: () => void;
  private version = 0;
  private fetching = false;
  private initialLoadComplete = false;
  private requestId = 0;
  ngOnChanges(changes?: import('@angular/core').SimpleChanges): void {
    changes = sessionInputChanges(changes, this.token, this.user);
    if (changes && !changes['token'] && !changes['user']) {
      if (changes['highlightChargeId']) {
        this.pendingCharge = this.highlightChargeId;
        this.revealCharge();
      }
      return;
    }
    this.pendingCharge = this.highlightChargeId;
    this.stop?.();
    this.version++;
    this.fetching = false;
    this.initialLoadComplete = false;
    this.loading.set(false);
    this.error.set('');
    this.invoices.set([]);
    this.expandedInvoice.set(null);
    this.breakdown.set(null);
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
  load(): void {
    if (this.fetching) return;
    this.fetching = true;
    this.loading.set(!this.initialLoadComplete);
    const version = this.version;
    this.http
      .get<MonthlyInvoice[]>('http://localhost:5000/api/payments/monthly-bills', {
        headers: new HttpHeaders({ Authorization: 'Bearer ' + this.token }),
      })
      .pipe(timeout(12000))
      .subscribe({
        next: (rows) => {
          if (version !== this.version) return;
          this.initialLoadComplete = true;
          this.invoices.update(previous => reconcileRecords(previous, rows, row => row.key));
          this.loading.set(false);
          this.revealCharge();
          this.fetching = false;
          this.error.set('');
        },
        error: (error) => {
          if (version !== this.version) return;
          this.initialLoadComplete = true;
          this.loading.set(false);
          this.fetching = false;
          this.error.set(
            error.error?.message || 'Could not load outstanding bills. Please try again.',
          );
        },
      });
  }
  private revealCharge(): void {
    const id = this.pendingCharge;
    if (id === null) return;
    const invoice = this.invoices().find(row => row.items.some(item => item.utility_charge_id === id));
    if (!invoice) return;
    this.pendingCharge = null;
    this.expandedInvoice.set(invoice.key);
    afterNextRender(() => {
      if (this.highlightChargeId !== id || !this.invoiceExpanded(invoice)) return;
      const line = this.element.nativeElement.querySelector<HTMLElement>('[data-charge-id="' + id + '"]');
      line?.focus({ preventScroll: true });
      line?.scrollIntoView?.({ block: 'nearest' });
    }, { injector: this.injector });
  }
  invoiceExpanded(invoice: MonthlyInvoice): boolean {
    return this.expandedInvoice() === invoice.key;
  }
  toggleInvoice(invoice: MonthlyInvoice): void {
    this.expandedInvoice.set(this.expandedInvoice() === invoice.key ? null : invoice.key);
  }
  roomLabel(value: string): string {
    return /^room\b/i.test(value) ? value.replace(/^room\b/i, 'Room') : 'Room ' + value;
  }
  statusLabel(value: string): string {
    return (
      (
        {
          pending: 'Awaiting verification',
          overdue: 'Overdue',
          due_today: 'Due today',
          upcoming: 'Due soon',
          unpaid: 'Unpaid',
          needs_review: 'Contact owner',
        } as Record<string, string>
      )[value] || value
    );
  }
  pay(invoice: MonthlyInvoice): void {
    if (!this.error() && Number(invoice.total) > 0) {
      this.selected.set(null);
      this.requested.set({ requestId: ++this.requestId, invoice });
    }
  }
  receipt(item: MonthlyBillItem): void {
    if (!item.payment_id) return;
    this.requested.set(null);
    this.selected.set({
      id: item.payment_id,
      payment_for: item.type,
      payment_status: 'pending',
      amount: item.amount,
      created_at: '',
    });
  }
  saved(message: string): void {
    this.requested.set(null);
    this.load();
    this.changed.emit(message);
  }
}
