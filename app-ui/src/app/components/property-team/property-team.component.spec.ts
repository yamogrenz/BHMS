import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AuthSessionService } from '../../services/auth-session.service';
import { PropertyTeamComponent } from './property-team.component';

describe('Tenant property team page', () => {
  const api = 'http://localhost:5000/api/property-team';

  beforeEach(() => {
    sessionStorage.removeItem('kalirent_manager_invitation');
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]), provideHttpClient(), provideHttpClientTesting(),
        { provide: AuthSessionService, useValue: {
          user: () => ({ role: 'tenant' }),
          isAuthenticated: () => true,
          ownerOnboarding: () => false,
          token: () => 'test',
        } },
      ],
    });
  });

  function setup() {
    const fixture = TestBed.createComponent(PropertyTeamComponent);
    const initialize = vi.spyOn(fixture.componentInstance, 'initialize');
    fixture.detectChanges();
    const ready = initialize.mock.results[0].value;
    const http = TestBed.inject(HttpTestingController);
    const properties = http.expectOne(api + '/properties');
    http.expectNone(api + '/invitations/pending');
    return { fixture, http, properties, ready, root: fixture.nativeElement as HTMLElement };
  }

  it('explains an empty tenant workspace and links back to Messages', async () => {
    const { fixture, http, properties, ready, root } = setup();
    properties.flush([]);
    await ready;
    await fixture.whenStable();
    fixture.changeDetectorRef.markForCheck();
    fixture.detectChanges();
    expect(root.querySelector('.welcome h2')?.textContent).toContain('No property team conversations available yet');
    expect(root.textContent).not.toContain('Invite manager');
    expect(root.querySelector('.top a:last-child')?.getAttribute('href')).toBe('/dashboard?tab=messages');
    http.verify();
  });

  it('opens shared conversations for a linked property', async () => {
    const { fixture, http, properties, ready, root } = setup();
    properties.flush([{ id: 42, name: 'River House', relationship: 'tenant', permissions: ['messages'] }]);
    await Promise.resolve();
    http.expectOne(api + '/42/threads').flush([{ id: 3, tenant_name: 'Tenant fixture' }]);
    await ready;
    await fixture.whenStable();
    fixture.changeDetectorRef.markForCheck();
    fixture.detectChanges();
    expect(root.querySelector('.thread-list button')?.textContent).toContain('River House');
    expect(root.textContent).toContain('Shared with the property team');
    expect(root.querySelector('.tabs')).toBeNull();
    http.verify();
  });
});
