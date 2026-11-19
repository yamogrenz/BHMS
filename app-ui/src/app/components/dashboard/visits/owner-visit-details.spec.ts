import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { DeferBlockState, TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, convertToParamMap } from '@angular/router';
import { of } from 'rxjs';
import { DashboardComponent } from '../dashboard.component';
import { MessagingService } from '../../../services/messaging.service';

describe('Owner visit request details', () => {
  const visit = { id: 1, tenant_id: 2, tenant_name: 'Maria Santos', tenant_email: 'maria.santos@example.com', room_number: '101', room_type: 'bedspace', boarding_house_name: 'Cozy House', status: 'pending', created_at: '2026-10-02T08:00:00Z', preferred_visit_date: '2026-10-05', preferred_visit_time: '14:00', message: 'Please show me the room.\nI would like to ask about the included amenities.' };
  beforeEach(() => {
    vi.useFakeTimers(); TestBed.configureTestingModule({ imports: [DashboardComponent], providers: [provideHttpClient(),provideHttpClientTesting(),
      { provide: Router, useValue: { navigate: vi.fn() } }, { provide: ActivatedRoute, useValue: { queryParamMap: of(convertToParamMap({tab:'visits'})) } },
      { provide: MessagingService, useValue: { unreadCount: signal(0),conversations: signal([]),loading: signal(false), inboxError: signal('') } },
    ] });
  });
  beforeEach(async () => { await TestBed.compileComponents(); });
  afterEach(() => { TestBed.inject(HttpTestingController).verify(); vi.useRealTimers(); });
  const create = () => {
    const fixture = TestBed.createComponent(DashboardComponent); fixture.componentRef.setInput('user',{ id:1,role:'owner',full_name:'Owner',email:'owner@example.com' }); fixture.detectChanges();
    fixture.componentInstance.visitRequests.set([visit]); fixture.detectChanges(); return fixture;
  };
  const renderDetails = async (fixture: ReturnType<typeof create>) => {
    for (const block of await fixture.getDeferBlocks()) await block.render(DeferBlockState.Complete);
    fixture.detectChanges();
  };
  it('opens details from the desktop Actions cell or mobile action area, without changing status', () => {
    const fixture=create(), dashboard=fixture.componentInstance, root=fixture.nativeElement as HTMLElement;
    const update=vi.spyOn(dashboard,'updateVisitStatus').mockImplementation(()=>{});
    for(const selector of ['.visit-request-record td:last-child','.visit-request-record .visit-row-actions','.visit-mobile-card .visit-row-actions']) {
      root.querySelector<HTMLElement>(selector)!.click(); fixture.detectChanges();
      expect(dashboard.selectedVisitRequest()?.id).toBe(visit.id);
      dashboard.closeVisitRequestDetails(); fixture.detectChanges();
    }
    expect(update).not.toHaveBeenCalled();
    dashboard.visitRequests.set([{...visit,status:'approved',preferred_visit_date:'2099-01-01'}]); fixture.detectChanges();
    root.querySelector<HTMLElement>('.visit-no-actions')!.click(); fixture.detectChanges();
    expect(dashboard.selectedVisitRequest()?.status).toBe('approved'); fixture.destroy();
  });
  it('runs row approval and decline without opening details, and leaves checkbox selection independent', () => {
    const fixture=create(), dashboard=fixture.componentInstance, root=fixture.nativeElement as HTMLElement;
    const update=vi.spyOn(dashboard,'updateVisitStatus').mockImplementation(()=>{});
    for(const scope of ['.visit-request-record','.visit-mobile-card']) {
      root.querySelector<HTMLButtonElement>(scope+' .visit-approve')!.click();
      root.querySelector<HTMLButtonElement>(scope+' .visit-decline')!.click();
      root.querySelector<HTMLInputElement>(scope+' input')!.click(); fixture.detectChanges();
      expect(dashboard.selectedVisitRequest()).toBeNull();
    }
    expect(update.mock.calls).toEqual([[[1],'approved'],[[1],'declined'],[[1],'approved'],[[1],'declined']]); fixture.destroy();
  });
  it('opens a labelled dialog with compact content regions and all original request facts', async () => {
    const fixture=create(), root=fixture.nativeElement as HTMLElement;
    root.querySelector<HTMLElement>('.visit-mobile-title')!.click(); fixture.detectChanges();
    await renderDetails(fixture);
    const dialog=root.querySelector('.owner-visit-details')!;
    expect(dialog.getAttribute('role')).toBe('dialog'); expect(dialog.getAttribute('aria-labelledby')).toBe('visit-details-title');
    expect(dialog.querySelector('.visit-detail-contact')?.textContent).toBe(visit.tenant_email);
    expect(dialog.querySelector('.visit-detail-heading .badge')?.textContent).toBe('Pending');
    for (const fact of ['Maria Santos','maria.santos@example.com','Cozy House','Bedspace','101','Oct 5, 2026','2:00 PM','Request received','Pending',visit.message]) expect(dialog.textContent).toContain(fact);
    expect(dialog.querySelector('.visit-detail-body')?.getAttribute('role')).toBe('region');
    expect(dialog.querySelector('header .visit-message')?.getAttribute('aria-label')).toBe('Message tenant'); expect(dialog.querySelector('footer .visit-message')).toBeNull();
    expect(dialog.querySelector('.visit-detail-footer')?.textContent).toContain('Approve visit');
    expect(dialog.querySelector('.visit-detail-footer')?.textContent).toContain('Decline visit'); fixture.destroy();
  });
  it('preserves long messages and wraps full tenant contact information without trimming it', async () => {
    const fixture=create(), long={...visit,tenant_email:'maria.santos.with.a.long.email.address.for.visit.requests@example.com',message:'Please share all viewing information.\n'.repeat(50)+'Full message ends here.'};
    fixture.componentInstance.viewVisitRequest(long); fixture.detectChanges(); const root=fixture.nativeElement as HTMLElement;
    await renderDetails(fixture);
    expect(root.querySelector('.visit-detail-contact')?.textContent).toBe(long.tenant_email);
    expect(root.querySelector('.owner-visit-details .booking-notes p')?.textContent).toBe(long.message); fixture.destroy();
  });
  it.each(['room 101','Room 101','Bedspace r7'])('does not duplicate room prefixes for %s', async room_number => {
    const fixture=create(); fixture.componentInstance.viewVisitRequest({...visit,room_number}); fixture.detectChanges();
    await renderDetails(fixture);
    const room=(fixture.nativeElement as HTMLElement).querySelector('.visit-detail-room strong')!.textContent!;
    expect(room).toContain(room_number); expect(room.toLowerCase()).not.toContain('room room'); expect(room).not.toContain('Room Bedspace'); fixture.destroy();
  });
  it.each([['09:30','9:30 AM'],['14:00:00','2:00 PM'],['00:00:00','12:00 AM'],['12:00:00','12:00 PM'],['23:45:00','11:45 PM'],[undefined,'Not specified']])('formats preferred time %s as %s', async (time,expected) => {
    const fixture=create(); fixture.componentInstance.viewVisitRequest({...visit,preferred_visit_time:time}); fixture.detectChanges();
    await renderDetails(fixture);
    expect((fixture.nativeElement as HTMLElement).querySelector('.visit-detail-time strong')?.textContent).toBe(expected); fixture.destroy();
  });
  it('keeps missing-information fallbacks and hides decision actions for processed requests', async () => {
    const fixture=create(), dashboard=fixture.componentInstance;
    for(const status of ['approved','declined']) {
      dashboard.viewVisitRequest({...visit,status,message:'',preferred_visit_date:undefined,preferred_visit_time:undefined}); fixture.detectChanges();
      await renderDetails(fixture);
      const dialog=(fixture.nativeElement as HTMLElement).querySelector('.owner-visit-details')!;
      expect(dialog.querySelector('.visit-detail-decision-actions')).toBeNull(); expect(dialog.querySelector('header .visit-message')).not.toBeNull();
      expect(dialog.textContent).toContain('Not specified'); expect(dialog.querySelector('.booking-notes')).toBeNull();
    }
    (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('.visit-details-modal .modal-close')!.click(); fixture.detectChanges();
    expect(dashboard.selectedVisitRequest()).toBeNull(); fixture.destroy();
  });
  it('retains the existing action handlers and disabled state during approval', async () => {
    const fixture=create(), dashboard=fixture.componentInstance; dashboard.viewVisitRequest(visit); fixture.detectChanges();
    await renderDetails(fixture);
    const approve=vi.spyOn(dashboard,'updateVisitStatus').mockImplementation(()=>{}), message=vi.spyOn(dashboard,'messageTenant').mockImplementation(()=>{});
    const root=fixture.nativeElement as HTMLElement;
    root.querySelector<HTMLButtonElement>('header .visit-message')!.click(); expect(message).toHaveBeenCalledWith(2, visit);
    root.querySelector<HTMLButtonElement>('.visit-detail-decision-actions .approve')!.click(); expect(approve).toHaveBeenCalledWith([1],'approved');
    dashboard.updatingVisits.set(true); fixture.detectChanges(); expect(root.querySelector<HTMLButtonElement>('.visit-detail-decision-actions .approve')!.disabled).toBe(true);
    expect(root.querySelector<HTMLButtonElement>('.visit-detail-decision-actions .reject')!.disabled).toBe(true); fixture.destroy();
  });
});
