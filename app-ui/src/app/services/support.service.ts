import { MessageRevision } from './message-revision';
import { reconcileRecords } from './live-records';
import { MessageVideo } from './message-media.service';
import { credentialIdentity, sameCredentials } from './session-identity';
import { HttpClient } from '@angular/common/http';
import { Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import { tap, timeout } from 'rxjs';
import { AuthSessionService } from './auth-session.service';
import { automaticRefresh } from './automatic-refresh';
export interface SupportRecipient {id:number;public_id?:string;full_name:string;email:string;role:'tenant'|'owner';account_type?:'tenant'|'owner'|'manager';}
export interface SupportTicket {
  initiated_by_support?:boolean;
  id:number;reference:string;subject:string;is_archived?:boolean;category:string;status:'open'|'in_progress'|'resolved';
  requester_id:number;requester_name:string;requester_role:string;requester_photo?:string;
  related_type?:string;related_id?:number;related_label?:string;version:number;created_at:string;updated_at:string;unread_count:number;last_message:string;
}
export interface SupportMessage extends MessageRevision {video?:MessageVideo|null;sender_id:number;sender_name:string;sender_role:string;internal:boolean;from_status?:string;to_status?:string;photos:string[];created_at:string;}
export interface SupportDetail extends SupportTicket {messages:SupportMessage[];}
export interface SupportRelated {type:string;id:number;label:string;}
@Injectable({providedIn:'root'})
export class SupportService {
  private readonly http=inject(HttpClient);
  readonly session=inject(AuthSessionService);
  readonly tickets=signal<SupportTicket[]>([]);
  readonly error=signal('');readonly loading=signal(false);
  readonly unread=computed(()=>this.tickets().filter(t=>!t.is_archived&&Number(t.unread_count)>0).length);
  readonly api='http://localhost:5000/api/support';
  private generation=0;private busy=false;private initialLoadComplete=false;
  private readonly credential = computed(() => credentialIdentity(this.session.token()));
  private readonly account = computed(() => JSON.stringify([this.session.user()?.id, this.session.user()?.role]));
  constructor(){effect(onCleanup=>{
    this.credential();this.account();
    const token=untracked(()=>this.session.token()), user=untracked(()=>this.session.user());const generation=++this.generation;
    this.busy=false;this.initialLoadComplete=false;untracked(()=>{this.tickets.set([]);this.error.set('');this.loading.set(false);});
    if(!token||!user||!['tenant','owner','admin'].includes(user.role))return;
    untracked(()=>this.refresh());const stop=automaticRefresh(()=>this.refresh());
    onCleanup(()=>{stop();if(this.generation===generation){this.generation++;this.busy=false;}});
  });}
  options(){return {headers:{Authorization:'Bearer '+this.session.token()}};}
  refresh():void{
    if(this.busy||!this.session.token())return;
    const generation=this.generation;this.busy=true;this.loading.set(!this.initialLoadComplete);
    this.http.get<SupportTicket[]>(this.api,this.options()).pipe(timeout(12000)).subscribe({
      next:rows=>{if(generation!==this.generation)return;this.initialLoadComplete=true;this.tickets.update(previous=>reconcileRecords(previous,rows,row=>row.id));this.error.set('');this.busy=false;this.loading.set(false);},
      error:()=>{if(generation!==this.generation)return;this.initialLoadComplete=true;this.busy=false;this.loading.set(false);this.error.set('Support requests could not be loaded. Retrying automatically.');},
    });
  }
  private inboxChanged(id:number,archived:boolean,deleted=false):void{
    this.generation++;this.busy=false;this.tickets.update(rows=>deleted?rows.filter(t=>Number(t.id)!==id):rows.map(t=>Number(t.id)===id?{...t,is_archived:archived}:t));this.refresh();
  }
  archive(id:number,archived:boolean){const identity=this.credential(),account=this.session.user()?.id;return this.http.patch(this.api+'/'+id+'/inbox',{archived,confirmAction:true},this.options()).pipe(timeout(12000),tap(()=>{if(identity===this.credential()&&account===this.session.user()?.id)this.inboxChanged(Number(id),archived);}));}
  deleteConversation(id:number){const identity=this.credential(),account=this.session.user()?.id;return this.http.delete(this.api+'/'+id+'/inbox',{...this.options(),body:{confirmDeletion:true}}).pipe(timeout(12000),tap(()=>{if(identity===this.credential()&&account===this.session.user()?.id)this.inboxChanged(Number(id),false,true);}));}
  detail(id:number){return this.http.get<SupportDetail>(this.api+'/'+id,this.options()).pipe(timeout(12000));}
  recipients(query:string){return this.http.get<SupportRecipient[]>(this.api+'/recipients',{...this.options(),params:{q:query}}).pipe(timeout(12000));}
  contactUser(body:unknown){return this.http.post<{id:number;reference:string}>(this.api+'/contact-user',body,this.options()).pipe(timeout(20000));}
  related(){return this.http.get<SupportRelated[]>(this.api+'/related-records',this.options()).pipe(timeout(12000));}
  create(body:unknown){return this.http.post<{id:number;reference:string}>(this.api,body,this.options()).pipe(timeout(20000));}
  reply(id:number,body:unknown){return this.http.post(this.api+'/'+id+'/messages',body,this.options()).pipe(timeout(20000));}
  status(id:number,body:unknown){return this.http.patch(this.api+'/'+id+'/status',body,this.options()).pipe(timeout(12000));}
  read(id:number,lastMessageId:number):void{
    this.http.post(this.api+'/'+id+'/read',{lastMessageId},this.options()).pipe(timeout(12000)).subscribe({next:()=>this.refresh(),error:()=>{}});
  }
}
