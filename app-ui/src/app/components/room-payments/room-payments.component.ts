import { StepUpComponent } from '../shared/step-up/step-up.component';
import { LoadingSkeletonComponent } from '../shared/loading-skeleton/loading-skeleton.component';
import {ReceivingDetails, ReceivingMethod, receivingMethods, preferredReceivingMethod, receivingMethodLabel} from '../../services/receiving-accounts';
import {ReceivingInstructionsComponent} from '../shared/receiving-instructions/receiving-instructions.component';
import { UtilityBillReceiptsComponent } from '../utility-bills/utility-bill-receipts.component';
import { photoDataUrl, photoSelectionError, photoPreparationError } from '../../services/photo-preparation';
import { PaymentRefundFormComponent } from './payment-refund-form.component';
import {ReservationPaymentComponent} from '../shared/reservation-payment/reservation-payment.component';
import { sessionInputChanges, sameCredentials } from '../../services/session-identity';
import { OwnerRecordPaymentComponent } from './owner-record-payment.component';
import { ProfileAvatarComponent } from '../shared/profile-avatar/profile-avatar.component';
import { PaymentAcknowledgmentComponent } from './payment-acknowledgment.component';
import { ActionConfirmationComponent } from '../dashboard/shared/action-confirmation/action-confirmation.component';
import { CommonModule } from '@angular/common';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Component, EventEmitter, HostListener, Input, OnChanges, OnDestroy, Output, SimpleChanges, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { PaymentReviewConfirmationComponent } from './payment-review-confirmation.component';
import { RoomPhotosComponent } from '../dashboard/shared/room-photos/room-photos.component';
import { User } from '../../models';
import { EditorConfirmationComponent } from '../dashboard/shared/editor-confirmation/editor-confirmation.component';

