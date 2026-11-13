import { UtilityBillPhotoComponent } from './utility-bill-photo.component';
import { sessionInputChanges, sameCredentials } from '../../services/session-identity';
import { RecordActivityService } from '../../services/record-activity.service';
import { CommonModule } from '@angular/common';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import {
  Component,
  EventEmitter,
  ElementRef,
  SimpleChanges,
  HostListener,
  Input,
  OnChanges,
  OnDestroy,
  Output,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { User } from '../../models';
import { automaticRefresh } from '../../services/automatic-refresh';
import {
  PaymentRecord,
  RoomPaymentsComponent,
  UtilityPaymentRequest,
} from '../room-payments/room-payments.component';

interface Tenant {
  tenant_id: number;
  lease_id: number;
  booking_id: number;
  tenant_name: string;
}
interface Room {
  id: number;
  room_number: string;
  boarding_house_name: string;
  tenants: Tenant[];
}
interface Charge {
  electricity_receipt_url?: string | null;
  water_receipt_url?: string | null;
  id: number;
  bill_id: number;
  booking_id: number;
  tenant_name: string;
  tenant_id: number;
  room_number: string;
  boarding_house_name: string;
  billing_month: string;
  tenant_count: number;
  amount: string;
  electricity_cents: number | string;
  water_cents: number | string;
  room_electricity_cents: number | string;
  room_water_cents: number | string;
  payment_status: string;
  payment_id?: number;
  created_at?: string;
}
@Component({
  selector: 'app-utility-bills',
  imports: [CommonModule, FormsModule, RoomPaymentsComponent, UtilityBillPhotoComponent],
  templateUrl: './utility-bills.component.html',
  styleUrls: ['./utility-bills.component.css','./utility-bills.component-section-2.css','./utility-bills.component-section-3.css'],
})
export class UtilityBillsComponent implements OnChanges, OnDestroy {
  @Input({ required: true }) user!: User;
  @Input({ required: true }) token = '';
  @Input() highlightChargeId: number | null = null;
  @Input() workspace = false;
  @Input() searchFilter = '';
  @Input() monthFilter = '';
  @Input() propertyFilter = 'all';
  @Input() roomFilter = 'all';
  @Input() bookingFilter: number | string | null = null;
  @Input() paymentIdsFilter: number[] | null = null;
  readonly activity = inject(RecordActivityService);
  readonly expanded = signal(false);
  private readonly element: ElementRef<HTMLElement> = inject(ElementRef);
  private focusedCharge: number | null = null;
  @Output() changed = new EventEmitter<string>();
  private readonly http = inject(HttpClient);
  private readonly api = 'http://localhost:5000/api/payments/utilities';
  readonly charges = signal<Charge[]>([]);
  readonly rooms = signal<Room[]>([]);
  readonly loading = signal(false);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly formError = signal('');
  readonly opened = signal(false);
  readonly reviewing = signal(false);
  readonly photos = signal<Partial<Record<'electricity' | 'water', string>>>({});
  readonly photoReading = signal({ electricity: false, water: false });
  preparingPhotos(): boolean {
    return this.photoReading().electricity || this.photoReading().water;
  }
  setPhoto(kind: 'electricity' | 'water', source: string): void {
    this.photos.update((photos) => ({ ...photos, [kind]: source }));
  }
  setPhotoReading(kind: 'electricity' | 'water', reading: boolean): void {
    this.photoReading.update((state) => ({ ...state, [kind]: reading }));
  }
  private clearPhotos(): void {
    this.photos.set({});
    this.photoReading.set({ electricity: false, water: false });
  }
  readonly requestedPayment = signal<UtilityPaymentRequest | null>(null);
  readonly selectedPayment = signal<PaymentRecord | null>(null);
  roomId = '';
  month = '';
  electricity: number | null = null;
  water: number | null = null;
  private stop?: () => void;
  private version = 0;
  private fetching = false;
  private trigger?: HTMLElement;
  ngOnChanges(changes?: SimpleChanges): void {
    changes = sessionInputChanges(changes, this.token, this.user);
    if (changes?.['workspace'] && this.workspace && this.user?.role === 'owner')
      this.expanded.set(true);
    if (changes && !changes['user'] && !changes['token']) {
      this.focusCharge();
      return;
    }
    if (this.workspace && this.user.role === 'owner') this.expanded.set(true);
    this.stop?.();
    this.version++;
    this.fetching = false;
    this.busy.set(false);
    this.reviewing.set(false);
    this.charges.set([]);
    this.opened.set(false);
    this.clearPhotos();
    this.refresh();
    this.stop = automaticRefresh(() => this.refresh());
  }
  ngOnDestroy(): void {
    this.version++;
    this.stop?.();
  }
  private headers(): HttpHeaders {
    return new HttpHeaders({ Authorization: `Bearer ${this.token}` });
  }
  refresh(): void {
    if (this.fetching || !this.token) return;
    this.fetching = true;
    const version = this.version;
    this.http.get<Charge[]>(this.api, { headers: this.headers() }).subscribe({
      next: (charges) => {
        if (version !== this.version) return;
        this.fetching = false;
        this.charges.set(charges);
        this.focusCharge();
        this.error.set('');
      },
      error: (error) => {
        if (version === this.version) {
          this.fetching = false;
          this.error.set(error.error?.message || 'Could not load utility bills.');
        }
      },
    });
  }
  private focusCharge(): void {
    if (!this.highlightChargeId || this.focusedCharge === this.highlightChargeId) return;
    this.expanded.set(true);
    setTimeout(() => {
      const element = this.element.nativeElement.querySelector<HTMLElement>(
        '[data-charge-id="' + Number(this.highlightChargeId) + '"]',
      );
      if (element) {
        element.focus();
        element.scrollIntoView({ block: 'nearest' });
        this.focusedCharge = this.highlightChargeId;
      }
    }, 0);
  }
  roomLabel(value: string): string {
    return /^room\b/i.test(value) ? value.replace(/^room\b/i, 'Room') : 'Room ' + value;
  }
  room(): Room | undefined {
    return this.rooms().find((room) => String(room.id) === this.roomId);
  }
  newBillCount(): number {
    return this.charges().filter((charge) => this.activity.isNew('utility_bill', Number(charge.id)))
      .length;
  }
  filteredCharges(): Charge[] {
    if (!this.workspace || this.user.role !== 'owner') return this.charges();
    const query = this.searchFilter.trim().toLowerCase();
    const matchingBills = new Set(
      this.charges()
        .filter(
          (charge) =>
            !query ||
            [charge.tenant_name, charge.room_number, charge.boarding_house_name].some((value) =>
              value?.toLowerCase().includes(query),
            ),
        )
        .map((charge) => charge.bill_id),
    );
    return this.charges().filter(
      (charge) =>
        matchingBills.has(charge.bill_id) &&
        (!this.monthFilter || charge.billing_month === this.monthFilter) &&
        (this.propertyFilter === 'all' || charge.boarding_house_name === this.propertyFilter) &&
        (this.roomFilter === 'all' || charge.room_number === this.roomFilter) &&
        (!this.bookingFilter || Number(charge.booking_id) === Number(this.bookingFilter)) &&
        (this.paymentIdsFilter === null ||
          this.paymentIdsFilter.includes(Number(charge.payment_id))),
    );
  }
  bills(): Charge[] {
    return this.filteredCharges().filter(
      (charge, index, all) => all.findIndex((item) => item.bill_id === charge.bill_id) === index,
    );
  }
  participants(billId: number): Charge[] {
    return this.filteredCharges().filter((charge) => charge.bill_id === billId);
  }
  label(status: string): string {
    return status === 'pending'
      ? 'Awaiting verification'
      : status === 'failed'
        ? 'Receipt declined'
        : status === 'refunded'
          ? 'Refunded'
          : status === 'paid'
            ? 'Paid'
            : 'Unpaid';
  }
  canPay(charge: Charge): boolean {
    return !['pending', 'paid'].includes(charge.payment_status);
  }
  pay(charge: Charge): void {
    this.activity.open('utility_bill', Number(charge.id));
    this.requestedPayment.set({ requestId: Date.now(), utilityChargeId: Number(charge.id) });
  }
  viewReceipt(charge: Charge): void {
    this.activity.open('utility_bill', Number(charge.id));
    if (charge.payment_id)
      this.selectedPayment.set({
        id: charge.payment_id,
        amount: charge.amount,
        payment_for: 'utility',
        payment_status: charge.payment_status,
        created_at: '',
      });
  }
  paymentChanged(message: string): void {
    this.refresh();
    this.changed.emit(message);
  }
  open(): void {
    if (this.busy()) return;
    this.trigger =
      document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
    this.opened.set(true);
    this.reviewing.set(false);
    this.formError.set('');
    this.loading.set(true);
    this.clearPhotos();
    this.electricity = null;
    this.water = null;
    this.roomId = '';
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Manila',
      year: 'numeric',
      month: '2-digit',
    }).formatToParts(new Date());
    this.month =
      parts.find((p) => p.type === 'year')!.value +
      '-' +
      parts.find((p) => p.type === 'month')!.value;
    const version = this.version;
    this.http.get<Room[]>(this.api + '/rooms', { headers: this.headers() }).subscribe({
      next: (rooms) => {
        if (version !== this.version) return;
        this.rooms.set(rooms);
        this.loading.set(false);
        setTimeout(() => document.querySelector<HTMLElement>('.utility-dialog select')?.focus());
      },
      error: (error) => {
        if (version === this.version) {
          this.loading.set(false);
          this.formError.set(error.error?.message || 'Could not load current tenants.');
        }
      },
    });
  }
  close(): void {
    if (this.busy()) return;
    this.opened.set(false);
    this.clearPhotos();
    this.trigger?.focus();
  }
  shares(): { tenant: Tenant; electricity: number; water: number; total: number }[] {
    const tenants = this.room()?.tenants || [],
      count = tenants.length;
    const electric = Math.round(Number(this.electricity) * 100),
      water = Math.round(Number(this.water) * 100);
    if (!count || !Number.isSafeInteger(electric) || !Number.isSafeInteger(water)) return [];
    return tenants.map((tenant, index) => {
      const e = Math.floor(electric / count) + (index < electric % count ? 1 : 0);
      const w =
        Math.floor(water / count) +
        ((index - (electric % count) + count) % count < water % count ? 1 : 0);
      return { tenant, electricity: e / 100, water: w / 100, total: (e + w) / 100 };
    });
  }
  review(): void {
    if (this.preparingPhotos() || this.busy()) return;
    this.formError.set('');
    if (!this.room()?.tenants.length) {
      this.formError.set('Choose a room with current active tenants.');
      return;
    }
    if (
      !/^20\d{2}-(0[1-9]|1[0-2])$/.test(this.month) ||
      [this.electricity, this.water].some(
        (value) => value === null || !/^\d{1,10}(\.\d{1,2})?$/.test(String(value)),
      ) ||
      Number(this.electricity) + Number(this.water) > 9999999999.99 ||
      this.shares().some((share) => share.total <= 0)
    ) {
      this.formError.set(
        'Enter a billing month and non-negative totals with up to two decimal places. The total must cover at least one centavo per tenant.',
      );
      return;
    }
    this.reviewing.set(true);
    setTimeout(() => document.querySelector<HTMLElement>('.utility-issue')?.focus());
  }
  issue(): void {
    const room = this.room();
    if (!room || !this.reviewing() || this.busy() || this.preparingPhotos()) return;
    this.busy.set(true);
    this.formError.set('');
    const version = this.version;
    this.http
      .post(
        this.api,
        {
          ...(Object.values(this.photos()).some(Boolean)
            ? {
                photos: Object.fromEntries(
                  Object.entries(this.photos()).filter(([, value]) => value),
                ),
              }
            : {}),
          roomId: room.id,
          billingMonth: this.month,
          electricity: this.electricity,
          water: this.water,
          expectedTenantIds: room.tenants.map((tenant) => tenant.tenant_id),
        },
        { headers: this.headers() },
      )
      .subscribe({
        next: () => {
          if (version !== this.version) return;
          this.busy.set(false);
          this.close();
          this.refresh();
          this.expanded.set(true);
          this.changed.emit(
            'Utility bill issued. Each active tenant can now see their electricity and water charges.',
          );
        },
        error: (error) => {
          if (version === this.version) {
            this.busy.set(false);
            this.formError.set(error.error?.message || 'Could not issue this bill.');
          }
        },
      });
  }
  @HostListener('document:keydown', ['$event']) onKey(event: KeyboardEvent): void {
    if (!this.opened()) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      this.close();
    }
    if (event.key !== 'Tab') return;
    const dialog = document.querySelector<HTMLElement>('.utility-dialog');
    const controls = [
      ...(dialog?.querySelectorAll<HTMLElement>(
        'button:not(:disabled),input:not(:disabled),select:not(:disabled)',
      ) || []),
    ].filter((element) => element.getClientRects().length);
    const first = controls[0],
      last = controls.at(-1);
    if (
      !dialog?.contains(document.activeElement) ||
      (!event.shiftKey && document.activeElement === last)
    ) {
      event.preventDefault();
      first?.focus();
    } else if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last?.focus();
    }
  }
}
