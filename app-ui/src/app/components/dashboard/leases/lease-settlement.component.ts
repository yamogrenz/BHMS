import { Component, computed, input } from '@angular/core';
import { CurrencyPipe } from '@angular/common';
import { LeaseRecord, settlementLabel } from './lease-records';

@Component({
  selector: 'app-lease-settlement',
  imports: [CurrencyPipe],
  template: `
    @if (lease().settlement; as summary) {
      <section aria-label="Lease balance" aria-live="polite" [class.outstanding]="balance() > 0">
        <header><strong>{{ title() }}</strong><b>{{ balance() / 100 | currency:'PHP':'symbol-narrow' }}</b></header>
        <dl>
          <div><dt>Unpaid rent</dt><dd>{{ rent() / 100 | currency:'PHP':'symbol-narrow' }}</dd></div>
          <div><dt>Unpaid utilities</dt><dd>{{ summary.utility_cents / 100 | currency:'PHP':'symbol-narrow' }}</dd></div>
          <div><dt>Verified payments</dt><dd>{{ summary.verified_cents / 100 | currency:'PHP':'symbol-narrow' }}</dd></div>
          <div><dt>Pending verification</dt><dd>{{ summary.pending_cents / 100 | currency:'PHP':'symbol-narrow' }}</dd></div>
        </dl>
        @if (lease().has_unallocated_payments) {
          <p>Some rent receipts have no billing month. Check them before collecting or paying again.</p>
        }
        @if (summary.pending_cents) {
          <p>Pending receipts reduce the balance only after verification.</p>
        }
        @if (lease().status === 'active') {
          <p>Rent stops on the end date. Unpaid bills stay in Payments.</p>
        } @else if (balance()) {
          <p>Open Payments to review outstanding bills and receipts.</p>
        }
      </section>
    } @else {
      <p role="status">Balance unavailable. Check Payments for this lease.</p>
    }
  `,
  styles: [`
    :host { display:block; margin-block:.5rem; }
    section { padding:.75rem; background:#f1faf6; border:1px solid #cbe6da; border-radius:10px; color:#175d52; }
    section.outstanding { background:#fff8ec; border-color:#efd6ac; color:#86470b; }
    header { display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:.25rem; font-size:.9rem; }
    b { font-size:1.1rem; overflow-wrap:anywhere; }
    dl { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(100%,8rem),1fr)); gap:.5rem; margin:.6rem 0 0; }
    dt,p { color:#465e63; font-size:.77rem; line-height:1.4; }
    dd { color:#183d43; font-weight:650; font-size:.86rem; margin:0; overflow-wrap:anywhere; }
    p { margin:.45rem 0 0; }
  `],
})
export class LeaseSettlementComponent {
  readonly lease = input.required<LeaseRecord>();
  readonly endDate = input('');
  readonly title = computed(() => this.lease().status === 'ended'
    ? 'Ended · ' + settlementLabel(this.lease()) : 'Balance at move-out');
  readonly rent = computed(() => {
    const summary = this.lease().settlement;
    if (!summary?.rent_lines || !this.endDate()) return summary?.rent_cents ?? 0;
    return summary.rent_lines.reduce((sum, line) =>
      line.due < this.endDate() ? sum + line.amount_cents : sum, 0);
  });
  readonly balance = computed(() => this.rent() + (this.lease().settlement?.utility_cents ?? 0));
}
