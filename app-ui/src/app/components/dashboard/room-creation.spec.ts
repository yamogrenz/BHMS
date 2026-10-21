import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { DashboardComponent } from './dashboard.component';
import { MessagingService } from '../../services/messaging.service';

describe('Owner room creation',() => {
  let dashboard:DashboardComponent,http:HttpTestingController;
  const property = { id:1,name:'House',barangay:'Estancia',municipality:'Kalibo',province:'Aklan',status:'approved' };
  const room = { id:10,boarding_house_id:1,boarding_house_name:'House',room_number:'101',room_type:'single',monthly_rate:1500,capacity:2,status:'available' };
  beforeEach(() => {
    TestBed.configureTestingModule({ providers:[provideHttpClient(),provideHttpClientTesting(),{ provide:Router,useValue:{ navigate:vi.fn() } },{ provide:ActivatedRoute,useValue:{} },{ provide:MessagingService,useValue:{ unreadCount:signal(0),conversations:signal([]),inboxError:signal('') } }] });
    dashboard = TestBed.runInInjectionContext(() => new DashboardComponent()); dashboard.user = { id:7,role:'owner',full_name:'Owner',email:'owner@example.com' }; dashboard.token = 'test-token'; http = TestBed.inject(HttpTestingController);
    dashboard.properties.set([property]); dashboard.rooms.set([room]); dashboard.roomForm = { boardingHouseId:'1',roomNumber:'102',roomType:'single',description:'Room details',monthlyRate:'1500',capacity:'2' }; dashboard.openAddRoom();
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
    for (const override of [{ boardingHouseId:'9' },{ roomNumber:' ' },{ roomNumber:'x'.repeat(51) },{ monthlyRate:'' },{ monthlyRate:'-1' },{ capacity:'1.5' },{ capacity:'0' }]) {
      const previous = { ...dashboard.roomForm }; Object.assign(dashboard.roomForm,override); dashboard.addRoom(); expect(dashboard.roomCreationError()).not.toBe(''); dashboard.roomForm = previous;
    }
    expect(http.match(() => true)).toHaveLength(0);
  });
  it('does not expose unexpected database errors in the form',() => {
    dashboard.addRoom(); http.expectOne('http://localhost:5000/api/rooms').flush({ message:'Internal SQL error' },{ status:500,statusText:'Server error' }); expect(dashboard.roomCreationError()).toBe('Could not add the room. Please try again.');
  });
});
