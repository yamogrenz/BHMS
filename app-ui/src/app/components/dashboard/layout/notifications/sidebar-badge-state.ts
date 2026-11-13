import { signal } from '@angular/core';
import type { Conversation } from '../../../../services/messaging.service';

export type RecordBadgeTab = 'bookings'|'visits'|'payments'|'maintenance';
interface SeenState { bookings:string[]; visits:string[]; payments:string[]; maintenance:string[]; messages:Record<string,{count:number;marker:string}>; }
const empty=():SeenState=>({bookings:[],visits:[],payments:[],maintenance:[],messages:{}});
const marker=(chat:Conversation)=>JSON.stringify([chat.last_message_at || chat.updated_at,chat.last_sender_id]);

// Sidebar acknowledgement is separate from request status and chat read receipts.
export class SidebarBadgeState {
  readonly account=signal('');
  private readonly seen=signal<SeenState>(empty());
  restore(account:string):void {
    const key=`bhms:${account}:sidebar-seen-v1`;
    if(this.account()===key)return;
    let state=empty();
    try {
      const stored=JSON.parse(localStorage.getItem(key)??'null');
      if(stored && ['bookings','visits','payments'].every(tab=>Array.isArray(stored[tab]) && stored[tab].every((id:unknown)=>typeof id==='string')) &&
        stored.messages && typeof stored.messages==='object' && !Array.isArray(stored.messages) && Object.values(stored.messages).every((entry:any)=>entry && Number.isFinite(entry.count) && entry.count>=0 && typeof entry.marker==='string'))state={...stored,maintenance:Array.isArray(stored.maintenance) && stored.maintenance.every((id:unknown)=>typeof id==='string') ? stored.maintenance : []};
    }catch{/* Storage may be disabled; acknowledgement still works in memory. */}
    this.seen.set(state);this.account.set(key);
  }
  count(tab:RecordBadgeTab,ids:number[]):number {const seen=new Set(this.seen()[tab]);return ids.filter(id=>!seen.has(String(id))).length;}
  acknowledge(tab:RecordBadgeTab,ids:number[]):void {
    const state=this.seen(),seen=new Set(state[tab]);ids.forEach(id=>seen.add(String(id)));
    if(seen.size!==state[tab].length)this.save({...state,[tab]:[...seen]});
  }
  messageCount(chats:Conversation[]):number {
    const seen=this.seen().messages;
    return chats.filter(chat=>!chat.is_archived).reduce((total,chat)=>{
      const previous=seen[chat.id],count=Math.max(0,Number(chat.unread_count)||0);
      return total+(!previous?count:previous.marker===marker(chat)?Math.max(0,count-previous.count):count?Math.max(1,count-previous.count):0);
    },0);
  }
  observeMessages(chats:Conversation[],acknowledge:boolean):void {
    const state=this.seen(),messages={...state.messages};let changed=false;
    for(const chat of chats.filter(chat=>!chat.is_archived)){
      const previous=messages[chat.id],count=Math.max(0,Number(chat.unread_count)||0);
      const next=acknowledge?{count,marker:marker(chat)}:previous && count<previous.count?{...previous,count}:previous;
      if(next && (next.count!==previous?.count || next.marker!==previous?.marker)){messages[chat.id]=next;changed=true;}
    }
    if(changed)this.save({...state,messages});
  }
  private save(state:SeenState):void {this.seen.set(state);try{if(this.account())localStorage.setItem(this.account(),JSON.stringify(state));}catch{/* Keep in-memory state. */}}
}
