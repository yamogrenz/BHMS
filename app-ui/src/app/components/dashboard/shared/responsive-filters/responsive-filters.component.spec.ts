import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormsModule } from '@angular/forms';
import { ResponsiveFiltersComponent } from './responsive-filters.component';

@Component({
  standalone: true,
  imports: [FormsModule, ResponsiveFiltersComponent],
  template: `<app-responsive-filters
    title="Visit filters"
    [summary]="'Status: ' + status"
    [searchable]="true"
    [iconOnly]="iconOnly"
    (resetRequested)="status = 'all'; query = ''"
  >
    <label
      >Status<select [(ngModel)]="status">
        <option value="all">All</option>
        <option value="pending">Pending</option>
      </select></label
    >
    <label>Search<input type="search" [(ngModel)]="query" /></label>
  </app-responsive-filters>`,
})
class FilterHost {
  iconOnly = false;
  status = 'all';
  query = '';
}

describe('Responsive filters', () => {
  it('keeps icon filters available on desktop, focuses the requested field and restores trigger focus', async () => {
    const fixture = TestBed.createComponent(FilterHost);
    fixture.componentInstance.iconOnly = true;
    await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;
    const filter = root.querySelector<HTMLButtonElement>('.filter-summary')!;
    const search = root.querySelector<HTMLButtonElement>('.filter-search-button')!;
    expect(root.querySelector('.filters-icon-only')).not.toBeNull();
    expect(filter.textContent?.trim()).toBe('');
    filter.click();
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(document.activeElement).toBe(root.querySelector('select'));
    window.dispatchEvent(new Event('resize'));
    await fixture.whenStable();
    expect(root.querySelector('[role="dialog"]')).not.toBeNull();
    root.querySelector<HTMLButtonElement>('.filter-close')!.click();
    await fixture.whenStable();
    expect(document.activeElement).toBe(filter);
    search.click();
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(document.activeElement).toBe(root.querySelector('input'));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await fixture.whenStable();
    expect(document.activeElement).toBe(search);
    fixture.destroy();
  });
  it('opens the on-demand search field from the icon and keeps its query after closing', async () => {
    const fixture = TestBed.createComponent(FilterHost);
    await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;
    const icon = root.querySelector<HTMLButtonElement>('.filter-search-button')!;
    expect(icon.getAttribute('aria-label')).toBe('Search in Visit filters');
    icon.click();
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve, 0));
    const input = root.querySelector<HTMLInputElement>('input[type="search"]')!;
    expect(root.querySelector('[role="dialog"]')).not.toBeNull();
    expect(document.activeElement).toBe(input);
    input.value = 'Maria';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await fixture.whenStable();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await fixture.whenStable();
    expect(root.querySelector('[role="dialog"]')).toBeNull();
    expect(fixture.componentInstance.query).toBe('Maria');
    icon.click();
    await fixture.whenStable();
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

  it('resets filters, ignores backdrop clicks and closes through explicit controls or Escape', async () => {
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
    root.querySelector<HTMLElement>('.filter-panel-backdrop')!.click();
    await fixture.whenStable();
    expect(root.querySelector('[role="dialog"]')).not.toBeNull();
    root.querySelector<HTMLButtonElement>('.filter-close')!.click();
    await fixture.whenStable();
    expect(root.querySelector('[role="dialog"]')).toBeNull();
  });
});

@Component({
  imports:[FormsModule,ResponsiveFiltersComponent],
  template:`<app-responsive-filters title="Record filters" [iconOnly]="true" [inlineSearch]="true" [searchable]="true" [showFilters]="showFilters" [searchQuery]="query" (searchQueryChange)="query=$event" (resetRequested)="status='all';query=''"><label>Status<select [(ngModel)]="status"><option value="all">All</option><option value="paid">Paid</option></select></label></app-responsive-filters>`
})
class InlineFilterHost { query=''; status='all'; showFilters=true; }
describe('Shared inline search and filter choices',()=>{
 it('keeps search inline, preserves it when resetting choices and restores focus',async()=>{
  const fixture=TestBed.createComponent(InlineFilterHost);await fixture.whenStable();
  const root=fixture.nativeElement as HTMLElement,search=root.querySelector<HTMLButtonElement>('.filter-search-button')!;
  search.click();await fixture.whenStable();await new Promise(resolve=>setTimeout(resolve,0));
  const input=root.querySelector<HTMLInputElement>('.filter-inline-input')!;
  expect(document.activeElement).toBe(input);expect(root.querySelector('[role="dialog"]')).toBeNull();
  input.value='Maria';input.dispatchEvent(new Event('input',{bubbles:true}));await fixture.whenStable();
  expect(fixture.componentInstance.query).toBe('Maria');
  root.querySelector<HTMLButtonElement>('.filter-summary')!.click();await fixture.whenStable();
  const dialog=root.querySelector('[role="dialog"]')!;
  expect(dialog.querySelector('input')).toBeNull();expect(dialog.querySelector('select')).not.toBeNull();
  fixture.componentInstance.status='paid';await fixture.whenStable();
  dialog.querySelector<HTMLButtonElement>('.filter-reset')!.click();await fixture.whenStable();
  expect(fixture.componentInstance.status).toBe('all');expect(fixture.componentInstance.query).toBe('Maria');
  dialog.querySelector<HTMLButtonElement>('.filter-close')!.click();await fixture.whenStable();
  input.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));await fixture.whenStable();
  expect(root.querySelector('.filter-inline-input')).toBeNull();expect(document.activeElement).toBe(search);
  search.click();await fixture.whenStable();expect(root.querySelector<HTMLInputElement>('.filter-inline-input')!.value).toBe('Maria');
  fixture.destroy();
 });
 it('supports search-only views without displaying a filter icon',async()=>{
  const fixture=TestBed.createComponent(InlineFilterHost);fixture.componentInstance.showFilters=false;await fixture.whenStable();
  expect(fixture.nativeElement.querySelector('.filter-summary')).toBeNull();
  fixture.nativeElement.querySelector('.filter-search-button').click();await fixture.whenStable();
  expect(fixture.nativeElement.querySelector('.filter-inline-input')).not.toBeNull();expect(fixture.nativeElement.querySelector('[role="dialog"]')).toBeNull();fixture.destroy();
 });
});
