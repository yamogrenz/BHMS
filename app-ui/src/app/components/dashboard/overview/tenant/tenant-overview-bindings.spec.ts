import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { DashboardComponent } from '../../dashboard.component';
import { MessagingService } from '../../../../services/messaging.service';
import type { MaintenanceRequest } from '../../maintenance/maintenance.component';

describe('Tenant overview dashboard bindings',()=>{
  const conversations=signal([{id:1,contact_role:'owner',unread_count:2},{id:2,contact_role:'tenant',unread_count:7}]);
  let dashboard:DashboardComponent,http:HttpTestingController;
  beforeEach(()=>{
    TestBed.configureTestingModule({providers:[provideHttpClient(),provideHttpClientTesting(),{provide:Router,useValue:{navigate:vi.fn()}},{provide:ActivatedRoute,useValue:{}},{provide:MessagingService,useValue:{conversations,unreadCount:signal(9),loading: signal(false), inboxError: signal('')}}]});
    dashboard=TestBed.runInInjectionContext(()=>new DashboardComponent());dashboard.user={id:2,role:'tenant',full_name:'Maria',email:'tenant@example.test'};dashboard.token='test-token';http=TestBed.inject(HttpTestingController);
  });
  afterEach(()=>{dashboard.ngOnDestroy();http.verify();});
  it('loads maintenance counts on overview and preserves updates from the maintenance tab',()=>{
    dashboard.load();const records=[{id:71,status:'in_progress',title:'Leak'}] as MaintenanceRequest[];
    for(const request of http.match(()=>true))request.flush(request.request.url.endsWith('/maintenance')?records:[]);
    expect(dashboard.maintenanceRequests()).toEqual(records);
    dashboard.onMaintenanceRecordsChanged([{...records[0],status:'resolved'}]);expect(dashboard.maintenanceRequests()[0].status).toBe('resolved');
  });
  it('counts unread owner messages independently from other conversations',()=>{
    expect(dashboard.tenantOwnerUnread()).toBe(2);conversations.update(rows=>rows.map(row=>row.contact_role==='owner'?{...row,unread_count:0}:row));expect(dashboard.tenantOwnerUnread()).toBe(0);
  });
});
