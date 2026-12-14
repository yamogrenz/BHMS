import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { User } from '../../models';
import { MessagingService } from '../../services/messaging.service';
import { SupportService } from '../../services/support.service';
import { DashboardToolbarComponent } from './dashboard-toolbar.component';

describe('Profile verification navigation', () => {
  const owner: User = { id: 7, role: 'owner', full_name: 'Owner Example', email: 'owner@example.test' };

  beforeEach(async () => {
    TestBed.configureTestingModule({
      imports: [DashboardToolbarComponent],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: MessagingService, useValue: { unreadCount: signal(0) } },
        { provide: SupportService, useValue: { unread: signal(0) } },
      ],
    });
    await TestBed.compileComponents();
  });

  function profile(user: User) {
    const fixture = TestBed.createComponent(DashboardToolbarComponent);
    fixture.componentRef.setInput('user', user);
    fixture.componentInstance.openPanel.set('profile');
    fixture.detectChanges();
    return fixture;
  }

  it('replaces the owner action with a verified badge and history link only after approval', () => {
    const awaitingReview: User = { ...owner, owner_verification_status: 'pending', owner_onboarding_required: true,
      email_verified_at: '2026-12-13T00:00:00Z' };
    const fixture = profile(awaitingReview);
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('.toolbar-verification-history')).toBeNull();
    expect([...root.querySelectorAll('button')].some(button => button.textContent?.trim() === 'Owner verification')).toBe(true);

    fixture.componentRef.setInput('user', { ...awaitingReview, owner_verification_status: 'approved' });
    fixture.detectChanges();
    expect(root.querySelector('.toolbar-role')?.textContent?.trim()).toBe('Verified owner');
    expect(root.querySelector('.toolbar-verification-history')?.getAttribute('aria-haspopup')).toBe('dialog');
    expect([...root.querySelectorAll('button')].some(button => button.textContent?.trim() === 'Owner verification')).toBe(false);
    fixture.destroy();
  });

  it('opens history in place, retries a failed load and restores focus on dismissal', async () => {
    const fixture = profile({ ...owner, owner_verification_status: 'approved' });
    const root = fixture.nativeElement as HTMLElement;
    const http = TestBed.inject(HttpTestingController);
    const url = 'http://localhost:5000/api/auth/owner-onboarding';
    const trigger = root.querySelector<HTMLButtonElement>('.toolbar-verification-history')!;
    const location = window.location.href;
    trigger.focus();
    trigger.click();
    fixture.detectChanges();
    http.expectOne(url).flush({}, { status: 503, statusText: 'Unavailable' });
    await fixture.whenStable();
    const dialog = root.querySelector<HTMLDialogElement>('app-verification-history-dialog dialog')!;
    fixture.componentRef.setInput('alerts', []);
    fixture.detectChanges();
    expect(root.contains(dialog)).toBe(true);
    expect(dialog.open).toBe(true);
    dialog.querySelector<HTMLButtonElement>('.history-body button')!.click();
    http.expectOne(url).flush({ user: owner, applicantType: 'owner', status: 'approved', history: [
      { status: 'approved', created_at: '2026-12-13T00:00:00Z', reason: 'Identity confirmed.' },
    ] });
    await fixture.whenStable();
    expect(dialog.textContent).toContain('Identity confirmed.');
    dialog.dispatchEvent(new Event('cancel', { cancelable: true }));
    await fixture.whenStable();
    expect(root.querySelector('app-verification-history-dialog dialog')).toBeNull();
    expect(document.activeElement).toBe(trigger);
    expect(window.location.href).toBe(location);
    http.verify();
    fixture.destroy();
  });

  it('shows the appropriate label for approved manager accounts and no history link for tenants', () => {
    const fixture = profile({ ...owner, account_type: 'manager', owner_verification_status: 'approved' });
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('.toolbar-role')?.textContent?.trim()).toBe('Verified manager');
    fixture.componentRef.setInput('user', { ...owner, role: 'tenant', owner_verification_status: 'approved' });
    fixture.detectChanges();
    fixture.componentInstance.openPanel.set('profile');
    fixture.detectChanges();
    expect(root.querySelector('.toolbar-role')?.textContent?.trim()).toBe('Tenant');
    expect(root.querySelector('.toolbar-verification-history')).toBeNull();
    fixture.destroy();
  });
});
