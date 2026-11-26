import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { AuthSessionService } from '../../../services/auth-session.service';
import { applyMessageRevision } from '../../../services/message-revision';
import { MessageActionsComponent } from './message-actions.component';

describe('Sent message actions', () => {
  const url = 'http://localhost:5000/api/messages/conversations/3/messages/41';
  const message = { id: 41, body: 'First version', message_revision: 2 };

  const dialogPrototype = HTMLDialogElement.prototype;
  const showModal = Object.getOwnPropertyDescriptor(dialogPrototype, 'showModal');
  const close = Object.getOwnPropertyDescriptor(dialogPrototype, 'close');

  beforeEach(() => {
    Object.defineProperty(dialogPrototype, 'showModal', {
      configurable: true, writable: true, value(this: HTMLDialogElement) { this.open = true; },
    });
    Object.defineProperty(dialogPrototype, 'close', {
      configurable: true, writable: true, value(this: HTMLDialogElement) { this.open = false; },
    });
  });

  beforeEach(() => TestBed.configureTestingModule({
    providers: [
      provideHttpClient(), provideHttpClientTesting(),
      { provide: AuthSessionService, useValue: { token: () => 'fixture-token' } },
    ],
  }));
  afterEach(() => {
    TestBed.inject(HttpTestingController).verify();
    if (showModal) Object.defineProperty(dialogPrototype, 'showModal', showModal);
    else Reflect.deleteProperty(dialogPrototype, 'showModal');
    if (close) Object.defineProperty(dialogPrototype, 'close', close);
    else Reflect.deleteProperty(dialogPrototype, 'close');
  });

  function setup() {
    const fixture = TestBed.createComponent(MessageActionsComponent);
    fixture.componentRef.setInput('message', message);
    fixture.componentRef.setInput('path', 'messages/conversations/3/messages');
    fixture.detectChanges();
    return { fixture, component: fixture.componentInstance, root: fixture.nativeElement as HTMLElement };
  }

  it('edits the message using the revision it opened', async () => {
    const { fixture, component, root } = setup();
    const revised = vi.fn();
    component.revised.subscribe(revised);
    component.open('edit');
    await fixture.whenStable();
    const textarea = root.querySelector('textarea')!;
    expect(textarea.value).toBe(message.body);
    textarea.value = ' Corrected version ';
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
    await fixture.whenStable();
    root.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
    const request = TestBed.inject(HttpTestingController).expectOne(url);
    expect(request.request.method).toBe('PATCH');
    expect(request.request.body).toEqual({ body: 'Corrected version', revision: 2 });
    const response = { ...message, body: 'Corrected version', message_revision: 3, edited_at: '2026-11-26T06:00:00Z' };
    request.flush(response);
    expect(revised).toHaveBeenCalledWith(response);
  });

  it('requires confirmation before unsending and clears attachments in the conversation', async () => {
    const { fixture, component, root } = setup();
    const revised = vi.fn();
    const http = TestBed.inject(HttpTestingController);
    component.revised.subscribe(revised);
    component.open('unsend');
    await fixture.whenStable();
    const dialog = root.querySelector<HTMLDialogElement>('dialog[open][role="alertdialog"]')!;
    expect(dialog.querySelector('h2')?.textContent).toContain('Unsend message?');
    expect(document.activeElement).toBe(dialog.querySelector('.action-cancel'));
    http.expectNone(url);
    dialog.querySelector<HTMLButtonElement>('.action-cancel')!.click();
    await fixture.whenStable();
    expect(root.querySelector('dialog[open]')).toBeNull();
    http.expectNone(url);
    component.open('unsend');
    await fixture.whenStable();
    root.querySelector<HTMLButtonElement>('dialog[open] .action-confirm')!.click();
    const request = http.expectOne(url);
    expect(request.request.method).toBe('DELETE');
    const response = { id: 41, body: 'Message unsent', message_revision: 3, unsent_at: '2026-11-26T06:00:00Z' };
    request.flush(response);
    await fixture.whenStable();
    expect(root.querySelector('dialog[open]')).toBeNull();
    expect(revised).toHaveBeenCalledWith(response);
    const applied = applyMessageRevision({ ...message, video: { id: 'video' }, photos: ['photo'] }, response);
    expect(applied).toMatchObject({ ...response, video: null, photos: [] });
    expect(applyMessageRevision(applied, message)).toBe(applied);
  });

  it('opens the message menu on a touch hold and cancels a scrolling gesture', () => {
    const { fixture, component, root } = setup();
    const target = document.createElement('div');
    fixture.componentRef.setInput('target', target);
    fixture.detectChanges();
    const dialog = root.querySelector('dialog')!;
    dialog.showModal = () => { dialog.open = true; };
    dialog.close = () => { dialog.open = false; };
    const pointer = (type: string, clientY = 0) => target.dispatchEvent(Object.assign(new Event(type), {
      pointerType: 'touch', isPrimary: true, pointerId: 1, clientX: 0, clientY,
    }));
    vi.useFakeTimers();
    try {
      pointer('pointerdown');
      pointer('pointermove', 28);
      vi.advanceTimersByTime(501);
      expect(component.menuOpen()).toBe(false);
      pointer('pointerdown');
      vi.advanceTimersByTime(501);
      expect(dialog.open).toBe(true);
      expect(component.mobileMenu()).toBe(true);
      fixture.detectChanges();
      expect(Array.from(dialog.querySelectorAll('button')).map(button => button.textContent?.trim()))
        .toEqual(['React', 'Reply', 'Edit', 'Unsend', 'Close']);
      pointer('pointerup');
      dialog.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      expect(dialog.open).toBe(true);
      dialog.dispatchEvent(new Event('pointerdown', { bubbles: true }));
      expect(dialog.open).toBe(false);
    } finally {
      vi.useRealTimers();
      fixture.destroy();
    }
  });

  it('toggles a reaction without exposing edit or unsend on someone else’s message', () => {
    const { fixture, component, root } = setup();
    fixture.componentRef.setInput('editable', false);
    fixture.componentRef.setInput('message', { ...message, my_reaction: '👍' });
    fixture.detectChanges();
    expect(root.querySelector('.menu-panel')?.textContent).not.toMatch(/Edit|Unsend/);
    component.react('👍');
    const request = TestBed.inject(HttpTestingController).expectOne(url + '/reaction');
    expect(request.request.method).toBe('PUT');
    expect(request.request.body).toEqual({ emoji: null });
    request.flush({ ...message, message_revision: 3, reactions: [], my_reaction: null });
  });
});
