import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { MessagingService } from './messaging.service';
import { AuthSessionService } from './auth-session.service';
describe('Messaging loading lifecycle', () => {
  let service: MessagingService, http: HttpTestingController;
  const token = signal('test-token'),
    user = signal({ id: 1, role: 'tenant' });
  beforeEach(() => {
    token.set('test-token');
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: AuthSessionService, useValue: { token, user } },
      ],
    });
    service = TestBed.inject(MessagingService);
    http = TestBed.inject(HttpTestingController);
    TestBed.tick();
  });
  afterEach(() => http.verify());
  it('distinguishes a pending empty inbox from an empty result and releases errors', () => {
    expect(service.loading()).toBe(true);
    http.expectOne('http://localhost:5000/api/messages/conversations').flush([]);
    expect(service.loading()).toBe(false);
    service.refresh();
    expect(service.loading()).toBe(false);
    http
      .expectOne('http://localhost:5000/api/messages/conversations')
      .flush({ message: 'Try again' }, { status: 503, statusText: 'Unavailable' });
    expect(service.loading()).toBe(false);
    expect(service.inboxError()).toBe('Try again');
  });
  it('retains cached conversations while fetching the next snapshot', () => {
    const row = {
      id: 2,
      contact_id: 3,
      last_sender_id: 3,
      unread_count: 0,
      recipient_last_read_id: 0,
      contact_name: 'Owner',
      contact_role: 'owner',
      updated_at: '2026-11-19T00:00:00Z',
    };
    http.expectOne('http://localhost:5000/api/messages/conversations').flush([row]);
    const snapshot = service.conversations();
    service.refresh();
    expect(service.loading()).toBe(false);
    expect(service.conversations()).toBe(snapshot);
    http.expectOne('http://localhost:5000/api/messages/conversations').flush([row]);
    expect(service.conversations()).toBe(snapshot);
    expect(service.loading()).toBe(false);
  });
  it('ignores stale replies when a different account starts loading', () => {
    const old = http.expectOne('http://localhost:5000/api/messages/conversations');
    token.set('new-account');
    TestBed.tick();
    const current = http.expectOne('http://localhost:5000/api/messages/conversations');
    old.flush([]);
    expect(service.loading()).toBe(true);
    current.flush([]);
    expect(service.loading()).toBe(false);
  });

  it('preserves conversations when the current account profile is refreshed', () => {
    http.expectOne('http://localhost:5000/api/messages/conversations').flush([]);
    const snapshot = service.conversations();
    user.set({ ...user() }); TestBed.tick();
    http.expectNone('http://localhost:5000/api/messages/conversations');
    expect(service.conversations()).toBe(snapshot); expect(service.loading()).toBe(false);
  });

});
