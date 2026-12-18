import { MessageOwnerComponent } from '../shared/message-owner/message-owner.component';
import { MessageRecordComponent } from '../shared/message-owner/message-record.component';
import { Component, ElementRef, inject, input, output, signal, viewChild, OnInit, OnDestroy } from '@angular/core';
import { HttpClient, HttpContext, HttpHeaders } from '@angular/common/http';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { AuthSessionService } from '../../services/auth-session.service';
import { BACKGROUND_REFRESH } from '../../services/background-refresh';
import { MessageQuoteComponent } from '../shared/message-actions/message-quote.component';
import { MessageActionsComponent } from '../shared/message-actions/message-actions.component';
import { MessageRevision, applyMessageRevision } from '../../services/message-revision';

export interface InboxProperty {
  owner_id?: number;
  owner_public_id?: string;
  has_manager?: boolean;
  id: number;
  name: string;
  relationship: string;
  permissions: string[];
}
interface Thread {
  has_manager?: boolean;
  id: number;
  tenant_name: string;
  updated_at: string;
  latest_id: number | null;
  unanswered_count?: number;
  preview: string;
  status: string;
  room_number: string;
  source: string;
  assigned_to_me: boolean;
  handler_name: string;
  typing_name: string;
  sender_name: string;
}
interface Message extends MessageRevision {
  sender_name:string; sender_role:string; created_at:string; mine:boolean;
}
interface HistoryPage { messages:Message[]; hasMore:boolean; changes:MessageRevision[]; thread?:Thread; }
interface Note { id:number; author:string; body:string; created_at:string; }

@Component({
  selector:'app-team-inbox',
  imports: [MessageOwnerComponent, MessageRecordComponent, FormsModule, DatePipe, MessageQuoteComponent, MessageActionsComponent],
  templateUrl:'./team-inbox.component.html',
  styleUrl:'./team-inbox.component.css',
})
export class TeamInboxComponent implements OnInit, OnDestroy {
  readonly property = input.required<InboxProperty>();
  readonly initialThread = input(0);
  readonly loaded = output<void>();
  readonly draftInput = viewChild<ElementRef<HTMLTextAreaElement>>('draftInput');
  readonly history = viewChild<ElementRef<HTMLElement>>('history');
  readonly contactsDialog = viewChild.required<ElementRef<HTMLDialogElement>>('contactsDialog');
  private readonly session = inject(AuthSessionService);
  private readonly http = inject(HttpClient);
  private timer?: ReturnType<typeof setInterval>;
  private generation = 0;
  private typingAt = 0;
  private refreshing = false;
  private first = true;
  private destroyed = false;
  private draftAt: number | null = null;
  readonly threads = signal<Thread[]>([]);
  readonly current = signal<Thread | undefined>(undefined);
  readonly messages = signal<Message[]>([]);
  readonly notes = signal<Note[]>([]);
  readonly loading = signal(true);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly contacts = signal<{id:number;full_name:string}[]>([]);
  readonly filters = [['all','All'],['unanswered','Unanswered'],['mine','Assigned to me'],['handling','Being handled'],['replied','Replied'],['resolved','Resolved']];
  readonly labels:Record<string,string> = { new:'New',unanswered:'Unanswered',handling:'Being handled',replied:'Replied',resolved:'Resolved' };
  unanswered=0;
  filter = 'all';
  page = 1;
  threadId = 0;
  contactId = 0;
  older = false;
  olderNotes = false;
  noteMode = false;
  replyId = 0;
  draft = '';
  note = '';
  get tenant() { return this.property().relationship === 'tenant'; }
  get owner() { return this.property().relationship === 'owner'; }
  readonly contactingOwner = signal(false);
  readonly teamUnavailable = signal(false);
  get ownerOnly() {
    return this.tenant && (this.teamUnavailable() || (this.current()?.has_manager ?? this.property().has_manager) === false);
  }
  get canWrite() { return (this.tenant && !this.ownerOnly) || this.owner || this.property().permissions.includes('reply_messages'); }
  get heldByOther() { return !!this.current()?.handler_name && !this.current()?.assigned_to_me; }
  get target() { return this.messages().find(m => Number(m.id)===this.replyId && !m.unsent_at); }
  get root() { return '/' + this.property().id + '/threads'; }
  get path() { return this.root + '/' + this.threadId; }

