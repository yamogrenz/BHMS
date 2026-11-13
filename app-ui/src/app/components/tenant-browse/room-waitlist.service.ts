import { sameCredentials } from '../../services/session-identity';
import { Injectable, inject, signal } from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { transientMessage } from '../../services/transient-message';

@Injectable()
export class RoomWaitlistService {
  private readonly http = inject(HttpClient);
  private readonly api = 'http://localhost:5000/api/rooms';
  private token = '';
  private version = 0;
  private revision = 0;
  private refreshing = false;
  readonly joined = signal(new Set<number>());
  readonly busy = signal(new Set<number>());
  readonly ready = signal(false);
  readonly feedback = transientMessage();
  connect(token:string): void {
    if(token===this.token) return;
    if(sameCredentials(token,this.token)){this.token=token;return;}
    this.token=token;this.version++;this.revision++;this.refreshing=false;
    this.joined.set(new Set());this.busy.set(new Set());this.ready.set(false);this.feedback.set('');this.refresh();
  }
  refresh(): void {
    if(!this.token || this.refreshing || this.busy().size) return;
    const version=this.version,revision=this.revision;this.refreshing=true;
    this.http.get<{roomIds:number[]}>(this.api+'/waitlist/mine',{headers:this.headers()}).subscribe({
      next:result=>{
        if(version!==this.version) return;
        this.refreshing=false;
        if(revision!==this.revision || this.busy().size) return;
        if(!Array.isArray(result.roomIds)) {this.ready.set(false);return;}
        this.joined.set(new Set(result.roomIds.map(Number).filter(id=>Number.isSafeInteger(id)&&id>0)));this.ready.set(true);
      },
      error:error=>{if(version===this.version){this.refreshing=false;if(revision===this.revision){this.ready.set(false);this.feedback.set(error.error?.message || 'Could not load room alerts. Try refreshing.');}}},
    });
  }
  toggle(value:number|string): void {
    const roomId=Number(value);
    if(!Number.isSafeInteger(roomId) || roomId<1){this.feedback.set('Could not identify this room. Please refresh.');return;}
    if(!this.ready() || this.busy().has(roomId)) return;
    const version=this.version,joining=!this.joined().has(roomId);this.revision++;
    this.busy.update(ids=>new Set([...ids,roomId]));this.feedback.set('');
    const url=`${this.api}/${roomId}/waitlist`,options={headers:this.headers()};
    const request=joining?this.http.post<{roomId:number;joined:boolean}>(url,{consent:true},options):this.http.delete<{roomId:number;joined:boolean}>(url,options);
    request.subscribe({
      next:result=>{
        if(version!==this.version)return;
        this.finish(roomId);
        if(Number(result.roomId)!==roomId || result.joined!==joining){this.feedback.set('Could not confirm this room alert. Please refresh.');return;}
        this.joined.update(ids=>{const next=new Set(ids);joining?next.add(roomId):next.delete(roomId);return next;});
        this.feedback.set(joining?'You’re on the waitlist. We’ll email your account address once a slot opens. This does not reserve the room.':'You left this room’s waitlist. No further availability email will be sent unless delivery is already in progress.');
      },
      error:error=>{if(version===this.version){this.finish(roomId);this.feedback.set(error.error?.message || 'Could not update the waitlist. Please try again.');}},
    });
  }
  private finish(id:number):void{this.busy.update(ids=>{const next=new Set(ids);next.delete(id);return next;});}
  private headers():HttpHeaders{return new HttpHeaders({Authorization:'Bearer '+this.token});}
}
