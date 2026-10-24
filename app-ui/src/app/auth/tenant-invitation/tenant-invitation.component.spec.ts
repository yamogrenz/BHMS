import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { AuthSessionService } from '../../services/auth-session.service';
import { TenantInvitationComponent } from './tenant-invitation.component';
describe('Tenant invitation registration',()=>{
  const token='A'.repeat(43),navigate=vi.fn(),startSession=vi.fn();
  const invite={email:'invited@example.com',expires_at:'2099-01-01',leases:[{id:31,room_number:'Room 101',boarding_house_name:'Sunset House',start_date:'2026-10-01',end_date:null,monthly_rate:1500,property_rules:'No smoking.'}]};
  beforeEach(()=>{navigate.mockReset();startSession.mockReset();TestBed.configureTestingModule({imports:[TenantInvitationComponent],providers:[provideHttpClient(),provideHttpClientTesting(),{provide:Router,useValue:{navigate}},{provide:ActivatedRoute,useValue:{snapshot:{fragment:'invitation='+token}}},{provide:AuthSessionService,useValue:{startSession}}]});});
  afterEach(()=>TestBed.inject(HttpTestingController).verify());
  function create(){const fixture=TestBed.createComponent(TenantInvitationComponent),http=TestBed.inject(HttpTestingController);http.expectOne('http://localhost:5000/api/auth/tenant-invitations/preview').flush(invite);fixture.detectChanges();return{fixture,http,component:fixture.componentInstance};}
  it('prefills a read-only email and shows the lease details and rules for review',()=>{const {fixture}=create(),root=fixture.nativeElement as HTMLElement;expect(root.querySelector<HTMLInputElement>('[name="email"]')?.value).toBe(invite.email);expect(root.querySelector<HTMLInputElement>('[name="email"]')?.readOnly).toBe(true);expect(root.textContent).toContain('Sunset House');expect(root.textContent).toContain('No smoking.');expect(root.textContent).toContain('Room 101');expect(startSession).not.toHaveBeenCalled();});
  it('requires name, phone, password and agreement acceptance before claiming',()=>{const {component,http}=create();component.submit();expect(http.match(()=>true)).toHaveLength(0);expect(component.error()).toContain('Complete');});
  it('labels rooms clearly without duplicating existing room prefixes',()=>{
    const {component}=create();
    expect(component.roomLabel('105')).toBe('Room 105');
    expect(component.roomLabel('Room 101')).toBe('Room 101');
    expect(component.roomLabel('Bedspace r7')).toBe('Bedspace r7');
  });
  it('toggles password visibility without submitting or changing its value',async()=>{
    const {fixture,component,http}=create();
    await fixture.whenStable();
    const root=fixture.nativeElement as HTMLElement,button=root.querySelector<HTMLButtonElement>('.password-toggle')!,input=root.querySelector<HTMLInputElement>('[name="password"]')!;
    input.value='private-password';input.dispatchEvent(new Event('input',{bubbles:true}));await fixture.whenStable();
    expect(input.type).toBe('password');expect(button.type).toBe('button');
    button.click();await fixture.whenStable();expect(input.type).toBe('text');expect(button.getAttribute('aria-label')).toBe('Hide password');expect(button.getAttribute('aria-pressed')).toBe('true');
    button.click();await fixture.whenStable();expect(input.type).toBe('password');expect(component.password).toBe('private-password');expect(http.match(()=>true)).toHaveLength(0);
  });
  it('claims once using only the secure token and reviewed lease IDs, then opens the linked tenant leases',()=>{
    const {component,http}=create();component.fullName='Maria Santos';component.phoneNumber='09171234567';component.password='new-password';component.termsAccepted=true;component.submit();component.submit();
    const request=http.expectOne('http://localhost:5000/api/auth/tenant-invitations/claim');expect(request.request.body).toEqual({token,fullName:'Maria Santos',phoneNumber:'09171234567',password:'new-password',termsAccepted:true,leaseIds:[31]});const user={id:2,role:'tenant',email:invite.email};request.flush({user,accessToken:'tenant-token'});expect(startSession).toHaveBeenCalledWith(user,'tenant-token');expect(navigate).toHaveBeenCalledWith(['/dashboard'],{queryParams:{tab:'leases'},replaceUrl:true});expect(component.password).toBe('');
  });
  it('keeps errors actionable without creating a session or losing the entered details',()=>{const {component,http}=create();component.fullName='Maria';component.phoneNumber='09171234567';component.password='new-password';component.termsAccepted=true;component.submit();http.expectOne('http://localhost:5000/api/auth/tenant-invitations/claim').flush({message:'Reload the invitation.'},{status:409,statusText:'Conflict'});expect(component.error()).toBe('Reload the invitation.');expect(component.saving()).toBe(false);expect(component.fullName).toBe('Maria');expect(startSession).not.toHaveBeenCalled();});
  it('shows invalid or expired invitations without an account form',()=>{const fixture=TestBed.createComponent(TenantInvitationComponent),http=TestBed.inject(HttpTestingController);http.expectOne('http://localhost:5000/api/auth/tenant-invitations/preview').flush({message:'Expired. Ask your owner to resend.'},{status:410,statusText:'Gone'});fixture.detectChanges();expect(fixture.nativeElement.querySelector('form')).toBeNull();expect(fixture.nativeElement.textContent).toContain('resend');expect(startSession).not.toHaveBeenCalled();});
});
