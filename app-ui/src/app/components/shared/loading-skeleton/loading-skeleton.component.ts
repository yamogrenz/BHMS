import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
export type SkeletonVariant =
  'rows' | 'cards' | 'details' | 'dashboard' | 'text' | 'media' | 'conversation' | 'chart';
@Component({
  selector: 'app-loading-skeleton',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './loading-skeleton.component.html',
  styleUrl: './loading-skeleton.component.css',
  host: {
    role: 'status',
    'aria-live': 'polite',
    'aria-busy': 'true',
    '[attr.aria-label]': 'label()',
  },
})
export class LoadingSkeletonComponent {
  readonly variant = input<SkeletonVariant>('rows');
  readonly label = input('Loading content');
  readonly rows = input(3);
  readonly items = computed(() =>
    Array.from(
      { length: Math.max(1, Math.min(6, Math.floor(Number(this.rows()) || 3))) },
      (_, i) => i,
    ),
  );
}
