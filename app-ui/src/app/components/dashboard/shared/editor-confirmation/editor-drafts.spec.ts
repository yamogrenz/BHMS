import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { DashboardComponent } from '../../dashboard.component';
import { MessagingService } from '../../../../services/messaging.service';

describe('Room and property edit draft decisions', () => {
  const property={id:1,name:'House',description:'Original description',address_line:'Main Street',barangay:'Estancia',municipality:'Kalibo',province:'Aklan',status:'approved',email:'house@example.com',contact_number:'09171234567',rules:'Quiet hours',property_images:['/uploads/one.jpg','/uploads/two.jpg']};
  const room={id:2,room_number:'101',room_type:'bedspace',description:'Original room',monthly_rate:1500,capacity:5,status:'available',boarding_house_name:'House',image_urls:['/uploads/room.jpg']};
  let dashboard:DashboardComponent,http:HttpTestingController;
  beforeEach(()=>{
    vi.useFakeTimers();TestBed.configureTestingModule({providers:[provideHttpClient(),provideHttpClientTesting(),{provide:Router,useValue:{navigate:vi.fn()}},{provide:ActivatedRoute,useValue:{}},{provide:MessagingService,useValue:{unreadCount:signal(0),conversations:signal([]),loading: signal(false), inboxError: signal('')}}]});
    dashboard=TestBed.runInInjectionContext(()=>new DashboardComponent());dashboard.user={id:1,role:'owner',full_name:'Owner',email:'owner@example.com'};dashboard.token='owner-token';http=TestBed.inject(HttpTestingController);
  });
  afterEach(()=>{dashboard.ngOnDestroy();http.verify();vi.useRealTimers();});
  it('starts clean and detects reverting every property field',()=>{
    dashboard.updateProperty(property);expect(dashboard.propertyHasChanges()).toBe(false);
    const original={...dashboard.editPropertyForm};
    for(const key of ['name','description','addressLine','barangay','contactNumber','email','rules']){
      Object.assign(dashboard.editPropertyForm,{[key]:'Changed'});expect(dashboard.propertyHasChanges()).toBe(true);
      Object.assign(dashboard.editPropertyForm,original);expect(dashboard.propertyHasChanges()).toBe(false);
    }
    dashboard.editPropertyForm.name='House  ';expect(dashboard.propertyHasChanges()).toBe(false);
  });
  it('starts clean, tracks room fields, and compares numbers by value',()=>{
    dashboard.updateRoom(room);expect(dashboard.roomHasChanges()).toBe(false);const original={...dashboard.editRoomForm};
    for(const [key,value] of Object.entries({roomNumber:'202',roomType:'studio',description:'New',monthlyRate:'2000',capacity:'4',status:'maintenance'})){
      Object.assign(dashboard.editRoomForm,{[key]:value});expect(dashboard.roomHasChanges()).toBe(true);
      Object.assign(dashboard.editRoomForm,original);expect(dashboard.roomHasChanges()).toBe(false);
    }
    dashboard.editRoomForm.monthlyRate='1500.00';dashboard.editRoomForm.capacity='05';expect(dashboard.roomHasChanges()).toBe(false);
  });
  it('counts photo-only edits and becomes clean after undoing them',()=>{
    dashboard.updateProperty(property);dashboard.removeEditPropertyPhoto(0);expect(dashboard.editorChanges('property')).toEqual(['Photos']);
    dashboard.editPropertyPhotos.set([...property.property_images]);expect(dashboard.propertyHasChanges()).toBe(false);
    dashboard.updateRoom(room);dashboard.removeExistingRoomPhoto(room.image_urls[0]);expect(dashboard.editorChanges('room')).toEqual(['Photos']);
    dashboard.removedRoomPhotoUrls=[];expect(dashboard.roomHasChanges()).toBe(false);
    dashboard.editRoomPhotos=[new File(['photo'],'new.png',{type:'image/png'})];expect(dashboard.roomHasChanges()).toBe(true);
    dashboard.editRoomPhotos=[];expect(dashboard.roomHasChanges()).toBe(false);
  });
  it.each(['property','room'] as const)('does not confirm or send a request for an unchanged %s',editor=>{
    if(editor==='property'){dashboard.updateProperty(property);dashboard.requestPropertySave();dashboard.savePropertyChanges();dashboard.closePropertyEditor();expect(dashboard.editingProperty()).toBeNull();}
    else{dashboard.updateRoom(room);dashboard.requestRoomSave();dashboard.saveRoomChanges();dashboard.closeRoomEditor();expect(dashboard.editingRoom()).toBeNull();}
    expect(dashboard.editorDecision()).toBeNull();expect(http.match(()=>true)).toHaveLength(0);
  });
  it.each(['property','room'] as const)('requires explicit discard and preserves the %s draft when Keep editing is chosen',editor=>{
    const close=()=>editor==='property'?dashboard.closePropertyEditor():dashboard.closeRoomEditor();
    if(editor==='property'){dashboard.updateProperty(property);dashboard.editPropertyForm.name='Unsaved property';}else{dashboard.updateRoom(room);dashboard.editRoomForm.roomNumber='Unsaved room';}
    close();expect(dashboard.editorDecision()).toEqual({editor,action:'discard'});
    dashboard.cancelEditorDecision();expect(dashboard.editorDecision()).toBeNull();expect(editor==='property'?dashboard.propertyHasChanges():dashboard.roomHasChanges()).toBe(true);
    close();dashboard.confirmEditorDecision();expect(editor==='property'?dashboard.editingProperty():dashboard.editingRoom()).toBeNull();
    expect(property.name).toBe('House');expect(room.room_number).toBe('101');expect(http.match(()=>true)).toHaveLength(0);
  });
  it('does not bypass saving confirmation, prevents duplicate room saves and keeps a failed draft',()=>{
    dashboard.updateRoom(room);dashboard.editRoomForm.monthlyRate='1800';dashboard.saveRoomChanges();expect(http.match(()=>true)).toHaveLength(0);
    dashboard.requestRoomSave();expect(dashboard.editorDecision()).toEqual({editor:'room',action:'save'});dashboard.confirmEditorDecision();dashboard.confirmEditorDecision();
    expect(dashboard.savingRoom()).toBe(true);dashboard.closeRoomEditor();expect(dashboard.editingRoom()).not.toBeNull();
    http.expectOne(req=>req.method==='PUT').flush({message:'Try again'},{status:503,statusText:'Unavailable'});
    expect(dashboard.savingRoom()).toBe(false);expect(dashboard.roomHasChanges()).toBe(true);expect(dashboard.roomEditorError()).toContain('Try again');expect(dashboard.roomEditorError()).toContain('unsaved room changes are kept');expect(dashboard.editorDecision()).toBeNull();
  });
  it('saves a confirmed property once and closes without asking to discard saved changes',()=>{
    dashboard.updateProperty(property);dashboard.editPropertyForm.rules='New rules';dashboard.savePropertyChanges();expect(http.match(()=>true)).toHaveLength(0);
    dashboard.requestPropertySave();dashboard.confirmEditorDecision();dashboard.confirmEditorDecision();
    http.expectOne(req=>req.method==='PUT').flush({...property,rules:'New rules'});
    expect(dashboard.editingProperty()).toBeNull();expect(dashboard.editorDecision()).toBeNull();
    for(const request of http.match(()=>true))request.flush([]);
  });
  it('shows discard after Escape on a changed form but Escape cancels a pending save first',()=>{
    dashboard.updateRoom(room);dashboard.editRoomForm.description='New description';dashboard.requestRoomSave();dashboard.onNavigationEscape();
    expect(dashboard.editorDecision()).toBeNull();expect(dashboard.roomHasChanges()).toBe(true);dashboard.onNavigationEscape();expect(dashboard.editorDecision()?.action).toBe('discard');
  });
  it('warns before leaving with changes, but not for a clean editor',()=>{
    dashboard.updateProperty(property);const clean=new Event('beforeunload',{cancelable:true});dashboard.protectEditorDraft(clean as BeforeUnloadEvent);expect(clean.defaultPrevented).toBe(false);
    dashboard.editPropertyForm.description='New';const dirty=new Event('beforeunload',{cancelable:true});dashboard.protectEditorDraft(dirty as BeforeUnloadEvent);expect(dirty.defaultPrevented).toBe(true);
  });
});
