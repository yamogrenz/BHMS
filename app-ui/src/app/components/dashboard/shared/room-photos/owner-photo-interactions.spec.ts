import { By } from '@angular/platform-browser';
import { PermitRenewalComponent } from '../../properties/permit-renewal/permit-renewal.component';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { ComponentFixture, DeferBlockState, TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, convertToParamMap } from '@angular/router';
import { of } from 'rxjs';
import { DashboardComponent } from '../../dashboard.component';
import { MessagingService } from '../../../../services/messaging.service';

describe('Owner clickable photos in cards and editors', () => {
  const property = {id:1,name:'Cozy House',address_line:'Main Street',barangay:'Estancia',municipality:'Kalibo',province:'Aklan',status:'approved',rules:'Quiet hours after 10 PM.',property_images:['/uploads/property-a.jpg','/uploads/property-b.jpg']};
  const room = {id:2,room_number:'101',boarding_house_id:1,boarding_house_name:property.name,room_type:'bedspace',monthly_rate:1500,capacity:3,available_slots:2,status:'available',image_urls:['/uploads/room-a.jpg','/uploads/room-b.jpg']};
  let fixture:ComponentFixture<DashboardComponent>, dashboard:DashboardComponent, root:HTMLElement;
  const showModal = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype,'showModal'), close = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype,'close');
  const settle = async () => {fixture.changeDetectorRef.markForCheck();fixture.detectChanges();for(const block of await fixture.getDeferBlocks())await block.render(DeferBlockState.Complete);await fixture.whenStable();};
  const open = async (selector:string) => {root.querySelector<HTMLButtonElement>(selector)!.click();await settle();expect(root.querySelector('.room-photo-viewer[open]')).not.toBeNull();};
  beforeEach(async () => {
    Object.defineProperty(HTMLDialogElement.prototype,'showModal',{configurable:true,value:function(this:HTMLDialogElement){this.setAttribute('open','');}});
    Object.defineProperty(HTMLDialogElement.prototype,'close',{configurable:true,value:function(this:HTMLDialogElement){this.removeAttribute('open');}});
    TestBed.configureTestingModule({imports:[DashboardComponent],providers:[provideHttpClient(),provideHttpClientTesting(),{provide:Router,useValue:{navigate:vi.fn()}},{provide:ActivatedRoute,useValue:{queryParamMap:of(convertToParamMap({tab:'properties'}))}},{provide:MessagingService,useValue:{unreadCount:signal(0),conversations:signal([]),loading: signal(false), inboxError: signal('')}}]});
    await TestBed.compileComponents();fixture=TestBed.createComponent(DashboardComponent);fixture.componentRef.setInput('user',{id:1,role:'owner',full_name:'Owner',email:'owner@example.com'});fixture.detectChanges();
    dashboard=fixture.componentInstance;root=fixture.nativeElement;dashboard.properties.set([property]);dashboard.rooms.set([room]);fixture.changeDetectorRef.markForCheck();fixture.detectChanges();
  });
  afterEach(()=>{
    fixture.destroy();TestBed.inject(HttpTestingController).verify();
    if(showModal)Object.defineProperty(HTMLDialogElement.prototype,'showModal',showModal);else Reflect.deleteProperty(HTMLDialogElement.prototype,'showModal');
    if(close)Object.defineProperty(HTMLDialogElement.prototype,'close',close);else Reflect.deleteProperty(HTMLDialogElement.prototype,'close');
  });
  it('puts admin permit review last and provides a keyboard-accessible header shortcut',async()=>{
    fixture.componentRef.setInput('user',{id:1,role:'admin',full_name:'Admin',email:'admin@example.com'});fixture.detectChanges();
    const managed={...property,owner_name:'Jamie Owner',owner_email:'owner@example.com',email:'owner@example.com',permit_workflow_enabled:true,permit_status:'needs_verification'};
    dashboard.viewProperty(managed);await settle();
    fixture.debugElement.query(By.directive(PermitRenewalComponent)).componentInstance.record.set({property_id:1,property_name:property.name,property_status:'approved',revision:0,status:'needs_verification',renewal_status:null,expires_on:null,days_remaining:null,can_accept_new_requests:false,can_review:true,permit_details:null,submissions:[],history:[]});await settle();
    const card=root.querySelector<HTMLElement>('.admin-property-review')!,body=card.querySelector('.admin-property-details-body')!;
    const section=card.querySelector<HTMLElement>('#admin-property-permit-section')!;
    expect(body.firstElementChild?.classList.contains('admin-property-statistics')).toBe(true);
    expect(body.lastElementChild).toBe(section);expect(section.querySelector('app-permit-renewal')).not.toBeNull();
    expect(card.querySelector('.admin-property-owner-contact')?.textContent).toContain('Jamie Owner');
    expect(card.querySelector('.admin-property-owner-contact')?.textContent).toContain('owner@example.com');
    expect(card.querySelector('.admin-property-business-email')).toBeNull();expect(card.querySelector('.property-detail-about')).toBeNull();
    const scroll=vi.fn();section.scrollIntoView=scroll;
    card.querySelector<HTMLButtonElement>('.admin-property-permit-jump')!.click();
    expect(document.activeElement).toBe(section);expect(scroll).toHaveBeenCalledOnce();
    expect(dashboard.selectedProperty()?.id).toBe(1);TestBed.inject(HttpTestingController).expectNone(request=>request.method!=='GET');
  });
  it('browses all enlarged admin property photos and returns to property details',async()=>{
    fixture.componentRef.setInput('user',{id:1,role:'admin',full_name:'Admin',email:'admin@example.com'});fixture.detectChanges();
    dashboard.viewProperty(property);await settle();
    root.querySelector<HTMLButtonElement>('.admin-property-review [aria-label="Next property photo"]')!.click();await settle();
    await open('.admin-property-review .admin-property-photo-open');
    expect(root.querySelector('.photo-viewer-stage img')?.getAttribute('src')).toContain('property-b.jpg');
    expect(root.querySelector('.admin-property-review')?.hasAttribute('inert')).toBe(true);
    root.querySelector<HTMLButtonElement>('.room-photo-viewer .photo-next')!.click();await settle();
    expect(root.querySelector('.photo-viewer-stage img')?.getAttribute('src')).toContain('property-a.jpg');
    root.querySelector<HTMLButtonElement>('.room-photo-viewer .photo-previous')!.click();await settle();
    expect(root.querySelector('.photo-viewer-stage img')?.getAttribute('src')).toContain('property-b.jpg');
    document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));await settle();
    expect(root.querySelector('.room-photo-viewer')).toBeNull();expect(dashboard.selectedProperty()?.id).toBe(property.id);
    expect(root.querySelector('.admin-property-review')?.hasAttribute('inert')).toBe(false);
    expect(document.activeElement).toBe(root.querySelector('.admin-property-review .admin-property-photo-open'));
  });
  it('keeps long descriptions collapsed and legacy permit documents accessible at the bottom',async()=>{
    fixture.componentRef.setInput('user',{id:1,role:'admin',full_name:'Admin',email:'admin@example.com'});fixture.detectChanges();
    dashboard.viewProperty({...property,description:'A long property description. '.repeat(20),permit_images:['/uploads/permit.jpg']});await settle();
    const card=root.querySelector('.admin-property-review')!,description=card.querySelector<HTMLDetailsElement>('.property-detail-about')!;
    expect(description.open).toBe(false);description.querySelector<HTMLElement>('summary')!.click();expect(description.open).toBe(true);
    expect(card.querySelector('.admin-property-details-body')?.lastElementChild?.id).toBe('admin-property-permit-section');
    expect(card.querySelector('.property-permit-documents')).not.toBeNull();
    expect(card.querySelector('.admin-property-permit-jump')).toBeNull();
  });
  it.each(['grid','list'] as const)('opens full property and room details first when their %s record photos are clicked',async(view)=>{
    dashboard.setOwnerRecordView('properties',view);await settle();
    root.querySelector<HTMLImageElement>('.owner-property-photo img')!.click();await settle();
    expect(dashboard.selectedProperty()?.id).toBe(property.id);expect(root.querySelector('.owner-property-details')).not.toBeNull();
    expect(root.querySelector('.room-photo-viewer')).toBeNull();expect(dashboard.ownerPhotos()).toBeNull();
    dashboard.closeDetails();dashboard.page.set('rooms');dashboard.setOwnerRecordView('rooms',view);await settle();
    root.querySelector<HTMLImageElement>('.owner-room-card .owner-room-image img')!.click();await settle();
    expect(dashboard.selectedRoom()?.id).toBe(room.id);expect(root.querySelector('.owner-room-details')).not.toBeNull();
    expect(root.querySelector('.room-photo-viewer')).toBeNull();expect(dashboard.ownerPhotos()).toBeNull();
  });
  it('opens the selected property details photo and Escape leaves the compact details intact',async()=>{
    dashboard.viewProperty(property);await settle();root.querySelector<HTMLButtonElement>('.owner-property-details [aria-label="Next property photo"]')!.click();await settle();
    await open('.owner-property-details .admin-property-photo-open');expect(root.querySelector('.photo-viewer-stage img')?.getAttribute('src')).toContain('property-b.jpg');
    document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));await settle();
    expect(root.querySelector('.room-photo-viewer')).toBeNull();expect(dashboard.selectedProperty()?.id).toBe(property.id);
    expect(root.querySelector('.owner-property-details .admin-property-details-body')?.textContent).toContain(property.rules);
    expect(document.activeElement).toBe(root.querySelector('.owner-property-details .admin-property-photo-open'));
  });
  it('opens room detail photos without closing the selected room',async()=>{
    dashboard.viewRoom(room);await settle();await open('.owner-room-details .owner-photo-open');
    expect(root.querySelector('.photo-viewer-stage img')?.getAttribute('src')).toContain('room-a.jpg');
    root.querySelector<HTMLButtonElement>('.photo-viewer-close')!.click();await settle();expect(dashboard.selectedRoom()?.id).toBe(room.id);
  });
  it('previews property editor photos without submitting or discarding edited values',async()=>{
    dashboard.updateProperty(property);dashboard.editPropertyForm.name='Unsaved name';dashboard.editPropertyPhotos.set([...property.property_images,'data:image/png;base64,aGVsbG8=']);await settle();
    await open('.property-edit-photo-grid figure:last-child .editor-photo-open');expect(root.querySelector('.photo-viewer-stage img')?.getAttribute('src')).toBe('data:image/png;base64,aGVsbG8=');
    document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));await settle();
    expect(dashboard.editPropertyForm.name).toBe('Unsaved name');expect(dashboard.editPropertyPhotos()).toHaveLength(3);expect(dashboard.editingProperty()?.id).toBe(property.id);
  });
  it('renders municipality and province as read-only defaults while leaving the address and barangay editable',async()=>{
    dashboard.updateProperty({...property,municipality:'Other place',province:'Other province'});await settle();
    for(const [name,value] of [['editPropertyMunicipality','Kalibo'],['editPropertyProvince','Aklan']]){
      const field=root.querySelector<HTMLInputElement>(`[name="${name}"]`)!;
      expect(field.value).toBe(value);expect(field.readOnly).toBe(true);expect(field.getAttribute('aria-readonly')).toBe('true');expect(field.disabled).toBe(false);
    }
    expect(root.querySelector<HTMLInputElement>('[name="editPropertyAddress"]')!.readOnly).toBe(false);
    expect(root.querySelector<HTMLInputElement>('[name="editPropertyBarangay"]')!.readOnly).toBe(false);
  });
  it('keeps all property fields and photos in a separate focusable scroll region outside the fixed header and actions',async()=>{
    dashboard.updateProperty(property);await settle();
    const body=root.querySelector<HTMLElement>('.property-editor-body')!;
    expect(body.tagName).toBe('DIV');expect(body.getAttribute('role')).toBe('region');expect(body.getAttribute('tabindex')).toBe('0');
    expect(body.contains(root.querySelector('.property-edit-layout'))).toBe(true);
    expect(body.contains(root.querySelector('.property-photo-editor'))).toBe(true);
    expect(body.contains(root.querySelector('.property-editor-heading'))).toBe(false);
    expect(body.contains(root.querySelector('.property-editor-footer'))).toBe(false);
    dashboard.readingPropertyPhotos.set(true);await settle();
    expect(root.querySelector('fieldset.property-edit-layout')?.hasAttribute('disabled')).toBe(true);
    expect(body.hasAttribute('disabled')).toBe(false);
  });
  it('previews existing room editor photos without entering save confirmation',async()=>{
    dashboard.updateRoom(room);dashboard.editRoomForm.roomNumber='Unsaved room';await settle();await open('.editable-photo-grid .editor-photo-open');
    expect(root.querySelector('.photo-viewer-stage img')?.getAttribute('src')).toContain('room-a.jpg');
    root.querySelector<HTMLButtonElement>('.photo-viewer-close')!.click();await settle();expect(dashboard.editRoomForm.roomNumber).toBe('Unsaved room');expect(dashboard.confirmingRoomSave()).toBe(false);
  });
  it('shows saved room photo cards with separate preview and Remove controls',async()=>{
    dashboard.updateRoom(room);await settle();
    const photos=[...root.querySelectorAll('.editable-photo-grid figure')];expect(photos).toHaveLength(2);
    for(const photo of photos){
      expect(photo.querySelector('.owner-photo-hint')?.textContent).toContain('View');
      expect(photo.querySelector('.remove-photo')?.textContent?.trim()).toBe('Remove');
      expect(photo.querySelector('.editor-photo-open')?.contains(photo.querySelector('.remove-photo'))).toBe(false);
    }
    expect(root.querySelectorAll('.editable-photo-grid .room-edit-photo-state')).toHaveLength(2);
    root.querySelector<HTMLButtonElement>('.editable-photo-grid .remove-photo')!.click();await settle();
    expect(dashboard.editorRoomPhotos(room)).toHaveLength(1);expect(room.image_urls).toHaveLength(2);
    expect(dashboard.confirmingRoomSave()).toBe(false);expect(root.querySelector('.room-photo-viewer')).toBeNull();
  });
  it('previews a newly selected local room image alongside existing photos',async()=>{
    dashboard.updateRoom(room);dashboard.editRoomPhotoPreviews=[`blob:${window.location.origin}/new-room-preview`];await settle();
    await open('.editable-photo-grid .new-photo .editor-photo-open');
    expect(root.querySelector('.photo-viewer-stage img')?.getAttribute('src')).toBe(dashboard.editRoomPhotoPreviews[0]);
    root.querySelector<HTMLButtonElement>('.photo-viewer-close')!.click();await settle();expect(dashboard.editRoomPhotoPreviews).toHaveLength(1);expect(dashboard.editingRoom()?.id).toBe(room.id);
  });
  it('uses the admin layout with live counts, owner identity and owner-only actions',async()=>{
    dashboard.viewProperty(property);await settle();
    const card=root.querySelector('.owner-property-details.admin-property-details')!;
    expect(card.querySelector('.admin-property-details-header h2')?.textContent).toContain(property.name);
    expect(card.querySelectorAll('.admin-property-statistics strong')[0].textContent).toBe('1');
    expect(card.querySelector('.admin-property-information')?.textContent).toContain('owner@example.com');
    expect(card.querySelector('.admin-property-information')?.textContent).toContain('Main Street, Estancia, Kalibo, Aklan');
    expect(card.querySelector('.admin-property-details-footer')?.textContent).toContain('Manage rooms');
    expect(card.querySelector('.admin-property-approve,.admin-property-reject,.admin-property-more')).toBeNull();
    [...card.querySelectorAll<HTMLButtonElement>('.owner-property-actions button')].find(button=>button.textContent?.trim()==='Edit property')!.click();await settle();
    expect(dashboard.selectedProperty()).toBeNull();expect(dashboard.editingProperty()?.id).toBe(property.id);
  });

});
