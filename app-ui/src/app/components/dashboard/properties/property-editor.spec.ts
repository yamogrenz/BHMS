import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { DashboardComponent } from '../dashboard.component';
import { MessagingService } from '../../../services/messaging.service';

describe('Property photo editor', () => {
  let dashboard: DashboardComponent;
  let http: HttpTestingController;
  const photo = 'data:image/png;base64,aGVsbG8=';
  const property = { id: 1, name: 'Cozy House', address_line: 'Main Street', barangay: 'Estancia', municipality: 'Kalibo', province: 'Aklan', status: 'approved', property_images: ['/uploads/old.png', '/uploads/keep.png'] };
  let readers: { result: string; onload: (() => void) | null; onerror: (() => void) | null }[];
  const select = (files: File[]) => ({ target: { files, value: 'photo.png' } }) as unknown as Event;
  beforeEach(() => {
    vi.useFakeTimers();
    readers = [];
    vi.stubGlobal('FileReader', class {
      result = photo;
      onload = null;
      onerror = null;
      onabort = null;
      readAsDataURL() { readers.push(this); }
    });
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(),
      { provide: Router, useValue: { navigate: vi.fn() } }, { provide: ActivatedRoute, useValue: {} },
      { provide: MessagingService, useValue: { unreadCount: signal(0), conversations: signal([]), loading: signal(false), inboxError: signal('') } }],
    });
    dashboard = TestBed.runInInjectionContext(() => new DashboardComponent());
    dashboard.user = { id: 7, role: 'owner', full_name: 'Owner', email: 'owner@example.com' };
    dashboard.token = 'owner-token';
    http = TestBed.inject(HttpTestingController);
    dashboard.properties.set([property]);
    dashboard.updateProperty(property);
  });
  afterEach(() => { dashboard.ngOnDestroy(); http.verify(); vi.unstubAllGlobals(); vi.useRealTimers(); });

  it('stages removals and discards them on cancel without changing the original record', () => {
    dashboard.removeEditPropertyPhoto(0);
    expect(dashboard.editPropertyPhotos()).toEqual(['/uploads/keep.png']);
    expect(property.property_images).toHaveLength(2);
    expect(http.match(() => true)).toHaveLength(0);
    dashboard.closePropertyEditor();
    expect(dashboard.editorDecision()).toEqual({editor:'property',action:'discard'});dashboard.confirmEditorDecision();
    dashboard.updateProperty(property);
    expect(dashboard.editPropertyPhotos()).toEqual(property.property_images);
  });
  it('defaults the editing location to Kalibo and Aklan without changing the original record before saving', () => {
    const legacy = {...property,municipality:'Other municipality',province:'Other province'};
    dashboard.updateProperty(legacy);
    expect(dashboard.editPropertyForm.municipality).toBe('Kalibo');
    expect(dashboard.editPropertyForm.province).toBe('Aklan');
    expect(legacy.municipality).toBe('Other municipality');expect(legacy.province).toBe('Other province');
    expect(http.match(() => true)).toHaveLength(0);
  });
  it('always submits Kalibo and Aklan for the read-only editing location', () => {
    dashboard.editPropertyForm.municipality='Changed draft';dashboard.editPropertyForm.province='Changed draft';
    dashboard.editPropertyForm.name='Updated name';dashboard.requestPropertySave();dashboard.savePropertyChanges();
    const request=http.expectOne(req=>req.method==='PUT');
    expect(request.request.body).toMatchObject({municipality:'Kalibo',province:'Aklan',barangay:'Estancia',addressLine:'Main Street'});
    request.flush({message:'Test response preserves draft'},{status:503,statusText:'Unavailable'});
  });
  it('appends previews and resets the picker so the same file can be selected again', async () => {
    const event = select([new File(['photo'], 'photo.png', { type: 'image/png' })]);
    const pending = dashboard.onEditPropertyPhotosSelected(event);
    expect((event.target as HTMLInputElement).value).toBe('');
    expect(dashboard.readingPropertyPhotos()).toBe(true);
    dashboard.requestPropertySave();
    expect(dashboard.confirmingPropertySave()).toBe(false);
    readers[0].onload!();
    await pending;
    expect(dashboard.editPropertyPhotos()).toEqual([...property.property_images, photo]);
    expect(dashboard.readingPropertyPhotos()).toBe(false);
  });
  it('ignores a late file read after the editor is closed and reopened', async () => {
    const pending = dashboard.onEditPropertyPhotosSelected(select([new File(['photo'], 'photo.png', { type: 'image/png' })]));
    dashboard.closePropertyEditor();
    dashboard.confirmEditorDecision();
    dashboard.updateProperty(property);
    readers[0].onload!();
    await pending;
    expect(dashboard.editPropertyPhotos()).toEqual(property.property_images);
  });
  it('keeps existing photos when reading a new file fails', async () => {
    const pending = dashboard.onEditPropertyPhotosSelected(select([new File(['photo'], 'photo.png', { type: 'image/png' })]));
    readers[0].onerror!();
    await pending;
    expect(dashboard.editPropertyPhotos()).toEqual(property.property_images);
    expect(dashboard.propertyEditorError()).toContain('Could not read');
  });
  it('rejects unsupported, oversized, and too many photos', async () => {
    await dashboard.onEditPropertyPhotosSelected(select([new File(['svg'], 'photo.svg', { type: 'image/svg+xml' })]));
    expect(dashboard.propertyEditorError()).toContain('JPG');
    await dashboard.onEditPropertyPhotosSelected(select([Object.defineProperty(new File(['photo'], 'big.png', {type:'image/png'}), 'size', {value:100 * 1024 * 1024 + 1})]));
    expect(dashboard.propertyEditorError()).toMatch(/valid|100 MB/);
    await dashboard.onEditPropertyPhotosSelected(select(Array.from({ length: 4 }, () => new File(['photo'], 'photo.png', { type: 'image/png' }))));
    expect(dashboard.propertyEditorError()).toContain('5 photos');
    expect(readers).toHaveLength(0);
  });
  it('requires at least one retained or replacement photo when photos change', () => {
    dashboard.removeEditPropertyPhoto(1);
    dashboard.removeEditPropertyPhoto(0);
    dashboard.requestPropertySave();
    expect(dashboard.confirmingPropertySave()).toBe(false);
    expect(dashboard.propertyEditorError()).toContain('at least one');
    expect(http.match(() => true)).toHaveLength(0);
  });
  it('saves details and photos once, updates the cover/gallery, and refreshes records', () => {
    dashboard.selectedProperty.set(property);
    dashboard.removeEditPropertyPhoto(0);
    dashboard.editPropertyPhotos.update(photos => [...photos, photo]);
    dashboard.requestPropertySave();
    dashboard.savePropertyChanges();
    dashboard.savePropertyChanges();
    dashboard.closePropertyEditor();
    expect(dashboard.editingProperty()).not.toBeNull();
    const request = http.expectOne(req => req.method === 'PUT');
    expect(request.request.body.propertyImages).toEqual(['/uploads/keep.png', photo]);
    const updated = { ...property, property_images: ['/uploads/keep.png', photo] };
    request.flush(updated);
    expect(dashboard.properties()).toEqual([updated]);
    expect(dashboard.selectedProperty()).toEqual(updated);
    expect(dashboard.editingProperty()).toBeNull();
    expect(dashboard.dashboardAlerts()).toEqual([]);
    for (const refresh of http.match(() => true)) refresh.flush([]);
  });
  it('retains the draft after an API failure and allows retry', () => {
    dashboard.removeEditPropertyPhoto(0);
    dashboard.requestPropertySave();
    dashboard.savePropertyChanges();
    http.expectOne(req => req.method === 'PUT').flush({ message: 'Could not save photos' }, { status: 500, statusText: 'Error' });
    expect(dashboard.savingProperty()).toBe(false);
    expect(dashboard.editingProperty()).not.toBeNull();
    expect(dashboard.editPropertyPhotos()).toEqual(['/uploads/keep.png']);
    expect(dashboard.propertyEditorError()).toContain('Could not save photos');
    dashboard.requestPropertySave();
    dashboard.savePropertyChanges();
    http.expectOne(req => req.method === 'PUT').flush({ message: 'Still unavailable' }, { status: 500, statusText: 'Error' });
  });
  it('preserves legacy no-photo listings on details-only edits', () => {
    dashboard.updateProperty({ ...property, property_images: [] });
    dashboard.editPropertyForm.description='Updated description';dashboard.requestPropertySave();
    dashboard.savePropertyChanges();
    const request = http.expectOne(req => req.method === 'PUT');
    expect(request.request.body.propertyImages).toBeUndefined();
    request.flush({ message: 'Unavailable' }, { status: 500, statusText: 'Error' });
  });
});
