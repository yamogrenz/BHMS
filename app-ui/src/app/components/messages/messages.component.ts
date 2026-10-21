import { CommonModule } from '@angular/common';
import { Component, ElementRef, OnDestroy, OnInit, ViewChild, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { Subscription } from 'rxjs';
import { AuthSessionService } from '../../services/auth-session.service';
import { ChatContact, ChatMessage, Conversation, MessagingService } from '../../services/messaging.service';

@Component({
  selector: 'app-messages', standalone: true, imports: [CommonModule, FormsModule],
  templateUrl: './messages.component.html', styleUrl: './messages.component.css',
})
export class MessagesComponent implements OnInit, OnDestroy {
  readonly chat = inject(MessagingService);
  readonly session = inject(AuthSessionService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly subscriptions = new Subscription();
  private timer?: ReturnType<typeof setInterval>;
  private epoch = 0;
  private lastFetchedId = 0;
  private lastReadId = 0;
  private fetching = false;
  private reading = false;
  private contactEpoch = 0;
  private pendingSend?: { chatId: number; body: string; key: string };
  @ViewChild('messageScroll') private messageScroll?: ElementRef<HTMLElement>;
  readonly selectedId = signal<number | null>(null);
  readonly activeChat = computed(() => this.chat.conversations().find((chat) => chat.id === this.selectedId()));
  readonly messages = signal<ChatMessage[]>([]);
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
  draft = '';
  query = '';
  contactQuery = '';

  ngOnInit(): void {
    this.chat.refresh();
    this.subscriptions.add(this.route.queryParamMap.subscribe((params) => {
      const id = Number(params.get('conversation'));
      const selected = Number.isSafeInteger(id) && id > 0 ? id : null;
      if (selected === this.selectedId()) return;
      this.epoch++;
      this.fetching = false;
      this.reading = false;
      this.loadingOlder.set(false);
      this.initialLoading.set(false);
      this.sending.set(false);
      this.selectedId.set(selected);
      this.messages.set([]);
      this.lastFetchedId = this.lastReadId = 0;
      this.draft = '';
      this.pendingSend = undefined;
      this.error.set('');
      this.hasOlder.set(false);
      this.jumpVisible.set(false);
      if (selected) this.fetchMessages(true);
    }));
    this.timer = setInterval(() => {
      if (document.visibilityState === 'visible') this.fetchMessages();
    }, 5000);
  }
  ngOnDestroy(): void { this.epoch++; this.contactEpoch++; this.subscriptions.unsubscribe(); if (this.timer) clearInterval(this.timer); }
  filteredChats(): Conversation[] {
    const query = this.query.trim().toLowerCase();
    return this.chat.conversations().filter((chat) => `${chat.contact_name} ${chat.last_message ?? ''}`.toLowerCase().includes(query));
  }
  openChat(id: number): void { this.composing.set(false); this.router.navigate([], { relativeTo: this.route, queryParams: { tab: 'messages', conversation: id }, queryParamsHandling: 'merge' }); }
  backToInbox(): void { this.router.navigate([], { relativeTo: this.route, queryParams: { conversation: null }, queryParamsHandling: 'merge' }); }
  newMessage(): void { this.contactQuery = ''; this.contactsError.set(''); this.composing.set(true); this.loadContacts(); }
  loadContacts(): void {
    const epoch = ++this.contactEpoch;
    this.subscriptions.add(this.chat.contacts(this.contactQuery).subscribe({
      next: (contacts) => { if (epoch === this.contactEpoch) { this.contacts.set(contacts); this.contactsError.set(''); } },
      error: (error) => { if (epoch === this.contactEpoch) this.contactsError.set(error.error?.message ?? 'Could not load contacts.'); },
    }));
  }
  startChat(contact: ChatContact): void {
    if (this.creatingChat()) return;
    this.creatingChat.set(true);
    this.subscriptions.add(this.chat.startConversation(contact.id).subscribe({
      next: (id) => { this.creatingChat.set(false); this.openChat(id); },
      error: (error) => { this.creatingChat.set(false); this.contactsError.set(error.error?.message ?? 'Could not start conversation.'); },
    }));
  }
  initials(name: string): string { return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase(); }
  photo(value?: string): string | null { return value ? /^(https?:|data:)/.test(value) ? value : `http://localhost:5000${value.startsWith('/') ? '' : '/'}${value}` : null; }
  hideFailedPhoto(event: Event): void { (event.target as HTMLImageElement).style.display = 'none'; }
  isOwn(message: ChatMessage): boolean { return message.sender_id === Number(this.session.user()?.id); }
  currentUserId(): number { return Number(this.session.user()?.id); }
  dayBreak(index: number): boolean {
    const messages = this.messages();
    return index === 0 || new Date(messages[index].created_at).toDateString() !== new Date(messages[index - 1].created_at).toDateString();
  }
  private merge(incoming: ChatMessage[]): void {
    this.messages.update((messages) => [...new Map([...messages, ...incoming].map((message) => [message.id, message])).values()].sort((a, b) => a.id - b.id));
  }
  private atBottom(): boolean {
    const scroll = this.messageScroll?.nativeElement;
    return !scroll || scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 100;
  }
  scrollToBottom(): void {
    const epoch = this.epoch;
    setTimeout(() => { if (epoch === this.epoch) { const scroll = this.messageScroll?.nativeElement; if (scroll) scroll.scrollTop = scroll.scrollHeight; this.jumpVisible.set(false); } });
  }
  fetchMessages(initial = false): void {
    const id = this.selectedId();
    if (!id || this.fetching || this.composing()) return;
    const epoch = this.epoch;
    const wasAtBottom = this.atBottom();
    this.fetching = true;
    if (initial) this.initialLoading.set(true);
    const cursor = this.lastFetchedId ? { after: this.lastFetchedId } : undefined;
    this.subscriptions.add(this.chat.history(id, cursor).subscribe({
      next: (messages) => {
        if (epoch !== this.epoch) return;
        this.fetching = false;
        this.initialLoading.set(false);
        if (!cursor) this.hasOlder.set(messages.length === 50);
        if (messages.length) {
          this.merge(messages);
          this.lastFetchedId = messages[messages.length - 1].id;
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
    }));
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
    this.subscriptions.add(this.chat.history(id, { before: firstId }).subscribe({
      next: (messages) => {
        if (epoch !== this.epoch) return;
        this.loadingOlder.set(false);
        this.hasOlder.set(messages.length === 50);
        this.merge(messages);
        setTimeout(() => { if (scroll && epoch === this.epoch) scroll.scrollTop = oldTop + scroll.scrollHeight - oldHeight; });
      },
      error: (error) => { if (epoch === this.epoch) { this.loadingOlder.set(false); this.error.set(error.error?.message ?? 'Could not load older messages.'); } },
    }));
  }
  private markDisplayedRead(): void {
    const id = this.selectedId();
    const lastId = this.lastFetchedId;
    if (!id || !lastId || lastId <= this.lastReadId || this.reading || this.composing() || document.visibilityState !== 'visible' || !this.atBottom()) return;
    const epoch = this.epoch;
    this.reading = true;
    this.subscriptions.add(this.chat.markRead(id, lastId).subscribe({
      next: () => { if (epoch === this.epoch) { this.lastReadId = lastId; this.reading = false; this.chat.refresh(); } },
      error: () => { if (epoch === this.epoch) this.reading = false; },
    }));
  }
  onScroll(): void { if (this.atBottom()) { this.jumpVisible.set(false); this.markDisplayedRead(); } }
  onComposerKey(event: KeyboardEvent): void {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) { event.preventDefault(); this.send(); }
  }
  send(): void {
    const id = this.selectedId();
    const body = this.draft.trim();
    if (!id || !body || body.length > 5000 || this.sending()) return;
    const epoch = this.epoch;
    const pending = this.pendingSend?.chatId === id && this.pendingSend.body === body ? this.pendingSend : { chatId: id, body, key: crypto.randomUUID() };
    this.pendingSend = pending;
    this.error.set('');
    this.sending.set(true);
    this.subscriptions.add(this.chat.send(id, body, pending.key).subscribe({
      next: (message) => {
        if (epoch !== this.epoch) return;
        this.sending.set(false);
        this.pendingSend = undefined;
        this.draft = '';
        this.merge([message]);
        this.scrollToBottom();
        this.chat.refresh();
        this.fetchMessages();
      },
      error: (error) => { if (epoch === this.epoch) { this.sending.set(false); this.error.set(error.error?.message ?? 'Message was not sent. Your text is saved below; press Send to retry.'); } },
    }));
  }
}
