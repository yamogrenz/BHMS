import { LoadingSkeletonComponent } from '../shared/loading-skeleton/loading-skeleton.component';
import {
  Component,
  DestroyRef,
  Input,
  OnChanges,
  SimpleChanges,
  inject,
  signal,
} from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Subscription, timeout } from 'rxjs';
import { sameCredentials } from '../../services/session-identity';
import { UtilityBillPhotoComponent } from './utility-bill-photo.component';
interface BillPhotos {
  electricity_receipt_url?: string | null;
  water_receipt_url?: string | null;
}
@Component({
  selector: 'app-utility-bill-receipts',
  imports: [LoadingSkeletonComponent, UtilityBillPhotoComponent],
  template: `<section class="owner-bill-receipts">
    <button
      class="bill-receipts-toggle"
      type="button"
      [attr.aria-expanded]="expanded()"
      (click)="toggle()"
    >
      Owner bill receipts <span aria-hidden="true">{{ expanded() ? '⌃' : '⌄' }}</span>
    </button>
    @if (expanded()) {
      @if (loading()) {
        <app-loading-skeleton variant="media" label="Loading bill receipts…" [rows]="3" />
      }
      @if (error()) {
        <p role="alert">{{ error() }}</p>
        <button type="button" (click)="load()">Try again</button>
      }
      @if (photos(); as photos) {
        <div class="bill-photos">
          @if (photos.electricity_receipt_url) {
            <app-utility-bill-photo
              label="Electricity bill receipt"
              [source]="photos.electricity_receipt_url"
              [token]="token"
            />
          }
          @if (photos.water_receipt_url) {
            <app-utility-bill-photo
              label="Water bill receipt"
              [source]="photos.water_receipt_url"
              [token]="token"
            />
          }
        </div>
        @if (!photos.electricity_receipt_url && !photos.water_receipt_url) {
          <p>No receipt photos were attached to this bill.</p>
        }
      }
    }
  </section>`,
  styles: [
    `
      :host {
        display: block;
        min-width: 0;
      }
      .owner-bill-receipts {
        margin: 7px 0;
      }
      .bill-receipts-toggle,
      button {
        min-height: 36px;
        padding: 6px 8px;
        border: 1px solid #d9e7df;
        border-radius: 7px;
        background: #f5faf7;
        color: #246554;
        font: inherit;
        font-size: 11px;
        cursor: pointer;
      }
      .bill-receipts-toggle {
        display: inline-flex;
        align-items: center;
        gap: 12px;
      }
      .bill-photos {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 8px;
        margin-top: 8px;
      }
      .bill-photos:empty {
        display: none;
      }
      p {
        font-size: 11px;
        line-height: 1.5;
        color: #597367;
      }
      button:focus-visible {
        outline: 2px solid #187a67;
        outline-offset: 2px;
      }
      @media (max-width: 480px) {
        .bill-photos {
          grid-template-columns: minmax(0, 1fr);
        }
      }
    `,
  ],
})
export class UtilityBillReceiptsComponent implements OnChanges {
  @Input() chargeId: number | string = 0;
  @Input() token = '';
  readonly expanded = signal(false);
  readonly loading = signal(false);
  readonly error = signal('');
  readonly photos = signal<BillPhotos | null>(null);
  private readonly http = inject(HttpClient);
  private readonly destroy = inject(DestroyRef);
  private request?: Subscription;
  private epoch = 0;
  constructor() {
    this.destroy.onDestroy(() => {
      this.epoch++;
      this.request?.unsubscribe();
    });
  }
  ngOnChanges(changes: SimpleChanges) {
    if (
      changes['chargeId'] ||
      (changes['token'] &&
        !sameCredentials(changes['token'].previousValue, changes['token'].currentValue))
    ) {
      this.epoch++;
      this.request?.unsubscribe();
      this.expanded.set(false);
      this.photos.set(null);
      this.error.set('');
      this.loading.set(false);
    }
  }
  toggle() {
    this.expanded.update((value) => !value);
    if (this.expanded() && !this.photos() && !this.loading()) this.load();
  }
  load() {
    if (
      this.loading() ||
      !this.token ||
      !/^\d+$/.test(String(this.chargeId)) ||
      Number(this.chargeId) <= 0
    )
      return;
    const epoch = ++this.epoch,
      token = this.token;
    this.loading.set(true);
    this.error.set('');
    this.request = this.http
      .get<BillPhotos>('http://localhost:5000/api/payments/utilities/charges/' + this.chargeId, {
        headers: new HttpHeaders({ Authorization: 'Bearer ' + token }),
      })
      .pipe(timeout(15000))
      .subscribe({
        next: (photos) => {
          if (epoch !== this.epoch || !sameCredentials(token, this.token)) return;
          this.photos.set(photos);
          this.loading.set(false);
        },
        error: () => {
          if (epoch !== this.epoch) return;
          this.loading.set(false);
          this.error.set('Could not load the bill receipts. Try again.');
        },
      });
  }
}
