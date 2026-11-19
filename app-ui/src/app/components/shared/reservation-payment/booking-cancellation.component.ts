import { LoadingSkeletonComponent } from '../loading-skeleton/loading-skeleton.component';
import {Component,DestroyRef,computed,effect,inject,input,output,signal,untracked} from '@angular/core';
import {CommonModule} from '@angular/common';
import {FormsModule} from '@angular/forms';
import {HttpClient,HttpHeaders} from '@angular/common/http';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {timeout} from 'rxjs';
import {AuthSessionService} from '../../../services/auth-session.service';
import {credentialIdentity} from '../../../services/session-identity';
import {ActionConfirmationComponent} from '../../dashboard/shared/action-confirmation/action-confirmation.component';
interface CancellationQuote {allowed:boolean;blocked_reason:string;booking_reference:string;room_name:string;property_name:string;move_in_date:string;move_in_time?:string;payment_status:string;paid_cents:number;refund_cents:number;retained_cents:number;has_pending_payment:boolean;policy:string;policy_note:string;consequence:string;quote_token:string;}
@Component({selector:'app-booking-cancellation',imports: [LoadingSkeletonComponent, CommonModule,FormsModule,ActionConfirmationComponent],templateUrl:'./booking-cancellation.component.html',styleUrl:'./booking-cancellation.component.css'})
export class BookingCancellationComponent {
 readonly manager=input(false);
 readonly bookingId=input.required<number>();readonly dismissed=output<void>();readonly changed=output<void>();
 readonly quote=signal<CancellationQuote|null>(null);readonly loading=signal(true);readonly busy=signal(false);readonly error=signal('');note='';
 private readonly http=inject(HttpClient);private readonly session=inject(AuthSessionService);private readonly destroy=inject(DestroyRef);private version=0;
 private readonly credential=computed(()=>credentialIdentity(this.session.token()));
 constructor(){effect(()=>{this.bookingId();this.credential();untracked(()=>{this.version++;this.note='';this.busy.set(false);this.error.set('');this.quote.set(null);this.load();});});this.destroy.onDestroy(()=>{this.version++;});}
 private url(){return 'http://localhost:5000/api/bookings/'+this.bookingId()+'/reservation';}
 private options(){return {headers:new HttpHeaders({Authorization:'Bearer '+this.session.token()})};}
 load(){const version=++this.version;this.loading.set(true);this.quote.set(null);this.http.get<CancellationQuote>(this.url()+'/cancellation',this.options()).pipe(timeout(15000),takeUntilDestroyed(this.destroy)).subscribe({next:q=>{if(version!==this.version)return;this.quote.set(q);this.loading.set(false);},error:e=>{if(version!==this.version)return;this.loading.set(false);this.error.set(e.error?.message||'Could not load cancellation details. Try again.');}});}
 valid(){return !!this.quote()?.allowed&&!this.loading()&&!this.busy()&&this.note.trim().length>=5&&this.note.trim().length<=500;}
 save(){const q=this.quote();if(!q||!this.valid())return;const version=this.version;this.busy.set(true);this.error.set('');this.http.post(this.url()+'/cancel',{confirmAction:true,note:this.note.trim(),cancellationQuote:q.quote_token},this.options()).pipe(timeout(20000),takeUntilDestroyed(this.destroy)).subscribe({next:()=>{if(version!==this.version)return;this.busy.set(false);this.changed.emit();},error:e=>{if(version!==this.version)return;this.busy.set(false);this.error.set(e.error?.message||'Could not cancel. Your reason is kept; refresh the summary before retrying.');this.load();}});}
}
