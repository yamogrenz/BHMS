import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { timeout } from 'rxjs';
import { User } from '../../models';
import { AuthSessionService } from '../../services/auth-session.service';
export interface OwnerDocument {
  id: number;
  kind: 'government_id' | 'authorization';
  url: string;
  created_at: string;
}
export interface OwnerApplication {
  user: User;
  status: string;
  version: number;
  reason: string;
  applicantType: 'owner' | 'manager';
  submittedAt?: string;
  reviewedAt?: string;
  identityConsent?:{version:string;acknowledgedAt:string}|null;
  documents: OwnerDocument[];
  history: { status: string; reason: string; created_at: string }[];
}
@Injectable({ providedIn: 'root' })
export class OwnerOnboardingService {
  private readonly http = inject(HttpClient);
  readonly session = inject(AuthSessionService);
  readonly api = 'http://localhost:5000/api/auth/owner-onboarding';
  options() {
    return { headers: { Authorization: 'Bearer ' + this.session.token() } };
  }
  load() {
    return this.http.get<OwnerApplication>(this.api, this.options()).pipe(timeout(12000));
  }
  requestCode() {
    return this.http
      .post<{ challenge?: string; retryAfter?: number; verified?: boolean }>(
        this.api + '/email/request',
        {},
        this.options(),
      )
      .pipe(timeout(15000));
  }
  verify(challenge: string, code: string) {
    return this.http
      .post(this.api + '/email/verify', { challenge, code }, this.options())
      .pipe(timeout(12000));
  }
  save(body: unknown) {
    return this.http
      .put<{ message: string; version: number }>(this.api, body, this.options())
      .pipe(timeout(20000));
  }
}
