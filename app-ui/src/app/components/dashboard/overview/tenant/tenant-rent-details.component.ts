import { LoadingSkeletonComponent } from '../../../shared/loading-skeleton/loading-skeleton.component';
import {CommonModule} from '@angular/common';
import {HttpClient,HttpHeaders} from '@angular/common/http';
import {Component,DestroyRef,ElementRef,Injector,afterNextRender,computed,effect,inject,input,output,signal,untracked} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {timeout} from 'rxjs';
import type {User} from '../../../../models';
import type {LeaseRecord} from '../../leases/lease-records';
import type {RentReminder} from '../../payments/rent-reminder';
import type {Payment} from '../../payments/payment';
import type {TenantMilestone} from './tenant-overview.data';
import {roomName} from './tenant-overview.data';
import {MonthlyInvoice,MonthlyBillItem,MonthlyPaymentRequest} from '../../../monthly-bills/monthly-bill';
import {RoomPaymentsComponent} from '../../../room-payments/room-payments.component';
import {PaymentAcknowledgmentComponent} from '../../../room-payments/payment-acknowledgment.component';
@Component({selector:'app-tenant-rent-details',imports: [LoadingSkeletonComponent, CommonModule,RoomPaymentsComponent,PaymentAcknowledgmentComponent],templateUrl:'./tenant-rent-details.component.html',styleUrls:['./tenant-overview-details.css','./tenant-rent-details.css']})
export class TenantRentDetailsComponent {
 readonly bill=input.required<TenantMilestone>();readonly user=input<User|null>(null);readonly token=input('');
 readonly leases=input<readonly LeaseRecord[]>([]);readonly reminders=input<readonly RentReminder[]>([]);readonly payments=input<readonly Payment[]>([]);
 readonly closed=output<void>();readonly historyRequested=output<void>();readonly saved=output<void>();
 readonly loading=signal(true);readonly error=signal('');readonly notice=signal('');readonly invoices=signal<MonthlyInvoice[]>([]);
 readonly requested=signal<MonthlyPaymentRequest|null>(null);readonly receipt=signal<Payment|null>(null);
 private readonly http=inject(HttpClient);private readonly destroy=inject(DestroyRef);private readonly injector=inject(Injector);private readonly host=inject<ElementRef<HTMLElement>>(ElementRef);private version=0;private requestId=0;private context='';
 readonly lease=computed(()=>this.leases().find(row=>Number(row.id)===Number(this.bill().leaseId)));
 readonly reminder=computed(()=>this.reminders().find(row=>Number(row.lease_id)===Number(this.bill().leaseId)&&row.rent_month===this.bill().rentMonth));
 readonly line=computed<MonthlyBillItem|undefined>(()=>this.invoices().flatMap(group=>group.items).find(item=>item.type==='rent'&&Number(item.booking_id)===Number(this.bill().bookingId)&&item.month===this.bill().rentMonth));
 readonly matchingPayments=computed(()=>{
  const records=this.payments().flatMap(payment=>payment.allocations?.length?payment.allocations:[payment]);
  return [...new Map(records.filter(payment=>Number(payment.booking_id)===Number(this.bill().bookingId)&&payment.rent_month===this.bill().rentMonth&&payment.payment_for==='rent'&&payment.gateway_livemode!==false).map(payment=>[payment.id,payment])).values()];
 });
 readonly currentMonth=computed(()=>this.lease()?.billing_month===this.bill().rentMonth && !!this.lease()?.current_payment_status && this.lease()?.current_payment_status!=='not_due');
 readonly billed=computed(()=>{const amount=Number(this.reminder()?.amount??this.lease()?.monthly_rate);return Number.isFinite(amount)&&amount>0?amount:null;});
 readonly remaining=computed(()=>{
  if(this.line())return Number(this.line()!.amount);
  if(this.currentMonth()&&this.lease()?.current_remaining_amount!=null)return Math.max(0,Number(this.lease()!.current_remaining_amount));
  if(this.reminder())return Number(this.reminder()!.remaining_amount);
  const paid=this.matchingPayments().filter(payment=>payment.payment_status==='paid').reduce((sum,payment)=>sum+Math.round(Number(payment.amount)*100),0)/100;
  return this.billed()==null?null:Math.max(0,this.billed()!-paid);
 });
 readonly credits=computed(()=>this.billed()==null||this.remaining()==null?null:Math.max(0,this.billed()!-this.remaining()!));
 readonly pendingId=computed(()=>this.line()?.payment_id??this.reminder()?.payment_id??this.matchingPayments().find(payment=>payment.payment_status==='pending')?.id??(this.bill().action==='View receipt'?this.bill().paymentId:null));
 readonly status=computed(()=>this.loading()?'Checking':this.error()?'Unavailable':this.line()?.status==='pending'||(!this.line()&&(this.reminder()?.status==='pending'||this.currentMonth()&&this.lease()?.current_payment_status==='pending'||this.matchingPayments().some(payment=>payment.payment_status==='pending')))?'Pending verification':this.remaining()===0?'Paid':this.credits()!>0?'Partially paid':this.line()?.status==='overdue'||this.currentMonth()&&this.lease()?.current_payment_status==='overdue'?'Overdue':this.line()?'Unpaid':'Scheduled');
 readonly canSubmit=computed(()=>!this.loading()&&!this.error()&&this.user()?.role==='tenant'&&!!this.line()?.can_pay&&Number(this.remaining())>0&&this.status()!=='Pending verification');
 readonly paidReceipt=computed(()=>this.matchingPayments().filter(payment=>payment.payment_status==='paid').sort((a,b)=>(b.created_at||'').localeCompare(a.created_at||''))[0]);
 readonly availableFrom=computed(()=>{const due=this.bill().date?.slice(0,10);if(!due)return null;const date=new Date(due+'T00:00:00Z');date.setUTCDate(date.getUTCDate()-7);return Number.isNaN(date.getTime())?null:date.toISOString().slice(0,10);});
 readonly room=computed(()=>roomName(this.line()?.room_number||this.lease()?.room_number||this.reminder()?.room_number));
 readonly property=computed(()=>this.line()?.boarding_house_name||this.lease()?.boarding_house_name||this.reminder()?.boarding_house_name||'Not recorded');
 constructor(){
  effect(()=>{
   const bill=this.bill(),context=[this.user()?.id,this.user()?.role,this.token(),bill.id,bill.bookingId,bill.rentMonth].join(':');
   this.leases();this.reminders();this.payments();
   untracked(()=>{if(context!==this.context){this.context=context;this.requested.set(null);this.receipt.set(null);this.load();}else if(!this.requested()&&!this.receipt())this.load();});
  });
  afterNextRender(()=>this.focusClose());this.destroy.onDestroy(()=>this.version++);
 }
 load():void {
  const version=++this.version;this.loading.set(true);this.error.set('');this.invoices.set([]);
  if(this.user()?.role!=='tenant'||!this.token()){this.loading.set(false);this.error.set('Sign in to view your current rent bill.');return;}
  this.http.get<MonthlyInvoice[]>('http://localhost:5000/api/payments/monthly-bills',{headers:new HttpHeaders({Authorization:'Bearer '+this.token()})}).pipe(timeout(12000),takeUntilDestroyed(this.destroy)).subscribe({next:rows=>{if(version!==this.version)return;this.invoices.set(rows);this.loading.set(false);},error:()=>{if(version!==this.version)return;this.loading.set(false);this.error.set('Could not check this bill. Try again before submitting payment proof.');}});
 }
 submit():void {
  const item=this.line(),invoice=this.invoices().find(group=>group.items.some(row=>row.id===item?.id));
  if(!this.canSubmit()||!item||!invoice)return;
  this.requested.set({requestId:++this.requestId,invoice,itemIds:[item.id]});
 }
 viewProof():void {
  const id=this.pendingId();if(!id||this.status()!=='Pending verification'||this.loading()||this.error())return;
  this.receipt.set(this.matchingPayments().find(payment=>Number(payment.id)===Number(id))||{id:Number(id),booking_id:this.bill().bookingId,amount:0,payment_for:'rent',payment_status:'pending',created_at:''});
 }
 finishSubmission():void{this.requested.set(null);this.load();afterNextRender(()=>this.focusClose(),{injector:this.injector});}
 paymentSaved():void{this.notice.set('Receipt submitted. Your owner must verify it before it is marked paid.');this.saved.emit();}
 closeProof():void{this.receipt.set(null);this.load();afterNextRender(()=>this.host.nativeElement.querySelector<HTMLButtonElement>('.tenant-bill-proof')?.focus(),{injector:this.injector});}
 close():void{if(!this.requested()&&!this.receipt())this.closed.emit();}
 private focusClose():void{this.host.nativeElement.querySelector<HTMLButtonElement>('.tenant-bill-close')?.focus({preventScroll:true});}
 key(event:KeyboardEvent):void{
  if(event.key==='Escape'){event.preventDefault();event.stopPropagation();this.close();return;}
  if(event.key!=='Tab')return;
  const controls=[...(event.currentTarget as HTMLElement).querySelectorAll<HTMLButtonElement>('button:not(:disabled)')],first=controls[0],last=controls.at(-1);
  if(event.shiftKey&&document.activeElement===first){event.preventDefault();last?.focus();}else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first?.focus();}
 }
}
