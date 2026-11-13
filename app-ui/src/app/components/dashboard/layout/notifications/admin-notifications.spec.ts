import { SupportService, type SupportTicket } from '../../../../services/support.service';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { DashboardComponent } from '../../dashboard.component';
import { DashboardToolbarComponent } from '../../../dashboard-toolbar/dashboard-toolbar.component';
import { MessagingService } from '../../../../services/messaging.service';
import { RecordActivityService } from '../../../../services/record-activity.service';
import { User } from '../../../../models';
type Property = Parameters<DashboardComponent['viewProperty']>[0];

describe('Admin incoming notifications', () => {
  const admin: User = {id: 98767, full_name: 'Admin', email: 'admin@example.com', role: 'admin'};
  const user: User = {id: 101, full_name: 'New Tenant', email: 'tenant@example.com', role: 'tenant'};
  const property = {id: 201, name: 'Cozy House', status: 'pending'} as Property;
  const key = `bhms:admin:${admin.id}:activity-v1`;
  let dashboard: DashboardComponent, http: HttpTestingController;
  const refresh = (users: User[] = [], properties: Property[] = []) => {
    dashboard.load();
    for (const request of http.match(() => true)) request.flush(request.request.url.endsWith('/users') ? users : request.request.url.includes('/boarding-houses') ? properties : []);
  };
  beforeEach(async () => {
    vi.useFakeTimers(); localStorage.removeItem(key);
    TestBed.configureTestingModule({imports:[DashboardToolbarComponent],providers: [provideHttpClient(), provideHttpClientTesting(),
      {provide: Router, useValue: {navigate: vi.fn()}}, {provide: ActivatedRoute, useValue: {}},
      {provide: MessagingService, useValue: {unreadCount: signal(9), conversations: signal([{id: 1, contact_name: 'Private conversation'}]), inboxError: signal('Private inbox error')}}]});
    await TestBed.compileComponents();
    dashboard = TestBed.runInInjectionContext(() => new DashboardComponent());
    dashboard.user = admin; dashboard.token = 'admin-test'; dashboard.activity.restore(`admin:${admin.id}`);
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => {
    dashboard.ngOnDestroy(); http.verify(); vi.useRealTimers();
    localStorage.removeItem(key); localStorage.removeItem(`bhms:admin:${admin.id}:users-seen-ids`);
  });
  it('detects new registrations and pending properties once through normal refreshes', () => {
    refresh([admin], [{...property, id: 200, status: 'approved'}]);
    expect(dashboard.dashboardAlerts()).toEqual([]);
    refresh([admin, user], [property, {...property, id: 202, status: 'approved'}]);
    expect(dashboard.dashboardAlerts().map(alert => alert.target?.type).sort()).toEqual(['property', 'user']);
    expect(dashboard.dashboardAlerts().map(alert => alert.message).join(' ')).toContain('New Tenant');
    expect(dashboard.dashboardAlerts().map(alert => alert.message).join(' ')).toContain('Cozy House');
    refresh([admin, {...user, full_name: 'Edited name'}], [property]);
    dashboard.go('users'); dashboard.go('properties');
    expect(dashboard.dashboardAlerts()).toHaveLength(2);
    expect(dashboard.dashboardAlerts().every(alert => !alert.read)).toBe(true);
    dashboard.showNotice('Property approved.');
    expect(dashboard.dashboardAlerts()).toHaveLength(2);
  });
  it('opens the matching record, clears filters and keeps read history across reloads', () => {
    refresh(); refresh([user], [property]);
    dashboard.userSearchQuery = 'hidden'; dashboard.userRoleFilter = 'owner';
    dashboard.openDashboardAlert(dashboard.dashboardAlerts().find(alert => alert.target?.type === 'user')!);
    expect(TestBed.inject(Router).navigate).toHaveBeenLastCalledWith([], expect.objectContaining({queryParams: {tab: 'users'}}));
    expect(dashboard.selectedAccount()?.id).toBe(user.id);
    expect(dashboard.userSearchQuery).toBe(''); expect(dashboard.userRoleFilter).toBe('all');
    dashboard.adminPropertySearchQuery = 'hidden'; dashboard.adminPropertyStatusFilter = 'approved';
    dashboard.openDashboardAlert(dashboard.dashboardAlerts().find(alert => alert.target?.type === 'property')!);
    expect(TestBed.inject(Router).navigate).toHaveBeenLastCalledWith([], expect.objectContaining({queryParams: {tab: 'properties'}}));
    expect(dashboard.selectedProperty()?.id).toBe(property.id);
    expect(dashboard.selectedAccount()).toBeNull(); expect(dashboard.adminPropertyStatusFilter).toBe('all');
    const restored = new RecordActivityService(); restored.restore(`admin:${admin.id}`);
    expect(restored.alerts()).toHaveLength(2); expect(restored.alerts().every(alert => alert.read)).toBe(true);
    restored.observe('user', [user, {...user, id: 102}]); expect(restored.alerts()).toHaveLength(3);
    restored.restore('admin:98768'); expect(restored.alerts()).toEqual([]);
  });
  it('safely navigates without opening another record if an alert target was removed', () => {
    refresh(); refresh([user], [property]); const alert = dashboard.dashboardAlerts()[0];
    refresh(); dashboard.openDashboardAlert(alert);
    expect(dashboard.selectedProperty()).toBeNull(); expect(dashboard.dashboardAlerts()).toHaveLength(2);
  });
  it('announces a property newly submitted for review, but not approval or account edits', () => {
    refresh([user], [{...property, status: 'approved'}]);
    refresh([{...user, full_name: 'Changed name'}], [property]);
    expect(dashboard.dashboardAlerts()).toHaveLength(1);
    expect(dashboard.dashboardAlerts()[0].target?.type).toBe('property');
    refresh([user], [{...property, status: 'approved'}]); expect(dashboard.dashboardAlerts()).toHaveLength(1);
  });
  it('restores only incoming admin alerts from older stored histories', () => {
    const stored = [
      {id: 1, message: 'Property saved.', tab: 'properties'},
      {id: 2, message: 'New user registered.', target: {type: 'user', recordId: user.id}, read: true},
      {id: 3, message: 'New pending property.', target: {type: 'property', recordId: property.id}},
      {id: 4, message: 'New booking.', target: {type: 'booking', recordId: 5}},
    ].map(alert => ({...alert, createdAt: '2026-10-26T12:00:00Z'}));
    localStorage.setItem(key, JSON.stringify({alerts: stored, known: {user: {'101': ''}, property: {'201': 'pending'}}}));
    const restored = new RecordActivityService(); restored.restore(`admin:${admin.id}`);
    expect(restored.alerts().map(alert => alert.id)).toEqual([2, 3]); expect(restored.alerts()[0].read).toBe(true);
    restored.observe('user', [user]); restored.observe('property', [property]); expect(restored.alerts()).toHaveLength(2);
  });
  const ticket = (id:number, unread=1):SupportTicket => ({id,reference:'SUP-'+id,subject:'Request '+id,category:'account',status:'open',requester_id:2,requester_name:'Requester '+id,requester_role:'tenant',version:1,created_at:'2026-11-01T00:00:00Z',updated_at:'2026-11-01T00:00:00Z',unread_count:unread,last_message:'Latest message '+id});
  function supportToolbar() {
    const fixture=TestBed.createComponent(DashboardToolbarComponent);fixture.componentRef.setInput('user',admin);fixture.detectChanges();
    return {fixture,toolbar:fixture.componentInstance,root:fixture.nativeElement as HTMLElement,service:TestBed.inject(SupportService)};
  }
  it('shows support unread conversations and recent requests without exposing the private chat inbox',()=>{
    const {fixture,root,service,toolbar}=supportToolbar();
    service.tickets.set(Array.from({length:7},(_,i)=>ticket(i+1,i%2)));fixture.detectChanges();
    const button=root.querySelector<HTMLButtonElement>('[aria-label^="Open support messages"]')!;
    expect(root.querySelectorAll('.toolbar-circle')).toHaveLength(3);
    expect(button.querySelector('.toolbar-message-count')?.textContent).toBe('3');
    expect(dashboard.sidebarCount('support')).toBe(toolbar.messageUnreadCount());
    const read=vi.spyOn(service,'read');button.click();fixture.detectChanges();
    expect(root.querySelector('.toolbar-panel h2')?.textContent).toBe('Support messages');
    expect(root.querySelectorAll('.toolbar-support-preview')).toHaveLength(5);
    expect(toolbar.supportPreviews().map(row=>row.id)).toEqual([7,6,5,4,3]);
    expect(service.tickets().map(row=>row.id)).toEqual([1,2,3,4,5,6,7]);
    expect(root.querySelector('.toolbar-support-preview')?.textContent).toContain('Requester 7');
    expect(root.querySelector('.toolbar-support-preview')?.textContent).toContain('Latest message 7');
    expect(root.querySelector('.toolbar-panel')?.textContent).not.toContain('Private');
    expect(root.querySelector('.toolbar-coming-soon,.toolbar-chat-preview')).toBeNull();expect(read).not.toHaveBeenCalled();
    const navigate=TestBed.inject(Router).navigate;
    root.querySelector<HTMLButtonElement>('.toolbar-support-preview')!.click();expect(toolbar.popupConversation()).toEqual({kind:'support',id:7});expect(navigate).not.toHaveBeenCalled();expect(toolbar.openPanel()).toBeNull();expect(read).not.toHaveBeenCalled();
    service.tickets.update(rows=>rows.map(row=>({...row,unread_count:0})));fixture.detectChanges();
    expect(button.querySelector('.toolbar-message-count')).toBeNull();expect(dashboard.sidebarCount('support')).toBe(0);fixture.destroy();
  });
  it('shows a support empty state and opens all requests without marking them read',()=>{
    const {fixture,root,toolbar,service}=supportToolbar(),read=vi.spyOn(service,'read'),requested=vi.fn();toolbar.tabRequested.subscribe(requested);
    toolbar.toggle('messages');fixture.detectChanges();expect(root.textContent).toContain('No support conversations yet.');
    root.querySelector<HTMLButtonElement>('.toolbar-support-all')!.click();expect(requested).toHaveBeenCalledWith('support');expect(toolbar.openPanel()).toBeNull();expect(read).not.toHaveBeenCalled();fixture.destroy();
  });
  it('keeps cached conversations during an error and retries without showing a false empty state',()=>{
    const {fixture,root,toolbar,service}=supportToolbar();service.tickets.set([ticket(1)]);service.error.set('Support requests could not be loaded.');toolbar.toggle('messages');fixture.detectChanges();
    expect(root.querySelectorAll('.toolbar-support-preview')).toHaveLength(1);expect(root.textContent).not.toContain('No support conversations');
    const retry=vi.spyOn(service,'refresh');root.querySelector<HTMLButtonElement>('.toolbar-support-error button')!.click();expect(retry).toHaveBeenCalledOnce();fixture.destroy();
  });
  it('keeps support conversations separate from administrator system notifications',()=>{
    const {fixture,root,toolbar}=supportToolbar();toolbar.alerts=[{id:1,message:'Support reply',createdAt:'',target:{type:'support',recordId:1}},{id:2,message:'New owner',createdAt:'',target:{type:'user',recordId:2}}];
    toolbar.toggle('notifications');fixture.detectChanges();expect(toolbar.unreadCount()).toBe(1);expect(root.querySelectorAll('.toolbar-alert-record')).toHaveLength(1);expect(root.querySelector('.toolbar-panel')?.textContent).not.toContain('Support reply');
    const read=vi.fn();toolbar.alertsRead.subscribe(read);toolbar.markAllRead();expect(read).toHaveBeenCalledWith([2]);
    fixture.componentRef.setInput('user',{...admin,role:'tenant'});fixture.detectChanges();expect(toolbar.unreadCount()).toBe(2);fixture.destroy();
  });
  it('opens a single support conversation in place and clears it when the account changes',()=>{
    const {fixture,toolbar}=supportToolbar();toolbar.openSupportTicket(23);expect(toolbar.popupConversation()).toEqual({kind:'support',id:23});expect(TestBed.inject(Router).navigate).not.toHaveBeenCalled();
    toolbar.closeConversationPopup();expect(toolbar.popupConversation()).toBeNull();toolbar.openSupportTicket(23);expect(toolbar.popupConversation()?.id).toBe(23);
    fixture.componentRef.setInput('user',{...admin,id:55,role:'tenant'});fixture.detectChanges();expect(toolbar.popupConversation()).toBeNull();toolbar.openSupportTicket(24);expect(toolbar.popupConversation()).toBeNull();
    toolbar.openConversation(18);expect(toolbar.popupConversation()).toEqual({kind:'chat',id:18});expect(TestBed.inject(Router).navigate).not.toHaveBeenCalled();fixture.destroy();
  });
});
