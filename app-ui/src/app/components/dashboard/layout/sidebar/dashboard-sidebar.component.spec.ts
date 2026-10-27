import { TestBed } from '@angular/core/testing';
import { DashboardSidebarComponent } from './dashboard-sidebar.component';

describe('Dashboard sidebar', () => {
  const items = [
    {id:'overview',label:'Overview',icon:'▦',count:0},
    {id:'messages',label:'Messages',icon:'✉',count:2},
    {id:'bookings',label:'My bookings',icon:'◷',count:0},
  ];
  async function setup(role:'tenant'|'owner'|'admin'='tenant') {
    const fixture=TestBed.createComponent(DashboardSidebarComponent);
    fixture.componentRef.setInput('items',items);fixture.componentRef.setInput('userRole',role);fixture.componentRef.setInput('page','bookings');
    await fixture.whenStable();return fixture;
  }
  it('renders the current page and only nonzero accessible notification badges',async()=>{
    const fixture=await setup(),root:HTMLElement=fixture.nativeElement;
    expect(root.querySelectorAll('[aria-current="page"]')).toHaveLength(1);
    expect(root.querySelector('[aria-current="page"]')?.textContent).toContain('My bookings');
    expect(root.querySelectorAll('.users-nav-badge')).toHaveLength(1);
    expect(root.querySelector('.users-nav-badge')?.getAttribute('aria-label')).toBe('2 new messages');
  });
  it('emits navigation without duplicating routing or role permissions',async()=>{
    const fixture=await setup('owner'),navigate=vi.fn();fixture.componentInstance.navigationRequested.subscribe(navigate);
    fixture.nativeElement.querySelectorAll('.nav-item')[1].click();expect(navigate).toHaveBeenCalledWith('messages');
    expect(fixture.nativeElement.textContent).not.toContain('Browse rooms');
  });
  it('keeps the mobile toggle synchronized and closes navigation when browsing',async()=>{
    const fixture=await setup(),component=fixture.componentInstance,browse=vi.fn(),open=vi.fn();component.browseRequested.subscribe(browse);component.open.subscribe(open);
    fixture.nativeElement.querySelector('.mobile-navigation-toggle').click();await fixture.whenStable();
    expect(component.open()).toBe(true);expect(fixture.nativeElement.querySelector('.mobile-navigation-toggle').getAttribute('aria-expanded')).toBe('true');
    [...(fixture.nativeElement as HTMLElement).querySelectorAll<HTMLButtonElement>('.nav-item')].find(button=>button.textContent?.includes('Browse rooms'))!.click();await fixture.whenStable();
    expect(component.open()).toBe(false);expect(browse).toHaveBeenCalledOnce();expect(open.mock.calls).toEqual([[true],[false]]);
    component.focusToggle();expect(document.activeElement).toBe(fixture.nativeElement.querySelector('.mobile-navigation-toggle'));
  });
  it('does not expose tenant browsing or the removed sidebar footer to admins',async()=>{
    const fixture=await setup('admin');expect(fixture.nativeElement.textContent).not.toMatch(/Browse rooms|Sign out|Role permissions active/);
  });
});