import {MonthlyPaymentRequest,MonthlyInvoice,requestedInvoice} from '../monthly-bills/monthly-bill';
export interface PaymentRecord extends ReceivingDetails {
  public_reference?: string;
  receipt_group_id?:string|null; allocations?:PaymentRecord[];
  tenant_profile_image?: string | null;
  owner_profile_image?: string | null;
  utility_charge_id?:number|string;
  utility_charge?:{electricity_cents:number|string;water_cents:number|string;tenant_count:number};
  id: number | string; booking_id?: number | string; amount: number | string;
  payment_for: string; payment_method?: string; payment_status: string; created_at: string;
  paid_at?: string; rent_month?: string | null; reference_number?: string;
  room_number?: string; boarding_house_name?: string; booking_reference?: string;
  tenant_name?: string; tenant_email?: string; submitted_by_role?: string | null;
  proof_image?: string; 
  review_note?: string; reviewed_at?: string;
  payment_provider?: string; provider_session_id?: string; provider_payment_id?: string;
  gateway_livemode?: boolean | null; gateway_attempt_id?: string;
  approved_at?: string;
  history?: {id:number;action:string;from_status?:string;to_status:string;note?:string;created_at:string;actor_name?:string}[];
}
export interface DepositPaymentRequest {requestId:number;bookingId:number;}
export interface UtilityPaymentRequest { requestId:number; utilityChargeId:number; }
export interface RentPaymentRequest { requestId: number; bookingId: number; rentMonth: string; }
interface PaymentOption extends ReceivingDetails {
 reservation_credit_cents?:number;reservation_credit_month?:string;
  booking_id: number; booking_reference: string; room_number: string; boarding_house_name: string;
  monthly_rate: number | string; 
  start_month: string; end_month?: string;
}
interface ReceivingAccount extends ReceivingDetails { id: number; name: string;  }
@Component({
  selector: 'app-room-payments', imports: [StepUpComponent, LoadingSkeletonComponent, ReceivingInstructionsComponent,UtilityBillReceiptsComponent,PaymentRefundFormComponent,ActionConfirmationComponent,PaymentAcknowledgmentComponent,ReservationPaymentComponent,OwnerRecordPaymentComponent, ProfileAvatarComponent,CommonModule, FormsModule, EditorConfirmationComponent, RoomPhotosComponent, PaymentReviewConfirmationComponent],
  templateUrl: './room-payments.component.html', styleUrls: ['./receiving-accounts.css','./payment-details.css', './payment-history.css','./room-payments.component.css','./tenant-payment-details-theme.css','./owner-payment-details-theme.css'],
})
export class RoomPaymentsComponent implements OnChanges, OnDestroy {
  @Input({ required: true }) user!: User;
  @Input({ required: true }) token = '';
  @Input() compactToolbar = false;
  @Input() hideToolbar=false;
  @Input() requestedMonthly:MonthlyPaymentRequest|null=null;
  readonly monthlyInvoice=signal<MonthlyInvoice|null>(null);
  @Input() requestedDeposit:DepositPaymentRequest|null=null;
  readonly depositBooking=signal<number|null>(null);
  @Input() requestedUtility:UtilityPaymentRequest|null=null;
  readonly utilityCharge=signal<{id:number;billing_month:string;electricity_cents:number|string;water_cents:number|string}|null>(null);
  @Input() record: PaymentRecord | null = null;
  @Input() requestedPayment: RentPaymentRequest | null = null;
  @Output() recordClosed = new EventEmitter<void>();
  @Output() changed = new EventEmitter<string>();
  @Output() reviewed = new EventEmitter<string>();
  @Output() paymentRequestClosed = new EventEmitter<void>();
  private readonly http = inject(HttpClient);
  private readonly api = 'http://localhost:5000/api/payments';
  readonly mode = signal<'pay' | 'settings' | 'details' | null>(null);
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
  readonly refundConfirmation=signal(false);
  readonly refunding=signal(false);refundReason='';refundConfirmed=false;
  paymentMethod: 'gcash' | 'bank_transfer' | 'cash' = 'gcash';
  receiptReceivedConfirmed = false;
  bookingId = ''; rentMonth = ''; referenceNumber = '';
  propertyId = ''; accountName = ''; accountNumber = ''; reviewNote = '';
  bankName='';bankAccountName='';bankAccountNumber='';cashEnabled=true;preferredMethod:ReceivingMethod='cash';
  readonly methodLabel=receivingMethodLabel;
  availableMethods():ReceivingMethod[]{return receivingMethods(this.option());}
  settingsMethods():ReceivingMethod[]{return receivingMethods({gcash_account_name:this.accountName.trim(),gcash_number:/^09\d{9}$/.test(this.mobileNumber(this.accountNumber))?this.accountNumber:undefined,bank_name:this.bankName.trim(),bank_account_name:this.bankAccountName.trim(),bank_account_number:/^\d{6,34}$/.test(this.bankAccountNumber.replace(/[\s-]/g,''))?this.bankAccountNumber:undefined,cash_enabled:this.cashEnabled});}

  private version = 0;
  private readerVersion = 0;
  private focusTimer?: ReturnType<typeof setTimeout>;
  private trigger?: HTMLElement;

