import type { MessageRecord } from '../components/shared/message-owner/owner-message';
import { MessageRevision } from './message-revision';
import { reconcileRecords } from './live-records';
import { MessageVideo } from './message-media.service';
import { credentialIdentity, sameCredentials } from './session-identity';
import { automaticRefresh } from './automatic-refresh';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Injectable, computed, effect, inject, untracked, signal } from '@angular/core';
import { map, tap, timeout } from 'rxjs';
import { AuthSessionService } from './auth-session.service';

export interface ChatContact {
  account_type?: string;
  public_id?: string;
  id: number;
  full_name: string;
  role: string;
  profile_image?: string;
}
export interface Conversation {
  account_type?: string;
  contact_public_id?: string;
  id: number;
  contact_id: number;
  contact_name: string;
  contact_role: string;
  contact_photo?: string;
  last_message?: string;
  last_sender_id?: number;
  last_message_at?: string;
  updated_at: string;
  unread_count: number;
  recipient_last_read_id: number;
  is_archived?: boolean;
}
export interface ChatMessage extends MessageRevision {
  update_only?: boolean;
  sender_id: number;
  created_at: string;
  client_message_id: string;
  photos?: string[];
  video?: MessageVideo | null;
}

@Injectable({ providedIn: 'root' })
export class MessagingService {
  private readonly http = inject(HttpClient);
  private readonly session = inject(AuthSessionService);
  private readonly api = 'http://localhost:5000/api/messages';
  readonly conversations = signal<Conversation[]>([]);
  readonly inboxError = signal('');
  readonly loading = signal(false);
  readonly unreadCount = computed(() =>
    this.conversations()
      .filter((chat) => !chat.is_archived)
      .reduce((total, chat) => total + chat.unread_count, 0),
  );
  private busy = false;
  private initialLoadComplete = false;
  private epoch = 0;

