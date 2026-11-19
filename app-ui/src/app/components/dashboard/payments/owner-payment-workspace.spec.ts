import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { signal } from '@angular/core';
import { DashboardComponent } from '../dashboard.component';
import { MessagingService } from '../../../services/messaging.service';
import type { Payment } from './payment';
describe('Owner payment workspace',()=>{
 let dashboard:DashboardComponent;
 const record=(id:number,type:string,status:string,extra:Partial<Payment>={}):Payment=>({id,amount:500,payment_for:type,payment_status:status,tenant_name:'Maria',tenant_email:'maria@example.test',room_number:'101',boarding_house_name:'Cozy House',payment_method:'cash',rent_month:'2026-10',created_at:'2026-11-02T08:00:00Z',...extra});
 beforeEach(()=>{
  TestBed.configureTestingModule({providers:[provideHttpClient(),provideHttpClientTesting(),{provide:Router,useValue:{navigate:vi.fn()}},{provide:ActivatedRoute,useValue:{}},{provide:MessagingService,useValue:{unreadCount:signal(0),conversations:signal([]),loading: signal(false), inboxError: signal('')}}]});
  dashboard=TestBed.runInInjectionContext(()=>new DashboardComponent());dashboard.user={id:7,role:'owner',full_name:'Owner',email:'owner@example.test'};
  dashboard.payments.set([record(1,'rent','paid'),record(2,'utility','pending'),record(3,'deposit','failed'),record(4,'rent','pending',{tenant_name:'Alex',room_number:'102'}),record(5,'rent','paid',{gateway_livemode:false})]);
 });
 afterEach(()=>dashboard.ngOnDestroy());
 it('prioritizes pending receipts across rent and utilities and preserves other payment types',()=>{
  expect(dashboard.ownerHistoryPayments().slice(0,2).map(p=>p.id)).toEqual([2,4]);
  dashboard.ownerPaymentType='utility';expect(dashboard.ownerHistoryPayments().map(p=>p.id)).toEqual([2]);
  dashboard.ownerPaymentType='deposit';expect(dashboard.ownerHistoryPayments().map(p=>p.id)).toEqual([3]);dashboard.ownerPaymentType='other';expect(dashboard.ownerHistoryPayments()).toEqual([]);
 });
 it('uses billing month instead of submission month and searches tenant, room and reference',()=>{
  dashboard.paymentMonth='2026-10';expect(dashboard.filteredPayments()).toHaveLength(5);
  dashboard.paymentSearch='alex';expect(dashboard.filteredPayments().map(p=>p.id)).toEqual([4]);
  dashboard.paymentSearch='101';expect(dashboard.filteredPayments()).toHaveLength(4);
  dashboard.paymentMonth='2026-11';expect(dashboard.filteredPayments()).toHaveLength(0);
 });
 it('opens pending history from either tab without hiding utility receipts',()=>{
  dashboard.ownerPaymentView='bills';dashboard.ownerPaymentType='rent';dashboard.showPendingPayments();
  expect(dashboard.ownerPaymentView).toBe('history');expect(dashboard.ownerHistoryPayments().map(p=>p.id)).toEqual([2,4]);
  expect(dashboard.pendingPaymentCount()).toBe(2);
 });
 it('keeps summary totals independent of history type/status and excludes test money',()=>{
  dashboard.ownerPaymentType='utility';dashboard.paymentStatusFilter='failed';
  expect(dashboard.ownerHistoryPayments()).toHaveLength(0);expect(dashboard.paymentTotal('paid')).toBe(500);expect(dashboard.paymentTotal('pending')).toBe(1000);
 });
 it('clears search, type, status and scope together when resetting filters',()=>{
  dashboard.paymentSearch='alex';dashboard.paymentMonth='2026-10';dashboard.paymentStatusFilter='pending';dashboard.ownerPaymentType='rent';
  dashboard.resetFilters('payments');expect(dashboard.ownerHistoryPayments()).toHaveLength(5);expect(dashboard.paymentSearch).toBe('');expect(dashboard.paymentMonth).toBe('');
 });

 it('keeps the complete shared-receipt total when filtering one of its rooms or bill types',()=>{dashboard.payments.set([record(91,'rent','pending',{amount:1500,receipt_group_id:'group',room_number:'106'}),record(92,'utility','pending',{amount:500,receipt_group_id:'group',room_number:'101'})]);dashboard.paymentRoomFilter='101';dashboard.ownerPaymentType='utility';expect(dashboard.ownerHistoryPayments()).toHaveLength(1);expect(dashboard.ownerHistoryPayments()[0].amount).toBe(2000);expect(dashboard.ownerHistoryPayments()[0].id).toBe(91);expect(dashboard.payments()).toHaveLength(2);});
});
