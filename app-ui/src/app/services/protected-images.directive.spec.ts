import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ProtectedImagesDirective } from './protected-images.directive';
import { AuthSessionService } from './auth-session.service';
import { backendUrl } from './backend-origin.interceptor';
@Component({
  imports: [ProtectedImagesDirective],
  template: '<div appProtectedImages><img [src]="photo" (error)="failed=true" /></div>',
})
class ImageHost {
  photo = '/uploads/permit/test.webp';
  failed = false;
}
describe('Private image handling', () => {
  afterEach(() => {
    TestBed.resetTestingModule();
    vi.unstubAllGlobals();
  });
  it('uses the deployed origin for protected downloads', () => {
    expect(
      backendUrl('http://localhost:5000/uploads/permit/photo.webp', {
        hostname: 'example.test',
        origin: 'https://example.test',
      }),
    ).toBe('https://example.test/uploads/permit/photo.webp');
    expect(
      backendUrl('https://other.test/image.png', {
        hostname: 'example.test',
        origin: 'https://example.test',
      }),
    ).toBe('https://other.test/image.png');
  });
  it('downloads documents with authorization, reuses a blob preview and releases it on teardown', async () => {
    const revoke = vi.fn();
    vi.stubGlobal(
      'URL',
      class extends URL {
        static override createObjectURL = vi.fn(() => 'blob:test-preview');
        static override revokeObjectURL = revoke;
      },
    );
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: AuthSessionService, useValue: { token: signal('owner-token') } },
      ],
    });
    const fixture = TestBed.createComponent(ImageHost);
    fixture.detectChanges();
    await new Promise((resolve) => setTimeout(resolve, 0));
    const http = TestBed.inject(HttpTestingController),
      request = http.expectOne((req) => req.url.includes('/uploads/permit/test.webp'));
    expect(request.request.headers.get('Authorization')).toBe('Bearer owner-token');
    const photo: HTMLImageElement = fixture.nativeElement.querySelector('img');
    photo.dispatchEvent(new Event('error'));
    expect(fixture.componentInstance.failed).toBe(false);
    request.flush(new Blob(['test'], { type: 'image/webp' }));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(photo.src).toBe('blob:test-preview');
    expect(fixture.componentInstance.failed).toBe(false);
    http.verify();
    fixture.destroy();
    expect(revoke).toHaveBeenCalledWith('blob:test-preview');
  });

  it('leaves saved and newly uploaded public profile photos on their direct image URLs', async () => {
    TestBed.configureTestingModule({providers: [
      provideHttpClient(), provideHttpClientTesting(),
      {provide: AuthSessionService, useValue: {token: signal('pending-owner-token')}},
    ]});
    const fixture = TestBed.createComponent(ImageHost);
    const http = TestBed.inject(HttpTestingController);
    for (const url of ['/uploads/profile/saved.webp', 'http://localhost:5000/uploads/profile/replacement.webp']) {
      fixture.componentInstance.photo = url;
      fixture.changeDetectorRef.markForCheck();
      fixture.detectChanges();
      await new Promise(resolve => setTimeout(resolve, 0));
      const image: HTMLImageElement = fixture.nativeElement.querySelector('img');
      expect(image.getAttribute('src')).toBe(url);
      expect(image.dataset['protectedSource']).toBeUndefined();
      expect(fixture.componentInstance.failed).toBe(false);
      http.expectNone(() => true);
    }
    http.verify();
    fixture.destroy();
  });
});
