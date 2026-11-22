import { BrandLogoComponent } from '../../../brand-logo/brand-logo.component';
import { Component, computed, ElementRef, input, model, output, viewChild } from '@angular/core';
import type { User } from '../../../../models';

export interface DashboardNavItem { id: string; label: string; icon: string; count?: number; }

@Component({
  selector: 'aside[dashboardSidebar]',
  imports: [BrandLogoComponent],
  templateUrl: './dashboard-sidebar.component.html',
})
export class DashboardSidebarComponent {
  readonly items = input<readonly DashboardNavItem[]>([]);
  readonly page = input('overview');
  readonly userRole = input<User['role']>('tenant');
  readonly open = model(false);
  readonly navigationRequested = output<string>();
  readonly browseRequested = output<void>();
  private readonly toggle = viewChild<ElementRef<HTMLButtonElement>>('navigationToggle');

  readonly navigationItems = computed<readonly DashboardNavItem[]>(() => {
    const items = this.items();
    return [
      ...items.filter(item => item.id !== 'support' && item.id !== 'system-logs'),
      ...(this.userRole() === 'tenant' ? [{id:'browse', label:'Browse rooms', icon:'⌂'}] : []),
      ...items.filter(item => item.id === 'support').map(item => ({
        ...item, label:this.userRole() === 'admin' ? 'Support inbox' : 'KALIrent Support',
      })),
      ...(this.userRole() === 'admin' ? items.filter(item => item.id === 'system-logs') : []),
    ];
  });

  navigate(id: string): void {
    if (id === 'browse') {
      this.open.set(false);
      this.browseRequested.emit();
    } else {
      this.navigationRequested.emit(id);
    }
  }

  focusToggle(): void { this.toggle()?.nativeElement.focus(); }
}
