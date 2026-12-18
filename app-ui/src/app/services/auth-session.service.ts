import { RecordActivityService } from './record-activity.service';
import { HttpBackend, HttpClient, HttpErrorResponse } from '@angular/common/http';
import { firstValueFrom, timeout } from 'rxjs';
import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { backendUrl } from './backend-origin.interceptor';
import { User } from '../models';

interface Claims { exp?: number; iat?: number; sid?: string; session_exp?: number; idle_exp?: number; idle_seconds?: number }
function claims(token: string): Claims {
  try {
    const value = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    return value && typeof value === 'object' ? value : {};
  } catch { return {}; }
}
const time = (seconds?: number) => typeof seconds === 'number' && Number.isFinite(seconds) ? seconds * 1000 : 0;
const RETURN_PAGE = 'kalirent_return_page';
const SIGN_OUT = 'kalirent_signed_out';

export function ownerVerificationComplete(user: User): boolean {
  return user.role === 'owner' && user.owner_verification_status === 'approved' &&
    (!user.owner_onboarding_required || !!user.email_verified_at);
}

@Injectable({ providedIn: 'root' })
export class AuthSessionService {
  private readonly recordActivity = inject(RecordActivityService);
  private readonly router = inject(Router);
  private readonly backend = inject(HttpBackend, { optional: true });
  private readonly raw = this.backend ? new HttpClient(this.backend) : null;
  private timer?: ReturnType<typeof setTimeout>;
  private activityTimer?: ReturnType<typeof setTimeout>;
  private renewal: Promise<string> | null = null;
  private generation = 0;
  private lastActivitySent = 0;
  private retryAt = 0;
  private idleDeadline = 0;
  private absoluteDeadline = 0;
  private clockOffset = 0;
  private destroyed = false;
  readonly token = signal('');
  readonly user = signal<User | null>(null);
  readonly warning = signal<{ seconds: number; absolute: boolean } | null>(null);
  readonly continuing = signal(false);
  readonly sessionError = signal('');
  readonly signingOut = signal(false);
  readonly signOutError = signal('');
  readonly signOutRevoked = signal(false);
  private logoutPending: Promise<void> | null = null;
  private logoutDestination = '/auth/login';
  private logoutScope: 'current' | 'all' = 'current';
  readonly isAuthenticated = computed(() => Boolean(this.token() && this.user()));
  readonly ownerOnboarding = computed(() => {
    const u = this.user();
    return u?.role === 'owner' && !ownerVerificationComplete(u);
  });

  constructor() {
    RecordActivityService.purgeStorage();
    this.clearLegacyStorage();
    const activity = (event: Event) => {
      // Synthetic events and background polling must never keep a session alive.
      if (event.isTrusted && document.visibilityState !== 'hidden') this.noteActivity();
    };
    const resume = () => { if (document.visibilityState !== 'hidden') this.checkSession(); };
    const signedOut = (event: StorageEvent) => {
      if (event.key === SIGN_OUT && this.token()) this.endLocalSession();
    };
    const events = ['pointerdown', 'keydown', 'wheel', 'touchstart'];
    events.forEach(type => document.addEventListener(type, activity, { capture: true, passive: true }));
    window.addEventListener('focus', resume);
    document.addEventListener('visibilitychange', resume);
    window.addEventListener('storage', signedOut);
    inject(DestroyRef).onDestroy(() => {
      this.destroyed = true;
      this.generation++;
      clearTimeout(this.timer);
      clearTimeout(this.activityTimer);
      events.forEach(type => document.removeEventListener(type, activity, true));
      window.removeEventListener('focus', resume);
      document.removeEventListener('visibilitychange', resume);
      window.removeEventListener('storage', signedOut);
    });
  }

  startSession(user: User, accessToken: string): void {
    this.generation++;
    this.renewal = null;
    clearTimeout(this.activityTimer);
    this.lastActivitySent = Date.now();
    this.idleDeadline = 0;
    this.absoluteDeadline = 0;
    this.applySession(user, accessToken);
  }

  private applySession(user: User, accessToken: string): void {
    const c = claims(accessToken), admin = user.role === 'admin';
    const now = Date.now();
    this.clockOffset = time(c.iat) ? now - time(c.iat) : 0;
    const absolute = time(c.session_exp) ? time(c.session_exp) + this.clockOffset : now + (admin ? 4 : 8) * 3600_000;
    const idle = time(c.idle_exp) ? time(c.idle_exp) + this.clockOffset : now + (admin ? 15 : 30) * 60_000;
    this.absoluteDeadline = this.absoluteDeadline ? Math.min(absolute, this.absoluteDeadline) : absolute;
    this.idleDeadline = Math.max(idle, this.idleDeadline);
    this.retryAt = 0;
    this.token.set(accessToken);
    if (this.user() && (this.user()?.id !== user.id || this.user()?.role !== user.role))
      this.recordActivity.clearSession();
    if (this.user()?.id === user.id && this.user()?.role === user.role) this.updateUser(user);
    else this.user.set(user);
    this.warning.set(null);
    this.sessionError.set('');
    this.scheduleCheck();
  }

