import { Component, DestroyRef, ElementRef, Injector, afterNextRender, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { canDeleteBooking } from '../booking-lifecycle';

export interface BookingActionRecord { id:number; status:string; booking_reference:string; }
export interface BookingActionResult { deletedIds?:number[]; bookings?:{id:number;status:string}[]; }
@Component({
  selector:'app-owner-booking-actions',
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
  readonly deletable=computed(()=>this.records().filter(canDeleteBooking));
  readonly confirmation=signal<{action:'delete'|'confirmed'|'rejected';records:BookingActionRecord[]}|null>(null);
  readonly busy=signal(false);
  readonly error=signal('');
  private readonly http=inject(HttpClient);
  private readonly host=inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector=inject(Injector);
  private trigger?:HTMLElement;
  private version=0;
  constructor(){
    effect(()=>{this.token();this.version++;this.busy.set(false);this.confirmation.set(null);this.error.set('');});
    effect(()=>{const record=this.removal();if(record && canDeleteBooking(record))untracked(()=>this.open('delete',[record]));});
    inject(DestroyRef).onDestroy(()=>{this.version++;if(this.busy())this.busyChanged.emit(false);});
  }
  open(action:'delete'|'confirmed'|'rejected',records:BookingActionRecord[]):void {
    if(this.blocked() || this.busy() || !records.length || records.length>100)return;
    this.trigger=document.activeElement instanceof HTMLElement?document.activeElement:undefined;
    this.error.set('');this.confirmation.set({action,records:records.map(record=>({...record}))});
    afterNextRender(()=>this.host.nativeElement.querySelector<HTMLElement>('.booking-records-dialog .keep')?.focus(),{injector:this.injector});
  }
  close():void {if(this.busy())return;this.confirmation.set(null);this.error.set('');this.dismissed.emit();if(this.trigger?.isConnected)this.trigger.focus();}
  confirm():void {
    const confirmation=this.confirmation();if(!confirmation || this.busy() || this.blocked())return;
    const {action,records}=confirmation;
    if(records.some(record=>action==='delete'?!canDeleteBooking(record):record.status!=='pending'))return;
    const version=++this.version,token=this.token();this.busy.set(true);this.busyChanged.emit(true);this.error.set('');
    this.http.post<BookingActionResult>(`http://localhost:5000/api/bookings/${action==='delete'?'owner-deletions':'owner-reviews'}`,{
      confirmAction:true,bookings:records.map(record=>({id:record.id,expectedStatus:record.status})),...(action==='delete'?{}:{status:action}),
    },{headers:new HttpHeaders({Authorization:`Bearer ${token}`})}).subscribe({
      next:result=>{if(version!==this.version || token!==this.token())return;this.busy.set(false);this.busyChanged.emit(false);this.close();this.changed.emit(result);},
      error:error=>{if(version!==this.version || token!==this.token())return;this.busy.set(false);this.busyChanged.emit(false);this.error.set(error.error?.message??'Could not save this action. No changes were saved.');},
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
