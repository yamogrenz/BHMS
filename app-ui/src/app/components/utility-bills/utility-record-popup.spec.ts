import {TestBed} from '@angular/core/testing';
import {provideHttpClient} from '@angular/common/http';
import {HttpTestingController,provideHttpClientTesting} from '@angular/common/http/testing';
import {UtilityBillsComponent} from './utility-bills.component';
const api='http://localhost:5000/api/payments/utilities';
const charge={id:1,bill_id:3,booking_id:2,tenant_name:'Maria',tenant_id:2,room_number:'101',boarding_house_name:'House',billing_month:'2026-10',tenant_count:2,amount:'250.00',electricity_cents:15000,water_cents:10000,room_electricity_cents:30000,room_water_cents:20000,payment_status:'unpaid'};
describe('Owner utility bill popup',()=>{
 let fixture:ReturnType<typeof TestBed.createComponent<UtilityBillsComponent>>,http:HttpTestingController;
 beforeEach(()=>{TestBed.configureTestingModule({providers:[provideHttpClient(),provideHttpClientTesting()]});http=TestBed.inject(HttpTestingController);fixture=TestBed.createComponent(UtilityBillsComponent);fixture.componentRef.setInput('user',{id:7,role:'owner',full_name:'Owner',email:'owner@example.test'});fixture.componentRef.setInput('token','test');fixture.componentRef.setInput('workspace',true);fixture.detectChanges();http.expectOne(api).flush([charge,{...charge,id:2,tenant_id:3,tenant_name:'Alex'}]);fixture.detectChanges();});
 afterEach(()=>{fixture.destroy();http.verify();});
 it('opens the full bill in a popup, keeps outside clicks harmless and closes explicitly without writes',()=>{
  const root=fixture.nativeElement as HTMLElement;
  expect(root.querySelector('details.utility-bill')).toBeNull();expect(root.querySelector('.utility-person')).toBeNull();
  root.querySelector<HTMLButtonElement>('.utility-bill-trigger')!.click();fixture.detectChanges();
  expect(root.querySelector('.utility-record-card')?.getAttribute('role')).toBe('dialog');expect(root.querySelectorAll('.utility-record-card .utility-person')).toHaveLength(2);
  expect(root.querySelector('.utility-record-total')?.textContent).toContain('500.00');
  root.querySelector<HTMLElement>('.utility-record-overlay')!.click();fixture.detectChanges();expect(root.querySelector('.utility-record-card')).not.toBeNull();
  root.querySelector<HTMLButtonElement>('.utility-record-close')!.click();fixture.detectChanges();expect(root.querySelector('.utility-record-card')).toBeNull();http.expectNone(request=>request.method!=='GET');
 });
 it('clears the popup when account credentials change',()=>{fixture.componentInstance.openBill(charge);fixture.detectChanges();expect(fixture.componentInstance.selectedBill()).toBeDefined();fixture.componentRef.setInput('token','replacement');fixture.detectChanges();http.expectOne(api).flush([]);expect(fixture.componentInstance.selectedBillId()).toBeNull();expect(fixture.componentInstance.selectedPayment()).toBeNull();});
 it('does not open an owner bill popup for a tenant',()=>{fixture.componentRef.setInput('user',{id:2,role:'tenant',full_name:'Tenant',email:'tenant@example.test'});fixture.detectChanges();http.expectOne(api).flush([charge]);fixture.componentInstance.openBill(charge);expect(fixture.componentInstance.selectedBillId()).toBeNull();});
});
