import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { ActivatedRoute, Router, convertToParamMap } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { DashboardComponent } from '../dashboard.component';
import { MessagingService } from '../../../services/messaging.service';

describe('Owner inventory view controls',() => {
  const params = new BehaviorSubject(convertToParamMap({ tab:'properties' }));
  const owner = { id:42,role:'owner' as const,full_name:'Owner',email:'owner@example.com' };
  const property = { id:1,name:'Cozy House',barangay:'Estancia',municipality:'Kalibo',province:'Aklan',status:'approved' };
  const room = { id:1,boarding_house_id:1,boarding_house_name:'Cozy House',room_number:'101',room_type:'single',monthly_rate:1500,capacity:2,status:'available' };
  const key = (section:string,id=42) => `bhms:owner:${id}:${section}:view`;
  beforeEach(() => {
    for (const section of ['properties','rooms']) { localStorage.removeItem(key(section)); localStorage.removeItem(key(section,43)); }
    params.next(convertToParamMap({ tab:'properties' }));
    TestBed.configureTestingModule({ imports:[DashboardComponent],providers:[provideHttpClient(),provideHttpClientTesting(),{ provide:Router,useValue:{ navigate:vi.fn() } },{ provide:ActivatedRoute,useValue:{ queryParamMap:params } },{ provide:MessagingService,useValue:{ unreadCount:signal(0),conversations:signal([]),inboxError:signal('') } }] });
  });
  afterEach(() => { TestBed.inject(HttpTestingController).verify(); for (const section of ['properties','rooms']) { localStorage.removeItem(key(section)); localStorage.removeItem(key(section,43)); } vi.restoreAllMocks(); });
  beforeEach(async () => { await TestBed.compileComponents(); });
  const create = () => {
    const fixture = TestBed.createComponent(DashboardComponent); fixture.componentRef.setInput('user',owner); fixture.detectChanges(); fixture.componentInstance.properties.set([property]); fixture.componentInstance.rooms.set([room]); fixture.detectChanges(); return fixture;
  };
  for (const section of ['properties','rooms'] as const) it(`switches ${section} records without losing actions and keeps Add in the heading`,() => {
    const fixture = create(); params.next(convertToParamMap({ tab:section })); fixture.detectChanges(); const root = fixture.nativeElement as HTMLElement;
    root.querySelector<HTMLButtonElement>('.owner-view-toggle [aria-label="List view"]')!.click(); fixture.detectChanges();
    expect(root.querySelector('.owner-view-toggle [aria-label="List view"]')?.getAttribute('aria-pressed')).toBe('true');
    expect(root.querySelector(section === 'rooms' ? '.owner-room-list-view .room-edit' : '.owner-property-list-view .property-card-actions')).not.toBeNull();
    expect(root.querySelectorAll(section === 'rooms' ? '.owner-room-card' : '.property-row')).toHaveLength(1);
    root.querySelector<HTMLButtonElement>('.owner-inventory-actions .dashboard-add-button')!.click(); fixture.detectChanges();
    expect(root.querySelector(section === 'rooms' ? '.add-room-card' : '.property-creation-modal')).not.toBeNull();
    if (section === 'rooms') fixture.componentInstance.closeAddRoom(); else fixture.componentInstance.showAddPropertyCard.set(false);
    root.querySelector<HTMLButtonElement>('.owner-view-toggle [aria-label="Grid view"]')!.click(); fixture.detectChanges();
    expect(root.querySelector('[data-view="grid"]')).not.toBeNull(); fixture.destroy();
  });
  it('requires a barangay and permit photo, then submits the selected barangay with the property details',async()=>{
    const fixture=create(),dashboard=fixture.componentInstance,root=fixture.nativeElement as HTMLElement,http=TestBed.inject(HttpTestingController);
    dashboard.showAddPropertyCard.set(true);fixture.detectChanges();await fixture.whenStable();
    expect(root.querySelector<HTMLButtonElement>('.property-submit')!.disabled).toBe(true);
    Object.assign(dashboard.propertyForm,{name:'New Property',addressLine:'12 Main Street'});dashboard.permitImages=['data:image/png;base64,aGVsbG8='];
    fixture.changeDetectorRef.markForCheck();fixture.detectChanges();await fixture.whenStable();expect(root.querySelector<HTMLButtonElement>('.property-submit')!.disabled).toBe(true);
    root.querySelector<HTMLButtonElement>('.barangay-trigger')!.click();fixture.detectChanges();
    root.querySelectorAll<HTMLElement>('.barangay-option')[13].click();fixture.detectChanges();await fixture.whenStable();
    expect(dashboard.propertyForm.barangay).toBe('Pook');expect(root.querySelector<HTMLButtonElement>('.property-submit')!.disabled).toBe(false);
    root.querySelector<HTMLButtonElement>('.property-submit')!.click();fixture.detectChanges();
    const request=http.expectOne(req=>req.method==='POST'&&req.url.endsWith('/boarding-houses'));
    expect(request.request.body).toMatchObject({name:'New Property',addressLine:'12 Main Street',barangay:'Pook',municipality:'Kalibo',province:'Aklan',permitImages:dashboard.permitImages});
    request.flush({message:'Test failure preserves draft'},{status:503,statusText:'Unavailable'});fixture.detectChanges();
    expect(dashboard.propertyForm.barangay).toBe('Pook');root.querySelector<HTMLButtonElement>('.property-create-cancel')!.click();fixture.detectChanges();expect(root.querySelector('.compact-property-create')).toBeNull();fixture.destroy();
  });
  it('keeps the two tabs independent and restores each owner’s saved choice',() => {
    localStorage.setItem(key('properties'),'list'); const fixture = create(),dashboard = fixture.componentInstance;
    expect(dashboard.ownerPropertyView()).toBe('list'); expect(dashboard.ownerRoomView()).toBe('grid'); dashboard.setOwnerRecordView('rooms','list');
    expect(localStorage.getItem(key('rooms'))).toBe('list'); dashboard.setOwnerRecordView('properties','grid'); expect(dashboard.ownerRoomView()).toBe('list');
    fixture.componentRef.setInput('user',{ ...owner,id:43 }); fixture.detectChanges(); expect(dashboard.ownerPropertyView()).toBe('grid'); expect(dashboard.ownerRoomView()).toBe('grid'); fixture.destroy();
  });
  for(const role of ['tenant','owner','admin'] as const) it(`removes the sidebar footer for ${role} and keeps account-menu sign-out`,()=>{
    const fixture=create(),root=fixture.nativeElement as HTMLElement,logout=vi.fn();fixture.componentInstance.logoutRequested.subscribe(logout);
    fixture.componentRef.setInput('user',{...owner,role});fixture.detectChanges();
    expect(root.querySelector('.sidebar-bottom,.sidebar .role-card,.sidebar .logout')).toBeNull();expect(root.querySelector('.sidebar')?.textContent).not.toContain('Role permissions active');
    const profile=root.querySelector<HTMLButtonElement>('[aria-label="Open account menu"]');expect(profile).not.toBeNull();profile!.click();fixture.detectChanges();
    const signout=root.querySelector<HTMLButtonElement>('.toolbar-signout');expect(signout).not.toBeNull();signout!.click();expect(logout).toHaveBeenCalledOnce();
    if(role==='admin')expect(root.querySelectorAll('.toolbar-buttons .toolbar-circle')).toHaveLength(3);fixture.destroy();
  });
  it('ignores invalid stored values and remains usable when storage is unavailable',() => {
    localStorage.setItem(key('properties'),'invalid'); const fixture = create(),dashboard = fixture.componentInstance; expect(dashboard.ownerPropertyView()).toBe('grid');
    vi.spyOn(Storage.prototype,'setItem').mockImplementation(() => { throw new Error('Storage unavailable'); }); dashboard.setOwnerRecordView('properties','list'); expect(dashboard.ownerPropertyView()).toBe('list'); fixture.destroy();
  });
  it('does not display or change owner view preferences for admins or tenants',() => {
    const fixture = create(); for (const role of ['admin','tenant'] as const) { fixture.componentRef.setInput('user',{ ...owner,role }); fixture.detectChanges(); fixture.componentInstance.setOwnerRecordView('rooms','list'); expect(fixture.componentInstance.ownerRoomView()).toBe('grid'); expect((fixture.nativeElement as HTMLElement).querySelector('.owner-view-toggle')).toBeNull(); } fixture.destroy();
  });
});
