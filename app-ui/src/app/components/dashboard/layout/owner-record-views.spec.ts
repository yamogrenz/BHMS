import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { ActivatedRoute, Router, convertToParamMap } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { DashboardComponent } from '../dashboard.component';
import { MessagingService } from '../../../services/messaging.service';

describe('Owner inventory view controls',() => {
  const nativeShow = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype,'showModal');
  const nativeClose = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype,'close');
  const params = new BehaviorSubject(convertToParamMap({ tab:'properties' }));
  const owner = { id:42,role:'owner' as const,full_name:'Owner',email:'owner@example.com' };
  const property = { id:1,name:'Cozy House',barangay:'Estancia',municipality:'Kalibo',province:'Aklan',status:'approved' };
  const room = { id:1,boarding_house_id:1,boarding_house_name:'Cozy House',room_number:'101',room_type:'single',monthly_rate:1500,capacity:2,status:'available' };
  const key = (section:string,id=42) => `bhms:owner:${id}:${section}:view`;
  beforeEach(() => {
    Object.defineProperty(HTMLDialogElement.prototype,'showModal',{configurable:true,value:function(this:HTMLDialogElement){this.setAttribute('open','');}});
    Object.defineProperty(HTMLDialogElement.prototype,'close',{configurable:true,value:function(this:HTMLDialogElement){this.removeAttribute('open');}});
    for (const section of ['properties','rooms']) { localStorage.removeItem(key(section)); localStorage.removeItem(key(section,43)); }
    params.next(convertToParamMap({ tab:'properties' }));
    TestBed.configureTestingModule({ imports:[DashboardComponent],providers:[provideHttpClient(),provideHttpClientTesting(),{ provide:Router,useValue:{ navigate:vi.fn() } },{ provide:ActivatedRoute,useValue:{ queryParamMap:params } },{ provide:MessagingService,useValue:{ unreadCount:signal(0),conversations:signal([]),loading: signal(false), inboxError: signal('') } }] });
  });
  afterEach(() => { TestBed.inject(HttpTestingController).verify(); for (const section of ['properties','rooms']) { localStorage.removeItem(key(section)); localStorage.removeItem(key(section,43)); } vi.restoreAllMocks(); if(nativeShow)Object.defineProperty(HTMLDialogElement.prototype,'showModal',nativeShow);else Reflect.deleteProperty(HTMLDialogElement.prototype,'showModal');if(nativeClose)Object.defineProperty(HTMLDialogElement.prototype,'close',nativeClose);else Reflect.deleteProperty(HTMLDialogElement.prototype,'close'); });
  beforeEach(async () => { await TestBed.compileComponents(); });
  const create = () => {
    const fixture = TestBed.createComponent(DashboardComponent); fixture.componentRef.setInput('user',owner); fixture.detectChanges(); fixture.componentInstance.properties.set([property]); fixture.componentInstance.rooms.set([room]); fixture.detectChanges(); return fixture;
  };
  for (const section of ['properties','rooms'] as const) it(`switches ${section} records without losing actions and keeps Add in the heading`,() => {
    const fixture = create(); params.next(convertToParamMap({ tab:section })); fixture.detectChanges(); const root = fixture.nativeElement as HTMLElement;
    root.querySelector<HTMLButtonElement>('.owner-view-toggle [aria-label="List view"]')!.click(); fixture.detectChanges();
    expect(root.querySelector('.owner-view-toggle [aria-label="List view"]')?.getAttribute('aria-pressed')).toBe('true');
    expect(root.querySelector(section === 'rooms' ? '.owner-room-list-view .room-edit' : '.owner-property-list-view .owner-property-card-actions')).not.toBeNull();
    expect(root.querySelectorAll(section === 'rooms' ? '.owner-room-card' : '.owner-property-card')).toHaveLength(1);
    root.querySelector<HTMLButtonElement>('.owner-inventory-actions .dashboard-add-button')!.click(); fixture.detectChanges();
    expect(root.querySelector(section === 'rooms' ? '.add-room-card' : '.property-wizard')).not.toBeNull();
    if(section==='properties')TestBed.inject(HttpTestingController).expectOne('http://localhost:5000/api/boarding-houses/draft').flush(null);
    if (section === 'rooms') fixture.componentInstance.closeAddRoom(); else fixture.componentInstance.showAddPropertyCard.set(false);
    root.querySelector<HTMLButtonElement>('.owner-view-toggle [aria-label="Grid view"]')!.click(); fixture.detectChanges();
    expect(root.querySelector('[data-view="grid"]')).not.toBeNull(); fixture.destroy();
  });
  it('opens the property wizard and removes its draft when closed',async()=>{
    const fixture=create(),dashboard=fixture.componentInstance,root=fixture.nativeElement as HTMLElement;
    dashboard.showAddPropertyCard.set(true);fixture.detectChanges();TestBed.inject(HttpTestingController).expectOne('http://localhost:5000/api/boarding-houses/draft').flush(null);await fixture.whenStable();
    expect(root.querySelector('app-property-create')).not.toBeNull();
    expect(root.querySelector('[name=propertyName]')).not.toBeNull();
    root.querySelector<HTMLButtonElement>('.wizard-close')!.click();fixture.detectChanges();
    expect(dashboard.showAddPropertyCard()).toBe(false);
    expect(root.querySelector('app-property-create')).toBeNull();fixture.destroy();
  });
  it('keeps the two tabs independent and restores each owner’s saved choice',() => {
    localStorage.setItem(key('properties'),'list'); const fixture = create(),dashboard = fixture.componentInstance;
    expect(dashboard.ownerPropertyView()).toBe('list'); expect(dashboard.ownerRoomView()).toBe('grid'); dashboard.setOwnerRecordView('rooms','list');
    expect(localStorage.getItem(key('rooms'))).toBe('list'); dashboard.setOwnerRecordView('properties','grid'); expect(dashboard.ownerRoomView()).toBe('list');
    fixture.componentRef.setInput('user',{ ...owner,id:43 }); fixture.detectChanges(); expect(dashboard.ownerPropertyView()).toBe('list'); expect(dashboard.ownerRoomView()).toBe('grid'); fixture.destroy();
  });
  for(const role of ['tenant','owner','admin'] as const) it(`removes the sidebar footer for ${role} and keeps account-menu sign-out`,()=>{
    const fixture=create(),root=fixture.nativeElement as HTMLElement,logout=vi.fn();fixture.componentInstance.logoutRequested.subscribe(logout);
    fixture.componentRef.setInput('user',{...owner,role});fixture.detectChanges();
    expect(root.querySelector('.sidebar-bottom,.sidebar .role-card,.sidebar .logout')).toBeNull();expect(root.querySelector('.sidebar')?.textContent).not.toContain('Role permissions active');
    const profile=root.querySelector<HTMLButtonElement>('[aria-label="Open account menu"]');expect(profile).not.toBeNull();profile!.click();fixture.detectChanges();
    const signout=root.querySelector<HTMLButtonElement>('.toolbar-signout');expect(signout).not.toBeNull();signout!.click();fixture.detectChanges();expect(logout).not.toHaveBeenCalled();
    expect(root.querySelector('app-action-confirmation h2')?.textContent).toContain('Sign out?');
    root.querySelector<HTMLButtonElement>('app-action-confirmation .action-cancel')!.click();fixture.detectChanges();
    expect(logout).not.toHaveBeenCalled();expect(root.querySelector('app-action-confirmation')).toBeNull();
    profile!.click();fixture.detectChanges();root.querySelector<HTMLButtonElement>('.toolbar-signout')!.click();fixture.detectChanges();
    root.querySelector<HTMLButtonElement>('app-action-confirmation .action-confirm')!.click();fixture.detectChanges();expect(logout).toHaveBeenCalledOnce();
    if(role==='admin')expect(root.querySelectorAll('.toolbar-buttons .toolbar-circle')).toHaveLength(3);fixture.destroy();
  });
  it('switches admin property layouts without losing filters, records or review actions',()=>{
    const fixture=create(),dashboard=fixture.componentInstance,root=fixture.nativeElement as HTMLElement;
    fixture.componentRef.setInput('user',{...owner,id:90,role:'admin'});fixture.detectChanges();
    dashboard.properties.set([{...property,status:'pending'}, {...property,id:2,name:'Other house'}]);fixture.detectChanges();
    root.querySelector<HTMLButtonElement>('.admin-property-view-toggle [aria-label="List view"]')!.click();fixture.detectChanges();
    expect(root.querySelector('.admin-properties-list')?.getAttribute('data-view')).toBe('list');
    expect(root.querySelectorAll('.admin-property-card')).toHaveLength(2);
    expect(root.querySelectorAll('.admin-property-approve')).toHaveLength(1);
    dashboard.adminPropertySearchQuery='Cozy';fixture.changeDetectorRef.markForCheck();fixture.detectChanges();
    root.querySelector<HTMLButtonElement>('.admin-property-view-toggle [aria-label="Grid view"]')!.click();fixture.detectChanges();
    expect(dashboard.adminPropertySearchQuery).toBe('Cozy');expect(root.querySelectorAll('.admin-property-card')).toHaveLength(1);
    expect(root.querySelector('.admin-properties-list')).toBeNull();expect(dashboard.properties()).toHaveLength(2);
    root.querySelector<HTMLElement>('.admin-property-card')!.click();fixture.detectChanges();expect(dashboard.selectedProperty()?.id).toBe(1);
    fixture.destroy();localStorage.removeItem('bhms:admin:90:properties:view');
  });
  it('keeps admin view preferences per account and supports blocked storage',()=>{
    localStorage.setItem('bhms:admin:90:properties:view','list');
    const fixture=create(),dashboard=fixture.componentInstance;
    fixture.componentRef.setInput('user',{...owner,id:90,role:'admin'});fixture.detectChanges();expect(dashboard.adminPropertyView()).toBe('list');
    expect(dashboard.ownerPropertyView()).toBe('grid');
    fixture.componentRef.setInput('user',{...owner,id:91,role:'admin'});fixture.detectChanges();expect(dashboard.adminPropertyView()).toBe('grid');
    dashboard.setAdminPropertyView('list');expect(localStorage.getItem('bhms:admin:91:properties:view')).toBe('list');
    vi.spyOn(Storage.prototype,'setItem').mockImplementation(()=>{throw Error('Storage blocked');});dashboard.setAdminPropertyView('grid');expect(dashboard.adminPropertyView()).toBe('grid');
    fixture.componentRef.setInput('user',owner);fixture.detectChanges();dashboard.setAdminPropertyView('list');expect(dashboard.adminPropertyView()).toBe('grid');
    fixture.destroy();localStorage.removeItem('bhms:admin:90:properties:view');localStorage.removeItem('bhms:admin:91:properties:view');
  });
  it('ignores invalid stored values and remains usable when storage is unavailable',() => {
    localStorage.setItem(key('properties'),'invalid'); const fixture = create(),dashboard = fixture.componentInstance; expect(dashboard.ownerPropertyView()).toBe('list');
    vi.spyOn(Storage.prototype,'setItem').mockImplementation(() => { throw new Error('Storage unavailable'); }); dashboard.setOwnerRecordView('properties','list'); expect(dashboard.ownerPropertyView()).toBe('list'); fixture.destroy();
  });
  it('does not display or change owner view preferences for admins or tenants',() => {
    const fixture = create(); for (const role of ['admin','tenant'] as const) { fixture.componentRef.setInput('user',{ ...owner,role }); fixture.detectChanges(); fixture.componentInstance.setOwnerRecordView('rooms','list'); expect(fixture.componentInstance.ownerRoomView()).toBe('grid'); expect((fixture.nativeElement as HTMLElement).querySelector('.owner-view-toggle')).toBeNull(); } fixture.destroy();
  });
});
