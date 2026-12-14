import { MessageQuoteComponent } from '../../shared/message-actions/message-quote.component';
import { MessageActionsComponent } from '../../shared/message-actions/message-actions.component';
import { MessageRevision, applyMessageRevision } from '../../../services/message-revision';
import { LoadingSkeletonComponent } from '../../shared/loading-skeleton/loading-skeleton.component';
import { photoDataUrl, photoSelectionError, photoPreparationError } from '../../../services/photo-preparation';
import {ReservationPaymentComponent} from '../../shared/reservation-payment/reservation-payment.component';
import { CompactComposerDirective } from '../../shared/message-video/compact-composer.directive';
import { MessageVideoUploadComponent } from '../../shared/message-video/message-video-upload.component';
import { MessageVideoPlayerComponent } from '../../shared/message-video/message-video-player.component';
import { MessageVideo } from '../../../services/message-media.service';
import { ActionConfirmationComponent } from '../shared/action-confirmation/action-confirmation.component';
import { accountRole } from '../../../account-role';
import { CommonModule } from '@angular/common';
import { Component, DestroyRef, ElementRef, Injector, Input, OnChanges, Output, EventEmitter, effect, afterNextRender, computed, inject, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { SupportService, SupportMessage, SupportDetail, SupportRelated, SupportTicket, SupportRecipient } from '../../../services/support.service';
import { RecordActivityService } from '../../../services/record-activity.service';
import { automaticRefresh } from '../../../services/automatic-refresh';
import { transientMessage } from '../../../services/transient-message';
import { ResponsiveFiltersComponent } from '../shared/responsive-filters/responsive-filters.component';
import { RoomPhotosComponent } from '../shared/room-photos/room-photos.component';
import { EditorConfirmationComponent } from '../shared/editor-confirmation/editor-confirmation.component';
@Component({selector:'app-customer-support',imports: [MessageActionsComponent, MessageQuoteComponent, LoadingSkeletonComponent, ReservationPaymentComponent,CompactComposerDirective,MessageVideoUploadComponent,MessageVideoPlayerComponent,ActionConfirmationComponent,CommonModule,FormsModule,ResponsiveFiltersComponent,RoomPhotosComponent,EditorConfirmationComponent],templateUrl:'./support.component.html',styleUrls:['./support.component.css','./support-dialogs.css','./support-dialogs-section-2.css','./support-dialogs-section-3.css','./support-admin.css','./support-contact.css']})
export class SupportComponent implements OnChanges {
  readonly support=inject(SupportService);readonly activity=inject(RecordActivityService);
  private readonly destroyRef=inject(DestroyRef);private readonly injector=inject(Injector);
  @Input() threadOnly=false;
  readonly manager = computed(() => {
    const user = this.support.session.user();
    return !!user && accountRole(user) === 'manager';
  });
  @Output() readonly conversationClosed=new EventEmitter<void>();
  readonly stateDialog=viewChild<ElementRef<HTMLDialogElement>>('stateDialog');
  @Input() requestedRecord:{id:number;sequence:number}|null=null;
  readonly archiveView=signal(false);
  readonly archivedCount=computed(()=>this.support.tickets().filter(t=>t.is_archived).length);
  readonly inboxAction=signal<'archive'|'restore'|'delete'|null>(null);
  readonly inboxError=signal('');
  requestInboxAction(action:'archive'|'restore'|'delete'):void{if(!this.admin()||this.busy()||this.readingPhotos()||this.videoBusy()||this.replyText.trim()||this.photos().length||this.video())return;this.inboxError.set('');this.inboxAction.set(action);}
  saveInboxAction():void{const row=this.selected(),action=this.inboxAction();if(!this.admin()||!row||!action||this.busy())return;this.busy.set(true);this.inboxError.set('');const request=action==='delete'?this.support.deleteConversation(Number(row.id)):this.support.archive(Number(row.id),action==='archive');request.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({next:()=>{this.busy.set(false);this.inboxAction.set(null);this.closeThread(true);},error:e=>{this.busy.set(false);this.inboxError.set(e.error?.message||'Could not update this conversation. Try again.');}});}
  readonly recipientQuery=signal('');readonly recipients=signal<SupportRecipient[]>([]);readonly recipient=signal<SupportRecipient|null>(null);
  readonly recipientLoading=signal(false);readonly recipientError=signal('');
  private recipientTimer?:ReturnType<typeof setTimeout>;private recipientSequence=0;private createSequence=0;private composerAccount='';
  private accountKey():string {const user=this.support.session.user();return user ? user.id+':'+user.role : '';}
  private clearRecipientSearch():void {clearTimeout(this.recipientTimer);this.recipientSequence++;this.recipientQuery.set('');this.recipients.set([]);this.recipient.set(null);this.recipientError.set('');this.recipientLoading.set(false);}
  searchRecipients(query:string):void {
    if(!this.admin()||this.busy())return;
    clearTimeout(this.recipientTimer);const sequence=++this.recipientSequence,account=this.accountKey();
    this.recipientQuery.set(query);this.recipient.set(null);this.recipients.set([]);this.recipientError.set('');
    const value=query.trim();this.recipientLoading.set(value.length>=2);
    if(value.length<2)return;
    this.recipientTimer=setTimeout(()=>this.support.recipients(value).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next:rows=>{if(sequence!==this.recipientSequence||account!==this.accountKey()||!this.createOpen())return;this.recipients.set(rows);this.recipientLoading.set(false);},
      error:()=>{if(sequence!==this.recipientSequence||account!==this.accountKey()||!this.createOpen())return;this.recipientError.set('Users could not be loaded. Try searching again.');this.recipientLoading.set(false);}
    }),250);
  }
  selectRecipient(recipient:SupportRecipient):void {
    if(!this.admin()||this.busy())return;
    clearTimeout(this.recipientTimer);this.recipientSequence++;this.recipient.set(recipient);this.recipients.set([]);this.recipientLoading.set(false);this.recipientError.set('');
    afterNextRender(()=>this.createDialog()?.nativeElement.querySelector<HTMLInputElement>('input[name=subject]')?.focus(),{injector:this.injector});
  }
  removeRecipient():void {if(this.busy())return;this.clearRecipientSearch();afterNextRender(()=>this.createDialog()?.nativeElement.querySelector<HTMLInputElement>('#support-recipient-search')?.focus(),{injector:this.injector});}
  isOwnMessage(message:SupportMessage):boolean {
    const userId=this.support.session.user()?.id;
    return userId!=null && Number(message.sender_id)===Number(userId);
  }
  readonly replyTargetId = signal<number | null>(null);
  readonly replyTarget = computed(() => this.selected()?.messages.find(message =>
    Number(message.id) === this.replyTargetId() && !message.unsent_at));
  replyTo(message: MessageRevision): void {
    this.replyTargetId.set(Number(message.id));
    if (this.replyTarget()?.internal) this.internalNote = true;
    this.threadDialog()?.nativeElement.querySelector<HTMLTextAreaElement>('#support-reply')?.focus();
  }
  onMessageRevised(update: MessageRevision): void {
    this.closeUnsentPhoto([update]);
    this.selected.update(row => row && {
      ...row, messages: row.messages.map(message =>
        Number(message.id) === Number(update.id) ? applyMessageRevision(message, update) : message),
    });
    this.support.refresh();
  }
  readonly admin=computed(()=>this.support.session.user()?.role==='admin');
  readonly selected=signal<SupportDetail|null>(null);readonly createOpen=signal(false);readonly busy=signal(false);readonly readingPhotos=signal(false);
  readonly detailLoading=signal(false);readonly error=signal('');readonly success=transientMessage();
  readonly discard=signal(false);readonly pendingStatus=signal<SupportTicket['status']|null>(null);
  readonly query=signal('');readonly statusFilter=signal('all');readonly categoryFilter=signal('all');readonly unreadOnly=signal(false);
  readonly categories=[{id:'account',label:'Account'},{id:'payments',label:'Payments'},{id:'booking_lease',label:'Booking / Lease'},{id:'property',label:'Property'},{id:'technical',label:'Technical issue'},{id:'other',label:'Other'}];
  readonly filtered=computed(()=>{const q=this.query().trim().toLowerCase();return this.support.tickets().filter(t=>(!this.admin()||!!t.is_archived===this.archiveView())&&(this.statusFilter()==='all'||t.status===this.statusFilter())&&(this.categoryFilter()==='all'||t.category===this.categoryFilter())&&(!this.unreadOnly()||Number(t.unread_count)>0)&&(!q||[t.subject,t.reference,t.requester_name,t.last_message].join(' ').toLowerCase().includes(q)));});
  readonly openCount=computed(()=>this.support.tickets().filter(t=>t.status!=='resolved').length);
  readonly video=signal<MessageVideo|null>(null);readonly videoBusy=signal(false);readonly videoUpload=viewChild(MessageVideoUploadComponent);
  readonly photos=signal<string[]>([]);readonly related=signal<SupportRelated[]>([]);readonly relatedError=signal('');
  subject='';category='';message='';relatedKey='';replyText='';internalNote=false;
  private createId=crypto.randomUUID();private replyId=crypto.randomUUID();private createSignature='';private replySignature='';private statusId=crypto.randomUUID();private detailSequence=0;private photoSequence=0;
  private lastRead=0;private opener?:HTMLElement;
  readonly createDialog=viewChild<ElementRef<HTMLDialogElement>>('createDialog');
  readonly threadDialog=viewChild<ElementRef<HTMLDialogElement>>('threadDialog');
  readonly threadBody=viewChild<ElementRef<HTMLElement>>('threadBody');
  private followNewest=true;
  readonly viewer=viewChild<RoomPhotosComponent>('viewer');readonly viewerPhotos=signal<string[]>([]);
  private viewedMessageId?: number;
  private closeUnsentPhoto(messages: readonly MessageRevision[]): void {
    if (this.viewedMessageId == null || !messages.some(message =>
      Number(message.id) === this.viewedMessageId && message.unsent_at)) return;
    this.viewer()?.closeViewer();
    this.viewerPhotos.set([]);
    this.viewedMessageId = undefined;
  }
  constructor(){
    effect(()=>{
      const account=this.accountKey();
      if(this.composerAccount!==account){
        this.composerAccount=account;this.createSequence++;this.photoSequence++;this.clearRecipientSearch();
        if(this.createOpen()){
          this.createDialog()?.nativeElement.close();this.createOpen.set(false);this.discard.set(false);this.busy.set(false);this.readingPhotos.set(false);this.videoBusy.set(false);
          this.subject=this.category=this.message=this.relatedKey='';this.photos.set([]);this.video.set(null);this.error.set('');
          this.createId=crypto.randomUUID();this.createSignature='';
        }
      }
    });
    effect(()=>{const dialog=this.stateDialog()?.nativeElement;if(dialog&&!dialog.open)dialog.showModal();});
    const stop=automaticRefresh(()=>{const s=this.selected();if(s&&!this.busy())this.loadDetail(s.id,true);});
    this.destroyRef.onDestroy(()=>{stop();this.detailSequence++;this.photoSequence++;this.recipientSequence++;this.createSequence++;clearTimeout(this.recipientTimer);});
  }
  ngOnChanges():void{if(this.requestedRecord)this.open(this.requestedRecord.id);}
  label(category:string):string{return this.categories.find(c=>c.id===category)?.label||category;}
  statusLabel(status:string):string{return status==='in_progress'?'In progress':status==='resolved'?'Resolved':'Open';}
  resetFilters():void{this.statusFilter.set('all');this.categoryFilter.set('all');this.unreadOnly.set(false);}
  openCreate(event:Event):void{
    if(this.busy())return;
    this.createSequence++;this.clearRecipientSearch();this.opener=event.currentTarget as HTMLElement;this.error.set('');this.photos.set([]);this.createOpen.set(true);this.related.set([]);this.relatedError.set('');
    if(!this.admin())this.support.related().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({next:rows=>this.related.set(rows),error:()=>this.relatedError.set('Related records could not be loaded. You can still submit without a link.')});
    afterNextRender(()=>{const dialog=this.createDialog()?.nativeElement;dialog?.showModal();dialog?.querySelector<HTMLInputElement>(this.admin()?'#support-recipient-search':'input[name=subject]')?.focus({preventScroll:true});},{injector:this.injector});
  }
  closeCreate(force=false):void{
    if(this.busy()||this.readingPhotos()||this.videoBusy())return;
    if(!force&&(this.subject.trim()||this.message.trim()||this.category||this.relatedKey||this.recipient()||this.recipientQuery().trim()||this.photos().length||this.video())){this.discard.set(true);return;}
    this.discard.set(false);this.videoUpload()?.clear();this.createDialog()?.nativeElement.close();this.createOpen.set(false);this.createSequence++;this.clearRecipientSearch();this.subject=this.category=this.message=this.relatedKey='';this.photos.set([]);this.error.set('');this.createId=crypto.randomUUID();this.opener?.focus();
  }
  async upload(event:Event|File[]):Promise<void>{
    const input=Array.isArray(event)?null:event.target as HTMLInputElement,files=Array.isArray(event)?event:[...(input?.files||[])];if(input)input.value='';
    if(!files.length)return;
    if(files.some(photoSelectionError)){this.error.set(files.map(photoSelectionError).find(Boolean)!);return;}
    if(files.length+this.photos().length>3||files.some(f=>!['image/jpeg','image/png','image/webp'].includes(f.type))){this.error.set('Choose up to 3 JPG, PNG or WebP images.');return;}
    this.readingPhotos.set(true);const sequence=++this.photoSequence;this.error.set('');
    try{const urls=await Promise.all(files.map(file => photoDataUrl(file, 10 * 1024 * 1024)));if(sequence===this.photoSequence&&!this.destroyRef.destroyed)this.photos.update(p=>[...p,...urls]);}
    catch(error) {if(sequence===this.photoSequence&&!this.destroyRef.destroyed)this.error.set(photoPreparationError(error));}
    finally{if(sequence===this.photoSequence&&!this.destroyRef.destroyed)this.readingPhotos.set(false);}
  }
  removePhoto(index:number):void{this.photos.update(p=>p.filter((_,i)=>i!==index));}
  enlarge(photos:readonly string[],index:number,event:Event,messageId?:number):void{this.viewedMessageId=messageId==null?undefined:Number(messageId);const opener=event.currentTarget as HTMLElement;this.viewerPhotos.set([...photos]);afterNextRender(()=>this.viewer()?.openAt(index,event,opener),{injector:this.injector});}
  submit():void{
    const recipient=this.recipient(),admin=this.admin(),account=this.accountKey();
    if(this.busy()||this.readingPhotos()||this.videoBusy()||!this.category||this.subject.trim().length<3||this.message.trim().length<10||(admin&&!recipient))return;
    const linked=this.related().find(r=>r.type+':'+r.id===this.relatedKey);
    const signature=JSON.stringify([this.subject,this.category,this.message,this.relatedKey,this.photos(),this.video()?.id,admin?recipient?.id:null]);
    if(this.createSignature&&this.createSignature!==signature)this.createId=crypto.randomUUID();this.createSignature=signature;
    const sequence=++this.createSequence;this.busy.set(true);this.error.set('');
    const body={clientRequestId:this.createId,subject:this.subject,category:this.category,message:this.message,photos:this.photos(),...(this.video()?{videoId:this.video()!.id}:{})};
    const request=admin?this.support.contactUser({...body,recipientId:recipient!.id}):this.support.create({...body,...(linked?{relatedType:linked.type,relatedId:Number(linked.id)}:{})});
    request.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next:row=>{if(sequence!==this.createSequence||account!==this.accountKey())return;this.busy.set(false);this.videoUpload()?.clear(true);this.closeCreate(true);this.archiveView.set(false);this.resetFilters();this.query.set('');this.support.refresh();this.success.set(admin?'Message sent to '+recipient!.full_name+'.':row.reference+' sent to KALIrent Support.');this.open(row.id);},
      error:e=>{if(sequence!==this.createSequence||account!==this.accountKey())return;this.busy.set(false);this.error.set(e.error?.message||'Could not send your message. Your draft is kept; try again.');}
    });
  }
  open(id:number,event?:Event):void{
    if(this.busy())return;this.opener=event?.currentTarget as HTMLElement||this.opener;this.detailLoading.set(true);this.error.set('');this.selected.set(null);this.replyTargetId.set(null);this.replyText='';this.internalNote=false;this.photos.set([]);this.lastRead=0;this.replyId=crypto.randomUUID();this.loadDetail(id);
  }
  private loadDetail(id:number,background=false):void{
    const sequence=++this.detailSequence;
    const followNewest=!background||this.isNearBottom();
    const previousLast=this.selected()?.messages.at(-1)?.id;
    this.support.detail(id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({next:row=>{
      if (sequence !== this.detailSequence) return;
      const previous = this.selected();
      const existing = new Map(previous && Number(previous.id) === Number(row.id)
        ? previous.messages.map(message => [Number(message.id), message]) : []);
      const messages = row.messages.map(message => {
        const old = existing.get(Number(message.id));
        return old && (old.message_revision ?? 0) > (message.message_revision ?? 0) ? old : message;
      });
      this.closeUnsentPhoto(messages);
      this.selected.set({ ...row, messages });
      this.detailLoading.set(false);
      afterNextRender(()=>{
        if(sequence!==this.detailSequence||this.selected()?.id!==row.id)return;
        const dialog=this.threadDialog()?.nativeElement;
        if(!background&&dialog&&!dialog.open)dialog.showModal();
        if(followNewest&&(!background||previousLast!==row.messages.at(-1)?.id)){this.followNewest=true;this.scrollToNewest();}
        if(document.visibilityState==='visible'&&dialog?.open)this.markRead(row);
      },{injector:this.injector});
    },error:e=>{if(sequence!==this.detailSequence)return;this.detailLoading.set(false);this.error.set(e.error?.message||'Could not load this conversation.');}});
  }
  private isNearBottom():boolean {
    const body=this.threadBody()?.nativeElement;
    return !body||body.scrollHeight-body.scrollTop-body.clientHeight<=48;
  }
  trackConversationScroll():void {this.followNewest=this.isNearBottom();}
  private scrollToNewest():void {
    const body=this.threadBody()?.nativeElement;
    if(body)body.scrollTop=body.scrollHeight;
  }
  attachmentLoaded():void {if(this.followNewest)this.scrollToNewest();}
  private markRead(row:SupportDetail):void{const last=Number(row.messages.at(-1)?.id)||0;if(last>this.lastRead){this.lastRead=last;this.support.read(row.id,last);this.activity.open('support',Number(row.id));}}
  closeThread(force=false):void{
    if(this.busy()||this.readingPhotos()||this.videoBusy())return;
    if(!force&&(this.replyText.trim()||this.photos().length||this.video())){this.discard.set(true);return;}
    this.discard.set(false);this.videoUpload()?.clear();this.detailSequence++;this.threadDialog()?.nativeElement.close();this.selected.set(null);this.replyTargetId.set(null);this.replyText='';this.photos.set([]);this.error.set('');this.stateDialog()?.nativeElement.close();this.opener?.focus();if(this.threadOnly)this.conversationClosed.emit();
  }
  discardDraft():void{if(this.createOpen())this.closeCreate(true);else this.closeThread(true);}
  sendReply():void{
    const row=this.selected();if(!row||this.busy()||this.readingPhotos()||this.videoBusy()||!this.replyText.trim())return;const replyToId=this.replyTarget()?.id;const signature=JSON.stringify([this.replyText,this.photos(),this.video()?.id,this.internalNote,replyToId]);if(this.replySignature&&this.replySignature!==signature)this.replyId=crypto.randomUUID();this.replySignature=signature;this.busy.set(true);this.error.set('');
    this.support.reply(row.id,{clientRequestId:this.replyId,message:this.replyText,photos:this.photos(),...(this.video()?{videoId:this.video()!.id}:{}),internal:this.admin()&&(this.internalNote||!!this.replyTarget()?.internal),...(replyToId?{replyToId}:{})}).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({next:()=>{this.busy.set(false);this.replyText='';this.replyTargetId.set(null);this.photos.set([]);this.videoUpload()?.clear(true);this.internalNote=false;this.replyId=crypto.randomUUID();this.loadDetail(row.id);this.support.refresh();this.success.set('Message saved.');},error:e=>{this.busy.set(false);this.error.set(e.error?.message||'Could not send the message. Your draft is kept.');}});
  }
  requestStatus(status:SupportTicket['status']):void{this.statusId=crypto.randomUUID();this.pendingStatus.set(status);}
  saveStatus():void{
    const row=this.selected(),status=this.pendingStatus();if(!row||!status||this.busy())return;this.busy.set(true);this.error.set('');
    this.support.status(row.id,{status,expectedVersion:Number(row.version),clientRequestId:this.statusId}).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({next:()=>{this.busy.set(false);this.pendingStatus.set(null);this.loadDetail(row.id);this.support.refresh();this.success.set('Request '+this.statusLabel(status).toLowerCase()+'.');},error:e=>{this.busy.set(false);this.pendingStatus.set(null);this.error.set(e.error?.message||'Could not update this request.');if(e.status===409)this.loadDetail(row.id,true);}});
  }
  cancel(event:Event,create=false):void{event.preventDefault();create?this.closeCreate():this.closeThread();}
}
