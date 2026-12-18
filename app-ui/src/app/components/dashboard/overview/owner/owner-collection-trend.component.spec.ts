import { ComponentFixture, TestBed } from '@angular/core/testing';
import { OwnerCollectionTrendComponent, collectionScale } from './owner-collection-trend.component';
import { buildOwnerReport } from './owner-overview.data';

describe('Owner collection trend', () => {
  let fixture: ComponentFixture<OwnerCollectionTrendComponent>;
  const report = () => buildOwnerReport([], [], [
    { id: 1, payment_for: 'rent', amount: 3500, payment_status: 'paid', created_at: '2026-10-10T01:00:00Z' },
    { id: 2, payment_for: 'rent', amount: 1000, payment_status: 'paid', created_at: '2026-11-10T01:00:00Z' },
    { id: 3, payment_for: 'utility', amount: 500, payment_status: 'paid', created_at: '2026-11-10T01:00:00Z' },
  ], [], [], [], '2026-11', new Date('2026-11-25T01:00:00Z'));
  const element = () => fixture.nativeElement as HTMLElement;
  const buttons = () => Array.from(element().querySelectorAll<HTMLButtonElement>('.chart-column'));
  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [OwnerCollectionTrendComponent] });
    fixture = TestBed.createComponent(OwnerCollectionTrendComponent);
    fixture.componentRef.setInput('trend', report().trend);
    fixture.componentRef.setInput('month', '2026-11');
    fixture.componentRef.setInput('currentMonth', '2026-11');
    fixture.detectChanges();
  });
  it('uses a shared rounded scale for zero, cents, ordinary and large collections', () => {
    expect(collectionScale(0)).toEqual({ maximum: 100, ticks: [100, 75, 50, 25, 0] });
    expect(collectionScale(3500)).toEqual({ maximum: 4000, ticks: [4000, 3000, 2000, 1000, 0] });
    for (const value of [0.01, 1.25, 900, 99999.99, 1000000]) {
      const scale = collectionScale(value);
      expect(scale.maximum).toBeGreaterThanOrEqual(value);
      expect(scale.ticks.at(-1)).toBe(0);
      expect(scale.ticks.every(Number.isFinite)).toBe(true);
    }
  });
  it('scales every bar consistently and initially shows the report month breakdown', () => {
    expect(element().querySelectorAll('.chart-axis > span').length).toBe(5);
    expect(buttons()[4].querySelector<HTMLElement>('.bar')?.style.height).toBe('87.5%');
    const november = buttons()[5];
    expect(november.querySelectorAll('.bar-slot')).toHaveLength(2);
    expect(november.querySelector<HTMLElement>('.bar.rent')?.style.height).toBe('25%');
    expect(november.querySelector<HTMLElement>('.bar.utilities')?.style.height).toBe('12.5%');
    expect(november.getAttribute('aria-label')).toContain('Rent & stays ₱1,000, Utilities ₱500');
    expect(buttons()[5].getAttribute('aria-pressed')).toBe('true');
    const panel = element().querySelector('.month-breakdown')!;
    expect(panel.textContent).toContain('Nov 2026');
    expect(panel.textContent).toContain('Month to date');
    expect(Array.from(panel.querySelectorAll('dd')).map(item => item.textContent?.trim())).toEqual(['₱1,000.00', '₱500.00', '₱0.00', '₱0.00']);
  });
  it('scales to the largest single category even when the combined month exceeds the scale', () => {
    const point = report().trend[5];
    fixture.componentRef.setInput('trend', [{ ...point, rent: 1500, utilities: 2000, other: 250, advances: 500, collections: 4250 }]);
    fixture.detectChanges();
    expect(fixture.componentInstance.scale().maximum).toBe(2000);
    expect(Array.from(buttons()[0].querySelectorAll<HTMLElement>('.bar')).map(bar => bar.style.height))
      .toEqual(['75%', '100%', '12.5%', '25%']);
    expect(element().querySelector('.breakdown-heading')?.textContent).toContain('4,250.00');
  });
  it('supports selecting both collected and zero months without inventing data', () => {
    buttons()[4].click(); fixture.detectChanges();
    expect(element().querySelector('.month-breakdown')?.textContent).toContain('Oct 2026');
    expect(element().querySelector('.breakdown-heading')?.textContent).toContain('3,500');
    expect(element().querySelector('.breakdown-heading')?.textContent).not.toContain('Month to date');
    buttons()[0].click(); fixture.detectChanges();
    expect(buttons()[0].getAttribute('aria-pressed')).toBe('true');
    expect(element().querySelector('.breakdown-heading')?.textContent).toContain('₱0');
  });
  it('supports arrow keys and keeps keyboard focus on the selected month', () => {
    buttons()[5].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    fixture.detectChanges();
    expect(buttons()[4].getAttribute('aria-pressed')).toBe('true');
    expect(document.activeElement).toBe(buttons()[4]);
    buttons()[4].dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }));
    fixture.detectChanges(); expect(buttons()[0].getAttribute('aria-pressed')).toBe('true');
  });
  it('preserves selection during polling and resets it when the report period changes', () => {
    buttons()[4].click(); fixture.detectChanges();
    fixture.componentRef.setInput('trend', report().trend); fixture.detectChanges();
    expect(buttons()[4].getAttribute('aria-pressed')).toBe('true');
    fixture.componentRef.setInput('month', '2026-10'); fixture.detectChanges();
    expect(fixture.componentInstance.selected()?.month).toBe('2026-10');
  });
  it('explains an empty period and opens the existing exact data view', () => {
    fixture.componentRef.setInput('trend', report().trend.map(point => ({ ...point, rent: 0, utilities: 0, collections: 0 })));
    fixture.detectChanges();
    expect(element().querySelector('.chart-empty')?.textContent).toContain('No verified collections');
    expect(element().querySelectorAll('.bar.is-zero').length).toBe(6);
    let opened = false; fixture.componentInstance.viewData.subscribe(() => opened = true);
    element().querySelector<HTMLButtonElement>('.chart-data-trigger')!.click();
    expect(opened).toBe(true);
  });
});
