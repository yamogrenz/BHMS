import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { AuthSessionService } from '../../services/auth-session.service';
import { ListingReviewsComponent } from './listing-reviews.component';
import { StaffReviewsComponent } from './staff-reviews.component';
import { TenantReviewComponent } from './tenant-review.component';

const api = 'http://localhost:5000/api/reviews';
const reviewId = '750e044e-bb9c-44c1-ba10-8a266e3dcc71';

describe('Verified reviews', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(), provideHttpClientTesting(),
        { provide: AuthSessionService, useValue: { token: () => 'test-token' } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('requires the house rating and submits a review without a room rating', async () => {
    const fixture = TestBed.createComponent(TenantReviewComponent);
    fixture.componentRef.setInput('bookingId', 41);
    fixture.componentRef.setInput('stayType', 'monthly');
    TestBed.tick();
    const path = api + '/eligibility/monthly/41';
    http.expectOne(path).flush({ state: 'eligible', deadline: '2026-12-03T15:59:59Z' });
    const root: HTMLElement = fixture.nativeElement;
    TestBed.tick();
    root.querySelector<HTMLButtonElement>('.primary')!.click();
    await fixture.whenStable();
    const post = root.querySelector<HTMLButtonElement>('button[type="submit"]')!;
    expect(post.disabled).toBe(true);
    const fiveStars = root.querySelector<HTMLInputElement>('input[name="property-rating-41"][value="5"]')!;
    fiveStars.click();
    await fixture.whenStable();
    expect(post.disabled).toBe(false);
    post.click();
    const request = http.expectOne(path);
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual({ propertyRating: 5, roomRating: null, comment: '' });
    request.flush({ id: reviewId });
    await fixture.whenStable();
    expect(root.textContent).toContain('Review submitted');
    expect(root.querySelector('form')).toBeNull();
  });

  it('displays the listing rating and verified label using public fields', async () => {
    const fixture = TestBed.createComponent(ListingReviewsComponent);
    fixture.componentRef.setInput('listingId', 29);
    fixture.componentRef.setInput('kind', 'rooms');
    TestBed.tick();
    const request = http.expectOne(api + '/rooms/29?page=1');
    expect(request.request.headers.has('Authorization')).toBe(false);
    request.flush({
      summary: { average: 4.5, count: 2 },
      records: [{ id: reviewId, rating: 4, stayType: 'transient', comment: 'Quiet room.', month: '2026-11' }],
      hasMore: false,
    });
    await fixture.whenStable();
    const root: HTMLElement = fixture.nativeElement;
    expect(root.textContent).toContain('Room reviews');
    expect(root.textContent).toContain('4.5 / 5');
    expect(root.textContent).toContain('Verified stay');
    expect(root.textContent).toContain('Quiet room.');
  });

  it('sends a reasoned admin decision and removes the resolved review from the queue', async () => {
    const fixture = TestBed.createComponent(StaffReviewsComponent);
    fixture.componentRef.setInput('admin', true);
    TestBed.tick();
    const path = api + '/moderation?page=1';
    http.expectOne(path).flush({
      records: [{
        id: reviewId, stay_type: 'monthly', property_name: 'Test House', room_number: '101',
        property_rating: 1, room_rating: 1, comment: 'A review', created_at: '2026-11-10',
        reports: [{ id: 1, reason: 'harassment', details: 'Please check the wording.' }],
      }],
      hasMore: false,
    });
    await fixture.whenStable();
    const component = fixture.componentInstance;
    component.open(reviewId);
    component.decision.set('hidden');
    component.decisionNote.set('Reviewed the reported policy violation.');
    component.submit(reviewId);
    const decision = http.expectOne(api + '/' + reviewId + '/moderation');
    expect(decision.request.method).toBe('PATCH');
    expect(decision.request.body.decision).toBe('hidden');
    decision.flush({ message: 'Review hidden from public listings.' });
    TestBed.tick();
    http.expectOne(path).flush({ records: [], hasMore: false });
    await fixture.whenStable();
    expect(fixture.nativeElement.textContent).toContain('No pending review reports.');
  });
});
