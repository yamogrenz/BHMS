import { TestBed } from '@angular/core/testing';
import { LeaseRentTermsComponent } from './lease-rent-terms.component';

describe('Lease rent terms for owners and tenants', () => {
  const start_date = '2026-12-21';
  it.each([
    ['lease_start', 'On lease start day', 'Dec 21, 2026', '21st of each month'],
    ['after_first_month', 'One month after lease start', 'Jan 21, 2027', '21st of each month'],
    ['custom', 'Custom first due date', 'Jan 12, 2027', '12th of each month'],
    ['month_start', 'Start of each month', 'Jan 1, 2027', '1st of each month'],
    ['month_end', 'End of each month', 'Dec 31, 2026', 'Last day of each month'],
  ])('shows the saved %s timing and both dates', (timing, name, first, recurring) => {
    const fixture = TestBed.createComponent(LeaseRentTermsComponent);
    fixture.componentRef.setInput('lease', {
      start_date, rent_due_timing: timing, rent_due_date: timing === 'custom' ? '2027-01-12' : null,
    });
    fixture.detectChanges();
    const terms = (fixture.nativeElement as HTMLElement).querySelectorAll('dd');
    expect(Array.from(terms, item => item.textContent.trim())).toEqual([name, first, recurring]);
  });
  it('keeps the recurring day when February shortens the first month', () => {
    const fixture = TestBed.createComponent(LeaseRentTermsComponent);
    fixture.componentRef.setInput('lease', {start_date:'2028-01-31',rent_due_timing:'after_first_month'});
    fixture.detectChanges();
    const text = fixture.nativeElement.textContent;
    expect(text).toContain('Feb 29, 2028');
    expect(text).toContain('31st of each month');
    expect(text).toContain('Shorter months');
  });
});
