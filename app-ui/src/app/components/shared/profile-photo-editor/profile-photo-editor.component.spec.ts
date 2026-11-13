import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ProfilePhotoEditorComponent } from './profile-photo-editor.component';
import { AuthSessionService } from '../../../services/auth-session.service';
describe('Profile photo editor',()=>{
  let http:HttpTestingController;
  beforeEach(()=>{TestBed.configureTestingModule({imports:[ProfilePhotoEditorComponent],providers:[provideHttpClient(),provideHttpClientTesting(),{provide:AuthSessionService,useValue:{token:()=> 'access-token',ownerOnboarding:()=>false}}]});http=TestBed.inject(HttpTestingController);vi.stubGlobal('URL',class extends URL {static override createObjectURL=vi.fn(()=> 'blob:profile-preview');static override revokeObjectURL=vi.fn();});});
  afterEach(()=>{http.verify();TestBed.resetTestingModule();vi.unstubAllGlobals();});
  function create(){const fixture=TestBed.createComponent(ProfilePhotoEditorComponent);fixture.detectChanges();return {fixture,component:fixture.componentInstance};}
  function select(component:ProfilePhotoEditorComponent,file=new File(['photo'],'photo.png',{type:'image/png'})){component.select({target:{files:[file],value:'photo.png'}} as unknown as Event);}
  it('previews a selected photo, removes it and revokes its object URL',()=>{const {fixture,component}=create();select(component);expect(component.preview()).toBe('blob:profile-preview');component.clear();expect(component.preview()).toBe('');expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:profile-preview');fixture.destroy();});
  it('rejects unsupported and oversized files before upload',()=>{const {component}=create();for(const file of [new File(['svg'],'image.svg',{type:'image/svg+xml'}),Object.defineProperty(new File(['photo'], 'large.png', {type:'image/png'}), 'size', {value:100 * 1024 * 1024 + 1})]){select(component,file);expect(component.error()).toMatch(/valid|100 MB/);expect(component.preview()).toBe('');component.save();}http.expectNone(()=>true);});
  it('uses only the restricted setup token after registration',()=>{const {component}=create();component.setupToken='registration-token';select(component);const saved=vi.fn();component.saved.subscribe(saved);component.save();component.save();const request=http.expectOne('http://localhost:5000/api/auth/registration-photo');expect(request.request.headers.get('X-Profile-Setup-Token')).toBe('registration-token');expect(request.request.headers.has('Authorization')).toBe(false);expect(request.request.body.get('imageType')).toBeNull();request.flush({file_url:'/uploads/profile/new.webp'});expect(saved).toHaveBeenCalledWith('/uploads/profile/new.webp');expect(component.busy()).toBe(false);});
  it('uploads an existing account photo with its access token',()=>{const {component}=create();select(component);component.save();const request=http.expectOne('http://localhost:5000/api/images');expect(request.request.headers.get('Authorization')).toBe('Bearer access-token');expect(request.request.body.get('imageType')).toBe('profile');request.flush({file_url:'/uploads/profile/new.webp'});});
  it('retains the selection after a failed upload for retry or skipping',()=>{const {component}=create();select(component);component.save();http.expectOne('http://localhost:5000/api/images').flush({message:'Try another photo.'},{status:400,statusText:'Bad Request'});expect(component.busy()).toBe(false);expect(component.error()).toBe('Try another photo.');expect(component.preview()).toBeTruthy();});
  it('allows skipping without an upload request',()=>{const {fixture,component}=create();fixture.componentRef.setInput('optional',true);fixture.detectChanges();const cancelled=vi.fn();component.cancelled.subscribe(cancelled);[...fixture.nativeElement.querySelectorAll('button')].find((button:any)=>button.textContent.includes('Skip for now')).click();expect(cancelled).toHaveBeenCalled();http.expectNone(()=>true);});

  it('shows a changed saved photo after the previous URL failed',()=>{
    const {fixture,component}=create();
    fixture.componentRef.setInput('currentPhoto','/uploads/profile/old.webp');fixture.detectChanges();
    const old=component.photo();component.photoFailed(old);fixture.detectChanges();
    expect(component.photo()).toBe('');expect(component.savedPhotoFailed()).toBe(true);
    fixture.componentRef.setInput('currentPhoto','/uploads/profile/new.webp');fixture.detectChanges();
    expect(component.photo()).toContain('/uploads/profile/new.webp');
    expect(component.savedPhotoFailed()).toBe(false);
    expect(fixture.nativeElement.querySelector('.photo-preview img').getAttribute('src')).toContain('/uploads/profile/new.webp');
    component.photoFailed(old);expect(component.photo()).toContain('/uploads/profile/new.webp');
    fixture.destroy();
  });
  it('retries a failed saved image with a fresh URL without changing the account photo',()=>{
    const {fixture,component}=create();
    fixture.componentRef.setInput('currentPhoto','/uploads/profile/saved.webp');fixture.detectChanges();
    component.photoFailed(component.photo());fixture.detectChanges();
    const retry=[...fixture.nativeElement.querySelectorAll('button')].find((b:any)=>b.textContent.includes('Retry photo')) as HTMLButtonElement;
    retry.click();fixture.detectChanges();
    expect(component.photo()).toContain('photoRetry=1');expect(component.savedPhotoFailed()).toBe(false);
    expect(component.currentPhoto).toBe('/uploads/profile/saved.webp');http.expectNone(()=>true);
    fixture.destroy();
  });
  it('a failed local selection does not hide the saved photo after removing the selection',()=>{
    const {fixture,component}=create();
    fixture.componentRef.setInput('currentPhoto','/uploads/profile/saved.webp');fixture.detectChanges();
    select(component);component.photoFailed(component.preview());
    expect(component.error()).toContain('previewed');component.clear();
    expect(component.photo()).toContain('/uploads/profile/saved.webp');fixture.destroy();
  });
});
