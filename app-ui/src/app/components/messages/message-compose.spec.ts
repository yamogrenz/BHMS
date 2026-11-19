import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { Subject, of, throwError } from 'rxjs';
import { AuthSessionService } from '../../services/auth-session.service';
import { ChatContact, ChatMessage, MessagingService } from '../../services/messaging.service';
import { MessagesComponent } from './messages.component';

describe.each(['owner', 'tenant'])('New message for %s', (role) => {
  const contact: ChatContact = {
    id: 2,
    full_name: 'Maria Santos',
    role: role === 'owner' ? 'tenant' : 'owner',
  };
  const message: ChatMessage = {
    id: 3,
    sender_id: 1,
    body: 'Hello there',
    created_at: '2026-11-04T08:00:00Z',
    client_message_id: 'test-message',
  };
  let chat: any;
  let harness: RouterTestingHarness;
  let component: MessagesComponent;
  let root: HTMLElement;
  beforeEach(async () => {
    chat = {
      conversations: signal([]),
      loading: signal(false), inboxError: signal(''),
      refresh: vi.fn(),
      history: vi.fn(() => of([message])),
      markRead: vi.fn(() => of(undefined)),
      contacts: vi.fn(() => of([contact])),
      startConversation: vi.fn(() => of(18)),
      send: vi.fn(() => of(message)),
    };
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'dashboard', component: MessagesComponent }]),
        { provide: MessagingService, useValue: chat },
        { provide: AuthSessionService, useValue: { user: signal({ id: 1, role }) } },
      ],
    });
    harness = await RouterTestingHarness.create('/dashboard?tab=messages');
    component = harness.routeDebugElement!.componentInstance;
    root = harness.routeNativeElement!;
  });
  it('places search beside new message and opens the To and message form from either entry point', async () => {
    expect(root.querySelector('.inbox-heading .filter-search-button')).not.toBeNull();
    root.querySelector<HTMLButtonElement>('.chat-welcome button')!.click();
    harness.detectChanges();
    await harness.fixture.whenStable();
    harness.detectChanges();
    expect(root.querySelector('#new-message-to')).not.toBeNull();
    expect(root.querySelector('#new-message-body')).not.toBeNull();
    expect(root.querySelector<HTMLButtonElement>('.compose-send')!.disabled).toBe(true);
    expect(chat.startConversation).not.toHaveBeenCalled();
    component.closeNewMessage();
    harness.detectChanges();
    root.querySelector<HTMLButtonElement>('.new-chat')!.click();
    harness.detectChanges();
    expect(root.querySelector('.new-message-form')).not.toBeNull();
  });
  it('selects a recipient without sending and sends only after both fields are complete', async () => {
    component.newMessage();
    harness.detectChanges();
    await harness.fixture.whenStable();
    harness.detectChanges();
    const search = root.querySelector<HTMLInputElement>('#new-message-to')!;
    search.value = 'Maria';
    search.dispatchEvent(new Event('input', { bubbles: true }));
    await harness.fixture.whenStable();
    harness.detectChanges();
    root.querySelector<HTMLButtonElement>('.recipient-option')!.click();
    harness.detectChanges();
    expect(component.recipient()).toEqual(contact);
    expect(chat.startConversation).not.toHaveBeenCalled();
    component.sendNewMessage();
    expect(chat.send).not.toHaveBeenCalled();
    component.newDraft = '  Hello there  ';
    component.sendNewMessage();
    await harness.fixture.whenStable();
    harness.detectChanges();
    expect(chat.startConversation).toHaveBeenCalledExactlyOnceWith(2);
    expect(chat.send).toHaveBeenCalledWith(18, 'Hello there', expect.any(String));
    expect(component.composing()).toBe(false);
    expect(TestBed.inject(Router).url).toContain('conversation=18');
    expect(root.querySelector('.new-message-form')).toBeNull();
  });
  it('keeps the text and recipient after a failed send and reuses the same retry identifier', async () => {
    chat.send.mockReturnValueOnce(
      throwError(() => ({ error: { message: 'Connection interrupted' } })),
    );
    component.newMessage();
    component.selectRecipient(contact);
    component.newDraft = 'Hello there';
    component.sendNewMessage();
    harness.detectChanges();
    expect(component.composeError()).toBe('Connection interrupted');
    expect(component.newDraft).toBe('Hello there');
    expect(component.recipient()).toEqual(contact);
    expect(component.creatingChat()).toBe(false);
    const firstKey = chat.send.mock.calls[0][2];
    component.sendNewMessage();
    await harness.fixture.whenStable();
    expect(chat.send.mock.calls[1][2]).toBe(firstKey);
  });
  it('prevents duplicate submissions while sending', () => {
    const response = new Subject<ChatMessage>();
    chat.send.mockReturnValue(response);
    component.newMessage();
    component.selectRecipient(contact);
    component.newDraft = 'Hello there';
    component.sendNewMessage();
    component.sendNewMessage();
    component.closeNewMessage();
    expect(chat.send).toHaveBeenCalledTimes(1);
    expect(component.composing()).toBe(true);
    response.error({ error: { message: 'Try again' } });
  });
  it('clears the new form on closing and preserves the message when changing the recipient', () => {
    component.newMessage();
    component.selectRecipient(contact);
    component.newDraft = 'Hello there';
    component.changeRecipient();
    expect(component.newDraft).toBe('Hello there');
    component.closeNewMessage();
    component.newMessage();
    expect(component.newDraft).toBe('');
    expect(component.recipient()).toBeNull();
    expect(component.contactQuery).toBe('');
    expect(chat.send).not.toHaveBeenCalled();
  });
  it('only suggests matching names after typing and hides suggestions when cleared', async () => {
    root.querySelector<HTMLButtonElement>('.new-chat')!.click();
    harness.detectChanges();
    expect(root.querySelector('.recipient-options')).toBeNull();
    expect(chat.contacts).not.toHaveBeenCalled();
    chat.contacts.mockReturnValue(
      of([contact, { id: 9, full_name: 'Other Account', role: contact.role }]),
    );
    await harness.fixture.whenStable();
    harness.detectChanges();
    const search = root.querySelector<HTMLInputElement>('#new-message-to')!;
    search.value = ' maRIA ';
    search.dispatchEvent(new Event('input', { bubbles: true }));
    await harness.fixture.whenStable();
    harness.detectChanges();
    expect(chat.contacts).toHaveBeenCalledWith('maRIA');
    expect(root.querySelectorAll('.recipient-option')).toHaveLength(1);
    expect(root.querySelector('.recipient-option')?.textContent).toContain('Maria Santos');
    search.value = '';
    search.dispatchEvent(new Event('input', { bubbles: true }));
    await harness.fixture.whenStable();
    harness.detectChanges();
    expect(root.querySelector('.recipient-options')).toBeNull();
    expect(component.contacts()).toEqual([]);
    search.value = '   ';
    search.dispatchEvent(new Event('input', { bubbles: true }));
    await harness.fixture.whenStable();
    harness.detectChanges();
    expect(root.querySelector('.recipient-options')).toBeNull();
    expect(chat.contacts).toHaveBeenCalledTimes(1);
  });
  it('does not bring suggestions back when an earlier request completes after clearing', () => {
    const response = new Subject<ChatContact[]>();
    chat.contacts.mockReturnValue(response);
    component.newMessage();
    component.contactQuery = 'Maria';
    component.loadContacts();
    component.contactQuery = '';
    component.loadContacts();
    response.next([contact]);
    response.complete();
    expect(component.contacts()).toEqual([]);
    expect(component.contactsLoading()).toBe(false);
  });
  it('ignores a stale recipient search response', () => {
    const first = new Subject<ChatContact[]>(),
      second = new Subject<ChatContact[]>();
    chat.contacts.mockReturnValueOnce(first).mockReturnValueOnce(second);
    component.newMessage();
    component.contactQuery = 'M';
    component.loadContacts();
    component.contactQuery = 'Maria';
    component.loadContacts();
    second.next([contact]);
    first.next([{ id: 9, full_name: 'Old result', role: contact.role }]);
    expect(component.contacts()).toEqual([contact]);
    first.complete();
    second.complete();
  });
});
