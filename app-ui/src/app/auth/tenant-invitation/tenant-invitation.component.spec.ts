import { PRIVACY_NOTICE_VERSION, TERMS_OF_USE_VERSION } from '../../services/legal-policy';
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
  function create(value=invite){const fixture=TestBed.createComponent(TenantInvitationComponent),http=TestBed.inject(HttpTestingController);http.expectOne('http://localhost:5000/api/auth/tenant-invitations/preview').flush(value);fixture.detectChanges();return{fixture,http,component:fixture.componentInstance};}
  it('shows reserved room photos and opens the selected one without losing the account draft',async()=>{
    const show=Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype,'showModal'),close=Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype,'close');
    Object.defineProperty(HTMLDialogElement.prototype,'showModal',{configurable:true,value:function(this:HTMLDialogElement){this.setAttribute('open','');}});
    Object.defineProperty(HTMLDialogElement.prototype,'close',{configurable:true,value:function(this:HTMLDialogElement){this.removeAttribute('open');}});
    try{
      const photos=['https://images.example.test/room-first.jpg','https://images.example.test/room-second.jpg'];
      const {fixture,component}=create({...invite,leases:invite.leases.map(lease=>({...lease,room_image_urls:photos}))});
      component.fullName='Retained draft';await fixture.whenStable();const root=fixture.nativeElement as HTMLElement;
      expect(root.querySelector('.room-photo-stage img')?.getAttribute('src')).toBe(photos[0]);
      root.querySelector<HTMLButtonElement>('.room-photo-stage .photo-next')!.click();await fixture.whenStable();
      root.querySelector<HTMLButtonElement>('.photo-open')!.click();await fixture.whenStable();
      expect(root.querySelector('.room-photo-viewer[open]')).not.toBeNull();expect(root.querySelector('.photo-viewer-stage img')?.getAttribute('src')).toBe(photos[1]);
      root.querySelector<HTMLButtonElement>('.photo-viewer-close')!.click();await fixture.whenStable();expect(root.querySelector('.room-photo-viewer')).toBeNull();expect(component.fullName).toBe('Retained draft');expect(startSession).not.toHaveBeenCalled();
    }finally{if(show)Object.defineProperty(HTMLDialogElement.prototype,'showModal',show);else Reflect.deleteProperty(HTMLDialogElement.prototype,'showModal');if(close)Object.defineProperty(HTMLDialogElement.prototype,'close',close);else Reflect.deleteProperty(HTMLDialogElement.prototype,'close');}
  });
  it('handles rooms without uploaded photos without hiding the lease information',()=>{
    const {fixture}=create();expect(fixture.nativeElement.textContent).toContain('No room photos available.');expect(fixture.nativeElement.querySelector('app-room-photos')).toBeNull();expect(fixture.nativeElement.textContent).toContain('Sunset House');
  });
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
    const {component,http}=create();component.fullName='Maria Santos';component.phoneNumber='09171234567';component.password='new-unique-password';component.termsAccepted=true;component.privacyAcknowledged=component.platformTermsAccepted=true;component.submit();component.submit();
    const request=http.expectOne('http://localhost:5000/api/auth/tenant-invitations/claim');expect(request.request.body).toEqual({token,fullName:'Maria Santos',phoneNumber:'09171234567',password:'new-unique-password',termsAccepted:true,leaseIds:[31],legal:{privacyAcknowledged:true,privacyNoticeVersion:PRIVACY_NOTICE_VERSION,termsAccepted:true,termsVersion:TERMS_OF_USE_VERSION}});const user={id:2,role:'tenant',email:invite.email};request.flush({user,accessToken:'tenant-token'});expect(startSession).toHaveBeenCalledWith(user,'tenant-token');expect(component.claimed()).toBe(true);expect(navigate).not.toHaveBeenCalled();component.finishPhotoSetup();expect(navigate).toHaveBeenCalledWith(['/dashboard'],{queryParams:{tab:'leases'},replaceUrl:true});expect(component.password).toBe('');
  });
  it('keeps errors actionable without creating a session or losing the entered details',()=>{const {component,http}=create();component.fullName='Maria';component.phoneNumber='09171234567';component.password='new-unique-password';component.termsAccepted=true;component.privacyAcknowledged=component.platformTermsAccepted=true;component.submit();http.expectOne('http://localhost:5000/api/auth/tenant-invitations/claim').flush({message:'Reload the invitation.'},{status:409,statusText:'Conflict'});expect(component.error()).toBe('Reload the invitation.');expect(component.saving()).toBe(false);expect(component.fullName).toBe('Maria');expect(startSession).not.toHaveBeenCalled();});
  it('shows invalid or expired invitations without an account form',()=>{const fixture=TestBed.createComponent(TenantInvitationComponent),http=TestBed.inject(HttpTestingController);http.expectOne('http://localhost:5000/api/auth/tenant-invitations/preview').flush({message:'Expired. Ask your owner to resend.'},{status:410,statusText:'Gone'});fixture.detectChanges();expect(fixture.nativeElement.querySelector('form')).toBeNull();expect(fixture.nativeElement.textContent).toContain('resend');expect(startSession).not.toHaveBeenCalled();});
});
