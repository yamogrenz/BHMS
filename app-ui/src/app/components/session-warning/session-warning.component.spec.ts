import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { Router } from '@angular/router';
import { AuthSessionService } from '../../services/auth-session.service';
import { SessionWarningComponent } from './session-warning.component';
describe('Inactivity warning', () => {
  const warning = signal<{ seconds: number; absolute: boolean } | null>(null);
  const stay = vi.fn(), logout = vi.fn(), navigate = vi.fn();
  beforeEach(() => {
    warning.set(null); stay.mockReset(); logout.mockReset(); navigate.mockReset();
    TestBed.configureTestingModule({ imports: [SessionWarningComponent], providers: [
      { provide: AuthSessionService, useValue: { warning, continuing: signal(false), sessionError: signal(''), staySignedIn: stay, logout } },
      { provide: Router, useValue: { navigateByUrl: navigate } },
    ] });
  });
  afterEach(() => TestBed.resetTestingModule());
  it('shows a clear countdown and provides a Stay signed in action', () => {
    const f = TestBed.createComponent(SessionWarningComponent); warning.set({ seconds: 90, absolute: false }); f.detectChanges();
    expect(f.nativeElement.textContent).toContain('1:30');
    expect(f.nativeElement.querySelector('[role="alertdialog"]')).not.toBeNull();
    f.nativeElement.querySelector('.session-primary').click(); expect(stay).toHaveBeenCalledOnce();
    warning.set(null); f.detectChanges(); expect(f.nativeElement.querySelector('[role="alertdialog"]')).toBeNull();
  });
  it('does not offer to extend an absolute session limit', () => {
    const f = TestBed.createComponent(SessionWarningComponent); warning.set({ seconds: 120, absolute: true }); f.detectChanges();
    expect(f.nativeElement.textContent).toContain('security time limit'); expect(f.nativeElement.querySelector('.session-primary')).toBeNull();
  });
  it('keeps the dialog available for retry if server sign-out fails', async () => {
    logout.mockRejectedValue(new Error('Offline'));
    const f = TestBed.createComponent(SessionWarningComponent); warning.set({ seconds: 120, absolute: false }); f.detectChanges();
    await f.componentInstance.signOut(); f.detectChanges(); expect(f.nativeElement.textContent).toContain('Could not sign out'); expect(navigate).not.toHaveBeenCalled();
  });
});
