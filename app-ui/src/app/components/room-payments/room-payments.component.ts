import { CommonModule } from '@angular/common';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Component, EventEmitter, HostListener, Input, OnChanges, OnDestroy, Output, SimpleChanges, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { User } from '../../models';
import { EditorConfirmationComponent } from '../dashboard/shared/editor-confirmation/editor-confirmation.component';

export interface PaymentRecord {
  id: number | string; booking_id?: number | string; amount: number | string;
  payment_for: string; payment_method?: string; payment_status: string; created_at: string;
  paid_at?: string; rent_month?: string; reference_number?: string;
  room_number?: string; boarding_house_name?: string; booking_reference?: string;
  tenant_name?: string; tenant_email?: string; submitted_by_role?: string | null;
  proof_image?: string; gcash_account_name?: string; gcash_number?: string;
  review_note?: string; reviewed_at?: string;
  payment_provider?: string; provider_session_id?: string; provider_payment_id?: string;
  gateway_livemode?: boolean | null; gateway_attempt_id?: string;
  approved_at?: string;
}
export interface RentPaymentRequest { requestId: number; bookingId: number; rentMonth: string; }
interface PaymentOption {
  booking_id: number; booking_reference: string; room_number: string; boarding_house_name: string;
  monthly_rate: number | string; gcash_account_name?: string; gcash_number?: string;
  start_month: string; end_month?: string;
  gateway_ready?: boolean; gateway_test_mode?: boolean;
}
interface ReceivingAccount { id: number; name: string; gcash_account_name?: string; gcash_number?: string; gateway_ready?: boolean; gateway_test_mode?: boolean; }
interface GatewayResult { attemptId: string; paymentId: number; paymentStatus: string; checkoutUrl?: string | null; testMode: boolean; }
interface MerchantConnection {
  ownerId: number; connected: boolean; saved: boolean; source?: string | null; mode?: 'live' | 'test' | null;
  canConfigure: boolean; setupMessage?: string | null; verifiedAt?: string | null; liveAllowed: boolean;
  invitationStatus?: string | null; activationStatus?: string | null; linkedAccountId?: string | null;
  gcashEnabled?: boolean; active?: boolean; signupUrl?: string | null;
}
interface PlatformOwner { id: number; name: string; email: string; connection: MerchantConnection; }
interface PlatformConnections { configured: boolean; live: boolean; webhookUrl?: string | null; owners: PlatformOwner[]; }

