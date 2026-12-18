import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter, Router } from '@angular/router';
import { of } from 'rxjs';
import { ManagerInvitationComponent } from './manager-invitation.component';
import { PropertyTeamComponent } from '../../components/property-team/property-team.component';
import { AuthSessionService } from '../../services/auth-session.service';

describe('Manager invitation recipient flow', () => {
  const token = 'b'.repeat(43), api = 'http://localhost:5000/api/property-team/invitations/';
  const invite = { id: '11111111-1111-4111-8111-111111111111', email: 'manager@example.test', property_id: 8,
    name: 'River House', owner_name: 'Property Owner', permissions: ['rooms', 'messages'], expires_at: '2026-12-01T00:00:00Z', access_expires_at: null };
  let current: any, pending: boolean, logout: ReturnType<typeof vi.fn>, navigateByUrl: ReturnType<typeof vi.fn<Router['navigateByUrl']>>;
  let fixture: any;
  beforeEach(() => {
    current = null; pending = false; sessionStorage.clear(); history.replaceState({}, '', '/');
    logout = vi.fn(async () => { current = null; }); navigateByUrl = vi.fn<Router['navigateByUrl']>().mockResolvedValue(true);
  });
  afterEach(() => { fixture?.destroy(); fixture = null; TestBed.inject(HttpTestingController).verify(); TestBed.resetTestingModule(); sessionStorage.clear(); history.replaceState({}, '', '/'); });
  function setup(component = ManagerInvitationComponent as any, fragment: string | null = 'invitation=' + token) {
    configure(component, fragment);
    return createFixture(component);
  }
  function configure(component: any, fragment: string | null) {
    const queryParamMap = convertToParamMap({});
    TestBed.configureTestingModule({ imports: [component], providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting(),
      { provide: ActivatedRoute, useValue: { snapshot: { fragment, queryParamMap }, queryParamMap: of(queryParamMap) } },
      { provide: AuthSessionService, useValue: { user: () => current, token: () => 'session-fixture', isAuthenticated: () => !!current, ownerOnboarding: () => pending, logout } },
    ] });
    if (component === PropertyTeamComponent) TestBed.overrideComponent(PropertyTeamComponent, { set: { template: '' } });
  }
  function createFixture(component: any) {
    const router = TestBed.inject(Router); vi.spyOn(router, 'navigateByUrl').mockImplementation(navigateByUrl);
    fixture = TestBed.createComponent(component); fixture.detectChanges();
    return { c: fixture.componentInstance as ManagerInvitationComponent, http: TestBed.inject(HttpTestingController) };
  }
  function preview(http: HttpTestingController) { const req = http.expectOne(api + 'preview'); expect(req.request.body.token).toBe(token); req.flush(invite); fixture.detectChanges(); }
  it('shows manager signup directly for guests, with no owner invitation controls', () => {
    const { http } = setup(); preview(http);
    const link = fixture.nativeElement.querySelector('a.primary');
    expect(link.textContent).toContain('Create manager account'); expect(link.getAttribute('href')).toBe('/auth/signup#invitation=' + token);
    expect(fixture.nativeElement.textContent).not.toContain('Invite manager'); expect(fixture.nativeElement.textContent).toContain('River House');
  });
  it('shows a recipient page even when the inviting owner is still signed in', async () => {
    current = { email: 'owner@example.test', role: 'owner' };
    const { c, http } = setup(); preview(http);
    expect(fixture.nativeElement.textContent).toContain('Switch to the invited account'); expect(fixture.nativeElement.textContent).not.toContain('Invite manager');
    expect(logout).not.toHaveBeenCalled(); await c.continueInvitation(); http.expectNone(api + 'accept');
    await c.switchAccount(true); expect(logout).toHaveBeenCalledExactlyOnceWith('/auth/signup#invitation=' + token); expect(navigateByUrl).not.toHaveBeenCalled();
  });
  it('does not proceed if switching accounts fails to revoke the old session', async () => {
    current = { email: 'owner@example.test', role: 'owner' }; logout.mockRejectedValueOnce(new Error('Could not sign out.'));
    const { c, http } = setup(); preview(http); await c.switchAccount(true);
    expect(c.error()).toContain('Could not sign out'); expect(navigateByUrl).not.toHaveBeenCalled();
  });
  it('prepares an existing verified-email draft before opening manager verification', async () => {
    current = { email: invite.email, role: 'owner', email_verified_at: '2026-11-01', owner_application_status: 'draft' }; pending = true;
    const { c, http } = setup(); preview(http); const result = c.continueInvitation();
    const req = http.expectOne(api + 'prepare'); expect(req.request.body.token).toBe(token); expect(req.request.headers.get('Authorization')).toBe('Bearer session-fixture'); req.flush({ message: 'Continue verification' }); await result;
    expect(navigateByUrl).toHaveBeenCalledWith('/owner-onboarding'); http.expectNone(api + 'accept');
  });
  it.each([
    [{ account_type: 'manager', email_verified_at: '2026-11-01', owner_application_status: 'draft' }, 'Complete manager verification'],
    [{ account_type: 'manager', email_verified_at: '2026-11-01', owner_application_status: 'pending' }, 'Verification in review'],
    [{ account_type: 'manager', email_verified_at: '2026-11-01', owner_application_status: 'rejected' }, 'Review your verification decision'],
    [{ account_type: 'manager', owner_application_status: 'draft' }, 'Verify your email'],
  ])('opens the next verification step without preparing again (%j)', async (status, title) => {
    current = { email: invite.email, role: 'owner', ...status };
    pending = true;
    const { c, http } = setup();
    preview(http);
    expect(fixture.nativeElement.querySelector('.decision-copy h2').textContent).toBe(title);
    expect(fixture.nativeElement.querySelectorAll('.decision-actions > *')).toHaveLength(1);
    await c.continueInvitation();
    http.expectNone(api + 'prepare');
    http.expectNone(api + 'accept');
    expect(navigateByUrl).toHaveBeenCalledExactlyOnceWith('/owner-onboarding');
    expect(sessionStorage.getItem('kalirent_manager_invitation')).toBe(token);
  });
  it('confirms acceptance and links to the invited property only after server confirmation', async () => {
    current = { email: invite.email.toUpperCase(), role: 'owner', email_verified_at: '2026-11-01' };
    const { c, http } = setup();
    preview(http);
    const accept: HTMLButtonElement = fixture.nativeElement.querySelector('button.primary');
    expect(accept.textContent?.trim()).toBe('Accept invitation');
    http.expectNone(api + 'accept');

    const result = c.continueInvitation();
    const req = http.expectOne(api + 'accept');
    expect(req.request.body).toEqual({ token });
    await c.continueInvitation();
    http.expectNone(api + 'accept');
    expect(c.acceptedPropertyId()).toBeNull();

    req.flush({ propertyId: 8 });
    await result;
    fixture.detectChanges();
    expect(sessionStorage.getItem('kalirent_manager_invitation')).toBeNull();
    expect(fixture.nativeElement.querySelector('.decision-copy h2').textContent).toBe('Invitation accepted');
    expect(fixture.nativeElement.querySelector('.decision-copy p').textContent).toContain('River House');
    expect(fixture.nativeElement.querySelector('a.primary').getAttribute('href')).toBe('/property-team?property=8');
    expect(fixture.nativeElement.querySelector('button.primary')).toBeNull();
  });
  it('keeps the invitation available when the server rejects acceptance', async () => {
    current = { email: invite.email, role: 'owner', email_verified_at: '2026-11-01' };
    const { c, http } = setup();
    preview(http);
    const result = c.continueInvitation();
    http.expectOne(api + 'accept').flush({ message: 'Invitation revoked.' }, { status: 409, statusText: 'Conflict' });
    await result;
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[role=alert]').textContent).toContain('Invitation revoked');
    expect(fixture.nativeElement.querySelector('button.primary').disabled).toBe(false);
    expect(fixture.nativeElement.querySelector('a.primary')).toBeNull();
    expect(sessionStorage.getItem('kalirent_manager_invitation')).toBe(token);
  });
  it('blocks a tenant account from preparing or accepting manager access', async () => {
    current = { email: invite.email, role: 'tenant' }; const { c, http } = setup(); preview(http);
    await c.continueInvitation(); http.expectNone(api + 'accept'); http.expectNone(api + 'prepare'); expect(fixture.nativeElement.textContent).toContain('Manager account required');
  });
  it.each([
    ['Back to dashboard', '/dashboard'],
    ['Contact KALIrent Support', '/dashboard?tab=support'],
  ])('lets a tenant choose %s after reading how to get a new invitation', (label, destination) => {
    current = { email: invite.email, role: 'tenant' };
    const { http } = setup();
    preview(http);
    const note: HTMLElement = fixture.nativeElement.querySelector('.account-note');
    expect(note.textContent).toContain('a different email address you control');
    expect(note.textContent).toContain('signed authorization');
    expect(sessionStorage.getItem('kalirent_manager_invitation')).toBe(token);

    const action = Array.from(note.querySelectorAll('button')).find(button => button.textContent?.trim() === label);
    expect(action).toBeDefined();
    action!.click();

    expect(navigateByUrl).toHaveBeenCalledExactlyOnceWith(destination, { replaceUrl: true });
    expect(sessionStorage.getItem('kalirent_manager_invitation')).toBeNull();
    expect(logout).not.toHaveBeenCalled();
  });
  it('keeps expired or revoked links blocked without showing signup', () => {
    const { c, http } = setup(); http.expectOne(api + 'preview').flush({ message: 'Invitation expired or revoked.' }, { status: 409, statusText: 'Conflict' }); fixture.detectChanges();
    expect(c.invitation()).toBeNull(); expect(fixture.nativeElement.querySelector('a.primary')).toBeNull(); expect(fixture.nativeElement.textContent).toContain('expired or revoked');
  });
  it('restores invitation context after refresh without exposing it in the address bar', () => {
    sessionStorage.setItem('kalirent_manager_invitation', token); const { http } = setup(ManagerInvitationComponent, null); preview(http); expect(location.hash).toBe('');
  });
  it('rejects malformed links instead of falling back to a different saved invitation', () => {
    sessionStorage.setItem('kalirent_manager_invitation', token); const { c, http } = setup(ManagerInvitationComponent, 'invitation=bad');
    http.expectNone(api + 'preview'); expect(c.error()).toContain('invalid');
  });
  it('redirects old email links before loading any owner workspace data', async () => {
    current = { email: 'owner@example.test', role: 'owner' };
    history.replaceState({}, '', '/property-team#invitation=' + token);
    configure(PropertyTeamComponent, 'invitation=' + token);
    await TestBed.compileComponents();
    const { http } = createFixture(PropertyTeamComponent); await fixture.whenStable();
    expect(navigateByUrl).toHaveBeenCalledWith('/manager-invitation#invitation=' + token, { replaceUrl: true });
    http.expectNone('http://localhost:5000/api/property-team/properties'); http.expectNone('http://localhost:5000/api/property-team/capabilities');
  });
});
