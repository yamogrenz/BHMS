import { CommonModule } from '@angular/common';
import { Component, EventEmitter, HostListener, Input, Output, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { User } from '../../models';
import { MessagingService } from '../../services/messaging.service';

export interface DashboardAlert {
  id: number;
  message: string;
  createdAt: string;
  tab?: string;
  target?: { type: 'booking' | 'visit' | 'payment'; recordId: number } | { type:'rent_due'; recordId:number; rentMonth:string };
}

@Component({
  selector: 'app-dashboard-toolbar',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './dashboard-toolbar.component.html',
  styleUrl: './dashboard-toolbar.component.css',
})
export class DashboardToolbarComponent {
  readonly messaging = inject(MessagingService);
  private readonly router = inject(Router);
  @Input({ required: true }) user!: User;
  @Input() shortcuts: { id: string; label: string; icon: string }[] = [];
  @Input() alerts: DashboardAlert[] = [];
  @Output() readonly tabRequested = new EventEmitter<string>();
  @Output() readonly browseRequested = new EventEmitter<void>();
  @Output() readonly logoutRequested = new EventEmitter<void>();
  @Output() readonly alertRequested = new EventEmitter<DashboardAlert>();
  readonly openPanel = signal<'apps' | 'messages' | 'notifications' | 'profile' | null>(null);
  private lastReadAlert = 0;
  photoFailed = false;

  toggle(panel: 'apps' | 'messages' | 'notifications' | 'profile'): void {
    this.openPanel.set(this.openPanel() === panel ? null : panel);
    if (panel === 'notifications') this.lastReadAlert = this.alerts[0]?.id ?? 0;
  }
  @HostListener('document:keydown.escape')
  close(): void { this.openPanel.set(null); }
  unreadCount(): number { return this.alerts.filter((alert) => alert.id > this.lastReadAlert).length; }
  openTab(id: string): void { this.close(); this.tabRequested.emit(id); }
  openAlert(alert: DashboardAlert): void { this.close(); this.alertRequested.emit(alert); }
  openConversation(id: number): void { this.close(); this.router.navigate(['/dashboard'], { queryParams: { tab: 'messages', conversation: id } }); }
  browse(): void { this.close(); this.browseRequested.emit(); }
  logout(): void { this.close(); this.logoutRequested.emit(); }
  profilePhoto(): string | null {
    const photo = this.user.profile_image;
    return !photo || this.photoFailed ? null : /^(https?:|data:)/.test(photo) ? photo : `http://localhost:5000${photo.startsWith('/') ? '' : '/'}${photo}`;
  }
}
