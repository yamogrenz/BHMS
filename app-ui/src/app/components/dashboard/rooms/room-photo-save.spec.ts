import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { DashboardComponent } from '../dashboard.component';
import { MessagingService } from '../../../services/messaging.service';

describe('Room photo saving',()=>{
  let dashboard:DashboardComponent,http:HttpTestingController;
  const room={id:10,boarding_house_id:1,room_number:'301',room_type:'transient',capacity:2,monthly_rate:0,nightly_rate_cents:50000,status:'available',image_urls:['/uploads/old.webp']};
  beforeEach(()=>{
    TestBed.configureTestingModule({providers:[provideHttpClient(),provideHttpClientTesting(),{provide:Router,useValue:{navigate:vi.fn()}},{provide:ActivatedRoute,useValue:{}},{provide:MessagingService,useValue:{unreadCount:signal(0),conversations:signal([]),loading: signal(false), inboxError: signal('')}}]});
    dashboard=TestBed.runInInjectionContext(()=>new DashboardComponent());dashboard.user={id:7,role:'owner',full_name:'Owner',email:'owner@example.com'};dashboard.token='test-token';
    http=TestBed.inject(HttpTestingController);dashboard.rooms.set([room]);dashboard.updateRoom(room);
    vi.spyOn(URL,'revokeObjectURL').mockImplementation(()=>{});
  });
  afterEach(()=>{dashboard.ngOnDestroy();http.verify();vi.restoreAllMocks();});
  const addPhotos=(count:number)=>{dashboard.editRoomPhotos=Array.from({length:count},(_,i)=>new File(['photo'],'photo-'+i+'.png',{type:'image/png'}));dashboard.editRoomPhotoPreviews=Array.from({length:count},(_,i)=>'blob:photo-'+i);};
  const save=()=>{dashboard.requestRoomSave();dashboard.confirmEditorDecision();http.expectOne('http://localhost:5000/api/rooms/10').flush(room);};
  it('saves four additional photos serially and keeps the editor busy until the last finishes',()=>{
    addPhotos(4);save();
    for(let i=0;i<4;i++){
      expect(dashboard.savingRoom()).toBe(true);expect(dashboard.roomPhotoUploadProgress()).toEqual({completed:i,total:4});
      const upload=http.expectOne('http://localhost:5000/api/images');expect((upload.request.body.get('image') as File).name).toBe('photo-'+i+'.png');
      upload.flush({file_url:'/uploads/new-'+i+'.webp'});
    }
    expect(dashboard.savingRoom()).toBe(false);expect(dashboard.editingRoom()).toBeNull();expect(dashboard.rooms()[0].image_urls).toHaveLength(5);
    for(const request of http.match(()=>true))request.flush([]);
  });
  it('retries only unsaved photos after a partial failure and keeps successful removals applied',()=>{
    addPhotos(3);dashboard.removeExistingRoomPhoto('/uploads/old.webp');save();
    http.expectOne('http://localhost:5000/api/images/room/10').flush({});
    http.expectOne('http://localhost:5000/api/images').flush({file_url:'/uploads/new-0.webp'});
    http.expectOne('http://localhost:5000/api/images').flush({message:'Another upload is being prepared. Please try again in a moment.'},{status:429,statusText:'Too Many Requests'});
    expect(dashboard.savingRoom()).toBe(false);expect(dashboard.removedRoomPhotoUrls).toEqual([]);expect(dashboard.editRoomPhotos.map(file=>file.name)).toEqual(['photo-1.png','photo-2.png']);
    expect(dashboard.editingRoom()?.image_urls).toEqual(['/uploads/new-0.webp']);expect(dashboard.roomEditorError()).toContain('remaining photo changes are kept');
    save();http.expectNone('http://localhost:5000/api/images/room/10');
    for(let i=1;i<3;i++){const upload=http.expectOne('http://localhost:5000/api/images');expect((upload.request.body.get('image') as File).name).toBe('photo-'+i+'.png');upload.flush({file_url:'/uploads/new-'+i+'.webp'});}
    expect(dashboard.editingRoom()).toBeNull();expect(dashboard.rooms()[0].image_urls).toEqual(['/uploads/new-0.webp','/uploads/new-1.webp','/uploads/new-2.webp']);
    for(const request of http.match(()=>true))request.flush([]);
  });
});
