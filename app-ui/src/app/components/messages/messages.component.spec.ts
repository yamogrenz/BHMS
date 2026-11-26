import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { Subject, of } from 'rxjs';
import { AuthSessionService } from '../../services/auth-session.service';
import { ChatMessage, MessagingService } from '../../services/messaging.service';
import { MessagesComponent } from './messages.component';

describe('Close conversation', () => {
  const message: ChatMessage = { id: 1, sender_id: 2, body: 'Hello from your tenant', created_at: '2026-10-25T08:00:00Z', client_message_id: 'test-message' };
  let chat: { conversations: ReturnType<typeof signal>; loading: ReturnType<typeof signal>; inboxError: ReturnType<typeof signal>; refresh: ReturnType<typeof vi.fn>; history: ReturnType<typeof vi.fn>; markRead: ReturnType<typeof vi.fn>; send: ReturnType<typeof vi.fn> };
  beforeEach(() => {
    chat = {
      conversations: signal([{ id: 18, contact_id: 2, contact_name: 'Maria Santos', contact_role: 'tenant', unread_count: 0, updated_at: message.created_at, recipient_last_read_id: 0 }]),
      loading: signal(false), inboxError: signal(''), refresh: vi.fn(), history: vi.fn(() => of([message])), markRead: vi.fn(() => of(undefined)), send: vi.fn(),
    };
    TestBed.configureTestingModule({ providers: [provideRouter([{ path: 'dashboard', component: MessagesComponent }]),
      { provide: MessagingService, useValue: chat }, { provide: AuthSessionService, useValue: { user: signal({ id: 1, role: 'owner' }) } },
    ] });
  });

  it('only shows the close button when a conversation is open', async () => {
    const harness = await RouterTestingHarness.create('/dashboard?tab=messages');
    expect(harness.routeNativeElement!.querySelector('.chat-close')).toBeNull();
    expect(harness.routeNativeElement!.querySelector('.chat-welcome')).not.toBeNull();
  });

  it('closes the thread, keeps the inbox and messages intact, and allows reopening', async () => {
    const harness = await RouterTestingHarness.create('/dashboard?tab=messages&conversation=18&keep=value');
    const root = harness.routeNativeElement!, component = harness.routeDebugElement!.componentInstance as MessagesComponent;
    expect(root.querySelector('.message-bubble')?.textContent).toBe(message.body);
    const close = root.querySelector<HTMLButtonElement>('.chat-thread-heading .chat-close')!;
    expect(close.getAttribute('aria-label')).toBe('Close conversation');
    close.click(); await harness.fixture.whenStable(); harness.detectChanges();
    expect(TestBed.inject(Router).url).toBe('/dashboard?tab=messages&keep=value');
    expect(component.selectedId()).toBeNull(); expect(component.messages()).toEqual([]);
    expect(root.querySelector('.chat-thread-heading')).toBeNull(); expect(root.querySelector('.chat-welcome')).not.toBeNull();
    expect(root.querySelectorAll('.conversation-item')).toHaveLength(1); expect(chat.send).not.toHaveBeenCalled();
    root.querySelector<HTMLButtonElement>('.conversation-item')!.click(); await harness.fixture.whenStable(); harness.detectChanges();
    expect(component.selectedId()).toBe(18); expect(root.querySelector('.message-bubble')?.textContent).toBe(message.body);
    expect(root.querySelector('.chat-close')).not.toBeNull();
  });

  it('ignores a late history response after the conversation has been closed', async () => {
    const history = new Subject<ChatMessage[]>(); chat.history.mockReturnValue(history);
    const harness = await RouterTestingHarness.create('/dashboard?tab=messages&conversation=18');
    harness.routeNativeElement!.querySelector<HTMLButtonElement>('.chat-close')!.click();
    await harness.fixture.whenStable(); harness.detectChanges(); history.next([message]); harness.detectChanges();
    const component = harness.routeDebugElement!.componentInstance as MessagesComponent;
    expect(component.selectedId()).toBeNull(); expect(component.messages()).toEqual([]);
    expect(harness.routeNativeElement!.querySelector('.message-bubble')).toBeNull(); expect(chat.markRead).not.toHaveBeenCalled();
    history.complete();
  });

  it('links a reply to the chosen chat message and clears the quote after sending', async () => {
    const harness = await RouterTestingHarness.create('/dashboard?tab=messages&conversation=18');
    const component = harness.routeDebugElement!.componentInstance as MessagesComponent;
    chat.send.mockReturnValue(of({ ...message, id: 2, sender_id: 1, body: 'Thanks', reply: { id: message.id, body: message.body } }));
    harness.routeNativeElement!.querySelector<HTMLButtonElement>('.message-toolbar button[aria-label="Reply"]')!.click();
    harness.detectChanges();
    expect(harness.routeNativeElement!.querySelector('.composer-quote')?.textContent).toContain(message.body);
    component.draft = 'Thanks';
    component.send();
    expect(chat.send).toHaveBeenCalledWith(18, 'Thanks', expect.any(String), [], undefined, message.id);
    expect(component.replyTarget()).toBeUndefined();
  });
});
