import { PropertyPhotoEditorComponent } from './property-photo-editor.component';
import { LeaseSettlementComponent } from '../dashboard/leases/lease-settlement.component';
import { Component, ElementRef, inject, input, output, signal, viewChild, OnDestroy } from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { CurrencyPipe, TitleCasePipe } from '@angular/common';
import { firstValueFrom } from 'rxjs';
import { AuthSessionService } from '../../services/auth-session.service';
import { LeaseEditorComponent } from '../dashboard/leases/lease-editor/lease-editor.component';
import { LeaseReactivateComponent } from '../dashboard/leases/lease-reactivate/lease-reactivate.component';
import type { LeaseRecord } from '../dashboard/leases/lease-records';

type Row = Record<string, any>;
type Tool = 'Property information' | 'Monthly collections' | 'Current tenants' | 'Record payment' |
  'Issue utility bill' | 'Receipt details' | 'Edit or renew lease' | 'End lease' | 'Reactivate lease' |
  'Record reservation' | 'Record stay balance';

@Component({
  selector: 'app-management-tools',
  imports: [PropertyPhotoEditorComponent, LeaseSettlementComponent, FormsModule, CurrencyPipe, TitleCasePipe, LeaseEditorComponent, LeaseReactivateComponent],
  templateUrl: './management-tools.component.html',
  styleUrl: './management-tools.component.css',
})
export class ManagementToolsComponent implements OnDestroy {
  readonly propertyId = input.required<number>();
  readonly section = input.required<string>();
  readonly record = input<Row>();
  readonly saved = output<string>();
  readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('panel');
  readonly session = inject(AuthSessionService);
  private readonly http = inject(HttpClient);
  private version = 0;
  readonly loading = signal(false);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly tool = signal<Tool | null>(null);
  readonly propertyPhotos = signal<string[]>([]);
  readonly preparingPhotos = signal(false);
  private originalPhotos: string[] = [];
  private photoRevision = '';
  readonly profileFields = [
    ['name','Property name'], ['address_line','Street address'], ['barangay','Barangay'],
    ['contact_number','Contact number'], ['email','Contact email'], ['description','Description'], ['rules','House rules'],
  ];
  readonly today = new Intl.DateTimeFormat('sv-SE',{ timeZone:'Asia/Manila' }).format(new Date());
  month = this.today.slice(0,7);
  endDate = this.today;
  profile: Record<string,string> = {};
  original: Record<string,string> = {};
  rows: Row[] = [];
  lease?: LeaseRecord;
  selected?: Row;
  amount = 0;
  method = 'cash';
  reference = '';
  decision = '';
  reason = '';
  electricity = 0;
  water = 0;
  confirmed = false;
  get root() { return '/property-team/' + this.propertyId() + '/management/'; }
  get scope() { return '?propertyId=' + this.propertyId(); }
  get total() { return this.rows.reduce((sum,row) => sum + Number(row['amount'] ?? row['total']),0); }
  get photosChanged() {
    const photos = this.propertyPhotos();
    return photos.length !== this.originalPhotos.length || photos.some((url, i) => url !== this.originalPhotos[i]);
  }
  get profileChanges() {
    return Object.fromEntries(Object.entries(this.profile).filter(([key,value]) => value !== this.original[key]));
  }
  get reviewable() {
    return this.rows.length > 0 && this.rows.every(row => row['payment_status'] === 'pending' && !row['payment_provider'])
      && this.rows.some(row => row['proof_image']);
  }
  get writable() {
    switch (this.tool()) {
      case 'Property information': return !this.preparingPhotos() && (this.photosChanged || !!Object.keys(this.profileChanges).length);
      case 'Record payment': return !!this.selected;
      case 'Record stay balance': case 'Record reservation': return this.amount > 0;
      case 'Issue utility bill': return !!this.selected && this.electricity >= 0 && this.water >= 0 && this.electricity + this.water > 0;
      case 'Receipt details': return this.reviewable && (this.decision === 'paid' || (this.decision === 'failed' && this.reason.trim().length >= 5));
      case 'End lease': return !!this.lease && this.endDate >= this.lease.start_date.slice(0, 10) && this.endDate <= this.today;
      default: return false;
    }
  }
  private request<T>(path: string, body?: unknown, method = body ? 'POST' : 'GET') {
    return firstValueFrom(this.http.request<T>(method, 'http://localhost:5000/api' + path, {
      headers: new HttpHeaders({Authorization:'Bearer ' + this.session.token()}), body,
    }));
  }
  ngOnChanges() {
    if (this.tool() && !this.busy()) this.close();
  }
  ngOnDestroy() { this.version++; }
  close() {
    if (this.busy()) return;
    this.version++;
    this.dialog().nativeElement.close();
    this.tool.set(null);
    this.originalPhotos = [];
    this.propertyPhotos.set([]);
    this.preparingPhotos.set(false);
    this.photoRevision = '';
    this.lease = undefined;
    this.rows = [];
  }
  finish(message: string) {
    this.busy.set(false);
    this.close();
    this.saved.emit(message);
  }
  open(tool: Tool) {
    this.tool.set(tool);
    this.month = this.today.slice(0,7);
    this.endDate = this.today;
    this.electricity = this.water = this.amount = 0;
    this.decision = this.reference = this.reason = '';
    this.method = 'cash';
    this.profile = {};
    this.original = {};
    this.dialog().nativeElement.showModal();
    void this.load();
  }
  async load() {
    const version = ++this.version;
    this.confirmed = false;
    this.selected = undefined;
    this.rows = [];
    this.loading.set(true);
    this.error.set('');
    const id = this.record()?.['id'];
    try {
      switch (this.tool()) {
        case 'Monthly collections': case 'Record payment': case 'Current tenants': case 'Issue utility bill': case 'Receipt details': {
          const path = this.tool() === 'Monthly collections' ? 'report?month='+this.month :
            this.tool() === 'Record payment' ? 'bills?month='+this.month :
            this.tool() === 'Receipt details' ? 'payments/'+id : 'occupants';
          const rows = await this.request<Row[]>(this.root + path);
          if (version === this.version) this.rows = rows;
          break;
        }
        case 'Property information': {
          const values = await this.request<Row>(this.root+'property');
          if (version === this.version) {
            this.profile = Object.fromEntries(this.profileFields.map(([key]) => [key, values[key] ?? '']));
            this.original = {...this.profile};
            this.originalPhotos = values['property_images'] ?? [];
            this.photoRevision = values['photoRevision'];
            this.propertyPhotos.set([...this.originalPhotos]);
          }
          break;
        }
        case 'End lease': case 'Edit or renew lease': case 'Reactivate lease': {
          const lease = await this.request<LeaseRecord>('/leases/management/'+id+this.scope);
          if (version === this.version) this.lease = lease;
          break;
        }
        case 'Record reservation': this.amount = Number(this.record()?.['reservation_fee_cents'])/100; break;
        case 'Record stay balance': {
          const data = await this.request<{amount:number}>(this.root+'balance/'+id);
          if (version === this.version) this.amount = data.amount;
          break;
        }
      }
    } catch (error: any) {
      if (version === this.version) this.error.set(error.error?.message || 'Could not load this property. Please try again.');
    } finally { if (version === this.version) this.loading.set(false); }
  }
  async submit() {
    if (this.busy() || !this.confirmed || !this.writable || this.loading()) return;
    this.busy.set(true);
    this.error.set('');
    const id = this.record()?.['id'];
    const tool = this.tool();
    const payment = { paymentMethod:this.method, referenceNumber:this.reference.trim(), receivedConfirmed:true };
    const version = this.version;
    try {
      if (tool === 'Property information') {
        await this.request(this.root+'property', {
          ...this.profileChanges,
          ...(this.photosChanged ? { propertyImages: this.propertyPhotos(), photoRevision: this.photoRevision } : {}),
        }, 'PATCH');
      }
      if (tool === 'End lease') await this.request('/leases/'+id+'/end'+this.scope, {endDate:this.endDate});
      if (tool === 'Issue utility bill') await this.request('/payments/utilities'+this.scope, {
        roomId:this.selected!['id'], billingMonth:this.month, electricity:this.electricity, water:this.water,
        expectedTenantIds:this.selected!['tenants'].map((tenant: Row) => tenant['tenant_id']),
      });
      if (tool === 'Record payment') {
        const bill = this.selected!;
        await this.request('/payments/record'+this.scope, { ...payment, amount:Number(bill['amount']).toFixed(2),
          bookingId:bill['booking_id'], rentMonth:this.month, utilityChargeId:bill['utility_charge_id'],
          paymentFor:bill['utility_charge_id'] ? 'utility' : 'rent' });
      }
      if (tool === 'Record reservation' || tool === 'Record stay balance') {
        const kind = tool === 'Record reservation' ? 'reservation' : 'transient/balance';
        await this.request('/bookings/'+id+'/'+kind+'/record'+this.scope,{ ...payment, amount:this.amount, confirmAction:true });
      }
      if (tool === 'Receipt details') {
        const item = this.rows[0];
        const kind = item['payment_for'] === 'reservation' ? 'reservation' : item['payment_for'] === 'transient_balance' ? 'transient/balance' : '';
        if (kind) await this.request('/bookings/'+item['booking_id']+'/'+kind+'/review'+this.scope, {
          paymentId:id, confirmAction:true, action:this.decision === 'paid' ? 'approve' : 'decline',
          receivedConfirmed:this.decision === 'paid', note:this.reason,
        });
        else await this.request(this.root+'payments/'+id+'/review',{decision:this.decision, confirmed:true, reason:this.reason});
      }
      if (version === this.version) this.finish(tool === 'Receipt details' ? 'Receipt decision saved.' :
        tool === 'End lease' ? 'Lease ended.' : tool === 'Property information' ? 'Property updated.' :
        tool === 'Issue utility bill' ? 'Utility bill issued.' : 'Payment recorded.');
    } catch (error: any) {
      this.error.set(error.error?.message || 'Could not save. Refresh the record and try again.');
      this.confirmed = false;
    } finally { this.busy.set(false); }
  }
}

