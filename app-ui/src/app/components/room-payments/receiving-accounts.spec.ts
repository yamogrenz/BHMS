import {provideHttpClient} from '@angular/common/http';
import {provideHttpClientTesting,HttpTestingController} from '@angular/common/http/testing';
import {TestBed} from '@angular/core/testing';
import {RoomPaymentsComponent} from './room-payments.component';
import {ReceivingInstructionsComponent} from '../shared/receiving-instructions/receiving-instructions.component';
import {receivingMethods} from '../../services/receiving-accounts';
describe('Property receiving accounts',()=>{
 const bank={bank_name:'Test Bank',bank_account_name:'Test Owner',bank_account_number:'001234567890',cash_enabled:false,preferred_payment_method:'bank_transfer'};
 let panel:RoomPaymentsComponent;let http:HttpTestingController;
 beforeEach(()=>{TestBed.configureTestingModule({providers:[provideHttpClient(),provideHttpClientTesting()]});panel=TestBed.runInInjectionContext(()=>new RoomPaymentsComponent());panel.user={id:7,role:'owner',email:'owner@example.test',full_name:'Owner'};panel.token='test';http=TestBed.inject(HttpTestingController);});
 afterEach(()=>{panel.ngOnDestroy();http.verify();vi.unstubAllGlobals();});
 it('saves a bank-only account after confirmation and preserves leading zeros',()=>{
  panel.openSettings();http.expectOne(r=>r.url.endsWith('/settings')).flush([{id:1,name:'Property'}]);panel.bankName=bank.bank_name;panel.bankAccountName=bank.bank_account_name;panel.bankAccountNumber='0012 3456 7890';panel.cashEnabled=false;panel.preferredMethod='bank_transfer';panel.requestSettingsSave();expect(panel.confirming()).toBe(true);http.expectNone(r=>r.method==='PUT');panel.saveSettings();expect(panel.verifyingReceiving()).toBe(true);http.expectNone(r=>r.method==='PUT');panel.verifiedReceiving('verified-grant');const req=http.expectOne(r=>r.method==='PUT');expect(req.request.body).toMatchObject({bankAccountNumber:'001234567890',preferredMethod:'bank_transfer',cashEnabled:false,accountName:'',accountNumber:''});req.flush({id:1,name:'Property',...bank});expect(panel.mode()).toBeNull();
 });
 it('protects edited bank fields on close and rejects an incomplete destination',()=>{
  panel.openSettings();http.expectOne(r=>r.url.endsWith('/settings')).flush([{id:1,name:'Property',...bank}]);panel.bankAccountNumber='';panel.requestSettingsSave();expect(panel.confirming()).toBe(false);expect(panel.error()).toContain('Complete the bank');panel.close();expect(panel.discarding()).toBe(true);panel.keepEditing();expect(panel.mode()).toBe('settings');http.expectNone(r=>r.method==='PUT');
 });
 it('defaults tenant rent to the configured bank and rejects a forged unavailable method',()=>{
  panel.user={...panel.user,role:'tenant'};panel.openPay();http.expectOne(r=>r.url.endsWith('/options')).flush([{booking_id:11,booking_reference:'BK-TEST',room_number:'101',boarding_house_name:'Property',monthly_rate:'1000.00',start_month:'2026-01',...bank}]);expect(panel.paymentMethod).toBe('bank_transfer');expect(panel.availableMethods()).toEqual(['bank_transfer']);panel.paymentMethod='gcash';panel.requestSubmit();expect(panel.error()).toBe('Choose how you paid.');http.expectNone(r=>r.method==='POST');
 });
 it('copies the full bank number and keeps missing methods out of the tenant choices',async()=>{
  const writeText=vi.fn().mockResolvedValue(undefined);vi.stubGlobal('navigator',{clipboard:{writeText}});const fixture=TestBed.createComponent(ReceivingInstructionsComponent);fixture.componentRef.setInput('account',bank);fixture.componentRef.setInput('method','bank_transfer');fixture.detectChanges();const button=fixture.nativeElement.querySelector('[aria-label="Copy bank account number"]') as HTMLButtonElement;button.click();await fixture.whenStable();fixture.detectChanges();expect(writeText).toHaveBeenCalledWith('001234567890');expect(button.textContent).toContain('Copied');expect(receivingMethods(bank)).toEqual(['bank_transfer']);fixture.destroy();
 });
});
