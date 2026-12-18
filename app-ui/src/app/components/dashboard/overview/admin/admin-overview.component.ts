import { LoadingSkeletonComponent } from '../../../shared/loading-skeleton/loading-skeleton.component';
import { ProfileAvatarComponent } from '../../../shared/profile-avatar/profile-avatar.component';
import { Component, computed, input, output, signal } from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { User } from '../../../../models';
import { accountRole } from '../../../../account-role';
import { OverviewProperty, OverviewSources, buildAdminOverview } from './admin-overview.data';

export type OverviewDestination = 'users' | 'properties' | 'pendingOwners';

@Component({
  selector: 'app-admin-overview',
  imports: [LoadingSkeletonComponent, ProfileAvatarComponent,DatePipe, DecimalPipe],
  templateUrl: './admin-overview.component.html',
})
export class AdminOverviewComponent {
  readonly accountRole = accountRole;
  readonly users = input<readonly User[]>([]);
  readonly properties = input<readonly OverviewProperty[]>([]);
  readonly sources = input<OverviewSources>({ users: 'loading', properties: 'loading' });
  readonly refreshing = input(false);
  readonly updatedAt = input<string | null>(null);
  readonly now = input(new Date());
  readonly periodDays = signal(30);
  readonly refreshRequested = output<void>();
  readonly navigateRequested = output<OverviewDestination>();
  readonly accountSelected = output<User>();
  readonly propertySelected = output<OverviewProperty>();
  readonly data = computed(() => buildAdminOverview(this.users(), this.properties(), [], this.now(), this.periodDays()));
  readonly failures = computed(() => (['users', 'properties'] as const).filter(key => this.sources()[key] === 'error'));
  readonly growthReady = computed(() => this.sources().users === 'ready' && this.sources().properties === 'ready');
  setPeriod(value: string): void { const days = Number(value); if ([7, 30, 90].includes(days)) this.periodDays.set(days); }
  propertyStatus(status: string): string { return ({ approved: 'Active', pending: 'Pending review', suspended: 'Inactive' } as Record<string, string>)[status] || status; }
  monthDescription(point: ReturnType<typeof buildAdminOverview>['months'][number]): string {
    const count = (n: number, singular: string, plural = singular + 's') =>
      `${n} new ${n === 1 ? singular : plural}`;
    const entries = [
      count(point.tenants, 'tenant'), count(point.owners, 'owner'),
      count(point.managers, 'manager'), count(point.properties, 'property', 'properties'),
    ];
    return point.fullLabel + ' — ' + entries.join(', ');
  }
}
