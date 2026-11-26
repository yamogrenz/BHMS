import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { ActivatedRoute, Router, convertToParamMap } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { DashboardComponent } from '../dashboard.component';
import { MessagingService } from '../../../services/messaging.service';

describe('Compact owner and tenant dashboard header', () => {
  const route = new BehaviorSubject(convertToParamMap({}));
  const navigate = vi.fn();
  beforeEach(() => {
    for (const role of ['owner', 'tenant']) localStorage.removeItem(`bhms:${role}:1:activity-v1`);
    route.next(convertToParamMap({})); navigate.mockClear();
    TestBed.configureTestingModule({ imports:[DashboardComponent], providers:[
      provideHttpClient(), provideHttpClientTesting(),
      { provide:Router, useValue:{ navigate } },
      { provide:ActivatedRoute, useValue:{ queryParamMap:route } },
      { provide:MessagingService, useValue:{ unreadCount:signal(2), conversations:signal([]), loading: signal(false), inboxError: signal(''), refresh:vi.fn() } },
    ] });
  });
  beforeEach(async () => { await TestBed.compileComponents(); });
  afterEach(() => TestBed.inject(HttpTestingController).verify());
  for (const role of ['owner','tenant'] as const) {
    it(`keeps a single header and working shortcuts on every ${role} tab`, () => {
      const fixture = TestBed.createComponent(DashboardComponent);
      fixture.componentRef.setInput('user',{ id:1,full_name:'Alex Example',email:'alex@example.com',role });
      fixture.detectChanges();
      for (const tab of fixture.componentInstance.nav()) {
        route.next(convertToParamMap({ tab:tab.id })); fixture.detectChanges();
        const root = fixture.nativeElement as HTMLElement;
        expect(root.querySelectorAll('.member-dashboard-header')).toHaveLength(1);
        expect(root.querySelector('.member-page-title')?.textContent?.toLowerCase()).toContain(tab.id === 'visits' && role === 'tenant' ? 'my visit requests' : tab.id);
        expect(root.querySelector('.member-dashboard-header .eyebrow')).toBeNull();
        expect(root.querySelector('[aria-label="Open apps and shortcuts"]')).toBeNull();
        const messages = root.querySelector<HTMLButtonElement>('.member-dashboard-header [aria-label="Open messages"]')!;
        expect(messages).not.toBeNull(); expect(messages.textContent).toContain('2');
        messages.click(); fixture.detectChanges();
        expect(root.querySelector('.toolbar-panel')?.getAttribute('aria-label')).toBe('Messages');
        root.querySelector<HTMLButtonElement>('.toolbar-account-action')!.click(); fixture.detectChanges();
        expect(navigate).toHaveBeenLastCalledWith([],expect.objectContaining({ queryParams:{ tab:'messages' } }));
        root.querySelector<HTMLButtonElement>('[aria-label^="Open notifications,"]')!.click(); fixture.detectChanges();
        expect(root.querySelector('.toolbar-panel')?.getAttribute('aria-label')).toBe('Notifications');
        expect(root.querySelector('.toolbar-empty')?.textContent).toContain('No notifications yet.');
        root.querySelector<HTMLElement>('.toolbar-backdrop')!.click(); fixture.detectChanges();
        expect(root.querySelector('.toolbar-panel')).not.toBeNull();
        root.querySelector<HTMLButtonElement>('.toolbar-panel-close')!.click(); fixture.detectChanges();
      }
      fixture.destroy();
    },15000);
  }
  it('does not add the member header to admin or guest dashboards', () => {
    for (const role of ['admin','guest'] as const) {
      const fixture = TestBed.createComponent(DashboardComponent);
      fixture.componentRef.setInput('user',{ id:1,full_name:'Alex Example',email:'alex@example.com',role }); fixture.detectChanges();
      const root = fixture.nativeElement as HTMLElement;
      expect(root.querySelector('.member-dashboard-header')).toBeNull();
      if (role === 'admin') expect(root.querySelector('.admin-account-header app-dashboard-toolbar')).not.toBeNull();
      else expect(root.querySelector('app-dashboard-toolbar')).toBeNull();
      expect(root.querySelector(role === 'admin' ? '.admin-page-title' : '.profile')).not.toBeNull();
      fixture.destroy();
    }
  });
  it('omits admin Payments from navigation and falls back to Overview for old payment links', () => {
    const fixture = TestBed.createComponent(DashboardComponent);
    fixture.componentRef.setInput('user',{id:1,full_name:'Admin',email:'admin@example.com',role:'admin'});
    fixture.detectChanges();
    const root=fixture.nativeElement as HTMLElement;
    expect(root.querySelector('.sidebar nav')?.textContent).toContain('System logs');
    expect(root.querySelector('.sidebar nav')?.textContent).not.toContain('Payments');
    route.next(convertToParamMap({tab:'payments'}));fixture.detectChanges();
    expect(fixture.componentInstance.page()).toBe('overview');
    expect(root.querySelector('app-admin-overview')).not.toBeNull();
    expect(root.querySelector('app-room-payments,app-tenant-payments,.payment-records-card')).toBeNull();
    fixture.destroy();
  });
  it('keeps browsing only in the tenant sidebar and preserves its navigation event', () => {
    const fixture = TestBed.createComponent(DashboardComponent);
    fixture.componentRef.setInput('user', { id: 1, full_name: 'Tenant', email: 'tenant@example.com', role: 'tenant' });
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement, browse = vi.fn();
    fixture.componentInstance.browseRequested.subscribe(browse);
    expect(root.querySelector('.browse-portal')).toBeNull();
    expect(root.querySelector('[aria-label="Open apps and shortcuts"]')).toBeNull();
    const buttons = [...root.querySelectorAll<HTMLButtonElement>('button')].filter(button => button.textContent?.includes('Browse rooms'));
    expect(buttons).toHaveLength(1); expect(buttons[0].closest('.sidebar')).not.toBeNull();
    fixture.componentInstance.mobileNavigationOpen.set(true); buttons[0].click(); fixture.detectChanges();
    expect(browse).toHaveBeenCalledOnce(); expect(fixture.componentInstance.mobileNavigationOpen()).toBe(false);
    fixture.destroy();
  });
});