@Component({
  selector: 'app-room-payments', imports: [CommonModule, FormsModule, EditorConfirmationComponent],
  templateUrl: './room-payments.component.html', styleUrl: './room-payments.component.css',
})
export class RoomPaymentsComponent implements OnChanges, OnDestroy {
  @Input({ required: true }) user!: User;
  @Input({ required: true }) token = '';
  @Input() record: PaymentRecord | null = null;
  @Input() requestedPayment: RentPaymentRequest | null = null;
  @Output() recordClosed = new EventEmitter<void>();
  @Output() changed = new EventEmitter<string>();
  @Output() paymentRequestClosed = new EventEmitter<void>();
  private readonly http = inject(HttpClient);
  private readonly api = 'http://localhost:5000/api/payments';
  readonly mode = signal<'pay' | 'settings' | 'merchant' | 'details' | null>(null);
  readonly loading = signal(false);
  readonly busy = signal(false);
  readonly reading = signal(false);
  readonly error = signal('');
  readonly copied = signal(false);
  readonly discarding = signal(false);
  private nextPropertyId: string | null = null;
  readonly options = signal<PaymentOption[]>([]);
  readonly accounts = signal<ReceivingAccount[]>([]);
  readonly details = signal<PaymentRecord | null>(null);
  readonly proof = signal('');
  readonly proofName = signal('');
  readonly confirming = signal(false);
  readonly reviewAction = signal<'paid' | 'failed' | null>(null);
  readonly manualTransfer = signal(true);
  readonly merchant = signal<MerchantConnection | null>(null);
  readonly merchantAction = signal<'connect' | 'disconnect' | 'refresh' | null>(null);
  merchantPassword = ''; merchantOwnershipConfirmed = false;
  readonly platformOwners = signal<PlatformOwner[]>([]);
  readonly platformStatus = signal<PlatformConnections | null>(null);
  platformOwnerId = ''; recoveryInvitationId = '';
  monthlyPaymentApproved = false;
  receiptReceivedConfirmed = false;
  bookingId = ''; rentMonth = ''; referenceNumber = ''; transferConfirmed = false;
  propertyId = ''; accountName = ''; accountNumber = ''; reviewNote = '';
  private version = 0;
  private readerVersion = 0;
  private focusTimer?: ReturnType<typeof setTimeout>;
  private trigger?: HTMLElement;

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['token'] || changes['user']) {
      this.version++; this.readerVersion++; this.mode.set(null); this.busy.set(false); this.reading.set(false);
      this.discarding.set(false); this.nextPropertyId = null;
      this.details.set(null); this.proof.set(''); this.options.set([]); this.accounts.set([]);
      this.clearMerchantSecrets(); this.merchant.set(null); this.platformOwners.set([]); this.platformStatus.set(null);
    }
    if (changes['record'] && this.record) this.openDetails(this.record);
    else if (changes['record'] && this.mode() === 'details' && !this.record) this.close();
    if (changes['requestedPayment'] && this.requestedPayment && this.user.role === 'tenant') this.openPay(this.requestedPayment);
    if ((changes['token'] || changes['user']) && this.token && this.user.role === 'tenant') {
      const url = new URL(window.location.href), attempt = url.searchParams.get('checkout');
      if (attempt && /^[a-f0-9-]{36}$/i.test(attempt)) {
        url.searchParams.delete('checkout'); url.searchParams.delete('gateway_return');
        window.history.replaceState(window.history.state, '', url);
        this.checkGateway(attempt);
      }
    }
  }
  ngOnDestroy(): void { this.version++; this.readerVersion++; this.clearMerchantSecrets(); if (this.focusTimer) clearTimeout(this.focusTimer); }
  private headers(): HttpHeaders { return new HttpHeaders({ Authorization: `Bearer ${this.token}` }); }
  private start(mode: 'pay' | 'settings' | 'merchant' | 'details'): number {
    this.trigger = document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
    this.mode.set(mode); this.loading.set(true); this.error.set(''); this.confirming.set(false);
    this.discarding.set(false); this.nextPropertyId = null;
    this.reviewAction.set(null); this.copied.set(false); this.focus('.payment-modal-close');
    this.merchantAction.set(null);
    this.monthlyPaymentApproved = false;
    this.receiptReceivedConfirmed = false;
    return ++this.version;
  }
  private focus(selector: string): void {
    if (this.focusTimer) clearTimeout(this.focusTimer);
    this.focusTimer = setTimeout(() => document.querySelector<HTMLElement>(selector)?.focus(), 0);
  }
  close(discard = false): void {
    if (this.busy()) return;
    if (!discard && this.editChanges().length) { this.nextPropertyId = null; this.discarding.set(true); return; }
    this.discarding.set(false); this.nextPropertyId = null;
    const wasDetails = this.mode() === 'details';
    const wasRequestedPayment = this.mode() === 'pay' && !!this.requestedPayment;
    this.version++; this.readerVersion++; this.mode.set(null); this.reading.set(false);
    if (this.focusTimer) clearTimeout(this.focusTimer);
    this.proof.set(''); this.proofName.set('');
    this.clearMerchantSecrets();
    if (this.trigger?.isConnected) this.trigger.focus();
    if (wasDetails) this.recordClosed.emit();
    if (wasRequestedPayment) this.paymentRequestClosed.emit();
  }
  private clearMerchantSecrets(): void { this.merchantPassword = ''; this.merchantOwnershipConfirmed = false; this.recoveryInvitationId = ''; }
  private mobileNumber(value: string): string { return value.replace(/[\s-]/g, '').replace(/^\+?63/, '0'); }
  editChanges(): string[] {
    if (this.loading()) return [];
    if (this.mode() === 'merchant') return this.merchantPassword || this.merchantOwnershipConfirmed || this.recoveryInvitationId ? ['Payment connection approval'] : [];
    if (this.mode() !== 'settings') return [];
    const account = this.receivingAccount();
    if (!account) return [];
    return [
      ['Account name',this.accountName.trim(),(account.gcash_account_name || '').trim()],
      ['Mobile number',this.mobileNumber(this.accountNumber),this.mobileNumber(account.gcash_number || '')],
    ].filter(([,value,original]) => value !== original).map(([label]) => label);
  }
  keepEditing(): void { this.discarding.set(false); this.nextPropertyId = null; this.focus('.payment-modal-close'); }
  discardEdits(): void {
    if (this.busy()) return;
    const next = this.nextPropertyId;
    if (next !== null) { this.keepEditing(); this.propertyId = next; this.onPropertyChange(); }
    else this.close(true);
  }
  requestPropertyChange(id: string): void {
    if (this.busy() || this.confirming() || String(id) === this.propertyId) return;
    if (this.editChanges().length) { this.nextPropertyId = String(id); this.discarding.set(true); }
    else { this.propertyId = String(id); this.onPropertyChange(); }
  }
  @HostListener('window:beforeunload', ['$event'])
  protectEditDraft(event: BeforeUnloadEvent): void { if (this.editChanges().length) { event.preventDefault(); event.returnValue = ''; } }
  openMerchant(): void {
    if (!['owner','admin'].includes(this.user.role) || this.busy()) return;
    const version = this.start('merchant'); this.clearMerchantSecrets(); this.merchant.set(null); this.platformOwners.set([]); this.platformStatus.set(null);
    if (this.user.role === 'admin') {
      this.http.get<PlatformConnections>(`${this.api}/merchant-connection/owners`,{headers:this.headers()}).subscribe({
        next: result => { if(version===this.version) { this.platformStatus.set(result); this.platformOwners.set(result.owners); this.platformOwnerId=String(result.owners[0]?.id ?? ''); this.onPlatformOwnerChange(); this.loading.set(false); } },
        error: error => { if(version===this.version) { this.loading.set(false); this.error.set(error.error?.message ?? 'Could not load linked owners.'); } },
      });
      return;
    }
    this.http.get<MerchantConnection>(`${this.api}/merchant-connection`,{ headers:this.headers() }).subscribe({
      next: result => { if (version === this.version) { this.merchant.set(result); this.loading.set(false); } },
      error: error => { if (version === this.version) { this.loading.set(false); this.error.set(error.error?.message ?? 'Could not load your payment connection.'); } },
    });
  }
  onPlatformOwnerChange(): void { this.merchant.set(this.platformOwners().find(owner => String(owner.id)===this.platformOwnerId)?.connection ?? null); }
  selectedPlatformOwner(): PlatformOwner | undefined { return this.platformOwners().find(owner => String(owner.id)===this.platformOwnerId); }
  onboardingUrl(): string | null {
    try {
      const url = new URL(this.merchant()?.signupUrl || '');
      return url.protocol==='https:' && url.hostname==='dashboard.paymongo.com' && !url.port && !url.username && !url.password && !url.hash && url.pathname==='/signup' ? url.href : null;
    } catch { return null; }
  }
  async copyWebhook(): Promise<void> {
    const url = this.user.role==='admin' ? this.platformStatus()?.webhookUrl : this.onboardingUrl(); if (!url) return;
    try { await navigator.clipboard.writeText(url); this.copied.set(true); }
    catch { this.error.set('Copy the displayed link manually.'); }
  }
  requestMerchantConnect(): void {
    if (this.busy() || !this.merchant()?.canConfigure) return;
    if (!this.merchantPassword || !this.merchantOwnershipConfirmed) { this.error.set('Enter your current KALIrent password and confirm the payment connection invitation.'); return; }
    this.error.set(''); this.merchantAction.set('connect'); this.confirming.set(true); this.focus('.payment-confirm-cancel');
  }
  requestMerchantDisconnect(): void {
    if (this.user.role!=='owner' || this.busy() || !this.merchant()?.active) return;
    if (!this.merchantPassword) { this.error.set('Enter your current KALIrent password to disable online payments.'); return; }
    this.error.set(''); this.merchantAction.set('disconnect'); this.confirming.set(true); this.focus('.payment-confirm-cancel');
  }
  refreshMerchant(): void {
    if (this.busy() || !this.merchant()?.saved) return;
    if (this.user.role==='admin') {
      if (!this.merchantPassword) { this.error.set('Enter your current KALIrent password to verify this owner connection.'); return; }
      if (this.recoveryInvitationId && !/^lr_[A-Za-z0-9]{6,100}$/.test(this.recoveryInvitationId.trim())) { this.error.set('Enter a valid PayMongo invitation ID.'); return; }
      this.merchantAction.set('refresh'); this.confirming.set(true); this.focus('.payment-confirm-cancel'); return;
    }
    const version=this.version; this.busy.set(true); this.error.set('');
    this.http.post<MerchantConnection>(`${this.api}/merchant-connection/refresh`,{}, {headers:this.headers()}).subscribe({
      next: result=>{if(version===this.version){this.busy.set(false);this.merchant.set(result);}},
      error:error=>{if(version===this.version){this.busy.set(false);this.error.set(error.error?.message ?? 'Could not verify your connection.');}},
    });
  }
  saveMerchant(): void {
    const action = this.merchantAction();
    if (this.busy() || !this.confirming() || !action || this.mode() !== 'merchant') return;
    const version = this.version, password=this.merchantPassword;
    const body = { password,consent:this.merchantOwnershipConfirmed,...(this.recoveryInvitationId ? {invitationId:this.recoveryInvitationId.trim()} : {}) };
    const admin = this.user.role==='admin';
    if (admin && !this.selectedPlatformOwner()) return;
    const suffix = admin ? '/owners/'+encodeURIComponent(this.platformOwnerId)+'/'+(action==='refresh' ? 'refresh' : 'invite') : action==='connect' && this.merchant()?.saved && !this.merchant()?.active ? '/enable' : '';
    this.busy.set(true); this.error.set(''); this.clearMerchantSecrets();
    const url = this.api+'/merchant-connection'+suffix;
    const request = action === 'disconnect' ? this.http.delete<MerchantConnection>(url,{ headers:this.headers(),body:{ password } }) : this.http.post<MerchantConnection>(url,body,{headers:this.headers()});
    request.subscribe({
      next: result => { if (version === this.version) { this.busy.set(false); this.merchant.set(result); this.confirming.set(false);this.merchantAction.set(null);this.platformOwners.update(owners=>owners.map(owner=>String(owner.id)===this.platformOwnerId ? {...owner,connection:result} : owner)); this.changed.emit(action==='disconnect' ? 'Online payments disabled. Payment history is preserved.' : result.connected ? 'Linked owner verified. GCash rent checkout is ready.' : 'Payment connection updated. Complete PayMongo onboarding and GCash activation before accepting rent.'); } },
      error: error => { if (version === this.version) { this.busy.set(false); this.confirming.set(false); this.merchantAction.set(null); this.error.set(error.error?.message ?? 'Could not update your linked payment connection. No charge was created.'); } },
    });
  }
  openPay(request?: RentPaymentRequest): void {
    if (this.user.role !== 'tenant' || this.busy()) return;
    const version = this.start('pay');
    this.options.set([]); this.proof.set(''); this.proofName.set(''); this.referenceNumber = ''; this.transferConfirmed = false;
    this.http.get<PaymentOption[]>(`${this.api}/options`, { headers: this.headers() }).subscribe({
      next: options => {
        if (version !== this.version) return;
        this.options.set(options);
        const room = request ? options.find(option => Number(option.booking_id) === request.bookingId) : options[0];
        this.bookingId = String(room?.booking_id ?? ''); this.onRoomChange(); this.loading.set(false);
        if (request && !room) { this.error.set('This room is no longer eligible for payment. Review your lease before paying.'); return; }
        if (request && room) {
          if (/^\d{4}-(0[1-9]|1[0-2])$/.test(request.rentMonth) && request.rentMonth >= room.start_month && (!room.end_month || request.rentMonth <= room.end_month)) this.rentMonth = request.rentMonth;
          else { this.rentMonth = ''; this.error.set('The requested rent month is no longer within this lease. Choose a valid month before approving.'); }
        }
      },
      error: error => { if (version === this.version) { this.loading.set(false); this.error.set(error.error?.message ?? 'Could not load your rooms. Please try again.'); } },
    });
  }
  option(): PaymentOption | undefined { return this.options().find(option => String(option.booking_id) === this.bookingId); }
  accountReady(): boolean { return !!this.option()?.gcash_account_name && !!this.option()?.gcash_number; }
  gatewayReady(): boolean { return !!this.option()?.gateway_ready; }
  receivingAccount(): ReceivingAccount | undefined { return this.accounts().find(account => String(account.id) === this.propertyId); }
  statusLabel(payment: PaymentRecord): string {
    const status = payment.payment_provider && payment.payment_status === 'pending' ? 'Awaiting GCash payment' : payment.payment_provider && payment.payment_status === 'failed' ? 'Checkout expired' : payment.payment_status === 'pending' ? 'Pending verification' : payment.payment_status === 'failed' && payment.rent_month ? 'Declined' : payment.payment_status.charAt(0).toUpperCase() + payment.payment_status.slice(1);
    return payment.gateway_livemode === false ? `TEST · ${status}` : status;
  }
  showManualTransfer(): void { if (this.busy()) return; this.manualTransfer.set(true); this.confirming.set(false); this.error.set(''); }
  requestCheckout(): void {
    const room = this.option();
    if (this.busy() || !room?.gateway_ready) return;
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(this.rentMonth) || this.rentMonth < room.start_month || (room.end_month && this.rentMonth > room.end_month)) { this.error.set('Choose a rent month within your lease dates.'); return; }
    this.manualTransfer.set(false); this.confirming.set(true); this.error.set(''); this.focus('.payment-confirm-cancel');
    this.monthlyPaymentApproved = false;
  }
  checkout(): void {
    const room = this.option();
    if (this.busy() || !this.confirming() || !this.monthlyPaymentApproved || this.manualTransfer() || !room?.gateway_ready) return;
    const version = this.version; this.busy.set(true); this.error.set('');
    this.http.post<GatewayResult>(`${this.api}/gateway/checkout`, { bookingId: Number(room.booking_id), rentMonth: this.rentMonth,approvalConfirmed:true }, { headers: this.headers() }).subscribe({
      next: result => {
        if (version !== this.version) return;
        this.busy.set(false);
        if (result.paymentStatus !== 'pending') { this.close(); this.changed.emit(this.gatewayMessage(result)); return; }
        try {
          const url = new URL(result.checkoutUrl || '');
          if (url.protocol !== 'https:' || url.hostname !== 'checkout.paymongo.com' || url.username || url.password || url.port) throw new Error();
          this.busy.set(true);
          this.navigateToCheckout(url.href);
        } catch { this.busy.set(false); this.error.set('Checkout is still being prepared. Retry the same room and month; do not make a second payment.'); }
      },
      error: error => { if (version === this.version) { this.busy.set(false); this.error.set(error.error?.message ?? 'Could not start checkout. Retry this same room and month safely.'); } },
    });
  }
  navigateToCheckout(url: string): void { window.location.assign(url); }
  private gatewayMessage(result: GatewayResult): string {
    const message = result.paymentStatus === 'paid' ? 'GCash payment automatically verified. Your payment records are updated.' : result.paymentStatus === 'failed' ? 'The provider confirmed checkout expired without payment. You can start a new checkout.' : 'GCash payment is not confirmed yet. Check the payment record shortly; do not make another transfer.';
    return result.testMode ? `TEST MODE — no real rent received. ${message}` : message;
  }
  checkGateway(attemptId = this.details()?.gateway_attempt_id): void {
    if (!attemptId || this.busy() || (this.user.role !== 'tenant' && !(this.user.role === 'owner' && this.canCheckGateway() && attemptId === this.details()?.gateway_attempt_id))) return;
    const version = this.mode() ? this.version : this.start('details');
    this.busy.set(true); this.error.set('');
    this.http.get<GatewayResult>(`${this.api}/gateway/${attemptId}`, { headers: this.headers() }).subscribe({
      next: result => { if (version === this.version) { this.loading.set(false); this.busy.set(false); this.close(); this.changed.emit(this.gatewayMessage(result)); } },
      error: error => { if (version === this.version) { this.loading.set(false); this.busy.set(false); this.error.set(error.error?.message ?? 'Could not confirm payment. Check again shortly; do not pay twice.'); } },
    });
  }
  onRoomChange(): void {
    const option = this.option();
    this.manualTransfer.set(!option?.gateway_ready);
    const month = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date()).slice(0, 7);
    this.rentMonth = option ? month < option.start_month ? option.start_month : option.end_month && month > option.end_month ? option.end_month : month : '';
    this.readerVersion++; this.reading.set(false); this.proof.set(''); this.proofName.set('');
    this.referenceNumber = ''; this.transferConfirmed = false; this.confirming.set(false); this.copied.set(false);
  }
  selectProof(event: Event): void {
    const input = event.target as HTMLInputElement; const file = input.files?.[0]; input.value = '';
    if (!file || this.busy() || this.confirming()) return;
    if (!['image/jpeg','image/png','image/webp'].includes(file.type) || !file.size || file.size > 5 * 1024 * 1024) { this.error.set('Choose a JPG, PNG, or WebP receipt up to 5 MB.'); return; }
    const version = ++this.readerVersion; this.reading.set(true); this.error.set('');
    const reader = new FileReader();
    reader.onload = () => {
      if (version !== this.readerVersion || this.mode() !== 'pay') return;
      this.proof.set(String(reader.result)); this.proofName.set(file.name); this.reading.set(false);
    };
    reader.onerror = () => { if (version === this.readerVersion) { this.reading.set(false); this.error.set('Could not read the receipt. Please choose it again.'); } };
    reader.readAsDataURL(file);
  }
  removeProof(): void { if (this.busy() || this.confirming()) return; this.readerVersion++; this.reading.set(false); this.proof.set(''); this.proofName.set(''); }
  async copyNumber(): Promise<void> {
    if (!this.option()?.gcash_number) return;
    try { await navigator.clipboard.writeText(this.option()!.gcash_number!); this.copied.set(true); }
    catch { this.error.set('Copy the receiving number shown below manually.'); }
  }
  requestSubmit(): void {
    const option = this.option(); this.error.set('');
    if (this.busy() || this.reading()) return;
    if (!this.manualTransfer()) return;
    if (!option || !this.accountReady()) { this.error.set('Select a room with a configured GCash receiving account.'); return; }
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(this.rentMonth) || this.rentMonth < option.start_month || (option.end_month && this.rentMonth > option.end_month)) { this.error.set('Choose a rent month within your lease dates.'); return; }
    if (!/^[A-Z0-9]{6,100}$/i.test(this.referenceNumber.replace(/[\s-]/g, ''))) { this.error.set('Enter the transfer reference from your GCash receipt.'); return; }
    if (!this.proof()) { this.error.set('Upload the GCash receipt before submitting.'); return; }
    this.confirming.set(true); this.transferConfirmed = false; this.focus('.payment-confirm-cancel');
  }
  submit(): void {
    const option = this.option();
    if (this.busy() || !this.confirming() || !this.transferConfirmed || !option || !this.proof()) return;
    const version = this.version; this.busy.set(true); this.error.set(''); this.focus('.payment-flow-modal');
    this.http.post<PaymentRecord>(this.api, { bookingId: Number(option.booking_id), amount: Number(option.monthly_rate), paymentFor: 'rent', paymentMethod: 'gcash', rentMonth: this.rentMonth, referenceNumber: this.referenceNumber, proofImage: this.proof(), gcashAccountName: option.gcash_account_name, gcashNumber: option.gcash_number }, { headers: this.headers() }).subscribe({
      next: () => { if (version === this.version) { this.busy.set(false); this.close(); this.changed.emit('GCash payment submitted. It is pending owner verification.'); } },
      error: error => { if (version === this.version) { this.busy.set(false); this.error.set(error.error?.message ?? 'Could not submit your payment. Please try again.'); this.focus('.payment-confirm-cancel'); } },
    });
  }
  openSettings(): void {
    if (!['owner','admin'].includes(this.user.role) || this.busy()) return;
    const version = this.start('settings'); this.accounts.set([]);
    this.http.get<ReceivingAccount[]>(`${this.api}/settings`, { headers: this.headers() }).subscribe({
      next: accounts => { if (version === this.version) { this.accounts.set(accounts); this.propertyId = String(accounts[0]?.id ?? ''); this.onPropertyChange(); this.loading.set(false); } },
      error: error => { if (version === this.version) { this.loading.set(false); this.error.set(error.error?.message ?? 'Could not load receiving accounts.'); } },
    });
  }
  onPropertyChange(): void {
    const account = this.accounts().find(account => String(account.id) === this.propertyId);
    this.accountName = account?.gcash_account_name ?? ''; this.accountNumber = account?.gcash_number ?? ''; this.confirming.set(false);
  }
  requestSettingsSave(): void {
    if (this.busy() || !this.editChanges().length || this.mode() !== 'settings') return;
    const number = this.mobileNumber(this.accountNumber);
    if (!this.propertyId || this.accountName.trim().length < 2 || this.accountName.trim().length > 120 || !/^09\d{9}$/.test(number)) { this.error.set('Enter the registered GCash account name and a valid Philippine mobile number.'); return; }
    this.error.set(''); this.accountNumber = number; this.confirming.set(true); this.focus('.payment-confirm-cancel');
  }
  saveSettings(): void {
    if (this.busy() || !this.confirming() || !this.editChanges().length || this.mode() !== 'settings') return;
    const version = this.version; this.busy.set(true); this.error.set('');
    this.http.put<ReceivingAccount>(`${this.api}/settings/${this.propertyId}`, { accountName: this.accountName.trim(), accountNumber: this.accountNumber }, { headers: this.headers() }).subscribe({
      next: account => { if (version === this.version) { this.busy.set(false); this.close(true); this.changed.emit(`GCash receiving account saved for ${account.name}.`); } },
      error: error => { if (version === this.version) { this.busy.set(false); this.error.set(error.error?.message ?? 'Could not save the receiving account.'); } },
    });
  }
  openDetails(record: PaymentRecord): void {
    if (this.busy()) return;
    const version = this.start('details'); this.details.set(null);
    this.http.get<PaymentRecord>(`${this.api}/${record.id}`, { headers: this.headers() }).subscribe({
      next: details => { if (version === this.version) { this.details.set(details); this.loading.set(false); } },
      error: error => { if (version === this.version) { this.loading.set(false); this.error.set(error.error?.message ?? 'Could not load this payment.'); } },
    });
  }
  canReview(): boolean { const record = this.details(); return ['owner','admin'].includes(this.user.role) && !!record?.rent_month && !record.payment_provider && record.submitted_by_role === 'tenant' && record.payment_status === 'pending'; }
  canCheckGateway(): boolean { const record = this.details(); return ['tenant','owner'].includes(this.user.role) && !!record?.payment_provider && !!record.gateway_attempt_id && record.payment_status === 'pending'; }
  requestReview(status: 'paid' | 'failed'): void { if (!this.canReview() || this.busy()) return; this.receiptReceivedConfirmed = false; this.reviewNote = ''; this.error.set(''); this.reviewAction.set(status); this.focus('.payment-confirm-cancel'); }
  review(): void {
    const record = this.details(), status = this.reviewAction();
    if (!record || !status || !this.canReview() || this.busy()) return;
    if (status === 'paid' && !this.receiptReceivedConfirmed) { this.error.set('Confirm that you checked your transaction history and actually received this payment.'); return; }
    if (status === 'failed' && !this.reviewNote.trim()) { this.error.set('Explain why the submission was declined so the tenant can correct it.'); return; }
    const version = this.version; this.busy.set(true); this.error.set('');
    this.http.put(`${this.api}/${record.id}`, { paymentStatus: status, reviewNote: this.reviewNote.trim(),...(status === 'paid' ? { receiptConfirmed:true } : {}) }, { headers: this.headers() }).subscribe({
      next: () => { if (version === this.version) { this.busy.set(false); this.close(); this.changed.emit(status === 'paid' ? 'Payment verified and marked paid.' : 'Payment declined. The tenant can view your reason and resubmit.'); } },
      error: error => { if (version === this.version) { this.busy.set(false); this.error.set(error.error?.message ?? 'Could not review the payment.'); } },
    });
  }
  cancelConfirmation(): void { if (this.busy()) return; this.confirming.set(false); this.monthlyPaymentApproved = false; this.receiptReceivedConfirmed = false; this.reviewAction.set(null); this.merchantAction.set(null); this.error.set(''); this.focus('.payment-modal-close'); }
  @HostListener('document:keydown', ['$event'])
  onModalKeydown(event: KeyboardEvent): void {
    if (!this.mode()) return;
    if (event.key === 'Escape') { event.preventDefault(); if (this.confirming() || this.reviewAction()) this.cancelConfirmation(); else this.close(); return; }
    if (event.key !== 'Tab') return;
    const modal = document.querySelector<HTMLElement>('.payment-flow-modal');
    const controls = [...(modal?.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),textarea:not(:disabled),select:not(:disabled)') ?? [])].filter(control => control.getClientRects().length);
    const first = controls[0], last = controls.at(-1);
    if (!first || !last) { event.preventDefault(); modal?.focus(); }
    else if (!modal?.contains(document.activeElement) || (!event.shiftKey && document.activeElement === last)) { event.preventDefault(); first.focus(); }
    else if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
  }
}