  ngOnChanges(changes: SimpleChanges): void {
    changes = sessionInputChanges(changes, this.token, this.user)!;
    if (changes['token'] || changes['user']) {
      this.version++; this.readerVersion++; this.mode.set(null); this.busy.set(false); this.reading.set(false);
      this.discarding.set(false); this.nextPropertyId = null;
      this.refundConfirmation.set(false);this.refunding.set(false);this.refundReason='';this.refundConfirmed=false;
      this.details.set(null); this.proof.set(''); this.options.set([]); this.accounts.set([]);

    }
    if (changes['record'] && this.record) this.openDetails(this.record);
    else if (changes['record'] && this.mode() === 'details' && !this.record) this.close();
    if(changes['requestedMonthly']&&this.requestedMonthly)this.openMonthly(this.requestedMonthly);
    if(changes['requestedDeposit'] && this.requestedDeposit && this.user.role==='tenant')this.openDeposit(this.requestedDeposit);
    if(changes['requestedUtility'] && this.requestedUtility && this.user.role==='tenant')this.openUtility(this.requestedUtility);
    if (changes['requestedPayment'] && this.requestedPayment && this.user.role === 'tenant') this.openPay(this.requestedPayment);
  }
  ngOnDestroy(): void { this.version++; this.readerVersion++;  if (this.focusTimer) clearTimeout(this.focusTimer); }
  roomLabel(value?:string):string { const room=value?.trim();return room ? /^room\b/i.test(room) ? room.replace(/^room\b/i,'Room') : 'Room '+room : 'Room'; }
  private headers(): HttpHeaders { return new HttpHeaders({ Authorization: `Bearer ${this.token}` }); }
  private start(mode: 'pay' | 'settings' | 'details'): number {
    this.utilityCharge.set(null);this.depositBooking.set(null);this.monthlyInvoice.set(null);
    this.trigger = document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
    this.mode.set(mode); this.loading.set(true); this.error.set(''); this.confirming.set(false);
    this.discarding.set(false); this.nextPropertyId = null;
    this.refundConfirmation.set(false);this.refunding.set(false);this.refundReason='';this.refundConfirmed=false;
    this.reviewAction.set(null); this.copied.set(false); this.focus('.payment-modal-close');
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
    const wasRequestedPayment = this.mode() === 'pay' && (!!this.requestedPayment || !!this.requestedUtility || !!this.requestedDeposit || !!this.requestedMonthly);
    this.refundConfirmation.set(false);this.refunding.set(false);
    this.version++; this.readerVersion++; this.mode.set(null); this.reading.set(false);
    if (this.focusTimer) clearTimeout(this.focusTimer);
    this.proof.set(''); this.proofName.set('');

    if (this.trigger?.isConnected) this.trigger.focus();
    if (wasDetails) this.recordClosed.emit();
    if (wasRequestedPayment) this.paymentRequestClosed.emit();
  }
  private mobileNumber(value: string): string { return value.replace(/[\s-]/g, '').replace(/^\+?63/, '0'); }
  editChanges(): string[] {
    if (this.loading()) return [];
    if (this.mode() !== 'settings') return [];
    const account = this.receivingAccount();
    if (!account) return [];
    return [
      ['Account name',this.accountName.trim(),(account.gcash_account_name || '').trim()],
      ['Mobile number',this.mobileNumber(this.accountNumber),this.mobileNumber(account.gcash_number || '')],
      ['Bank name',this.bankName.trim(),account.bank_name||''],['Bank account name',this.bankAccountName.trim(),account.bank_account_name||''],['Bank account number',this.bankAccountNumber.replace(/[\s-]/g,''),account.bank_account_number||''],['Cash payments',String(this.cashEnabled),String(account.cash_enabled!==false)],['Preferred method',this.preferredMethod,preferredReceivingMethod(account)],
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
  rentOnlyInvoice():boolean{return !!this.requestedMonthly?.itemIds?.length && this.monthlyInvoice()?.items.length===1 && this.monthlyInvoice()?.items[0]?.type==='rent';}
  openMonthly(request:MonthlyPaymentRequest):void {
    if(this.user.role!=='tenant'||this.busy())return;const version=this.start('pay');this.options.set([]);this.proof.set('');this.proofName.set('');this.referenceNumber='';
    this.http.get<MonthlyInvoice[]>(this.api+'/monthly-bills',{headers:this.headers()}).subscribe({next:groups=>{if(version!==this.version)return;this.loading.set(false);const invoice=requestedInvoice(groups,request);if(!invoice||Number(invoice.total)<=0){this.error.set('No payable bills remain. Close this card and check your payment history.');return;}this.monthlyInvoice.set(invoice);this.paymentMethod=preferredReceivingMethod(invoice);const first=invoice.items.find(i=>i.can_pay)!;this.bookingId=String(first.booking_id);this.rentMonth='';this.options.set([{booking_id:first.booking_id,booking_reference:'',room_number:first.room_number,boarding_house_name:first.boarding_house_name,monthly_rate:invoice.total,start_month:'',...invoice}]);},error:error=>{if(version===this.version){this.loading.set(false);this.error.set(error.error?.message||'Could not load the current bill.');}}});
  }
  openDeposit(request:DepositPaymentRequest):void {
    if(this.user.role!=='tenant'||this.busy())return;
    const version=this.start('pay');this.options.set([]);this.proof.set('');this.proofName.set('');this.referenceNumber='';
    this.http.get<PaymentOption & {amount:string;can_pay:boolean}>(this.api+'/deposits/'+request.bookingId,{headers:this.headers()}).subscribe({
      next:deposit=>{if(version!==this.version)return;this.loading.set(false);
        if(!deposit.can_pay){this.error.set('No deposit is payable. It may already be paid, refunded or awaiting review.');return;}
        this.options.set([{...deposit,monthly_rate:deposit.amount}]);this.bookingId=String(deposit.booking_id);this.onRoomChange();this.rentMonth='';this.depositBooking.set(request.bookingId);
      },error:error=>{if(version===this.version){this.loading.set(false);this.error.set(error.error?.message||'Could not load this deposit.');}},
    });
  }
  openUtility(request:UtilityPaymentRequest):void {
    if(this.user.role!=='tenant'||this.busy())return;
    const version=this.start('pay');this.options.set([]);this.proof.set('');this.proofName.set('');this.referenceNumber='';
    this.http.get<{id:number;booking_id:number;room_number:string;boarding_house_name:string;amount:string;billing_month:string;electricity_cents:string;water_cents:string;gcash_account_name?:string;gcash_number?:string;payment_status:string}>(this.api+'/utilities/charges/'+request.utilityChargeId,{headers:this.headers()}).subscribe({
      next:charge=>{if(version!==this.version)return;this.loading.set(false);
        if(['paid','pending'].includes(charge.payment_status)){this.error.set('This utility charge already has a paid or pending receipt.');return;}
        this.options.set([{...charge,booking_reference:'',monthly_rate:charge.amount,start_month:charge.billing_month,end_month:charge.billing_month}]);
        this.bookingId=String(charge.booking_id);this.onRoomChange();this.rentMonth=charge.billing_month;this.utilityCharge.set(charge);
      },error:error=>{if(version===this.version){this.loading.set(false);this.error.set(error.error?.message||'Could not load this utility charge.');}},
    });
  }
  openPay(request?: RentPaymentRequest): void {
    if (this.user.role !== 'tenant' || this.busy()) return;
    const version = this.start('pay');
    this.options.set([]); this.proof.set(''); this.proofName.set(''); this.referenceNumber = '';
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
  receivingAccount(): ReceivingAccount | undefined { return this.accounts().find(account => String(account.id) === this.propertyId); }
  statusLabel(payment: PaymentRecord): string {
    const label=payment.payment_status==='pending' ? (payment.payment_provider ? 'Historical online payment pending' : 'Pending owner verification') : payment.payment_status==='failed' && payment.rent_month ? 'Declined' : payment.payment_status.charAt(0).toUpperCase()+payment.payment_status.slice(1);
    return payment.gateway_livemode===false ? 'TEST · '+label : label;
  }
  onRoomChange(): void {
    const option = this.option();
    this.paymentMethod = preferredReceivingMethod(option);
    const month = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date()).slice(0, 7);
    this.rentMonth = option ? month < option.start_month ? option.start_month : option.end_month && month > option.end_month ? option.end_month : month : '';
    this.readerVersion++; this.reading.set(false); this.proof.set(''); this.proofName.set('');
    this.referenceNumber = ''; this.confirming.set(false); this.copied.set(false);
  }
  async selectProof(event: Event): Promise<void> {
    const input=event.target as HTMLInputElement,file=input.files?.[0];input.value='';
    if(!file || this.busy() || this.confirming() || this.reading())return;
    const error=photoSelectionError(file);if(error){this.error.set(error);return;}
    const version=++this.readerVersion;this.reading.set(true);this.error.set('');
    try{const photo=await photoDataUrl(file);if(version===this.readerVersion && this.mode()==='pay'){this.proof.set(photo);this.proofName.set(file.name);}}
    catch(error){if(version===this.readerVersion)this.error.set(photoPreparationError(error));}
    finally{if(version===this.readerVersion)this.reading.set(false);}
  }
  removeProof(): void { if (this.busy() || this.confirming()) return; this.readerVersion++; this.reading.set(false); this.proof.set(''); this.proofName.set(''); }
  async copyNumber(): Promise<void> {
    if (!this.option()?.gcash_number) return;
    try { await navigator.clipboard.writeText(this.option()!.gcash_number!); this.copied.set(true); }
    catch { this.error.set('Copy the receiving number shown below manually.'); }
  }
  requestSubmit(): void {
    if (this.mode() !== 'pay' || this.user.role !== 'tenant' || this.loading() || this.busy() || this.reading()) return;
    const option = this.option(); this.error.set('');
    if (!option) { this.error.set('Select your leased room.'); return; }
    if (!this.availableMethods().includes(this.paymentMethod)) { this.error.set('Choose how you paid.'); return; }
    if (!this.monthlyInvoice() && !this.depositBooking() && (!/^\d{4}-(0[1-9]|1[0-2])$/.test(this.rentMonth) || this.rentMonth < option.start_month || (option.end_month && this.rentMonth > option.end_month))) { this.error.set('Choose a rent month within your lease dates.'); return; }
    if (this.referenceNumber.trim() && !/^[A-Z0-9]{6,100}$/i.test(this.referenceNumber.replace(/[\s-]/g, ''))) { this.error.set('Use 6–100 letters or digits for the optional reference number.'); return; }
    if (!this.proof()) { this.error.set('Upload your payment receipt before submitting.'); return; }
    const version = this.version; this.busy.set(true); this.error.set(''); this.focus('.payment-flow-modal');
    const utility=this.utilityCharge();
    const endpoint=this.monthlyInvoice()?this.api+'/monthly-bills/receipt':this.depositBooking()?this.api+'/deposits/'+this.depositBooking()+'/receipt':utility?this.api+'/utilities/charges/'+utility.id+'/receipt':this.api;
    this.http.post<PaymentRecord>(endpoint, { ...(this.monthlyInvoice()?{groupKey:this.monthlyInvoice()!.key,itemIds:this.monthlyInvoice()!.items.filter(i=>i.can_pay).map(i=>i.id)}:{}),bookingId: Number(option.booking_id), amount: this.rentAmount(option), paymentFor: this.monthlyInvoice()?'combined':this.depositBooking()?'deposit':utility?'utility':'rent', paymentMethod: this.paymentMethod, rentMonth: this.rentMonth, referenceNumber: this.referenceNumber, proofImage: this.proof() }, { headers: this.headers() }).subscribe({
      next: () => { if (version === this.version) { this.busy.set(false); this.close(); this.changed.emit((this.monthlyInvoice()?'Monthly bill':this.depositBooking()?'Deposit':utility?'Utility':'Rent')+' receipt submitted. It is pending owner verification.'); } },
      error: error => { if (version === this.version) { this.busy.set(false); this.error.set(error.error?.message ?? 'Could not submit your payment. Please try again.'); this.focus('.payment-review-submit'); } },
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
    this.accountName = account?.gcash_account_name ?? ''; this.accountNumber = account?.gcash_number ?? ''; this.bankName=account?.bank_name||'';this.bankAccountName=account?.bank_account_name||'';this.bankAccountNumber=account?.bank_account_number||'';this.cashEnabled=account?.cash_enabled!==false;this.preferredMethod=preferredReceivingMethod(account);this.confirming.set(false);
  }
  requestSettingsSave(): void {
    if (this.busy() || !this.editChanges().length || this.mode() !== 'settings') return;
    const number = this.mobileNumber(this.accountNumber);
    const bankNumber=this.bankAccountNumber.replace(/[\s-]/g,'');
    if(!this.propertyId)return;
    if((this.accountName.trim()||number)&&!(this.accountName.trim().length>=2&&this.accountName.trim().length<=120&&/^09\d{9}$/.test(number))){this.error.set('Complete the GCash account name and valid mobile number, or clear both fields.');return;}
    if((this.bankName.trim()||this.bankAccountName.trim()||bankNumber)&&!(this.bankName.trim().length>=2&&this.bankAccountName.trim().length>=2&&/^\d{6,34}$/.test(bankNumber))){this.error.set('Complete the bank name, account name and account number (6–34 digits), or clear all bank fields.');return;}
    if(!this.settingsMethods().includes(this.preferredMethod)){this.error.set('Choose a preferred method with complete receiving details, or allow cash with receipt.');return;}
    this.bankAccountNumber=bankNumber;
    this.error.set(''); this.accountNumber = number; this.confirming.set(true); this.focus('.payment-confirm-cancel');
  }
  readonly verifyingReceiving = signal(false);
  saveSettings(): void {
    if(!this.busy() && this.confirming() && this.editChanges().length && this.mode()==='settings')this.verifyingReceiving.set(true);
  }
  verifiedReceiving(grant: string): void {
    this.verifyingReceiving.set(false);
    if (this.busy() || !this.confirming() || !this.editChanges().length || this.mode() !== 'settings') return;
    const version = this.version; this.busy.set(true); this.error.set('');
    this.http.put<ReceivingAccount>(`${this.api}/settings/${this.propertyId}`, { grant, accountName: this.accountName.trim(), accountNumber: this.accountNumber,bankName:this.bankName.trim(),bankAccountName:this.bankAccountName.trim(),bankAccountNumber:this.bankAccountNumber,cashEnabled:this.cashEnabled,preferredMethod:this.preferredMethod }, { headers: this.headers() }).subscribe({
      next: account => { if (version === this.version) { this.busy.set(false); this.close(true); this.changed.emit(`Receiving accounts saved for ${account.name}.`); } },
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
  canReview(): boolean {
    const record = this.details();
    return ['owner', 'admin'].includes(this.user.role) && !!record
      && (!!record.receipt_group_id || !!record.rent_month || record.payment_for === 'deposit')
      && !record.payment_provider && record.submitted_by_role === 'tenant'
      && !!record.proof_image && record.payment_status === 'pending';
  }
  rentAmount(option:PaymentOption):number{return Math.max(0,Number(option.monthly_rate)-(String(option.reservation_credit_month||'').slice(0,7)===this.rentMonth?Number(option.reservation_credit_cents||0)/100:0));}
  requestReview(status: 'paid' | 'failed'): void { if (!this.canReview() || this.busy()) return; this.receiptReceivedConfirmed = false; this.reviewNote = ''; this.error.set(''); this.reviewAction.set(status); }
  review(): void {
    const record = this.details(), status = this.reviewAction();
    if (!record || !status || !this.canReview() || this.busy()) return;
    if (status === 'paid' && !this.receiptReceivedConfirmed) { this.error.set('Confirm that you verified and received this payment.'); return; }
    if (status === 'failed' && !this.reviewNote.trim()) { this.error.set('Explain why the submission was declined so the tenant can correct it.'); return; }
    const version = this.version; this.busy.set(true); this.error.set('');
    this.http.put<PaymentRecord>(`${this.api}/${record.id}`, { paymentStatus: status, reviewNote: this.reviewNote.trim(),...(status === 'paid' ? { receiptConfirmed:true } : {}) }, { headers: this.headers() }).subscribe({
      next: updated => {
        if (version !== this.version) return;
        this.details.set({ ...record, ...updated, rent_month: record.rent_month });
        this.reviewAction.set(null); this.receiptReceivedConfirmed = false; this.reviewNote = '';
        this.busy.set(false); this.error.set(''); this.focus('.payment-modal-close');
        this.reviewed.emit(status === 'paid' ? 'Payment verified and marked paid.' : 'Payment declined. The tenant can view your reason and resubmit.');
      },
      error: error => { if (version === this.version) { this.busy.set(false); this.error.set(error.error?.message ?? 'Could not review the payment.'); } },
    });
  }
  canRefund():boolean{const payment=this.details();return !!payment&&!['reservation','transient_balance'].includes(payment.payment_for)&&payment.payment_status==='paid'&&!payment.payment_provider&&['owner','admin'].includes(this.user.role);}
  openRefund():void {
    if(!this.canRefund()||this.busy())return;
    this.error.set('');this.refundReason='';this.refundConfirmed=false;this.refundConfirmation.set(false);this.refunding.set(true);
  }
  closeRefundForm():void {
    if(this.busy()||this.refundConfirmation())return;
    this.refunding.set(false);this.refundReason='';this.refundConfirmed=false;this.error.set('');
  }
  refundSummary():string {
    const payment=this.details();
    return payment ? new Intl.NumberFormat('en-PH',{style:'currency',currency:'PHP'}).format(Number(payment.amount))+' · '+(payment.tenant_name||'Tenant')+' · '+this.roomLabel(payment.room_number) : '';
  }
  requestRefund():void {
    if(!this.canRefund()||this.busy()||!this.refundConfirmed||this.refundReason.trim().length<5||this.refundReason.trim().length>500)return;
    this.error.set('');this.refundConfirmation.set(true);
  }
  cancelRefund():void {if(!this.busy())this.refundConfirmation.set(false);}
  refund():void{
    const payment=this.details();if(!payment||!this.refundConfirmation()||!this.canRefund()||this.busy()||!this.refundConfirmed||this.refundReason.trim().length<5||this.refundReason.trim().length>500)return;
    this.busy.set(true);this.error.set('');const version=this.version;
    this.http.post<PaymentRecord>(this.api+'/'+payment.id+'/refund',{confirmRefund:true,reason:this.refundReason.trim()},{headers:this.headers()}).subscribe({next:updated=>{if(version!==this.version)return;this.details.set({...payment,...updated});this.busy.set(false);this.refundConfirmation.set(false);this.refunding.set(false);this.reviewed.emit('Refund recorded. Payment history has been preserved.');this.openDetails({...payment,...updated});},error:error=>{if(version===this.version){this.busy.set(false);this.error.set(error.error?.message||'Could not record the refund.');}}});
  }
  cancelConfirmation(): void { if (this.busy()) return; const action = this.reviewAction(); this.confirming.set(false); this.receiptReceivedConfirmed = false; this.reviewAction.set(null); this.error.set(''); this.focus(action === 'paid' ? '.payment-verify-trigger' : action === 'failed' ? '.payment-decline-trigger' : '.payment-modal-close'); }
  @HostListener('document:keydown', ['$event'])
  onModalKeydown(event: KeyboardEvent): void {
    if (!this.mode()) return;
    if (event.key === 'Escape') { event.preventDefault(); if (this.confirming() || this.reviewAction()) this.cancelConfirmation(); else this.close(); return; }
    if (event.key !== 'Tab') return;
    const modal = document.querySelector<HTMLElement>('.payment-flow-modal');
    const controls = [...(modal?.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),textarea:not(:disabled),select:not(:disabled),summary,a[href]') ?? [])].filter(control => control.getClientRects().length);
    const first = controls[0], last = controls.at(-1);
    if (!first || !last) { event.preventDefault(); modal?.focus(); }
    else if (!modal?.contains(document.activeElement) || (!event.shiftKey && document.activeElement === last)) { event.preventDefault(); first.focus(); }
    else if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
  }
}