  private readonly credential = computed(() => credentialIdentity(this.session.token()));
  private readonly account = computed(() => JSON.stringify([this.session.user()?.id, this.session.user()?.role]));
  constructor() {
    effect((onCleanup) => {
      this.credential();
      this.account();
      const token = untracked(() => this.session.token());
      const role = untracked(() => this.session.user()?.role);
      this.epoch++;
      this.busy = false;
      this.initialLoadComplete = false;
      this.conversations.set([]);
      this.inboxError.set('');
      this.loading.set(false);
      if (!token || !['tenant', 'owner'].includes(role ?? '')) return;
      untracked(() => this.refresh());
      onCleanup(automaticRefresh(() => this.refresh()));
    });
  }
  private headers(): HttpHeaders {
    return new HttpHeaders({ Authorization: `Bearer ${this.session.token()}` });
  }
  messageAudience(ownerId: number, record?: MessageRecord, listing?: {propertyId?: number | string; roomId: number}) {
    const source = record ? {record:{kind:record.kind,id:record.id}} :
      {propertyId:listing?.propertyId,roomId:listing?.roomId};
    return this.http.post<{owner:ChatContact; hasManager:boolean; canReply:boolean}>(
      'http://localhost:5000/api/property-team/message-audience',
      {ownerId,...source}, {headers:this.headers()},
    ).pipe(timeout(15_000));
  }
  messageRecord(record: MessageRecord) {
    return this.http.get<MessageRecord>(
      'http://localhost:5000/api/property-team/' + record.propertyId + '/message-records/' + record.kind + '/' + record.id,
      {headers:this.headers()},
    ).pipe(timeout(15_000));
  }
  sendRecordInquiry(record: MessageRecord, ownerId: number, body: string, inquiryKey: string) {
    return this.http.post<{threadId: number | string; propertyId?: number | string}>(
      'http://localhost:5000/api/property-team/record-inquiries',
      {record:{kind:record.kind, id:record.id}, ownerId, body, inquiryKey}, {headers:this.headers()},
    );
  }
  sendInquiry(propertyId: number, roomId: number, propertyOnly: boolean, body: string, inquiryKey: string) {
    return this.http.post<{threadId: number | string; propertyId?: number | string}>(
      'http://localhost:5000/api/property-team/' + propertyId + '/inquiries',
      {roomId, propertyOnly, body, inquiryKey}, {headers: this.headers()},
    );
  }
  refresh(): void {
    if (this.busy || !this.session.token()) return;
    const epoch = this.epoch;
    const token = this.session.token();
    this.busy = true;
    this.loading.set(!this.initialLoadComplete);
    this.http
      .get<Conversation[]>(`${this.api}/conversations`, { headers: this.headers() })
      .pipe(timeout(15_000))
      .subscribe({
        next: (chats) => {
          if (epoch !== this.epoch || !sameCredentials(token, this.session.token())) return;
          this.busy = false;
          this.loading.set(false);
          this.inboxError.set('');
          this.initialLoadComplete = true;
          this.conversations.update(previous => reconcileRecords(previous,
            chats.map((chat) => ({
              ...chat,
              id: Number(chat.id),
              contact_id: Number(chat.contact_id),
              last_sender_id: Number(chat.last_sender_id),
              unread_count: Number(chat.unread_count),
              recipient_last_read_id: Number(chat.recipient_last_read_id),
            })), chat => chat.id),
          );
        },
        error: (error) => {
          if (epoch !== this.epoch || !sameCredentials(token, this.session.token())) return;
          this.initialLoadComplete = true;
          this.busy = false;
          this.loading.set(false);
          this.inboxError.set(error.error?.message ?? 'Could not load conversations. Try again.');
        },
      });
  }
  contacts(query = '') {
    return this.http
      .get<ChatContact[]>(`${this.api}/contacts`, { headers: this.headers(), params: { q: query } })
      .pipe(map((contacts) => contacts.map((contact) => ({ ...contact, id: Number(contact.id) }))));
  }
  contact(id: number | string) {
    return this.http.get<ChatContact>(`${this.api}/contacts/${id}`, { headers: this.headers() })
      .pipe(timeout(15_000), map(contact => ({ ...contact, id: Number(contact.id) })));
  }
  startConversation(contactId: number | string) {
    return this.http
      .post<{ id: number }>(`${this.api}/conversations`, { contactId }, { headers: this.headers() })
      .pipe(
        map((chat) => Number(chat.id)),
        tap(() => this.refresh()),
      );
  }
  history(id: number, cursor?: { after?: number; before?: number; loadedFrom?: number }) {
    return this.http
      .get<ChatMessage[]>(`${this.api}/conversations/${id}/messages`, {
        headers: this.headers(),
        params: cursor ?? {},
      })
      .pipe(
        timeout(15_000),
        map((messages) =>
          messages.map((message) => ({
            ...message,
            id: Number(message.id),
            sender_id: Number(message.sender_id),
          })),
        ),
      );
  }
  send(id: number, body: string, clientMessageId: string, photos: readonly string[] = [], videoId?: string, replyToId?: number, record?: MessageRecord) {
    return this.http
      .post<ChatMessage>(
        `${this.api}/conversations/${id}/messages`,
        { body, clientMessageId, ...(record ? {record:{kind:record.kind,id:record.id}} : {}), ...(photos.length ? { photos } : {}), ...(videoId ? { videoId } : {}), ...(replyToId ? { replyToId } : {}) },
        { headers: this.headers() },
      )
      .pipe(
        map((message) => ({
          ...message,
          id: Number(message.id),
          sender_id: Number(message.sender_id),
        })),
      );
  }
  private inboxChanged(update: (chats: Conversation[]) => Conversation[]): void {
    this.epoch++;
    this.busy = false;
    this.conversations.update(update);
    this.refresh();
  }
  archive(id: number, archived: boolean) {
    return this.http
      .patch<void>(this.api + '/conversations/' + id, { archived }, { headers: this.headers() })
      .pipe(
        timeout(15_000),
        tap(() =>
          this.inboxChanged((chats) =>
            chats.map((chat) => (chat.id === id ? { ...chat, is_archived: archived } : chat)),
          ),
        ),
      );
  }
  deleteConversation(id: number) {
    return this.http
      .delete<void>(this.api + '/conversations/' + id, {
        headers: this.headers(),
        body: { confirmDeletion: true },
      })
      .pipe(
        timeout(15_000),
        tap(() => this.inboxChanged((chats) => chats.filter((chat) => chat.id !== id))),
      );
  }
  markRead(id: number, lastMessageId: number) {
    return this.http.post<void>(
      `${this.api}/conversations/${id}/read`,
      { lastMessageId },
      { headers: this.headers() },
    );
  }
}
