import { ComponentFixture, TestBed } from '@angular/core/testing';
import { OwnerCollectionDataComponent } from './owner-collection-data.component';
import { buildOwnerReport } from './owner-overview.data';

describe('Monthly collection data', () => {
  let fixture: ComponentFixture<OwnerCollectionDataComponent>;
  const report = () => buildOwnerReport([], [], [
    { id: 1, payment_for: 'rent', amount: 3500.25, payment_status: 'paid', created_at: '2026-10-10T01:00:00Z' },
    { id: 2, payment_for: 'rent', amount: 1000.25, payment_status: 'paid', created_at: '2026-11-10T01:00:00Z' },
    { id: 3, payment_for: 'utility', amount: 500.5, payment_status: 'paid', created_at: '2026-11-10T01:00:00Z' },
    { id: 4, payment_for: 'deposit', amount: 2000, payment_status: 'paid', created_at: '2026-11-10T01:00:00Z' },
    { id: 5, payment_for: 'rent', amount: 9999, payment_status: 'pending', created_at: '2026-11-10T01:00:00Z' },
  ], [], [], [], '2026-11', new Date('2026-11-25T01:00:00Z'));
  const element = () => fixture.nativeElement as HTMLElement;
  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [OwnerCollectionDataComponent] });
    fixture = TestBed.createComponent(OwnerCollectionDataComponent);
    fixture.componentRef.setInput('trend', report().trend);
    fixture.componentRef.setInput('month', '2026-11');
    fixture.componentRef.setInput('currentMonth', '2026-11');
    fixture.detectChanges();
  });
  it('reconciles the period total with verified collections, excluding deposits and pending payments', () => {
    expect(fixture.componentInstance.totals().collections).toBe(5001);
    expect(fixture.componentInstance.totals().rent).toBe(4500.5);
    expect(fixture.componentInstance.totals().utilities).toBe(500.5);
    expect(element().querySelector('.period-summary strong')?.textContent).toContain('5,001.00');
    expect(element().querySelectorAll('tbody tr').length).toBe(6);
    expect(element().querySelector('tfoot td:last-child')?.textContent).toContain('5,001.00');
  });
  it('puts the newest month first on phones and expands only the report month initially', () => {
    const cards = element().querySelectorAll<HTMLDetailsElement>('.month-card');
    expect(cards.length).toBe(6);
    expect(cards[0].querySelector('summary')?.textContent).toContain('Nov 2026');
    expect(cards[0].open).toBe(true);
    expect([...cards].filter(card => card.open).length).toBe(1);
    expect(cards[0].querySelectorAll('dd').length).toBe(4);
    expect(cards[0].querySelector('small')?.textContent).toBe('Month to date');
  });
  it('preserves manually expanded month cards during background refreshes', () => {
    const card = element().querySelectorAll<HTMLDetailsElement>('.month-card')[1];
    card.open = true;
    fixture.componentRef.setInput('trend', report().trend);
    fixture.detectChanges();
    expect(element().querySelectorAll<HTMLDetailsElement>('.month-card')[1]).toBe(card);
    expect(card.open).toBe(true);
  });
  it('shows zero months honestly and updates totals when the collection data changes', () => {
    fixture.componentRef.setInput('trend', report().trend.map(point => ({ ...point, rent: 0, utilities: 0, collections: 0 })));
    fixture.detectChanges();
    expect(fixture.componentInstance.totals().collections).toBe(0);
    expect(fixture.componentInstance.activeMonths()).toBe(0);
    expect(element().querySelector('.period-summary p')?.textContent).toContain('0 with collections');
    expect(element().querySelectorAll('summary strong.zero').length).toBe(6);
  });
});