  updateUser(user: User): void {
    const current = this.user();
    if (!current || Number(current.id) !== Number(user.id)) return;
    const updated = { ...current, ...user };
    if (JSON.stringify(current) !== JSON.stringify(updated)) this.user.set(updated);
  }
  updateProfilePhoto(photo: string): void {
    const current = this.user();
    if (current && this.token()) this.user.set({ ...current, profile_image: photo });
  }

  clearSession(): void {
    this.recordActivity.clearSession();
    this.generation++;
    clearTimeout(this.timer);
    clearTimeout(this.activityTimer);
    this.renewal = null;
    this.clearLegacyStorage();
    this.token.set('');
    this.user.set(null);
    this.warning.set(null);
    this.continuing.set(false);
    this.sessionError.set('');
  }

  private request(path: string): Promise<{ user: User; accessToken: string }> {
    if (!this.raw) return Promise.reject(new Error('Session connection unavailable.'));
    return firstValueFrom(this.raw.post<{ user: User; accessToken: string }>(
      backendUrl('http://localhost:5000/api/auth/' + path, window.location), {},
      { withCredentials: true, headers: { 'X-KALIrent-Session': '1', ...(path === 'logout-all' ? { Authorization: 'Bearer ' + this.token() } : {}) } },
    ).pipe(timeout(8000)));
  }

  needsRenewal(token = this.token()): boolean {
    const exp = time(claims(token).exp);
    const expiry = exp ? exp + this.clockOffset : 0;
    return Boolean(expiry && expiry <= Date.now() + 60_000);
  }
  sameSession(token: string): boolean {
    const sid = claims(token).sid;
    return token === this.token() || Boolean(sid && sid === claims(this.token()).sid);
  }

  async validToken(): Promise<string> {
    if (this.signingOut()) throw new Error('Sign-out in progress.');
    if (!this.token()) throw new Error('Your session has ended.');
    if (Date.now() >= this.absoluteDeadline) {
      this.expireSession(this.token());
      throw new Error('Your session has ended.');
    }
    if (Date.now() >= this.idleDeadline || this.needsRenewal()) return this.refreshSession();
    return this.token();
  }

  refreshSession(): Promise<string> {
    if (this.signingOut()) return Promise.reject(new Error('Sign-out in progress.'));
    if (this.renewal) return this.renewal;
    const generation = this.generation, expected = this.token();
    const pending = this.request('session').then(result => {
      if (this.destroyed || generation !== this.generation) throw new Error('Session changed.');
      // Renewal preserves forms and the current route; it never records activity.
      this.applySession(result.user, result.accessToken);
      return result.accessToken;
    }).catch(error => {
      if (!this.destroyed && generation === this.generation) {
        if (error instanceof HttpErrorResponse && error.status === 401) this.expireSession(expected);
        else {
          this.retryAt = Date.now() + 15_000;
          this.sessionError.set('Connection interrupted. We will retry your session automatically.');
        }
      }
      throw error;
    }).finally(() => { if (this.renewal === pending) this.renewal = null; });
    this.renewal = pending;
    return pending;
  }

  private noteActivity(): void {
    if (this.signingOut() || !this.token() || this.warning() || this.activityTimer || this.continuing()) return;
    // At most one report per 30 seconds, with a trailing report for recent input.
    this.activityTimer = setTimeout(() => {
      this.activityTimer = undefined;
      void this.reportActivity().catch(() => {});
    }, Math.max(0, 30_000 - (Date.now() - this.lastActivitySent)));
  }

  private async reportActivity(): Promise<void> {
    const generation = this.generation, expected = this.token();
    if (!expected || this.signingOut()) return;
    this.lastActivitySent = Date.now();
    try {
      const result = await this.request('activity');
      if (!this.destroyed && generation === this.generation) {
        // An older renewal response must not shorten a newer activity deadline.
        const deadline = this.idleDeadline;
        this.applySession(result.user, result.accessToken);
        this.idleDeadline = Math.max(deadline, this.idleDeadline);
      }
    } catch (error) {
      if (!this.destroyed && generation === this.generation) {
        if (error instanceof HttpErrorResponse && error.status === 401) this.expireSession(expected);
        else this.sessionError.set('Could not extend your session. Check your connection and try again.');
      }
      throw error;
    }
  }

  async staySignedIn(): Promise<void> {
    if (this.continuing()) return;
    this.continuing.set(true);
    try { await this.reportActivity(); } catch { /* Keep the warning available for retry. */ }
    finally { this.continuing.set(false); }
  }

