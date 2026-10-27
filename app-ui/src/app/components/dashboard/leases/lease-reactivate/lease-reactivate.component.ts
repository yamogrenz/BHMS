import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Component, DestroyRef, ElementRef, Injector, afterNextRender, computed, inject, input, output, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { LeaseRecord } from '../lease-records';

@Component({
  selector: 'app-lease-reactivate',
  imports: [FormsModule],
  template: `
    <section class="lease-reactivate-confirmation" aria-labelledby="lease-reactivate-title">
      <h3 id="lease-reactivate-title">Reactivate this lease?</h3>
      <p>Restore the tenancy of <strong>{{ lease().tenant_name || 'this tenant' }}</strong> for <strong>{{ lease().room_number }}</strong> from today. The original start date, monthly rent and payment history stay unchanged. No payment is charged.</p>
      <label>New end date (optional)<input type="date" [(ngModel)]="endDate" [min]="tomorrow()" [disabled]="saving()" /><small>Leave blank for an open-ended lease. Review existing rent balances before continuing.</small></label>
      @if (error()) { <p class="lease-action-error" role="alert">{{ error() }}</p> }
      <div class="lease-detail-actions"><button class="mini lease-reactivate-cancel" type="button" [disabled]="saving()" (click)="cancelled.emit()">Keep ended</button><button class="mini approve lease-reactivate-confirm" type="button" [disabled]="saving()" (click)="confirm()">{{ saving() ? 'Restoring...' : 'Yes, reactivate' }}</button></div>
    </section>`,
  styles: [`:host{display:block;min-width:0}.lease-reactivate-confirmation{padding:.65rem;border:1px solid #bcded0;border-radius:8px;background:#f0f8f3}h3{margin:0 0 .4rem;font-size:.83rem;color:#285e49}p{margin:.3rem 0 .6rem;font-size:.75rem;line-height:1.5;overflow-wrap:anywhere}label{display:grid;gap:.3rem;margin-bottom:.65rem;font-size:.75rem;font-weight:700}small{font-size:.67rem;color:#627c71;font-weight:400}input{box-sizing:border-box;width:100%;min-height:40px;padding:.5rem;border:1px solid #bcd4c9;border-radius:7px;background:#fff;font:inherit}button{min-height:40px}@media(max-width:700px){input{min-height:44px;font-size:16px}}`],
})
export class LeaseReactivateComponent {
  readonly lease = input.required<LeaseRecord>();
  readonly token = input.required<string>();
  readonly today = input.required<string>();
  readonly busyChange = output<boolean>();
  readonly restored = output<LeaseRecord>();
  readonly cancelled = output<void>();
  readonly saving = signal(false);
  readonly error = signal('');
  readonly tomorrow = computed(() => new Date(Date.parse(`${this.today()}T00:00:00Z`) + 86400000).toISOString().slice(0, 10));
  endDate = '';
  private readonly http = inject(HttpClient);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef);

  constructor() {
    afterNextRender(() => this.element.nativeElement.querySelector<HTMLElement>('.lease-reactivate-cancel')?.focus());
  }
  confirm(): void {
    if (this.saving() || this.lease().status !== 'ended') return;
    if (this.endDate && (!/^\d{4}-\d{2}-\d{2}$/.test(this.endDate) || !Number.isFinite(Date.parse(this.endDate)) ||
        new Date(this.endDate).toISOString().slice(0, 10) !== this.endDate || this.endDate <= this.today())) {
      this.error.set('Choose a future end date or leave it blank for an open-ended lease.'); return;
    }
    const token = this.token();
    this.saving.set(true); this.error.set(''); this.busyChange.emit(true);
    this.http.post<LeaseRecord>(`http://localhost:5000/api/leases/${this.lease().id}/reactivate`, {
      confirmReactivation: true, endDate: this.endDate || null,
    }, { headers: new HttpHeaders({ Authorization: `Bearer ${token}` }) }).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: lease => { if (token !== this.token()) return; this.saving.set(false); this.busyChange.emit(false); this.restored.emit(lease); },
      error: error => {
        if (token !== this.token()) return;
        this.saving.set(false); this.busyChange.emit(false);
        this.error.set(error.error?.message || 'Could not reactivate the lease. Please try again.');
        afterNextRender(() => this.element.nativeElement.querySelector<HTMLElement>('.lease-reactivate-cancel')?.focus(), { injector: this.injector });
      },
    });
  }
}
