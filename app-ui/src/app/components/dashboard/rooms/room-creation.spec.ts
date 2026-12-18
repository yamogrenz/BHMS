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
    TestBed.configureTestingModule({ providers:[provideHttpClient(),provideHttpClientTesting(),{ provide:Router,useValue:{ navigate:vi.fn() } },{ provide:ActivatedRoute,useValue:{} },{ provide:MessagingService,useValue:{ unreadCount:signal(0),conversations:signal([]),loading: signal(false), inboxError: signal('') } }] });
    dashboard = TestBed.runInInjectionContext(() => new DashboardComponent()); dashboard.user = { id:7,role:'owner',full_name:'Owner',email:'owner@example.com' }; dashboard.token = 'test-token'; http = TestBed.inject(HttpTestingController);
    dashboard.properties.set([property]); dashboard.rooms.set([room]); dashboard.roomForm = { boardingHouseId:'1',roomNumber:'102',roomType:'single',description:'Room details',monthlyRate:'1500',depositMonths:'0',capacity:'2',isPublic:false }; dashboard.openAddRoom();
  });
  afterEach(() => { dashboard.ngOnDestroy(); http.verify(); });
  function discardDraft(): void {
    dashboard.closeAddRoom();
    dashboard.confirmAddRoomClose(false);
  }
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
    for(const name of ['one','three']){const upload=http.expectOne('http://localhost:5000/api/images');expect((upload.request.body.get('image') as File).name).toBe(name+'.png');upload.flush({file_url:'/uploads/'+name+'.webp'});}
    for(const request of http.match(()=>true))request.flush([]);
  });
  it('waits for all five uploads and sends only one at a time',()=>{
    dashboard.roomPhotos=Array.from({length:5},(_,i)=>new File(['image'],'photo-'+i+'.png',{type:'image/png'}));
    dashboard.addRoom();http.expectOne('http://localhost:5000/api/rooms').flush({...room,id:11,room_number:'102'});
    for(let i=0;i<5;i++){
      expect(dashboard.addingRoom()).toBe(true);expect(dashboard.showAddRoomCard()).toBe(true);http.expectNone('http://localhost:5000/api/rooms/mine');
      const upload=http.expectOne('http://localhost:5000/api/images');expect((upload.request.body.get('image') as File).name).toBe('photo-'+i+'.png');upload.flush({file_url:'/uploads/'+i+'.webp'});
    }
    expect(dashboard.addingRoom()).toBe(false);expect(dashboard.showAddRoomCard()).toBe(false);expect(dashboard.rooms()[0].image_urls).toHaveLength(5);
    for(const request of http.match(()=>true))request.flush([]);
  });
  it('keeps failed photos available for retry without creating a second room',()=>{
    const files=['one','two'].map(name=>new File(['image'],name+'.png',{type:'image/png'}));dashboard.roomPhotos=files;
    const create=vi.spyOn(URL,'createObjectURL').mockReturnValue('blob:retry');
    dashboard.addRoom();http.expectOne('http://localhost:5000/api/rooms').flush({...room,id:11,room_number:'102'});
    http.expectOne('http://localhost:5000/api/images').flush({file_url:'/uploads/saved.webp'});http.expectOne('http://localhost:5000/api/images').flush({message:'Try again'},{status:503,statusText:'Unavailable'});
    expect(dashboard.editingRoom()?.id).toBe(11);expect(dashboard.editRoomPhotos).toEqual([files[1]]);expect(dashboard.editingRoom()?.image_urls).toEqual(['/uploads/saved.webp']);expect(dashboard.roomEditorError()).toContain('1 of 2');
    for(const request of http.match(()=>true))request.flush([]);create.mockRestore();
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
    dashboard.roomPhotoError='Old warning';discardDraft();dashboard.openAddRoom();
    expect(dashboard.roomPhotoError).toBe('');create.mockRestore();revoke.mockRestore();
  });
  it('gives each photo warning ten seconds and supports immediate dismissal',()=>{
    vi.useFakeTimers();
    try {
      const file=new File(['image'],'one.png',{type:'image/png'});
      const warn=()=>dashboard.onRoomPhotosSelected({target:{files:Array(6).fill(file),value:''}} as unknown as Event);
      warn();vi.advanceTimersByTime(9000);expect(dashboard.roomPhotoError).toContain('up to 5 photos');
      warn();vi.advanceTimersByTime(1000);expect(dashboard.roomPhotoError).toContain('up to 5 photos');
      vi.advanceTimersByTime(8999);expect(dashboard.roomPhotoError).toContain('up to 5 photos');
      vi.advanceTimersByTime(1);expect(dashboard.roomPhotoError).toBe('');
      warn();dashboard.roomPhotoError='';vi.advanceTimersByTime(10000);expect(dashboard.roomPhotoError).toBe('');
    } finally { vi.useRealTimers(); }
  });
  it('opens an empty form even with a sole approved property or an active property filter',()=>{
    discardDraft();dashboard.ownerRoomFilters.update(filters=>({...filters,property:'1'}));
    dashboard.openAddRoom();expect(Object.entries(dashboard.roomForm).every(([key,value])=>value===(key==='depositMonths'?'0':key==='isPublic'?true:''))).toBe(true);
    dashboard['setData']('properties',[property]);expect(dashboard.roomForm.boardingHouseId).toBe('');
    expect(dashboard.roomForm.roomType).toBe('');expect(dashboard.roomCapacityLocked()).toBe(false);
  });
  it('requires explicit property and room type selections for a fresh draft',()=>{
    discardDraft();dashboard.openAddRoom();dashboard.addRoom();
    expect(dashboard.roomCreationError()).toContain('Select an approved property');
    dashboard.roomForm={boardingHouseId:'1',roomNumber:'104',roomType:'',monthlyRate:'1500',depositMonths:'0',capacity:'3',description:''};
    dashboard.addRoom();expect(dashboard.roomCreationError()).toContain('Choose a room type');expect(http.match(()=>true)).toHaveLength(0);
  });
  it.each(['close','escape'])('confirms %s before discarding all fields and photos',(way)=>{
    const revoke=vi.spyOn(URL,'revokeObjectURL').mockImplementation(()=>{});
    dashboard.roomForm.roomType='transient';dashboard.roomForm.capacity='5';
    dashboard.roomPhotos=[new File(['image'],'issue.png',{type:'image/png'})];dashboard.roomPhotoPreviews=['blob:draft'];
    dashboard.roomPhotoError='Old photo warning';dashboard.roomCreationError.set('Old validation error');
    if(way==='escape')dashboard.onNavigationEscape();else dashboard.closeAddRoom();
    expect(dashboard.confirmingAddRoomClose()).toBe(true);
    expect(dashboard.showAddRoomCard()).toBe(true);
    expect(revoke).not.toHaveBeenCalled();
    dashboard.confirmAddRoomClose(false);
    expect(dashboard.showAddRoomCard()).toBe(false);expect(revoke).toHaveBeenCalledWith('blob:draft');
    expect(dashboard.roomPhotos).toEqual([]);expect(dashboard.roomPhotoPreviews).toEqual([]);
    expect(dashboard.roomPhotoError).toBe('');expect(dashboard.roomCreationError()).toBe('');
    dashboard.openAddRoom();expect(Object.entries(dashboard.roomForm).every(([key,value])=>value===(key==='depositMonths'?'0':key==='isPublic'?true:''))).toBe(true);
    expect(http.match(()=>true)).toHaveLength(0);revoke.mockRestore();
  });
  it('keeps pending properties unavailable for room creation',()=>{
    dashboard.properties.set([{...property,status:'pending'}]);dashboard.roomForm.boardingHouseId='';dashboard.openAddRoom();
    expect(dashboard.approvedRoomProperties()).toEqual([]);expect(dashboard.roomForm.boardingHouseId).toBe('');
    dashboard.addRoom();expect(dashboard.roomCreationError()).toContain('approved property');expect(http.match(()=>true)).toHaveLength(0);
  });

  it('guides details to pricing to review without creating anything before final submission',()=>{
    expect(dashboard.roomCreateStep()).toBe(1);dashboard.submitNewRoomStep();expect(dashboard.roomCreateStep()).toBe(2);http.expectNone('http://localhost:5000/api/rooms');dashboard.submitNewRoomStep();expect(dashboard.roomCreateStep()).toBe(3);expect(dashboard.newRoomPropertyName()).toBe('House');http.expectNone('http://localhost:5000/api/rooms');dashboard.submitNewRoomStep();http.expectOne('http://localhost:5000/api/rooms').flush({message:'Try again'},{status:503,statusText:'Unavailable'});expect(dashboard.roomCreateStep()).toBe(3);expect(dashboard.roomCreationError()).toContain('try again');
  });
  it('validates just the current step and brings hidden invalid details back into view',()=>{
    dashboard.roomForm.monthlyRate='';dashboard.submitNewRoomStep();expect(dashboard.roomCreateStep()).toBe(2);dashboard.submitNewRoomStep();expect(dashboard.roomCreateStep()).toBe(2);expect(dashboard.roomCreationError()).toContain('monthly rate');dashboard.roomForm.monthlyRate='1500';dashboard.submitNewRoomStep();expect(dashboard.roomCreateStep()).toBe(3);dashboard.roomForm.roomNumber='';dashboard.submitNewRoomStep();expect(dashboard.roomCreateStep()).toBe(1);expect(dashboard.roomCreationError()).toContain('room number');http.expectNone('http://localhost:5000/api/rooms');
  });
  it('preserves the draft, reservation policy and selected photos while going back to edit',()=>{
    const photo=new File(['image'],'room.png',{type:'image/png'});dashboard.roomPhotos=[photo];dashboard.roomPhotoPreviews=['blob:one'];dashboard.roomReservation={fee:'500',policy:'non_refundable',hours:12,note:'Policy details'};dashboard.submitNewRoomStep();dashboard.submitNewRoomStep();dashboard.backToNewRoomStep(1);expect(dashboard.roomCreateStep()).toBe(1);expect(dashboard.roomForm.description).toBe('Room details');expect(dashboard.roomPhotos).toEqual([photo]);expect(dashboard.roomReservation.note).toBe('Policy details');dashboard.submitNewRoomStep();dashboard.roomForm.monthlyRate='1700';dashboard.submitNewRoomStep();expect(dashboard.roomCreateStep()).toBe(3);expect(dashboard.roomPhotos).toEqual([photo]);http.expectNone('http://localhost:5000/api/rooms');
  });
  it('rejects invalid reservation settings and keeps the owner on pricing',()=>{
    dashboard.submitNewRoomStep();for(const override of [{fee:'-1'},{fee:'2000'},{fee:''},{hours:0},{hours:73},{hours:1.5},{policy:'unknown'},{note:'x'.repeat(501)}]){dashboard.roomReservation={fee:'500',policy:'refundable',hours:24,note:'',...override};dashboard.submitNewRoomStep();expect(dashboard.roomCreateStep()).toBe(2);expect(dashboard.roomCreationError()).not.toBe('');}http.expectNone('http://localhost:5000/api/rooms');
  });
  it('prevents skipping ahead and blocks navigation during photo preparation or saving',()=>{
    dashboard.backToNewRoomStep(3);expect(dashboard.roomCreateStep()).toBe(1);dashboard.submitNewRoomStep();dashboard.readingRoomPhotos.set(true);dashboard.backToNewRoomStep(1);dashboard.submitNewRoomStep();expect(dashboard.roomCreateStep()).toBe(2);dashboard.readingRoomPhotos.set(false);dashboard.submitNewRoomStep();dashboard.addingRoom.set(true);dashboard.backToNewRoomStep(1);dashboard.submitNewRoomStep();expect(dashboard.roomCreateStep()).toBe(3);http.expectNone('http://localhost:5000/api/rooms');dashboard.addingRoom.set(false);
  });
  it('routes a duplicate server response back to details while retaining pricing and photos',()=>{
    dashboard.submitNewRoomStep();dashboard.submitNewRoomStep();dashboard.submitNewRoomStep();http.expectOne('http://localhost:5000/api/rooms').flush({code:'DUPLICATE_ROOM_NUMBER'},{status:409,statusText:'Conflict'});expect(dashboard.roomCreateStep()).toBe(1);expect(dashboard.roomForm.roomNumber).toBe('102');expect(dashboard.roomForm.monthlyRate).toBe('1500');expect(dashboard.roomCreationError()).toContain('Choose another number');
  });
  it('rechecks property approval at the final step and resets progress on close',()=>{
    dashboard.submitNewRoomStep();dashboard.submitNewRoomStep();dashboard.properties.set([{...property,status:'pending'}]);dashboard.submitNewRoomStep();expect(dashboard.roomCreateStep()).toBe(1);expect(dashboard.roomCreationError()).toContain('approved property');http.expectNone('http://localhost:5000/api/rooms');discardDraft();dashboard.openAddRoom();expect(dashboard.roomCreateStep()).toBe(1);expect(dashboard.roomForm.roomNumber).toBe('');
  });


  it('requires a separate nightly price and submits whole-room transient terms without monthly rent',()=>{
    dashboard.roomForm.roomType='transient';dashboard.onNewRoomTypeChange();expect(dashboard.roomForm.monthlyRate).toBe('');expect(dashboard.roomReservation.hours).toBe(4);dashboard.roomReservation.hours=6;dashboard.addRoom();http.expectNone('http://localhost:5000/api/rooms');
    dashboard.roomForm.monthlyRate='1000';dashboard.roomForm.capacity='4';dashboard.addRoom();const r=http.expectOne('http://localhost:5000/api/rooms');expect(r.request.body).toMatchObject({roomType:'transient',monthlyRate:0,nightlyRate:1000,depositMonths:0,capacity:4,reservationHoldHours:6,reservationRefundPolicy:'refundable'});r.flush({message:'Retry later'},{status:503,statusText:'Unavailable'});
  });

  it('requires a photo to add a public room', () => {
    dashboard.roomForm.isPublic = true;
    dashboard.addRoom();
    expect(dashboard.roomCreationError()).toContain('Add at least one room photo');
    expect(dashboard.showAddRoomCard()).toBe(true);
    http.expectNone('http://localhost:5000/api/rooms');
  });

  it('publishes after the photo upload succeeds', () => {
    dashboard.roomForm.isPublic = true;
    dashboard.roomPhotos = [new File(['image'], 'room.png', { type: 'image/png' })];
    dashboard.addRoom();
    const creation = http.expectOne('http://localhost:5000/api/rooms');
    expect(creation.request.body.isPublic).toBe(false);
    creation.flush({ ...room, id: 11, is_public: false });
    http.expectNone('http://localhost:5000/api/rooms/11');
    http.expectOne('http://localhost:5000/api/images').flush({ file_url: '/uploads/saved.webp' });
    const publication = http.expectOne('http://localhost:5000/api/rooms/11');
    expect(publication.request.method).toBe('PUT');
    expect(publication.request.body).toEqual({ isPublic: true });
    publication.flush({ ...room, id: 11, is_public: true });
    expect(dashboard.showAddRoomCard()).toBe(false);
    expect(dashboard.rooms()[0]).toMatchObject({ is_public: true, image_urls: ['/uploads/saved.webp'] });
    for (const request of http.match(() => true)) request.flush([]);
  });

  it('sends the owner visibility choice when creating a hidden room',()=>{
    dashboard.roomForm.isPublic=false;dashboard.addRoom();const req=http.expectOne('http://localhost:5000/api/rooms');
    expect(req.request.body.isPublic).toBe(false);req.flush({...room,id:11,is_public:false});for(const pending of http.match(()=>true))pending.flush([]);
    expect(dashboard.roomForm.isPublic).toBe(true);
  });
});
