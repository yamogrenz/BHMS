import { MessageRecordComponent } from '../shared/message-owner/message-record.component';
import { DashboardTeamInboxComponent } from '../property-team/dashboard-team-inbox.component';
import { MessageQuoteComponent } from '../shared/message-actions/message-quote.component';
import { MessageActionsComponent } from '../shared/message-actions/message-actions.component';
import { MessageRevision, applyMessageRevision } from '../../services/message-revision';
import { LoadingSkeletonComponent } from '../shared/loading-skeleton/loading-skeleton.component';
import { photoDataUrl, photoSelectionError, photoPreparationError } from '../../services/photo-preparation';
import { CompactComposerDirective } from '../shared/message-video/compact-composer.directive';
import { MessageVideoUploadComponent } from '../shared/message-video/message-video-upload.component';
import { MessageVideoPlayerComponent } from '../shared/message-video/message-video-player.component';
import { MessageVideo } from '../../services/message-media.service';
import { ActionConfirmationComponent } from '../dashboard/shared/action-confirmation/action-confirmation.component';
import { RoomPhotosComponent } from '../dashboard/shared/room-photos/room-photos.component';
import { ResponsiveFiltersComponent } from '../dashboard/shared/responsive-filters/responsive-filters.component';
import { ProfileAvatarComponent } from '../shared/profile-avatar/profile-avatar.component';
import { automaticRefresh } from '../../services/automatic-refresh';
import { CommonModule } from '@angular/common';
import {
  Component,
  Input, Output, EventEmitter,
  ElementRef,
  OnDestroy,
  OnInit,
  ViewChild,
  computed,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { Subscription, map, switchMap, timeout } from 'rxjs';
import { AuthSessionService } from '../../services/auth-session.service';
import {
  ChatContact,
  ChatMessage,
  Conversation,
  MessagingService,
} from '../../services/messaging.service';

@Component({
  selector: 'app-messages',
  standalone: true,
  imports: [MessageRecordComponent, DashboardTeamInboxComponent, MessageActionsComponent, MessageQuoteComponent, LoadingSkeletonComponent, CompactComposerDirective,MessageVideoUploadComponent,MessageVideoPlayerComponent,ActionConfirmationComponent,RoomPhotosComponent, ResponsiveFiltersComponent, ProfileAvatarComponent, CommonModule, FormsModule],
  templateUrl: './messages.component.html',
  styleUrls: ['./messages.component.css', './messages-compose.css'],
})
export class MessagesComponent implements OnInit, OnDestroy {
  @Input() embedded=false;
  @Input() conversationId:number|null=null;
  @Output() readonly dismissRequested=new EventEmitter<void>();
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  readonly chat = inject(MessagingService);
  readonly session = inject(AuthSessionService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly subscriptions = new Subscription();
  private stopAutoRefresh?: () => void;
  private epoch = 0;
  private lastFetchedId = 0;
  private lastReadId = 0;
  private fetching = false;
  private followAttachments = true;
  private reading = false;
  private directoryEpoch = 0;
  private directoryTimer?: ReturnType<typeof setTimeout>;
  private deleteFocusTimer?: ReturnType<typeof setTimeout>;
  private deleteReturnFocus?: HTMLElement;
  @ViewChild('deleteDialog') private deleteDialog?: ElementRef<HTMLDialogElement>;
  readonly teamView = signal(false);
  openTeamInbox() {
    void this.router.navigate([], {relativeTo:this.route,queryParams:{tab:'messages',inbox:'team'}});
  }
  readonly archiveView = signal(false);
  readonly archivedCount = computed(
    () => this.chat.conversations().filter((chat) => chat.is_archived).length,
  );
  readonly directory = signal<ChatContact[]>([]);
  readonly directoryLoading = signal(false);
  readonly directoryError = signal('');
  readonly menuId = signal<number | null>(null);
  readonly conversationBusy = signal<number | null>(null);
  readonly conversationError = signal('');
  readonly archiving=signal<Conversation|null>(null);
  readonly archiveError=signal('');
  requestArchive(conversation:Conversation):void{if(this.conversationBusy()||this.sending()||(this.embedded&&(this.draft.trim()||this.hasAttachments()||this.attachmentBusy())))return;this.menuId.set(null);this.archiveError.set('');this.archiving.set(conversation);}
  cancelArchive():void{if(this.conversationBusy())return;this.archiving.set(null);this.archiveError.set('');}
  confirmArchive():void{const conversation=this.archiving();if(conversation)this.archiveConversation(conversation);}
  readonly deleting = signal<Conversation | null>(null);
  readonly deleteError = signal('');
  private contactEpoch = 0;
  private composeEpoch = 0;
  private composeFocusTimer?: ReturnType<typeof setTimeout>;
  private pendingCompose?: { contactId: number; body: string; key: string; attachmentKey:string };
  @ViewChild('recipientInput')
  private recipientInput?: ElementRef<HTMLInputElement>;
  @ViewChild('newMessageBody')
  private newMessageBody?: ElementRef<HTMLTextAreaElement>;
  readonly recipient = signal<ChatContact | null>(null);
  readonly contactsLoading = signal(false);
  readonly composeError = signal('');
  newDraft = '';
  private pendingSend?: { chatId: number; body: string; key: string; attachmentKey:string };
  @ViewChild('messageScroll') private messageScroll?: ElementRef<HTMLElement>;
  readonly selectedId = signal<number | null>(null);
  readonly activeChat = computed(() =>
    this.chat.conversations().find((chat) => chat.id === this.selectedId()),
  );
  readonly messages = signal<ChatMessage[]>([]);
  readonly replyTargetId = signal<number | null>(null);
  readonly replyTarget = computed(() => this.messages().find(message => message.id === this.replyTargetId() && !message.unsent_at));
  replyTo(message: MessageRevision): void {
    this.replyTargetId.set(Number(message.id));
    this.host.nativeElement.querySelector<HTMLTextAreaElement>('.message-composer textarea')?.focus();
  }
  readonly contacts = signal<ChatContact[]>([]);
  readonly composing = signal(false);
  readonly creatingChat = signal(false);
  readonly sending = signal(false);
  readonly initialLoading = signal(false);
  readonly loadingOlder = signal(false);
  readonly hasOlder = signal(false);
  readonly jumpVisible = signal(false);
  readonly error = signal('');
  readonly contactsError = signal('');
  readonly attachedPhotos=signal<string[]>([]);readonly readingPhotos=signal(false);readonly video=signal<MessageVideo|null>(null);readonly videoBusy=signal(false);
  @ViewChild(MessageVideoUploadComponent) videoUpload?:MessageVideoUploadComponent;
  hasAttachments():boolean{return this.attachedPhotos().length>0||!!this.video();}
  attachmentBusy():boolean{return this.readingPhotos()||this.videoBusy();}
  private attachmentKey():string{return JSON.stringify([this.attachedPhotos(),this.video()?.id]);}
  async choosePhotos(event:Event|File[]):Promise<void>{
    const input=Array.isArray(event)?null:event.target as HTMLInputElement,files=Array.isArray(event)?event:Array.from(input?.files||[]);if(input)input.value='';if(!files.length||this.sending()||this.readingPhotos())return;
    if(files.some(photoSelectionError)){this.error.set(files.map(photoSelectionError).find(Boolean)!);return;}
    if(files.length+this.attachedPhotos().length>3||files.some(f=>!f.size||!['image/jpeg','image/png','image/webp'].includes(f.type))){this.error.set('Choose up to 3 JPG, PNG or WebP photos.');return;}
    const epoch=this.epoch;this.readingPhotos.set(true);this.error.set('');try{const urls=await Promise.all(files.map(file => photoDataUrl(file, 10 * 1024 * 1024)));if(epoch===this.epoch)this.attachedPhotos.update(p=>[...p,...urls]);}catch(error) {if(epoch===this.epoch)this.error.set(photoPreparationError(error));}finally{if(epoch===this.epoch)this.readingPhotos.set(false);}
  }
  removePhoto(index:number):void{if(!this.sending())this.attachedPhotos.update(p=>p.filter((_,i)=>i!==index));}
  draft = '';
  query = '';
  contactQuery = '';

  ngOnInit(): void {
    this.chat.refresh();
    if(this.embedded) this.selectConversation(this.conversationId);
    else this.subscriptions.add(this.route.queryParamMap.subscribe(params=>{
      const id=Number(params.get('conversation'));
      this.teamView.set(params.get('inbox')==='team' && !id);
      this.selectConversation(Number.isSafeInteger(id)&&id>0?id:null);
    }));
    this.stopAutoRefresh = automaticRefresh(() => this.fetchMessages());
  }
  private selectConversation(selected:number|null):void {
    if (selected === this.selectedId()) return;
    this.resetNewMessage();
    this.epoch++;
    this.fetching = false;
    this.reading = false;
    this.loadingOlder.set(false);
    this.initialLoading.set(false);
    this.sending.set(false);
    this.videoUpload?.clear();this.attachedPhotos.set([]);this.readingPhotos.set(false);
    this.followAttachments = true;
    this.selectedId.set(selected);
    this.messages.set([]);
    this.replyTargetId.set(null);
    this.lastFetchedId = this.lastReadId = 0;
    this.draft = '';
    this.pendingSend = undefined;
    this.error.set('');
    this.hasOlder.set(false);
    this.jumpVisible.set(false);
    if (selected) this.fetchMessages(true);
  }
  ngOnDestroy(): void {
    this.directoryEpoch++;
    if (this.directoryTimer) clearTimeout(this.directoryTimer);
    if (this.deleteFocusTimer) clearTimeout(this.deleteFocusTimer);
    this.deleteDialog?.nativeElement.close?.();
    this.composeEpoch++;
    if (this.composeFocusTimer) clearTimeout(this.composeFocusTimer);
    this.epoch++;
    this.contactEpoch++;
    this.subscriptions.unsubscribe();
    this.stopAutoRefresh?.();
  }
  filteredChats(): Conversation[] {
    const query = this.query.trim().toLowerCase();
    return this.chat
      .conversations()
      .filter((chat) => !!chat.is_archived === this.archiveView())
      .filter((chat) =>
        `${chat.contact_name} ${chat.last_message ?? ''}`.toLowerCase().includes(query),
      );
  }
  searchChats(query: string): void {
    this.query = query;
    const epoch = ++this.directoryEpoch;
    if (this.directoryTimer) clearTimeout(this.directoryTimer);
    this.directory.set([]);
    this.directoryError.set('');
    this.directoryLoading.set(!!query.trim());
    if (!query.trim()) return;
    this.directoryTimer = setTimeout(() => {
      this.subscriptions.add(
        this.chat
          .contacts(query)
          .pipe(timeout(15_000))
          .subscribe({
            next: (contacts) => {
              if (epoch === this.directoryEpoch) {
                this.directory.set(contacts);
                this.directoryLoading.set(false);
              }
            },
            error: (error) => {
              if (epoch === this.directoryEpoch) {
                this.directoryLoading.set(false);
                this.directoryError.set(
                  error.error?.message ?? 'Could not search people. Please try again.',
                );
              }
            },
          }),
      );
    }, 250);
  }
  contactLabel(type?: string): string {
    switch (type) {
      case 'manager': return 'Manager';
      case 'owner': return 'Property owner';
      case 'tenant': return 'Tenant';
      default: return '';
    }
  }
  messagePerson(contact: ChatContact): void {
    if (this.creatingChat()) return;
    this.newMessage();
    this.selectRecipient(contact);
  }
  toggleMenu(id: number): void {
    this.menuId.set(this.menuId() === id ? null : id);
  }
  setArchiveView(archived: boolean): void {
    this.archiveView.set(archived);
    this.menuId.set(null);
  }
  archiveConversation(conversation: Conversation): void {
    if (this.conversationBusy()) return;
    this.conversationBusy.set(conversation.id);
    this.conversationError.set('');
    this.subscriptions.add(
      this.chat.archive(conversation.id, !conversation.is_archived).subscribe({
        next: () => {
          this.conversationBusy.set(null);
          this.menuId.set(null);
          this.archiving.set(null);
          if (this.selectedId() === conversation.id) this.backToInbox();
        },
        error: (error) => {
          this.conversationBusy.set(null);
          this.archiveError.set(error.error?.message ?? 'Could not update this conversation. Try again.');
          this.conversationError.set(
            error.error?.message ?? 'Could not update this conversation. Please try again.',
          );
        },
      }),
    );
  }
  requestDelete(conversation: Conversation): void {
    if (this.conversationBusy() || this.sending() || (this.embedded && (this.draft.trim()||this.hasAttachments()||this.attachmentBusy()))) return;
    this.deleteReturnFocus = document.activeElement as HTMLElement;
    this.deleting.set(conversation);
    this.deleteError.set('');
    this.menuId.set(null);
    this.deleteDialog?.nativeElement.showModal?.();
    this.deleteFocusTimer = setTimeout(() =>
      this.deleteDialog?.nativeElement
        .querySelector<HTMLButtonElement>('.keep-conversation')
        ?.focus(),
    );
  }
  cancelDelete(): void {
    if (this.conversationBusy()) return;
    this.deleteDialog?.nativeElement.close?.();
    this.deleting.set(null);
    this.deleteError.set('');
    if (this.deleteReturnFocus?.isConnected) this.deleteReturnFocus.focus();
  }
  deleteBackdrop(event: MouseEvent): void {
    // Popup cards are dismissed through their explicit controls.
    event.stopPropagation();
  }
  confirmDelete(): void {
    const conversation = this.deleting();
    if (!conversation || this.conversationBusy()) return;
    this.conversationBusy.set(conversation.id);
    this.subscriptions.add(
      this.chat.deleteConversation(conversation.id).subscribe({
        next: () => {
          this.conversationBusy.set(null);
          this.cancelDelete();
          if (this.selectedId() === conversation.id) this.backToInbox();
        },
        error: (error) => {
          this.conversationBusy.set(null);
          this.deleteError.set(
            error.error?.message ?? 'Could not delete this conversation. Please try again.',
          );
        },
      }),
    );
  }
  openChat(id: number): void {
    if (this.creatingChat()) return;
    this.menuId.set(null);
    this.resetNewMessage();
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { tab: 'messages', conversation: id },
      queryParamsHandling: 'merge',
    });
  }
  backToInbox(): void {
    if(this.embedded){this.dismissRequested.emit();return;}
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { conversation: null },
      queryParamsHandling: 'merge',
    });
  }
  newMessage(): void {
    if (this.creatingChat()) return;
    if (!this.composing()) {
      this.resetNewMessage();
      this.composing.set(true);
      this.loadContacts();
    }
    this.focusComposeField();
  }
  private resetNewMessage(): void {
    this.composeEpoch++;
    this.contactEpoch++;
    if (this.composeFocusTimer) clearTimeout(this.composeFocusTimer);
    this.videoUpload?.clear();this.attachedPhotos.set([]);this.readingPhotos.set(false);
    this.composing.set(false);
    this.creatingChat.set(false);
    this.recipient.set(null);
    this.contactQuery = '';
    this.newDraft = '';
    this.pendingCompose = undefined;
    this.contacts.set([]);
    this.contactsLoading.set(false);
    this.contactsError.set('');
    this.composeError.set('');
  }
  closeNewMessage(): void {
    if (this.creatingChat()) return;
    this.resetNewMessage();
    this.fetchMessages();
  }
  private focusComposeField(): void {
    if (this.composeFocusTimer) clearTimeout(this.composeFocusTimer);
    this.composeFocusTimer = setTimeout(() => {
      if (this.composing()) {
        (this.recipient() ? this.newMessageBody : this.recipientInput)?.nativeElement.focus();
      }
    });
  }
  selectRecipient(contact: ChatContact): void {
    if (this.creatingChat()) return;
    this.recipient.set(contact);
    this.composeError.set('');
    this.focusComposeField();
  }
  changeRecipient(): void {
    if (this.creatingChat()) return;
    this.recipient.set(null);
    this.contactQuery = '';
    this.loadContacts();
    this.focusComposeField();
  }
  loadContacts(): void {
    const epoch = ++this.contactEpoch;
    const query = this.contactQuery.trim();
    this.contacts.set([]);
    this.contactsError.set('');
    this.contactsLoading.set(!!query);
    if (!query) return;
    this.subscriptions.add(
      this.chat
        .contacts(query)
        .pipe(timeout(15_000))
        .subscribe({
          next: (contacts) => {
            if (epoch === this.contactEpoch) {
              this.contacts.set(
                contacts.filter((contact) =>
                  contact.full_name.toLowerCase().includes(query.toLowerCase()),
                ),
              );
              this.contactsLoading.set(false);
            }
          },
          error: (error) => {
            if (epoch === this.contactEpoch) {
              this.contactsLoading.set(false);
              this.contactsError.set(
                error.error?.message ?? 'Could not load contacts. Please try again.',
              );
            }
          },
        }),
    );
  }
  sendNewMessage(): void {
    const contact = this.recipient();
    const body = this.newDraft.trim();
    if (!this.composing() || !contact || (!body&&!this.hasAttachments()) || body.length > 5000 || this.creatingChat()||this.attachmentBusy()) return;
    const epoch = this.composeEpoch;
    const pending =
      this.pendingCompose?.contactId === contact.id && this.pendingCompose.body === body && this.pendingCompose.attachmentKey===this.attachmentKey()
        ? this.pendingCompose
        : { contactId: contact.id, body, key: crypto.randomUUID(), attachmentKey:this.attachmentKey() };
    this.pendingCompose = pending;
    this.creatingChat.set(true);
    this.composeError.set('');
    this.subscriptions.add(
      this.chat
        .startConversation(contact.public_id || contact.id)
        .pipe(
          switchMap((id) => (this.hasAttachments()?this.chat.send(id,body,pending.key,this.attachedPhotos(),this.video()?.id):this.chat.send(id,body,pending.key)).pipe(map(() => id))),
          timeout(15_000),
        )
        .subscribe({
          next: (id) => {
            if (epoch !== this.composeEpoch) return;
            this.creatingChat.set(false);
            this.videoUpload?.clear(true);this.attachedPhotos.set([]);
            this.openChat(id);
            this.chat.refresh();
            if (this.selectedId() === id) this.fetchMessages();
          },
          error: (error) => {
            if (epoch !== this.composeEpoch) return;
            this.creatingChat.set(false);
            this.composeError.set(
              error.error?.message ?? 'Message was not sent. Your text is saved; please try again.',
            );
          },
        }),
    );
  }
  initials(name: string): string {
    return name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0])
      .join('')
      .toUpperCase();
  }
  photo(value?: string): string | null {
    return value
      ? /^(https?:|data:)/.test(value)
        ? value
        : `http://localhost:5000${value.startsWith('/') ? '' : '/'}${value}`
      : null;
  }
  hideFailedPhoto(event: Event): void {
    (event.target as HTMLImageElement).style.display = 'none';
  }
  isOwn(message: ChatMessage): boolean {
    return message.sender_id === Number(this.session.user()?.id);
  }
  currentUserId(): number {
    return Number(this.session.user()?.id);
  }
  dayBreak(index: number): boolean {
    const messages = this.messages();
    return (
      index === 0 ||
      new Date(messages[index].created_at).toDateString() !==
        new Date(messages[index - 1].created_at).toDateString()
    );
  }
  private merge(incoming: ChatMessage[]): void {
    this.messages.update((messages) => {
      const byId = new Map(messages.map(message => [message.id, message]));
      for (const message of incoming) {
        const previous = byId.get(message.id);
        if (message.update_only) {
          if (previous) byId.set(message.id, applyMessageRevision(previous, message));
        } else if (!previous || (message.message_revision ?? 0) >= (previous.message_revision ?? 0)) {
          byId.set(message.id, message);
        }
      }
      return Array.from(byId.values()).sort((a, b) => a.id - b.id);
    });
  }
  onMessageRevised(update: MessageRevision): void {
    this.messages.update(messages => messages.map(message =>
      Number(update.id) === message.id ? applyMessageRevision(message, update) : message));
    this.chat.refresh();
  }
  private atBottom(): boolean {
    const scroll = this.messageScroll?.nativeElement;
    return !scroll || scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 100;
  }
  scrollToBottom(): void {
    const epoch = this.epoch;
    setTimeout(() => {
      if (epoch === this.epoch) {
        const scroll = this.messageScroll?.nativeElement;
        if (scroll) scroll.scrollTop = scroll.scrollHeight;
        this.followAttachments = true;
        this.jumpVisible.set(false);
      }
    });
  }
  fetchMessages(initial = false): void {
    const id = this.selectedId();
    if (!id || this.fetching || this.composing()) return;
    const epoch = this.epoch;
    const wasAtBottom = this.atBottom();
    this.fetching = true;
    if (initial) this.initialLoading.set(true);
    const cursor = this.lastFetchedId ? { after: this.lastFetchedId, loadedFrom: this.messages()[0]?.id } : undefined;
    this.subscriptions.add(
      this.chat.history(id, cursor).subscribe({
        next: (messages) => {
          if (epoch !== this.epoch) return;
          this.fetching = false;
          this.initialLoading.set(false);
          if (!cursor) this.hasOlder.set(messages.length === 50);
          if (messages.length) this.merge(messages);
          const latest = messages.filter(message => !message.update_only).at(-1);
          if (latest) {
            this.lastFetchedId = latest.id;
            if (initial || wasAtBottom) this.scrollToBottom();
            else this.jumpVisible.set(true);
          }
          this.markDisplayedRead();
        },
        error: (error) => {
          if (epoch !== this.epoch) return;
          this.fetching = false;
          this.initialLoading.set(false);
          this.error.set(error.error?.message ?? 'Could not load messages.');
        },
      }),
    );
  }
  loadOlder(): void {
    const id = this.selectedId();
    const firstId = this.messages()[0]?.id;
    if (!id || !firstId || this.loadingOlder()) return;
    const epoch = this.epoch;
    const scroll = this.messageScroll?.nativeElement;
    const oldHeight = scroll?.scrollHeight ?? 0;
    const oldTop = scroll?.scrollTop ?? 0;
    this.loadingOlder.set(true);
    this.subscriptions.add(
      this.chat.history(id, { before: firstId }).subscribe({
        next: (messages) => {
          if (epoch !== this.epoch) return;
          this.loadingOlder.set(false);
          this.hasOlder.set(messages.length === 50);
          this.merge(messages);
          setTimeout(() => {
            if (scroll && epoch === this.epoch)
              scroll.scrollTop = oldTop + scroll.scrollHeight - oldHeight;
          });
        },
        error: (error) => {
          if (epoch === this.epoch) {
            this.loadingOlder.set(false);
            this.error.set(error.error?.message ?? 'Could not load older messages.');
          }
        },
      }),
    );
  }
  private markDisplayedRead(): void {
    const modal=document.querySelector('dialog[open]');
    if(modal&&!modal.contains(this.host.nativeElement))return;
    const id = this.selectedId();
    const lastId = this.lastFetchedId;
    if (
      !id ||
      !lastId ||
      lastId <= this.lastReadId ||
      this.reading ||
      this.composing() ||
      document.visibilityState !== 'visible' ||
      !this.atBottom()
    )
      return;
    const epoch = this.epoch;
    this.reading = true;
    this.subscriptions.add(
      this.chat.markRead(id, lastId).subscribe({
        next: () => {
          if (epoch === this.epoch) {
            this.lastReadId = lastId;
            this.reading = false;
            this.chat.refresh();
          }
        },
        error: () => {
          if (epoch === this.epoch) this.reading = false;
        },
      }),
    );
  }
  attachmentLoaded(): void { if (this.followAttachments) this.scrollToBottom(); }
  onScroll(): void {
    this.followAttachments = this.atBottom();
    if (this.atBottom()) {
      this.jumpVisible.set(false);
      this.markDisplayedRead();
    }
  }
  onComposerKey(event: KeyboardEvent): void {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      this.send();
    }
  }
  send(): void {
    const id = this.selectedId();
    const body = this.draft.trim();
    if (!id || (!body&&!this.hasAttachments()) || body.length > 5000 || this.sending()||this.attachmentBusy()) return;
    const epoch = this.epoch;
    const replyToId = this.replyTarget()?.id;
    const attachmentKey = JSON.stringify([this.attachmentKey(), replyToId]);
    const pending =
      this.pendingSend?.chatId === id && this.pendingSend.body === body && this.pendingSend.attachmentKey === attachmentKey
        ? this.pendingSend
        : { chatId: id, body, key: crypto.randomUUID(), attachmentKey };
    this.pendingSend = pending;
    this.error.set('');
    this.sending.set(true);
    this.subscriptions.add(
      (replyToId ? this.chat.send(id, body, pending.key, this.attachedPhotos(), this.video()?.id, replyToId)
        : this.hasAttachments() ? this.chat.send(id, body, pending.key, this.attachedPhotos(), this.video()?.id)
        : this.chat.send(id, body, pending.key)).subscribe({
        next: (message) => {
          if (epoch !== this.epoch) return;
          this.sending.set(false);
          this.pendingSend = undefined;
          this.replyTargetId.set(null);
          this.draft = '';
          this.videoUpload?.clear(true);this.attachedPhotos.set([]);
          this.merge([message]);
          this.scrollToBottom();
          this.chat.refresh();
          this.fetchMessages();
        },
        error: (error) => {
          if (epoch === this.epoch) {
            this.sending.set(false);
            this.error.set(
              error.error?.message ??
                'Message was not sent. Your text is saved below; press Send to retry.',
            );
          }
        },
      }),
    );
  }
}
