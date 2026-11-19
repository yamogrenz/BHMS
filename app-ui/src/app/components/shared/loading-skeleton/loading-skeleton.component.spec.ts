import { TestBed } from '@angular/core/testing';
import { LoadingSkeletonComponent, SkeletonVariant } from './loading-skeleton.component';
describe('Accessible loading skeleton', () => {
  it('exposes one meaningful loading status and hides decorative shapes', async () => {
    const f = TestBed.createComponent(LoadingSkeletonComponent);
    f.componentRef.setInput('label', 'Loading payment details');
    f.detectChanges();
    const host = f.nativeElement as HTMLElement;
    expect(host.getAttribute('role')).toBe('status');
    expect(host.getAttribute('aria-busy')).toBe('true');
    expect(host.getAttribute('aria-label')).toBe('Loading payment details');
    expect(host.querySelector('.skeleton')?.getAttribute('aria-hidden')).toBe('true');
    expect(host.querySelectorAll('button,input,a,[tabindex]')).toHaveLength(0);
  });
  it('supports every layout without interactive fake controls', () => {
    const f = TestBed.createComponent(LoadingSkeletonComponent);
    for (const variant of [
      'rows',
      'cards',
      'details',
      'dashboard',
      'text',
      'media',
      'conversation',
      'chart',
    ] as SkeletonVariant[]) {
      f.componentRef.setInput('variant', variant);
      f.detectChanges();
      expect(f.nativeElement.querySelector('.block')).not.toBeNull();
      expect(f.nativeElement.querySelector('.skeleton').dataset.variant).toBe(variant);
    }
  });
  it('bounds placeholder counts even with an invalid or oversized row count', () => {
    const f = TestBed.createComponent(LoadingSkeletonComponent);
    f.componentRef.setInput('rows', 1000);
    f.detectChanges();
    expect(f.nativeElement.querySelectorAll('.row')).toHaveLength(6);
    f.componentRef.setInput('rows', -10);
    f.detectChanges();
    expect(f.nativeElement.querySelectorAll('.row')).toHaveLength(1);
  });
});
