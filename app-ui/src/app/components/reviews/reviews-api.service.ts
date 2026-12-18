import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, Injector, inject } from '@angular/core';
import { timeout } from 'rxjs';
import { AuthSessionService } from '../../services/auth-session.service';

export type StayType = 'monthly' | 'transient';
export type ListingKind = 'properties' | 'rooms';
export type Decision = 'dismissed' | 'hidden';

export interface Eligibility {
  state: 'eligible' | 'submitted' | 'expired' | 'unavailable';
  deadline: string | null;
}

interface ReviewPage<T> { records: T[]; hasMore: boolean; }

interface PublicReview {
  id: string;
  stayType: StayType;
  rating: number;
  comment: string;
  month: string;
}

export interface PublicReviewPage extends ReviewPage<PublicReview> {
  summary: { average: number | null; count: number };
}

export const reportReasons = [
  { value: 'private_information', label: 'Private information' },
  { value: 'harassment', label: 'Harassment' },
  { value: 'spam', label: 'Spam or fake review' },
  { value: 'other', label: 'Other policy violation' },
] as const;

export type ReportReason = typeof reportReasons[number]['value'];

export interface StaffReview {
  manager_activity?: import('../shared/manager-activity.component').ManagerActivity[] | null;
  id: string;
  stay_type: StayType;
  property_name: string;
  room_number: string;
  property_rating: number;
  room_rating: number | null;
  comment: string;
  created_at: string;
  reported?: boolean;
  reports?: { id: number; reason: ReportReason; details: string }[];
}

export function reviewError(error: unknown, fallback: string): string {
  const message = error instanceof HttpErrorResponse ? error.error?.message : null;
  return typeof message === 'string' ? message : fallback;
}

@Injectable({ providedIn: 'root' })
export class ReviewsApi {
  private readonly http = inject(HttpClient);
  private readonly injector = inject(Injector);
  private readonly url = 'http://localhost:5000/api/reviews';

  private auth() {
    return { headers: { Authorization: 'Bearer ' + this.injector.get(AuthSessionService).token() } };
  }

  private stayPath(type: StayType, bookingId: number) {
    return this.url + '/eligibility/' + type + '/' + bookingId;
  }

  eligibility(type: StayType, bookingId: number) {
    return this.http.get<Eligibility>(this.stayPath(type, bookingId), this.auth()).pipe(timeout(15000));
  }

  submit(type: StayType, bookingId: number, body: { propertyRating: number; roomRating: number | null; comment: string }) {
    return this.http.post<{ id: string }>(this.stayPath(type, bookingId), body, this.auth()).pipe(timeout(15000));
  }

  listing(kind: ListingKind, id: number, page: number) {
    return this.http.get<PublicReviewPage>(this.url + '/' + kind + '/' + id, { params: { page } }).pipe(timeout(15000));
  }

  staff(admin: boolean, property: number | null, page: number) {
    const path = admin ? '/moderation' : '/management';
    return this.http.get<ReviewPage<StaffReview>>(this.url + path, {
      ...this.auth(),
      params: { page, ...(property && !admin ? { property } : {}) },
    }).pipe(timeout(15000));
  }

  report(id: string, reason: ReportReason, details: string) {
    return this.http.post<{ message: string }>(this.url + '/' + id + '/report', { reason, details }, this.auth()).pipe(timeout(15000));
  }

  moderate(id: string, decision: Decision, note: string) {
    return this.http.patch<{ message: string }>(this.url + '/' + id + '/moderation', { decision, note }, this.auth()).pipe(timeout(15000));
  }
}
