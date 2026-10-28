import { automaticRefresh } from './automatic-refresh';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Injectable, computed, effect, inject, signal } from '@angular/core';
import { map, tap, timeout } from 'rxjs';
import { AuthSessionService } from './auth-session.service';

export interface ChatContact { id: number; full_name: string; role: string; profile_image?: string; }
export interface Conversation {
  id: number; contact_id: number; contact_name: string; contact_role: string; contact_photo?: string;
  last_message?: string; last_sender_id?: number; last_message_at?: string; updated_at: string;
  unread_count: number; recipient_last_read_id: number;
}
export interface ChatMessage { id: number; sender_id: number; body: string; created_at: string; client_message_id: string; }

@Injectable({ providedIn: 'root' })
export class MessagingService {
  private readonly http = inject(HttpClient);
  private readonly session = inject(AuthSessionService);
  private readonly api = 'http://localhost:5000/api/messages';
  readonly conversations = signal<Conversation[]>([]);
  readonly inboxError = signal('');
  readonly unreadCount = computed(() => this.conversations().reduce((total, chat) => total + chat.unread_count, 0));
  private busy = false;
  private epoch = 0;

  constructor() {
    effect((onCleanup) => {
      const token = this.session.token();
      const role = this.session.user()?.role;
      this.epoch++;
      this.busy = false;
      this.conversations.set([]);
      this.inboxError.set('');
      if (!token || !['tenant', 'owner'].includes(role ?? '')) return;
      this.refresh();
      onCleanup(automaticRefresh(() => this.refresh()));
    });
  }
  private headers(): HttpHeaders { return new HttpHeaders({ Authorization: `Bearer ${this.session.token()}` }); }
  refresh(): void {
    if (this.busy || !this.session.token()) return;
    const epoch = this.epoch;
    const token = this.session.token();
    this.busy = true;
    this.http.get<Conversation[]>(`${this.api}/conversations`, { headers: this.headers() }).pipe(timeout(15_000)).subscribe({
      next: (chats) => {
        if (epoch !== this.epoch || token !== this.session.token()) return;
        this.busy = false;
        this.inboxError.set('');
        this.conversations.set(chats.map((chat) => ({ ...chat, id: Number(chat.id), contact_id: Number(chat.contact_id), last_sender_id: Number(chat.last_sender_id), unread_count: Number(chat.unread_count), recipient_last_read_id: Number(chat.recipient_last_read_id) })));
      },
      error: (error) => {
        if (epoch !== this.epoch || token !== this.session.token()) return;
        this.busy = false;
        this.inboxError.set(error.error?.message ?? 'Could not load conversations. Try again.');
      },
    });
  }
  contacts(query = '') {
    return this.http.get<ChatContact[]>(`${this.api}/contacts`, { headers: this.headers(), params: { q: query } })
      .pipe(map((contacts) => contacts.map((contact) => ({ ...contact, id: Number(contact.id) }))));
  }
  startConversation(contactId: number) {
    return this.http.post<{ id: number }>(`${this.api}/conversations`, { contactId }, { headers: this.headers() })
      .pipe(map((chat) => Number(chat.id)), tap(() => this.refresh()));
  }
  history(id: number, cursor?: { after?: number; before?: number }) {
    return this.http.get<ChatMessage[]>(`${this.api}/conversations/${id}/messages`, { headers: this.headers(), params: cursor ?? {} })
      .pipe(timeout(15_000), map((messages) => messages.map((message) => ({ ...message, id: Number(message.id), sender_id: Number(message.sender_id) }))));
  }
  send(id: number, body: string, clientMessageId: string) {
    return this.http.post<ChatMessage>(`${this.api}/conversations/${id}/messages`, { body, clientMessageId }, { headers: this.headers() })
      .pipe(map((message) => ({ ...message, id: Number(message.id), sender_id: Number(message.sender_id) })));
  }
  markRead(id: number, lastMessageId: number) {
    return this.http.post<void>(`${this.api}/conversations/${id}/read`, { lastMessageId }, { headers: this.headers() });
  }
}
