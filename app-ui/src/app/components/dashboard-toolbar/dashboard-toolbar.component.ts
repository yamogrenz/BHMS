import { CommonModule } from '@angular/common';
import { Component, EventEmitter, HostListener, Input, OnChanges, Output, SimpleChanges, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { User } from '../../models';
import { MessagingService } from '../../services/messaging.service';

export interface DashboardAlert {
  id: number;
  message: string;
  createdAt: string;
  tab?: string;
  read?: boolean;
  target?: { type: 'booking' | 'visit' | 'payment' | 'lease' | 'user' | 'property' | 'maintenance'; recordId: number } | { type:'rent_due'; recordId:number; rentMonth:string };
}

@Component({
  selector: 'app-dashboard-toolbar',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './dashboard-toolbar.component.html',
  styleUrl: './dashboard-toolbar.component.css',
})
export class DashboardToolbarComponent implements OnChanges {
  readonly messaging = inject(MessagingService);
  private readonly router = inject(Router);
  @Input({ required: true }) user!: User;
  @Input() shortcuts: { id: string; label: string; icon: string }[] = [];
  @Input() alerts: DashboardAlert[] = [];
  @Output() readonly tabRequested = new EventEmitter<string>();
  @Output() readonly logoutRequested = new EventEmitter<void>();
  @Output() readonly alertRequested = new EventEmitter<DashboardAlert>();
  @Output() readonly alertsRead = new EventEmitter<number[]>();
  readonly openPanel = signal<'apps' | 'messages' | 'notifications' | 'profile' | null>(null);
  private readonly readIds = signal(new Set<number>());
  readonly alertFilter = signal<'all' | 'unread'>('all');
  photoFailed = false;

  toggle(panel: 'apps' | 'messages' | 'notifications' | 'profile'): void {
    this.openPanel.set(this.openPanel() === panel ? null : panel);
    if (panel === 'notifications') this.alertFilter.set('all');
  }
  ngOnChanges(changes: SimpleChanges): void {
    const previous = changes['user']?.previousValue as User | undefined;
    if (previous && (previous.id !== this.user.id || previous.role !== this.user.role)) { this.readIds.set(new Set()); this.close(); }
  }
  @HostListener('document:keydown.escape')
  close(): void { this.openPanel.set(null); }
  isUnread(alert: DashboardAlert): boolean { return !alert.read && !this.readIds().has(alert.id); }
  unreadCount(): number { return this.alerts.filter(alert => this.isUnread(alert)).length; }
  alertGroups(): {label: string; records: DashboardAlert[]}[] {
    const unread = this.alerts.filter(alert => this.isUnread(alert)), read = this.alerts.filter(alert => !this.isUnread(alert));
    return [{label: 'Unread', records: unread}, ...(this.alertFilter() === 'all' ? [{label: 'Earlier', records: read}] : [])].filter(group => group.records.length);
  }
  markRead(ids: number[]): void { this.readIds.update(read => new Set([...read, ...ids])); this.alertsRead.emit(ids); }
  markAllRead(): void { this.markRead(this.alerts.filter(alert => this.isUnread(alert)).map(alert => alert.id)); }
  alertIcon(alert: DashboardAlert): string { return ({booking: '▣', visit: '◷', payment: '₱', lease: '⌂', rent_due: '₱', user: '♙', property: '⌂', maintenance: '⚒'} as Record<string,string>)[alert.target?.type || ''] || '●'; }
  openTab(id: string): void { this.close(); this.tabRequested.emit(id); }
  openAlert(alert: DashboardAlert): void { this.markRead([alert.id]); this.close(); this.alertRequested.emit(alert); }
  openConversation(id: number): void { this.close(); this.router.navigate(['/dashboard'], { queryParams: { tab: 'messages', conversation: id } }); }
  logout(): void { this.close(); this.logoutRequested.emit(); }
  profilePhoto(): string | null {
    const photo = this.user.profile_image;
    return !photo || this.photoFailed ? null : /^(https?:|data:)/.test(photo) ? photo : `http://localhost:5000${photo.startsWith('/') ? '' : '/'}${photo}`;
  }
}
