import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { DashboardComponent } from '../dashboard.component';
import { MessagingService } from '../../../services/messaging.service';

describe('Owner room creation',() => {
  let dashboard:DashboardComponent,http:HttpTestingController;
  const property = { id:1,name:'House',barangay:'Estancia',municipality:'Kalibo',province:'Aklan',status:'approved' };
  const room = { id:10,boarding_house_id:1,boarding_house_name:'House',room_number:'101',room_type:'single',monthly_rate:1500,capacity:2,status:'available' };
  beforeEach(() => {
    TestBed.configureTestingModule({ providers:[provideHttpClient(),provideHttpClientTesting(),{ provide:Router,useValue:{ navigate:vi.fn() } },{ provide:ActivatedRoute,useValue:{} },{ provide:MessagingService,useValue:{ unreadCount:signal(0),conversations:signal([]),inboxError:signal('') } }] });
    dashboard = TestBed.runInInjectionContext(() => new DashboardComponent()); dashboard.user = { id:7,role:'owner',full_name:'Owner',email:'owner@example.com' }; dashboard.token = 'test-token'; http = TestBed.inject(HttpTestingController);
    dashboard.properties.set([property]); dashboard.rooms.set([room]); dashboard.roomForm = { boardingHouseId:'1',roomNumber:'102',roomType:'single',description:'Room details',monthlyRate:'1500',depositMonths:'0',capacity:'2' }; dashboard.openAddRoom();
  });
  afterEach(() => { dashboard.ngOnDestroy(); http.verify(); });
  it('blocks duplicate numbers in the same property without an HTTP write',() => {
    dashboard.roomForm.roomNumber = ' 101 '; expect(dashboard.duplicateRoomNumber()).toBe(true); dashboard.addRoom(); expect(dashboard.roomCreationError()).toContain('already has'); expect(dashboard.showAddRoomCard()).toBe(true); expect(http.match(() => true)).toHaveLength(0);
  });
  it('allows the same number at another approved property and trims the submitted value',() => {
    dashboard.properties.set([property,{ ...property,id:2 }]); dashboard.roomForm.boardingHouseId = '2'; dashboard.roomForm.roomNumber = ' 101 '; expect(dashboard.duplicateRoomNumber()).toBe(false); dashboard.addRoom(); const request = http.expectOne('http://localhost:5000/api/rooms'); expect(request.request.body.roomNumber).toBe('101'); expect(request.request.body.boardingHouseId).toBe(2); request.flush({ ...room,id:11,boarding_house_id:2 }); for (const request of http.match(() => true)) request.flush([]);
  });
  it('prevents double submission and closing during creation',() => {
    dashboard.addRoom(); dashboard.addRoom(); dashboard.closeAddRoom(); expect(dashboard.addingRoom()).toBe(true); expect(dashboard.showAddRoomCard()).toBe(true); const request = http.expectOne('http://localhost:5000/api/rooms'); request.flush({ ...room,id:11,room_number:'102' }); expect(dashboard.addingRoom()).toBe(false); expect(dashboard.showAddRoomCard()).toBe(false); expect(dashboard.roomForm.roomNumber).toBe(''); for (const request of http.match(() => true)) request.flush([]);
  });
  it('accepts PostgreSQL bigint IDs returned as strings',() => {
    dashboard.properties.set([{ ...property,id:'1' } as unknown as typeof property]); dashboard.addRoom();
    http.expectOne('http://localhost:5000/api/rooms').flush({ code:'DUPLICATE_ROOM_NUMBER' },{ status:409,statusText:'Conflict' });
    expect(dashboard.roomCreationError()).toContain('already has');
  });
  for (const message of ['Duplicate number','duplicate key value violates unique constraint "rooms_boarding_house_id_room_number_key"']) it(`retains form data and gives an inline explanation for a server conflict: ${message}`,() => {
    dashboard.addRoom(); http.expectOne('http://localhost:5000/api/rooms').flush({ code:'DUPLICATE_ROOM_NUMBER',message },{ status:409,statusText:'Conflict' }); expect(dashboard.roomCreationError()).toContain('Choose another number'); expect(dashboard.roomCreationError()).not.toContain('constraint'); expect(dashboard.roomForm.roomNumber).toBe('102'); expect(dashboard.roomForm.description).toBe('Room details'); expect(dashboard.showAddRoomCard()).toBe(true); expect(dashboard.addingRoom()).toBe(false); expect(dashboard.notice()).toBe('');
  });
  it('requires an approved property, valid rate, capacity, and room number',() => {
    dashboard.roomForm.roomType='bedspace';
    for (const override of [{ boardingHouseId:'9' },{ roomNumber:' ' },{ roomNumber:'x'.repeat(51) },{ monthlyRate:'' },{ monthlyRate:null },{ monthlyRate:'-1' },{ roomType:'' },{ capacity:'1.5' },{ capacity:'0' }]) {
      const previous = { ...dashboard.roomForm }; Object.assign(dashboard.roomForm,override); dashboard.addRoom(); expect(dashboard.roomCreationError()).not.toBe(''); dashboard.roomForm = previous;
    }
    expect(http.match(() => true)).toHaveLength(0);
  });
  it('does not expose unexpected database errors in the form',() => {
    dashboard.addRoom(); http.expectOne('http://localhost:5000/api/rooms').flush({ message:'Internal SQL error' },{ status:500,statusText:'Server error' }); expect(dashboard.roomCreationError()).toBe('Could not add the room. Please try again.');
  });
  it('locks Single to one slot and Double to two when selecting a type',()=>{
    expect(dashboard.roomForm.capacity).toBe('1');expect(dashboard.roomCapacityLocked()).toBe(true);
    dashboard.roomForm.roomType='double';dashboard.setRoomCapacity();
    expect(dashboard.roomForm.capacity).toBe('2');expect(dashboard.roomCapacityLocked()).toBe(true);
    dashboard.roomForm.roomType='bedspace';dashboard.setRoomCapacity();
    expect(dashboard.roomCapacityLocked()).toBe(false);
    dashboard.roomForm.capacity='8';dashboard.setRoomCapacity();expect(dashboard.roomForm.capacity).toBe('8');
    dashboard.roomForm.roomType='single';dashboard.setRoomCapacity();expect(dashboard.roomForm.capacity).toBe('1');
  });
  it.each([['single',1],['double',2]])('rechecks the fixed %s capacity before submitting',(type,capacity)=>{
    dashboard.roomForm.roomType=type;dashboard.roomForm.capacity='99';dashboard.addRoom();
    const request=http.expectOne('http://localhost:5000/api/rooms');
    expect(request.request.body.capacity).toBe(capacity);
    request.flush({message:'Test conflict'},{status:409,statusText:'Conflict'});
  });
  it('removes only the selected draft photo and its upload file, updating the count',()=>{
    const files=['one','two','three'].map(name=>new File(['image'],name+'.png',{type:'image/png'}));
    const revoke=vi.spyOn(URL,'revokeObjectURL').mockImplementation(()=>{});
    dashboard.roomPhotos=[...files];dashboard.roomPhotoPreviews=['blob:one','blob:two','blob:three'];
    dashboard.removeNewRoomPhoto(1,true);
    expect(dashboard.roomPhotos).toEqual([files[0],files[2]]);
    expect(dashboard.roomPhotoPreviews).toEqual(['blob:one','blob:three']);
    expect(revoke).toHaveBeenCalledExactlyOnceWith('blob:two');
    expect(dashboard.showAddRoomCard()).toBe(true);expect(http.match(()=>true)).toHaveLength(0);
    dashboard.removeNewRoomPhoto(1,true);dashboard.removeNewRoomPhoto(0,true);
    expect(dashboard.roomPhotos).toHaveLength(0);expect(dashboard.roomPhotoPreviews).toHaveLength(0);revoke.mockRestore();
  });
  it('does not remove draft photos during creation or for an invalid index',()=>{
    const file=new File(['image'],'one.png',{type:'image/png'});
    dashboard.roomPhotos=[file];dashboard.roomPhotoPreviews=['blob:one'];dashboard.addingRoom.set(true);
    dashboard.removeNewRoomPhoto(0,true);expect(dashboard.roomPhotos).toEqual([file]);
    dashboard.addingRoom.set(false);dashboard.removeNewRoomPhoto(-1,true);dashboard.removeNewRoomPhoto(99,true);
    expect(dashboard.roomPhotos).toEqual([file]);
  });
  it('uploads only the remaining photos when the room is created',()=>{
    dashboard.roomPhotos=['one','two','three'].map(name=>new File(['image'],name+'.png',{type:'image/png'}));
    dashboard.roomPhotoPreviews=['blob:one','blob:two','blob:three'];dashboard.removeNewRoomPhoto(1,true);
    dashboard.addRoom();http.expectOne('http://localhost:5000/api/rooms').flush({...room,id:11,room_number:'102'});
    const uploads=http.match(request=>request.url.endsWith('/images')&&request.method==='POST');
    expect(uploads.map(request=>(request.request.body.get('image') as File).name)).toEqual(['one.png','three.png']);
    expect(uploads[0].request.body.get('isPrimary')).toBe('true');
    uploads.forEach(request=>request.flush({}));for(const request of http.match(()=>true))request.flush([]);
  });
  it('shows photo validation in the dialog without discarding the existing selection',()=>{
    const file=new File(['image'],'one.png',{type:'image/png'});
    dashboard.roomPhotos=[file];dashboard.roomPhotoPreviews=['blob:one'];
    const revoke=vi.spyOn(URL,'revokeObjectURL').mockImplementation(()=>{});
    for(const files of [Array(6).fill(file),[new File(['text'],'notes.txt',{type:'text/plain'})]]){
      const input={files,value:'selection'};
      dashboard.onRoomPhotosSelected({target:input} as unknown as Event);
      expect(dashboard.roomPhotoError).toMatch(/up to 5 photos|valid JPG/);
      expect(dashboard.notice()).toBe('');expect(input.value).toBe('');
      expect(dashboard.roomPhotos).toEqual([file]);expect(dashboard.roomPhotoPreviews).toEqual(['blob:one']);
      expect(revoke).not.toHaveBeenCalled();
    }
    const create=vi.spyOn(URL,'createObjectURL').mockReturnValue('blob:replacement');
    dashboard.onRoomPhotosSelected({target:{files:[file],value:''}} as unknown as Event);
    expect(dashboard.roomPhotoError).toBe('');expect(revoke).toHaveBeenCalledWith('blob:one');
    expect(dashboard.roomPhotoPreviews).toEqual(['blob:replacement']);
    dashboard.roomPhotoError='Old warning';dashboard.closeAddRoom();dashboard.openAddRoom();
    expect(dashboard.roomPhotoError).toBe('');create.mockRestore();revoke.mockRestore();
  });
  it('opens an empty form even with a sole approved property or an active property filter',()=>{
    dashboard.closeAddRoom();dashboard.ownerRoomFilters.update(filters=>({...filters,property:'1'}));
    dashboard.openAddRoom();expect(Object.entries(dashboard.roomForm).every(([key,value])=>value===(key==='depositMonths'?'0':''))).toBe(true);
    dashboard['setData']('properties',[property]);expect(dashboard.roomForm.boardingHouseId).toBe('');
    expect(dashboard.roomForm.roomType).toBe('');expect(dashboard.roomCapacityLocked()).toBe(false);
  });
  it('requires explicit property and room type selections for a fresh draft',()=>{
    dashboard.closeAddRoom();dashboard.openAddRoom();dashboard.addRoom();
    expect(dashboard.roomCreationError()).toContain('Select an approved property');
    dashboard.roomForm={boardingHouseId:'1',roomNumber:'104',roomType:'',monthlyRate:'1500',depositMonths:'0',capacity:'3',description:''};
    dashboard.addRoom();expect(dashboard.roomCreationError()).toContain('Choose a room type');expect(http.match(()=>true)).toHaveLength(0);
  });
  it.each(['close','escape'])('clears all fields, photos and errors on %s and reopens empty',(way)=>{
    const revoke=vi.spyOn(URL,'revokeObjectURL').mockImplementation(()=>{});
    dashboard.roomForm.roomType='transient';dashboard.roomForm.capacity='5';
    dashboard.roomPhotos=[new File(['image'],'issue.png',{type:'image/png'})];dashboard.roomPhotoPreviews=['blob:draft'];
    dashboard.roomPhotoError='Old photo warning';dashboard.roomCreationError.set('Old validation error');
    if(way==='escape')dashboard.onNavigationEscape();else dashboard.closeAddRoom();
    expect(dashboard.showAddRoomCard()).toBe(false);expect(revoke).toHaveBeenCalledWith('blob:draft');
    expect(dashboard.roomPhotos).toEqual([]);expect(dashboard.roomPhotoPreviews).toEqual([]);
    expect(dashboard.roomPhotoError).toBe('');expect(dashboard.roomCreationError()).toBe('');
    dashboard.openAddRoom();expect(Object.entries(dashboard.roomForm).every(([key,value])=>value===(key==='depositMonths'?'0':''))).toBe(true);
    expect(http.match(()=>true)).toHaveLength(0);revoke.mockRestore();
  });
  it('keeps pending properties unavailable for room creation',()=>{
    dashboard.properties.set([{...property,status:'pending'}]);dashboard.roomForm.boardingHouseId='';dashboard.openAddRoom();
    expect(dashboard.approvedRoomProperties()).toEqual([]);expect(dashboard.roomForm.boardingHouseId).toBe('');
    dashboard.addRoom();expect(dashboard.roomCreationError()).toContain('approved property');expect(http.match(()=>true)).toHaveLength(0);
  });

});
