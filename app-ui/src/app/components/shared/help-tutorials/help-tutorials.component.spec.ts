import { TestBed } from '@angular/core/testing';
import { HelpTutorialsComponent } from './help-tutorials.component';
import { quickTour, tutorialGuides } from './tutorial-guides';

describe('Role-specific help tutorials', () => {
  beforeEach(() => {
    localStorage.clear();
    HTMLDialogElement.prototype.showModal = function() { this.setAttribute('open', ''); };
    HTMLDialogElement.prototype.close = function() { this.removeAttribute('open'); };
    TestBed.configureTestingModule({imports: [HelpTutorialsComponent]});
  });
  const user = (id: number, role: 'owner' | 'tenant') => ({id, role, full_name: 'Sample User', email: 'sample@example.test'});
  async function setup(id = 99, role: 'owner' | 'tenant' = 'tenant') {
    const f = TestBed.createComponent(HelpTutorialsComponent);
    f.componentRef.setInput('user', user(id, role));
    await f.whenStable(); f.detectChanges();
    return f;
  }
  it('keeps manager guides and saved steps specific to each property, separate from owner help', async () => {
    const f = await setup(42, 'owner'), c = f.componentInstance;
    c.close();
    const river = {id: 8, name: 'River House', permissions: ['rooms', 'edit_rooms_full', 'full_management', 'payments']};
    f.componentRef.setInput('managerProperty', river);
    await f.whenStable();
    expect(c.screen()).toBe('welcome');
    expect(c.guides.map(g => g.id)).toEqual(['access', 'rooms', 'payments', 'property', 'reports']);
    expect(c.guides.at(-1)?.destination).toBe('overview');
    c.start(c.guides[1]);
    c.move(4);
    expect(c.selected()?.steps[c.stepIndex()].highlight).toBe('Add room');
    c.close();
    f.componentRef.setInput('managerProperty', {id: 9, name: 'Garden House', permissions: ['rooms']});
    await f.whenStable();
    expect(f.nativeElement.querySelector('dialog').open).toBe(false);
    expect(c.guides.map(g => g.id)).toEqual(['access', 'rooms']);
    c.open(); c.start(c.guides[1]);
    expect(c.stepIndex()).toBe(0);
    expect(c.selected()?.steps.map(s => s.highlight)).toEqual(['Rooms', 'View details']);
    c.close();
    f.componentRef.setInput('managerProperty', river);
    await f.whenStable();
    c.open(); c.start(c.guides[1]);
    expect(c.stepIndex()).toBe(4);
  });
  it('keeps the current step on refresh and removes revoked actions from open manager guides', async () => {
    const f = TestBed.createComponent(HelpTutorialsComponent), c = f.componentInstance;
    const property = {id: 8, name: 'River House', permissions: ['messages', 'reply_messages']};
    f.componentRef.setInput('user', user(42, 'owner'));
    f.componentRef.setInput('managerProperty', property);
    await f.whenStable();
    c.start(c.guides[1]); c.move(3);
    expect(c.selected()?.steps[c.stepIndex()].highlight).toBe('Send');
    f.componentRef.setInput('managerProperty', {...property, permissions: ['reply_messages', 'messages']});
    await f.whenStable();
    expect(c.stepIndex()).toBe(3);
    f.componentRef.setInput('managerProperty', {...property, permissions: ['messages']});
    await f.whenStable();
    expect(c.screen()).toBe('library');
    expect(c.selected()).toBeNull();
    c.start(c.guides[1]);
    expect(c.stepIndex()).toBe(0);
    expect(c.selected()?.steps.map(s => s.highlight)).toEqual(['Messages', 'Internal notes']);
  });
  it('offers a skippable first visit tour and does not reopen it after dismissal', async () => {
    const f = await setup();
    expect(f.componentInstance.screen()).toBe('welcome');
    expect(f.nativeElement.querySelector('dialog').open).toBe(true);
    f.componentInstance.close(); f.destroy();
    const next = await setup();
    expect(next.nativeElement.querySelector('dialog').open).toBe(false);
    next.componentInstance.open(); next.detectChanges();
    expect(next.nativeElement.textContent).toContain('Help & tutorials');
    expect(next.nativeElement.querySelectorAll('.tutorial-topic').length).toBe(6);
  });
  it('resumes a guide after reopening and persists completion only when finished', async () => {
    const f = await setup(), c = f.componentInstance;
    c.start(c.guides[0]); c.next(); c.close(); f.destroy();
    const next = await setup(), n = next.componentInstance;
    n.open(); n.start(n.guides[0]);
    expect(n.stepIndex()).toBe(1);
    expect(n.completedCount()).toBe(0);
    n.next(); n.next(); n.next();
    expect(n.completedCount()).toBe(1);
    expect(n.screen()).toBe('library');
    n.start(n.guides[0]); expect(n.stepIndex()).toBe(0);
  });
  it('keeps accounts and roles isolated, including when the signed-in account changes', async () => {
    const f = await setup(), c = f.componentInstance;
    c.start(c.guides[0]); c.next(); c.close();
    f.componentRef.setInput('user', user(100, 'owner')); await f.whenStable();
    expect(c.guides[0].id).toBe('identity');
    expect(c.progress().steps).toEqual({});
    expect(c.screen()).toBe('welcome');
    expect(c.completedCount()).toBe(0);
  });
  it('opens a feature only through an explicit action and preserves the guide position', async () => {
    const f = await setup(), c = f.componentInstance, destinations: string[] = [];
    c.destinationRequested.subscribe(value => destinations.push(value));
    c.start(c.guides[0]); c.next();
    expect(destinations).toEqual([]);
    c.goToFeature();
    expect(destinations).toEqual(['browse']);
    expect(f.nativeElement.querySelector('dialog').open).toBe(false);
    expect(c.progress().steps['find']).toBe(1);
  });
  it('provides four steps and a valid destination for every role-specific guide', () => {
    for (const role of ['owner','tenant'] as const) {
      const guides = tutorialGuides(role);
      expect(new Set(guides.map(g => g.id)).size).toBe(guides.length);
      for (const g of guides) { expect(g.steps.length).toBe(4); expect(g.destination).toBeTruthy(); }
    }
  });
  it('labels and routes repair steps to Maintenance for both roles', async () => {
    for (const role of ['tenant', 'owner'] as const) {
      const f = await setup(role === 'tenant' ? 201 : 202, role), c = f.componentInstance;
      const guide = c.guides.find(g => g.id === (role === 'tenant' ? 'stay' : 'leases'))!;
      const destinations: string[] = [];
      c.destinationRequested.subscribe(value => destinations.push(value));
      c.start(guide); c.move(2); f.detectChanges();
      expect(f.nativeElement.querySelector('.tutorial-feature').textContent.trim()).toBe('Go to Maintenance');
      f.nativeElement.querySelector('.tutorial-feature').click();
      expect(destinations).toEqual(['maintenance']);
      expect(c.progress().steps[guide.id]).toBe(2);
      c.open(); c.start(guide); c.move(-2); f.detectChanges();
      expect(f.nativeElement.querySelector('.tutorial-feature').textContent.trim()).toBe(role === 'tenant' ? 'Go to My leases' : 'Go to Leases');
      c.move(3); f.detectChanges();
      expect(f.nativeElement.querySelector('.tutorial-feature').textContent.trim()).toBe('Go to Maintenance');
      f.destroy();
    }
  });
  it('routes visit and booking preparation to Browse rooms, then tracks sent requests in the appropriate tab', async () => {
    const f = await setup(), c = f.componentInstance;
    for (const id of ['visit','booking']) {
      c.start(c.guides.find(g => g.id === id)!);
      for (let index = 0; index < 3; index++) {
        c.stepIndex.set(index);
        expect(c.featureTarget()?.destination).toBe('browse');
      }
      c.stepIndex.set(3);
      expect(c.featureTarget()?.destination).toBe(id === 'visit' ? 'visits' : 'bookings');
    }
    c.start(c.guides.find(g => g.id === 'stay')!); c.stepIndex.set(1);
    expect(c.featureTarget()).toEqual({destination:'messages', feature:'Messages'});
    c.start(c.guides.find(g => g.id === 'find')!); c.stepIndex.set(3);
    expect(c.featureTarget()).toEqual({destination:'saved', feature:'Saved rooms'});
  });
  it('uses relevant tour destinations and hides navigation on the final help step', async () => {
    const f = await setup(), c = f.componentInstance;
    for (const role of ['tenant','owner'] as const) {
      c.start(quickTour(role)); c.stepIndex.set(1);
      expect(c.featureTarget()?.destination).toBe(role === 'tenant' ? 'browse' : 'properties');
      c.stepIndex.set(2); expect(c.featureTarget()?.destination).toBe('bookings');
      c.stepIndex.set(3); f.detectChanges();
      expect(f.nativeElement.querySelector('.tutorial-feature')).toBeNull();
    }
  });
});
