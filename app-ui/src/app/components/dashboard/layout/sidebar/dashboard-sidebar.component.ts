import { BrandLogoComponent } from '../../../brand-logo/brand-logo.component';
import { Component, ElementRef, input, model, output, viewChild } from '@angular/core';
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

  focusToggle(): void { this.toggle()?.nativeElement.focus(); }
}
