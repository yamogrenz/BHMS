import { BookingRentSchedule, BookingRentScheduleComponent } from '../booking-rent-schedule.component';
import {FormsModule} from '@angular/forms';
import { bookingApprovalIssue, type BookingCapacityRecord } from '../booking-capacity';
import { ActionConfirmationComponent } from '../../shared/action-confirmation/action-confirmation.component';
import { credentialIdentity, sameCredentials } from '../../../../services/session-identity';
import { Component, DestroyRef, ElementRef, Injector, afterNextRender, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { canDeleteBooking } from '../booking-lifecycle';

export interface BookingActionRecord extends BookingCapacityRecord {
  stay_type?: string;
  move_in_date?: string;
  move_out_date?: string | null;
  id:number; status:string; booking_reference:string; room_id?:number;reservation_fee_cents?:number; }
export interface BookingActionResult { autoDeclinedIds?:Array<number|string>; deletedIds?:number[]; bookings?:{id:number;status:string}[]; }
@Component({
  selector:'app-owner-booking-actions',
  imports:[BookingRentScheduleComponent,ActionConfirmationComponent,FormsModule],
  templateUrl:'./owner-booking-actions.component.html',
  styleUrl:'./owner-booking-actions.component.css',
})
export class OwnerBookingActionsComponent {
  readonly records=input<BookingActionRecord[]>([]);
  readonly removal=input<BookingActionRecord|null>(null);
  readonly token=input.required<string>();
  readonly blocked=input(false);
  readonly changed=output<BookingActionResult>();
  readonly busyChanged=output<boolean>();
  readonly dismissed=output<void>();
  readonly pending=computed(()=>this.records().filter(record=>record.status==='pending'));
  readonly approvalIssue=computed(()=>bookingApprovalIssue(this.pending()));
  readonly deletable=computed(()=>this.records().filter(canDeleteBooking));
  readonly confirmation=signal<{action:'delete'|'confirmed'|'rejected';records:BookingActionRecord[]}|null>(null);
  readonly busy=signal(false);
  readonly error=signal('');
  readonly schedule = new BookingRentSchedule();
  readonly declineReason=signal('');
  private readonly http=inject(HttpClient);
  private readonly host=inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector=inject(Injector);
  private trigger?:HTMLElement;
  private version=0;
  private readonly credential = computed(() => credentialIdentity(this.token()));
  constructor(){
    effect(()=>{this.credential();this.version++;this.busy.set(false);this.confirmation.set(null);this.error.set('');});
    effect(()=>{const record=this.removal();if(record && canDeleteBooking(record))untracked(()=>this.open('delete',[record]));});
    inject(DestroyRef).onDestroy(()=>{this.version++;if(this.busy())this.busyChanged.emit(false);});
  }
  open(action:'delete'|'confirmed'|'rejected',records:BookingActionRecord[]):void {
    if(this.blocked() || this.busy() || !records.length || records.length>100)return;
    if(action==='confirmed' && bookingApprovalIssue(records))return;
    this.schedule.reset(action === 'confirmed' ? records : []);
    this.trigger=document.activeElement instanceof HTMLElement?document.activeElement:undefined;
    this.declineReason.set('');this.error.set('');this.confirmation.set({action,records:records.map(record=>({...record}))});
    afterNextRender(()=>this.host.nativeElement.querySelector<HTMLElement>('.booking-records-dialog .keep')?.focus(),{injector:this.injector});
  }
  reviewReferences(): string[] {return this.confirmation()?.records.map(record=>record.booking_reference)||[];}
  close():void {if(this.busy())return;this.confirmation.set(null);this.error.set('');this.dismissed.emit();if(this.trigger?.isConnected)this.trigger.focus();}
  confirm():void {
    const confirmation=this.confirmation();if(!confirmation || this.busy() || this.blocked())return;
    const {action,records}=confirmation;
    if (action === 'confirmed' && this.schedule.error()) return;
    if(action==='rejected' && (this.declineReason().trim().length<5 || this.declineReason().trim().length>500)){this.error.set('Enter a reason of 5–500 characters.');return;}
    if(action==='confirmed'){const current=records.map(record=>this.records().find(row=>row.id===record.id)??record);const issue=bookingApprovalIssue(current);if(issue){this.error.set(issue);return;}}
    if(records.some(record=>action==='delete'?!canDeleteBooking(record):record.status!=='pending'))return;
    const version=++this.version,token=this.token();this.busy.set(true);this.busyChanged.emit(true);this.error.set('');
    this.http.post<BookingActionResult>(`http://localhost:5000/api/bookings/${action==='delete'?'owner-deletions':'owner-reviews'}`,{
      ...this.schedule.payload(),
      confirmAction:true,bookings:records.map(record=>({id:record.id,expectedStatus:record.status})),...(action==='delete'?{}:{status:action}),...(action==='rejected'?{declineReason:this.declineReason().trim()}:{}),
    },{headers:new HttpHeaders({Authorization:`Bearer ${token}`})}).subscribe({
      next:result=>{if(version!==this.version || !sameCredentials(token,this.token()))return;this.busy.set(false);this.busyChanged.emit(false);this.close();this.changed.emit(result);},
      error:error=>{if(version!==this.version || !sameCredentials(token,this.token()))return;this.busy.set(false);this.busyChanged.emit(false);this.error.set(error.error?.message??'Could not save this action. No changes were saved.');},
    });
  }
  key(event:KeyboardEvent):void {
    if(event.key==='Escape'){event.preventDefault();event.stopPropagation();this.close();}
    if(event.key!=='Tab')return;
    const buttons=[...this.host.nativeElement.querySelectorAll<HTMLButtonElement>('.booking-records-dialog button:not(:disabled)')],first=buttons[0],last=buttons.at(-1);
    if(!first || !last)return;
    if(!buttons.includes(document.activeElement as HTMLButtonElement) || (!event.shiftKey && document.activeElement===last)){event.preventDefault();first.focus();}
    else if(event.shiftKey && document.activeElement===first){event.preventDefault();last.focus();}
  }
}
