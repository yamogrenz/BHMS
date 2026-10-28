import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MaintenanceComponent, MaintenanceRequest } from './maintenance.component';
import type { User } from '../../../models';

describe('Maintenance requests', () => {
  const originalShowModal = Object.getOwnPropertyDescriptor(
    HTMLDialogElement.prototype,
    'showModal',
  );
  const originalClose = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'close');
  beforeEach(() => {
    Object.defineProperty(HTMLDialogElement.prototype, 'showModal', {
      configurable: true,
      value: function (this: HTMLDialogElement) {
        this.setAttribute('open', '');
      },
    });
    Object.defineProperty(HTMLDialogElement.prototype, 'close', {
      configurable: true,
      value: function (this: HTMLDialogElement) {
        this.removeAttribute('open');
      },
    });
  });
  afterEach(() => {
    if (originalShowModal)
      Object.defineProperty(HTMLDialogElement.prototype, 'showModal', originalShowModal);
    else Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal');
    if (originalClose) Object.defineProperty(HTMLDialogElement.prototype, 'close', originalClose);
    else Reflect.deleteProperty(HTMLDialogElement.prototype, 'close');
  });
  let fixture: ComponentFixture<MaintenanceComponent>,
    panel: MaintenanceComponent,
    http: HttpTestingController;
  const tenant = {
    id: 2,
    full_name: 'Tenant',
    email: 'tenant@example.test',
    role: 'tenant',
  } as User;
  const record: MaintenanceRequest = {
    id: 1,
    lease_id: 11,
    room_id: 4,
    title: 'Leaking faucet',
    description: 'The bathroom faucet is leaking every night.',
    category: 'plumbing',
    priority: 'normal',
    status: 'pending',
    owner_response: '',
    version: 1,
    room_number: 'Room 101',
    property_name: 'Garden House',
    tenant_name: 'Tenant',
    owner_name: 'Owner',
    created_at: '2026-10-28T01:00:00Z',
    updated_at: '2026-10-28T01:00:00Z',
    events: [
      {
        id: 1,
        actor_role: 'tenant',
        actor_name: 'Tenant',
        from_status: null,
        to_status: 'pending',
        note: 'Request submitted.',
        created_at: '2026-10-28T01:00:00Z',
      },
    ],
  };
  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [MaintenanceComponent],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    fixture = TestBed.createComponent(MaintenanceComponent);
    panel = fixture.componentInstance;
    http = TestBed.inject(HttpTestingController);
    fixture.componentRef.setInput('user', tenant);
    fixture.componentRef.setInput('token', 'maintenance-token');
    fixture.detectChanges();
    http
      .expectOne((req) => req.method === 'GET' && req.url.endsWith('/maintenance'))
      .flush([record]);
  });
  afterEach(() => {
    fixture.destroy();
    http.verify();
    vi.useRealTimers();
  });
  const openCreate = () => {
    panel.openCreate();
    http
      .expectOne((req) => req.url.endsWith('/maintenance/options'))
      .flush([
        {
          lease_id: 11,
          room_id: 4,
          room_number: 'Room 101',
          property_name: 'Garden House',
          owner_name: 'Owner',
        },
      ]);
  };
  const fill = () => {
    panel.title = 'Broken light';
    panel.description = 'The bedroom ceiling light is not working.';
    panel.category = 'electrical';
  };
  const openDetail = (value = record) => {
    panel.openRequest(1);
    http.expectOne((req) => req.url.endsWith('/maintenance/1')).flush(value);
  };
  const owner = () => {
    panel.user = { ...tenant, id: 7, role: 'owner' };
  };
  it('loads authenticated records and filters by search, status and priority', () => {
    expect(panel.requests()).toHaveLength(1);
    panel.search.set('garden');
    expect(panel.filtered()).toHaveLength(1);
    panel.search.set('missing');
    expect(panel.filtered()).toHaveLength(0);
    panel.search.set('');
    panel.priorityFilter.set('high');
    expect(panel.filtered()).toHaveLength(0);
    panel.priorityFilter.set('all');
    panel.status.set('resolved');
    expect(panel.filtered()).toHaveLength(0);
  });
  it('shows safe empty-room state and disables invalid submissions', () => {
    panel.openCreate();
    http.expectOne((req) => req.url.endsWith('/options')).flush([]);
    fill();
    expect(panel.canSubmit()).toBe(false);
    panel.submit();
    http.expectNone((req) => req.method === 'POST');
  });
  it('submits only the selected lease and tenant-entered issue, with a stable retry ID', () => {
    openCreate();
    expect(panel.canSubmit()).toBe(false);
    fill();
    const key = panel.clientRequestId;
    panel.submit();
    panel.submit();
    const request = http.expectOne((req) => req.method === 'POST');
    expect(request.request.headers.get('Authorization')).toBe('Bearer maintenance-token');
    expect(request.request.body).toEqual({
      leaseId: 11,
      clientRequestId: key,
      title: 'Broken light',
      description: 'The bedroom ceiling light is not working.',
      category: 'electrical',
      priority: 'normal',
      photos: [],
    });
    expect(request.request.body.ownerId).toBeUndefined();
    request.flush({ ...record, id: 2, title: 'Broken light' });
    expect(panel.mode()).toBeNull();
    expect(panel.requests()).toHaveLength(2);
    expect(panel.success()).toContain('sent');
  });
  it('preserves the issue and submission ID on an uncertain server response', () => {
    openCreate();
    fill();
    const key = panel.clientRequestId;
    panel.submit();
    http
      .expectOne((req) => req.method === 'POST')
      .flush({ message: 'Could not confirm request' }, { status: 500, statusText: 'Error' });
    expect(panel.description).toContain('ceiling light');
    expect(panel.clientRequestId).toBe(key);
    expect(panel.mode()).toBe('create');
    expect(panel.error()).toContain('confirm');
  });
  it('protects a request draft when closing and keeps it on Keep editing', () => {
    openCreate();
    fill();
    panel.close();
    expect(panel.decision()).toBe('discard');
    expect(panel.mode()).toBe('create');
    panel.decision.set(null);
    expect(panel.title).toBe('Broken light');
    panel.close();
    panel.confirmDecision();
    expect(panel.mode()).toBeNull();
    http.expectNone((req) => req.method === 'POST');
  });
  it('requires owner changes, a valid decline reason and confirmation before saving', () => {
    owner();
    openDetail();
    expect(panel.validUpdate()).toBe(false);
    panel.requestSave();
    expect(panel.decision()).toBeNull();
    panel.editStatus = 'declined';
    panel.ownerNote = 'no';
    expect(panel.validUpdate()).toBe(false);
    panel.ownerNote = 'Please contact the appliance supplier.';
    panel.requestSave();
    expect(panel.decision()).toBe('save');
    http.expectNone((req) => req.method === 'PATCH');
  });
  it('owner updates use the original request version and prevent double submission', () => {
    owner();
    openDetail();
    panel.editStatus = 'in_progress';
    panel.ownerNote = 'Plumber visiting tomorrow.';
    panel.requestSave();
    panel.confirmDecision();
    panel.confirmDecision();
    const request = http.expectOne((req) => req.method === 'PATCH');
    expect(request.request.body).toEqual({
      status: 'in_progress',
      note: 'Plumber visiting tomorrow.',
      expectedVersion: 1,
    });
    request.flush({
      ...record,
      status: 'in_progress',
      version: 2,
      owner_response: 'Plumber visiting tomorrow.',
    });
    expect(panel.requests()[0].status).toBe('in_progress');
    expect(panel.success()).toContain('updated');
  });
  it('stale updates preserve the owner draft and offer fresh details without overwriting it', () => {
    owner();
    openDetail();
    panel.ownerNote = 'Unsaved repair plan.';
    panel.requestSave();
    panel.confirmDecision();
    http
      .expectOne((req) => req.method === 'PATCH')
      .flush({ message: 'This request changed.' }, { status: 409, statusText: 'Conflict' });
    http
      .expectOne((req) => req.method === 'GET')
      .flush([{ ...record, status: 'in_progress', version: 2 }]);
    expect(panel.ownerNote).toBe('Unsaved repair plan.');
    expect(panel.changedElsewhere()).toBe(true);
    panel.reloadDetails();
    expect(panel.decision()).toBe('discard');
    panel.confirmDecision();
    http
      .expectOne((req) => req.url.endsWith('/maintenance/1'))
      .flush({ ...record, status: 'in_progress', version: 2 });
    expect(panel.selected()?.version).toBe(2);
    expect(panel.ownerNote).toBe('');
  });
  it('tenants cannot open owner actions and cancellation requires its own confirmation', () => {
    openDetail();
    expect(panel.canUpdate()).toBe(false);
    panel.requestSave();
    expect(panel.decision()).toBeNull();
    panel.update(true);
    http.expectNone((req) => req.method === 'PATCH');
    panel.requestCancel();
    panel.update(true);
    const request = http.expectOne((req) => req.method === 'PATCH');
    expect(request.request.body).toEqual({
      status: 'cancelled',
      note: 'Cancelled by tenant.',
      expectedVersion: 1,
    });
    request.flush({ ...record, status: 'cancelled', version: 2 });
    expect(panel.requests()[0].status).toBe('cancelled');
    expect(panel.success()).toContain('history');
  });
  it('owners cannot cancel tenant requests, and resolved requests cannot be edited', () => {
    owner();
    openDetail({ ...record, status: 'resolved' });
    panel.requestCancel();
    expect(panel.cancelling()).toBe(false);
    expect(panel.canUpdate()).toBe(false);
    panel.ownerNote = 'Changed';
    expect(panel.validUpdate()).toBe(false);
  });
  it('closing invalidates late detail responses and logout clears private request data', () => {
    panel.openRequest(1);
    const request = http.expectOne((req) => req.url.endsWith('/maintenance/1'));
    panel.close();
    request.flush(record);
    expect(panel.selected()).toBeNull();
    expect(panel.mode()).toBeNull();
    panel.token = '';
    panel.ngOnChanges();
    expect(panel.requests()).toHaveLength(0);
  });
  it('quiet refresh does not replace a selected request or typed response', () => {
    owner();
    openDetail();
    panel.ownerNote = 'Work in progress';
    panel.load(true);
    http
      .expectOne((req) => req.url.endsWith('/maintenance'))
      .flush([{ ...record, version: 2, status: 'in_progress' }]);
    expect(panel.ownerNote).toBe('Work in progress');
    expect(panel.selected()?.version).toBe(1);
    expect(panel.changedElsewhere()).toBe(true);
  });
  it('maintenance success notifications disappear after ten seconds', () => {
    vi.useFakeTimers();
    panel.success.set('Request sent.');
    vi.advanceTimersByTime(9999);
    expect(panel.success()).toBe('Request sent.');
    vi.advanceTimersByTime(1);
    expect(panel.success()).toBe('');
  });
  it('renders user-entered issue text as text instead of HTML', () => {
    panel.requests.set([{ ...record, title: '<img src=x onerror=alert(1)>' }]);
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    expect(root.querySelector('.maintenance-record strong')?.textContent).toContain('<img');
    expect(root.querySelector('.maintenance-record img')).toBeNull();
  });
  it('creates retry-safe request IDs on local HTTP mobile previews without randomUUID', () => {
    const getRandomValues = crypto.getRandomValues.bind(crypto);
    vi.stubGlobal('crypto', { getRandomValues });
    try {
      openCreate();
      expect(panel.clientRequestId).toMatch(
        /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/,
      );
    } finally {
      vi.unstubAllGlobals();
    }
  });

  const photo =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aWQAAAABJRU5ErkJggg==';
  const upload = (files: File[]) => ({ target: { files, value: 'selected' } }) as unknown as Event;
  it('reads issue photos, protects photo-only drafts, and retains photos after failed submission', async () => {
    openCreate();
    const file = new File(
      [Uint8Array.from(atob(photo.split(',')[1]), (character) => character.charCodeAt(0))],
      'issue.png',
      { type: 'image/png' },
    );
    const pending = panel.addPhotos(upload([file]));
    expect(panel.readingPhotos()).toBe(true);
    fill();
    expect(panel.canSubmit()).toBe(false);
    await pending;
    expect(panel.photos()).toEqual([photo]);
    panel.title = '';
    panel.description = '';
    panel.category = 'other';
    expect(panel.hasDraft()).toBe(true);
    panel.close();
    expect(panel.decision()).toBe('discard');
    panel.decision.set(null);
    fill();
    panel.submit();
    const post = http.expectOne((req) => req.method === 'POST');
    expect(post.request.body.photos).toEqual([photo]);
    post.flush({ message: 'Retry later' }, { status: 500, statusText: 'Error' });
    expect(panel.photos()).toEqual([photo]);
    panel.removePhoto(0);
    expect(panel.photos()).toHaveLength(0);
  });
  it('rejects unsupported, oversized and excess attachments without losing valid previews', async () => {
    openCreate();
    panel.photos.set([photo]);
    await panel.addPhotos(upload([new File(['svg'], 'issue.svg', { type: 'image/svg+xml' })]));
    expect(panel.photoError()).toContain('JPG');
    await panel.addPhotos(
      upload([new File([new Uint8Array(2 * 1024 * 1024 + 1)], 'big.png', { type: 'image/png' })]),
    );
    expect(panel.photoError()).toContain('2 MB');
    await panel.addPhotos(
      upload(
        Array.from({ length: 3 }, () => new File(['png'], 'issue.png', { type: 'image/png' })),
      ),
    );
    expect(panel.photoError()).toContain('up to 3');
    expect(panel.photos()).toEqual([photo]);
  });
  it('drops late photo reads when the draft is discarded or the account changes', async () => {
    openCreate();
    const pending = panel.addPhotos(
      upload([new File(['png'], 'issue.png', { type: 'image/png' })]),
    );
    panel.close();
    panel.confirmDecision();
    await pending;
    expect(panel.photos()).toHaveLength(0);
    expect(panel.readingPhotos()).toBe(false);
  });
  it('shows private photos in owner details with an accessible larger viewer and no Refresh control', () => {
    owner();
    openDetail({ ...record, photos: [photo], photo_count: 1 });
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    expect(element.querySelector('[aria-label="Refresh maintenance requests"]')).toBeNull();
    expect(element.querySelector('.maintenance-issue-photos img')?.getAttribute('src')).toBe(photo);
    (element.querySelector('.maintenance-photo-open') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(element.querySelector('.room-photo-viewer[open]')).not.toBeNull();
  });

  it('row cancellation loads fresh details and opens confirmation without cancelling immediately', () => {
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const action = root.querySelector('.maintenance-row-cancel') as HTMLButtonElement;
    expect(action.textContent).toContain('Cancel request');
    expect(root.querySelector('.maintenance-record-action')?.textContent).not.toContain(
      'View details',
    );
    action.click();
    const detail = http.expectOne((req) => req.url.endsWith('/maintenance/1'));
    detail.flush(record);
    expect(panel.cancelling()).toBe(true);
    http.expectNone((req) => req.method === 'PATCH');
    panel.update(true);
    const update = http.expectOne((req) => req.method === 'PATCH');
    expect(update.request.body).toEqual({
      status: 'cancelled',
      note: 'Cancelled by tenant.',
      expectedVersion: 1,
    });
    update.flush({ ...record, status: 'cancelled', version: 2 });
  });
  it('a stale pending row cannot offer cancellation after the owner has started work', () => {
    panel.openCancellation(record, new Event('click'));
    http
      .expectOne((req) => req.url.endsWith('/maintenance/1'))
      .flush({ ...record, status: 'in_progress', version: 2 });
    expect(panel.cancelling()).toBe(false);
    http.expectNone((req) => req.method === 'PATCH');
    fixture.detectChanges();
    panel.requests.set([{ ...record, status: 'resolved' }]);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.maintenance-row-cancel')).toBeNull();
  });

  it('opens a standard cancellation dialog, returns to the list on Keep request, and never cancels implicitly', () => {
    panel.openCancellation(record, new Event('click'));
    http.expectOne((req) => req.url.endsWith('/maintenance/1')).flush(record);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('.maintenance-cancel-confirm[open]')).not.toBeNull();
    expect(root.querySelector('.maintenance-dialog[open]')).toBeNull();
    expect(root.querySelector('#maintenance-cancel-title')?.textContent).toContain(
      'Cancel this maintenance request?',
    );
    (root.querySelector('.maintenance-keep-request') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(panel.mode()).toBeNull();
    expect(root.querySelector('.maintenance-cancel-confirm')).toBeNull();
    http.expectNone((req) => req.method === 'PATCH');
  });
  it('keeps cancellation errors visible in the confirmation and returns to details when opened there', () => {
    openDetail();
    panel.requestCancel();
    fixture.detectChanges();
    panel.update(true);
    http
      .expectOne((req) => req.method === 'PATCH')
      .flush({ message: 'Request changed. Try again.' }, { status: 409, statusText: 'Conflict' });
    http.expectOne((req) => req.url.endsWith('/maintenance')).flush([record]);
    fixture.detectChanges();
    expect(panel.cancelling()).toBe(true);
    expect(fixture.nativeElement.querySelector('.maintenance-cancel-error')?.textContent).toContain(
      'Request changed',
    );
    panel.dismissCancellation();
    expect(panel.mode()).toBe('detail');
    expect(panel.cancelling()).toBe(false);
  });

  it('owners see tenant names and review actions without tenant-only creation or cancellation controls', () => {
    owner();
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('.maintenance-table-heading')).not.toBeNull();
    expect(root.querySelector('.maintenance-record-tenant')?.textContent).toContain('Tenant');
    expect(root.querySelector('.maintenance-create-trigger')).toBeNull();
    expect(root.querySelector('.maintenance-row-cancel')).toBeNull();
    (root.querySelector('.maintenance-owner-review') as HTMLButtonElement).click();
    http.expectOne((req) => req.url.endsWith('/maintenance/1')).flush(record);
    expect(panel.canUpdate()).toBe(true);
    expect(panel.cancelling()).toBe(false);
    http.expectNone((req) => req.method === 'PATCH');
  });

  it('opens a focused update card and preserves the draft when switching to full details', async () => {
    owner();
    panel.openReview(record, new Event('click'));
    http.expectOne((req) => req.url.endsWith('/maintenance/1')).flush(record);
    fixture.detectChanges();
    await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('.maintenance-review-dialog')).not.toBeNull();
    expect(root.querySelector('#maintenance-dialog-title')?.textContent).toContain(
      'Update maintenance request',
    );
    expect(root.querySelector('.maintenance-owner-form')).not.toBeNull();
    expect((root.querySelector('.maintenance-save') as HTMLButtonElement).disabled).toBe(true);
    const status = root.querySelector('.maintenance-update-status') as HTMLSelectElement;
    status.value = 'in_progress';
    status.dispatchEvent(new Event('change', { bubbles: true }));
    const note = root.querySelector('.maintenance-owner-note') as HTMLTextAreaElement;
    note.value = 'Repair scheduled for tomorrow.';
    note.dispatchEvent(new Event('input', { bubbles: true }));
    await fixture.whenStable();
    fixture.detectChanges();
    await fixture.whenStable();
    (root.querySelector('.maintenance-review-details') as HTMLButtonElement).click();
    fixture.detectChanges();
    await fixture.whenStable();
    expect(panel.reviewing()).toBe(false);
    expect(root.querySelector('.maintenance-owner-form')).toBeNull();
    (root.querySelector('.maintenance-open-update') as HTMLButtonElement).click();
    fixture.detectChanges();
    await fixture.whenStable();
    expect(panel.ownerNote).toBe('Repair scheduled for tomorrow.');
    expect(panel.editStatus).toBe('in_progress');
    expect((root.querySelector('.maintenance-save') as HTMLButtonElement).disabled).toBe(false);
    panel.close();
    expect(panel.decision()).toBe('discard');
    panel.confirmDecision();
    expect(panel.reviewing()).toBe(false);
    http.expectNone((req) => req.method === 'PATCH');
  });
  it('uses full details for closed requests and prevents tenants opening an owner update card', () => {
    panel.openReview(record, new Event('click'));
    http.expectNone((req) => req.url.endsWith('/maintenance/1'));
    owner();
    panel.openReview(record, new Event('click'));
    http
      .expectOne((req) => req.url.endsWith('/maintenance/1'))
      .flush({ ...record, status: 'resolved', version: 2 });
    fixture.detectChanges();
    expect(panel.reviewing()).toBe(false);
    expect(panel.canUpdate()).toBe(false);
    expect(fixture.nativeElement.querySelector('.maintenance-owner-form')).toBeNull();
    expect(fixture.nativeElement.querySelector('.maintenance-save')).toBeNull();
    http.expectNone((req) => req.method === 'PATCH');
  });

  it('offers Resolved for pending requests and saves it only after confirmation', () => {
    owner();
    panel.openReview(record, new Event('click'));
    http.expectOne((req) => req.url.endsWith('/maintenance/1')).flush(record);
    fixture.detectChanges();
    const select = fixture.nativeElement.querySelector(
      '.maintenance-update-status',
    ) as HTMLSelectElement;
    expect(Array.from(select.options).map((option) => option.value)).toEqual([
      'pending',
      'in_progress',
      'resolved',
      'declined',
    ]);
    panel.editStatus = 'resolved';
    panel.requestSave();
    http.expectNone((req) => req.method === 'PATCH');
    panel.confirmDecision();
    const update = http.expectOne((req) => req.method === 'PATCH');
    expect(update.request.body).toEqual({ status: 'resolved', note: '', expectedVersion: 1 });
    update.flush({ ...record, status: 'resolved', version: 2 });
    expect(panel.requests()[0].status).toBe('resolved');
    expect(panel.mode()).toBeNull();
  });

  it('highlights incoming requests and marks only successfully opened records read', () => {
    owner();
    const activity = panel.activity,
      key = 'bhms:owner:78111:activity-v1';
    localStorage.removeItem(key);
    try {
      activity.restore('owner:78111');
      activity.observe('maintenance', []);
      activity.observe('maintenance', [record]);
      fixture.detectChanges();
      expect(
        fixture.nativeElement.querySelector('.maintenance-record.record-unread .record-new-badge'),
      ).not.toBeNull();
      panel.openRequest(1);
      http
        .expectOne((req) => req.url.endsWith('/maintenance/1'))
        .flush({ message: 'Unavailable' }, { status: 404, statusText: 'Not found' });
      expect(activity.isNew('maintenance', 1)).toBe(true);
      panel.openRequest(1);
      http.expectOne((req) => req.url.endsWith('/maintenance/1')).flush(record);
      fixture.detectChanges();
      expect(activity.isNew('maintenance', 1)).toBe(false);
      expect(fixture.nativeElement.querySelector('.maintenance-record.record-unread')).toBeNull();
    } finally {
      localStorage.removeItem(key);
    }
  });
  it('opens a record requested by the bell and clearing the handoff does not close its details', () => {
    owner();
    fixture.componentRef.setInput('requestedRecord', { id: 1, sequence: 1 });
    fixture.detectChanges();
    http.expectOne((req) => req.url.endsWith('/maintenance/1')).flush(record);
    fixture.detectChanges();
    expect(panel.selected()?.id).toBe(1);
    fixture.componentRef.setInput('requestedRecord', null);
    fixture.detectChanges();
    expect(panel.mode()).toBe('detail');
    expect(panel.selected()?.id).toBe(1);
    http.expectNone((req) => req.url.endsWith('/maintenance'));
  });
});
