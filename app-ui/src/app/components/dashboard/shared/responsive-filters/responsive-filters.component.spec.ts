import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormsModule } from '@angular/forms';
import { ResponsiveFiltersComponent } from './responsive-filters.component';

@Component({
  standalone: true,
  imports: [FormsModule, ResponsiveFiltersComponent],
  template: `<app-responsive-filters title="Visit filters" [summary]="'Status: ' + status" [searchable]="true" (resetRequested)="status = 'all'; query = ''">
    <label>Status<select [(ngModel)]="status"><option value="all">All</option><option value="pending">Pending</option></select></label>
    <label>Search<input type="search" [(ngModel)]="query" /></label>
  </app-responsive-filters>`,
})
class FilterHost {
  status = 'all';
  query = '';
}

describe('Responsive filters', () => {
  it('opens the on-demand search field from the icon and keeps its query after closing', async () => {
    const fixture = TestBed.createComponent(FilterHost);
    await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;
    const icon = root.querySelector<HTMLButtonElement>('.filter-search-button')!;
    expect(icon.getAttribute('aria-label')).toBe('Search in Visit filters');
    icon.click();
    await fixture.whenStable();
    await new Promise(resolve => setTimeout(resolve,0));
    const input = root.querySelector<HTMLInputElement>('input[type="search"]')!;
    expect(root.querySelector('[role="dialog"]')).not.toBeNull();
    expect(document.activeElement).toBe(input);
    input.value = 'Maria'; input.dispatchEvent(new Event('input',{ bubbles:true }));
    await fixture.whenStable();
    document.dispatchEvent(new KeyboardEvent('keydown',{ key:'Escape',bubbles:true }));
    await fixture.whenStable();
    expect(root.querySelector('[role="dialog"]')).toBeNull();
    expect(fixture.componentInstance.query).toBe('Maria');
    icon.click(); await fixture.whenStable();
    expect(input.value).toBe('Maria');
  });
  it('opens the compact controls without losing their existing filter bindings', async () => {
    const fixture = TestBed.createComponent(FilterHost);
    await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;
    root.querySelector<HTMLButtonElement>('.filter-summary')!.click();
    await fixture.whenStable();
    expect(root.querySelector('[role="dialog"]')?.getAttribute('aria-modal')).toBe('true');
    const select = root.querySelector('select')!;
    select.value = 'pending';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    await fixture.whenStable();
    expect(fixture.componentInstance.status).toBe('pending');
    expect(root.querySelector('.filter-summary')!.textContent).toContain('Status: pending');
    root.querySelector<HTMLButtonElement>('.filter-show-results')!.click();
    await fixture.whenStable();
    expect(root.querySelector('[role="dialog"]')).toBeNull();
    expect(fixture.componentInstance.status).toBe('pending');
  });

  it('resets filters and allows dismissal with Escape or the backdrop', async () => {
    const fixture = TestBed.createComponent(FilterHost);
    fixture.componentInstance.status = 'pending';
    fixture.componentInstance.query = 'Maria';
    await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;
    const trigger = root.querySelector<HTMLButtonElement>('.filter-summary')!;
    trigger.click();
    await fixture.whenStable();
    root.querySelector<HTMLButtonElement>('.filter-reset')!.click();
    await fixture.whenStable();
    expect(fixture.componentInstance.status).toBe('all');
    expect(fixture.componentInstance.query).toBe('');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await fixture.whenStable();
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    trigger.click();
    await fixture.whenStable();
    root.querySelector<HTMLButtonElement>('.filter-panel-backdrop')!.click();
    await fixture.whenStable();
    expect(root.querySelector('[role="dialog"]')).toBeNull();
  });
});
