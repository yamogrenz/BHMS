import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, ElementRef, inject, input, OnChanges, OnDestroy, output, signal, SimpleChanges, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import type { Subscription } from 'rxjs';
import { AuthSessionService } from '../../services/auth-session.service';

export interface TeamActivity {
  actor_role?: string;
  invitation_expires_at?: string;
  id: number | string;
  action: string;
  actor_name: string | null;
  created_at: string;
  record_reference?: string | null;
  record_uuid?: string | null;
  subject_name?: string | null;
  invited_email?: string | null;
  details?: {
    permissions?: string[];
    expiresAt?: string | null;
    visibility?: string;
    photos?: { added: number; removed: number; total: number; coverChanged: boolean };
    roomNumber?: string;
    proposedTime?: string;
    requestedTime?: string;
    fromStatus?: string;
    toStatus?: string;
    invitationId?: string;
    leaseId?: number | string;
  } | null;
}
interface ActivityPage { events: TeamActivity[]; total: number; through: string | null; }
const emptyFilters = () => ({ q: '', role: '', category: '', period: '', from: '', to: '' });

@Component({
  selector: 'app-team-activity',
  imports: [CommonModule, FormsModule],
  templateUrl: './team-activity.component.html',
  styleUrl: './team-activity.component.css',
})
export class TeamActivityComponent implements OnChanges, OnDestroy {
  readonly propertyId = input.required<number>();
  readonly propertyName = input.required<string>();
  readonly recent = input.required<TeamActivity[]>();
  readonly total = input.required<number>();
  readonly details = output<TeamActivity>();
  readonly history = viewChild.required<ElementRef<HTMLDialogElement>>('history');
  readonly results = viewChild.required<ElementRef<HTMLElement>>('results');
  private readonly http = inject(HttpClient);
  private readonly session = inject(AuthSessionService);
  private request?: Subscription;
  private timer?: ReturnType<typeof setTimeout>;
  readonly categories = ['rooms','bookings','visits','maintenance','leases','payments','messages','permissions','properties','reviews'];
  readonly data = signal<ActivityPage | null>(null);
  readonly error = signal('');
  readonly pageSize = 10;
  expanded = true;
  page = 1;
  filters = emptyFilters();
  get pages() { return Math.max(1, Math.ceil((this.data()?.total ?? 0) / this.pageSize)); }
  get invalidRange() {
    const { period, from, to } = this.filters;
    return period === 'custom' && (!from || !to || from > to);
  }

  tone(action: string) {
    if (/_(declined|revoked|removed|ended)$/.test(action)) return 'red';
    if (action.startsWith('team_message_')) return 'purple';
    if (/^(permissions_|manager_invited|review_reported)/.test(action)) return 'amber';
    if (/_(joined|accepted|approved|added|created|verified|recorded|reactivated)$/.test(action)) return 'green';
    return 'blue';
  }
  label(action: string) { return action.replaceAll('_',' ').replace(/^./, c => c.toUpperCase()); }

  open() {
    this.history().nativeElement.showModal();
    this.reset();
  }
  close() {
    this.cancelRequest();
    this.history().nativeElement.close();
    this.data.set(null);
  }
  ngOnChanges(changes: SimpleChanges) {
    if (changes['propertyId'] && !changes['propertyId'].firstChange) this.close();
  }
  ngOnDestroy() { this.cancelRequest(); }
  private cancelRequest() {
    clearTimeout(this.timer);
    this.request?.unsubscribe();
  }
  reset() {
    this.filters = emptyFilters();
    this.load();
  }
  search() {
    this.cancelRequest();
    this.data.set(null);
    this.error.set('');
    this.timer = setTimeout(() => this.load(), 250);
  }
  private through: string | null = null;
  load(page = 1, keepSnapshot = false) {
    this.cancelRequest();
    if (!keepSnapshot) this.through = null;
    this.page = page;
    this.error.set('');
    this.data.set(null);
    this.results().nativeElement.scrollTop = 0;
    if (this.invalidRange) return;
    const { q, role, category, period, from, to } = this.filters;
    const params = new URLSearchParams({page:String(page), q:q.trim(), role, category, period});
    if (period === 'custom') { params.set('from', from); params.set('to', to); }
    if (this.through) params.set('through', this.through);
    this.request = this.http.get<ActivityPage>(
      'http://localhost:5000/api/property-team/' + this.propertyId() + '/team/activity?' + params,
      { headers: { Authorization: 'Bearer ' + this.session.token() } },
    ).subscribe({
      next: data => { this.through = data.through; this.data.set(data); },
      error: err => this.error.set(err.error?.message || 'Could not load team activity. Please try again.'),
    });
  }
}
