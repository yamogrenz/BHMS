import { backgroundRefresh } from '../../../services/background-refresh';
import { LoadingSkeletonComponent } from '../loading-skeleton/loading-skeleton.component';
import {ReceivingDetails, receivingMethods, preferredReceivingMethod, receivingMethodLabel, reservationReceivingAccount} from '../../../services/receiving-accounts';
import {ReceivingInstructionsComponent} from '../receiving-instructions/receiving-instructions.component';
import {Component,DestroyRef,computed,effect,inject,input,output,signal,untracked} from '@angular/core';
import {credentialIdentity} from '../../../services/session-identity';
import {CommonModule} from '@angular/common';
import {FormsModule} from '@angular/forms';
import {HttpClient,HttpHeaders} from '@angular/common/http';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {timeout} from 'rxjs';
import {AuthSessionService} from '../../../services/auth-session.service';
import {photoDataUrl,photoSelectionError,photoPreparationError} from '../../../services/photo-preparation';
import {ActionConfirmationComponent} from '../../dashboard/shared/action-confirmation/action-confirmation.component';
interface Stay {reservation_receiving_accounts?:ReceivingDetails;tenant_scheduled?:boolean;id:number;status:string;stay_nights:number;stay_total_cents:number;nightly_rate_cents:number;paid_cents:number;balance_cents:number;refund_due_cents:number;move_in_date:string;move_out_date:string;check_in_time:string;check_out_time:string;can_manage:boolean;reservation_account_name:string;reservation_account_number:string;payments:{id:number;payment_for:string;payment_status:string;proof_image?:string;review_note?:string}[];history:{action:string;note:string;created_at:string}[];}
type Action='balance/receipt'|'balance/record'|'balance/review'|'check-in'|'check-out'|'cancel'|'refund';
@Component({selector:'app-transient-stay',imports: [LoadingSkeletonComponent, ReceivingInstructionsComponent,CommonModule,FormsModule,ActionConfirmationComponent],templateUrl:'./transient-stay.component.html',styleUrl:'./transient-stay.component.css'})
export class TransientStayComponent {
 readonly bookingId=input.required<number>();readonly changed=output<void>();readonly stay=signal<Stay|null>(null);readonly busy=signal(false);readonly error=signal('');readonly loading=signal(false);readonly action=signal<Action|null>(null);readonly confirmation=signal(false);readonly proof=signal('');readonly reading=signal(false);readonly session=inject(AuthSessionService);private readonly http=inject(HttpClient);private readonly destroy=inject(DestroyRef);private version=0;
 private readonly credential=computed(()=>credentialIdentity(this.session.token()));
 readonly methodLabel=receivingMethodLabel;
 receiving(){return reservationReceivingAccount(this.stay());}
 availableMethods(){return this.stay()?.can_manage?['gcash','bank_transfer','cash'] as const:receivingMethods(this.receiving());}
 preferredMethod(){return preferredReceivingMethod(this.receiving());}
  method='gcash';reference='';note='';verified=false;decision='approve';
 readonly pending=computed(()=>this.stay()?.payments.find(p=>p.payment_for==='transient_balance'&&p.payment_status==='pending'));
 constructor(){effect(()=>{this.bookingId();this.credential();untracked(()=>{this.version++;this.stay.set(null);this.action.set(null);this.busy.set(false);this.reading.set(false);this.confirmation.set(false);this.error.set('');this.proof.set('');if(this.session.token())this.load();});});const timer=setInterval(()=>{if(!this.busy()&&!this.action()&&document.visibilityState==='visible')backgroundRefresh(()=>this.load());},30000);this.destroy.onDestroy(()=>{clearInterval(timer);this.version++;});}
 private options(){return {headers:new HttpHeaders({Authorization:'Bearer '+this.session.token()})};}
 load(){if(!this.session.token())return;const version=this.version;this.loading.set(true);this.http.get<Stay>('http://localhost:5000/api/bookings/'+this.bookingId()+'/transient',this.options()).pipe(timeout(15000),takeUntilDestroyed(this.destroy)).subscribe({next:r=>{if(version===this.version){this.stay.set(r);this.loading.set(false);this.error.set('');}},error:e=>{if(version===this.version){this.loading.set(false);this.error.set(e.error?.message||'Could not load this stay.');}}});}
 open(action:Action,decision='approve'){if(this.busy())return;this.action.set(action);this.confirmation.set(false);this.error.set('');this.proof.set('');this.reference=this.note='';this.verified=false;this.decision=decision;this.method=preferredReceivingMethod(this.receiving());}
 title(){return ({'balance/receipt':'Submit stay balance receipt','balance/record':'Record received stay balance','balance/review':this.decision==='approve'?'Verify stay balance':'Decline stay receipt','check-in':'Confirm check-in','check-out':'Complete this stay',cancel:'Cancel this stay',refund:'Record the refund'} as Record<string,string>)[this.action()||'']||'Stay action';}
 valid(){const a=this.action();return !!a&&(a!=='balance/receipt'||this.availableMethods().includes(this.method as 'gcash'|'bank_transfer'|'cash'))&&!this.busy()&&!this.reading()&&(!['balance/record','balance/review','refund'].includes(a)||this.decision==='decline'||this.verified)&&(!['cancel','refund'].includes(a)&&!(a==='balance/review'&&this.decision==='decline')||this.note.trim().length>=5)&&(a!=='refund'||this.reference.trim().length>=3)&&(a!=='balance/receipt'||!!this.proof());}
 async choose(event:Event){const input=event.target as HTMLInputElement,file=input.files?.[0];input.value='';if(!file)return;const error=photoSelectionError(file);if(error){this.error.set(error);return;}const version=this.version;this.reading.set(true);try{const photo=await photoDataUrl(file,5*1024*1024);if(version===this.version)this.proof.set(photo);}catch(e){if(version===this.version)this.error.set(photoPreparationError(e));}finally{if(version===this.version)this.reading.set(false);}}
 save(){const action=this.action(),stay=this.stay();if(!action||!stay||!this.valid())return;this.busy.set(true);this.error.set('');const version=this.version;this.http.post('http://localhost:5000/api/bookings/'+this.bookingId()+'/transient/'+action,{amount:Number(stay.balance_cents)/100,paymentMethod:this.method,referenceNumber:this.reference,note:this.note,proofImage:this.proof(),action:this.decision,confirmAction:true,receivedConfirmed:this.verified,refundedConfirmed:this.verified},this.options()).pipe(timeout(20000),takeUntilDestroyed(this.destroy)).subscribe({next:()=>{if(version!==this.version)return;this.busy.set(false);this.action.set(null);this.confirmation.set(false);this.load();this.changed.emit();},error:e=>{if(version!==this.version)return;this.busy.set(false);this.error.set(e.error?.message||'Could not save. Your entries are kept.');}});}
}
