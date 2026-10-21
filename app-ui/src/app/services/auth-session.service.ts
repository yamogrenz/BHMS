import { Injectable, computed, signal } from '@angular/core';
import { User } from '../models';

@Injectable({ providedIn: 'root' })
export class AuthSessionService {
  readonly token = signal(localStorage.getItem('bhms_token') ?? '');
  readonly user = signal<User | null>(this.restoreUser());
  readonly isAuthenticated = computed(() => Boolean(this.token() && this.user()));

  startSession(user: User, accessToken: string): void {
    this.token.set(accessToken);
    this.user.set(user);
    localStorage.setItem('bhms_token', accessToken);
    localStorage.setItem('bhms_user', JSON.stringify(user));
  }

  clearSession(): void {
    localStorage.removeItem('bhms_token');
    localStorage.removeItem('bhms_user');
    this.token.set('');
    this.user.set(null);
  }

  private restoreUser(): User | null {
    try {
      return JSON.parse(localStorage.getItem('bhms_user') ?? 'null') as User | null;
    } catch {
      return null;
    }
  }
}