  private checkSession(): void {
    if (this.signingOut() || !this.token() || this.destroyed) return;
    const now = Date.now();
    if (now >= this.absoluteDeadline) { this.expireSession(this.token()); return; }
    if (now >= this.idleDeadline) {
      // Another tab may still be active. Ask the server without extending idle time.
      void this.refreshSession().catch(() => {
        if (this.token() && Date.now() >= this.idleDeadline) this.expireSession(this.token());
      });
    } else {
      const remaining = Math.min(this.idleDeadline, this.absoluteDeadline) - now;
      const absolute = this.absoluteDeadline <= this.idleDeadline;
      this.warning.set(remaining <= 120_000 ? { seconds: Math.max(0, Math.ceil(remaining / 1000)), absolute } : null);
      if (this.needsRenewal() && now >= this.retryAt && !this.continuing())
        void this.refreshSession().catch(() => {});
    }
    this.scheduleCheck();
  }
  private scheduleCheck(): void {
    clearTimeout(this.timer);
    if (!this.signingOut() && this.token() && !this.destroyed) this.timer = setTimeout(() => this.checkSession(), 1000);
  }

  expireSession(expectedToken: string): void {
    if (!expectedToken || !this.sameSession(expectedToken)) return;
    // Clear local access immediately, then revoke the cookie even if the JWT expired.
    this.endLocalSession();
    void this.request('logout').catch(() => {});
    this.broadcastSignOut();
  }
  private endLocalSession(): void {
    try {
      const page = this.router.url;
      if (page && /^\/(dashboard|browse|owner-onboarding)(?:[?]|$)/.test(page))
        sessionStorage.setItem(RETURN_PAGE, page.split('#')[0]);
    } catch { /* Returning to the dashboard is always safe. */ }
    this.clearSession();
    void this.router.navigateByUrl('/auth/login', { replaceUrl: true });
  }
  returnAfterLogin(fallback: string): string {
    try {
      const page = sessionStorage.getItem(RETURN_PAGE);
      sessionStorage.removeItem(RETURN_PAGE);
      if (fallback !== '/owner-onboarding' && fallback !== '/property-team' && page && /^\/(dashboard|browse|owner-onboarding)(?:[?]|$)/.test(page)) return page;
    } catch { /* Storage can be unavailable in private browsers. */ }
    return fallback;
  }
  private broadcastSignOut(): void {
    try { localStorage.setItem(SIGN_OUT, Date.now() + ':' + Math.random()); } catch { /* No credentials are stored. */ }
  }
  private clearLegacyStorage(): void {
    try { localStorage.removeItem('bhms_token'); localStorage.removeItem('bhms_user'); } catch { /* Memory-only tokens. */ }
  }
  async initialize(): Promise<void> {
    try { const result = await this.request('session'); this.startSession(result.user, result.accessToken); }
    catch { this.clearSession(); }
  }
  logout(destination = '/auth/login', scope: 'current' | 'all' = 'current'): Promise<void> {
    if (this.logoutPending) return this.logoutPending;
    if (!this.signingOut()) {
      this.logoutDestination = destination.startsWith('/') && !destination.startsWith('//') ? destination : '/auth/login';
      this.logoutScope = scope;
      this.signOutRevoked.set(false);
    }
    this.signingOut.set(true);
    this.signOutError.set('');
    // In-flight renewals cannot restore credentials while sign-out is in progress.
    this.generation++;
    clearTimeout(this.timer);
    clearTimeout(this.activityTimer);
    this.activityTimer = undefined;
    const pending = this.performLogout().finally(() => {
      if (this.logoutPending === pending) this.logoutPending = null;
    });
    this.logoutPending = pending;
    return pending;
  }
  private async performLogout(): Promise<void> {
    try {
      if (!this.signOutRevoked()) {
        await this.request(this.logoutScope === 'all' ? 'logout-all' : 'logout');
        this.signOutRevoked.set(true);
        this.clearSession();
        this.broadcastSignOut();
      }
      const opened = await this.router.navigateByUrl(this.logoutDestination, { replaceUrl: true });
      if (opened === false) throw new Error('Navigation cancelled.');
      this.signingOut.set(false);
    } catch {
      const message = this.signOutRevoked()
        ? 'You are signed out, but we could not open the next page. Select Continue to try again.'
        : 'Could not sign out on the server. Check your connection and try again.';
      this.signOutError.set(message);
      throw new Error(message);
    }
  }
  retryLogout(): Promise<void> { return this.logout(this.logoutDestination, this.logoutScope); }
  cancelLogout(): void {
    if (this.logoutPending || !this.signOutError() || this.signOutRevoked()) return;
    this.signingOut.set(false);
    this.signOutError.set('');
    this.scheduleCheck();
  }
}