  ngOnInit() {
    this.threadId = this.initialThread();
    void this.refresh();
    this.timer = setInterval(() => {
      if (!document.hidden && !this.busy() && !this.refreshing && !this.contactsDialog().nativeElement.open)
        void this.refresh(true);
    },4000);
  }
  ngOnDestroy() { this.destroyed=true; this.generation++; clearInterval(this.timer); }
  private request<T>(path:string,body?:unknown,background=false) {
    return firstValueFrom(this.http.request<T>(body ? 'POST' : 'GET','http://localhost:5000/api/property-team'+path,{
      body,context:new HttpContext().set(BACKGROUND_REFRESH,background),
      headers:new HttpHeaders({Authorization:'Bearer '+this.session.token()}),
    }));
  }
  private fail(error:any) {
    if (error.error?.code === 'OWNER_ONLY') this.teamUnavailable.set(true);
    this.error.set(error.error?.message || 'Could not update the inbox. Try again.');
    if ([403,404].includes(error.status)) {
      this.reset();
      this.threads.set([]);
      this.contacts.set([]);
      this.contactsDialog().nativeElement.close();
    }
  }
  private reset(id=0) {
    this.generation++;
    this.threadId=id;
    this.current.set(undefined);
    this.messages.set([]);
    this.notes.set([]);
    this.noteMode=false;
    this.draft=this.note='';
    this.older=this.olderNotes=false;
    this.typingAt=this.replyId=0;
    this.error.set('');
  }
  async refresh(background=false) {
    const version=++this.generation;
    this.refreshing=true;
    const tid=this.threadId;
    const firstId=this.messages()[0]?.id;
    try {
      const [threads,detail,notes] = await Promise.all([
        this.request<Thread[]>(this.root+'?page='+this.page+'&filter='+this.filter,undefined,background),
        tid ? this.request<HistoryPage>(this.path+(firstId ? '?loadedFrom='+firstId : ''),undefined,background) : null,
        tid && this.noteMode ? this.request<Note[]>(this.path+'/notes',undefined,background) : null,
      ]);
      if (version!==this.generation) return;
      this.unanswered = Number(threads[0]?.unanswered_count ?? 0);
      this.threads.set(threads);
      if (detail) {
        this.current.set(detail.thread);
        const history=this.history()?.nativeElement;
        const follow=!history || history.scrollHeight-history.scrollTop-history.clientHeight<60;
        const previous=this.messages();
        const changes=new Map(detail.changes?.map(m => [Number(m.id),m]));
        const before=previous.filter(m => Number(m.id)<Number(detail.messages[0]?.id));
        const fresh=detail.messages.map(m => {
          const old=previous.find(item => item.id===m.id);
          return old && (old.message_revision ?? 0)>(m.message_revision ?? 0) ? old : m;
        });
        this.messages.set([...before.map(m => changes.has(Number(m.id)) ? applyMessageRevision(m,changes.get(Number(m.id))!) : m),...fresh]);
        if (!before.length) this.older=detail.hasMore;
        if (follow && previous.at(-1)?.id!==fresh.at(-1)?.id) this.scrollDown();
      }
      if (notes) {
        const earlier=this.notes().filter(n => Number(n.id)<Number(notes.at(-1)?.id));
        this.notes.set([...notes,...earlier]);
        if (!earlier.length) this.olderNotes=notes.length===50;
      }
      if (this.first) { this.first=false; this.loaded.emit(); }
      if (!tid && this.tenant && threads.length) this.select(threads[0].id);
    } catch (error) { if (version===this.generation) this.fail(error); }
    finally {
      if (version===this.generation || !this.threadId) { this.refreshing=false; this.loading.set(false); }
    }
  }
  select(id:number) {
    if (this.busy() || (id && id===this.threadId)) return;
    this.reset(id);
    this.loading.set(true);
    void this.refresh();
  }
  changeFilter(filter:string,page=1) {
    if (this.busy()) return;
    this.filter=filter; this.page=page;
    this.threads.set([]);
    this.select(0);
  }
  private scrollDown() {
    requestAnimationFrame(() => {
      const list=this.history()?.nativeElement;
      if (list) list.scrollTop=list.scrollHeight;
    });
  }
  private async run(task:()=>Promise<void>) {
    if (this.busy()) return;
    this.busy.set(true); this.error.set(''); this.generation++;
    try { await task(); }
    catch (error:any) {
      if (!this.destroyed) {
        this.fail(error);
        if (error.status===409) {
          await this.refresh();
          this.draftAt=this.current()?.latest_id ?? null;
        }
      }
    } finally { this.busy.set(false); this.refreshing=false; this.loading.set(false); }
  }
  start() {
    if (this.ownerOnly) return this.contactingOwner.set(true);
    if (this.tenant) return this.create();
    return this.run(async()=>{
      this.contactId=0;
      this.contacts.set(await this.request<{id:number;full_name:string}[]>('/'+this.property().id+'/contacts'));
      if (!this.destroyed) this.contactsDialog().nativeElement.showModal();
    });
  }
  create() {
    this.contactsDialog().nativeElement.close();
    return this.run(async()=>{
      const row=await this.request<{id:number}>(this.root,this.tenant ? {} : { tenantId:this.contactId });
      if (this.destroyed) return;
      this.filter='all'; this.page=1;
      this.reset(row.id);
      await this.refresh();
    });
  }
  handle(action:string) {
    return this.run(async()=>{
      await this.request(this.path+'/handling',{action,latestId:this.current()?.latest_id});
      await this.refresh();
    });
  }
  toggleNotes() {
    this.noteMode=!this.noteMode;
    this.error.set('');
    if (!this.noteMode) this.scrollDown();
    void this.refresh();
  }
  changeDraft(value:string) {
    if (!this.draft.trim()) this.draftAt=this.current()?.latest_id ?? null;
    this.draft=value;
    if (this.tenant || !value.trim() || Date.now()-this.typingAt<3000) return;
    this.typingAt=Date.now();
    void this.request(this.path+'/handling',{action:'typing'},true).catch(()=>{});
  }
  send() {
    if (!this.canWrite || !(this.noteMode ? this.note : this.draft).trim()) return;
    return this.run(async()=>{
      if (this.noteMode) {
        await this.request(this.path+'/notes',{body:this.note});
        this.note='';
      } else {
        await this.request(this.path+'/messages',{body:this.draft,replyToId:this.target?.id,latestId:this.draftAt});
        this.draft=''; this.replyId=0;
      }
      await this.refresh();
      if (!this.noteMode) this.scrollDown();
    });
  }
  earlier() {
    return this.run(async()=>{
      if (this.noteMode) {
        const rows=await this.request<Note[]>(this.path+'/notes?before='+this.notes().at(-1)?.id);
        this.notes.update(list=>[...list,...rows]);
        this.olderNotes=rows.length===50;
      } else {
        const page=await this.request<HistoryPage>(this.path+'?before='+this.messages()[0].id);
        const list=this.history()?.nativeElement;
        const height=list?.scrollHeight ?? 0;
        this.messages.update(messages=>[...page.messages,...messages]);
        this.older=page.hasMore;
        requestAnimationFrame(()=>{ if (list) list.scrollTop+=list.scrollHeight-height; });
      }
    });
  }
  reply(message:MessageRevision) { this.replyId=Number(message.id); this.draftInput()?.nativeElement.focus(); }
  revise(change:MessageRevision) {
    this.messages.update(list=>list.map(m=>Number(m.id)===Number(change.id) ? applyMessageRevision(m,change) : m));
    void this.refresh();
  }
}
