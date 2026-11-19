import { sameCredentials } from '../../services/session-identity';
import { CommonModule } from '@angular/common';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import {
  Component,
  DestroyRef,
  ElementRef,
  Input,
  OnChanges,
  SimpleChanges,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { timeout } from 'rxjs';
import { IssuedAcknowledgment, printIssuedAcknowledgment } from './issued-payment-acknowledgment';

@Component({
  selector: 'app-payment-acknowledgment',
  imports: [CommonModule],
  templateUrl: './payment-acknowledgment.component.html',
  styleUrl: './payment-acknowledgment.component.css',
})
export class PaymentAcknowledgmentComponent implements OnChanges {
  @Input() compact = false;
  @Input({ required: true }) paymentId!: number | string;
  @Input({ required: true }) token = '';
  readonly record = signal<IssuedAcknowledgment | null>(null);
  readonly opened = signal(false);
  readonly busy = signal(false);
  readonly error = signal('');
  private readonly http = inject(HttpClient);
  private readonly destroy = inject(DestroyRef);
  private readonly dialog = viewChild<ElementRef<HTMLDialogElement>>('dialog');
  private readonly openButton = viewChild<ElementRef<HTMLButtonElement>>('openButton');
  private version = 0;
  private readonly urls = new Set<string>();
  private readonly pendingPopups = new Set<Window>();
  private readonly onKey = (event: KeyboardEvent) => {
    if (this.dialog()?.nativeElement.open && event.key === 'Escape') {
      event.preventDefault();
      event.stopImmediatePropagation();
      this.close();
    }
  };
  constructor() {
    effect(() => {
      const d = this.dialog()?.nativeElement;
      if (d && !d.open) d.showModal();
    });
    document.addEventListener('keydown', this.onKey, true);
    this.destroy.onDestroy(() => {
      this.version++;
      document.removeEventListener('keydown', this.onKey, true);
      this.urls.forEach((url) => URL.revokeObjectURL(url));
      this.pendingPopups.forEach((popup) => popup.close());
    });
  }
  ngOnChanges(changes: SimpleChanges) {
    const sessionChanged = changes['token'] && !sameCredentials(changes['token'].previousValue, this.token);
    if (changes['paymentId'] || sessionChanged) {
      this.version++;
      this.dialog()?.nativeElement.close();
      this.opened.set(false);
      this.record.set(null);
      this.error.set('');
      this.busy.set(false);
      this.pendingPopups.forEach((popup) => popup.close());
      this.pendingPopups.clear();
      this.urls.forEach((url) => URL.revokeObjectURL(url));
      this.urls.clear();
    }
  }
  private options() {
    return { headers: new HttpHeaders({ Authorization: 'Bearer ' + this.token }) };
  }
  private url() {
    return 'http://localhost:5000/api/payments/' + this.paymentId + '/acknowledgment';
  }
  label(value: string) {
    return (
      (
        {
          rent: 'Rent',
          deposit: 'Room deposit',
          reservation: 'Reservation payment',
          utility: 'Electricity & water',
          other: 'Other payment',
        } as Record<string, string>
      )[value] || value
    );
  }
  method(value?: string) {
    return (
      ({ gcash: 'GCash', bank_transfer: 'Bank transfer', cash: 'Cash' } as Record<string, string>)[
        value || ''
      ] ||
      value ||
      'Not recorded'
    );
  }
  private load(done?: (record: IssuedAcknowledgment) => void, failed?: () => void) {
    const version = this.version;
    this.busy.set(true);
    this.error.set('');
    this.http
      .get<IssuedAcknowledgment>(this.url(), this.options())
      .pipe(timeout(15000), takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (record) => {
          if (version !== this.version) return;
          this.record.set(record);
          this.busy.set(false);
          done?.(record);
        },
        error: () => {
          if (version !== this.version) return;
          this.busy.set(false);
          this.error.set('Could not load the acknowledgment. Please try again.');
          failed?.();
        },
      });
  }
  view() {
    if (this.busy()) return;
    this.record.set(null);
    this.opened.set(true);
    this.load();
  }
  close() {
    this.dialog()?.nativeElement.close();
    this.opened.set(false);
    this.openButton()?.nativeElement.focus({ preventScroll: true });
  }
  print() {
    if (this.busy()) return;
    const popup = window.open('', '_blank', 'width=760,height=850');
    if (!popup) {
      this.error.set('Allow the print window in your browser, then try again.');
      return;
    }
    popup.opener = null;
    popup.document.body.textContent = 'Preparing payment acknowledgment…';
    this.pendingPopups.add(popup);
    this.load(
      (record) => {
        this.pendingPopups.delete(popup);
        if (!popup.closed) printIssuedAcknowledgment(record, popup);
      },
      () => {
        this.pendingPopups.delete(popup);
        popup.close();
      },
    );
  }
  download() {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    const version = this.version;
    this.http
      .get(this.url() + '?format=pdf', {
        ...this.options(),
        responseType: 'blob',
        observe: 'response',
      })
      .pipe(timeout(20000), takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (response) => {
          if (version !== this.version) return;
          this.busy.set(false);
          if (!response.body || !response.body.type.includes('pdf')) {
            this.error.set('Could not download the PDF. Please try again.');
            return;
          }
          const url = URL.createObjectURL(response.body);
          this.urls.add(url);
          const anchor = document.createElement('a');
          anchor.href = url;
          anchor.download =
            /ACK-\d{4}-\d+\.pdf/.exec(response.headers.get('Content-Disposition') || '')?.[0] ||
            'KALIrent-payment-acknowledgment.pdf';
          document.body.append(anchor);
          anchor.click();
          anchor.remove();
          setTimeout(() => {
            if (this.urls.delete(url)) URL.revokeObjectURL(url);
          }, 30000);
        },
        error: () => {
          if (version === this.version) {
            this.busy.set(false);
            this.error.set('Could not download the PDF. Please try again.');
          }
        },
      });
  }
}
