import { accountRole } from './account-role';
import type { User } from './models';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { AccountDetailsComponent } from './components/dashboard/users/account-details/account-details.component';

describe('Manager account identification', () => {
  const owner:User={id:1,full_name:'Property user',email:'user@example.test',role:'owner',owner_verification_status:'approved'};
  afterEach(()=>TestBed.resetTestingModule());
  it('uses the server classification or existing application type, never changing authorization', () => {
    expect(accountRole(owner)).toBe('owner');
    expect(accountRole({...owner,account_type:'manager'})).toBe('manager');
    expect(accountRole({...owner,onboarding_profile:{applicantType:'manager'}})).toBe('manager');
    expect(accountRole({...owner,role:'tenant',account_type:'manager'})).toBe('tenant');
    expect(owner.role).toBe('owner');
  });
  it('renders manager identity in account details and updates correctly when viewing the owner next', async () => {
    TestBed.configureTestingModule({providers:[provideHttpClient(),provideHttpClientTesting()]});
    const fixture=TestBed.createComponent(AccountDetailsComponent);
    fixture.componentRef.setInput('record',{...owner,account_type:'manager',business_documents:[]});
    await fixture.whenStable();
    expect(fixture.nativeElement.querySelector('.role-pill').textContent.trim()).toBe('Manager');
    expect(fixture.nativeElement.querySelector('.account-role-field dd').textContent).toBe('Manager');
    expect(fixture.nativeElement.querySelector('.account-review').dataset.role).toBe('manager');
    fixture.componentRef.setInput('record',{...owner,business_documents:[]}); await fixture.whenStable();
    expect(fixture.nativeElement.querySelector('.role-pill').textContent.trim()).toBe('Owner');
    fixture.destroy();
  });
});
