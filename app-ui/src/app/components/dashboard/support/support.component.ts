import { photoDataUrl, photoSelectionError, photoPreparationError } from '../../../services/photo-preparation';
import {ReservationPaymentComponent} from '../../shared/reservation-payment/reservation-payment.component';
import { CompactComposerDirective } from '../../shared/message-video/compact-composer.directive';
import { MessageVideoUploadComponent } from '../../shared/message-video/message-video-upload.component';
import { MessageVideoPlayerComponent } from '../../shared/message-video/message-video-player.component';
import { MessageVideo } from '../../../services/message-media.service';
import { ActionConfirmationComponent } from '../shared/action-confirmation/action-confirmation.component';
import { CommonModule } from '@angular/common';
import { Component, DestroyRef, ElementRef, Injector, Input, OnChanges, Output, EventEmitter, effect, afterNextRender, computed, inject, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { SupportService, SupportDetail, SupportRelated, SupportTicket } from '../../../services/support.service';
import { RecordActivityService } from '../../../services/record-activity.service';
import { automaticRefresh } from '../../../services/automatic-refresh';
import { transientMessage } from '../../../services/transient-message';
import { ResponsiveFiltersComponent } from '../shared/responsive-filters/responsive-filters.component';
import { RoomPhotosComponent } from '../shared/room-photos/room-photos.component';
import { EditorConfirmationComponent } from '../shared/editor-confirmation/editor-confirmation.component';
@Component({selector:'app-customer-support',imports: [ReservationPaymentComponent,CompactComposerDirective,MessageVideoUploadComponent,MessageVideoPlayerComponent,ActionConfirmationComponent,CommonModule,FormsModule,ResponsiveFiltersComponent,RoomPhotosComponent,EditorConfirmationComponent],templateUrl:'./support.component.html',styleUrls:['./support.component.css','./support-dialogs.css','./support-dialogs-section-2.css','./support-dialogs-section-3.css','./support-admin.css']})
export class SupportComponent implements OnChanges {
  readonly support=inject(SupportService);readonly activity=inject(RecordActivityService);
  private readonly destroyRef=inject(DestroyRef);private readonly injector=inject(Injector);
  @Input() threadOnly=false;
  @Output() readonly conversationClosed=new EventEmitter<void>();
  readonly stateDialog=viewChild<ElementRef<HTMLDialogElement>>('stateDialog');
  @Input() requestedRecord:{id:number;sequence:number}|null=null;
  readonly archiveView=signal(false);
  readonly archivedCount=computed(()=>this.support.tickets().filter(t=>t.is_archived).length);
  readonly inboxAction=signal<'archive'|'restore'|'delete'|null>(null);
  readonly inboxError=signal('');
  requestInboxAction(action:'archive'|'restore'|'delete'):void{if(!this.admin()||this.busy()||this.readingPhotos()||this.videoBusy()||this.replyText.trim()||this.photos().length||this.video())return;this.inboxError.set('');this.inboxAction.set(action);}
  saveInboxAction():void{const row=this.selected(),action=this.inboxAction();if(!this.admin()||!row||!action||this.busy())return;this.busy.set(true);this.inboxError.set('');const request=action==='delete'?this.support.deleteConversation(Number(row.id)):this.support.archive(Number(row.id),action==='archive');request.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({next:()=>{this.busy.set(false);this.inboxAction.set(null);this.closeThread(true);},error:e=>{this.busy.set(false);this.inboxError.set(e.error?.message||'Could not update this conversation. Try again.');}});}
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
  constructor(){
    effect(()=>{const dialog=this.stateDialog()?.nativeElement;if(dialog&&!dialog.open)dialog.showModal();});
    const stop=automaticRefresh(()=>{const s=this.selected();if(s&&!this.busy())this.loadDetail(s.id,true);});
    this.destroyRef.onDestroy(()=>{stop();this.detailSequence++;this.photoSequence++;});
  }
  ngOnChanges():void{if(this.requestedRecord)this.open(this.requestedRecord.id);}
  label(category:string):string{return this.categories.find(c=>c.id===category)?.label||category;}
  statusLabel(status:string):string{return status==='in_progress'?'In progress':status==='resolved'?'Resolved':'Open';}
  resetFilters():void{this.statusFilter.set('all');this.categoryFilter.set('all');this.unreadOnly.set(false);}
  openCreate(event:Event):void{
    this.opener=event.currentTarget as HTMLElement;this.error.set('');this.photos.set([]);this.createOpen.set(true);this.related.set([]);this.relatedError.set('');
    this.support.related().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({next:rows=>this.related.set(rows),error:()=>this.relatedError.set('Related records could not be loaded. You can still submit without a link.')});
    afterNextRender(()=>{this.createDialog()?.nativeElement.showModal();},{injector:this.injector});
  }
  closeCreate(force=false):void{
    if(this.busy()||this.readingPhotos()||this.videoBusy())return;
    if(!force&&(this.subject.trim()||this.message.trim()||this.category||this.relatedKey||this.photos().length||this.video())){this.discard.set(true);return;}
    this.discard.set(false);this.videoUpload()?.clear();this.createDialog()?.nativeElement.close();this.createOpen.set(false);this.subject=this.category=this.message=this.relatedKey='';this.photos.set([]);this.error.set('');this.createId=crypto.randomUUID();this.opener?.focus();
  }
  async upload(event:Event|File[]):Promise<void>{
    const input=Array.isArray(event)?null:event.target as HTMLInputElement,files=Array.isArray(event)?event:[...(input?.files||[])];if(input)input.value='';
    if(!files.length)return;
    if(files.some(photoSelectionError)){this.error.set(files.map(photoSelectionError).find(Boolean)!);return;}
    if(files.length+this.photos().length>3||files.some(f=>!['image/jpeg','image/png','image/webp'].includes(f.type))){this.error.set('Choose up to 3 JPG, PNG or WebP images.');return;}
    this.readingPhotos.set(true);const sequence=++this.photoSequence;this.error.set('');
    try{const urls=await Promise.all(files.map(file => photoDataUrl(file, 10 * 1024 * 1024)));if(sequence===this.photoSequence&&!this.destroyRef.destroyed)this.photos.update(p=>[...p,...urls]);}
    catch(error) {if(!this.destroyRef.destroyed)this.error.set(photoPreparationError(error));}
    finally{if(!this.destroyRef.destroyed)this.readingPhotos.set(false);}
  }
  removePhoto(index:number):void{this.photos.update(p=>p.filter((_,i)=>i!==index));}
  enlarge(photos:readonly string[],index:number,event:Event):void{const opener=event.currentTarget as HTMLElement;this.viewerPhotos.set([...photos]);afterNextRender(()=>this.viewer()?.openAt(index,event,opener),{injector:this.injector});}
  submit():void{
    if(this.busy()||this.readingPhotos()||this.videoBusy()||!this.category||this.subject.trim().length<3||this.message.trim().length<10)return;
    const linked=this.related().find(r=>r.type+':'+r.id===this.relatedKey);const signature=JSON.stringify([this.subject,this.category,this.message,this.relatedKey,this.photos(),this.video()?.id]);if(this.createSignature&&this.createSignature!==signature)this.createId=crypto.randomUUID();this.createSignature=signature;this.busy.set(true);this.error.set('');
    this.support.create({clientRequestId:this.createId,subject:this.subject,category:this.category,message:this.message,photos:this.photos(),...(this.video()?{videoId:this.video()!.id}:{}),...(linked?{relatedType:linked.type,relatedId:Number(linked.id)}:{})}).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({next:row=>{this.busy.set(false);this.videoUpload()?.clear(true);this.closeCreate(true);this.support.refresh();this.success.set(row.reference+' sent to KALIrent Support.');this.open(row.id);},error:e=>{this.busy.set(false);this.error.set(e.error?.message||'Could not send your request. Your draft is kept; try again.');}});
  }
  open(id:number,event?:Event):void{
    if(this.busy())return;this.opener=event?.currentTarget as HTMLElement||this.opener;this.detailLoading.set(true);this.error.set('');this.selected.set(null);this.replyText='';this.internalNote=false;this.photos.set([]);this.lastRead=0;this.replyId=crypto.randomUUID();this.loadDetail(id);
  }
  private loadDetail(id:number,background=false):void{
    const sequence=++this.detailSequence;
    const followNewest=!background||this.isNearBottom();
    const previousLast=this.selected()?.messages.at(-1)?.id;
    this.support.detail(id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({next:row=>{
      if(sequence!==this.detailSequence)return;this.selected.set(row);this.detailLoading.set(false);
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
    this.discard.set(false);this.videoUpload()?.clear();this.detailSequence++;this.threadDialog()?.nativeElement.close();this.selected.set(null);this.replyText='';this.photos.set([]);this.error.set('');this.stateDialog()?.nativeElement.close();this.opener?.focus();if(this.threadOnly)this.conversationClosed.emit();
  }
  discardDraft():void{if(this.createOpen())this.closeCreate(true);else this.closeThread(true);}
  sendReply():void{
    const row=this.selected();if(!row||this.busy()||this.readingPhotos()||this.videoBusy()||!this.replyText.trim())return;const signature=JSON.stringify([this.replyText,this.photos(),this.video()?.id,this.internalNote]);if(this.replySignature&&this.replySignature!==signature)this.replyId=crypto.randomUUID();this.replySignature=signature;this.busy.set(true);this.error.set('');
    this.support.reply(row.id,{clientRequestId:this.replyId,message:this.replyText,photos:this.photos(),...(this.video()?{videoId:this.video()!.id}:{}),internal:this.admin()&&this.internalNote}).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({next:()=>{this.busy.set(false);this.replyText='';this.photos.set([]);this.videoUpload()?.clear(true);this.internalNote=false;this.replyId=crypto.randomUUID();this.loadDetail(row.id);this.support.refresh();this.success.set('Message saved.');},error:e=>{this.busy.set(false);this.error.set(e.error?.message||'Could not send the message. Your draft is kept.');}});
  }
  requestStatus(status:SupportTicket['status']):void{this.statusId=crypto.randomUUID();this.pendingStatus.set(status);}
  saveStatus():void{
    const row=this.selected(),status=this.pendingStatus();if(!row||!status||this.busy())return;this.busy.set(true);this.error.set('');
    this.support.status(row.id,{status,expectedVersion:Number(row.version),clientRequestId:this.statusId}).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({next:()=>{this.busy.set(false);this.pendingStatus.set(null);this.loadDetail(row.id);this.support.refresh();this.success.set('Request '+this.statusLabel(status).toLowerCase()+'.');},error:e=>{this.busy.set(false);this.pendingStatus.set(null);this.error.set(e.error?.message||'Could not update this request.');if(e.status===409)this.loadDetail(row.id,true);}});
  }
  cancel(event:Event,create=false):void{event.preventDefault();create?this.closeCreate():this.closeThread();}
}
