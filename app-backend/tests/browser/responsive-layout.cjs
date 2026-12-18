// Browser layout smoke tests using installed Edge, built Angular assets, and mock API data.
// Run: npm run test:browser (no application database is accessed).
const assert = require('node:assert/strict');
const browserSessionFixture = require('./browser-session-fixture.cjs');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');
const { spawn } = require('node:child_process');
const { manilaToday } = require('../../src/features/payments/rent-reminders');

const assets = path.resolve(__dirname, '../../../app-ui/dist/app-ui/browser');
const artifacts = path.resolve(__dirname, '../../artifacts/responsive');
const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const persistentPopupCheck = require('./persistent-popup-check.cjs');
const smokeOnly = process.argv.length===2 || process.argv.includes('--smoke-only');
const skeletonsOnly=process.argv.includes('--skeletons-only');
const skeletonScenario=require('./skeleton-loading-scenario.cjs');
const messageHeaderIconsOnly=process.argv.includes('--message-header-icons-only');
const messageHeaderIconsScenario=require('./message-header-icons-scenario.cjs');
const usersOnly = process.argv.includes('--users-only');
const recordFiltersOnly = process.argv.includes('--record-filters-only') || process.argv.includes('--browse-search-only') || process.argv.includes('--visit-filters-only');
const recordFiltersScenario = require('./dashboard-filter-pattern-scenario.cjs');
const adminOnly = process.argv.includes('--admin-only');
const propertiesOnly = process.argv.includes('--properties-only');
const overviewOnly = process.argv.includes('--overview-only');
const ownerOverviewOnly = process.argv.includes('--owner-overview-only');
const adminOverviewLayoutOnly = process.argv.includes('--admin-overview-layout-only');
const adminOverviewLayoutScenario = require('./admin-overview-layout-scenario.cjs');
const sessionExpiryOnly = process.argv.includes('--session-expiry-only');
const sessionExpiryScenario = require('./session-renewal-scenario.cjs');
const systemImprovementsOnly = process.argv.includes('--system-improvements-only');
const systemImprovementsScenario = require('./system-improvements-scenario.cjs');
const profilePhotosOnly = process.argv.includes('--profile-photos-only');
const photoPreparationOnly = process.argv.includes('--photo-preparation-only');
const photoPreparationScenario = photoPreparationOnly ? require('./photo-preparation-scenario.cjs') : null;
const profilePhotosScenario = require('./profile-photos-scenario.cjs');
const recordAvatarsOnly = process.argv.includes('--record-avatars-only');
const recordAvatarsScenario = require('./record-avatars-scenario.cjs');
let sessionExpiryMode = 'normal';
let ownerOverviewMode = 'normal';
let ownerOverviewPolls = 0;
const headersOnly = process.argv.includes('--headers-only');
const dockedHeaderOnly=process.argv.includes('--docked-header-only');
const dockedHeaderScenario=require('./docked-dashboard-header-scenario.cjs');
const roomsOnly = process.argv.includes('--rooms-only');
const propertyViewsOnly = process.argv.includes('--property-views-only');
const ownerPropertyLifecycleOnly=process.argv.includes('--owner-property-lifecycle-only');
const ownerPropertyLifecycleScenario=require('./owner-property-lifecycle-scenario.cjs');
const inventoryViewsOnly = process.argv.includes('--inventory-views-only') || propertyViewsOnly;
const roomDialogsOnly = process.argv.includes('--room-dialogs-only');
let roomEditorWrites=[];
const capacityOnly = process.argv.includes('--capacity-only');
const roomFiltersOnly = process.argv.includes('--room-filters-only');
const bookingsOnly = process.argv.includes('--bookings-only');
const visitDetailsOnly = process.argv.includes('--visit-details-only');
const ownerVisitDeletionOnly = process.argv.includes('--owner-visit-deletion-only');
const transientStaysOnly=process.argv.includes('--transient-stays-only');
const transientStayScenario=require('./transient-stay-scenario.cjs');
const reservationPaymentsOnly=process.argv.includes('--reservation-payments-only');
const permitRenewalsOnly=process.argv.includes('--permit-renewals-only');
const privacyOnly=process.argv.includes('--privacy-only');
const privacyScenario=require('./privacy-scenario.cjs');
const bookingRequestOnly=process.argv.includes('--booking-request-only');
const bookingRequestScenario=require('./booking-request-scenario.cjs');
const accountSecurityOnly=process.argv.includes('--account-security-only');
const accountSecurityScenario=require('./account-security-scenario.cjs');
const permitRenewalScenario=require('./permit-renewal-scenario.cjs');
const reservationPaymentScenario=require('./reservation-payment-scenario.cjs');
const ownerVisitDeletionScenario = require('./owner-visit-deletion-scenario.cjs');
const leasesOnly = process.argv.includes('--leases-only');
const addLeaseLayoutOnly = process.argv.includes('--add-lease-layout-only');
const invitationPhotosOnly = process.argv.includes('--invitation-photos-only');
const invitationLayoutOnly = process.argv.includes('--invitation-layout-only') || invitationPhotosOnly;
const leaseInvitationsOnly = process.argv.includes('--lease-invitations-only') || invitationLayoutOnly;
let invitedLease=null,invitationClaimed=false,invitationActions=[],invitationLong=false;
const tenantBookingArchiveOnly = process.argv.includes('--tenant-booking-archive-only');
const tenantVisitArchiveOnly = process.argv.includes('--tenant-visit-archive-only');
const tenantVisitArchiveScenario = require('./tenant-visit-archive-scenario.cjs');
const tenantBookingArchiveScenario = require('./tenant-booking-archive-scenario.cjs');
const tenantBookingsOnly = process.argv.includes('--tenant-bookings-only') || tenantBookingArchiveOnly;
const propertyDiscoveryOnly = process.argv.includes('--property-discovery-only');
const propertyDiscoveryScenario = require('./property-discovery-scenario.cjs');
const browseMessagesOnly = process.argv.includes('--browse-messages-only');
const dashboardOwnerMessagesOnly = process.argv.includes('--dashboard-owner-messages-only');
const dashboardOwnerMessageScenario = require('./dashboard-owner-message-scenario.cjs');
const dashboardTenantMessagesOnly = process.argv.includes('--dashboard-tenant-messages-only');
const dashboardTenantMessageScenario = require('./dashboard-tenant-message-scenario.cjs');
const requestConfirmationsOnly = process.argv.includes('--request-confirmations-only');
const requestConfirmationsScenario = require('./request-confirmations-scenario.cjs');
const browseMessageScenario = require('./browse-message-scenario.cjs');
const savedRoomsOnly = process.argv.includes('--saved-rooms-only');
const savedRoomsScenario = require('./saved-rooms-scenario.cjs');
const tenantBrowseOnly = process.argv.includes('--tenant-browse-only') || savedRoomsOnly || propertyDiscoveryOnly || browseMessagesOnly;
const propertyCreateOnly = process.argv.includes('--property-create-only');
const sidebarCleanupOnly = process.argv.includes('--sidebar-cleanup-only');
const adminNotificationsOnly = process.argv.includes('--admin-notifications-only');
const ownerPhotosOnly = process.argv.includes('--owner-photos-only');
const paymentEditorsOnly = process.argv.includes('--payment-editors-only');
const maintenanceOnly = process.argv.includes('--maintenance-only');
const maintenanceScenario = require('./maintenance-scenario.cjs');
const homeOnly = process.argv.includes('--home-only');
const homeScenario = require('./home-scenario.cjs');
const loginOnly = process.argv.includes('--login-only');
const loginScenario = require('./login-layout-scenario.cjs');
const signupOnly = process.argv.includes('--signup-only');
const signupScenario = require('./signup-layout-scenario.cjs');
const receiptsOnly = process.argv.includes('--receipts-only');
const acknowledgmentsOnly = process.argv.includes('--acknowledgments-only');
const acknowledgmentScenario = require('./payment-acknowledgment-scenario.cjs');
const receiptScenario = require('./receipt-payments-scenario.cjs');
const ownerPaymentsLayoutOnly = process.argv.includes('--owner-payments-layout-only');
const ownerPaymentsLayoutScenario = require('./owner-payments-layout-scenario.cjs');
const receivingAccountsOnly=process.argv.includes('--receiving-accounts-only');
const receivingAccountsScenario=require('./receiving-accounts-scenario.cjs');
const tenantPaymentsLayoutOnly = process.argv.includes('--tenant-payments-layout-only');
const tenantPaymentsLayoutScenario = require('./tenant-payments-layout-scenario.cjs');
const mobileSelectOnly = process.argv.includes('--mobile-select-only');
const mobileSelectScenario = require('./mobile-select-scenario.cjs');
const brandingOnly = process.argv.includes('--branding-only');
const brandingScenario = require('./branding-scenario.cjs');
const roomCreateOnly = process.argv.includes('--room-create-only');
const roomCreateScenario = require('./room-create-scenario.cjs');
const roomDeleteOnly = process.argv.includes('--room-delete-only');
const roomDeleteScenario = require('./room-deletion-scenario.cjs');
const liveDataOnly = process.argv.includes('--live-data-only');
const liveDataScenario = require('./live-data-scenario.cjs');
let linkedMerchantReady = false;
let browseWaitlistIds=[];
const tenantBookingDeletionsOnly = process.argv.includes('--tenant-booking-deletions-only');
let tenantDeletionRows=[],tenantDeletionWrites=[],tenantDeletionCancels=[];
const tenantLeasesOnly = process.argv.includes('--tenant-leases-only');
let tenantLeaseRows = [], tenantLeaseMessageTargets = [], tenantLeasePaymentWrites = [];
const ownerBookingDetailsOnly = process.argv.includes('--owner-booking-details-only');
const bookingLifecycleOnly = process.argv.includes('--booking-lifecycle-only');
const bookingQueueOnly = process.argv.includes('--booking-queue-only');
const tenantOverviewOnly = process.argv.includes('--tenant-overview-only');
const tenantOverviewScenario = require('./tenant-overview-scenario.cjs');
const utilitiesOnly = process.argv.includes('--utilities-only');
const depositsOnly = process.argv.includes('--deposit-payments-only');
const monthlyInvoicesOnly = process.argv.includes('--monthly-invoices-only');
const monthlyInvoiceScenario = require('./monthly-invoice-scenario.cjs');
const depositScenario = require('./deposit-payments-scenario.cjs');
const ownerRecordPaymentOnly = process.argv.includes('--owner-record-payment-only');
const ownerRecordPaymentScenario = require('./owner-record-payment-scenario.cjs');
const utilityScenario = require('./utility-billing-scenario.cjs');
const paymentNotificationsOnly = process.argv.includes('--payment-notifications-only');
const paymentNotificationsScenario = require('./payment-notifications-scenario.cjs');
const bookingQueueScenario = require('./booking-queue-scenario.cjs');
const bookingRecordActionsOnly = process.argv.includes('--booking-record-actions-only') || process.argv.includes('--booking-delete-buttons-only');
const sidebarNotificationsOnly = process.argv.includes('--sidebar-notifications-only');
const recordActivityOnly = process.argv.includes('--record-activity-only');
const ownerFeedbackOnly = process.argv.includes('--owner-feedback-only');
const messagesOnly = process.argv.includes('--messages-only');
const messageComposeOnly = process.argv.includes('--message-compose-only');
const messageInboxOnly = process.argv.includes('--message-inbox-only');
const messageInboxScenario = require('./messaging-inbox-scenario.cjs');
const messageInboxState = {archived:false,deleted:false,actions:[]};
const messageComposeScenario = require('./message-compose-scenario.cjs');
const messageComposeWrites = [], messageComposeTargets = [];
const tenantVisitLayoutOnly = process.argv.includes('--tenant-visit-layout-only');
const tenantVisitActionsOnly = process.argv.includes('--tenant-visit-actions-only') || tenantVisitLayoutOnly;
let tenantVisitRows = [], tenantVisitWrites = [], tenantVisitMessageTargets = [], tenantVisitEdits = [];
let activityPhase = 0;
const tableHeadersOnly = process.argv.includes('--table-headers-only');
let tableHeaderOverflow=false;
let actionBookings=[],actionWrites=[];
let lifecycleBookings=[],lifecycleLeases=[],lifecycleWrites=[],lifecycleDeletes=[];
const lifecycleRoom=()=>({...rooms[0],capacity:5,leased_occupants:lifecycleLeases.filter(lease=>lease.status==='active').reduce((sum,lease)=>sum+Number(lifecycleBookings.find(record=>record.id===lease.booking_id)?.number_of_occupants||0),0),available_slots:Math.max(0,5-lifecycleLeases.filter(lease=>lease.status==='active').reduce((sum,lease)=>sum+Number(lifecycleBookings.find(record=>record.id===lease.booking_id)?.number_of_occupants||0),0))});
let ownerBookingDetailLong = false, ownerBookingDetailStatus = 'pending';
let tenantPreviewUrl = '', tenantCancellations = [];
let leaseWrites = [], addedLeases = [], leaseDeletes = [], leaseEnds = [], leaseReactivations = [], leaseEdits = [], leaseOverrides = new Map(), deletedLeaseIds = new Set();
let overviewMode = 'normal';
let visitDetailsLong = false;
const owner = { id: 1, full_name: 'Alex Property Owner', email: 'owner@example.com', role: 'owner' };
const accountDocumentImage = index => 'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1800" viewBox="0 0 1200 1800"><rect width="1200" height="1800" fill="#f4f8f5"/><rect x="80" y="90" width="1040" height="270" rx="25" fill="#176b65"/><text x="140" y="255" font-family="Arial" font-size="78" fill="white">${index ? 'BUSINESS DOCUMENT '+index : 'GOVERNMENT ID'}</text><rect x="100" y="470" width="1000" height="35" fill="#9db5aa"/><rect x="100" y="570" width="800" height="35" fill="#9db5aa"/><rect x="100" y="670" width="900" height="35" fill="#9db5aa"/><rect x="100" y="850" width="1000" height="750" rx="20" fill="#d9e8df"/></svg>`);
const accounts = Array.from({ length:31 },(_,i) => ({ id:i+1,full_name:i === 0 ? 'Maria Santos' : i === 1 ? 'Alex Owner With A Longer Full Name For Mobile Layout' : `Registered User ${i+1}`,email:i === 0 ? 'maria.santos@example.com' : i === 1 ? 'alex.owner.with.a.long.email.address@example.com' : `user${i+1}@example.com`,role:['tenant','owner','admin'][i%3],is_active:i%4 !== 0,owner_verification_status:['pending','approved','rejected'][Math.floor(i/3)%3],phone_number:'09171234567',created_at:'2026-10-01T04:30:00Z',...(i%3 === 1 && i !== 7 ? { government_id_image:accountDocumentImage(0),business_documents:Array.from({ length:5 },(_,index) => accountDocumentImage(index+1)),permit_image:accountDocumentImage(1) } : {}),...(i === 1 ? { profile_image:accountDocumentImage(6) } : {}) }));
const property = { id: 1, name: 'Estancia Cozy Boarding House', address_line: 'Main Street', barangay: 'Estancia', municipality: 'Kalibo', province: 'Aklan', status: 'approved', rules: 'No smoking. Quiet hours after 10 PM.', permit_images: ['data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jGmEAAAAASUVORK5CYII='] };
const adminProperties = Array.from({ length:18 },(_,index) => ({ ...property,id:index+1,name:index === 0 ? 'Estancia Cozy Boarding House With A Longer Property Name' : `Boarding House ${index+1}`,status:['pending','approved','suspended'][index%3],owner_name:owner.full_name,owner_email:'alex.owner.with.a.long.email.address@example.com',owner_phone_number:'09171234567',email:'property@example.com',contact_number:'09171234567',room_count:2,available_room_count:1,pending_booking_count:3,created_at:'2026-10-01T04:30:00Z',description:'A comfortable property with reliable services for students and professionals. '.repeat(8),rules:'No smoking.\nQuiet hours after 10 PM.\n'+ 'Please respect shared spaces and follow the property policies.\n'.repeat(12),permit_images:[accountDocumentImage(1),accountDocumentImage(2)] }));
// This scenario navigates recent records, so its synthetic dates must remain
// inside the activity window regardless of when the browser checks run.
if (adminOverviewLayoutOnly) {
  const recentDate = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  accounts.forEach(account => { account.created_at = recentDate; });
  accounts[28].account_type = 'manager';
  accounts[25].onboarding_profile = { applicantType:'manager' };
  adminProperties.forEach(property => { property.created_at = recentDate; });
}
let adminPropertyRecords = [];
let propertyWrites = [];
const rooms = Array.from({ length: 6 }, (_, i) => ({ id: i + 1, boarding_house_id: 1, boarding_house_name: property.name, room_number: String(101 + i), monthly_rate: 1500, capacity: 2, available_slots: 2, status: 'available', room_type: 'double', description: 'Comfortable room with Wi-Fi and natural light.', image_urls: [], rules: property.rules }));
const filterRoomFixtures = Array.from({ length:24 },(_,index) => {
  const variant = index % 4;
  const base = [
    { room_number:'101',boarding_house_id:1,boarding_house_name:'BHMS Main',room_type:'bedspace',monthly_rate:1500,capacity:5,available_slots:5,property_amenities:['Free Wi-Fi','Utilities Included'] },
    { room_number:'102',boarding_house_id:1,boarding_house_name:'BHMS Main',room_type:'single',monthly_rate:3000,capacity:2,available_slots:1,property_amenities:['Free Wi-Fi'] },
    { room_number:'201',boarding_house_id:2,boarding_house_name:'ABL Sports Complex',room_type:'double',monthly_rate:5000,capacity:2,available_slots:0,property_amenities:['Utilities Included'] },
    { room_number:'202',boarding_house_id:2,boarding_house_name:'ABL Sports Complex',room_type:'bedspace',monthly_rate:1000,capacity:5,available_slots:2,property_amenities:[],description:'Wi-Fi not included in the rate.' },
  ][variant];
  return { ...rooms[0],...base,id:index+1,room_number:`${base.room_number}-${index+1}`,leased_occupants:base.capacity-base.available_slots };
});
const upcomingMoveIn = new Date(Date.now() + 86400000).toISOString().slice(0,10);
const bookings = Array.from({ length: bookingsOnly ? 24 : 12 }, (_, i) => ({ ...rooms[i % rooms.length], id: i + 1, tenant_id: 2, tenant_name: 'Maria Santos', tenant_email: 'maria.santos@example.com', booking_reference: `BK-1790702371234567-${101 + i}`, move_in_date: upcomingMoveIn, status: ['pending', 'confirmed', 'rejected'][i % 3], number_of_occupants: 1, length_of_stay_months: 6, primary_purpose: 'student', created_at: '2026-10-02T08:00:00Z' }));
if (bookingsOnly) bookings[1].move_in_date = '2020-01-01';
const visits = bookings.map((booking, i) => ({ ...booking, owner_name: owner.full_name, owner_email: owner.email, status: ['pending', 'approved', 'declined'][i % 3], preferred_visit_date: '2026-10-05', preferred_visit_time: '14:00', message: 'I would like to view this room.' }));
const payments = bookings.map((booking, i) => ({ ...booking, booking_id: booking.id, amount: 1500, payment_for: 'rent', payment_method: 'gcash', payment_status: i === 0 ? 'pending' : 'paid', submitted_by_role: 'tenant', rent_month: '2026-10', reference_number: '1234567890123', gcash_account_name: owner.full_name, gcash_number: '09171234567' }));
const leases = bookings.map((booking, index) => ({ ...booking, edit_version: 'a'.repeat(32), booking_id: booking.id, room_id: index % rooms.length + 1, booking_status: 'confirmed', status: 'active', start_date: '2026-10-01', end_date: null, address_line: property.address_line, barangay: property.barangay, municipality: property.municipality, province: property.province, tenant_phone: '09171234567', deposit_amount: 1500, house_rules_accepted: true, property_rules: property.rules, notes: 'Please provide a desk.', due_day: 1, billing_month: '2026-10', current_due_date: '2026-10-01', current_payment_status: ['paid','unpaid','overdue','pending'][index % 4] }));
const reminderDate = manilaToday(new Date(Date.now() + 3 * 86400000));
// Exercise compact layouts with references of the same length returned by the API.
for(const [prefix,records] of [['PRP',[property,...adminProperties]],['ROM',rooms],['VIS',visits],['PAY',payments],['LSE',leases]]){
  records.forEach(row=>{row.public_reference=prefix+'-'+row.id.toString(16).toUpperCase().padStart(24,'A');});
}
accounts.forEach(row=>{row.public_id='12345678-1234-4abc-abcd-'+row.id.toString(16).padStart(12,'0');});
const rentReminder = { id: `99:${reminderDate.slice(0,7)}`, reminder_key: `99:${reminderDate}:180000:soon`, booking_id: 99, lease_id: 99, booking_reference: 'BK-reminder-layout', boarding_house_name: property.name, room_number: '109', rent_month: reminderDate.slice(0,7), due_date: reminderDate, days_until_due: 3, amount: 1800, remaining_amount: 1800, status: 'unpaid', can_pay: true, payment_id: null, payment_provider: null, has_unallocated_payments: false, message: `${property.name}: your monthly room fee is due in 3 days. Review and approve your GCash payment.` };
let currentRole = 'owner';
let currentTab = '';
let ownerRecordsMode = 'normal';
let gatewayMode = false;
let userDeletionBlockedMode = false;
const mockInactiveUserIds = new Set();
let userAccountWrites = [];
let extraMockUsers = [];

function ownerRecords(endpoint, records) {
  if (currentRole !== 'owner' || currentTab !== endpoint || ownerRecordsMode === 'normal') return records;
  if (ownerRecordsMode === 'empty') return [];
  return Array.from({ length: 60 }, (_, index) => ({ ...records[index % records.length], id: index + 1,
    ...(inventoryViewsOnly && endpoint === 'rooms' ? [
      {capacity:5,available_slots:5,leased_occupants:0,monthly_rate:3000},
      {capacity:1,available_slots:0,leased_occupants:1,monthly_rate:8000},
      {capacity:13,available_slots:13,leased_occupants:0,monthly_rate:1234},
      {capacity:13,available_slots:7,leased_occupants:6,monthly_rate:12000},
    ][index%4] : {}),
    ...(inventoryViewsOnly && index % 2 && endpoint === 'properties' ? { name:'Estancia Cozy Boarding House with a Longer Property Name',owner_name:'Alex Property Owner with a Longer Account Name' } : {}),
    ...(propertyViewsOnly && endpoint === 'properties' && index>0 ? {permit_workflow_enabled:true,...[
      {permit_status:'needs_verification',permit_can_accept_new_requests:false},
      {permit_status:'needs_verification',permit_renewal_pending:true,permit_can_accept_new_requests:false},
      {permit_status:'needs_verification',permit_correction_needed:true,permit_can_accept_new_requests:false},
      {permit_status:'valid',permit_can_accept_new_requests:true},
    ][(index-1)%4]} : {}),
    ...((inventoryViewsOnly||roomDialogsOnly) && index % 2 && endpoint === 'rooms' ? { room_number:'North Wing Premium Room 102',boarding_house_name:'Estancia Cozy Boarding House with a Longer Property Name',description:'A longer room description that should stay neatly contained in its card without hiding the record actions.' } : {}),
    ...((inventoryViewsOnly||roomDialogsOnly) && index === 0 && endpoint === 'rooms' ? { description:'Bright furnished room with natural light, reliable Wi-Fi and shared amenities.\n'.repeat(20)+'Full room description ends here.',image_urls:[accountDocumentImage(1),accountDocumentImage(2)] } : {}),
  }));
}

function responseRecords(url,request = {}) {
  if(tenantVisitArchiveOnly){const result=tenantVisitArchiveScenario.response(new URL(url).pathname,request);if(result!==undefined)return result;}
  if(tenantBookingArchiveOnly){const result=tenantBookingArchiveScenario.response(new URL(url).pathname,request);if(result!==undefined)return result;}
  if(recordAvatarsOnly&&!request.avatarResponse)return recordAvatarsScenario.enrich(responseRecords(url,{...request,avatarResponse:true}),property.permit_images[0]);
  const endpoint = new URL(url).pathname.replace(/^(\/api\/users\/)12345678-1234-4abc-abcd-([a-f0-9]{12})$/, (_match,prefix,id)=>prefix+parseInt(id,16));
  if(endpoint==='/api/property-team/message-audience'){
    const {ownerId,record}=JSON.parse(request.postData);
    const hasManager=!(dashboardOwnerMessagesOnly && record?.kind==='booking');
    return {owner:{id:Number(ownerId),full_name:'Garden Owner',role:'owner'},hasManager,canReply:hasManager};
  }
  if(receivingAccountsOnly){const result=receivingAccountsScenario.response(endpoint,request);if(result!==undefined)return result;}
  if(ownerPropertyLifecycleOnly){const result=ownerPropertyLifecycleScenario.response(endpoint,request);if(result!==undefined)return result;}
  const ownerPropertyCheck=endpoint.match(/^\/api\/boarding-houses\/owner\/(\d+)\/deletion-check$/);
  if(ownerPropertyCheck){const id=Number(ownerPropertyCheck[1]);return {property:{...property,id,owner_deactivated:false},canDelete:id!==1,linkedRecordCounts:{rooms:id===1?rooms.length:0}};}
  if(photoPreparationOnly){const result=photoPreparationScenario.response(endpoint,request,property.permit_images[0]);if(result!==undefined)return result;}
  if(acknowledgmentsOnly){const result=acknowledgmentScenario.response(endpoint,request);if(result!==undefined)return result;}
  if(privacyOnly){const result=privacyScenario.response(endpoint,request);if(result!==undefined)return result;}
  if(bookingRequestOnly){const result=bookingRequestScenario.response(endpoint,request,property.permit_images[0]);if(result!==undefined)return result;}
  if(accountSecurityOnly){const result=accountSecurityScenario.response(endpoint,request);if(result!==undefined)return result;}
  if(permitRenewalsOnly){const result=permitRenewalScenario.response(endpoint,request);if(result!==undefined)return result;}
  if(transientStaysOnly){const result=transientStayScenario.response(endpoint,request);if(result!==undefined)return result;}
  if(reservationPaymentsOnly){const result=reservationPaymentScenario.response(endpoint,request);if(result!==undefined)return result;}
  if(ownerVisitDeletionOnly){const result=ownerVisitDeletionScenario.response(endpoint,request);if(result!==undefined)return result;}
  if(requestConfirmationsOnly){const result=requestConfirmationsScenario.response(endpoint,request);if(result!==undefined)return result;}
  if(dashboardOwnerMessagesOnly){const result=dashboardOwnerMessageScenario.response(endpoint,request);if(result!==undefined)return result;}
  if(dashboardTenantMessagesOnly){const result=dashboardTenantMessageScenario.response(endpoint,request);if(result!==undefined)return result;}
  if((tenantVisitActionsOnly || tenantBookingsOnly) && /^\/api\/messages\/contacts\/\d+$/.test(endpoint))return {id:Number(endpoint.split('/').at(-1)),full_name:owner.full_name,role:'owner'};
  if(browseMessagesOnly){const result=browseMessageScenario.response(endpoint,request,tenantPreviewUrl);if(result!==undefined)return result;}
  if(propertyDiscoveryOnly){const result=propertyDiscoveryScenario.response(endpoint,request,tenantPreviewUrl);if(result!==undefined)return result;}
  if(savedRoomsOnly){const result=savedRoomsScenario.response(endpoint,request);if(result!==undefined)return result;}
  if(endpoint==='/api/rooms/saved')return {roomIds:[]};
  if(monthlyInvoicesOnly||tenantPaymentsLayoutOnly||receiptsOnly){const result=monthlyInvoiceScenario.response(endpoint,request);if(result!==undefined)return result;}
  if(utilitiesOnly){const result=utilityScenario.response(endpoint,request,currentRole);if(result!==undefined)return result;}
  if(paymentNotificationsOnly){const result=paymentNotificationsScenario.response(endpoint,request);if(result!==undefined)return result;}
  if(endpoint.startsWith('/api/payments/monthly-bills')&&!tenantOverviewOnly)return [];
  if(depositsOnly){const result=depositScenario.response(endpoint,request);if(result!==undefined)return result;}
  if(endpoint.startsWith('/api/payments/deposits'))return [];
  if(ownerRecordPaymentOnly){const result=ownerRecordPaymentScenario.response(endpoint,request);if(result!==undefined)return result;}

  if(ownerPaymentsLayoutOnly && endpoint==='/api/payments/utilities')return ownerPaymentsLayoutScenario.response(endpoint,request,tenantPreviewUrl);
  if(endpoint.startsWith('/api/payments/utilities'))return [];
  if(tenantOverviewOnly){const result=tenantOverviewScenario.response(endpoint,request);if(result!==undefined)return result;}
  if(bookingQueueOnly){const result=bookingQueueScenario.response(endpoint,request);if(result!==undefined)return result;}
  if(systemImprovementsOnly){const result=systemImprovementsScenario.response(endpoint,request,{accounts,payments,photo:property.permit_images[0]});if(result!==undefined)return result;}
  if(profilePhotosOnly){const result=profilePhotosScenario.response(endpoint,request,{photo:property.permit_images[0]});if(result!==undefined)return result;}
  if(endpoint==='/api/dashboard/revision')return liveDataOnly ? liveDataScenario.response(endpoint) : Object.fromEntries(['users','properties','rooms','bookings','visits','payments','leases','maintenance','billingDay'].map(key=>[key,String(Math.floor(Date.now()/5000))]));
  if((tenantPaymentsLayoutOnly || mobileSelectOnly) && (endpoint==='/api/payments'||endpoint==='/api/payments/options'||endpoint==='/api/payments/reminders'||/^\/api\/payments\/\d+$/.test(endpoint)))return tenantPaymentsLayoutScenario.response(endpoint,request,tenantPreviewUrl);
  if(ownerPaymentsLayoutOnly && (endpoint==='/api/payments'||/^\/api\/payments\/\d+$/.test(endpoint)))return ownerPaymentsLayoutScenario.response(endpoint,request,tenantPreviewUrl);
  if(receiptsOnly && (endpoint==='/api/payments'||endpoint==='/api/payments/options'||endpoint==='/api/payments/91'))return receiptScenario.response(endpoint,request);
  if(loginOnly && endpoint==='/api/auth/login')return {message:'Email or password is incorrect. Please try again.'};
  if(signupOnly && ['/api/auth/signup','/api/auth/owner-onboarding/register'].includes(endpoint))return {challenge:'fixture-registration',message:'Check your email for a verification code.'};
  if(signupOnly && endpoint==='/api/auth/verify-registration')return {message:'Incorrect code. Try again.'};
  if(roomDeleteOnly && (['/api/boarding-houses/mine','/api/rooms/mine'].includes(endpoint)||/^\/api\/rooms\/\d+(\/deletion-check)?$/.test(endpoint)))return roomDeleteScenario.response(endpoint,request);
  if(liveDataOnly&&request.method==='GET'&&['/api/rooms','/api/rooms/mine','/api/boarding-houses','/api/boarding-houses/mine','/api/boarding-houses/manage','/api/users','/api/bookings'].includes(endpoint))return liveDataScenario.response(endpoint);
  if(roomCreateOnly && (['/api/boarding-houses/mine','/api/rooms/mine'].includes(endpoint)||request.method==='POST'&&['/api/rooms','/api/images'].includes(endpoint)||request.method==='PUT'&&/^\/api\/rooms\/\d+$/.test(endpoint)))return roomCreateScenario.response(endpoint,request,tenantPreviewUrl);
  if(homeOnly && ['/api/boarding-houses','/api/rooms'].includes(endpoint))return homeScenario.response(endpoint,'/uploads/room/home-preview.png');
  if(endpoint.startsWith('/api/maintenance'))return maintenanceScenario.response(endpoint,request);
  if(endpoint.endsWith('/rooms/waitlist/mine'))return {roomIds:browseWaitlistIds,emailAvailable:true};
  if(/\/rooms\/\d+\/waitlist$/.test(endpoint)){
    const roomId=Number(endpoint.split('/').at(-2)),joined=request.method==='POST';
    if(joined){assert.equal(JSON.parse(request.postData).consent,true);browseWaitlistIds=[...new Set([...browseWaitlistIds,roomId])];}
    else browseWaitlistIds=browseWaitlistIds.filter(id=>id!==roomId);
    return {roomId,joined};
  }
  if(tenantBrowseOnly && endpoint.endsWith('/rooms'))return Array.from({length:8},(_,i)=>({...rooms[i%rooms.length],id:String(i+1),owner_id:'1',room_number:i===1?'room 102':String(101+i),room_type:i%2?'double':'bedspace',boarding_house_name:i===1?'Estancia Boarding House With A Longer Registered Property Name':property.name,monthly_rate:1500+i*500,capacity:5,available_slots:i===1?0:i%2?3:5,barangay:i%2?'Tigayon':'Poblacion',address_line:i===0?'123 Extended Street Name With A Very Long Property Address For Responsive Layout Checks':'12 Mabini Street',municipality:'Kalibo',province:'Aklan',gender_restriction:i%2?'male':'female',description:i===0?'Bright furnished room with reliable Wi-Fi and natural light. '.repeat(20):i===1?'A comfortable room.':'Comfortable room with natural light and shared amenities.',image_urls:i%3?[tenantPreviewUrl,tenantPreviewUrl+'?photo=2']:[]}));
  if(tenantBookingDeletionsOnly){
    if(endpoint.endsWith('/bookings') && request.method==='GET')return tenantDeletionRows;
    if(endpoint.endsWith('/leases') && request.method==='GET')return [{...leases[0],id:61,booking_id:6,status:'cancelled'}];
    if(endpoint.endsWith('/payments/reminders'))return [];
    if(endpoint.endsWith('/bookings/mine/deletions') && request.method==='POST'){
      const body=JSON.parse(request.postData);tenantDeletionWrites.push(body);assert.equal(body.confirmDeletion,true);
      for(const record of body.bookings)assert(tenantDeletionRows.some(row=>row.id===record.id&&row.status===record.expectedStatus&&['cancelled','rejected'].includes(row.status))&&record.id!==6,'Delete only final, unlinked requests');
      const deletedIds=body.bookings.map(row=>row.id);tenantDeletionRows=tenantDeletionRows.filter(row=>!deletedIds.includes(row.id));return {deletedIds};
    }
    if(/\/bookings\/\d+\/cancel$/.test(endpoint) && request.method==='POST'){
      const id=Number(endpoint.split('/').at(-2));tenantDeletionCancels.push(id);const row=tenantDeletionRows.find(row=>row.id===id&&row.status==='pending');assert(row);row.status='cancelled';return row;
    }
  }
  if (tenantLeasesOnly) {
    if (endpoint.endsWith('/leases') && request.method === 'GET') return tenantLeaseRows;
    if (endpoint.endsWith('/payments/options')) return tenantLeaseRows.filter(row => row.status === 'active').map(row => ({booking_id:row.booking_id,booking_reference:row.booking_reference,room_number:row.room_number,boarding_house_name:row.boarding_house_name,monthly_rate:row.monthly_rate,start_month:'2026-01',gcash_account_name:owner.full_name,gcash_number:'09171234567',gateway_ready:false}));
    if (endpoint.includes('/payments') && request.method !== 'GET') { tenantLeasePaymentWrites.push({endpoint,method:request.method}); throw new Error('Lease review must not create or submit a payment'); }
    if (endpoint.endsWith('/messages/conversations') && request.method === 'POST') { tenantLeaseMessageTargets.push(JSON.parse(request.postData).contactId); return {id:1}; }
  }
  if (tenantVisitActionsOnly) {
    if (/\/visits\/mine\/\d+$/.test(endpoint) && request.method === 'PATCH') {
      const body = JSON.parse(request.postData), row = tenantVisitRows.find(row => row.id === Number(endpoint.split('/').pop()) && row.status === 'pending');
      tenantVisitEdits.push(body);
      assert(row, 'Only a pending request can be edited');
      assert.deepEqual(body.expected, { preferredVisitDate: row.preferred_visit_date?.slice(0, 10) || null, preferredVisitTime: row.preferred_visit_time || null, message: row.message ?? null });
      Object.assign(row, { preferred_visit_date: body.preferredVisitDate, preferred_visit_time: body.preferredVisitTime + ':00', message: body.message }); return row;
    }
    if (endpoint.endsWith('/messages/conversations') && request.method === 'POST') { tenantVisitMessageTargets.push(JSON.parse(request.postData).contactId); return {id:1}; }
    if (endpoint.endsWith('/visits') && request.method === 'GET') return tenantVisitRows;
    if (endpoint.endsWith('/visits/mine/cancel') && request.method === 'POST') {
      const body = JSON.parse(request.postData); tenantVisitWrites.push({action:'cancel',body});
      const changed = tenantVisitRows.filter(row=>body.ids.includes(row.id)&&row.status==='pending');
      changed.forEach(row=>row.status='cancelled'); return changed;
    }
    if (endpoint.endsWith('/visits/mine/bulk') && request.method === 'DELETE') {
      const body = JSON.parse(request.postData); tenantVisitWrites.push({action:'delete',body});
      const removed = tenantVisitRows.filter(row=>body.ids.includes(row.id)&&['declined','cancelled'].includes(row.status));
      tenantVisitRows=tenantVisitRows.filter(row=>!removed.includes(row));return removed.map(row=>({id:row.id}));
    }
  }
  if (recordActivityOnly && request.method === 'GET') {
    for (const [tab, records, id] of [['bookings', bookings, 901], ['visits', visits, 902], ['payments', payments, 903], ['leases', leases, 904]]) {
      if (endpoint.endsWith('/' + tab)) return activityPhase ? [{ ...records[0], id, tenant_name: 'Newly Received Tenant', booking_reference: `BK-NEW-${id}`, created_at: new Date().toISOString() }, ...records] : records;
    }
  }
  if(ownerOverviewOnly && currentRole==='owner') {
    if(ownerOverviewMode==='empty' && ['/boarding-houses/mine','/rooms/mine','/payments','/leases','/bookings','/visits'].some(path=>endpoint.endsWith(path)))return [];
    if(endpoint.endsWith('/payments'))return payments.map((p,index)=>({...p,boarding_house_id:1,paid_at: new Date(Date.UTC(new Date().getUTCFullYear(),new Date().getUTCMonth()-index%6,10)).toISOString(),amount:1500+index*500,payment_for:index===2?'deposit':index===4?'utility':'rent'}));
    if(endpoint.endsWith('/leases'))return leases.map(l=>({...l,current_remaining_amount:l.current_payment_status==='paid'?0:1500}));
  }
  if(roomDialogsOnly && request.method==='PUT' && /\/rooms\/\d+$/.test(endpoint))roomEditorWrites.push(request.postData);
  if(addLeaseLayoutOnly && endpoint.endsWith('/leases/tenant-status'))return{status:'invitation',emailConfigured:true};
  if(leaseInvitationsOnly){
    if(endpoint.endsWith('/leases/tenant-status'))return{status:'invitation',emailConfigured:true};
    if(endpoint.endsWith('/tenant-invitations/preview'))return{email:invitedLease.tenant_email,expires_at:'2099-01-01',leases:(invitationLong?Array.from({length:3},(_,i)=>({...invitedLease,id:90+i,boarding_house_name:'Estancia Boarding House With A Very Long Property Name For Responsive Review',room_number:'105-'+i,property_rules:('Quiet hours after 10 PM. Please respect shared spaces.\n').repeat(20)})):[invitedLease]).map(lease=>({...lease,room_image_urls:[tenantPreviewUrl,tenantPreviewUrl+'?photo=2']}))};
    if(endpoint.endsWith('/tenant-invitations/claim')){const body=JSON.parse(request.postData);invitationActions.push({action:'claim',body});invitationClaimed=true;currentRole='tenant';invitedLease={...invitedLease,status:'active',tenant_name:body.fullName,tenant_phone:body.phoneNumber};return{user:{id:3,full_name:body.fullName,email:invitedLease.tenant_email,role:'tenant'},accessToken:'claimed-tenant-test'};}
    if(endpoint.endsWith('/leases')&&request.method==='POST'){const body=JSON.parse(request.postData);leaseWrites.push(body);invitationClaimed=false;invitedLease={...leases[0],id:90,tenant_id:3,tenant_name:'Invited tenant',tenant_email:body.tenantEmail,room_id:1,room_number:'Room 101',boarding_house_name:property.name,status:'pending_verification',tenant_account_status:'pending_invitation',booking_reference:'LS-INVITED',rent_due_timing:body.rentDueTiming,rent_due_date:body.rentDueDate,start_date:body.startDate,end_date:body.endDate,monthly_rate:body.monthlyRate,invitation_delivery_status:'failed',invitation:{delivery_status:'failed'},current_payment_status:'not_due'};return invitedLease;}
    if(endpoint.endsWith('/90/invitation')&&request.method==='POST'){invitationActions.push({action:'resend'});invitedLease.invitation_delivery_status='sent';return{invitation:{delivery_status:'sent'}};}
    if(endpoint.endsWith('/90/invitation/cancel')&&request.method==='POST'){invitationActions.push({action:'cancel',body:JSON.parse(request.postData)});invitedLease.status='cancelled';return{id:90,status:'cancelled'};}
    if(endpoint.endsWith('/leases')&&request.method==='GET')return invitedLease?[invitedLease]:[];
  }
  if(bookingRecordActionsOnly && endpoint.endsWith('/bookings/owner-deletions') && request.method==='POST') {
    const body=JSON.parse(request.postData);actionWrites.push({action:'delete',body});const ids=body.bookings.map(record=>record.id);actionBookings=actionBookings.filter(record=>!ids.includes(record.id));return {deletedIds:ids};
  }
  if(bookingRecordActionsOnly && endpoint.endsWith('/bookings/owner-reviews') && request.method==='POST') {
    const body=JSON.parse(request.postData);actionWrites.push({action:'review',body});const ids=body.bookings.map(record=>record.id);actionBookings=actionBookings.map(record=>ids.includes(record.id)?{...record,status:body.status}:record);return {bookings:actionBookings.filter(record=>ids.includes(record.id)).map(record=>({id:record.id,status:record.status}))};
  }
  if(bookingRecordActionsOnly && endpoint.endsWith('/bookings'))return actionBookings;
  if(bookingLifecycleOnly&&/\/leases\/\d+\/end$/.test(endpoint)&&request.method==='POST'){
    const id=Number(endpoint.split('/').at(-2)),body=JSON.parse(request.postData);lifecycleWrites.push({id,body});
    const lease=lifecycleLeases.find(record=>record.id===id);
    lifecycleBookings=lifecycleBookings.map(record=>record.id===lease.booking_id?{...record,status:'completed'}:record);
    lifecycleLeases=lifecycleLeases.map(record=>record.id===id?{...record,status:'ended',end_date:body.endDate,booking_status:'completed'}:record);
    return lifecycleLeases.find(record=>record.id===id);
  }
  if(bookingLifecycleOnly&&request.method==='GET'&&endpoint.endsWith('/bookings'))return lifecycleBookings;
  if(bookingLifecycleOnly&&request.method==='GET'&&endpoint.endsWith('/leases'))return lifecycleLeases;
  if(bookingLifecycleOnly&&request.method==='GET'&&endpoint.endsWith('/rooms/mine'))return[lifecycleRoom()];
  if (currentRole === 'admin' && currentTab === 'overview' && overviewMode === 'empty' && ['/users','/boarding-houses/manage','/bookings'].some(path => endpoint.endsWith(path))) return [];
  if (endpoint.endsWith('/users')) return [...accounts,...extraMockUsers].map(account => mockInactiveUserIds.has(account.id) ? { ...account,is_active:false } : account);
  if (endpoint.endsWith('/users/deletion-check')) {
    const ids = new URL(url).searchParams.get('ids').split(',').map(Number);
    const checked = accounts.filter(account => ids.includes(account.id)).map(account => {
      const counts = userDeletionBlockedMode && account.id === 2 ? { properties:3,bookings:12,payments:4 } : {};
      return { ...account,is_active:mockInactiveUserIds.has(account.id) ? false : account.is_active,linkedRecords:Object.keys(counts),linkedRecordCounts:counts };
    });
    return { accounts:checked,canDelete:checked.every(account => !account.linkedRecords.length) };
  }
  if (/\/users\/\d+$/.test(endpoint) && request.method === 'PUT') {
    const id = Number(endpoint.split('/').at(-1)); mockInactiveUserIds.add(id); userAccountWrites.push({ id,body:JSON.parse(request.postData) });
    return { ...accounts.find(account => account.id === id),is_active:false };
  }
  if(ownerPhotosOnly && endpoint.includes('/boarding-houses'))return [{...property,description:'A comfortable boarding house with shared amenities and reliable services. '.repeat(5),rules:'No smoking.\nQuiet hours after 10 PM.\n'+'Please respect shared spaces and register visitors.\n'.repeat(18),permit_images:[tenantPreviewUrl,tenantPreviewUrl+'?property=2']}];
  if(ownerPhotosOnly && /\/rooms(?:\/mine)?$/.test(endpoint))return rooms.map(room=>({...room,image_urls:[tenantPreviewUrl,tenantPreviewUrl+'?room=2',tenantPreviewUrl+'?room=3']}));
  if(messageInboxOnly && endpoint.endsWith('/messages/contacts')) return [{id:3,full_name:'Unlinked Person',role:currentRole},{id:2,full_name:'Maria Santos',role:currentRole==='owner'?'tenant':'owner'}];
  if(messageInboxOnly && endpoint.endsWith('/messages/conversations/1') && request.method==='PATCH') {messageInboxState.archived=JSON.parse(request.postData).archived;messageInboxState.actions.push('archive');return {};}
  if(messageInboxOnly && endpoint.endsWith('/messages/conversations/1') && request.method==='DELETE') {assert.equal(JSON.parse(request.postData).confirmDeletion,true);messageInboxState.deleted=true;messageInboxState.actions.push('delete');return {};}
  if(messageInboxOnly && endpoint.endsWith('/messages/conversations') && request.method==='GET') return messageInboxState.deleted?[]:[{id:1,contact_id:2,contact_name:'Maria Santos',contact_role:currentRole==='owner'?'tenant':'owner',unread_count:0,updated_at:'2026-11-05T08:00:00Z',recipient_last_read_id:1,is_archived:messageInboxState.archived}];
  if(messageComposeOnly && endpoint.endsWith('/messages/contacts')) return [{id:2,full_name:'Maria Santos',role:currentRole==='owner'?'tenant':'owner'}];
  if(messageComposeOnly && endpoint.endsWith('/messages/conversations') && request.method==='POST') {messageComposeTargets.push(JSON.parse(request.postData).contactId);return {id:1};}
  if(messageComposeOnly && endpoint.endsWith('/messages/conversations/1/messages') && request.method==='POST') {const data=JSON.parse(request.postData);messageComposeWrites.push(data);return {id:2,sender_id:1,body:data.body,created_at:'2026-11-04T08:00:00Z',client_message_id:data.clientMessageId};}
  if (endpoint.endsWith('/messages/conversations')) return request.method === 'POST' ? {id:1} : [{ id: 1, contact_id: 2, contact_name: currentRole === 'owner' ? 'Maria Santos' : owner.full_name, contact_role: currentRole === 'owner' ? 'tenant' : 'owner', last_message: 'Hello! Can I arrange a visit?', unread_count: bookingRecordActionsOnly||sidebarNotificationsOnly?3:0, updated_at: '2026-10-02T08:00:00Z', recipient_last_read_id: 1 }];
  if (endpoint.endsWith('/messages/conversations/1/messages')) return [{ id: 1, sender_id: 2, body: 'Hello! Can I arrange a visit?', created_at: '2026-10-02T08:00:00Z', client_message_id: 'layout-message' }];
  if (endpoint.includes('/messages/')) return [];
  if (endpoint.endsWith('/boarding-houses/manage')) return adminPropertyRecords;
  if (/\/boarding-houses\/manage\/\d+/.test(endpoint)) {
    const id = Number(endpoint.match(/\/manage\/(\d+)/)[1]); const record = adminPropertyRecords.find(record => record.id === id);
    if (endpoint.endsWith('/deletion-check')) return { property:record,canDelete:id === 2,linkedRecordCounts:id === 2 ? {} : { rooms:2,bookings:3,payments:1 } };
    if (request.method === 'POST') { const body = JSON.parse(request.postData); propertyWrites.push({ id,method:request.method,body }); record.status = body.status; return record; }
    if (request.method === 'DELETE') { propertyWrites.push({ id,method:request.method,body:JSON.parse(request.postData) }); adminPropertyRecords = adminPropertyRecords.filter(record => record.id !== id); return null; }
  }
  if (endpoint.includes('/boarding-houses')) return roomFiltersOnly ? [{...property,name:'BHMS Main'},{...property,id:2,name:'ABL Sports Complex'}] : ownerRecords('properties', [property]);
  if (addLeaseLayoutOnly && endpoint.includes('/rooms')) return rooms.map((room,index)=>({...room,capacity:5,leased_occupants:index===0?3:index===1||index===2?5:0,available_slots:index===0?2:index===1||index===2?0:5}));
  if (endpoint.includes('/rooms')) return roomFiltersOnly ? filterRoomFixtures : ownerRecords('rooms', capacityOnly ? rooms.map((room, index) => ({ ...room, capacity:5,leased_occupants:index === 0 ? 1 : index === 2 ? 0 : 5,available_slots:index === 0 ? 4 : index === 2 ? 5 : 0 })) : rooms);
  if (tenantBookingsOnly && /\/bookings\/\d+\/cancel$/.test(endpoint) && request.method === 'POST') {
    const id=Number(endpoint.split('/').at(-2));tenantCancellations.push({id,body:JSON.parse(request.postData)});return {...bookings[0],id,status:'cancelled'};
  }
  if(messageHeaderIconsOnly && endpoint.endsWith('/bookings'))return bookings.map(row=>({...row,owner_id:1}));
  if(messageHeaderIconsOnly && endpoint.endsWith('/visits'))return visits.map(row=>({...row,owner_id:1}));
  if(ownerBookingDetailsOnly && endpoint.endsWith('/bookings')) return [{...bookings[0],deposit_amount:1500,...(ownerBookingDetailStatus==='confirmed'?{rent_due_timing:'after_first_month'}:{}),status:ownerBookingDetailStatus,room_image_urls:[tenantPreviewUrl,tenantPreviewUrl+'?photo=2'],tenant_phone:'09171234567',primary_purpose:'working_professional',notes:ownerBookingDetailLong?'Please share all room details and tenancy arrangements.\n'.repeat(60)+'Full booking request ends here.':'Please provide a desk.\nI will arrive in the morning.',...(ownerBookingDetailLong?{tenant_name:'Maria Santos With A Longer Registered Full Name',tenant_email:'maria.santos.with.a.long.registered.email.address@example.com',boarding_house_name:'Estancia Cozy Boarding House With A Longer Registered Building Name',room_number:'North Wing Premium Room 104',booking_reference:'BK-1792780935273-LONG-BOOKING-REFERENCE'}:{})},...bookings.slice(1)];
  if (endpoint.includes('/bookings')) return tenantBookingsOnly ? ownerRecordsMode === 'empty' ? [] : Array.from({length:24},(_,i)=>({...bookings[i%bookings.length],id:i+1,owner_id:1,boarding_house_name:i===1?'prop_owner2':i===2?'Greenview Residences With A Longer Registered Building Name':property.name,room_thumbnail:i===0?tenantPreviewUrl:null,room_image_urls:i<2?[tenantPreviewUrl,tenantPreviewUrl+'?photo=2']:[],room_type:'bedspace',reservation_fee_cents:'0',status:tenantCancellations.some(record=>record.id===i+1)?'cancelled':['pending','confirmed','completed','checked_in','rejected','cancelled'][i%6],length_of_stay_months:6,deposit_amount:500,notes:'Please provide a desk and confirm the included amenities.\n'.repeat(i===1?30:1)})) : bookings;
  if(sidebarNotificationsOnly && endpoint.endsWith('/visits'))return visits.map((visit,index)=>index?visit:{...visit,tenant_name:'Maria Santos With A Longer Registered Full Name',tenant_email:'maria.santos.with.a.long.registered.email.address@example.com',boarding_house_name:'Estancia Cozy Boarding House With A Longer Registered Building Name'});
  if (endpoint.includes('/visits')) return visitDetailsOnly && visitDetailsLong ? visits.map((visit,index)=>index ? visit : {...visit,tenant_name:'Maria Santos With A Longer Registered Full Name',tenant_email:'maria.santos.with.a.long.email.address.for.visit.requests@example.com',boarding_house_name:property.name+' With A Longer Property Name',room_number:'North Wing Premium Room 101',message:'Please share the full viewing information and the included amenities.\n'.repeat(40)+'Full message ends here.'}) : visits;
  if (endpoint.endsWith('/payments/reminders')) return [rentReminder];
  if (endpoint.endsWith('/payments/options')) return [{ booking_id: 1, booking_reference: bookings[0].booking_reference, room_number: '101', boarding_house_name: property.name, monthly_rate: 1500, start_month: '2026-10', gcash_account_name: owner.full_name, gcash_number: '09171234567', gateway_ready: gatewayMode, gateway_test_mode: gatewayMode }, { booking_id: 99, booking_reference: 'BK-reminder-layout', room_number: '109', boarding_house_name: property.name, monthly_rate: 1800, start_month: '2026-10', gateway_ready: true, gateway_test_mode: true }];
  if (endpoint.endsWith('/payments/settings')) return [{ id: 1, name: property.name, gcash_account_name: owner.full_name, gcash_number: '09171234567' }, ...(paymentEditorsOnly ? [{id:2,name:'Second property',gcash_account_name:'Second account',gcash_number:'09181234567'}] : [])];
  if (endpoint.endsWith('/payments/merchant-connection/owners')) return {configured:true,live:true,webhookUrl:'https://test.example/api/payments/webhooks/paymongo/platform',owners:[{id:1,name:owner.full_name,email:owner.email,connection:{ownerId:1,connected:false,saved:false,source:'platform',mode:'live',active:true,canConfigure:true,liveAllowed:true}}]};
  if (endpoint.endsWith('/payments/merchant-connection')) return { ownerId:1,connected:linkedMerchantReady,saved:linkedMerchantReady,active:true,source:'platform',mode:'live',verifiedAt:'2026-10-13T12:00:00Z',canConfigure:true,liveAllowed:true,activationStatus:linkedMerchantReady?'activated':null,gcashEnabled:linkedMerchantReady };
  if (/\/payments\/\d+$/.test(endpoint)) return { ...payments[0], proof_image: property.permit_images[0] };
  if (endpoint.includes('/payments')) return ownerRecords('payments', payments);
  if (endpoint.endsWith('/leases') && request.method === 'POST') {
    const body = JSON.parse(request.postData); leaseWrites.push(body);
    const record = { ...leases[0], id: 90, tenant_email: body.tenantEmail, booking_reference: 'LS-MOCK', rent_due_timing: body.rentDueTiming, rent_due_date: body.rentDueDate, start_date: body.startDate, monthly_rate: body.monthlyRate, deposit_months:body.depositMonths, deposit_amount:body.monthlyRate*body.depositMonths };
    addedLeases.push(record); return record;
  }
  if (/\/leases\/\d+\/end$/.test(endpoint) && request.method === 'POST') {
    const id = Number(endpoint.split('/').at(-2));
    leaseEnds.push({ id, body: JSON.parse(request.postData) });
    const record = { ...(leaseOverrides.get(id) || leases[0]), id, status: 'ended', booking_status: 'completed', end_date: JSON.parse(request.postData).endDate };
    leaseOverrides.set(id, record); return record;
  }
  if (/\/leases\/\d+\/reactivate$/.test(endpoint) && request.method === 'POST') {
    const id = Number(endpoint.split('/').at(-2)), body = JSON.parse(request.postData);
    leaseReactivations.push({ id, body });
    const record = { ...(leaseOverrides.get(id) || leases[0]), id, status: 'active', booking_status: 'confirmed', end_date: body.endDate };
    leaseOverrides.set(id, record); return record;
  }
  if (/\/leases\/\d+$/.test(endpoint) && request.method === 'PUT') {
    const id = Number(endpoint.split('/').at(-1)), body = JSON.parse(request.postData); leaseEdits.push({ id, body });
    const record = { ...(leaseOverrides.get(id) || addedLeases.find(record => record.id === id) || leases.find(record => record.id === id)), rent_due_timing: body.rentDueTiming, rent_due_date: body.rentDueDate, monthly_rate: body.monthlyRate, deposit_months: body.depositMonths, deposit_amount: body.monthlyRate*body.depositMonths, number_of_occupants: body.numberOfOccupants, end_date: body.endDate, notes: body.notes, edit_version: 'b'.repeat(32) };
    leaseOverrides.set(id, record); return record;
  }
  if (/\/leases\/\d+$/.test(endpoint) && request.method === 'DELETE') {
    const id = Number(endpoint.split('/').at(-1)); leaseDeletes.push({ id, body: JSON.parse(request.postData) }); deletedLeaseIds.add(id); return { deletedId: id };
  }
  if (endpoint.includes('/leases')) return ownerRecords('leases', [...addedLeases, ...leases]).map(record => leaseOverrides.get(record.id) || record).filter(record => !deletedLeaseIds.has(record.id));
  return [];
}

function response(url,request) {
  const result=responseRecords(url,request);
  if(!tableHeadersOnly || !Array.isArray(result) || !/\/(bookings|visits|payments|leases|users)$/.test(new URL(url).pathname))return result;
  return tableHeaderOverflow?Array.from({length:40},(_,index)=>({...result[index%result.length],id:index+1})):result.slice(0,2);
}

async function main() {
  assert(fs.existsSync(path.join(assets, 'index.html')), 'Build app-ui first.');
  fs.mkdirSync(artifacts, { recursive: true });
  const server = http.createServer((req, res) => {
    if (homeOnly && new URL(req.url, 'http://localhost').pathname === '/uploads/room/home-preview.png') {
      res.writeHead(200, { 'Content-Type': 'image/png' });
      res.end(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jGmEAAAAASUVORK5CYII=', 'base64'));
      return;
    }
    if(new URL(req.url,'http://localhost').pathname==='/tenant-preview.svg') {res.writeHead(200,{'Content-Type':'image/svg+xml'});res.end('<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160"><rect width="160" height="160" fill="#efe6d5"/><path d="M0 112h160v48H0" fill="#c7b49a"/><rect x="94" y="18" width="50" height="60" rx="3" fill="#b6d9dc" stroke="#fff" stroke-width="5"/><rect x="15" y="79" width="110" height="42" rx="6" fill="#658e80"/><rect x="20" y="84" width="35" height="19" rx="5" fill="#fff"/><path d="M15 122v15m110-15v15" stroke="#725e4b" stroke-width="6"/></svg>');return;}
    const requested = path.resolve(assets, '.' + new URL(req.url, 'http://localhost').pathname);
    const file = requested.startsWith(assets + path.sep) && fs.existsSync(requested) && fs.statSync(requested).isFile() ? requested : path.join(assets, 'index.html');
    const type = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.ico': 'image/x-icon' }[path.extname(file)] || 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': type });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const hostname = homeOnly ? 'kalirent.test' : '127.0.0.1';
  const origin = `http://${hostname}:${server.address().port}`;
  tenantPreviewUrl=origin+'/tenant-preview.svg';
  const portProbe = http.createServer();
  await new Promise((resolve) => portProbe.listen(0, '127.0.0.1', resolve));
  const debugPort = portProbe.address().port;
  await new Promise((resolve) => portProbe.close(resolve));
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'bhms-responsive-'));
  const browser = spawn(edge, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    ...(homeOnly ? ['--no-proxy-server', '--host-resolver-rules=MAP kalirent.test 127.0.0.1'] : []),
    `--remote-debugging-port=${debugPort}`, `--user-data-dir=${profile}`, 'about:blank'], { windowsHide: true, stdio: 'ignore' });
  let socket;
  try {
    let targets;
    for (let i = 0; i < 100; i++) {
      try { targets = await (await fetch(`http://127.0.0.1:${debugPort}/json`)).json(); if (targets.length) break; } catch {}
      await wait(100);
    }
    assert(targets?.length, 'Edge did not start.');
    socket = new WebSocket(targets.find((target) => target.type === 'page').webSocketDebuggerUrl);
    await new Promise((resolve, reject) => { socket.addEventListener('open', resolve, { once: true }); socket.addEventListener('error', reject, { once: true }); });
    let sequence = 0;
    const pending = new Map();
    const send = (method, params = {}) => new Promise((resolve, reject) => {
      const id = ++sequence;
      const timer = setTimeout(() => { pending.delete(id); reject(new Error(`CDP timeout: ${method}`)); }, 10000);
      pending.set(id, { resolve, reject, timer });
      socket.send(JSON.stringify({ id, method, params }));
    });
    const errors = [];
    socket.addEventListener('message', (event) => {
      const data = JSON.parse(event.data);
      if (data.id) {
        const request = pending.get(data.id);
        if (request) { clearTimeout(request.timer); pending.delete(data.id); data.error ? request.reject(new Error(data.error.message)) : request.resolve(data.result); }
      } else if (data.method === 'Fetch.requestPaused') {
        const { requestId, request } = data.params;
        if(skeletonsOnly&&skeletonScenario.intercept(request,failed=>send('Fetch.fulfillRequest',{requestId,responseCode:failed?503:200,responseHeaders:[{name:'Content-Type',value:'application/json'},{name:'Access-Control-Allow-Origin',value:origin},{name:'Access-Control-Allow-Credentials',value:'true'}],body:Buffer.from(JSON.stringify(failed?{message:'Temporarily unavailable'}:response(request.url,request))).toString('base64')})))return;
        if(bookingRequestOnly){const failure=bookingRequestScenario.failure(request);if(failure){bookingRequestScenario.holdFailure(()=>send('Fetch.fulfillRequest',{requestId,responseCode:failure.status,responseHeaders:[{name:'Content-Type',value:'application/json'},{name:'Access-Control-Allow-Origin',value:origin},{name:'Access-Control-Allow-Credentials',value:'true'}],body:Buffer.from(JSON.stringify(failure.body)).toString('base64')}).catch(error=>{if(error.message!=='Invalid InterceptionId.')errors.push(error.message);}));return;}}
        if(accountSecurityOnly){const failure=accountSecurityScenario.failure(request);if(failure){send('Fetch.fulfillRequest',{requestId,responseCode:failure.status,responseHeaders:[{name:'Content-Type',value:'application/json'},{name:'Access-Control-Allow-Origin',value:origin},{name:'Access-Control-Allow-Credentials',value:'true'}],body:Buffer.from(JSON.stringify(failure.body)).toString('base64')}).catch(error=>{if(error.message!=='Invalid InterceptionId.')errors.push(error.message);});return;}}
        if(browserSessionFixture.bootstrap(request,requestId,send,origin,error=>{if(error.message!=='Invalid InterceptionId.')errors.push(error.message);}))return;
        if(utilitiesOnly){const photo=utilityScenario.photoResponse(request);if(photo){send('Fetch.fulfillRequest',{requestId,responseCode:200,responseHeaders:[{name:'Content-Type',value:photo.mime},{name:'Access-Control-Allow-Origin',value:origin},{name:'Access-Control-Allow-Credentials',value:'true'}],body:photo.body}).catch(error=>errors.push(error.message));return;}}
        if(bookingLifecycleOnly&&request.method==='DELETE')lifecycleDeletes.push(request.url);
        if(ownerOverviewOnly && currentRole==='owner' && request.method==='GET' && new URL(request.url).pathname.endsWith('/payments'))ownerOverviewPolls++;
        const overviewFailure = currentRole === 'admin' && currentTab === 'overview' && overviewMode === 'error' && new URL(request.url).pathname.endsWith('/users') || ownerOverviewOnly && ownerOverviewMode === 'error' && new URL(request.url).pathname.endsWith('/payments');
        const roomConflict = request.method === 'POST' && new URL(request.url).pathname.endsWith('/rooms') && JSON.parse(request.postData || '{}').roomNumber === 'SERVER-DUPLICATE';
        const roomDeleteConflict = roomDeleteOnly && roomDeleteScenario.conflict(request);
        const loginFailure = loginOnly && request.method==='POST' && new URL(request.url).pathname==='/api/auth/login';
        const signupFailure = signupOnly && request.method==='POST' && new URL(request.url).pathname==='/api/auth/verify-registration';
        if(!systemImprovementsOnly&&!paymentNotificationsOnly&&!ownerVisitDeletionOnly&&new URL(request.url).pathname.startsWith('/api/notifications')){
          send('Fetch.fulfillRequest',{requestId,responseCode:503,responseHeaders:[{name:'Content-Type',value:'application/json'},{name:'Access-Control-Allow-Origin',value:origin},{name:'Access-Control-Allow-Credentials',value:'true'}],body:Buffer.from('{}').toString('base64')}).catch(error=>{if(error.message!=='Invalid InterceptionId.')errors.push(error.message);});return;
        }
        if (sessionExpiryOnly && request.method !== 'OPTIONS' && Object.keys(request.headers).some(name => name.toLowerCase() === 'authorization') && sessionExpiryMode !== 'normal') {
          send('Fetch.fulfillRequest', { requestId, responseCode: sessionExpiryMode === 'unauthorized' ? 401 : 403, responseHeaders: [{ name: 'Content-Type', value: 'application/json' }, { name: 'Access-Control-Allow-Origin', value: origin },{name:'Access-Control-Allow-Credentials',value:'true'}], body: Buffer.from(JSON.stringify({ message: sessionExpiryMode === 'unauthorized' ? 'Access token is invalid or expired.' : 'You do not have permission to perform this action.' })).toString('base64') }).catch(error => { if (error.message !== 'Invalid InterceptionId.') errors.push(error.message); });
          return;
        }
        send('Fetch.fulfillRequest', { requestId, responseCode: request.method === 'OPTIONS' ? 200 : loginFailure ? 401 : signupFailure ? 400 : roomConflict || roomDeleteConflict ? 409 : overviewFailure ? 503 : 200, responseHeaders: [{ name: 'Content-Type', value: 'application/json' }, { name: 'Access-Control-Allow-Origin', value: origin },{name:'Access-Control-Allow-Credentials',value:'true'}, { name: 'Access-Control-Allow-Headers', value: 'Authorization, Content-Type, X-KALIrent-Session, X-Profile-Setup-Token' }, { name: 'Access-Control-Allow-Methods', value: 'GET, POST, PUT, PATCH, DELETE, OPTIONS' }], body: Buffer.from(JSON.stringify(request.method === 'OPTIONS' ? {} : roomConflict ? { code:'DUPLICATE_ROOM_NUMBER',message:'This property already has a room with that room number.' } : overviewFailure ? { message:'Mock user data temporarily unavailable.' } : response(request.url,request))).toString('base64') }).catch((error) => {
          // Navigation can cancel a paused mock request before it is fulfilled.
          if (error.message !== 'Invalid InterceptionId.') errors.push(error.message);
        });
      } else if (data.method === 'Runtime.exceptionThrown') errors.push(data.params.exceptionDetails.exception?.description || data.params.exceptionDetails.text);
    });
    await send('Page.enable');
    await send('Page.addScriptToEvaluateOnNewDocument',{source:browserSessionFixture.dashboardSource});
    await send('DOM.enable'); await send('CSS.enable');
    await send('Runtime.enable');
    await send('Emulation.setFocusEmulationEnabled',{enabled:true});
    await send('Fetch.enable', { patterns: [{ urlPattern: homeOnly ? origin + '/api/*' : 'http://localhost:5000/*' }] });
    const evaluate = async (expression) => {
      const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
      return result.result.value;
    };
    const ready = async (selector) => {
      for (let i = 0; i < 300; i++) {
        if (await evaluate(`Boolean(document.querySelector(${JSON.stringify(selector)}))`)) { await wait(220); return; }
        await wait(50);
      }
      throw new Error(`Page did not render ${selector}; role=${currentRole}; tab=${currentTab}; state=${JSON.stringify(await evaluate(`({url:location.href,text:document.body.innerText.slice(0,500),main:document.querySelector('.main-content')?.className})`))}; runtimeErrors=${JSON.stringify(errors)}`);
    };
    const checkExpandedSearch = async (cardSelector, actionSelector) => {
      const layout = await evaluate(`(() => {
        const card = document.querySelector(${JSON.stringify(cardSelector)});
        const heading = card.querySelector('.dashboard-record-heading');
        const bounds = heading.getBoundingClientRect();
        const title = heading.querySelector('h2,h3').getBoundingClientRect();
        const action = heading.querySelector(${JSON.stringify(actionSelector)}).getBoundingClientRect();
        const toolbar = heading.querySelector('app-responsive-filters');
        const input = toolbar.querySelector('.filter-inline-input');
        const controls = [toolbar.querySelector('.filter-summary'), input, toolbar.querySelector('.filter-search-button')];
        const fits = controls.every(control => {
          const box = control.getBoundingClientRect();
          const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
          return box.width > 0 && box.left >= bounds.left - 1 && box.right <= bounds.right + 1 && control.contains(hit);
        });
        return {
          fits,
          focused: document.activeElement === input,
          inputWidth: input.getBoundingClientRect().width,
          titleVisible: title.width > 0 && title.height > 0,
          actionVisible: action.width > 0 && action.height > 0,
          searchBelowHeader: toolbar.getBoundingClientRect().top >= Math.max(title.bottom, action.bottom),
        };
      })()`);
      assert(layout.fits && layout.focused && layout.inputWidth >= 120 && layout.titleVisible && layout.actionVisible,
        `${cardSelector} search controls must fit and the header must stay visible: ${JSON.stringify(layout)}`);
      assert.equal(layout.searchBelowHeader, await evaluate("matchMedia('(max-width: 1100px)').matches"),
        `${cardSelector} should give expanded search its own row at narrow widths`);
    };
    await send('Page.navigate', { url: origin });
    await ready('.home-page');
    const screenshot = async (name) => {
      const result = await send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(path.join(artifacts, name + '.png'), Buffer.from(result.data, 'base64'));
    };
    const checkLeaseFeedback = async (selector) => {
      const root=(await send('DOM.getDocument')).root.nodeId;
      const {nodeId}=await send('DOM.querySelector',{nodeId:root,selector});
      const style=()=>evaluate(`(()=>{const s=getComputedStyle(document.querySelector(${JSON.stringify(selector)}));return [s.backgroundColor,s.color,s.filter,s.boxShadow,s.transform];})()`);
      await send('CSS.forcePseudoState',{nodeId,forcedPseudoClasses:[]});await wait(260);const normal=await style();
      for(const pseudo of ['hover','active']){await send('CSS.forcePseudoState',{nodeId,forcedPseudoClasses:[pseudo]});await wait(260);const state=await style();assert(state.some((value,index)=>value!==normal[index]),selector+' must provide visible '+pseudo+' feedback');}
      await send('CSS.forcePseudoState',{nodeId,forcedPseudoClasses:[]});await wait(260);
    };
    let persistentPopupChecks=0;
    const check = async (label) => {
      if(process.argv.includes('--check-modal-backdrops')&&await persistentPopupCheck({evaluate,send,wait},label))persistentPopupChecks++;
      const numberInputs=await evaluate(`[...document.querySelectorAll('input[type="number"]')].map(el=>({name:el.name,capacity:/capacity$/i.test(el.name),appearance:getComputedStyle(el).appearance}))`);
      assert(numberInputs.every(input=>input.capacity?input.appearance!=='textfield':input.appearance==='textfield'),label+': only capacity inputs may keep number steppers: '+JSON.stringify(numberInputs));
      const layout = await evaluate(`(() => {
        const main = document.querySelector('.main-content');
        const shell = document.querySelector('.app-shell');
        const dialogs = [...document.querySelectorAll('.details-modal,.booking-card,.rules-modal,.public-room-modal,.filter-panel[role="dialog"],.user-action-menu,.admin-property-menu,.toolbar-panel,.lease-editor,.editor-confirmation[open]')];
        return { width: innerWidth, height: innerHeight, documentWidth: document.documentElement.scrollWidth, documentHeight: document.documentElement.scrollHeight,
          mainWidth: main?.clientWidth, mainHeight:main?.clientHeight, mainScrollHeight:main?.scrollHeight, mainOverflow:getComputedStyle(main || document.body).overflow, mainScrollWidth: main?.scrollWidth, shellHeight: shell?.getBoundingClientRect().height,
          outer:[document.body,document.querySelector('app-root'),document.querySelector('app-dashboard-page'),document.querySelector('app-dashboard'),shell,main].filter(Boolean).map(el => ({name:el.tagName,top:el.getBoundingClientRect().top,height:el.getBoundingClientRect().height,scroll:el.scrollHeight,overflow:getComputedStyle(el).overflow})),
          dialogs: dialogs.map(dialog => { const rect = dialog.getBoundingClientRect(); return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, width: dialog.clientWidth, scrollWidth: dialog.scrollWidth }; }) };
      })()`);
      assert(layout.documentWidth <= layout.width + 1, `${label}: page overflow ${JSON.stringify(layout)}`);
      if (layout.shellHeight) {
        assert(Math.abs(layout.shellHeight - layout.height) <= 1, `${label}: shell does not fill viewport ${JSON.stringify(layout)}`);
        if (layout.documentHeight > layout.height + 1) await screenshot('overflow-debug');
        assert(layout.documentHeight <= layout.height + 1, `${label}: dashboard causes browser-level vertical overflow ${JSON.stringify(layout)}`);
        assert(layout.mainScrollWidth <= layout.mainWidth + 1, `${label}: content overflow ${JSON.stringify(layout)}`);
      }
      for (const dialog of layout.dialogs) {
        if (dialog.left < 0 || dialog.right > layout.width+1 || dialog.top < 0 || dialog.bottom > layout.height+1) await screenshot('shortcut-overflow-debug');
        assert(dialog.left >= 0 && dialog.right <= layout.width + 1 && dialog.top >= 0 && dialog.bottom <= layout.height + 1, `${label}: dialog leaves viewport ${JSON.stringify(dialog)}`);
        assert(dialog.scrollWidth <= dialog.width + 1, `${label}: dialog horizontal overflow`);
      }
    };
    const checkRoomViewer = async (details, label, width, height) => {
      const open = async () => { await evaluate(`document.querySelector('${details} .photo-open').click()`); await ready('.room-photo-viewer[open]'); };
      const original = await evaluate(`document.querySelector('${details} .room-photo-stage img').src`);
      await open();
      assert(await evaluate(`(()=>{const dialog=document.querySelector('.room-photo-viewer'),r=dialog.getBoundingClientRect(),img=dialog.querySelector('.photo-viewer-stage img'),close=dialog.querySelector('.photo-viewer-close').getBoundingClientRect();return dialog.matches(':modal')&&r.left>=0&&r.right<=innerWidth&&r.top>=0&&r.bottom<=innerHeight&&dialog.scrollWidth<=dialog.clientWidth+1&&img.src===${JSON.stringify(original)}&&img.getBoundingClientRect().height>140&&document.activeElement.classList.contains('photo-viewer-close')&&document.elementFromPoint(close.left+close.width/2,close.top+close.height/2)?.closest('.room-photo-viewer')===dialog;})()`),'The larger room photo must open above details, retain the selected photo and fit the viewport');
      await check(`${label} enlarged photo ${width}x${height}`);
      if([1920,1440,390,320,844].includes(width))await screenshot(`${label}-photo-viewer-${width}`);
      await send('Input.dispatchKeyEvent',{type:'keyDown',key:'ArrowRight',code:'ArrowRight'});await wait(80);
      assert.notEqual(await evaluate(`document.querySelector('.photo-viewer-stage img').src`),original,'Arrow keys must navigate enlarged photos');
      await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Tab',code:'Tab',modifiers:8});await wait(50);
      assert(await evaluate(`document.activeElement===document.querySelector('.room-photo-viewer button:last-of-type')||document.activeElement.closest('.room-photo-viewer')!==null`),'Keyboard focus must stay within the viewer');
      await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape'});await wait(80);
      assert(await evaluate(`!document.querySelector('.room-photo-viewer')&&!!document.querySelector('${details}')&&document.activeElement.classList.contains('photo-open')`),'Escape must close only the enlarged viewer and restore photo focus');
      await open();
      await evaluate(`document.querySelector('.photo-viewer-close').click()`);await wait(80);assert(await evaluate(`!document.querySelector('.room-photo-viewer')&&!!document.querySelector('${details}')`),'The X button must close only the photo viewer');
      await open();
      await send('Input.dispatchMouseEvent',{type:'mousePressed',x:2,y:2,button:'left',clickCount:1});await send('Input.dispatchMouseEvent',{type:'mouseReleased',x:2,y:2,button:'left',clickCount:1});await wait(80);
      assert(await evaluate(`!!document.querySelector('.room-photo-viewer[open]')&&!!document.querySelector('${details}')`),'Clicking the photo backdrop must keep the enlarged photo and details open');
      await evaluate(`document.querySelector('.photo-viewer-close').click()`);await wait(80);
    };
    const checkRoomText = async (label) => {
      const clipped = await evaluate(`(() => {
        const failures = [];
        for (const [index,card] of [...document.querySelectorAll('.owner-room-card')].entries()) {
          const body = card.querySelector('.owner-room-body');
          const rows = [...body.children].filter(el=>getComputedStyle(el).display !== 'none');
          for (let i=1;i<rows.length;i++) {
            if (rows[i-1].getBoundingClientRect().bottom > rows[i].getBoundingClientRect().top+1 && getComputedStyle(body).display === 'flex') failures.push({index,reason:'Overlapping text rows'});
          }
          for (const selector of ['.room-property','h4']) {
            const el = body.querySelector(selector), rect = el.getBoundingClientRect(), range = document.createRange(); range.selectNodeContents(el);
            const text = range.getBoundingClientRect();
            if (text.top < rect.top-1 || text.bottom > rect.bottom+1 || text.left < rect.left-1 || text.right > rect.right+1) failures.push({index,selector,reason:'Text clipped inside its row'});
          }
          if (body.getBoundingClientRect().bottom > card.getBoundingClientRect().bottom+1) failures.push({index,reason:'Body outside card'});
        }
        return failures.slice(0,5);
      })()`);
      if (clipped.length) await screenshot('room-text-clipping-debug');
      assert.deepEqual(clipped,[],label+': room names, property names and text rows must remain readable');
    };
    const checkMobileFilters = async (label) => {
      const exists = await evaluate(`Boolean(document.querySelector('app-responsive-filters .filter-summary'))`);
      if (!exists) return;
      await evaluate(`document.querySelector('app-responsive-filters .filter-summary').click()`);
      await ready('.filter-panel[role="dialog"]');
      await check(label + ' filter sheet');
      const before = await evaluate(`document.querySelector('.filter-summary').getAttribute('aria-label') || document.querySelector('.filter-summary').textContent`);
      const field = await evaluate(`(() => { const panel = document.querySelector('.filter-panel[role="dialog"]'); const select = panel.querySelector('select'); if (!select || select.options.length < 2) return false; select.selectedIndex = select.options.length - 1; select.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
      await wait(100);
      if (field) assert.notEqual(await evaluate(`document.querySelector('.filter-summary').getAttribute('aria-label') || document.querySelector('.filter-summary').textContent`), before, label + ' summary must reflect selected filters');
      if (label === 'owner visits' && await evaluate('innerWidth === 390')) await screenshot('mobile-visit-filters');
      await evaluate(`(()=>{const panel=document.querySelector('.filter-panel[role="dialog"]'),reset=panel.querySelector('.filter-reset');if(reset)reset.click();else{const select=panel.querySelector('select');select.selectedIndex=0;select.dispatchEvent(new Event('change',{bubbles:true}));}panel.querySelector('.filter-show-results').click();})()`);
      await wait(100);
      assert(!(await evaluate(`Boolean(document.querySelector('.filter-panel[role="dialog"]'))`)), label + ' filters must close');
      if (await evaluate(`Boolean(document.querySelector('app-responsive-filters .filter-search-button'))`)) {
        await evaluate(`document.querySelector('app-responsive-filters .filter-search-button').click()`);
        await ready('.filter-inline-input, .filter-panel[role="dialog"]');
        assert(await evaluate(`document.activeElement?.type === 'search'`), label + ' search button must focus search');
        await evaluate(`(document.querySelector('.filter-inline-input') ? document.querySelector('app-responsive-filters .filter-search-button') : document.querySelector('.filter-panel[role="dialog"] .filter-close')).click()`);
        await wait(50);
      }
    };
    let checks = 0;
    const shortLaptopSizes = [[1366,625],[1280,600],[1536,695],[1024,600],[1366,560]];
    const screenSizes = addLeaseLayoutOnly ? [[1920,911],[1440,900],[1366,625],[1024,600],[950,700],[768,650],[700,600],[600,700],[390,844],[375,667],[320,568],[844,390]] : invitationLayoutOnly ? [[1920,911],[1536,729],[1440,900],[1366,625],[1024,600],[950,700],[850,700],[768,650],[700,600],[844,390],[600,700],[390,700],[375,667],[360,640],[320,568]] : tableHeadersOnly ? [[1440,900],[1024,768],[390,844]] : process.argv.includes('--visit-widths') ? [[1280,800],[1100,768],[1000,768],[900,768],[851,768],[800,768],[701,700],[700,700],[600,700],[425,800],[360,700]] : process.argv.includes('--phones-only') ? [[390,844],[320,568]] : process.argv.includes('--phone-landscape-only') ? [[844,390]] : process.argv.includes('--small-phone-only') ? [[320,568]] : process.argv.includes('--short-laptops') ? shortLaptopSizes : process.argv.includes('--laptop-only') ? [[1024,768]] : [[844,390],[1920,1080],[1440,900],[1024,768],[850,700],[768,1024],[390,844],[320,568],...(overviewOnly ? shortLaptopSizes : [])];
    if(roomDialogsOnly)screenSizes.splice(0,screenSizes.length,...[[1920,911],[1440,900],[1366,625],[1024,600],[950,700],[850,700],[768,650],[700,600],[600,700],[390,844],[375,667],[320,568],[844,390]]);
    if(bookingsOnly && process.argv.includes('--action-labels'))screenSizes.splice(0,screenSizes.length,...[[1920,1080],[1440,900],[1366,768],[1251,768],[1150,768],[1024,768],[851,768],[850,700],[390,844],[320,568]]);
    if(roomDialogsOnly&&process.argv.includes('--laptop-only'))screenSizes.splice(0,screenSizes.length,[1366,625]);
    if(roomDialogsOnly&&process.argv.includes('--phones-only'))screenSizes.splice(0,screenSizes.length,...[[700,600],[600,700],[390,844],[375,667],[320,568],[844,390]]);
    if(ownerOverviewOnly && !process.argv.includes('--short-laptops'))screenSizes.splice(0,screenSizes.length,...[[1920,911],[1536,729],[1440,900],[1366,625],[1024,600],[950,700],[850,700],[768,650],[390,844],[320,568],[844,390]]);
    if(ownerOverviewOnly && process.argv.includes('--short-laptops'))screenSizes.push([950,560],[850,560],[768,600]);
    if(adminOverviewLayoutOnly)screenSizes.splice(0,screenSizes.length,...[[1920,911],[1536,729],[1440,900],[1366,625],[1024,600],[950,700],[1366,560],[850,700],[768,650],[390,844],[320,568],[844,390]]);
    if(recordActivityOnly)screenSizes.splice(0,screenSizes.length,...[[1920,911],[1024,600],[850,700],[390,844],[320,568],[844,390]]);
    if(ownerFeedbackOnly)screenSizes.splice(0,screenSizes.length,...[[1920,911],[1366,625],[1024,600],[850,700],[390,844],[320,568],[844,390]]);
    if(tenantBookingDeletionsOnly)screenSizes.splice(0,screenSizes.length,...[[1920,911],[1366,625],[1024,600],[850,700],[390,844],[320,568],[844,390]]);
    if(tenantBrowseOnly)screenSizes.splice(0,screenSizes.length,...[[1920,911],[1440,900],[1366,625],[1024,600],[850,700],[701,650],[700,650],[600,700],[390,844],[320,568],[844,390]]);
    if(propertyCreateOnly)screenSizes.splice(0,screenSizes.length,...[[1920,911],[1366,625],[1024,600],[850,700],[760,700],[600,700],[390,844],[320,568],[844,390]]);
    if(sidebarCleanupOnly)screenSizes.splice(0,screenSizes.length,...[[1920,911],[1024,600],[390,844],[320,568]]);
    if(adminNotificationsOnly)screenSizes.splice(0,screenSizes.length,...[[1920,911],[1366,625],[1024,600],[850,700],[390,844],[320,568],[844,390]]);
    if(maintenanceOnly)screenSizes.splice(0,screenSizes.length,...(process.argv.includes('--phones-only') ? [[390,844],[844,390]] : [[1920,911],[1366,625],[1024,600],[850,700],[390,844],[320,568],[844,390]]));
    if(tenantPaymentsLayoutOnly)screenSizes.splice(0,screenSizes.length,...(process.argv.includes('--phones-only')?[[390,844],[320,568],[844,390]]:[[1920,911],[1366,625],[1024,600],[768,650],[390,844],[320,568],[844,390]]));
    if(receiptsOnly)screenSizes.splice(0,screenSizes.length,...[[1440,900],[1024,600],[390,844],[320,568],[844,390]]);
    if(acknowledgmentsOnly)screenSizes.splice(0,screenSizes.length,...[[1440,900],[1024,600],[390,844],[320,568],[844,390]]);
    if(mobileSelectOnly)screenSizes.splice(0,screenSizes.length,...[[400,642],[320,568],[390,844],[844,390],[1024,768]]);
    if(ownerPaymentsLayoutOnly)screenSizes.splice(0,screenSizes.length,...[[1440,900],[1024,600],[768,650],[700,700],[390,844],[320,568],[844,390]]);
    if(receivingAccountsOnly)screenSizes.splice(0,screenSizes.length,...[[1440,900],[1024,600],[390,844],[320,568],[844,390]]);
    if(bookingQueueOnly)screenSizes.splice(0,screenSizes.length,...[[1440,900],[1024,600],[390,844],[320,568]]);
    if(tenantOverviewOnly)screenSizes.splice(0,screenSizes.length,...[[1920,911],[1440,900],[1366,625],[1024,600],[768,650],[390,844],[320,568],[844,390]]);
    if(tenantOverviewOnly&&process.argv.includes('--compact-only'))screenSizes.splice(0,screenSizes.length,[1024,600]);
    if(signupOnly)screenSizes.splice(0,screenSizes.length,...[[1920,911],[1440,900],[1366,625],[1024,600],[851,600],[850,600],[768,650],[390,844],[375,667],[320,568],[844,390],[568,320]]);
    if(loginOnly)screenSizes.splice(0,screenSizes.length,...[[1920,911],[1440,900],[1366,625],[1024,600],[851,600],[850,600],[768,650],[390,844],[375,667],[320,568],[844,390],[568,320]]);
    if(homeOnly)screenSizes.splice(0,screenSizes.length,...[[1920,911],[1366,625],[1024,600],[768,650],[390,844],[320,568],[844,390]]);
    if(brandingOnly)screenSizes.splice(0,screenSizes.length,...[[1440,900],[1024,600],[768,650],[390,844],[320,568],[844,390]]);
    if(roomDeleteOnly||ownerPropertyLifecycleOnly)screenSizes.splice(0,screenSizes.length,...[[1920,911],[1366,625],[1024,600],[768,650],[390,844],[320,568],[844,390]]);
    if(roomCreateOnly)screenSizes.splice(0,screenSizes.length,...[[1920,911],[1366,625],[1024,600],[768,650],[390,844],[320,568],[844,390]]);
    if(liveDataOnly || systemImprovementsOnly)screenSizes.splice(0,screenSizes.length,...[[1440,900],[390,844]]);
    if(sessionExpiryOnly)screenSizes.splice(0,screenSizes.length,...[[1440,900],[390,844],[320,568],[844,390]]);
    if(profilePhotosOnly)screenSizes.splice(0,screenSizes.length,...[[1440,900],[390,844],[320,568],[844,390]]);
    if(photoPreparationOnly)screenSizes.splice(0,screenSizes.length,...[[1440,900],[390,844]]);
    if(recordAvatarsOnly)screenSizes.splice(0,screenSizes.length,...[[1440,900],[1024,768],[390,844],[320,568],[844,390]]);
    if(invitationPhotosOnly)screenSizes.splice(0,screenSizes.length,...[[1440,900],[1024,600],[390,844],[375,667],[320,568],[844,390]]);
    if(ownerPhotosOnly)screenSizes.splice(0,screenSizes.length,...[[1920,911],[1366,625],[1024,600],[850,700],[390,844],[320,568],[844,390]]);
    if(paymentEditorsOnly)screenSizes.splice(0,screenSizes.length,...(process.argv.includes('--phones-only') ? [[390,844],[844,390]] : [[1920,911],[1366,625],[1024,600],[850,700],[390,844],[320,568],[844,390]]));
    if(messagesOnly)screenSizes.splice(0,screenSizes.length,...[[1920,911],[1024,768],[390,844],[320,568]]);
    if(messageComposeOnly)screenSizes.splice(0,screenSizes.length,...[[1440,900],[1024,600],[768,650],[390,844],[320,568],[844,390]]);
    if(messageInboxOnly)screenSizes.splice(0,screenSizes.length,...[[1440,900],[1024,600],[768,650],[390,844],[320,568],[844,390]]);
    if(tenantVisitActionsOnly && !process.argv.includes('--phone-landscape-only'))screenSizes.splice(0,screenSizes.length,...[[1920,911],[1366,625],[1024,600],[850,700],[701,650],[700,650],[390,844],[320,568],[844,390]]);
    if(tenantLeasesOnly)screenSizes.splice(0,screenSizes.length,...[[1920,911],[1366,625],[1024,600],[850,700],[701,650],[700,650],[390,844],[320,568],[844,390]]);
    if(ownerRecordPaymentOnly || utilitiesOnly || paymentNotificationsOnly)screenSizes.splice(0,screenSizes.length,...[[1440,900],[1366,625],[1024,600],[390,844],[320,568],[844,390]]);
    if(depositsOnly)screenSizes.splice(0,screenSizes.length,...[[1440,900],[390,844],[320,568],[844,390]]);
    if(monthlyInvoicesOnly)screenSizes.splice(0,screenSizes.length,...[[1440,900],[1024,600],[390,844],[320,568],[844,390]]);
    if(recordFiltersOnly)screenSizes.splice(0,screenSizes.length,...(process.argv.includes('--phones-only')?[[390,844],[320,568]]:[[1440,900],[1024,600],[768,650],[390,844],[320,568],[844,390]]));
    if(dashboardOwnerMessagesOnly||dashboardTenantMessagesOnly)screenSizes.splice(0,screenSizes.length,...[[1920,911],[1366,625],[1024,600],[768,650],[390,844],[320,568],[844,390]]);
    if(requestConfirmationsOnly)screenSizes.splice(0,screenSizes.length,...[[1920,911],[1366,625],[768,650],[390,844],[320,568],[844,390]]);
    if(ownerVisitDeletionOnly)screenSizes.splice(0,screenSizes.length,...[[1920,911],[1366,625],[1024,600],[768,650],[390,844],[320,568],[844,390]]);
    if(transientStaysOnly)screenSizes.splice(0,screenSizes.length,...[[1440,900],[390,844],[320,568],[844,390]]);
    if(reservationPaymentsOnly)screenSizes.splice(0,screenSizes.length,...[[1440,900],[390,844],[320,568],[844,390]]);
    if(permitRenewalsOnly)screenSizes.splice(0,screenSizes.length,...[[1440,900],[390,844],[320,568],[844,390]]);
    if(privacyOnly)screenSizes.splice(0,screenSizes.length,...[[1440,900],[390,844],[320,568],[844,390]]);
    if(bookingRequestOnly)screenSizes.splice(0,screenSizes.length,...[[1920,911],[1366,625],[768,650],[390,844],[320,568],[844,390]]);
    if(accountSecurityOnly)screenSizes.splice(0,screenSizes.length,...[[1440,900],[390,844],[320,568],[844,390]]);
    if(dockedHeaderOnly)screenSizes.splice(0,screenSizes.length,...[[1440,900],[850,900],[390,844],[320,568],[844,390]]);
    if(smokeOnly)screenSizes.splice(0,screenSizes.length,...[[1440,900],[390,844],[320,568],[844,390]]);
    if(skeletonsOnly)screenSizes.splice(0,screenSizes.length,...[[1440,900],[390,844]]);
    for (const [width, height] of screenSizes) {
      tenantCancellations=[];
      leaseWrites = []; addedLeases = []; leaseDeletes = []; leaseEnds = []; leaseReactivations = []; leaseEdits = []; leaseOverrides = new Map(); deletedLeaseIds = new Set();
      mockInactiveUserIds.clear(); userAccountWrites = []; userDeletionBlockedMode = false; extraMockUsers = [];
      adminPropertyRecords = adminProperties.map(record => ({ ...record })); propertyWrites = [];
      overviewMode = 'normal';
      await evaluate(`localStorage.removeItem('bhms:admin:1:users-seen-ids')`);
      await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width <= 850 });
      if(skeletonsOnly){checks+=await skeletonScenario.run({send,evaluate,ready,screenshot,origin,width,height,setRole:(role,tab)=>{currentRole=role;currentTab=tab;}});continue;}
      if(messageHeaderIconsOnly){checks+=await messageHeaderIconsScenario.run({send,evaluate,ready,check,screenshot,origin,width,height,owner,setRole:(role,tab)=>{currentRole=role;currentTab=tab;}});continue;}
      if(permitRenewalsOnly){checks+=await permitRenewalScenario.run({send,evaluate,ready,check,screenshot,origin,width,height,property,setRole:(role,tab)=>{currentRole=role;currentTab=tab;}});continue;}
      if(privacyOnly){checks+=await privacyScenario.run({send,evaluate,ready,check,screenshot,origin,width,height,setRole:(role,tab)=>{currentRole=role;currentTab=tab;}});continue;}
      if(bookingRequestOnly){checks+=await bookingRequestScenario.run({send,evaluate,ready,check,screenshot,origin,width,height,setRole:(role,tab)=>{currentRole=role;currentTab=tab;}});continue;}
      if(accountSecurityOnly){checks+=await accountSecurityScenario.run({send,evaluate,ready,check,screenshot,origin,width,height,setRole:(role,tab)=>{currentRole=role;currentTab=tab;}});continue;}
      if(acknowledgmentsOnly){checks+=await acknowledgmentScenario.run({send,evaluate,ready,check,screenshot,origin,width,height,setRole:(role,tab)=>{currentRole=role;currentTab=tab;}});continue;}
      if(dockedHeaderOnly){checks+=await dockedHeaderScenario.run({send,evaluate,ready,check,screenshot,origin,width,height,setRole:(role,tab)=>{currentRole=role;currentTab=tab;}});continue;}
      if(transientStaysOnly){checks+=await transientStayScenario.run({send,evaluate,ready,check,screenshot,origin,width,height,setRole:(role,tab)=>{currentRole=role;currentTab=tab;}});continue;}
      if(reservationPaymentsOnly){checks+=await reservationPaymentScenario.run({send,evaluate,ready,check,screenshot,origin,width,height,bookings,setRole:(role,tab)=>{currentRole=role;currentTab=tab;}});continue;}
      if(ownerVisitDeletionOnly){checks+=await ownerVisitDeletionScenario.run({send,evaluate,ready,check,screenshot,origin,width,height,visits,setRole:(role,tab)=>{currentRole=role;currentTab=tab;}});continue;}
      if(requestConfirmationsOnly){checks+=await requestConfirmationsScenario.run({send,evaluate,ready,check,screenshot,origin,width,height,bookings,visits,setRole:(role,tab)=>{currentRole=role;currentTab=tab;}});continue;}
      if(dashboardOwnerMessagesOnly){checks+=await dashboardOwnerMessageScenario.run({send,evaluate,ready,check,screenshot,origin,width,height,bookings,leases,visits,setRole:(role,tab)=>{currentRole=role;currentTab=tab;}});continue;}
      if(dashboardTenantMessagesOnly){checks+=await dashboardTenantMessageScenario.run({send,evaluate,ready,check,screenshot,origin,width,height,bookings,leases,visits,setRole:(role,tab)=>{currentRole=role;currentTab=tab;}});continue;}
      if(messageInboxOnly){checks+=await messageInboxScenario.run({send,evaluate,ready,check,screenshot,origin,width,height,setRole:role=>{currentRole=role;currentTab='messages';},state:messageInboxState});continue;}
      if(messageComposeOnly){checks+=await messageComposeScenario.run({send,evaluate,ready,check,screenshot,origin,width,height,setRole:role=>{currentRole=role;currentTab='messages';},writes:messageComposeWrites,targets:messageComposeTargets});continue;}
      if(recordFiltersOnly){checks+=await recordFiltersScenario.run({send,evaluate,ready,check,screenshot,origin,width,height,setRole:(role,tab)=>{currentRole=role;currentTab=tab;}});continue;}
      if(smokeOnly){
        for(const role of ['owner','tenant','admin']){
          currentRole=role;
          const user={...owner,id:role==='tenant'?2:1,role,full_name:role+' Test',email:role+'@example.test'};
          const tabs=role==='admin'?['overview','users','properties','support']:role==='owner'?['overview','messages','visits','properties','rooms','bookings','payments','leases','maintenance','support']:['overview','messages','visits','bookings','payments','leases','maintenance','support'];
          for(const tab of tabs){currentTab=tab;await evaluate(`localStorage.setItem('bhms_user',${JSON.stringify(JSON.stringify(user))});localStorage.setItem('bhms_token','smoke-fixture');`);await send('Page.navigate',{url:origin+'/dashboard?tab='+tab});await ready('.main-content');await ready('.main-content :is(h2,h3,h4)');await check(role+' '+tab+' '+width+'x'+height);checks++;assert(await evaluate(`!location.pathname.includes('/auth/')&&document.querySelector('.main-content').textContent.trim().length>10`),'Dashboard must survive reload with a current synthetic session');}
        }
        await evaluate(`localStorage.clear();sessionStorage.clear();`);currentRole='guest';
        for(const [route,selector] of [['/','app-home'],['/auth/login','app-login'],['/auth/signup','app-signup'],['/privacy','app-legal-document'],['/terms','app-legal-document']]){await send('Page.navigate',{url:origin+route});await ready(selector);assert(await evaluate(`document.documentElement.scrollWidth<=innerWidth+1`),'Public route must remain horizontally bounded');checks++;}
        console.log('PASS role/dashboard/public-route smoke '+width+'x'+height);continue;
      }
      if(monthlyInvoicesOnly){checks+=await monthlyInvoiceScenario.run({send,evaluate,ready,check,screenshot,origin,width,height,setRole:role=>{currentRole=role;currentTab='payments';}});continue;}
      if(depositsOnly){checks+=await depositScenario.run({send,evaluate,ready,check,screenshot,origin,width,height,setRole:role=>{currentRole=role;currentTab='payments';}});continue;}
      if(ownerRecordPaymentOnly){checks+=await ownerRecordPaymentScenario.run({send,evaluate,ready,check,screenshot,origin,width,height,setRole:role=>{currentRole=role;currentTab='payments';}});continue;}
      if(paymentNotificationsOnly){checks+=await paymentNotificationsScenario.run({send,evaluate,ready,check,screenshot,origin,width,height,setRole:role=>{currentRole=role;currentTab='overview';}});continue;}
      if(utilitiesOnly){checks+=await utilityScenario.run({send,evaluate,ready,check,screenshot,origin,width,height,setRole:role=>{currentRole=role;currentTab='payments';}});continue;}
      if(bookingQueueOnly){checks+=await bookingQueueScenario.run({send,evaluate,ready,check,screenshot,origin,width,height,bookings,setRole:role=>{currentRole=role;currentTab='bookings';}});continue;}
      if(tenantOverviewOnly){checks+=await tenantOverviewScenario.run({send,evaluate,ready,check,screenshot,origin,width,height,bookings,leases,visits,payments,setRole:role=>{currentRole=role;currentTab='overview';}});continue;}
      if(systemImprovementsOnly){checks+=await systemImprovementsScenario.run({send,evaluate,ready,check,screenshot,origin,width,height,setRole:(role,tab)=>{currentRole=role;currentTab=tab;}});continue;}
      if(sessionExpiryOnly){checks+=await sessionExpiryScenario.run({send,evaluate,ready,check,screenshot,origin,width,height,setRole:role=>{currentRole=role;currentTab='overview';},setMode:mode=>{sessionExpiryMode=mode;}});continue;}
      if(liveDataOnly){checks+=await liveDataScenario.run({send,evaluate,ready,check,screenshot,origin,width,height,setRole:(role,tab)=>{currentRole=role;currentTab=tab;}});continue;}
      if(roomDeleteOnly){checks+=await roomDeleteScenario.run({send,evaluate,ready,check,screenshot,origin,width,height,setRole:role=>{currentRole=role;currentTab='rooms';}});continue;}
      if(ownerPropertyLifecycleOnly){checks+=await ownerPropertyLifecycleScenario.run({send,evaluate,ready,check,screenshot,origin,width,height,setRole:role=>{currentRole=role;currentTab='properties';}});continue;}
      if(roomCreateOnly){checks+=await roomCreateScenario.run({send,evaluate,ready,check,screenshot,origin,width,height,setRole:role=>{currentRole=role;currentTab='rooms';}});continue;}
      if(brandingOnly){checks+=await brandingScenario.run({send,evaluate,ready,check,screenshot,origin,width,height,setRole:role=>{currentRole=role;currentTab='overview';}});continue;}
      if(tenantPaymentsLayoutOnly){checks+=await monthlyInvoiceScenario.run({send,evaluate,ready,check,screenshot,origin,width,height,setRole:role=>{currentRole=role;currentTab='payments';}});continue;}
      if(receiptsOnly){checks+=await receiptScenario.run({send,evaluate,ready,check,screenshot,origin,width,height,setRole:role=>{currentRole=role;currentTab='payments';}});continue;}
      if(mobileSelectOnly){checks+=await mobileSelectScenario.run({send,evaluate,ready,check,screenshot,origin,width,height,setRole:role=>{currentRole=role;currentTab='payments';}});continue;}
      if(ownerPaymentsLayoutOnly){checks+=await ownerPaymentsLayoutScenario.run({send,evaluate,ready,check,screenshot,origin,width,height,setRole:role=>{currentRole=role;currentTab='payments';}});continue;}
      if(receivingAccountsOnly){checks+=await receivingAccountsScenario.run({send,evaluate,ready,check,screenshot,origin,width,height,setRole:role=>{currentRole=role;currentTab='payments';}});continue;}
      if(adminOverviewLayoutOnly){checks+=await adminOverviewLayoutScenario.run({send,evaluate,ready,check,screenshot,origin,width,height,setRole:role=>{currentRole=role;currentTab='overview';},setMode:mode=>{overviewMode=mode;}});continue;}
      if(recordAvatarsOnly){checks+=await recordAvatarsScenario.run({send,evaluate,ready,check,screenshot,origin,width,height,setRole:(role,tab)=>{currentRole=role;currentTab=tab;}});continue;}
      if(profilePhotosOnly){checks+=await profilePhotosScenario.run({send,evaluate,ready,check,screenshot,origin,width,height,setRole:(role,tab)=>{currentRole=role;currentTab=tab;}});continue;}
      if(photoPreparationOnly){checks+=await photoPreparationScenario.run({send,evaluate,ready,check,screenshot,origin,width,height,setRole:(role,tab)=>{currentRole=role;currentTab=tab;}});continue;}
      if(signupOnly){checks+=await signupScenario.run({send,evaluate,ready,check,screenshot,origin,width,height,setRole:role=>{currentRole=role;currentTab='signup';}});continue;}
      if(loginOnly){checks+=await loginScenario.run({send,evaluate,ready,check,screenshot,origin,width,height,setRole:role=>{currentRole=role;currentTab='login';}});continue;}
      if(homeOnly){currentRole='guest';currentTab='home';checks+=await homeScenario.run({send,evaluate,ready,check,screenshot,origin,width,height});continue;}
      if(maintenanceOnly){checks+=await maintenanceScenario.run({send,evaluate,ready,check,checkExpandedSearch,screenshot,origin,width,height,setRole:role=>{currentRole=role;currentTab='maintenance';}});continue;}
      if(ownerPhotosOnly){
        currentRole='owner';currentTab='properties';
        await evaluate(`localStorage.setItem('bhms_token','layout-test');localStorage.setItem('bhms_user',${JSON.stringify(JSON.stringify(owner))});`);
        await send('Page.navigate',{url:origin+'/dashboard?tab=properties'});await ready('.owner-property-card');
        const photoCheck=async(selector,parent,label)=>{
          await evaluate(`document.querySelector(${JSON.stringify(selector)}).scrollIntoView({block:'center'});document.querySelector(${JSON.stringify(selector)}).click()`);await ready('.room-photo-viewer[open]');
          const original=await evaluate(`document.querySelector('.photo-viewer-stage img').src`);
          assert(await evaluate(`(()=>{const d=document.querySelector('.room-photo-viewer'),r=d.getBoundingClientRect();return d.matches(':modal')&&r.left>=0&&r.right<=innerWidth&&r.top>=0&&r.bottom<=innerHeight&&document.activeElement.classList.contains('photo-viewer-close')})()`),'Photo viewer should fit above all parent content');
          await check(`${label} large viewer ${width}x${height}`);checks++;
          if([1920,390,320,844].includes(width))await screenshot(`${label}-viewer-${width}`);
          await evaluate(`document.querySelector('.room-photo-viewer .photo-next').click()`);await wait(80);
          assert.notEqual(await evaluate(`document.querySelector('.photo-viewer-stage img').src`),original);
          await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape'});await wait(100);
          assert(await evaluate(`!document.querySelector('.room-photo-viewer')&&!!document.querySelector(${JSON.stringify(parent)})&&document.activeElement===document.querySelector(${JSON.stringify(selector)})`),'Escape must preserve the parent and return focus to the selected photo');
        };
        await evaluate(`document.querySelector('.owner-property-photo img').click()`);await ready('.owner-property-details');
        assert(await evaluate(`!document.querySelector('.room-photo-viewer')`),'Clicking a property record photo must open details first, not the enlarged viewer');
        await check(`Compact property details ${width}x${height}`);checks++;await screenshot(`owner-property-details-${width}`);
        await evaluate(`document.querySelector('.owner-property-details [aria-label="Next property photo"]').click()`);await wait(60);
        assert(await evaluate(`document.querySelector('.owner-property-details .admin-property-main-photo img').src.includes('property=2')`));
        await photoCheck('.owner-property-details .admin-property-photo-open','.owner-property-details','owner-property-details');
        await evaluate(`document.querySelector('.owner-property-actions .mini').click()`);await ready('.property-edit-card');
        assert(await evaluate(`document.querySelector('.property-edit-card button[type="submit"]').disabled`),'Unchanged property must not be saveable');
        await evaluate(`document.querySelector('[aria-label="Close property editor"]').click()`);await wait(60);
        assert(await evaluate(`!document.querySelector('.property-edit-card,.editor-confirmation')`),'An unchanged property closes without a discard prompt');
        await evaluate(`document.querySelector('.owner-property-card').click()`);await ready('.owner-property-details');
        await evaluate(`document.querySelector('.owner-property-actions .mini').click()`);await ready('.property-edit-card');
        await evaluate(`const field=document.querySelector('[name="editPropertyName"]');field.value='Unsaved property name';field.dispatchEvent(new Event('input',{bubbles:true}))`);await wait(100);
        const scrollInfo=await evaluate(`(()=>{const b=document.querySelector('.property-editor-body'),r=b.getBoundingClientRect();b.scrollTop=0;return{x:r.left+6,y:r.bottom-16,distance:Math.max(20,Math.min(260,r.height-32)),footer:document.querySelector('.property-editor-footer').getBoundingClientRect().top,header:document.querySelector('.property-editor-heading').getBoundingClientRect().top,overflow:b.scrollHeight-b.clientHeight}})()`);
        assert(scrollInfo.overflow>0,'The complete property fields and photos should overflow the dedicated scroll body');
        await send('Emulation.setTouchEmulationEnabled',{enabled:width<=850,maxTouchPoints:1});
        for(let swipe=0;swipe<24;swipe++){
          const state=await evaluate(`(()=>{const b=document.querySelector('.property-editor-body');return{top:b.scrollTop,bottom:b.scrollTop+b.clientHeight>=b.scrollHeight-2}})()`);
          if(state.bottom)break;
          if(width<=850){
            await send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:scrollInfo.x,y:scrollInfo.y,id:1}]});
            for(let step=1;step<=8;step++){await send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:scrollInfo.x,y:scrollInfo.y-scrollInfo.distance*step/8,id:1}]});await wait(25);}
            await send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
          }
          else await send('Input.dispatchMouseEvent',{type:'mouseWheel',x:scrollInfo.x,y:scrollInfo.y,deltaX:0,deltaY:450});
          await wait(100);
          const actualScroll=await evaluate(`(()=>{const b=document.querySelector('.property-editor-body');return{top:b.scrollTop,height:b.clientHeight,scrollHeight:b.scrollHeight,hit:document.elementFromPoint(${scrollInfo.x},${scrollInfo.y})?.className,overflow:getComputedStyle(b).overflowY,touch:getComputedStyle(b).touchAction}})()`);
          assert(actualScroll.top>state.top,'A real '+(width<=850?'touch swipe':'mouse wheel')+' must scroll the property editor, not just programmatic scrollIntoView: '+JSON.stringify({width,swipe,before:state,...actualScroll,scrollInfo}));
        }
        const scrolled=await evaluate(`(()=>{const b=document.querySelector('.property-editor-body'),r=b.getBoundingClientRect(),p=b.querySelector(innerWidth<=700?'.property-photo-add':'[name="editPropertyRules"]').getBoundingClientRect(),f=document.querySelector('.property-editor-footer').getBoundingClientRect(),h=document.querySelector('.property-editor-heading').getBoundingClientRect();return{top:b.scrollTop,bottom:b.scrollTop+b.clientHeight>=b.scrollHeight-2,lastBottom:p.bottom,bodyBottom:r.bottom,bodyTop:r.top,footer:f.top,header:h.top,outerScroll:document.querySelector('.property-edit-card').scrollTop}})()`);
        assert(scrolled.top>0&&scrolled.bottom&&scrolled.lastBottom<=scrolled.bodyBottom+1&&scrolled.lastBottom>scrolled.bodyTop&&Math.abs(scrolled.footer-scrollInfo.footer)<1&&Math.abs(scrolled.header-scrollInfo.header)<1&&scrolled.outerScroll===0,'The last fields/photo controls must be reachable without moving the fixed editor header or footer: '+JSON.stringify(scrolled));
        await check(`Property editor native scrolling ${width}x${height}`);checks++;await screenshot(`owner-property-editor-scrolled-${width}`);
        await evaluate(`document.querySelector('.property-editor-body').scrollTop=0`);await wait(60);
        await check(`Compact property editor ${width}x${height}`);checks++;await screenshot(`owner-property-editor-${width}`);
        await photoCheck('.property-edit-photo-grid .editor-photo-open','.property-edit-card','owner-property-editor');
        assert.equal(await evaluate(`document.querySelector('[name="editPropertyName"]').value`),'Unsaved property name');
        assert(await evaluate(`!document.querySelector('.property-edit-card button[type="submit"]').disabled`),'Editing a property enables Save');
        await evaluate(`document.querySelector('.property-edit-card button[type="submit"]').click()`);await ready('.editor-confirmation[open]');
        await check(`Property editor save confirmation ${width}x${height}`);checks++;
        assert(await evaluate(`document.querySelector('.editor-confirmation').matches(':modal')&&document.querySelector('.editor-decision-summary').textContent.includes('Property name')&&document.activeElement.classList.contains('editor-keep-editing')`),'Save confirmation must be prominent, list changes and focus Keep editing');
        if([1920,390,320,844].includes(width))await screenshot(`property-save-confirmation-${width}`);
        await evaluate(`document.querySelector('.editor-keep-editing').click()`);await wait(60);
        await evaluate(`document.querySelector('[aria-label="Close property editor"]').click()`);await wait(60);
        await ready('.editor-confirmation.is-discard[open]');
        await check(`Property editor discard confirmation ${width}x${height}`);checks++;
        if([1920,390,320,844].includes(width))await screenshot(`property-discard-confirmation-${width}`);
        await evaluate(`document.querySelector('.editor-keep-editing').click()`);await wait(60);
        assert.equal(await evaluate(`document.querySelector('[name="editPropertyName"]').value`),'Unsaved property name','Keep editing preserves the draft');
        await evaluate(`document.querySelector('[aria-label="Close property editor"]').click()`);await ready('.editor-confirmation[open]');
        await evaluate(`document.querySelector('.editor-confirm-action').click()`);await wait(60);
        assert(await evaluate(`!document.querySelector('.property-edit-card,.editor-confirmation')`),'Explicit discard closes the property draft');
        currentTab='rooms';await send('Page.navigate',{url:origin+'/dashboard?tab=rooms'});await ready('.owner-room-card');
        await evaluate(`document.querySelector('.owner-room-card .owner-room-image img').click()`);await ready('.owner-room-details');
        assert(await evaluate(`!document.querySelector('.room-photo-viewer')`),'Clicking a room record photo must open details first, not the enlarged viewer');
        await photoCheck('.owner-room-details .owner-photo-open','.owner-room-details','owner-room-details');
        await evaluate(`document.querySelector('.room-detail-actions .room-edit').click()`);await ready('.room-editor');
        assert(await evaluate(`document.querySelector('.room-editor button[type="submit"]').disabled`),'Unchanged room must not be saveable');
        const initialRoomNumber=await evaluate(`document.querySelector('[name="editRoomNumber"]').value`);
        await evaluate(`const field=document.querySelector('[name="editRoomNumber"]');field.value='Unsaved room';field.dispatchEvent(new Event('input',{bubbles:true}))`);await wait(80);
        assert(await evaluate(`!document.querySelector('.room-editor button[type="submit"]').disabled`),'A changed room enables Save');
        await evaluate(`(()=>{const field=document.querySelector('[name="editRoomNumber"]');field.value=${JSON.stringify(initialRoomNumber)};field.dispatchEvent(new Event('input',{bubbles:true}))})()`);await wait(60);
        assert(await evaluate(`document.querySelector('.room-editor button[type="submit"]').disabled`),'Reverting a room disables Save again');
        await evaluate(`(()=>{const field=document.querySelector('[name="editRoomNumber"]');field.value='Unsaved room';field.dispatchEvent(new Event('input',{bubbles:true}))})()`);await wait(60);
        assert(await evaluate(`(()=>{const g=document.querySelector('.editable-photo-grid'),cards=[...g.querySelectorAll('figure')],first=cards[0].getBoundingClientRect(),second=cards[1].getBoundingClientRect(),third=cards[2].getBoundingClientRect();return cards.length===3&&first.left<second.left&&Math.abs(first.top-second.top)<1&&third.top>first.top&&g.scrollHeight<=g.clientHeight+1&&cards.every(card=>{const p=card.querySelector('.editor-photo-open').getBoundingClientRect(),b=card.querySelector('.remove-photo').getBoundingClientRect();return Math.abs(p.height-110)<1&&b.top>=p.bottom-1&&b.width>=p.width-1&&b.height>=38&&card.querySelector('.owner-photo-hint').textContent.includes('View larger')&&card.querySelector('.remove-photo').textContent.trim()==='Remove'})})()`),'Room uploads must match property photos: two columns, full 110px image previews, View larger hints and separate full-width Remove controls');
        await photoCheck('.editable-photo-grid .editor-photo-open','.room-editor','owner-room-editor');
        assert.equal(await evaluate(`document.querySelector('[name="editRoomNumber"]').value`),'Unsaved room');
        await check(`Compact room editor ${width}x${height}`);checks++;await screenshot(`owner-room-editor-${width}`);
        await evaluate(`document.querySelector('.room-editor button[type="submit"]').click()`);await ready('.editor-confirmation[open]');
        await check(`Room editor save confirmation ${width}x${height}`);checks++;
        if([1920,390,320,844].includes(width))await screenshot(`room-save-confirmation-${width}`);
        await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape'});await wait(80);
        assert.equal(await evaluate(`document.querySelector('[name="editRoomNumber"]').value`),'Unsaved room');
        await evaluate(`document.querySelector('.room-editor .modal-close').click()`);await ready('.editor-confirmation.is-discard[open]');
        await check(`Room editor discard confirmation ${width}x${height}`);checks++;
        await evaluate(`document.querySelector('.editor-confirm-action').click()`);await wait(60);
        assert(await evaluate(`!document.querySelector('.room-editor,.editor-confirmation')`));
        console.log(`Passed owner property/room thumbnails, compact details, editor photo viewers and draft preservation: ${width}x${height}`);continue;
      }
      if(adminNotificationsOnly){
        currentRole='admin';currentTab='properties';
        await evaluate(`localStorage.removeItem('bhms:admin:1:activity-v1');localStorage.setItem('bhms_token','layout-test');localStorage.setItem('bhms_user',${JSON.stringify(JSON.stringify({...owner,role:'admin'}))});`);
        await send('Page.navigate',{url:origin+'/dashboard?tab=properties'});await ready('.admin-account-header');
        assert.equal(await evaluate(`document.querySelectorAll('.toolbar-buttons .toolbar-circle').length`),3);
        await evaluate(`document.querySelector('[aria-label^="Open support messages"]').click()`);await ready('.toolbar-support-all');
        assert(await evaluate(`document.querySelector('.toolbar-panel h2').textContent==='Support messages'&&!document.querySelector('.toolbar-chat-preview,.toolbar-coming-soon')`));
        await check(`Admin support messages ${width}x${height}`);checks++;await screenshot(`admin-support-messages-${width}`);
        await evaluate(`document.querySelector('[aria-label^="Open notifications"]').click()`);await ready('.toolbar-alert-list');
        assert.equal(await evaluate(`document.querySelectorAll('.toolbar-alert-record').length`),0,'Historical records must not be announced as new');
        extraMockUsers=[{...accounts[0],id:999,full_name:'New Registered Tenant'}];
        adminPropertyRecords.push({...adminProperties[0],id:999,name:'New Pending Property',status:'pending'});
        await ready('.toolbar-alert-record');
        assert.equal(await evaluate(`document.querySelectorAll('.toolbar-alert-record').length`),2,'Polling should create both incoming admin alerts');
        assert(await evaluate(`document.querySelector('.toolbar-alert-list').textContent.includes('New Registered Tenant')&&document.querySelector('.toolbar-alert-list').textContent.includes('New Pending Property')`));
        await check(`Admin notifications ${width}x${height}`);checks++;await screenshot(`admin-notifications-${width}`);
        await evaluate(`document.querySelector('[aria-label^="Open notifications"]').click()`);await ready('.admin-property-card.record-unread');
        assert.equal(await evaluate(`document.querySelectorAll('.admin-property-card.record-unread').length`),1,'Only the new pending property should be highlighted');
        assert(await evaluate(`!!document.querySelector('.admin-property-card.record-unread .record-new-badge')&&getComputedStyle(document.querySelector('.admin-property-card.record-unread')).backgroundColor==='rgb(240, 246, 255)'`));
        await evaluate(`document.querySelector('.admin-property-card.record-unread').scrollIntoView({block:'center'})`);await wait(100);
        await check(`Admin new property highlight ${width}x${height}`);checks++;await screenshot(`admin-new-property-${width}`);
        await send('Page.navigate',{url:origin+'/dashboard?tab=users'});await ready('.users-records-card');
        const newUserSelector=width<=850?'.users-mobile-card.record-unread':'.users-desktop-table .record-unread';
        assert.equal(await evaluate(`document.querySelectorAll(${JSON.stringify(newUserSelector)}).length`),1,'New user indicators must survive navigation and reload');
        assert(await evaluate(`!!document.querySelector(${JSON.stringify(newUserSelector)}).querySelector('.record-new-badge')`));
        await evaluate(`document.querySelector(${JSON.stringify(newUserSelector)}).scrollIntoView({block:'center'})`);await wait(100);
        await check(`Admin new user highlight ${width}x${height}`);checks++;await screenshot(`admin-new-user-${width}`);
        await evaluate(`document.querySelector(${JSON.stringify(newUserSelector)}).querySelector('input[type="checkbox"]').click()`);await wait(80);
        assert(await evaluate(`!!document.querySelector(${JSON.stringify(newUserSelector)})`),'Bulk selection must not clear the new-record indicator');
        await evaluate(`document.querySelector('[aria-label^="Open notifications"]').click()`);await ready('.toolbar-alert-record');
        await evaluate(`document.querySelector('[data-kind="user"]').closest('button').click()`);await ready('.account-details-close');
        assert.equal(await evaluate(`document.querySelectorAll('.users-desktop-table .record-unread,.users-mobile-card.record-unread').length`),0,'Opening a user should clear both user indicators');
        assert(await evaluate(`document.querySelector('.account-details-modal,.account-details')?.textContent.includes('New Registered Tenant')||document.body.textContent.includes('New Registered Tenant')`));
        await check(`Admin registration destination ${width}x${height}`);checks++;
        await evaluate(`document.querySelector('.account-details-close').click()`);await wait(100);
        await evaluate(`document.querySelector('[aria-label^="Open notifications"]').click()`);await ready('.toolbar-alert-record');
        assert.equal(await evaluate(`document.querySelectorAll('.toolbar-alert-record').length`),2,'Reading an alert must retain history');
        await evaluate(`document.querySelector('[data-kind="property"]').closest('button').click()`);await ready('.admin-property-details-close');
        assert.equal(await evaluate(`document.querySelectorAll('.admin-property-card.record-unread,.admin-property-card .record-new-badge').length`),0,'Opening the property should clear its indicator');
        await check(`Admin pending property destination ${width}x${height}`);checks++;
        await evaluate(`document.querySelector('.admin-property-details-close').click()`);await wait(100);
        await send('Page.navigate',{url:origin+'/dashboard?tab=properties'});await ready('.admin-account-header');
        await evaluate(`document.querySelector('[aria-label^="Open notifications"]').click()`);await ready('.toolbar-alert-record');
        assert.equal(await evaluate(`document.querySelectorAll('.toolbar-alert-record').length`),2,'Notification history must survive reload');
        assert.equal(await evaluate(`document.querySelectorAll('.toolbar-alert-list .is-unread').length`),0,'Read flags must survive reload');
        await check(`Admin notification history ${width}x${height}`);checks++;
        console.log(`Passed admin notification flow and coming soon panel: ${width}x${height}`);continue;
      }
      if(sidebarCleanupOnly){
        for(const role of ['tenant','owner','admin']){
          currentRole=role;currentTab='overview';
          await evaluate(`localStorage.setItem('bhms_token','layout-test');localStorage.setItem('bhms_user',${JSON.stringify(JSON.stringify({...owner,role}))});`);
          await send('Page.navigate',{url:origin+'/dashboard?tab=overview'});await ready('.sidebar');
          assert(await evaluate(`!document.querySelector('.sidebar-bottom,.sidebar .role-card,.sidebar .logout')&&!document.querySelector('.sidebar').textContent.includes('Role permissions active')`),'All roles must omit the sidebar status and sign-out footer');
          if(width<=850){await evaluate(`document.querySelector('.mobile-navigation-toggle').click()`);await wait(80);assert(await evaluate(`!!document.querySelector('.sidebar-navigation.is-open')&&!document.querySelector('.sidebar-bottom')`));await check(`${role} compact mobile navigation ${width}`);await evaluate(`document.querySelector('.mobile-navigation-toggle').click()`);await wait(60);}
          await evaluate(`document.querySelector('[aria-label="Open account menu"]').click()`);await ready('.toolbar-signout');
          await screenshot(`${role}-sidebar-cleanup-${width}`);
          const accountButton=await evaluate(`document.querySelector('.toolbar-signout').getBoundingClientRect().toJSON()`);
          assert(accountButton.width>0&&accountButton.height>0&&accountButton.left>=0&&accountButton.right<=width&&accountButton.top>=0&&accountButton.bottom<=height,'Sign-out must remain visible within the top-right account menu: '+role+' '+JSON.stringify(accountButton));
          if(role==='admin')assert.equal(await evaluate(`document.querySelectorAll('.toolbar-buttons .toolbar-circle').length`),3,'Admin must have messages, notifications and account controls');
          await check(`${role} account menu without sidebar footer ${width}x${height}`);checks++;
          if(width===1920||width===390)await screenshot(`${role}-sidebar-cleanup-${width}`);
        }
        console.log(`Passed tenant, owner and admin sidebar cleanup and account access: ${width}x${height}`);continue;
      }
      if(propertyCreateOnly){
        currentRole='owner';currentTab='properties';
        await evaluate(`localStorage.setItem('bhms_token','layout-test');localStorage.setItem('bhms_user',${JSON.stringify(JSON.stringify(owner))});`);
        await send('Page.navigate',{url:origin+'/dashboard?tab=properties'});await ready('.owner-inventory-card');
        await evaluate(`document.querySelector('.owner-inventory-actions .dashboard-add-button').click()`);await ready('.property-wizard');
        await check(`compact add property ${width}x${height}`);checks++;
        assert(await evaluate(`(()=>{const modal=document.querySelector('.property-wizard'),body=modal.querySelector('.property-create-body'),footer=modal.querySelector('.wizard-footer'),m=modal.getBoundingClientRect(),f=footer.getBoundingClientRect();return m.top>=0&&m.bottom<=innerHeight&&modal.scrollHeight<=modal.clientHeight+1&&body.clientHeight>0&&f.top>=m.top&&f.bottom<=m.bottom&&footer.querySelector('button').getBoundingClientRect().height>=40;})()`),'Property form must fit the viewport with fixed header/footer and internal body scrolling');
        assert(await evaluate(`document.querySelector('.wizard-footer .primary').disabled`),'Empty required fields must prevent submission');
        await screenshot(`add-property-${width}`);
        await evaluate(`document.querySelector('.barangay-trigger').scrollIntoView({block:'nearest'})`);await wait(80);
        await evaluate(`document.querySelector('.barangay-trigger').click()`);await ready('.barangay-options');
        assert.equal(await evaluate(`document.querySelectorAll('.barangay-option').length`),16);
        const dropdownLayout=await evaluate(`(()=>{const list=document.querySelector('.barangay-options'),popup=document.querySelector('.barangay-popup'),body=document.querySelector('.property-wizard').getBoundingClientRect(),p=popup.getBoundingClientRect();list.scrollTop=list.scrollHeight;return {scroll:list.scrollHeight,height:list.clientHeight,left:p.left,right:p.right,top:p.top,bottom:p.bottom,bodyTop:body.top,bodyBottom:body.bottom};})()`);
        await screenshot(`add-property-barangays-${width}`);
        assert(dropdownLayout.scroll>dropdownLayout.height&&dropdownLayout.height<=217&&dropdownLayout.left>=0&&dropdownLayout.right<=width&&dropdownLayout.top>=dropdownLayout.bodyTop-1&&dropdownLayout.bottom<=dropdownLayout.bodyBottom+1,'All 16 barangays must be reachable in a bounded scrollable dropdown inside the form body: '+JSON.stringify(dropdownLayout));
        if([1920,390,320,844].includes(width))await screenshot(`add-property-barangays-${width}`);
        await evaluate(`document.querySelectorAll('.barangay-option')[15].click()`);await wait(80);
        assert(await evaluate(`document.querySelector('.barangay-trigger').textContent.includes('Tinigaw')&&!document.querySelector('.barangay-options')`),'The final barangay must be selectable');
        await evaluate(`document.querySelector('.barangay-trigger').focus()`);await send('Input.dispatchKeyEvent',{type:'keyDown',key:'ArrowDown',code:'ArrowDown'});await wait(70);
        await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Home',code:'Home'});await wait(70);await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter'});await wait(70);
        assert(await evaluate(`document.querySelector('.barangay-trigger').textContent.includes('Andagaw')`),'Keyboard selection must work');
        await evaluate(`document.querySelector('.barangay-trigger').click()`);await wait(50);await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape'});await wait(80);
        assert(await evaluate(`!!document.querySelector('.property-wizard')&&!document.querySelector('.barangay-options')`),'Escape closes the dropdown before closing the property form');
        const selectPropertyPhotos=async(count)=>evaluate(`(()=>{const input=document.querySelector('app-property-photo-picker input[type=file]'),transfer=new DataTransfer(),bytes=Uint8Array.from(atob(${JSON.stringify(property.permit_images[0].split(',')[1])}),char=>char.charCodeAt(0));for(let i=0;i<${count};i++)transfer.items.add(new File([bytes],'property-'+i+'.png',{type:'image/png'}));input.files=transfer.files;input.dispatchEvent(new Event('change',{bubbles:true}));})()`);
        await selectPropertyPhotos(4);await ready('.listing-photo-grid figure:nth-child(4)');await selectPropertyPhotos(2);await ready('.listing-photo-warning');
        assert(await evaluate(`document.querySelector('.listing-photo-warning').textContent.includes('Choose up to 5 photos for this property.')&&document.querySelectorAll('.listing-photo-grid figure').length===4&&!document.querySelector('.listing-photo-error')`),'Exceeding the property photo count must keep the current photos and show the count warning, not a format error');
        const photoWarning=await evaluate(`(()=>{const toast=document.querySelector('.listing-photo-warning'),r=toast.getBoundingClientRect(),close=toast.querySelector('button'),b=close.getBoundingClientRect();return{left:r.left,right:r.right,top:r.top,bottom:r.bottom,closeVisible:close.contains(document.elementFromPoint(b.left+b.width/2,b.top+b.height/2))};})()`);
        assert(photoWarning.left>=0&&photoWarning.right<=width&&photoWarning.top>=0&&photoWarning.bottom<=height&&photoWarning.closeVisible,'The photo limit warning and its close button must remain visible above the property dialog: '+JSON.stringify(photoWarning));
        await check(`property photo count warning ${width}x${height}`);checks++;
        if([1920,390,320].includes(width))await screenshot(`property-photo-limit-${width}`);
        await evaluate(`document.querySelector('.listing-photo-warning button').click()`);assert(await evaluate(`!document.querySelector('.listing-photo-warning')`),'The property photo warning must close with its X button');
        const footerTop=await evaluate(`document.querySelector('.wizard-footer').getBoundingClientRect().top`);
        await evaluate(`document.querySelector('.property-create-body').scrollTop=10000`);await wait(60);
        assert.equal(await evaluate(`document.querySelector('.wizard-footer').getBoundingClientRect().top`),footerTop);
        await evaluate(`document.querySelector('.wizard-close').click()`);
        await ready('app-action-confirmation button');
        assert(await evaluate(`document.body.innerText.includes('Save and close') && document.body.innerText.includes('Continue editing')`));
        await evaluate(`Array.from(document.querySelectorAll('app-action-confirmation button')).find(b=>b.textContent.includes('Continue editing')).click()`);
        await wait(100);
        assert(await evaluate(`!!document.querySelector('.property-wizard') && document.querySelector('.barangay-trigger').textContent.includes('Andagaw')`));
        checks+=5;console.log(`Passed compact property form and all 16 scrollable barangays: ${width}x${height}`);continue;
      }
      if(tenantBrowseOnly){
        if(browseMessagesOnly){checks+=await browseMessageScenario.run({send,evaluate,ready,check,screenshot,origin,width,height,owner,setRole:(role,tab)=>{currentRole=role;currentTab=tab;}});continue;}
        if(propertyDiscoveryOnly){checks+=await propertyDiscoveryScenario.run({send,evaluate,ready,check,screenshot,origin,width,height,owner,setRole:(role,tab)=>{currentRole=role;currentTab=tab;}});continue;}
        if(savedRoomsOnly){checks+=await savedRoomsScenario.run({send,evaluate,ready,check,screenshot,origin,width,height,owner,setRole:(role,tab)=>{currentRole=role;currentTab=tab;}});continue;}
        browseWaitlistIds=[];
        currentRole='tenant';currentTab='';
        await evaluate(`localStorage.setItem('bhms_token','layout-test');localStorage.setItem('bhms_user',${JSON.stringify(JSON.stringify({...owner,role:'tenant'}))});`);
        await send('Page.navigate',{url:origin+'/browse'});await ready('.browse-room-grid .room-card');
        await check(`tenant browse cards ${width}x${height}`);checks++;
        const layout=await evaluate(`(()=>{const cards=[...document.querySelectorAll('.room-card')],first=cards[0].getBoundingClientRect(),row=cards.filter(card=>Math.abs(card.getBoundingClientRect().top-first.top)<2),back=document.querySelector('.browse-back').getBoundingClientRect();return {count:cards.length,columns:row.length,descriptions:cards.map(card=>card.querySelector('.browse-description').getBoundingClientRect().height),footers:row.map(card=>card.querySelector('footer').getBoundingClientRect().top),back:{top:back.top,right:back.right,bottom:back.bottom},cardWidths:cards.map(card=>card.scrollWidth<=card.clientWidth+1),actions:cards.map(card=>{const buttons=[...card.querySelectorAll('footer button')].map(el=>el.getBoundingClientRect());return buttons.every(b=>b.height>=40)&&Math.abs(buttons[0].top-buttons[1].top)<2;})};})()`);
        assert.equal(layout.count,8);assert.equal(layout.columns,width>1100?3:width>650?2:1);
        assert(layout.descriptions.every(h=>h<=37),'Descriptions must stay within two lines');
        assert(await evaluate(`(()=>{const locations=[...document.querySelectorAll('.room-card .browse-location')];return locations.length===8&&locations.every(el=>el.textContent.includes('Kalibo')&&el.textContent.includes('Aklan')&&el.getBoundingClientRect().height<=33&&el.scrollWidth<=el.clientWidth+1);})()`),'Property locations must be present, compact, and not overflow');
        assert(Math.max(...layout.footers)-Math.min(...layout.footers)<2,'Card actions in the same row must align');
        assert(layout.cardWidths.every(Boolean)&&layout.actions.every(Boolean),'Cards must not overflow and actions must remain side by side');
        assert(layout.back.top>=0&&layout.back.right<=width&&layout.back.bottom<=height,'Back button must be visible');
        assert(await evaluate(`(()=>{const card=document.querySelectorAll('.room-card')[1],photo=getComputedStyle(card.querySelector('.photo img'));return card.classList.contains('is-full')&&getComputedStyle(card).opacity==='1'&&photo.filter==='grayscale(1)'&&photo.opacity==='0.6'&&card.querySelector('.book').disabled&&card.querySelector('.book').textContent==='Fully Booked'&&card.querySelector('.browse-availability').textContent==='Full'&&!card.querySelector('.visit')&&!card.querySelector('.waitlist').disabled;})()`),'Full rooms must mute photos, preserve readable text, remain non-bookable and offer the waitlist');
        assert(await evaluate(`!document.querySelector('.browse-refresh')&&!document.querySelector('.browse-heading')`),'Manual refresh and the removed intro banner must stay absent');
        assert(await evaluate(`[...document.querySelectorAll('.browse-filter-grid label,.browse-filter-grid label>span,.browse-filter-grid input,.browse-filter-grid select')].every(el=>getComputedStyle(el).color==='rgb(0, 0, 0)')`),'Browse field labels and values must be black');
        assert(await evaluate(`getComputedStyle(document.querySelector('.inventory-heading p')).color==='rgb(113, 133, 128)'`),'Browse introduction must retain the muted gray subtext');
        assert(await evaluate(`[...document.querySelectorAll('.room-card')].every(card=>getComputedStyle(card.querySelector('h3 button')).color==='rgb(25, 52, 59)'&&getComputedStyle(card.querySelector('.browse-rate strong')).color==='rgb(17, 111, 104)'&&getComputedStyle(card.querySelector('.browse-description')).color==='rgb(100, 120, 117)'&&card.querySelectorAll('.browse-availability').length===1&&!card.querySelector('app-room-capacity')&&!!card.querySelector('.browse-payment-summary'))`),'Cards must keep clear title/price hierarchy, muted supporting text, one availability badge, and payment information');
        const waitlistSelector='.room-card .waitlist';
        assert(await evaluate(`getComputedStyle(document.querySelector('${waitlistSelector}')).backgroundColor==='rgb(17, 109, 103)'&&getComputedStyle(document.querySelector('${waitlistSelector}')).color==='rgb(255, 255, 255)'`),'Notify me must be green with readable white text');
        const waitlistRoot=(await send('DOM.getDocument')).root.nodeId,waitlistNode=(await send('DOM.querySelector',{nodeId:waitlistRoot,selector:waitlistSelector})).nodeId;
        await send('CSS.forcePseudoState',{nodeId:waitlistNode,forcedPseudoClasses:['hover']});await wait(180);
        assert(await evaluate(`getComputedStyle(document.querySelector('${waitlistSelector}')).backgroundColor==='rgb(9, 90, 85)'`),'Notify me must have a darker green hover background');
        await send('CSS.forcePseudoState',{nodeId:waitlistNode,forcedPseudoClasses:[]});await wait(180);
        await screenshot(`tenant-browse-${width}`);
        await evaluate(`window.scrollTo(0,Math.min(500,document.documentElement.scrollHeight-innerHeight))`);await wait(90);
        assert(await evaluate(`(()=>{const button=document.querySelector('.browse-back'),r=button.getBoundingClientRect();return scrollY>0&&r.top>=0&&r.bottom<innerHeight&&document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)?.closest('.browse-back')===button;})()`),'Back to dashboard must remain visible and clickable while scrolling');
        if([1920,390,320,844].includes(width))await screenshot(`tenant-browse-scrolled-${width}`);
        await evaluate(`window.scrollTo(0,0)`);await wait(80);checks++;
        if(width<=700)await checkMobileFilters('tenant browse');
        const setSearch=async(value)=>{await evaluate(`(()=>{const field=document.querySelector('.browse-search input');field.value=${JSON.stringify(value)};field.dispatchEvent(new Event('input',{bubbles:true}));})()`);await wait(70);};
        if(width<=700){await evaluate(`document.querySelector('.filter-search-button').click()`);await ready('.filter-panel[role="dialog"]');}
        assert.deepEqual(await evaluate(`[...document.querySelector('.browse-barangay').options].map(option=>option.textContent)`),['All barangays','Poblacion','Tigayon']);
        await evaluate(`(()=>{const field=document.querySelector('.browse-barangay');field.value='Tigayon';field.dispatchEvent(new Event('change',{bubbles:true}));})()`);await wait(70);
        assert.equal(await evaluate(`document.querySelectorAll('.room-card').length`),4,'Barangay filter must match property locations');
        assert(await evaluate(`[...document.querySelectorAll('.room-card .browse-location')].every(el=>el.textContent.includes('Tigayon'))`));
        await evaluate(`(()=>{const field=document.querySelector('.browse-barangay');field.value='';field.dispatchEvent(new Event('change',{bubbles:true}));})()`);await wait(70);
        await setSearch('poblacion');assert.equal(await evaluate(`document.querySelectorAll('.room-card').length`),4,'Search must include property locations');
        await setSearch(' 102 ');assert.equal(await evaluate(`document.querySelectorAll('.room-card').length`),1,'Room-number search must work');
        await setSearch('not-a-real-room');assert(await evaluate(`document.querySelector('.browse-empty h3').textContent==='No matching rooms'`),'No match state must be clear');
        if(width<=700)await evaluate(`document.querySelector('.filter-show-results').click()`);
        await evaluate(`document.querySelector('.browse-empty button').click()`);await wait(80);assert.equal(await evaluate(`document.querySelectorAll('.room-card').length`),8);checks++;
        await evaluate(`document.querySelectorAll('.room-card')[1].querySelector('h3 button').click()`);await ready('.room-details-card');
        assert(await evaluate(`document.querySelector('#browse-detail-title').textContent.includes('room 102')&&!document.querySelector('#browse-detail-title').textContent.includes('Room room')&&document.querySelector('.room-details-card .book').disabled`),'Details must preserve the room identity and full state');
        assert(await evaluate(`document.querySelector('.browse-detail-location').textContent.includes('12 Mabini Street, Tigayon, Kalibo, Aklan')`),'Room details must expose the complete property address');
        assert(await evaluate(`getComputedStyle(document.querySelector('.detail-waitlist')).backgroundColor==='rgb(17, 109, 103)'`),'The details Notify me action must use the same green background');
        assert(await evaluate(`getComputedStyle(document.querySelector('.browse-detail-heading h2')).color==='rgb(25, 52, 59)'&&getComputedStyle(document.querySelector('.browse-detail-rent strong')).color==='rgb(17, 111, 104)'&&[...document.querySelectorAll('.browse-room-about p,.browse-detail-location p,.browse-property-rules p')].every(el=>getComputedStyle(el).color==='rgb(100, 120, 117)')&&!!document.querySelector('.browse-detail-type')`),'Room details must retain the colored title/price hierarchy and muted supporting text');
        await check(`tenant browse full room details ${width}x${height}`);checks++;
        assert(await evaluate(`document.querySelector('.browse-page').hasAttribute('inert')&&document.body.style.overflow==='hidden'&&document.activeElement.classList.contains('modal-close')`),'Room details must focus its close control and make the browsing page inactive');
        await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Tab',code:'Tab',modifiers:8});await wait(50);
        assert(await evaluate(`document.activeElement.classList.contains('detail-waitlist')&&!document.querySelector('.browse-room-dialog .detail-visit')`),'Shift+Tab must wrap to the waitlist utility, skipping the disabled booking button; full rooms cannot offer visits');
        await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Tab',code:'Tab'});await wait(50);
        assert(await evaluate(`document.activeElement.classList.contains('modal-close')`),'Tab must wrap back to the room close button');
        assert(await evaluate(`document.querySelector('.browse-room-dialog .photo-previous').textContent.trim()===String.fromCharCode(8249)&&document.querySelector('.browse-room-dialog .photo-next').textContent.trim()===String.fromCharCode(8250)`),'Photo navigation must use compact arrows');
        await evaluate(`document.querySelector('.browse-room-dialog .photo-next').click()`);await wait(90);
        assert(await evaluate(`document.querySelector('.browse-room-dialog .photo-count').textContent.includes('2 / 2')`));
        await checkRoomViewer('.browse-room-dialog','tenant-browse',width,height);checks++;
        const beforeWaitlistFeedback=await evaluate(`document.querySelector('.browse-room-dialog').getBoundingClientRect().toJSON()`);
        await evaluate(`document.querySelector('.browse-room-dialog .detail-waitlist').click()`);await wait(120);
        assert.deepEqual(browseWaitlistIds,[2]);assert(await evaluate(`document.querySelector('.detail-waitlist').textContent==='Leave waitlist'&&document.querySelector('.waitlist-feedback').textContent.includes('email')`),'Joining must show saved account email confirmation and allow leaving');
        assert.deepEqual(await evaluate(`document.querySelector('.browse-room-dialog').getBoundingClientRect().toJSON()`),beforeWaitlistFeedback,'Feedback must not change the detail layout or height');
        assert(await evaluate(`(()=>{const toast=document.querySelector('.browse-feedback-stack'),r=toast.getBoundingClientRect(),button=toast.querySelector('button').getBoundingClientRect();return getComputedStyle(toast).position==='fixed'&&r.width<=361&&r.left>=0&&r.right<=innerWidth&&r.bottom<=innerHeight&&innerWidth-r.right<=41&&innerHeight-r.bottom<=25&&button.height>=40&&document.elementFromPoint(button.left+button.width/2,button.top+button.height/2)?.closest('.browse-feedback-stack')===toast&&!document.querySelector('main .browse-feedback-notice');})()`),'The compact green notification must be bottom-right, visible above room details, and dismissible without page reflow');
        if([1920,390,320,844].includes(width))await screenshot(`tenant-browse-waitlist-toast-${width}`);
        await evaluate(`document.querySelector('.waitlist-feedback button').click()`);await wait(70);assert(await evaluate(`!document.querySelector('.waitlist-feedback')&&!!document.querySelector('.browse-room-dialog')`),'Dismissing a notification must not close room details');
        await evaluate(`document.querySelector('.browse-room-dialog .modal-close').click()`);await wait(80);
        assert(await evaluate(`!document.querySelector('.browse-page').hasAttribute('inert')&&document.body.style.overflow!=='hidden'&&document.activeElement.closest('.room-card')!==null`),'Closing details must restore page interaction, scrolling and record focus');
        await send('Page.reload');await ready('.room-card .waitlist');
        assert(await evaluate(`document.querySelector('.room-card .waitlist').textContent.includes('Leave waitlist')`),'Subscription must survive reload');
        await evaluate(`document.querySelector('.room-card .waitlist').click()`);await wait(120);assert.deepEqual(browseWaitlistIds,[]);assert(await evaluate(`document.querySelector('.room-card .waitlist').textContent.includes('Notify me')&&!document.querySelector('.browse-room-dialog')`),'Leaving from a card must not open details');
        if(width===1920){
          assert(await evaluate(`!!document.querySelector('.browse-feedback-stack')`),'Action confirmation should initially be visible');
          await wait(10_050);
          assert(await evaluate(`!document.querySelector('.browse-feedback-stack')&&document.querySelector('.room-card .waitlist').textContent.includes('Notify me')`),'The bottom-right confirmation must disappear after ten seconds without an X click or changing the subscription');
        }
        await evaluate(`document.querySelector('.room-card h3 button').click()`);await ready('.browse-room-about button');
        assert(await evaluate(`document.querySelector('.browse-room-about .description-collapsed').getBoundingClientRect().height<=78`),'Long room descriptions must have a compact four-line preview');
        if([1920,390,320,844].includes(width))await screenshot(`tenant-browse-details-${width}`);
        await evaluate(`document.querySelector('.browse-room-about button').click()`);await wait(80);
        assert(await evaluate(`(()=>{const card=document.querySelector('.browse-room-dialog').getBoundingClientRect(),footer=document.querySelector('.browse-detail-actions').getBoundingClientRect(),close=document.querySelector('.browse-room-dialog .modal-close').getBoundingClientRect();return !document.querySelector('.description-collapsed')&&footer.bottom<=card.bottom&&footer.bottom<=innerHeight&&footer.top>=0&&close.top>=0&&close.bottom<innerHeight;})()`),'Expanding the full description must keep the close control and action footer visible');
        await check(`tenant browse expanded room description ${width}x${height}`);checks++;
        await evaluate(`document.querySelector('.room-details-card .modal-close').click();document.querySelector('.room-card .visit').click()`);await ready('.visit-request-card');await check(`tenant browse visit form ${width}x${height}`);checks++;
        assert(await evaluate(`getComputedStyle(document.querySelector('.visit-request-card h2')).color==='rgb(25, 52, 59)'&&getComputedStyle(document.querySelector('.visit-request-card .request-room-rent strong')).color==='rgb(17, 111, 104)'&&[...document.querySelectorAll('.visit-request-card input,.visit-request-card textarea')].every(el=>getComputedStyle(el).color==='rgb(25, 52, 59)')`),'Visit requests must use a clear heading, teal price, and readable field values');
        assert(await evaluate(`document.querySelector('.visit-request-card .book').disabled&&document.activeElement.matches('.visit-request-card .modal-close')`),'Visit form must focus its close control and prevent incomplete requests');
        assert(await evaluate(`(()=>{const buttons=[...document.querySelectorAll('.visit-request-card .request-actions button')].map(button=>button.getBoundingClientRect());return buttons.length===2&&Math.abs(buttons[0].top-buttons[1].top)<2&&buttons[1].left>=buttons[0].right;})()`),'Visit actions must remain side by side on small screens');
        if([1920,390,320,844].includes(width))await screenshot(`tenant-browse-visit-form-${width}`);
        await evaluate(`document.querySelector('.visit-request-card .modal-close').click();document.querySelector('.room-card .book').click()`);await ready('.booking-request-card');await check(`tenant browse booking form ${width}x${height}`);checks++;
        assert(await evaluate(`getComputedStyle(document.querySelector('.booking-request-card h2')).color==='rgb(25, 52, 59)'&&getComputedStyle(document.querySelector('.booking-request-card h3')).color==='rgb(41, 79, 69)'&&[...document.querySelectorAll('.booking-request-card input,.booking-request-card select,.booking-request-card textarea')].every(el=>getComputedStyle(el).color==='rgb(25, 52, 59)')`),'Booking requests must preserve the title/section hierarchy and readable field values');
        assert(await evaluate(`document.querySelector('.booking-request-card .book').disabled`),'Incomplete bookings must not be submitted');
        assert(await evaluate(`!!document.querySelector('.booking-move-in')&&!document.querySelector('.booking-request-card app-upfront-costs,.booking-request-card .reservation-quote,.booking-request-card [name=rulesAccepted],.booking-request-card img')`),'Booking must open with move-in details only, with costs and policy acceptance deferred to review');
        for(const selector of ['.visit-request-card','.booking-request-card']) {
          if(!await evaluate(`!!document.querySelector('${selector}')`))continue;
          assert(await evaluate(`(()=>{const modal=document.querySelector('${selector}'),m=modal.getBoundingClientRect(),f=modal.querySelector('.request-actions').getBoundingClientRect();return m.top>=0&&m.bottom<=innerHeight&&modal.scrollHeight<=modal.clientHeight+1&&f.bottom<=m.bottom&&f.top>=m.top&&[...modal.querySelectorAll('.request-actions button')].every(button=>button.getBoundingClientRect().height>=40);})()`),'Request form must fit the viewport with a fixed footer and usable buttons');
        }
        if([1920,390,320,844].includes(width))await screenshot(`tenant-browse-booking-form-${width}`);
        await evaluate(`(()=>{for(const [name,value] of [['moveInDate','2026-11-05'],['lengthOfStay','3']]){const field=document.querySelector('[name="'+name+'"]');field.value=value;field.dispatchEvent(new Event('input',{bubbles:true}));}})()`);await wait(100);
        await evaluate(`document.querySelector('.booking-next').click()`);await ready('.booking-review');await check(`tenant booking review ${width}x${height}`);checks++;
        assert(await evaluate(`document.querySelector('.booking-stay-review').textContent.includes('Nov 5, 2026')&&!!document.querySelector('.booking-request-card app-upfront-costs')&&document.querySelector('.booking-submit').disabled&&!document.querySelector('.booking-move-in')`),'Review must show the move-in summary, costs and required rules before sending');
        await evaluate(`document.querySelector('[name=rulesAccepted]').click()`);await wait(100);
        assert(await evaluate(`!document.querySelector('.booking-request-card .book').disabled&&getComputedStyle(document.querySelector('.booking-request-card .book')).color==='rgb(255, 255, 255)'`),'Complete requests must enable the white-on-green submit action');
        await evaluate(`document.querySelector('.terms-link').click()`);await ready('.rules-modal');
        assert(await evaluate(`document.querySelector('.booking-request-card').inert&&document.activeElement.matches('.rules-modal .modal-close')`),'Rules must take focus and prevent interaction with the underlying form');
        await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape'});await wait(90);
        assert(await evaluate(`!document.querySelector('.rules-modal')&&document.activeElement.matches('.terms-link')&&document.querySelector('.booking-stay-review').textContent.includes('Nov 5, 2026')`),'Escape must close only rules, retain the draft and restore focus');
        if([1920,390,320,844].includes(width))await screenshot(`tenant-browse-booking-review-${width}`);
        await evaluate(`document.querySelector('.booking-back').click()`);await ready('.booking-move-in');assert(await evaluate(`document.querySelector('[name=moveInDate]').value==='2026-11-05'&&document.querySelector('[name=lengthOfStay]').value==='3'`),'Back must preserve entered move-in details');
        await evaluate(`document.querySelector('.booking-next').click()`);await ready('.booking-review');await ready('.booking-submit:not(:disabled)');
        await evaluate(`document.querySelector('.booking-request-card .modal-close').focus()`);await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Tab',code:'Tab',modifiers:8});await wait(70);
        assert(await evaluate(`document.activeElement.matches('.booking-request-card .book')`),'Request form focus must wrap without reaching the background');
        const requestFooterTop=await evaluate(`document.querySelector('.request-actions').getBoundingClientRect().top`);
        await evaluate(`document.querySelector('.request-body').scrollTop=10000`);await wait(70);assert.equal(await evaluate(`document.querySelector('.request-actions').getBoundingClientRect().top`),requestFooterTop,'Request actions must stay fixed while scrolling');
        await evaluate(`document.querySelector('.booking-request-card .modal-close').click();document.querySelector('.browse-back').click()`);await ready('.app-shell');
        assert(await evaluate(`location.pathname==='/dashboard'&&new URLSearchParams(location.search).get('tab')==='overview'&&!!document.querySelector('[aria-label="Open account menu"]')&&!document.querySelector('.sidebar-bottom')`),'Back button must return to the tenant overview with account-menu access and no sidebar footer');checks++;
        console.log(`Passed compact tenant browse, aligned cards, filters, room actions and dashboard navigation: ${width}x${height}`);continue;
      }
      if(tenantBookingDeletionsOnly){
        currentRole='tenant';currentTab='bookings';tenantDeletionWrites=[];tenantDeletionCancels=[];
        tenantDeletionRows=['cancelled','rejected','pending','confirmed','completed','cancelled','pending'].map((status,i)=>({...bookings[0],id:i+1,owner_id:1,status,room_number:String(101+i),booking_reference:'BK-DELETE-'+(i+1),room_thumbnail:tenantPreviewUrl}));
        await evaluate(`localStorage.removeItem('bhms:tenant:1:activity-v1');localStorage.setItem('bhms_token','layout-test');localStorage.setItem('bhms_user',${JSON.stringify(JSON.stringify({...owner,role:'tenant'}))});`);
        await send('Page.navigate',{url:origin+'/dashboard?tab=bookings'});await ready('.tenant-booking-row');
        const stored=()=>evaluate(`JSON.parse(localStorage.getItem('bhms:tenant:1:activity-v1')).alerts`);
        assert.equal((await stored()).length,0);assert.equal(await evaluate(`document.querySelectorAll('.tenant-booking-actions .tenant-delete-booking').length`),2);
        assert.equal(await evaluate(`document.querySelectorAll('.tenant-booking-row .tenant-booking-check input:disabled').length`),3,'Accepted, completed and lease-linked history must stay protected');
        await evaluate(`document.querySelector('.tenant-booking-actions .tenant-delete-booking').click()`);await ready('.tenant-delete-dialog');
        assert.equal(tenantDeletionWrites.length,0);assert(await evaluate(`document.activeElement.classList.contains('tenant-delete-keep')&&document.querySelector('.tenant-bookings-card').hasAttribute('inert')&&document.querySelector('.tenant-delete-dialog').textContent.includes('cannot be undone')`));
        await check(`tenant deletion confirmation ${width}x${height}`);checks++;
        if([1920,390,320].includes(width))await screenshot(`tenant-delete-confirmation-${width}`);
        await evaluate(`document.querySelector('.tenant-delete-keep').click()`);await wait(80);assert.equal(tenantDeletionWrites.length,0);
        await evaluate(`document.querySelector('.tenant-booking-actions .tenant-delete-booking').click()`);await ready('.tenant-delete-confirm');await evaluate(`document.querySelector('.tenant-delete-confirm').click()`);await ready('app-tenant-bookings:not(:has(.tenant-delete-dialog))');
        assert.deepEqual(tenantDeletionWrites,[{confirmDeletion:true,bookings:[{id:1,expectedStatus:'cancelled'}]}]);assert.equal(await evaluate(`document.querySelectorAll('.tenant-booking-row').length`),6);assert.equal((await stored()).length,0,'Self deletion must not become a notification');
        await evaluate(`document.querySelector('.tenant-booking-select-all').click()`);await ready('.tenant-bulk-delete');
        assert(await evaluate(`document.querySelector('.tenant-bulk-cancel').textContent.includes('(2)')&&document.querySelector('.tenant-bulk-delete').textContent.includes('(1)')`),'A mixed selection must keep cancellation and deletion separate');
        await check(`tenant mixed booking actions ${width}x${height}`);checks++;
        if([1920,390,320].includes(width))await screenshot(`tenant-booking-delete-actions-${width}`);
        await evaluate(`document.querySelector('.tenant-bulk-delete').click()`);await ready('.tenant-delete-dialog');await evaluate(`document.querySelector('.tenant-delete-confirm').click()`);await ready('app-tenant-bookings:not(:has(.tenant-delete-dialog))');
        assert.deepEqual(tenantDeletionWrites[1].bookings,[{id:2,expectedStatus:'rejected'}]);assert.equal(tenantDeletionRows.find(row=>row.id===3).status,'pending');assert.equal(tenantDeletionRows.find(row=>row.id===7).status,'pending');
        await evaluate(`document.querySelector('.tenant-booking-actions .tenant-danger:not(.tenant-delete-booking)').click()`);await ready('.tenant-cancel-confirm');await evaluate(`document.querySelector('.tenant-cancel-confirm').click()`);await ready('app-tenant-bookings:not(:has(.tenant-booking-dialog))');
        assert.deepEqual(tenantDeletionCancels,[3]);assert.equal((await stored()).length,0,'A self-cancelled request must not produce a bell entry');
        await check(`tenant cancellation toast without bell entry ${width}x${height}`);checks++;
        tenantDeletionRows.find(row=>row.id===7).status='rejected';await ready('[aria-label="Open notifications, 1 unread"]');
        assert.equal((await stored()).length,1);assert.deepEqual((await stored())[0].target,{type:'booking',recordId:7});assert((await stored())[0].message.includes('Owner update'));
        await evaluate(`document.querySelector('[aria-label="Open notifications, 1 unread"]').click()`);await ready('.toolbar-alert-list');assert.equal(await evaluate(`document.querySelectorAll('.toolbar-alert-record').length`),1);
        assert(await evaluate(`!document.querySelector('.toolbar-alert-list').textContent.includes('cancelled')&&!document.querySelector('.toolbar-alert-list').textContent.includes('deleted')`));
        await check(`tenant owner-only notification feed ${width}x${height}`);checks++;
        await send('Page.navigate',{url:origin+'/dashboard?tab=bookings'});await ready('.tenant-booking-row');assert.equal((await stored()).length,1);assert.equal((await stored())[0].read,false,'Owner notification history must survive reload and tab visits');
        console.log(`Passed tenant final-record deletion, mixed bulk actions, safe cancellation and owner-only notification history: ${width}x${height}`);continue;
      }
      if(ownerFeedbackOnly){
        currentRole='owner';currentTab='leases';ownerRecordsMode='normal';
        const oldAlerts=[
          {id:1,message:'New lease for Maria',tab:'leases',target:{type:'lease',recordId:1},read:false},
          {id:2,message:'Room added successfully.',tab:'rooms',read:false},
          {id:3,message:'New visit request from Maria',tab:'visits',target:{type:'visit',recordId:1},read:false},
          {id:4,message:'New booking from Maria',tab:'bookings',target:{type:'booking',recordId:2},read:true},
        ].map(alert=>({...alert,createdAt:'2026-10-25T12:00:00Z'}));
        await evaluate(`localStorage.setItem('bhms:owner:1:activity-v1',${JSON.stringify(JSON.stringify({alerts:oldAlerts,known:{}}))});localStorage.setItem('bhms_token','layout-test');localStorage.setItem('bhms_user',${JSON.stringify(JSON.stringify(owner))});`);
        await send('Page.navigate',{url:origin+'/dashboard?tab=leases'});await ready('.owner-leases-table');
        const stored=()=>evaluate(`JSON.parse(localStorage.getItem('bhms:owner:1:activity-v1')).alerts`);
        assert.deepEqual((await stored()).map(alert=>alert.id),[3,4],'Restore must remove owner action/lease alerts but preserve incoming tenant history');
        const positions=()=>evaluate(`['.owner-leases-card','.lease-filter-bar','.owner-leases-table'].map(selector=>{const r=document.querySelector(selector).getBoundingClientRect();return [r.top,r.height];})`);
        const before=await positions();
        await evaluate(`document.querySelector('app-owner-leases .dashboard-add-button').click()`);await ready('.lease-editor');
        await evaluate(`(()=>{const values={tenantEmail:'maria@example.com',roomId:'1',startDate:'2026-10-28',rentDueTiming:'after_first_month',monthlyRate:'1500',depositMonths:'0'};for(const [name,value]of Object.entries(values)){const field=document.querySelector('.lease-editor [name="'+name+'"]');field.value=name==='depositMonths'? [...field.options].find(o=>o.textContent==='None').value:value;field.dispatchEvent(new Event(field.tagName==='SELECT'?'change':'input',{bubbles:true}));}document.querySelector('.lease-agreement input').click();document.querySelector('.lease-editor').requestSubmit();})()`);
        await ready('.lease-feedback');await wait(100);
        assert.equal(leaseWrites.length,1);assert.deepEqual(await positions(),before,'Success feedback must not shift the lease heading, filters or record area');
        assert(await evaluate(`(()=>{const t=document.querySelector('.lease-feedback'),r=t.getBoundingClientRect(),b=t.querySelector('button').getBoundingClientRect();return getComputedStyle(t).position==='fixed'&&getComputedStyle(t).backgroundColor==='rgb(228, 244, 235)'&&r.left>=0&&r.right<=innerWidth&&r.bottom<=innerHeight&&innerHeight-r.bottom<=25&&r.top>innerHeight*.55&&t.scrollWidth<=t.clientWidth+1&&b.width>=40&&t.querySelector('[role=status]')&&document.elementFromPoint(b.left+b.width/2,b.top+b.height/2)?.closest('.lease-feedback')===t;})()`),'Owner feedback must be compact, green, bottom-right, accessible and dismissible without overflow');
        assert.deepEqual((await stored()).map(alert=>alert.id),[3,4],'Adding a lease must not create a bell notification');
        assert.equal(await evaluate(`document.querySelectorAll('[recordactivity="lease"][data-new-record]').length`),0,'An owner-created lease must not be marked as incoming');
        await check(`owner bottom-right feedback ${width}x${height}`);checks++;
        if([1920,1366,390,320,844].includes(width))await screenshot(`owner-lease-feedback-${width}`);
        await checkLeaseFeedback('.lease-feedback-close');
        await evaluate(`document.querySelector('.lease-feedback-close').click()`);await wait(80);assert.equal(await evaluate(`!!document.querySelector('.lease-feedback')`),false);
        await evaluate(`document.querySelector('[aria-label^="Open notifications,"]').click()`);await ready('.toolbar-alert-list');
        assert.equal(await evaluate(`document.querySelectorAll('.toolbar-alert-record').length`),2);assert(await evaluate(`!document.querySelector('.toolbar-alert-list').textContent.includes('New lease')&&!document.querySelector('.toolbar-alert-list').textContent.includes('Room added')`));
        assert.deepEqual((await stored()).map(alert=>alert.read),[false,true],'Opening the bell must preserve individual read states');
        await check(`owner tenant-only bell ${width}x${height}`);checks++;
        console.log(`Passed owner bottom-right feedback, dismissal, unchanged layout and tenant-only notification history: ${width}x${height}`);continue;
      }
      if(tenantLeasesOnly){
        currentRole='tenant';currentTab='leases';tenantLeaseMessageTargets=[];tenantLeasePaymentWrites=[];
        tenantLeaseRows=Array.from({length:18},(_,i)=>({...leases[0],id:i+1,booking_id:i+31,owner_id:44,room_number:i===1?'North Wing Premium Room 102':String(101+i),boarding_house_name:i===1?'Estancia Cozy Boarding House With A Longer Registered Property Name':property.name,status:['active','active','active','active','ended','cancelled'][i%6],current_payment_status:['overdue','paid','pending','not_due','not_due','not_due'][i%6],current_paid_amount:i%6===1?1500:0,current_remaining_amount:i%6===0||i%6===2?1500:0,current_due_date:i%6<3?'2026-10-14':null,start_date:'2026-01-14',billing_month:'2026-10',notes:'Please share the complete tenancy agreement and included amenities.\n'.repeat(i===0?45:1)+'Full lease notes end here.',property_rules:'Quiet hours after 10 PM.\n'.repeat(20)}));
        await evaluate(`localStorage.setItem('bhms_token','layout-test');localStorage.setItem('bhms_user',${JSON.stringify(JSON.stringify({...owner,role:'tenant'}))});`);
        await send('Page.navigate',{url:origin+'/dashboard?tab=leases'});await ready('.tenant-lease-row');
        await check(`tenant leases ${width}x${height}`);checks++;
        const leaseLayout=await evaluate(`(()=>{const c=document.querySelector('.tenant-leases-card'),r=document.querySelector('.tenant-lease-records'),m=document.querySelector('.main-content');return {card:[c.clientHeight,c.scrollHeight],records:[r.clientHeight,r.clientWidth,r.scrollWidth],main:[m.clientHeight,m.scrollHeight],parts:[...c.children].map(el=>({name:el.className||el.tagName,height:el.getBoundingClientRect().height,top:el.getBoundingClientRect().top}))};})()`);
        if(!(leaseLayout.card[1]<=leaseLayout.card[0]+1&&leaseLayout.records[0]>85&&leaseLayout.records[2]<=leaseLayout.records[1]+1&&leaseLayout.main[1]<=leaseLayout.main[0]+1))await screenshot(`tenant-leases-overflow-${width}`);
        assert(leaseLayout.card[1]<=leaseLayout.card[0]+1&&leaseLayout.records[0]>85&&leaseLayout.records[2]<=leaseLayout.records[1]+1&&leaseLayout.main[1]<=leaseLayout.main[0]+1,'Lease tab must fit the viewport with a usable internally scrolling record list: '+JSON.stringify(leaseLayout));
        assert.equal(await evaluate(`document.querySelectorAll('.tenant-lease-row').length`),18);
        assert.equal(await evaluate(`document.querySelectorAll('.lease-actions .pay-rent').length`),3,'Only unpaid active leases may offer rent review');
        if([1920,1366,390,320,844].includes(width))await screenshot(`tenant-leases-${width}`);
        await evaluate(`document.querySelector('app-tenant-leases .filter-search-button').click()`);await ready('app-tenant-leases .filter-inline-input');
        await checkExpandedSearch('.tenant-leases-card', '.lease-button');
        await evaluate(`(()=>{const f=document.querySelector('app-tenant-leases .filter-inline-input');f.value='North Wing';f.dispatchEvent(new Event('input',{bubbles:true}));})()`);await wait(100);
        assert.equal(await evaluate(`document.querySelectorAll('.tenant-lease-row').length`),1);await check(`tenant lease search ${width}x${height}`);checks++;
        await evaluate(`(()=>{const f=document.querySelector('app-tenant-leases .filter-inline-input');f.value='';f.dispatchEvent(new Event('input',{bubbles:true}));})()`);await wait(80);
        await evaluate(`document.querySelector('app-tenant-leases .filter-search-button').click()`);await wait(80);
        await evaluate(`document.querySelector('.tenant-lease-row[aria-label="View lease details for Room 101"] .lease-room').click()`);await ready('.tenant-lease-dialog');
        assert(await evaluate(`(()=>{const d=document.querySelector('.tenant-lease-dialog'),r=d.getBoundingClientRect(),b=d.querySelector('.lease-dialog-body'),f=d.querySelector('footer').getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight&&r.left>=0&&r.right<=innerWidth&&d.scrollWidth<=d.clientWidth+1&&d.scrollHeight<=d.clientHeight+1&&b.clientHeight>65&&f.bottom<=innerHeight&&document.activeElement.classList.contains('lease-close')&&document.querySelector('.tenant-leases-card').hasAttribute('inert')&&d.textContent.includes('Full lease notes end here.');})()`),'Tenant lease details must contain long notes, stay within the viewport and keep actions visible');
        assert(await evaluate(`(()=>{const d=document.querySelector('.tenant-lease-dialog'),h=d.querySelector('.lease-dialog-heading'),icon=h.querySelector('.lease-detail-message'),m=icon.getBoundingClientRect(),x=h.querySelector('.lease-close').getBoundingClientRect(),hero=d.querySelector('.lease-current-rent');return getComputedStyle(h).backgroundImage.includes('linear-gradient')&&hero===d.querySelector('.lease-dialog-body').firstElementChild&&hero.dataset.status==='overdue'&&d.querySelector('.lease-information h3')&&d.querySelector('.lease-references').tagName==='DETAILS'&&!d.querySelector('.lease-references').open&&icon.getAttribute('aria-label')==='Message property'&&m.width>=44&&m.height>=44&&Math.abs(m.top-x.top)<2&&m.right<x.left&&!d.querySelector('footer .lease-detail-message');})()`),'Lease details must prioritize rent status, group terms, collapse references, and place messaging beside X');
        await check(`tenant lease details ${width}x${height}`);checks++;
        await evaluate(`document.querySelector('.lease-detail-message').click()`);await ready('.browse-message[open] app-message-record .summary');
        assert.deepEqual(tenantLeaseMessageTargets,[],'Opening messaging must not create an empty conversation');
        assert(await evaluate(`!!document.querySelector('.tenant-lease-dialog')&&location.search.includes('tab=leases')`),'Messaging must preserve the lease details');
        await evaluate(`document.querySelector('.browse-message .dismiss').click()`);

        if([1920,1366,390,320,844].includes(width))await screenshot(`tenant-lease-details-${width}`);
        assert(await evaluate(`!document.querySelector('.tenant-lease-dialog .lease-notes').open`),'Long tenancy notes must start collapsed');
        await evaluate(`document.querySelector('.tenant-lease-dialog .lease-notes>summary').click()`);
        assert(await evaluate(`(()=>{const d=document.querySelector('.tenant-lease-dialog'),notes=d.querySelector('.lease-notes'),body=d.querySelector('.lease-dialog-body'),footer=d.querySelector('footer').getBoundingClientRect();return notes.open&&notes.textContent.includes('Full lease notes end here.')&&body.scrollHeight>body.clientHeight&&footer.bottom<=innerHeight&&d.scrollWidth<=d.clientWidth+1;})()`),'Expanded notes must retain the full message and scroll inside the card with payment actions visible');
        await evaluate(`document.querySelector('.tenant-lease-dialog .lease-notes>summary').click()`);
        await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape'});await wait(80);
        assert(await evaluate(`!document.querySelector('.tenant-lease-dialog')&&document.activeElement.classList.contains('tenant-lease-row')`),'Escape must return focus to the lease record');
        await evaluate(`document.querySelector('.lease-actions [aria-label="Pay rent for Room 101"]').click()`);await ready('.payment-flow-modal .payment-form select');
        assert(await evaluate(`location.search.includes('tab=payments')&&document.querySelector('.payment-form select').value==='31'&&document.querySelector('.payment-form input[type=month]').value==='2026-10'`),'Pay rent must open the existing review for the correct lease and month');
        assert.equal(tenantLeasePaymentWrites.length,0,'Opening rent review must not charge or submit');await check(`tenant lease payment review ${width}x${height}`);checks++;
        await evaluate(`document.querySelector('.payment-modal-close').click()`);await send('Page.navigate',{url:origin+'/dashboard?tab=leases'});await ready('.tenant-lease-row');
        await evaluate(`document.querySelector('.lease-actions .lease-message-action').click()`);await ready('.browse-message[open] app-message-record .summary');
        assert.deepEqual(tenantLeaseMessageTargets,[]);assert(await evaluate(`location.search.includes('tab=leases')`));
        await evaluate(`document.querySelector('.browse-message .dismiss').click()`);
        tenantLeaseRows=[];await send('Page.navigate',{url:origin+'/dashboard?tab=leases'});await ready('.lease-empty');await check(`tenant empty leases ${width}x${height}`);checks++;
        assert.equal(tenantLeasePaymentWrites.length,0);console.log(`Passed tenant lease layout, search, details, safe payment review and messaging: ${width}x${height}`);continue;
      }
      if(tenantVisitArchiveOnly){
        checks+=await tenantVisitArchiveScenario.run({send,evaluate,ready,check,screenshot,origin,width,height,owner,setRole:(role,tab)=>{currentRole=role;currentTab=tab;}});
        console.log(`Passed tenant visit archive, restore, detail actions and deletion: ${width}x${height}`);continue;
      }
      if(tenantVisitActionsOnly){
        currentRole='tenant';currentTab='visits';tenantVisitWrites=[];tenantVisitMessageTargets=[];tenantVisitEdits=[];
        tenantVisitRows=visits.slice(0,4).map((row,i)=>({...row,id:i+1,tenant_id:1,owner_id:44,status:['pending','approved','declined','cancelled'][i],owner_name:'Alex Property Owner With A Long Registered Name',owner_email:'alex.owner.with.a.long.email.address@example.com',boarding_house_name:'Estancia Boarding House With A Longer Property Name',room_image_urls:i===3?[]:[tenantPreviewUrl,tenantPreviewUrl+'?photo=2'],message:i===0?'Please share the full viewing instructions.\n'.repeat(45)+'Full message ends here.':row.message}));
        await evaluate(`localStorage.setItem('bhms_token','layout-test');localStorage.setItem('bhms_user',${JSON.stringify(JSON.stringify({...owner,role:'tenant'}))});`);
        await send('Page.navigate',{url:origin+'/dashboard?tab=visits'});await ready('.tenant-visits-card .visit-request-record');
        await ready('.tenant-visits-table .visit-cancel-action');
        if (!tenantVisitLayoutOnly) {
        assert(await evaluate(`(()=>{const card=document.querySelector('.tenant-visits-card'),copy=card.querySelector('.visit-heading-copy');return parseFloat(getComputedStyle(card).paddingTop)<=14&&copy.querySelector('p').textContent.includes('Your room viewings');})()`),'Tenant visits must use compact card padding and a booking-style subtitle');
        assert(await evaluate(`(()=>{const panel=document.querySelector('.tenant-visits-card .filter-mobile-bar'),buttons=[...panel.querySelectorAll('button')];return buttons.length===2&&buttons.every(el=>{const r=el.getBoundingClientRect();return r.width>=36&&r.height>=36&&r.left>=0&&r.right<=innerWidth;})&&!!panel.querySelector('.filter-summary[aria-haspopup=dialog]')&&!!panel.querySelector('.filter-search-button');})()`),'Tenant visit filter and search buttons must be visible, accessible and fit the viewport');
        assert.equal(await evaluate(`document.querySelector('.tenant-visits-table th:last-child').textContent.trim()`),'Actions');
        }
        const records=width>700?'.tenant-visits-table tbody tr':'.tenant-visit-mobile-list article';
        const recordLink=width>700?'.visit-tenant-link':'.visit-mobile-title';
        if (tenantVisitLayoutOnly) {
          await evaluate(`document.querySelector('${records} ${recordLink}').click()`);await ready('.tenant-visit-details');
          assert(await evaluate(`(()=>{const modal=document.querySelector('.tenant-visit-details'),body=modal.querySelector('.visit-detail-body'),grid=body.querySelector('.booking-detail-grid'),date=grid.querySelector('.visit-detail-date'),time=grid.querySelector('.visit-detail-time'),photos=body.querySelector('.visit-detail-photos'),notes=body.querySelector('.booking-notes'),b=body.getBoundingClientRect(),d=date.getBoundingClientRect(),t=time.getBoundingClientRect();return body.firstElementChild===grid&&grid.firstElementChild===date&&date.nextElementSibling===time&&Math.abs(d.top-t.top)<2&&d.top>=b.top&&t.bottom<=b.bottom&&getComputedStyle(date).backgroundColor==='rgb(234, 246, 240)'&&getComputedStyle(time).backgroundColor==='rgb(237, 244, 251)'&&photos.tagName==='DETAILS'&&!photos.open&&body.lastElementChild===photos&&!!(notes.compareDocumentPosition(photos)&Node.DOCUMENT_POSITION_FOLLOWING)&&body.scrollTop===0;})()`),'Tenant visit details must open on the highlighted schedule, with photos after request information');
          assert(await evaluate(`(()=>{const modal=document.querySelector('.tenant-visit-details'),footer=modal.querySelector('.visit-detail-footer'),r=modal.getBoundingClientRect(),f=footer.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth&&r.top>=0&&r.bottom<=innerHeight&&f.bottom<=innerHeight&&footer.querySelector('.visit-edit-action')&&footer.querySelector('.visit-cancel-action')&&modal.querySelector('header .visit-message-owner')&&modal.scrollWidth<=modal.clientWidth+1;})()`),'Compact tenant details and their actions must fit the viewport');
          await check(`tenant visit schedule first ${width}x${height}`);checks++;
          assert(await evaluate(`(()=>{const modal=document.querySelector('.tenant-visit-details'),footer=modal.querySelector('.visit-detail-footer'),edit=footer.querySelector('.visit-edit-action').getBoundingClientRect(),cancel=footer.querySelector('.visit-cancel-action').getBoundingClientRect(),message=modal.querySelector('header .visit-message-owner'),m=message.getBoundingClientRect(),x=modal.querySelector('.modal-close').getBoundingClientRect();return Math.abs(edit.top-cancel.top)<2&&edit.height>=44&&cancel.height>=44&&m.height>=44&&Math.abs(m.top-x.top)<2&&m.right<x.left&&!footer.querySelector('.visit-message-owner');})()`),'Edit and Cancel must align together, with messaging beside X in the header');
          if([1920,390,320,844].includes(width))await screenshot(`tenant-visit-schedule-${width}`);
          await evaluate(`document.querySelector('.tenant-visit-details .visit-detail-body').scrollTop=100000`);
          await evaluate(`document.querySelector('.tenant-visit-details .visit-detail-photos>summary').click()`);
        await ready('.tenant-visit-details .room-photo-stage img');
          await checkRoomViewer('.tenant-visit-details','tenant-visit-bottom-photos',width,height);checks++;
          await evaluate(`document.querySelector('.tenant-visit-details .visit-detail-body').scrollTop=0`);
          console.log(`Passed tenant schedule-first visit details, bottom gallery and fixed actions: ${width}x${height}`);continue;
        }
        await ready(records+' .room-photo-preview img');
        assert(await evaluate(`(()=>{const img=document.querySelector('${records} .room-photo-preview img');return img.complete&&img.naturalWidth>0&&img.getBoundingClientRect().height<=50;})()`),'Visit records must show compact room thumbnails');
        assert(await evaluate(`(()=>{const rows=[...document.querySelectorAll('${records}')];return rows.every(row=>!row.querySelector('.tenant-visit-view'))&&!!rows[0].querySelector('.visit-cancel-action')&&!rows[1].querySelector('.visit-cancel-action,.visit-delete-action')&&!!rows[2].querySelector('.visit-delete-action')&&!!rows[3].querySelector('.visit-delete-action');})()`),'Each request must have only status-permitted actions, without View details buttons');
        await evaluate(`document.querySelector('${records} .visit-cancel-action').click()`);await ready('.cancel-visit-confirmation');
        assert.equal(tenantVisitWrites.length,0);assert(await evaluate(`document.querySelector('.cancel-visit-confirmation h2').textContent.includes('Cancel 1 pending')`));
        await evaluate(`document.querySelector('.visit-cancel-keep').click()`);await wait(80);
        await evaluate(`document.querySelector('${records} ${recordLink}').click()`);await ready('.tenant-visit-details');
        await evaluate(`document.querySelector('.tenant-visit-details .visit-detail-photos>summary').click()`);
        await ready('.tenant-visit-details .room-photo-stage img');
        await evaluate(`document.querySelector('.tenant-visit-details .photo-next').click()`);await wait(100);
        assert(await evaluate(`document.querySelector('.tenant-visit-details .photo-count').textContent.includes('2 / 2')&&document.querySelector('.tenant-visit-details .room-photo-stage img').src.includes('photo=2')`),'Visit details must browse all room photos without closing the record');
        await checkRoomViewer('.tenant-visit-details','tenant-visit',width,height);checks++;
        assert(await evaluate(`(()=>{const modal=document.querySelector('.tenant-visit-details'),message=modal.querySelector('header .visit-message-owner'),m=message.getBoundingClientRect(),x=modal.querySelector('.modal-close').getBoundingClientRect();return !message.disabled&&m.right<x.left&&Math.abs(m.top-x.top)<2&&!modal.querySelector('footer .visit-message-owner');})()`),'Message owner must be an icon beside X in the header');
        assert(await evaluate(`document.querySelector('.tenant-visit-details').textContent.includes('Full message ends here.')`),'Long visit messages must not be trimmed');
        assert(await evaluate(`(()=>{const button=document.querySelector('.tenant-visit-details .visit-cancel-action').getBoundingClientRect();return button.top>=0&&button.bottom<=innerHeight&&document.querySelector('.tenant-visit-details .visit-detail-body').scrollHeight>document.querySelector('.tenant-visit-details .visit-detail-body').clientHeight;})()`),'Detail actions must remain visible while long content scrolls internally');
        await check(`tenant compact visit details ${width}x${height}`);checks++;
        if([1920,701,390,320].includes(width))await screenshot(`tenant-visit-details-${width}`);
        assert(await evaluate(`(()=>{const a=document.querySelector('.tenant-visit-details .visit-edit-action'),b=document.querySelector('.tenant-visit-details .visit-cancel-action');return a.nextElementSibling===b&&Math.abs(a.getBoundingClientRect().top-b.getBoundingClientRect().top)<2;})()`),'Edit must be beside Cancel for pending requests');
        await evaluate(`document.querySelector('.visit-edit-action').click()`);await ready('.visit-editor input[name="visitDate"]');
        assert(await evaluate(`document.querySelector('.editor-save').disabled`),'Unchanged visit requests must not be saveable');
        await check(`tenant visit editor ${width}x${height}`);checks++;
        assert(await evaluate(`(()=>{const dialog=document.querySelector('.visit-editor'),r=dialog.getBoundingClientRect(),f=dialog.querySelector('footer').getBoundingClientRect();return r.left>=0&&r.right<=innerWidth&&r.top>=0&&r.bottom<=innerHeight&&f.bottom<=innerHeight&&dialog.scrollWidth<=dialog.clientWidth+1&&document.querySelector('.visit-details-overlay').hasAttribute('inert');})()`),'Edit form and fixed footer must fit the viewport');
        if([1920,390,320,844].includes(width))await screenshot(`tenant-visit-editor-${width}`);
        await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape'});await wait(100);
        assert(await evaluate(`!document.querySelector('.visit-editor')&&!!document.querySelector('.tenant-visit-details')`),'Escape must close only the editor and discard unsaved changes');assert.equal(tenantVisitEdits.length,0);
        await evaluate(`document.querySelector('.visit-edit-action').click()`);await ready('.visit-editor input[name="visitDate"]');
        await evaluate(`(()=>{for(const [name,value] of [['visitDate','2026-11-02'],['visitTime','10:30'],['visitMessage','Updated viewing request.']]){const input=document.querySelector('[name="'+name+'"]');input.value=value;input.dispatchEvent(new Event('input',{bubbles:true}));}})()`);await wait(80);
        await evaluate(`document.querySelector('.editor-close').click()`);await ready('.editor-confirmation.is-discard[open]');
        await check(`visit draft discard ${width}x${height}`);checks++;
        await evaluate(`document.querySelector('.editor-keep-editing').click()`);await wait(60);
        assert.equal(await evaluate(`document.querySelector('[name="visitMessage"]').value`),'Updated viewing request.');
        await evaluate(`document.querySelector('.editor-save').click()`);await ready('.editor-confirmation[open]');
        await check(`visit save confirmation ${width}x${height}`);checks++;
        assert.equal(tenantVisitEdits.length,0,'Opening confirmation must not save a visit');
        if([1920,390,320,844].includes(width))await screenshot(`visit-save-confirmation-${width}`);
        await evaluate(`document.querySelector('.editor-confirm-action').click()`);await wait(200);await ready('.tenant-visit-details .visit-edit-action');
        assert.equal(tenantVisitEdits.length,1);assert(await evaluate(`!document.querySelector('.visit-editor')&&document.querySelector('.tenant-visit-details').textContent.includes('Updated viewing request.')`),'Saving must refresh the full details without changing its pending status');
        await evaluate(`document.querySelector('.tenant-visit-details .visit-cancel-action').click()`);await ready('.cancel-visit-confirmation');
        assert(await evaluate(`(()=>{const button=document.querySelector('.visit-cancel-keep'),r=button.getBoundingClientRect();return document.querySelector('.visit-details-overlay').hasAttribute('inert')&&!!document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)?.closest('.cancel-visit-confirmation');})()`),'The confirmation must appear above the inactive full details card');
        await evaluate(`document.querySelector('.visit-cancel-keep').click()`);await wait(80);
        await evaluate(`document.querySelector('.tenant-visit-details .modal-close').click()`);await ready('.tenant-visits-card');
        if([1920,390].includes(width)){
          await evaluate(`document.querySelectorAll('${records}')[2].querySelector('${recordLink}').click()`);await ready('.tenant-visit-details .visit-delete-action');
          await evaluate(`document.querySelector('.tenant-visit-details .visit-delete-action').click()`);await ready('.delete-visit-confirmation');
          assert(await evaluate(`document.querySelector('.delete-visit-confirmation h2').textContent.includes('Delete visit request')`));
          await evaluate(`document.querySelector('.visit-delete-keep').click()`);await wait(80);
          await evaluate(`document.querySelector('.tenant-visit-details .modal-close').click()`);await wait(80);
          await evaluate(`document.querySelectorAll('${records}')[1].querySelector('${recordLink}').click()`);await ready('.tenant-visit-details');
          assert(await evaluate(`!document.querySelector('.tenant-visit-details .visit-cancel-action,.tenant-visit-details .visit-delete-action,.tenant-visit-details .visit-edit-action')`),'Approved visit details must remain protected');
          await evaluate(`document.querySelector('.tenant-visit-details .modal-close').click()`);await wait(80);
        }
        const positions=()=>evaluate(`(()=>{const c=document.querySelector('.tenant-visits-card').getBoundingClientRect(),f=document.querySelector('.tenant-visits-card app-responsive-filters').getBoundingClientRect(),r=document.querySelector('.tenant-visits-table').getBoundingClientRect();return [c.top,f.top,r.top,r.height];})()`);
        const before=await positions();
        assert.equal(await evaluate(`document.querySelector('.tenant-visits-card .visit-record-heading h3').textContent.trim()`),'Visit requests');
        assert.equal(await evaluate(`Boolean(document.querySelector('.tenant-visits-card .visit-bulk-actions'))`),false);
        await evaluate(`[...document.querySelectorAll('.tenant-visits-card input[aria-label="Select all visible visit requests"]')].find(el=>el.getClientRects().length).click()`);await ready('.tenant-visits-card .visit-bulk-cancel');
        const after=await positions();assert(before.every((n,i)=>Math.abs(n-after[i])<2),'Showing tenant bulk actions must not shift filters or records: '+JSON.stringify({width,height,before,after,heading:await evaluate(`(()=>{const h=document.querySelector('.visit-record-heading'),a=h.querySelector('.visit-bulk-actions');return {height:h.getBoundingClientRect().height,actions:a.getBoundingClientRect().height,margin:getComputedStyle(a).margin};})()`)}));
        await screenshot(`tenant-visit-selection-debug-${width}`);
        const actionLayout=await evaluate(`(()=>{const heading=document.querySelector('.tenant-visits-card .visit-record-heading').getBoundingClientRect(),title=document.querySelector('.tenant-visits-card h3').getBoundingClientRect(),buttons=[...document.querySelectorAll('.tenant-visits-card .visit-bulk-actions button')];return {heading:heading.toJSON(),title:title.toJSON(),buttons:buttons.map(el=>({text:el.textContent,...el.getBoundingClientRect().toJSON()}))};})()`);
        assert(actionLayout.buttons.every(r=>r.left>=actionLayout.title.right-1&&r.right<=actionLayout.heading.right+1&&r.top>=actionLayout.heading.top-1&&r.bottom<=actionLayout.heading.bottom+1&&r.height>=36)&&actionLayout.buttons[0].text.includes('(1)')&&actionLayout.buttons[1].text.includes('(2)'),'Tenant bulk controls must fit right of the title with eligible counts: '+JSON.stringify(actionLayout));
        const table=await evaluate(`(()=>{const el=document.querySelector('.tenant-visits-table');return {width:el.clientWidth,scroll:el.scrollWidth};})()`);assert(table.scroll<=table.width+1,'Tenant visit records must fit without sideways scrolling');
        await check(`tenant visit selected ${width}x${height}`);checks++;
        if([1920,701,390,320].includes(width))await screenshot(`tenant-visit-bulk-${width}`);
        await evaluate(`document.querySelector('.visit-bulk-cancel').click()`);await ready('.cancel-visit-confirmation');
        assert.equal(tenantVisitWrites.length,0,'Opening a cancellation confirmation must not change records');
        assert(await evaluate(`document.activeElement.classList.contains('visit-cancel-keep')`),'Cancellation must focus Keep requests');
        await check(`tenant visit cancellation ${width}x${height}`);checks++;
        await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape'});await wait(80);assert.equal(tenantVisitWrites.length,0);
        await evaluate(`document.querySelector('.visit-bulk-cancel').click()`);await ready('.cancel-visit-confirmation');
        await evaluate(`document.querySelector('.visit-cancel-confirm').click()`);await ready('.tenant-visits-card:not([inert])');await wait(150);
        assert.deepEqual(tenantVisitWrites,[{action:'cancel',body:{ids:[1],confirmAction:true}}]);
        assert.equal(tenantVisitRows.length,4,'Cancellation must retain visit history');assert.equal(tenantVisitRows[1].status,'approved');
        await ready('.main-content > .notice');
        assert.deepEqual(await positions(),before,'Action feedback must not push the card, filters or table down');
        const feedbackBounds=await evaluate(`(()=>{const n=document.querySelector('.main-content > .notice'),c=document.querySelector('.tenant-visits-card');return {notice:n.getBoundingClientRect().toJSON(),card:c.getBoundingClientRect().toJSON(),button:n.querySelector('button').getBoundingClientRect().toJSON(),position:getComputedStyle(n).position,viewport:[innerWidth,innerHeight]};})()`);
        assert(await evaluate(`(()=>{const notice=document.querySelector('.main-content > .notice'),r=notice.getBoundingClientRect(),card=document.querySelector('.tenant-visits-card').getBoundingClientRect(),button=notice.querySelector('button').getBoundingClientRect();return getComputedStyle(notice).position==='fixed'&&r.width<=361&&r.height<=100&&r.right<=card.right+1&&r.bottom<=card.bottom+1&&innerWidth-r.right<=41&&innerHeight-r.bottom<=25&&r.left>=0&&button.width>=40&&button.height>=40;})()`),'Action feedback must be compact at the bottom-right card corner and fit on mobile: '+JSON.stringify(feedbackBounds));
        await check(`tenant visit compact feedback ${width}x${height}`);checks++;
        if([1920,390,320].includes(width))await screenshot(`tenant-visit-feedback-${width}`);
        await evaluate(`document.querySelector('.notice button').click()`);assert(await evaluate(`!document.querySelector('.notice')`),'Closing feedback must remove only the toast');
        await evaluate(`[...document.querySelectorAll('.tenant-visits-card input[aria-label="Select all visible visit requests"]')].find(el=>el.getClientRects().length).click()`);await ready('.visit-bulk-delete');
        await evaluate(`document.querySelector('.visit-bulk-delete').click()`);await ready('.delete-visit-confirmation');
        assert(await evaluate(`document.querySelector('.delete-visit-confirmation').textContent.includes('Delete 3 visit requests')`));
        await check(`tenant visit deletion ${width}x${height}`);checks++;
        await evaluate(`document.querySelector('.visit-delete-keep').click()`);await wait(80);assert.equal(tenantVisitWrites.length,1);
        await evaluate(`document.querySelector('.visit-bulk-delete').click()`);await ready('.delete-visit-confirmation');
        await evaluate(`document.querySelector('.visit-delete-confirm').click()`);await ready('.tenant-visits-card:not([inert])');await wait(150);
        assert.deepEqual(tenantVisitWrites[1],{action:'delete',body:{ids:[1,3,4],confirmAction:true}});
        assert.deepEqual(tenantVisitRows.map(row=>row.id),[2],'Approved visits must survive every tenant bulk action');
        assert(await evaluate(`[...document.querySelectorAll('.tenant-visits-card input[type="checkbox"]')].every(el=>el.disabled)`),'Only approved visits remain, so all selection controls must be disabled');
        await check(`tenant visit protected approved ${width}x${height}`);checks++;
        await evaluate(`document.querySelector('${records} ${recordLink}').click()`);await ready('.tenant-visit-details .visit-message-owner');
        await evaluate(`document.querySelector('.visit-message-owner').click()`);await ready('.browse-message[open] app-message-record .summary');
        assert.deepEqual(tenantVisitMessageTargets,[],'Opening Message owner must not create an empty conversation');
        assert(await evaluate(`new URL(location.href).searchParams.get('tab')==='visits'&&!!document.querySelector('.visit-details-modal')`),'Message owner must preserve the visit details and route');
        await check(`visit message owner ${width}x${height}`);checks++;
        console.log(`Passed tenant visit heading, stable responsive selection, confirmed cancellation/deletion: ${width}x${height}`);continue;
      }
      if (recordActivityOnly) {
        currentRole = 'owner'; currentTab = 'bookings'; ownerRecordsMode = 'normal'; activityPhase = 0;
        await evaluate(`localStorage.removeItem('bhms:owner:1:activity-v1');localStorage.setItem('bhms_token','layout-test');localStorage.setItem('bhms_user',${JSON.stringify(JSON.stringify(owner))});`);
        await send('Page.navigate', { url: origin + '/dashboard?tab=bookings' }); await ready('.owner-bookings-card');
        assert.equal(await evaluate(`document.querySelectorAll('[data-new-record]').length`), 0, 'Historical records must not all be labeled new');
        activityPhase = 1; await ready('[data-new-record]');
        const openBell = async () => { await evaluate(`document.querySelector('[aria-label^="Open notifications,"]').click()`); await ready('.toolbar-alert-list'); };
        const stored = () => evaluate(`JSON.parse(localStorage.getItem('bhms:owner:1:activity-v1')).alerts`);
        const goto = async (tab, selector) => { currentTab = tab; await evaluate(`[...document.querySelectorAll('.sidebar nav .nav-item')].find(button=>button.textContent.includes(${JSON.stringify({bookings:'Bookings',visits:'Visit requests',payments:'Payments',leases:'Leases'}[tab])})).click()`); await ready(selector); };
        assert.equal((await stored()).length, 3, 'Polling must add only tenant bookings, visits and payments');
        for (const [tab, kind, selector] of [['bookings','booking','.owner-bookings-card'], ['visits','visit','.visit-requests-card'], ['payments','payment','.payment-records-table']]) {
          await goto(tab, selector); await ready(`[recordactivity="${kind}"][data-new-record]`);
          assert.equal((await stored()).filter(alert => !alert.read).length, 3, 'Tab visits must not mark notifications read');
          assert(await evaluate(`(()=>{const row=[...document.querySelectorAll('[recordactivity="${kind}"][data-new-record]')].find(el=>el.getClientRects().length);return row&&row.getAttribute('aria-description').includes('Newly received')&&[...row.querySelectorAll('*')].some(el=>getComputedStyle(el,'::after').content.includes('New'));})()`), `${tab}: visible record must have a New badge on every screen`);
          await check(`new ${tab} ${width}x${height}`); checks++;
          if (tab === 'bookings' && [1920,390,320].includes(width)) await screenshot(`new-booking-${width}`);
        }
        await openBell(); assert.equal(await evaluate(`document.querySelectorAll('.toolbar-alert-record').length`),3);
        assert.equal((await stored()).filter(alert=>!alert.read).length,3,'Opening bell must not mark everything read');
        await check(`notification feed ${width}x${height}`); checks++;
        if ([1920,390,320].includes(width)) await screenshot(`persistent-notifications-${width}`);
        await evaluate(`document.querySelector('.toolbar-alert-record').click()`); await wait(400);
        assert.equal((await stored()).filter(alert=>!alert.read).length,2,'Opening one notification marks only its record read');
        await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape'}); await wait(100);
        await send('Page.navigate',{url:origin+'/dashboard?tab=bookings'}); await ready('.owner-bookings-card');
        assert.equal((await stored()).length,3,'Refresh must retain history');
        await evaluate(`[...document.querySelectorAll('[recordactivity="booking"][data-new-record]')].find(el=>el.getClientRects().length).click()`); await wait(400);
        assert.equal((await stored()).filter(alert=>!alert.read).length,1,'Opening record must mark its notifications read');
        await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape'}); await wait(100);
        await send('Page.navigate',{url:origin+'/dashboard?tab=visits'}); await ready('.visit-requests-card');
        await openBell(); await evaluate(`document.querySelector('.notification-filters button:last-child').click()`); await wait(100);
        assert.equal(await evaluate(`document.querySelectorAll('.toolbar-alert-record').length`),1);
        await evaluate(`document.querySelector('.mark-all-read').click()`); await wait(100);
        assert.equal(await evaluate(`document.querySelectorAll('.toolbar-alert-record').length`),0);
        assert.equal((await stored()).length,3,'Mark all read must never remove history');
        assert.equal(await evaluate(`document.querySelectorAll('[data-new-record]').length`),0,'Mark all read clears record highlights');
        await evaluate(`document.querySelector('.notification-filters button:first-child').click()`); await wait(100);
        assert.equal(await evaluate(`document.querySelectorAll('.toolbar-alert-record').length`),3);
        assert.equal(await evaluate(`document.querySelector('.notification-group-title').textContent.trim()`),'Earlier');
        console.log(`Passed persistent notification history, per-record unread highlights and read actions: ${width}x${height}`); continue;
      }
      if(ownerOverviewOnly){
        currentRole='owner';currentTab='overview';ownerOverviewMode='normal';
        await evaluate(`localStorage.setItem('bhms_token','layout-test');localStorage.setItem('bhms_user',${JSON.stringify(JSON.stringify(owner))});`);
        await send('Page.navigate',{url:origin+'/dashboard'});await ready('app-owner-overview .owner-overview[aria-busy="false"]');
        assert(await evaluate(`document.querySelectorAll('app-owner-overview .summary').length===4&&document.querySelectorAll('.chart-column').length===6&&!!document.querySelector('.capacity-progress')`),'Owner overview must render processed metrics, collection chart and capacity progress');
        await check('owner overview '+width+'x'+height);checks++;
        assert(await evaluate(`[...document.querySelectorAll('app-owner-overview .report-panel,app-owner-overview .summary')].every(el=>el.scrollWidth<=el.clientWidth+1)`),'Report panels must not overflow at any viewport width');
        assert(await evaluate(`!document.querySelector('app-owner-overview .refresh')&&document.querySelector('.report-meta').textContent.includes('every 5 seconds')`),'Overview must update automatically without a Refresh button');
        assert(await evaluate(`(()=>{const cards=[...document.querySelectorAll('app-owner-overview .summary')];return cards.every(card=>parseFloat(getComputedStyle(card.querySelector('strong')).fontSize)>=20&&parseFloat(getComputedStyle(card.querySelector('span')).fontSize)>=10);})()`),'Overview metrics must remain readable on narrow and short screens');
        const cardLayout=await evaluate(`(()=>{const q=s=>document.querySelector(s).getBoundingClientRect();return {finance:q('.financial-panel').toJSON(),capacity:q('.capacity-panel').toJSON(),chart:q('.collection-panel').toJSON(),plot:q('.collection-chart').height,kpiColumns:getComputedStyle(document.querySelector('.summary-grid')).gridTemplateColumns.split(' ').length};})()`);
        if(width>850){assert(cardLayout.finance.right<=cardLayout.chart.left+1&&cardLayout.capacity.right<=cardLayout.chart.left+1,'Both summaries belong to the left of the chart');assert(cardLayout.finance.bottom<=cardLayout.capacity.top+1,'Capacity must follow finance in the compact stack');assert(cardLayout.chart.height>=160&&Math.abs(cardLayout.chart.bottom-cardLayout.capacity.bottom)<=1,'Desktop chart should span both compact summaries');}
        else{assert(cardLayout.finance.bottom<=cardLayout.capacity.top+1&&cardLayout.capacity.bottom<=cardLayout.chart.top+1,'Mobile order must be Financial summary, Room capacity, Collection trend');assert.equal(cardLayout.kpiColumns,2,'Mobile KPIs must use two columns');assert(cardLayout.plot>=150&&cardLayout.plot<=200,'The mobile plot should stay compact beside its collection breakdown');}
        if(width>850&&height>=560)assert(await evaluate(`(()=>{const main=document.querySelector('.main-content'),bottom=document.querySelector('.report-footer').getBoundingClientRect().bottom;return main.scrollHeight<=main.clientHeight+1&&main.scrollTop===0&&bottom<=main.getBoundingClientRect().bottom+1;})()`),'Owner overview must fit the complete desktop viewport without scrolling: '+await evaluate(`JSON.stringify({main:{height:document.querySelector('.main-content').clientHeight,scroll:document.querySelector('.main-content').scrollHeight},panels:[...document.querySelectorAll('.report-panel')].map(p=>({class:p.className,height:p.clientHeight,scroll:p.scrollHeight}))})`));
        assert(await evaluate(`[...document.querySelectorAll('.financial-panel,.capacity-panel,.collection-panel')].every(p=>p.scrollHeight<=p.clientHeight+1)`),'Cards must show their content without internal scrollbars '+width+'x'+height+': '+await evaluate(`JSON.stringify([...document.querySelectorAll('.financial-panel,.capacity-panel,.collection-panel')].map(p=>({name:p.className,height:p.clientHeight,scroll:p.scrollHeight,children:[...p.children].map(c=>({class:c.className,height:c.getBoundingClientRect().height,top:c.getBoundingClientRect().top,bottom:c.getBoundingClientRect().bottom}))})))`));
        assert(await evaluate(`!!document.querySelector('.financial-highlight')&&!document.querySelector('.capacity-ring')&&document.querySelector('.capacity-panel').textContent.includes('rooms in maintenance')`),'Income emphasis and honest room maintenance units must remain visible');
        await evaluate(`document.querySelector('.summary-info summary').click()`);await ready('.summary-info[open]');assert(await evaluate(`document.querySelector('.summary-info').textContent.includes('Deposits are shown separately and are not income')`));await check('Owner financial calculation help');checks++;await evaluate(`document.querySelector('.summary-info summary').click()`);
        await screenshot(`owner-overview-${width}x${height}`);
        await evaluate(`document.querySelector('.chart-data-trigger').focus();document.querySelector('.chart-data-trigger').click()`);await ready('.report-dialog[open]');await check('owner overview chart data');checks++;
        assert(await evaluate(`document.querySelectorAll('.chart-data tbody tr').length===6`),'Chart must provide accessible exact monthly values');
        await evaluate(`document.querySelector('.report-dialog .dialog-close').click()`);await wait(50);
        assert(await evaluate(`document.activeElement.matches('.chart-data-trigger')`),'Closing a report must restore its trigger focus');
        await evaluate(`document.querySelector('.property-report-trigger').click()`);await ready('.report-dialog[open]');
        assert(await evaluate(`document.querySelector('.report-dialog').textContent.includes('Property performance')&&document.querySelectorAll('.property-report[role="listitem"]').length>0`),'Property reports must remain available in a native modal');
        await evaluate(`document.querySelector('.report-dialog .dialog-close').click();const period=document.querySelector('app-owner-overview select');period.value=period.options[1].value;period.dispatchEvent(new Event('change',{bubbles:true}));`);await wait(100);
        assert(await evaluate(`document.querySelector('app-owner-overview select').selectedIndex===1&&!document.querySelector('app-owner-overview .export').disabled`),'Month selection must update a ready exportable report');
        const nextPoll=async()=>{const before=ownerOverviewPolls;for(let i=0;i<160;i++){if(ownerOverviewPolls>before){await ready('app-owner-overview .owner-overview[aria-busy="false"]');return;}await wait(50);}throw new Error('Overview did not poll automatically: '+JSON.stringify({before,count:ownerOverviewPolls,errors,state:await evaluate(`({visibility:document.visibilityState,meta:document.querySelector('.report-meta')?.textContent,busy:document.querySelector('.owner-overview')?.getAttribute('aria-busy'),dialogs:document.querySelectorAll('dialog[open]').length})`)}));};
        if(width===1440||width===390){
          ownerOverviewMode='error';await nextPoll();
          assert(await evaluate(`!!document.querySelector('app-owner-overview [role="alert"]')&&document.querySelector('app-owner-overview .export').disabled&&document.querySelector('.income > strong').textContent.trim()===String.fromCharCode(0x2014)&&!document.querySelector('.collection-chart')`),'Failed financial data must show an unavailable state, never stale totals');
          await check('owner overview failed payments');checks++;
          ownerOverviewMode='empty';await nextPoll();
          assert(await evaluate(`document.querySelector('.property-panel').textContent.includes('No properties yet')&&!document.querySelector('app-owner-overview .export').disabled`),'An empty portfolio must render honest zeros and an empty property report');
          await check('owner overview empty');checks++;
          ownerOverviewMode='normal';await nextPoll();
        }
        await evaluate(`document.querySelector('.attention-list button').click()`);await ready('.owner-bookings-card');
        assert(await evaluate(`new URL(location.href).searchParams.get('tab')==='bookings'`),'Review shortcuts must navigate to the matching dashboard tab');
        console.log(`PASS ${width}x${height}: owner overview, monthly reports, chart data and navigation`);continue;
      }
      if(roomDialogsOnly){
        currentRole='owner';currentTab='rooms';ownerRecordsMode='many';roomEditorWrites=[];
        await evaluate(`localStorage.setItem('bhms_token','layout-test');localStorage.setItem('bhms_user',${JSON.stringify(JSON.stringify(owner))});`);
        await send('Page.navigate',{url:origin+'/dashboard?tab=rooms'});await ready('.owner-room-card');
        await evaluate(`document.querySelector('.owner-room-card').click()`);await ready('.owner-room-details');
        const dialogFits=async(selector,bodySelector,footerSelector,label)=>{
          await check(label);
          const layout=await evaluate(`(()=>{const card=document.querySelector('${selector}'),body=card.querySelector('${bodySelector}'),footer=card.querySelector('${footerSelector}'),r=card.getBoundingClientRect(),f=footer.getBoundingClientRect();return{top:r.top,bottom:r.bottom,footerBottom:f.bottom,footerTop:f.top,horizontal:body.scrollWidth-body.clientWidth,outerScroll:card.scrollHeight-card.clientHeight,buttons:[...footer.querySelectorAll('button')].map(el=>({height:el.getBoundingClientRect().height,left:el.getBoundingClientRect().left,right:el.getBoundingClientRect().right})),left:r.left,right:r.right}})()`);
          assert(layout.top>=0&&layout.bottom<=height+1&&layout.footerBottom<=layout.bottom+1&&layout.horizontal<=1&&layout.outerScroll<=1,'Only the dialog body may scroll: '+JSON.stringify(layout));
          assert(layout.buttons.every(button=>button.height>=44&&button.left>=layout.left&&button.right<=layout.right+1),'Footer controls must remain visible and touch friendly: '+JSON.stringify(layout));
          await evaluate(`document.querySelector('${selector} ${bodySelector}').scrollTop=300`);await wait(50);
          assert.equal(await evaluate(`document.querySelector('${selector} ${footerSelector}').getBoundingClientRect().top`),layout.footerTop,'Body scrolling must not move the footer');
          checks++;
        };
        await dialogFits('.owner-room-details','.room-detail-content','.room-detail-actions',`compact room details ${width}x${height}`);
        const collapsedHeight=await evaluate(`document.querySelector('.owner-room-details').getBoundingClientRect().height`);
        assert(await evaluate(`document.querySelector('.room-description-toggle').getAttribute('aria-expanded')==='false'&&document.querySelector('#room-description-text').scrollHeight>document.querySelector('#room-description-text').clientHeight`),'Long descriptions must start as compact previews');
        if(width>850&&height>=625)assert(collapsedHeight<550,'Collapsed descriptions and deposit estimate must stay compact: '+collapsedHeight);
        await evaluate(`document.querySelector('.room-description-toggle').click()`);await wait(60);
        assert(await evaluate(`document.querySelector('.room-description-toggle').textContent==='See less'&&!document.querySelector('#room-description-text').classList.contains('room-description-collapsed')`),'See more must expose the entire description');
        await dialogFits('.owner-room-details','.room-detail-content','.room-detail-actions',`expanded room description ${width}x${height}`);
        await evaluate(`document.querySelector('.room-description-toggle').click();document.querySelector('.room-detail-content').scrollTop=0`);await wait(60);
        assert(Math.abs(await evaluate(`document.querySelector('.owner-room-details').getBoundingClientRect().height`)-collapsedHeight)<1,'See less must restore compact height');
        assert(await evaluate(`document.querySelector('.room-detail-description').textContent.includes('Full room description ends here.')`),'Details must preserve the complete description');
        await evaluate(`document.querySelector('.room-detail-content').scrollTop=0;document.querySelector('.room-gallery .next').click()`);
        assert(await evaluate(`document.querySelector('.gallery-counter').textContent.includes('2 / 2')`),'All photos must remain navigable');
        if(width>850)assert(await evaluate(`Math.abs(document.querySelector('.room-gallery').getBoundingClientRect().top-document.querySelector('.room-detail-description').getBoundingClientRect().top)<1`),'Desktop photos and description must share a compact row');
        if([1440,390,320].includes(width))await screenshot(`room-details-refined-${width}`);
        await evaluate(`document.querySelector('.room-detail-actions .room-edit').click()`);await ready('.room-editor');
        assert(await evaluate(`document.activeElement.matches('.room-editor > .modal-close')&&document.querySelector('.app-shell').inert&&document.querySelector('.room-editor').getAttribute('aria-labelledby')==='room-editor-title'`),'Editor must be a labelled, focused modal');
        await dialogFits('.room-editor','.room-editor-body','.room-editor-footer',`compact room editor ${width}x${height}`);
        assert.equal(await evaluate(`document.querySelectorAll('.room-editor-field-grid [name]').length`),7,'Room information and the required-deposit rule must remain available');
        if(width<=700)assert(await evaluate(`[...document.querySelectorAll('.room-editor-fields input,.room-editor-fields select,.room-editor-fields textarea')].filter(el=>el.getClientRects().length).every(el=>el.getBoundingClientRect().height>=44&&parseFloat(getComputedStyle(el).fontSize)>=16)`),'Mobile fields must remain readable without focus zoom: '+await evaluate(`JSON.stringify([...document.querySelectorAll('.room-editor-fields input,.room-editor-fields select,.room-editor-fields textarea')].filter(el=>el.getClientRects().length).map(el=>({name:el.name,height:el.getBoundingClientRect().height,font:getComputedStyle(el).fontSize})))`));
        assert(await evaluate(`document.querySelectorAll('.room-edit-section').length===3&&!document.querySelector('.room-photo-editor .room-reservation-settings')`),'Details, pricing and photos must have separate sections');
        await evaluate(`(()=>{const data=new DataTransfer();for(let i=0;i<3;i++){const canvas=document.createElement('canvas');canvas.width=80;canvas.height=60;const ctx=canvas.getContext('2d');ctx.fillStyle=['#bed9c8','#e2cfa9','#b4d2e1'][i];ctx.fillRect(0,0,80,60);const bytes=Uint8Array.from(atob(canvas.toDataURL('image/png').split(',')[1]),c=>c.charCodeAt(0));data.items.add(new File([bytes],'extra-'+i+'.png',{type:'image/png'}));}const field=document.querySelector('.room-edit-dialog input[type=file]');field.files=data.files;field.dispatchEvent(new Event('change',{bubbles:true}));})()`);await wait(60);
        assert(await evaluate(`document.querySelectorAll('.room-edit-dialog .editable-photo-grid figure').length===5&&document.querySelector('.room-edit-photo-count').textContent.trim()==='5 / 5'&&document.querySelector('.room-edit-dialog input[type=file]').disabled`),'Five photos must fit with a count and a disabled full picker');
        await dialogFits('.room-editor','.room-editor-body','.room-editor-footer',`edit room with five photos ${width}x${height}`);
        await evaluate(`document.querySelector('.room-photo-editor').scrollIntoView({block:'nearest'})`);
        if([1920,390,320].includes(width))await screenshot(`room-edit-five-photos-${width}`);
        await evaluate(`for(let i=0;i<3;i++)document.querySelector('.room-edit-dialog .new-photo .remove-photo').click()`);await wait(40);
        await evaluate(`document.querySelector('.room-editor-body').scrollTop=0`);
        if([1440,390,320].includes(width))await screenshot(`room-editor-refined-${width}`);
        await evaluate(`document.querySelector('.room-editor .remove-photo').click()`);
        assert.equal(await evaluate(`document.querySelectorAll('.room-editor .editable-photo-grid figure').length`),1);
        await evaluate(`document.querySelector('.room-editor form').requestSubmit()`);await ready('.editor-confirmation[open]');
        await check(`room save confirmation ${width}x${height}`);
        assert.equal(roomEditorWrites.length,0,'Reviewing changes must not write or delete photos');
        await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape'});await wait(80);
        assert(await evaluate(`!!document.querySelector('.room-editor')&&!document.querySelector('.editor-confirmation')&&document.querySelectorAll('.room-editor .editable-photo-grid figure').length===1`),'Escape from confirmation must preserve local edits');
        await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape'});await wait(80);
        await ready('.editor-confirmation.is-discard[open]');
        await evaluate(`document.querySelector('.editor-confirm-action').click()`);await wait(80);
        assert(await evaluate(`!document.querySelector('.room-editor')&&!document.querySelector('.app-shell').inert`),'Explicit discard must close the editor');
        await evaluate(`document.querySelector('.owner-room-card').click()`);await ready('.owner-room-details');
        assert(await evaluate(`document.querySelector('.gallery-counter').textContent.includes('1 / 2')`),'Cancel must preserve both original photos');
        await evaluate(`document.querySelector('.owner-room-details > .modal-close').click()`);await wait(60);
        await evaluate(`document.querySelectorAll('.owner-room-card')[1].click()`);await ready('.owner-room-details');
        assert(await evaluate(`!!document.querySelector('.room-gallery-empty')&&document.querySelector('#room-details-title').textContent.includes('North Wing')`),'Empty photo state and long room names must remain available');
        await dialogFits('.owner-room-details','.room-detail-content','.room-detail-actions',`room without photos ${width}x${height}`);
        await evaluate(`document.querySelector('.owner-room-details > .modal-close').click()`);await wait(80);
        await evaluate(`document.querySelector('.rooms-page .dashboard-add-button').focus();document.querySelector('.rooms-page .dashboard-add-button').click()`);await ready('.add-room-card');
        assert(await evaluate(`document.activeElement.matches('.add-room-card .modal-close')&&document.querySelector('.app-shell').inert`),'Add room must take focus and protect the background: '+await evaluate(`JSON.stringify({active:document.activeElement.outerHTML.slice(0,240),inert:document.querySelector('.app-shell').inert,dialogs:document.querySelectorAll('.add-room-card').length})`));
        await dialogFits('.add-room-card','.room-editor-body','.room-editor-footer',`compact add room ${width}x${height}`);
        assert(await evaluate(`!document.querySelector('.add-room-card [name="newReservationFee"],.add-room-card [name="rate"],.add-room-card [name="roomPhotos"]')`),'The first Add room step must contain only room details');
        if(width>700&&height>=625)assert(await evaluate(`document.querySelector('.add-room-card .room-editor-body').scrollHeight<=document.querySelector('.add-room-card .room-editor-body').clientHeight+1`),'Normal desktop Add room must fit without internal scrolling');
        assert(await evaluate(`document.querySelector('.add-room-card [name="roomType"]').value===''&&document.querySelector('.add-room-card [name="capacity"]').value===''&&!document.querySelector('.add-room-card [name="capacity"]').readOnly`),'New room type and capacity must start empty');
        for(const [type,capacity,locked]of [['double','2',true],['bedspace','2',false],['single','1',true]]){
          await evaluate(`(()=>{const field=document.querySelector('.add-room-card [name="roomType"]');field.value='${type}';field.dispatchEvent(new Event('change',{bubbles:true}));})()`);await wait(40);
          assert(await evaluate(`document.querySelector('.add-room-card [name="capacity"]').value==='${capacity}'&&document.querySelector('.add-room-card [name="capacity"]').readOnly===${locked}`),'Capacity must track the selected room type and lock only Single/Double');
        }
        if(width<=700)assert(await evaluate(`[...document.querySelectorAll('.add-room-card input:not([type="file"]),.add-room-card select,.add-room-card textarea')].filter(el=>el.getBoundingClientRect().height>0).every(el=>el.getBoundingClientRect().height>=44&&parseFloat(getComputedStyle(el).fontSize)>=16)`),'Mobile Add room must keep fields touch friendly and avoid focus zoom');
        if([1440,390,320].includes(width))await screenshot(`compact-add-room-${width}`);
        await evaluate(`(()=>{for(const[name,value]of Object.entries({house:'1',roomNumber:'SERVER-DUPLICATE'})){const field=document.querySelector('.add-room-card [name="'+name+'"]');field.value=value;field.dispatchEvent(new Event(field.tagName==='SELECT'?'change':'input',{bubbles:true}));}document.querySelector('.room-create-next').click();})()`);await ready('.add-room-card [name="rate"]');
        assert(await evaluate(`document.querySelectorAll('.add-room-card [name="newReservationFee"]').length===1&&!document.querySelector('.add-room-card [name="editReservationFee"]')&&!document.querySelector('.add-room-card .room-reservation-settings').open`),'Reservation settings must appear once in Pricing and start collapsed');
        await evaluate(`document.querySelector('.add-room-card .room-reservation-settings summary').click()`);await wait(50);
        await dialogFits('.add-room-card','.room-editor-body','.room-editor-footer',`expanded room reservation settings ${width}x${height}`);
        if(width<=700)assert(await evaluate(`[...document.querySelectorAll('.add-room-card .room-reservation-fields input,.add-room-card .room-reservation-fields select,.add-room-card .room-reservation-fields textarea')].every(el=>el.getBoundingClientRect().height>=44&&parseFloat(getComputedStyle(el).fontSize)>=16)`),'Expanded payment settings must retain touch-friendly controls');
        if(width===390){await evaluate(`document.querySelector('.add-room-card .room-editor-body').scrollTop=10000`);await screenshot('compact-add-room-reservation-390');}
        await evaluate(`document.querySelector('.add-room-card .room-reservation-settings summary').click();document.querySelector('.add-room-card .room-editor-body').scrollTop=0`);
        await evaluate(`(()=>{const field=document.querySelector('.add-room-card [name=rate]');field.value='1500';field.dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('.room-create-next').click();})()`);await ready('.add-room-card [name="roomPhotos"]');
        await evaluate(`(()=>{const data=new DataTransfer();for(let i=0;i<5;i++)data.items.add(new File([Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAEklEQVQImWMQn1QtPqmaAUIBAB5uBJEL43hQAAAAAElFTkSuQmCC'),char=>char.charCodeAt(0))],'room-'+i+'.png',{type:'image/png'}));const field=document.querySelector('.add-room-card [name="roomPhotos"]');field.files=data.files;field.dispatchEvent(new Event('change',{bubbles:true}));})()`);await wait(100);
        assert.equal(await evaluate(`document.querySelectorAll('.add-room-card .room-photo-previews img').length`),5,'All five selected photos must remain available');
        await dialogFits('.add-room-card','.room-editor-body','.room-editor-footer',`add room with photo previews ${width}x${height}`);
        const originalPreviews=await evaluate(`[...document.querySelectorAll('.add-room-card .room-photo-previews img')].map(img=>img.src)`);
        await evaluate(`document.querySelectorAll('.add-room-card .room-photo-previews .remove-photo')[1].click()`);await wait(60);
        assert.deepEqual(await evaluate(`[...document.querySelectorAll('.add-room-card .room-photo-previews img')].map(img=>img.src)`),originalPreviews.filter((_,index)=>index!==1),'The removal button must remove only the selected preview');
        assert(await evaluate(`document.querySelector('.add-room-card .room-review-photo-count').textContent.trim()==='4 / 5'`),'Removing a photo must update the counter');
        await evaluate(`(()=>{const data=new DataTransfer();for(let i=0;i<6;i++)data.items.add(new File(['image'],'room-'+i+'.png',{type:'image/png'}));const field=document.querySelector('.add-room-card [name="roomPhotos"]');field.files=data.files;field.dispatchEvent(new Event('change',{bubbles:true}));})()`);await ready('.room-photo-warning');
        assert(await evaluate(`(()=>{const alert=document.querySelector('.room-photo-warning'),r=alert.getBoundingClientRect();return alert.getAttribute('role')==='alert'&&r.top>=0&&r.right<=innerWidth&&r.bottom<=innerHeight&&alert.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))&&!document.querySelector('.main-content > .notice');})()`),'Photo-limit warning must be visible above the form, not behind the modal');
        assert.deepEqual(await evaluate(`[...document.querySelectorAll('.add-room-card .room-photo-previews img')].map(img=>img.src)`),originalPreviews.filter((_,index)=>index!==1),'An oversized selection must preserve existing photos');
        if([1440,390].includes(width))await screenshot(`room-photo-warning-${width}`);
        await evaluate(`document.querySelector('.room-photo-warning button').click()`);await wait(40);
        assert(await evaluate(`!document.querySelector('.room-photo-warning')&&!!document.querySelector('.add-room-card')`),'Dismissing a photo warning must keep the form open');
        await evaluate(`document.querySelector('.add-room-card form').requestSubmit()`);await ready('.add-room-card .room-create-alert');
        await dialogFits('.add-room-card','.room-editor-body','.room-editor-footer',`add room validation ${width}x${height}`);
        assert(await evaluate(`document.querySelector('.add-room-card [name="roomNumber"]').value==='SERVER-DUPLICATE'`),'A duplicate server response must return to the room details');
        await evaluate(`document.querySelector('.room-create-next').click()`);await ready('.add-room-card [name=rate]');await evaluate(`document.querySelector('.room-create-next').click()`);await ready('.room-create-review');assert.equal(await evaluate(`document.querySelectorAll('.add-room-card .room-photo-previews img').length`),4,'A server error must preserve the remaining photos');
        await evaluate(`document.querySelector('.add-room-card .modal-close').click()`);await wait(80);
        assert(await evaluate(`!document.querySelector('.add-room-card')&&!document.querySelector('.app-shell').inert&&document.activeElement.matches('.rooms-page .dashboard-add-button')`),'Cancel must restore the Add room trigger');
        console.log(`PASS ${width}x${height}: room dialogs, Add room, fixed capacity, photos and safe actions`);continue;
      }
      if(addLeaseLayoutOnly) {
        currentRole='owner';currentTab='leases';ownerRecordsMode='normal';
        const originalRules=property.rules;property.rules='No smoking. Quiet hours after 10 PM.\n'.repeat(35)+'End of property rules.';
        await evaluate(`localStorage.setItem('bhms_token','layout-test');localStorage.setItem('bhms_user',${JSON.stringify(JSON.stringify(owner))});`);
        await send('Page.navigate',{url:origin+'/dashboard?tab=leases'});await ready('app-owner-leases .dashboard-add-button');
        await evaluate(`document.querySelector('app-owner-leases .dashboard-add-button').click()`);await ready('.lease-create-form');
        const checkCreateForm=async(label)=>{
          await check(label);
          const result=await evaluate(`(()=>{const form=document.querySelector('.lease-create-form'),body=form.querySelector('.lease-editor-body'),footer=form.querySelector('footer').getBoundingClientRect(),sections=[...form.querySelectorAll('.lease-create-sections > fieldset')].map(el=>el.getBoundingClientRect());return{outerOverflow:form.scrollHeight-form.clientHeight,bodyOverflow:body.scrollHeight-body.clientHeight,bodyHorizontal:body.scrollWidth-body.clientWidth,footerBottom:footer.bottom,footerTop:footer.top,firstLeft:sections[0].left,secondLeft:sections[1].left,firstTop:sections[0].top,secondTop:sections[1].top,fields:[...form.querySelectorAll('input:not([type="checkbox"]),select,textarea')].map(el=>({height:el.getBoundingClientRect().height,font:parseFloat(getComputedStyle(el).fontSize)}))};})()`);
          assert(result.outerOverflow<=1&&result.bodyHorizontal<=1&&result.footerBottom<=height&&result.footerTop>=0,'Add lease must keep all actions visible without horizontal overflow: '+JSON.stringify(result));
          if(width>=700)assert(result.secondLeft>result.firstLeft&&Math.abs(result.firstTop-result.secondTop)<1,'Desktop form sections must align side by side');
          else assert(result.secondTop>result.firstTop,'Mobile form sections must stack compactly');
          if(width<700)assert(result.fields.every(field=>field.height>=44&&field.font>=16),'Mobile form controls must remain readable and touch friendly');
          checks++;return result;
        };
        const initial=await checkCreateForm(`compact add lease ${width}x${height}`);
        assert.deepEqual(await evaluate(`[...document.querySelector('.lease-create-form [name="roomId"]').options].map(option=>option.value)`),['','1','4','5','6'],'Full rooms must not appear in the add lease selector');
        assert.equal(await evaluate(`Boolean(document.querySelector('.lease-create-form [name="occupants"]'))`),false,'Add lease must not expose an occupant-count input');
        assert.deepEqual(await evaluate(`[...document.querySelector('[name="rentDueTiming"]').options].map(option=>option.value)`),['','lease_start','after_first_month','custom']);
        assert.equal(await evaluate(`document.querySelector('[name="rentDueTiming"]').value`),'','Owner must explicitly choose the due schedule');
        assert(await evaluate(`document.activeElement.id==='lease-tenancy-type'`),'Add lease must focus the first field');
        if(width>=1024&&height>=625)assert(initial.bodyOverflow<=1,'Normal desktop add lease should not need inner scrolling: '+JSON.stringify(initial));
        await evaluate(`(()=>{for(const[name,value]of Object.entries({tenantEmail:'invited.tenant.with.a.long.email@example.com',roomId:'1',startDate:'2026-10-10',rentDueTiming:'after_first_month',monthlyRate:'1500',depositMonths:'0',notes:'Additional tenancy agreements. '.repeat(15)})){const field=document.querySelector('.lease-create-form [name="'+name+'"]');field.value=name==='depositMonths'? [...field.options].find(o=>o.textContent==='None').value:value;field.dispatchEvent(new Event(field.tagName==='SELECT'?'change':'input',{bubbles:true}));}document.querySelector('#lease-tenant-email').dispatchEvent(new Event('blur'));})()`);
        assert(await evaluate(`document.querySelector('.lease-due-field').textContent.includes('Nov 10, 2026')`),'Due-date preview must use the selected calendar schedule');
        await evaluate(`(()=>{const f=document.querySelector('[name="depositMonths"]');f.value=[...f.options].find(o=>o.textContent==='2 Months').value;f.dispatchEvent(new Event('change',{bubbles:true}));})()`);await wait(80);
        assert(await evaluate(`document.querySelector('.lease-upfront-field').textContent.includes('2 Months')&&document.querySelector('.lease-upfront-field').textContent.includes('4,500.00')`),'Two months of deposit plus 1500 rent must estimate 4500 without recording a payment');
        await ready('.lease-create-form .lease-invitation-notice');await checkCreateForm(`add lease invitation ${width}x${height}`);
        await evaluate(`(()=>{const field=document.querySelector('[name="rentDueTiming"]');field.value='custom';field.dispatchEvent(new Event('change',{bubbles:true}));})()`);await ready('[name="rentDueDate"]');
        await evaluate(`(()=>{const field=document.querySelector('[name="rentDueDate"]');field.value='2026-11-25';field.dispatchEvent(new Event('input',{bubbles:true}));})()`);await wait(50);
        assert(await evaluate(`document.querySelector('.lease-due-field').textContent.includes('Nov 25, 2026')`),'Custom preview must reflect the selected date');
        await checkCreateForm(`custom first due date ${width}x${height}`);
        await screenshot(`custom-first-due-${width}x${height}`);
        await evaluate(`(()=>{const field=document.querySelector('[name="rentDueTiming"]');field.value='after_first_month';field.dispatchEvent(new Event('change',{bubbles:true}));})()`);await wait(50);
        assert.equal(await evaluate(`Boolean(document.querySelector('[name="rentDueDate"]'))`),false);

        assert(await evaluate(`document.querySelector('.lease-single-tenant small').textContent.replace(/\\s+/g,' ').includes('Capacity: 2 / 5 slots available')`),'Partial room must show its remaining slots rather than total capacity');
        await screenshot(`compact-add-lease-${width}x${height}`);
        await evaluate(`document.querySelector('.lease-create-form details').open=true`);await checkCreateForm(`expanded add lease rules ${width}x${height}`);
        assert(await evaluate(`document.querySelector('.lease-create-form .lease-rules').textContent.includes('End of property rules.')`),'Full rules must be retained');
        if(width>=1024&&height>=625){await evaluate(`document.documentElement.style.fontSize='20px'`);await wait(100);await checkCreateForm(`large text add lease ${width}x${height}`);await evaluate(`document.documentElement.style.removeProperty('font-size')`);}
        await evaluate(`document.querySelector('.lease-create-form details').open=false`);
        if(width===1440){await evaluate(`document.querySelector('.lease-create-form .lease-agreement input').click();document.querySelector('.lease-create-form').requestSubmit()`);await ready('.lease-success');assert.equal(leaseWrites.length,1);assert.equal(leaseWrites[0].numberOfOccupants,1);assert.equal(leaseWrites[0].termsConfirmed,true);assert.equal(leaseWrites[0].rentDueTiming,'after_first_month');assert(leaseWrites[0].notes.length>100,'Notes must be submitted intact');}
        else {await evaluate(`document.querySelector('.lease-create-form').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))`);await wait(100);assert.equal(await evaluate(`Boolean(document.querySelector('.lease-create-form'))`),false);assert.equal(leaseWrites.length,0);assert(await evaluate(`document.activeElement.classList.contains('dashboard-add-button')`),'Cancel must restore focus');}
        await evaluate(`(() => {
          document.querySelector('app-owner-leases .dashboard-add-button').click();
        })()`);
        await ready('#lease-tenancy-type');
        await evaluate(`(() => {
          const mode = document.querySelector('#lease-tenancy-type');
          mode.selectedIndex = 1;
          mode.dispatchEvent(new Event('change', {bubbles:true}));
        })()`);
        await ready('[name="rentDueDate"]');
        assert(await evaluate(`(() => {
          const form = document.querySelector('.lease-create-form');
          return form.textContent.includes('Original lease start date') &&
            form.textContent.includes('First rent date to bill in KALIrent') &&
            !form.querySelector('[name="rentDueTiming"]') &&
            form.querySelector('[name="rentDueDate"]').value === '';
        })()`),'Existing tenants must explicitly choose the first date to bill');
        await checkCreateForm(`existing tenant add lease ${width}x${height}`);
        if ([1440,390].includes(width)) await screenshot(`existing-tenant-lease-${width}`);
        await evaluate(`document.querySelector('.lease-create-form').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))`);
        property.rules=originalRules;console.log(`PASS ${width}x${height}: compact add lease, existing tenancy, invitation notices, expanded rules and safe actions`);continue;
      }
      if(invitationLayoutOnly) {
        invitationLong=false;invitationClaimed=false;invitationActions=[];
        invitedLease={...leases[0],id:90,room_number:'105',tenant_email:'invited.tenant.with.a.long.email@example.com',monthly_rate:9000,status:'pending_verification'};
        await send('Page.navigate',{url:origin+'/auth/claim#invitation='+'A'.repeat(43)});await ready('app-tenant-invitation [name="email"]');
        const checkClaimFit=async(label)=>{
          await check(label);
          const layout=await evaluate(`(()=>{const page=document.querySelector('app-tenant-invitation'),review=page.querySelector('.lease-review').getBoundingClientRect(),form=page.querySelector('form').getBoundingClientRect(),button=page.querySelector('.invitation-submit').getBoundingClientRect(),input=page.querySelector('[name="fullName"]');return{width:innerWidth,height:innerHeight,pageHeight:document.documentElement.scrollHeight,buttonBottom:button.bottom,buttonHeight:button.height,reviewRight:review.right,formLeft:form.left,inputFontSize:parseFloat(getComputedStyle(input).fontSize)};})()`);
          const hasPhotos=await evaluate(`!!document.querySelector('.invitation-room-photos')`);
          const enlargedText=await evaluate(`parseFloat(getComputedStyle(document.documentElement).fontSize)>16`);
          if(!enlargedText&&height>=560&&(width>=700 || (!hasPhotos&&width>=375&&height>=667)))assert(layout.pageHeight<=height+1&&layout.buttonBottom<=height,'Invitation must fit full and resized browser windows: '+JSON.stringify(layout));
          if((width<700&&hasPhotos)||height<560||enlargedText){
            await evaluate(`document.querySelector('.invitation-submit').scrollIntoView({behavior:'instant',block:'nearest'})`);
            const activation=await evaluate(`(()=>{const r=document.querySelector('.invitation-submit').getBoundingClientRect();return{top:r.top,bottom:r.bottom,height:innerHeight,scroll:scrollY,documentHeight:document.documentElement.scrollHeight,overflow:getComputedStyle(document.documentElement).overflow,bodyOverflow:getComputedStyle(document.body).overflow}})()`);
            assert(activation.top>=-1&&activation.bottom<=activation.height+1,'Photo invitations must keep account activation reachable by scrolling: '+JSON.stringify(activation));
            await evaluate(`window.scrollTo({top:0,left:0,behavior:'instant'})`);
          }
          if(width>=700){
            assert(layout.formLeft>=layout.reviewRight,'Desktop lease summary and account form must sit side by side');
            const headingOffset=await evaluate(`Math.abs(document.querySelector('#account-title').getBoundingClientRect().top-document.querySelector('#lease-review-title').getBoundingClientRect().top)`);
            assert(headingOffset<=1,'Account details must align with the reserved lease heading: '+headingOffset);
          }
          if(width<=850)assert(layout.inputFontSize>=16,'Mobile inputs must avoid focus zoom');
          assert(layout.buttonHeight>=44,'Activation button must stay touch friendly');
          checks++;
        };
        await checkClaimFit(`compact invitation ${width}x${height}`);
        if(invitationPhotosOnly){
          await evaluate(`const name=document.querySelector('[name="fullName"]');name.value='Photo viewer draft';name.dispatchEvent(new Event('input',{bubbles:true}))`);
          await checkRoomViewer('app-tenant-invitation','invitation-room',width,height);checks++;
          assert.equal(await evaluate(`document.querySelector('[name="fullName"]').value`),'Photo viewer draft','Viewing photos must preserve the account form');
        }
        await screenshot(`compact-claim-${width}x${height}`);
        if(width>=700&&height>=600){
          await evaluate(`document.documentElement.style.fontSize='20px'`);await wait(100);
          await checkClaimFit(`large text invitation ${width}x${height}`);
          if(width===1536)await screenshot('compact-claim-large-text');
          await evaluate(`document.documentElement.style.removeProperty('font-size')`);
        }
        if(width===1920){
          await evaluate(`(()=>{const field=document.querySelector('[name="fullName"]');field.value='Retained tenant name';field.dispatchEvent(new Event('input',{bubbles:true}));})()`);
          await send('Emulation.setDeviceMetricsOverride',{width:950,height:600,deviceScaleFactor:1,mobile:false});await wait(100);
          assert(await evaluate(`document.documentElement.scrollHeight<=innerHeight+1&&document.querySelector('[name="fullName"]').value==='Retained tenant name'`),'Live window resize must fit and preserve typed information');checks++;
          await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
        }
        invitationLong=true;
        await send('Page.navigate',{url:origin+'/auth/claim?layout=long#invitation='+'A'.repeat(43)});await ready('app-tenant-invitation .invited-lease:nth-child(3)');
        await evaluate(`document.querySelector('app-tenant-invitation details').open=true`);await check(`expanded invitation ${width}x${height}`);checks++;
        await evaluate(`document.querySelector('.invitation-submit').scrollIntoView({block:'center'})`);
        assert(await evaluate(`(()=>{const r=document.querySelector('.invitation-submit').getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight;})()`),'Expanded rules must never make activation unreachable');
        assert.equal(invitationActions.filter(action=>action.action==='claim').length,0,'Layout checks must not claim accounts');
        console.log(`PASS ${width}x${height}: compact claim, viewport fit and expanded rules`);continue;
      }
      if(leaseInvitationsOnly){
        invitedLease=null;invitationClaimed=false;invitationActions=[];invitationLong=false;currentRole='owner';currentTab='leases';ownerRecordsMode='normal';
        await evaluate(`localStorage.setItem('bhms_token','layout-test');localStorage.setItem('bhms_user',${JSON.stringify(JSON.stringify(owner))});`);
        await send('Page.navigate',{url:origin+'/dashboard?tab=leases'});await ready('app-owner-leases .dashboard-add-button');
        const createInvitedLease=async()=>{
          await evaluate(`document.querySelector('app-owner-leases .dashboard-add-button').click()`);await ready('#lease-tenant-email');
          await evaluate(`(()=>{const field=document.querySelector('#lease-tenant-email');field.value='unregistered.tenant.with.a.long.email@example.com';field.dispatchEvent(new Event('input',{bubbles:true}));field.dispatchEvent(new Event('blur'));})()`);await ready('.lease-editor .lease-invitation-notice');
          assert(await evaluate(`document.querySelector('.lease-editor .lease-invitation-notice').textContent.includes('temporary profile')`),'An unregistered email must enable invitation creation');
          await check(`invitation creation ${width}`);checks++;
          if([1440,390,320].includes(width))await screenshot(`add-lease-invitation-${width}`);
          await evaluate(`(()=>{for(const [name,value]of Object.entries({roomId:'1',startDate:'2026-10-10',rentDueTiming:'after_first_month',monthlyRate:'1500',depositMonths:'0'})){const field=document.querySelector('.lease-editor [name="'+name+'"]');field.value=name==='depositMonths'? [...field.options].find(o=>o.textContent==='None').value:value;field.dispatchEvent(new Event(field.tagName==='SELECT'?'change':'input',{bubbles:true}));}document.querySelector('.lease-agreement input').click();document.querySelector('.lease-editor').requestSubmit();})()`);await ready('.lease-success');await ready('.lease-resend-button');
        };
        await createInvitedLease();assert.equal(leaseWrites.length,1);
        assert(await evaluate(`document.querySelector('.lease-success').textContent.includes('Lease saved')&&document.querySelector('.lease-invitation-notice[role="alert"]').textContent.includes('Do not create another lease')`),'Delivery failure must not imply the lease was lost');
        await check(`pending invitation record ${width}`);checks++;
        if([1440,390,320].includes(width))await screenshot(`pending-lease-invitation-${width}`);
        await evaluate(`[...document.querySelectorAll('.lease-resend-button')].find(button=>button.getClientRects().length).click()`);await wait(150);assert.equal(invitationActions.filter(action=>action.action==='resend').length,1);assert.equal(leaseWrites.length,1);
        const openCancel=async()=>{await evaluate(`[...document.querySelectorAll('.lease-cancel-invitation')].find(button=>button.getClientRects().length).click()`);await ready('.invitation-cancel-card');};
        await openCancel();assert.equal(await evaluate(`document.activeElement.classList.contains('keep-invitation')`),true);await check(`cancel invitation confirmation ${width}`);checks++;
        await evaluate(`document.querySelector('.keep-invitation').click()`);assert.equal(invitationActions.filter(action=>action.action==='cancel').length,0);
        await openCancel();await evaluate(`document.querySelector('.invitation-cancel-confirm').click()`);await wait(200);assert.equal(invitedLease.status,'cancelled');assert.deepEqual(invitationActions.find(action=>action.action==='cancel').body,{confirmCancel:true});
        await createInvitedLease();
        await evaluate(`localStorage.removeItem('bhms_token');localStorage.removeItem('bhms_user');sessionStorage.clear()`);
        await send('Page.navigate',{url:origin+'/auth/claim#invitation='+'A'.repeat(43)});await ready('app-tenant-invitation [name="email"]');
        assert(await evaluate(`document.querySelector('app-tenant-invitation [name="email"]').readOnly&&document.querySelector('app-tenant-invitation [name="email"]').value==='unregistered.tenant.with.a.long.email@example.com'`),'Claim form must securely prefill the invited email');
        await check(`claim tenant account ${width}`);checks++;
        assert(await evaluate(`Boolean(document.querySelector('.login-shell.invitation-shell'))`),'Only the claim route must use the compact invitation shell');
        const claimLayout=await evaluate(`(()=>{const page=document.querySelector('app-tenant-invitation'),button=page.querySelector('.invitation-submit'),name=page.querySelector('[name="fullName"]'),phone=page.querySelector('[name="phoneNumber"]');return{pageHeight:document.documentElement.scrollHeight,viewportHeight:innerHeight,buttonBottom:button.getBoundingClientRect().bottom,inputSize:parseFloat(getComputedStyle(name).fontSize),buttonHeight:button.getBoundingClientRect().height,nameTop:name.getBoundingClientRect().top,phoneTop:phone.getBoundingClientRect().top};})()`);
        if(width>=1024&&height>=768)assert(claimLayout.buttonBottom<=height&&claimLayout.pageHeight<=height+1,'Typical desktop claim form must fit without page scrolling: '+JSON.stringify(claimLayout));
        if(width<=850)assert(claimLayout.inputSize>=16,'Mobile inputs must avoid focus zoom');
        assert(claimLayout.buttonHeight>=44,'Activation button must remain touch-friendly');
        if(width>380)assert(Math.abs(claimLayout.nameTop-claimLayout.phoneTop)<1,'Name and phone should share a compact row when space permits');
        else assert(claimLayout.phoneTop>claimLayout.nameTop,'Small phones should stack fields without squeezing text');
        await evaluate(`document.querySelector('app-tenant-invitation .password-toggle').click()`);
        assert.equal(await evaluate(`document.querySelector('app-tenant-invitation [name="password"]').type`),'text');
        await evaluate(`document.querySelector('app-tenant-invitation .password-toggle').click()`);
        if([1440,390,320].includes(width))await screenshot(`claim-tenant-invitation-${width}`);
        invitationLong=true;
        await send('Page.navigate',{url:origin+'/auth/claim?layout=long#invitation='+'A'.repeat(43)});await ready('app-tenant-invitation .invited-lease:nth-child(3)');
        await evaluate(`document.querySelector('app-tenant-invitation details').open=true`);await check(`long invitation details ${width}`);checks++;
        assert.equal(await evaluate(`document.querySelectorAll('app-tenant-invitation .invited-lease').length`),3);
        await evaluate(`document.querySelector('app-tenant-invitation .invitation-submit').scrollIntoView({block:'center'})`);
        assert(await evaluate(`(()=>{const r=document.querySelector('app-tenant-invitation .invitation-submit').getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight;})()`),'Activation must remain reachable with long rules and multiple leases');
        invitationLong=false;
        await send('Page.navigate',{url:origin+'/auth/claim#invitation='+'A'.repeat(43)});await ready('app-tenant-invitation [name="email"]');
        await evaluate(`(()=>{for(const[name,value]of Object.entries({fullName:'Maria Invited Tenant',phoneNumber:'09171234567',password:'new-password-123'})){const field=document.querySelector('app-tenant-invitation [name="'+name+'"]');field.value=name==='depositMonths'? [...field.options].find(o=>o.textContent==='None').value:value;field.dispatchEvent(new Event('input',{bubbles:true}));}document.querySelector('app-tenant-invitation [name="terms"]').click();document.querySelector('app-tenant-invitation form').requestSubmit();})()`);await ready('app-tenant-invitation app-profile-photo-editor');
        await evaluate(`[...document.querySelectorAll('app-profile-photo-editor button')].find(button=>button.textContent.includes('Skip for now')).click()`);await ready('app-tenant-leases .lease-badge[data-status="active"]');
        assert(invitationClaimed);assert.equal(invitedLease.status,'active');assert.deepEqual(invitationActions.find(action=>action.action==='claim').body.leaseIds,[90]);assert.equal(leaseWrites.length,2,'Claiming must never create another lease');
        assert(await evaluate(`JSON.parse(localStorage.getItem('bhms_user')).id===3&&location.search.includes('tab=leases')&&!location.hash`),'Claimed account must open its linked leases and remove the invite URL');
        await check(`claimed tenant lease ${width}`);checks++;
        await send('Page.navigate',{url:origin+'/auth/login'});await ready('app-login');
        assert.equal(await evaluate(`Boolean(document.querySelector('.login-shell.invitation-shell'))`),false,'Login must keep its original layout');
        console.log(`PASS ${width}x${height}: owner invitations, resend, cancellation and tenant claim`);continue;
      }
      if(tableHeadersOnly) {
        for(const [role,tab,selector] of [
          ['owner','bookings','.owner-bookings-table'],['owner','visits','.visit-requests-table'],
          ['owner','payments','.payment-records-table'],['owner','leases','.owner-leases-table'],
          ['tenant','bookings','.tenant-booking-records'],['tenant','visits','.tenant-visits-table'],['admin','users','.users-records'],
        ]) {
          currentRole=role;currentTab=tab;ownerRecordsMode='normal';tableHeaderOverflow=false;
          await evaluate(`localStorage.setItem('bhms_token','layout-test');localStorage.setItem('bhms_user',${JSON.stringify(JSON.stringify({...owner,role}))});`);
          const load=async()=>{await send('Page.navigate',{url:origin+'/dashboard?tab='+tab});await ready(selector);await wait(80);};
          await load();
          const measure=()=>evaluate(`(()=>{const element=document.querySelector('${selector}'),style=getComputedStyle(element),rect=element.getBoundingClientRect(),head=element.querySelector('thead,.tenant-booking-table-heading'),tail=head?.getBoundingClientRect();return {visible:!!element.getClientRects().length,headVisible:!!tail?.height,height:element.clientHeight,scroll:element.scrollHeight,width:element.clientWidth,scrollWidth:element.scrollWidth,gutter:style.scrollbarGutter,reserved:element.offsetWidth-element.clientWidth-parseFloat(style.borderLeftWidth)-parseFloat(style.borderRightWidth),headerGap:tail?rect.right-parseFloat(style.borderRightWidth)-tail.right:0};})()`);
          const short=await measure();
          if(short.visible){assert.equal(short.gutter,'auto',role+' '+tab+' must not reserve unused scrollbar space');if(short.scroll<=short.height+1){assert(short.reserved<=1,role+' '+tab+' leaves a blank scrollbar strip');if(short.headVisible&&short.scrollWidth<=short.width+1)assert(Math.abs(short.headerGap)<=2,role+' '+tab+' header must reach the right border: '+JSON.stringify(short));}}
          await check(`${role} ${tab} short-table header ${width}x${height}`);checks++;
          if(width===1440)await screenshot(`balanced-${role}-${tab}-header`);
          tableHeaderOverflow=true;await load();const full=await measure();
          if(full.visible)assert(full.scroll>full.height+1,role+' '+tab+' must retain internal vertical scrolling');
          await check(`${role} ${tab} overflowing records ${width}x${height}`);checks++;
        }
        tableHeaderOverflow=false;console.log(`Passed balanced short-table headers and internal record scrolling: ${width}x${height}`);continue;
      }
      if(sidebarNotificationsOnly) {
        currentRole='owner';currentTab='overview';ownerRecordsMode='normal';
        await evaluate(`localStorage.removeItem('bhms:owner:1:sidebar-seen-v1');localStorage.setItem('bhms_token','layout-test');localStorage.setItem('bhms_user',${JSON.stringify(JSON.stringify(owner))});`);
        await send('Page.navigate',{url:origin+'/dashboard'});await ready('.sidebar .users-nav-badge');
        const badge=label=>evaluate(`Number([...document.querySelectorAll('.sidebar nav .nav-item')].find(button=>button.textContent.includes(${JSON.stringify(label)}))?.querySelector('.users-nav-badge')?.textContent||0)`);
        const open=async(label,selector)=>{currentTab=label==='Visit requests'?'visits':label.toLowerCase();await evaluate(`[...document.querySelectorAll('.sidebar nav .nav-item')].find(button=>button.textContent.includes(${JSON.stringify(label)})).click()`);await ready(selector);};
        assert.deepEqual(await Promise.all(['Messages','Visit requests','Bookings','Payments'].map(badge)),[3,4,4,1]);
        await open('Bookings','.owner-bookings-card');assert.equal(await badge('Bookings'),0);assert.equal(await badge('Visit requests'),4);
        await open('Visit requests','.visit-requests-card');assert.equal(await badge('Visit requests'),0);
        assert(await evaluate(`!document.querySelector('.visit-bulk-actions') && document.querySelector('.owner-visits-card .visit-filter-bar').firstElementChild.classList.contains('visit-search')`),'Search must be first and bulk actions absent until a record is checked');
        assert.equal(await evaluate(`document.querySelector('.visit-record-heading h3').textContent.trim()`),'Visit requests','The owner visit card must always show its heading');
        const visitPositions=()=>evaluate(`(()=>{const card=document.querySelector('.owner-visits-card').getBoundingClientRect(),filters=document.querySelector('.visit-record-controls app-responsive-filters').getBoundingClientRect(),records=document.querySelector('.visit-requests-table').getBoundingClientRect();return {cardTop:card.top,filtersTop:filters.top,recordsTop:records.top,recordsHeight:records.height};})()`);
        const beforeVisitSelection=await visitPositions();
        if(width>700)assert(await evaluate(`Math.abs(document.querySelector('.owner-visits-card .visit-search').getBoundingClientRect().left-document.querySelector('.visit-record-controls').getBoundingClientRect().left)<2`),'Desktop visit search must start at the far left of the card controls');
        await evaluate(`[...document.querySelectorAll('.visit-requests-card input[type="checkbox"]')].find(input=>input.getClientRects().length && input.getAttribute('aria-label')?.startsWith('Select all')).click()`);await ready('.visit-bulk-actions');
        assert.equal(await evaluate(`document.querySelectorAll('.visit-bulk-actions button').length`),2,'Visit bulk actions must not include Clear selection');
        const afterVisitSelection=await visitPositions();assert(Object.keys(beforeVisitSelection).every(key=>Math.abs(beforeVisitSelection[key]-afterVisitSelection[key])<2),'Showing bulk buttons must not shift the card, filters or records: '+JSON.stringify({beforeVisitSelection,afterVisitSelection}));
        assert(await evaluate(`(()=>{const actions=document.querySelector('.visit-bulk-actions').getBoundingClientRect(),controls=document.querySelector('.visit-record-controls').getBoundingClientRect(),filters=document.querySelector('.visit-record-controls app-responsive-filters').getBoundingClientRect();return Math.abs(actions.right-controls.right)<2 && actions.bottom<=filters.top;})()`),'Selected visit actions must align at the top right, above the filters');
        assert(await evaluate(`(()=>{const buttons=[...document.querySelectorAll('.visit-bulk-actions button')].map(button=>button.getBoundingClientRect()),records=document.querySelector('.visit-requests-table');return buttons.every(button=>Math.abs(button.top-buttons[0].top)<1)&&records.scrollWidth<=records.clientWidth+1&&!records.classList.contains('table-overflows');})()`),'Visit bulk buttons must stay in one line and records must fit without sideways scrolling');
        const controls=await evaluate(`(()=>{const approve=document.querySelector('.visit-bulk-approve'),remove=document.querySelector('.visit-bulk-delete'),box=document.querySelector('.visit-bulk-actions').getBoundingClientRect();return {approve:approve.textContent,remove:remove.textContent,color:getComputedStyle(approve).backgroundColor,danger:getComputedStyle(remove).backgroundColor,round:getComputedStyle(approve).borderRadius,fit:[approve,remove].every(button=>{const r=button.getBoundingClientRect();return r.left>=box.left && r.right<=box.right+1 && r.height>=(innerWidth<=850?44:36);})};})()`);
        assert(controls.approve.includes('(4)')&&controls.remove.includes('(8)')&&controls.fit,'Visit bulk actions must count eligible records and fit their responsive toolbar: '+JSON.stringify(controls));
        assert.equal(controls.color,'rgb(237, 246, 241)');assert.equal(controls.danger,'rgb(251, 241, 242)');assert.equal(controls.round,'8px');
        await checkLeaseFeedback('.visit-bulk-approve');await checkLeaseFeedback('.visit-bulk-delete');
        await check(`matching visit bulk controls ${width}x${height}`);checks++;
        if([1440,1024,851,701,390,320].includes(width))await screenshot(`visit-shared-bulk-actions-${width}`);
        await evaluate(`document.querySelector('.visit-bulk-delete').click()`);await ready('.delete-visit-confirmation');await check(`visit delete confirmation ${width}x${height}`);checks++;
        await evaluate(`document.querySelector('.delete-visit-confirmation .modal-actions button').click();[...document.querySelectorAll('.visit-requests-card input[type="checkbox"]')].find(input=>input.getClientRects().length && input.getAttribute('aria-label')?.startsWith('Select all')).click()`);await wait(100);assert(await evaluate(`!document.querySelector('.visit-bulk-actions')`),'Unchecking select-all must hide visit bulk actions');
        const afterVisitDeselection=await visitPositions();assert(Object.keys(beforeVisitSelection).every(key=>Math.abs(beforeVisitSelection[key]-afterVisitDeselection[key])<2),'Hiding bulk buttons must keep the record card layout stable');
        await open('Payments','.payment-records-table');assert.equal(await badge('Payments'),0);
        await open('Messages','app-messages');assert.equal(await badge('Messages'),0);
        await open('Overview','.main-content');await wait(150);assert.deepEqual(await Promise.all(['Messages','Visit requests','Bookings','Payments'].map(badge)),[0,0,0,0]);
        await send('Page.navigate',{url:origin+'/dashboard'});await ready('.sidebar');await wait(250);assert.deepEqual(await Promise.all(['Messages','Visit requests','Bookings','Payments'].map(badge)),[0,0,0,0],'Seen counters must remain clear after refresh');
        console.log(`Passed visit-to-clear badges, persistence and shared visit bulk buttons: ${width}x${height}`);continue;
      }
      if(bookingRecordActionsOnly) {
        currentRole='owner';currentTab='bookings';ownerRecordsMode='normal';actionWrites=[];
        actionBookings=bookings.slice(0,6).map((record,i)=>({...record,id:i+1,status:['pending','pending','rejected','cancelled','confirmed','completed'][i]}));
        await evaluate(`localStorage.setItem('bhms_token','layout-test');localStorage.setItem('bhms_user',${JSON.stringify(JSON.stringify(owner))});`);
        await send('Page.navigate',{url:origin+'/dashboard?tab=bookings'});await ready('app-owner-booking-actions');
        await evaluate(`(()=>{const select=document.querySelector('[aria-describedby="booking-date-help"]');select.value='all';select.dispatchEvent(new Event('change',{bubbles:true}));})()`);await wait(100);
        if(process.argv.includes('--booking-delete-buttons-only')){
          const row=width>850?'.booking-record':'.booking-mobile-card';await ready(row+' .booking-row-delete');
          assert.equal(await evaluate(`document.querySelectorAll('${row} .booking-row-delete').length`),2,'Only eligible declined/cancelled bookings expose Delete');
          assert(await evaluate(`![...document.querySelectorAll('${row}')].filter((_,i)=>[0,1,4,5].includes(i)).some(el=>el.querySelector('.booking-row-delete'))`));
          await evaluate(`document.querySelector('${row} .booking-row-delete').scrollIntoView({block:'nearest'})`);
          await check(`visible booking Delete ${width}x${height}`);checks++;
          if([1440,390,320].includes(width))await screenshot('inline-booking-delete-'+width);
          await evaluate(`document.querySelector('${row} .booking-row-delete').click()`);await ready('.booking-records-dialog');
          assert.equal(actionWrites.length,0);assert(await evaluate(`!document.querySelector('.owner-booking-details')`),'Delete must not open record details');
          await check(`inline booking deletion confirmation ${width}x${height}`);checks++;
          await evaluate(`document.querySelector('.booking-records-dialog .keep').click()`);await ready('body:not(:has(.booking-records-dialog))');assert.equal(actionWrites.length,0);
          await evaluate(`document.querySelector('${row} .booking-row-delete').click()`);await ready('.booking-records-dialog');
          await evaluate(`document.querySelector('.booking-records-dialog .confirm').click()`);await ready('body:not(:has(.booking-records-dialog))');
          assert.equal(actionWrites.length,1);assert.deepEqual(actionWrites[0].body.bookings,[{id:3,expectedStatus:'rejected'}]);
          assert.equal(await evaluate(`document.querySelectorAll('${row}').length`),5);assert.equal(await evaluate(`document.querySelectorAll('${row} .booking-row-delete').length`),1);
          console.log(`PASS inline booking Delete and confirmation ${width}x${height}`);continue;
        }
        assert.deepEqual(await evaluate(`[...document.querySelectorAll('.sidebar .users-nav-badge')].map(badge=>Number(badge.textContent))`),[3,4,1],'Visiting Bookings must clear its badge while other unseen items retain their counters');
        const rows=width>850?'.booking-record':'.booking-mobile-card';
        await evaluate(`document.querySelectorAll('${rows}')[2].querySelector('.booking-row-delete').click()`);
        await ready('.booking-records-dialog');
        assert(await evaluate(`document.querySelector('.booking-records-dialog').textContent.includes('Delete 1 booking')`));
        await check(`single booking deletion confirmation ${width}x${height}`);checks++;
        await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape'});await wait(100);assert.equal(actionWrites.length,0,'Dismissal must not delete a record');
        const bookingPositions=()=>evaluate(`(()=>{const card=document.querySelector('.owner-bookings-card').getBoundingClientRect(),filters=document.querySelector('.owner-bookings-card app-responsive-filters').getBoundingClientRect(),records=document.querySelector(innerWidth>850?'.owner-bookings-table':'.owner-booking-mobile-list').getBoundingClientRect();return {top:card.top,filtersTop:filters.top,recordsTop:records.top,height:records.height};})()`);
        const beforeBookingSelection=await bookingPositions();
        await evaluate(`document.querySelector('input[aria-label="${width>850?'Select all visible bookings':'Select all visible booking cards'}"]').click()`);await ready('.booking-bulk-remove');
        const afterBookingSelection=await bookingPositions();assert(Object.keys(beforeBookingSelection).every(key=>Math.abs(beforeBookingSelection[key]-afterBookingSelection[key])<2),'Booking selection must not shift the card, filters or records: '+JSON.stringify({beforeBookingSelection,afterBookingSelection}));
        if(width<=700)assert(await evaluate(`(()=>{const heading=document.querySelector('.owner-bookings-card > .card-heading').getBoundingClientRect(),title=document.querySelector('.owner-bookings-card h3').getBoundingClientRect(),buttons=[...document.querySelectorAll('.booking-bulk-actions button')].map(button=>button.getBoundingClientRect());return heading.height<=46&&buttons.every(button=>button.height>=44&&Math.abs((button.top+button.bottom-title.top-title.bottom)/2)<2&&button.left>=title.right);})()`),'Mobile Bookings must match Visits with title left and accessible bulk actions on the right in one 44px row');
        if(width<=700){const filterMetrics=await evaluate(`(()=>{const bar=document.querySelector('.owner-bookings-card .filter-mobile-bar'),style=getComputedStyle(bar);return {height:bar.getBoundingClientRect().height,background:style.backgroundColor,labelVisible:bar.querySelector('span').getClientRects().length>0,buttons:[...bar.querySelectorAll('button')].map(button=>({height:button.getBoundingClientRect().height,padding:getComputedStyle(button).padding}))};})()`);assert(filterMetrics.height<=60&&filterMetrics.background==='rgb(220, 239, 235)'&&filterMetrics.labelVisible&&filterMetrics.buttons.every(button=>button.height>=40),'Mobile booking filters must use the same compact teal bar as Visit requests: '+JSON.stringify(filterMetrics));}
        assert(await evaluate(`(()=>{const parent=document.querySelector('.booking-bulk-actions').getBoundingClientRect(),heading=document.querySelector('.owner-bookings-card .card-heading').getBoundingClientRect();return [...document.querySelectorAll('.booking-bulk-actions button')].every(button=>{const r=button.getBoundingClientRect();return r.left>=parent.left-1&&r.right<=parent.right+1&&r.top>=heading.top-1&&r.bottom<=heading.bottom+1;});})()`),'All booking bulk controls must fit in the reserved header');
        if([1440,1024,851,701,390,320].includes(width))await screenshot(`stable-booking-header-${width}`);
        const toolbar=await evaluate(`document.querySelector('.booking-bulk-toolbar').textContent`);assert(toolbar.includes('Approve selected (2)')&&toolbar.includes('Delete selected (2)')&&!toolbar.includes('Clear selection'));
        await evaluate(`document.querySelector('input[aria-label="${width>850?'Select all visible bookings':'Select all visible booking cards'}"]').click()`);await wait(80);const afterBookingDeselection=await bookingPositions();assert(Object.keys(beforeBookingSelection).every(key=>Math.abs(beforeBookingSelection[key]-afterBookingDeselection[key])<2),'Unchecking bookings must keep the layout stable');
        await evaluate(`document.querySelector('input[aria-label="${width>850?'Select all visible bookings':'Select all visible booking cards'}"]').click()`);await ready('.booking-bulk-remove');
        assert(await evaluate(`!document.querySelectorAll('${rows}')[5].querySelector('input').checked`),'Completed history must not be selected');
        await evaluate(`document.querySelector('.booking-bulk-remove').click()`);await ready('.booking-records-dialog');
        assert(await evaluate(`document.activeElement.classList.contains('keep')`),'Confirmation must focus the safe action');
        await check(`bulk booking deletion confirmation ${width}x${height}`);checks++;
        if([1440,390].includes(width))await screenshot(`booking-record-deletion-${width}`);
        await evaluate(`document.querySelector('.booking-records-dialog .confirm').click()`);await ready('.notice');await wait(200);
        assert.deepEqual(actionWrites[0],{action:'delete',body:{confirmAction:true,bookings:[{id:3,expectedStatus:'rejected'},{id:4,expectedStatus:'cancelled'}]}});
        assert.equal(await evaluate(`document.querySelectorAll('${rows}').length`),4,'Deleted records must not reappear after refresh');
        await evaluate(`document.querySelector('input[aria-label="${width>850?'Select all visible bookings':'Select all visible booking cards'}"]').click()`);await ready('.booking-bulk-toolbar');
        await evaluate(`[...document.querySelectorAll('.booking-bulk-button')].find(button=>button.textContent.includes('Approve selected')).click()`);await ready('.action-confirmation[open]');
        await evaluate(`document.querySelector('.action-confirmation .action-confirm').click()`);await wait(300);
        assert.equal(actionWrites[1].action,'review');assert.deepEqual(actionWrites[1].body.bookings,[{id:1,expectedStatus:'pending'},{id:2,expectedStatus:'pending'}]);
        assert(await evaluate(`![...document.querySelectorAll('.sidebar .nav-item')].find(button=>button.textContent.includes('Bookings')).querySelector('.users-nav-badge')`),'Resolved booking counter must hide at zero');
        await check(`booking bulk review and counters ${width}x${height}`);checks++;
        console.log(`Passed booking single/bulk deletion, review, selection and sidebar counters: ${width}x${height}`);continue;
      }
      if(bookingLifecycleOnly){
        currentRole='owner';currentTab='bookings';ownerRecordsMode='normal';lifecycleWrites=[];lifecycleDeletes=[];
        lifecycleBookings=bookings.slice(0,4).map((record,i)=>({...record,id:i+1,room_id:1,room_number:'101',status:['confirmed','checked_in','completed','pending'][i],number_of_occupants:i<2?2:1}));
        lifecycleLeases=leases.slice(0,3).map((lease,i)=>({...lease,id:i+1,booking_id:i+1,room_id:1,room_number:'101',status:i<2?'active':'ended',booking_status:lifecycleBookings[i].status,number_of_occupants:i<2?2:1}));
        await evaluate(`localStorage.setItem('bhms_token','layout-test');localStorage.setItem('bhms_user',${JSON.stringify(JSON.stringify(owner))});`);
        await send('Page.navigate',{url:origin+'/dashboard?tab=bookings'});await ready('.owner-bookings-card');
        for(const index of [0,1]){
          await evaluate(`[...document.querySelectorAll('.booking-record,.booking-mobile-card')].filter(el=>el.getClientRects().length)[${index}].click()`);await ready('.owner-booking-details');
          assert(await evaluate(`!document.querySelector('.owner-booking-delete')&&!/Cancel booking|Terminate lease/.test(document.querySelector('.owner-booking-footer').textContent)`),'Confirmed and checked-in bookings must have no lifecycle action');
          await evaluate(`document.querySelector('.owner-booking-close').click()`);
        }
        await evaluate(`document.querySelector('input[aria-label="${width>850?'Select all visible bookings':'Select all visible booking cards'}"]').click()`);await wait(100);
        assert(await evaluate(`!document.querySelector('.bulk-booking-delete')&&[...document.querySelectorAll('.booking-bulk-button')].every(button=>!/cancel|terminate/i.test(button.textContent))`),'Bulk cancellation must not be available');
        assert.equal(await evaluate(`[...document.querySelectorAll('.booking-record,.booking-mobile-card')].filter(el=>el.getClientRects().length).filter(el=>el.querySelector('input')?.checked).length`),1,'Only pending requests can be selected from active/completed bookings');
        await check(`lease-only booking actions ${width}x${height}`);checks++;
        currentTab='leases';await send('Page.navigate',{url:origin+'/dashboard?tab=leases'});await ready('.owner-leases-table .lease-record');
        await evaluate(`[...document.querySelectorAll('.lease-record')].find(el=>el.getClientRects().length).click()`);await ready('.lease-end-trigger');
        await evaluate(`document.querySelector('.lease-end-trigger').click()`);await ready('.lease-end-confirmation');
        assert.equal(lifecycleWrites.length,0,'Ending a lease must require confirmation');
        await check(`lease-only end confirmation ${width}x${height}`);checks++;
        await evaluate(`document.querySelector('.lease-end-confirmation .reject').click()`);await ready('.notice');await wait(100);
        assert.equal(lifecycleWrites.length,1);assert.equal(lifecycleLeases[0].status,'ended');assert.equal(lifecycleBookings[0].status,'completed');
        currentTab='rooms';await send('Page.navigate',{url:origin+'/dashboard?tab=rooms'});await ready('.owner-room-card');
        assert(await evaluate(`document.querySelector('.owner-room-card').textContent.includes('3 / 5')`),'Ending a lease must release its occupants while preserving the other active tenancy');
        assert.equal(lifecycleBookings.length,4);assert.equal(lifecycleLeases.length,3);assert.deepEqual(lifecycleDeletes,[]);
        await check(`lease-only released slots ${width}x${height}`);checks++;
        console.log(`Passed lease-only termination, preserved history and occupancy refresh: ${width}x${height}`);continue;
      }
      if(ownerBookingDetailsOnly){
        currentRole='owner';currentTab='bookings';ownerRecordsMode='normal';ownerBookingDetailLong=false;ownerBookingDetailStatus='pending';
        await evaluate(`localStorage.setItem('bhms_token','layout-test');localStorage.setItem('bhms_user',${JSON.stringify(JSON.stringify(owner))});`);
        const openOwnerDetails=async()=>{await ready('.owner-bookings-card');await evaluate(`[...document.querySelectorAll('.booking-record,.booking-mobile-card')].find(el=>el.getClientRects().length).click()`);await ready('.owner-booking-details');};
        await send('Page.navigate',{url:origin+'/dashboard?tab=bookings'});await ready('.owner-bookings-card');
        await check(`owner booking list ${width}x${height}`);checks++;
        assert(await evaluate(`(()=>{const scope=innerWidth<=850?'.booking-mobile-card':'.booking-record',row=document.querySelector(scope),schedule=row.querySelector(innerWidth<=850?'time':'.owner-record-schedule'),rate=row.querySelector(innerWidth<=850?'.booking-mobile-rate':'.owner-record-rate strong');return !!row.dataset.status&&!!schedule&&!!rate&&getComputedStyle(rate).color==='rgb(17, 110, 103)';})()`),'Owner bookings must show a status accent, prominent schedule and teal rate');
        if([1440,390,320,844].includes(width))await screenshot('owner-booking-list-refresh-'+width);
        await evaluate(`[...document.querySelectorAll('input[aria-label^="Select all visible booking"]')].find(el=>el.getClientRects().length).click()`);await ready('.booking-bulk-toolbar');
        await check(`owner booking bulk toolbar ${width}x${height}`);checks++;
        const bookingToolbar=await evaluate(`(()=>{const h=document.querySelector('.owner-bookings-card>.card-heading'),title=h.querySelector('h3').getBoundingClientRect(),filter=h.querySelector('app-responsive-filters').getBoundingClientRect(),buttons=[...h.querySelectorAll('.booking-bulk-toolbar button')].filter(b=>b.getClientRects().length).map(b=>b.getBoundingClientRect());return {title:title.toJSON(),filter:filter.toJSON(),buttons:buttons.map(r=>r.toJSON()),display:getComputedStyle(h).display};})()`);
        await screenshot('owner-booking-toolbar-debug-'+width);
        assert(bookingToolbar.buttons.every(r=>r.left>=0&&r.right<=width&&r.height>=36&&(width<=600?r.top>=bookingToolbar.title.bottom&&r.top>=bookingToolbar.filter.bottom-1:r.left>=bookingToolbar.title.right-1)),'Owner booking bulk actions must fit without covering the title or filters: '+JSON.stringify(bookingToolbar));
        if([1440,390,320,844].includes(width))await screenshot('owner-booking-selected-refresh-'+width);
        await evaluate(`[...document.querySelectorAll('input[aria-label^="Select all visible booking"]')].find(el=>el.getClientRects().length).click()`);
        await openOwnerDetails();
        await check(`compact owner booking ${width}x${height}`);checks++;
        assert(await evaluate(`(() => {const card=document.querySelector('.owner-booking-details'),body=card.querySelector('.owner-booking-body'),footer=card.querySelector('footer').getBoundingClientRect();return card.clientWidth<=640&&card.scrollHeight<=card.clientHeight+1&&body.clientHeight>30&&body.scrollWidth<=body.clientWidth+1&&footer.top>=0&&footer.bottom<=innerHeight&&document.activeElement.classList.contains('owner-booking-close')&&(innerWidth>700||[...card.querySelectorAll('button')].filter(button=>button.getClientRects().length).every(button=>button.getBoundingClientRect().height>=44));})()`),'Booking details must be compact, keep all actions visible and scroll only the body');
        assert(await evaluate(`(()=>{const d=document.querySelector('.owner-booking-details'),a=d.querySelector('.owner-booking-arrival'),h=d.querySelector('.owner-booking-header'),photos=d.querySelector('.owner-booking-photos');return getComputedStyle(h).backgroundImage.includes('linear-gradient')&&getComputedStyle(a).backgroundColor==='rgb(234, 246, 240)'&&(!photos||!photos.open);})()`),'Owner booking details must emphasize move-in and keep photos collapsed');
        const detailsText=await evaluate(`document.querySelector('.owner-booking-details').textContent`);
        for(const text of ['Maria Santos','maria.santos@example.com','Room 101','Open ended','1,500.00','Working Professional','09171234567','Please provide a desk.','I will arrive in the morning.'])assert(detailsText.includes(text),'Booking details must retain '+text);
        assert.equal(await evaluate(`document.querySelectorAll('.owner-booking-metrics>div').length`),3);
        if([1440,390,320,844].includes(width))await screenshot(`owner-booking-details-compact-${width}`);
        await evaluate(`document.querySelector('.owner-booking-photos>summary').click()`);
        await checkRoomViewer('.owner-booking-details','owner-booking-photos',width,height);checks++;
        await evaluate(`document.querySelector('.owner-booking-photos>summary').click()`);
        await checkLeaseFeedback('.owner-booking-message');
        await checkLeaseFeedback('.owner-booking-approve');
        await checkLeaseFeedback('.owner-booking-reject');
        assert.equal(await evaluate(`Boolean(document.querySelector('.owner-booking-delete'))`),false,'Pending booking details must not show Cancel request');
        assert.deepEqual(await evaluate(`[...document.querySelectorAll('.owner-booking-footer button')].map(button=>button.textContent.trim())`),['Confirm booking','Decline request']);
        await evaluate(`document.querySelector('.owner-booking-approve').click()`);
        await ready('app-action-confirmation [open] select[name=rentDueTiming]');
        await evaluate(`(() => {const select=document.querySelector('select[name=rentDueTiming]');select.value='custom';select.dispatchEvent(new Event('change',{bubbles:true}));})()`);
        await ready('app-action-confirmation [open] input[name=rentDueDate]');
        assert(await evaluate(`document.querySelector('app-action-confirmation [open] .action-confirm').disabled`),'A custom date is required before accepting');
        await evaluate(`(() => {const input=document.querySelector('input[name=rentDueDate]');input.value=input.min;input.dispatchEvent(new Event('input',{bubbles:true}));})()`);
        await ready('app-action-confirmation [open] app-booking-rent-schedule strong');
        assert(await evaluate(`!document.querySelector('app-action-confirmation [open] .action-confirm').disabled`),'A valid first due date enables acceptance');
        await check(`booking rent schedule ${width}x${height}`);checks++;
        if([1440,390].includes(width))await screenshot('booking-schedule-'+width);
        await evaluate(`document.querySelector('app-action-confirmation [open] .action-cancel').click()`);
        await evaluate(`document.querySelector('.owner-booking-close').click()`);ownerBookingDetailStatus='confirmed';
        await send('Page.navigate',{url:origin+'/dashboard?tab=bookings'});await openOwnerDetails();
        assert.equal(await evaluate(`Boolean(document.querySelector('.owner-booking-delete'))`),false,'Confirmed bookings must be managed from Leases');
        assert(await evaluate(`!!document.querySelector('.owner-booking-details app-booking-rent-summary strong')?.textContent.trim()`),'Confirmed booking must show the approved first due date');
        await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape'});await wait(100);
        assert.equal(await evaluate(`Boolean(document.querySelector('.owner-booking-details'))`),false,'Escape should close booking details');
        ownerBookingDetailLong=true;ownerBookingDetailStatus='cancelled';await send('Page.navigate',{url:origin+'/dashboard?tab=bookings'});await openOwnerDetails();
        await check(`long owner booking details ${width}x${height}`);checks++;
        assert(await evaluate(`(() => {const card=document.querySelector('.owner-booking-details'),body=card.querySelector('.owner-booking-body');return body.scrollHeight>body.clientHeight&&body.scrollWidth<=body.clientWidth+1&&body.textContent.includes('Full booking request ends here.')&&!card.querySelector('.owner-booking-approve')&&!card.querySelector('.owner-booking-reject')&&card.querySelector('.owner-booking-message');})()`),'Long notes must remain complete and scroll internally; non-pending records must not offer review');
        if([1440,390,320].includes(width))await screenshot(`owner-booking-details-long-${width}`);
        console.log(`Passed compact owner booking details, actions, long notes and deletion layering: ${width}x${height}`);continue;
      }
      if(tenantBookingArchiveOnly){
        currentRole='tenant';currentTab='bookings';
        checks+=await tenantBookingArchiveScenario.run({send,evaluate,ready,check,screenshot,origin,width,height,owner});
        console.log(`Passed tenant archive, restore, confirmations and history visibility: ${width}x${height}`);continue;
      }
      if(tenantBookingsOnly){
        currentRole='tenant';currentTab='bookings';ownerRecordsMode='normal';
        await evaluate(`localStorage.setItem('bhms_token','layout-test');localStorage.setItem('bhms_user',${JSON.stringify(JSON.stringify({...owner,id:2,role:'tenant',full_name:'Maria Santos'}))});`);
        await send('Page.navigate',{url:origin+'/dashboard?tab=bookings'});await ready('.tenant-booking-row');
        await check(`tenant booking list ${width}x${height}`);checks++;
        assert.equal(await evaluate(`document.querySelectorAll('.tenant-booking-row').length`),24,'Tenant history must include accepted and completed bookings');
        assert(await evaluate(`(()=>{const header=document.querySelector('.tenant-booking-table-heading'),input=header.querySelector('.tenant-booking-select-all'),r=input.getBoundingClientRect(),row=document.querySelector('.tenant-booking-row input').getBoundingClientRect();return !header.hasAttribute('aria-hidden')&&!document.querySelector('.tenant-booking-selection')&&r.width>0&&(innerWidth<=850||Math.abs(r.left-row.left)<2);})()`),'The visible select-all control must be in the record header, aligned with row checkboxes on desktop');
        assert(await evaluate(`!document.querySelector('.tenant-booking-actions')?.textContent.includes('View details')&&document.querySelectorAll('.tenant-booking-row .tenant-booking-check input:not(:disabled)').length===8&&document.querySelectorAll('.tenant-booking-row .tenant-booking-check input:disabled').length===16`),'Rows must select pending requests and unlinked final records, while protecting lease history');
        const tenantRegion=await evaluate(`(() => {const region=document.querySelector('.tenant-booking-records'),img=document.querySelector('.tenant-booking-thumbnail img');return {height:region.clientHeight,scroll:region.scrollHeight,bottom:region.getBoundingClientRect().bottom,width:region.clientWidth,scrollWidth:region.scrollWidth,photoLoaded:img.complete&&img.naturalWidth>0};})()`);
        assert(tenantRegion.height>80&&tenantRegion.scroll>tenantRegion.height&&tenantRegion.bottom<=height&&tenantRegion.scrollWidth<=tenantRegion.width+1&&tenantRegion.photoLoaded,'Tenant records must scroll internally and show the room preview without horizontal overflow: '+JSON.stringify(tenantRegion));
        assert(await evaluate(`document.querySelectorAll('.tenant-booking-actions .tenant-danger:not(.tenant-delete-booking)').length===4&&document.querySelectorAll('.tenant-booking-actions .tenant-message').length===0`),'Eligible requests should have Cancel; Message owner belongs only in booking details');
        assert(await evaluate(`(() => {const row=document.querySelector('.tenant-booking-row'),title=row.querySelector('.tenant-room-link'),property=row.querySelector('.tenant-property-name'),ref=row.querySelector(innerWidth<=850?'.record-card-reference':'.tenant-booking-reference');return title.textContent.includes('Room 101')&&title.getBoundingClientRect().top<property.getBoundingClientRect().top&&(innerWidth<=850?ref.getBoundingClientRect().top<title.getBoundingClientRect().top:property.getBoundingClientRect().top<ref.getBoundingClientRect().top)&&parseInt(getComputedStyle(title).fontWeight)>=700&&getComputedStyle(row.querySelector('.tenant-booking-rate')).textAlign==='right';})()`),'Room number must be highlighted above the property name and reference, while rent stays right aligned');
        if(width<=850)assert(await evaluate(`(()=>{const card=document.querySelector('.tenant-booking-row'),header=card.querySelector('.record-card-header'),footer=card.querySelector('.record-card-footer');return getComputedStyle(header).display==='flex'&&getComputedStyle(footer).display==='flex'&&parseFloat(getComputedStyle(header).borderBottomWidth)>0&&parseFloat(getComputedStyle(footer).borderTopWidth)>0&&header.querySelector('input[type=checkbox]')&&header.querySelector('.tenant-status')&&footer.querySelector('.tenant-booking-rate')})()`),'Tenant booking cards match the mobile reference header and footer');
        if([1440,390,320,844].includes(width))await screenshot(`tenant-bookings-${width}`);
        await evaluate(`document.querySelector('.tenant-booking-filters select').value='completed';document.querySelector('.tenant-booking-filters select').dispatchEvent(new Event('change',{bubbles:true}));`);await wait(80);
        assert.equal(await evaluate(`document.querySelectorAll('.tenant-booking-row').length`),4);
        await evaluate(`document.querySelector('.tenant-booking-filters select').value='all';document.querySelector('.tenant-booking-filters select').dispatchEvent(new Event('change',{bubbles:true}));`);await wait(80);
        await evaluate(`document.querySelectorAll('.tenant-booking-row')[1].querySelector('.tenant-booking-timeline').click()`);await ready('.tenant-booking-dialog');
        assert(await evaluate(`(()=>{const body=document.querySelector('.tenant-booking-dialog-body'),summary=body.firstElementChild;return summary.classList.contains('tenant-move-in-summary')&&summary.textContent.includes('Move-in date')&&!body.querySelector('.room-photo-gallery')&&body.querySelector('.tenant-photo-toggle').getAttribute('aria-expanded')==='false'&&document.querySelector('.tenant-booking-dialog header .tenant-message');})()`),'Move-in and status must lead the details, photos start collapsed and messaging remains in the dialog');
        await check(`tenant compact booking details ${width}x${height}`);checks++;
        if([1440,390,320,844].includes(width))await screenshot(`tenant-booking-details-compact-${width}`);
        await evaluate(`document.querySelector('.tenant-photo-toggle').click()`);
        await ready('.tenant-booking-dialog .room-photo-stage img');
        await evaluate(`document.querySelector('.tenant-booking-dialog .photo-next').click()`);await wait(100);
        assert(await evaluate(`document.querySelector('.tenant-booking-dialog .photo-count').textContent.includes('2 / 2')&&document.querySelector('.tenant-booking-dialog .room-photo-stage img').complete`),'Booking details must show and browse the room photos');
        await checkRoomViewer('.tenant-booking-dialog','tenant-booking',width,height);checks++;
        await check(`tenant booking details ${width}x${height}`);checks++;
        assert(await evaluate(`(() => {const dialog=document.querySelector('.tenant-booking-dialog'),body=dialog.querySelector('.tenant-booking-dialog-body'),footer=dialog.querySelector('footer').getBoundingClientRect();return dialog.scrollHeight<=dialog.clientHeight+1&&body.clientHeight>0&&footer.bottom<=innerHeight&&body.textContent.includes('Please provide a desk')&&(document.activeElement.classList.contains('tenant-booking-close')||document.activeElement.classList.contains('photo-open'));})()`),'Full booking details must keep notes, focus and visible actions within a compact dialog');
        await evaluate(`document.querySelector('.tenant-view-lease').click()`);await wait(80);
        await check(`tenant lease details ${width}x${height}`);checks++;
        assert(await evaluate(`document.querySelector('.tenant-booking-dialog').textContent.includes('LEASE DETAILS')&&document.querySelector('.tenant-booking-dialog').textContent.includes('Current property rules')`),'Tenants must see the actual linked lease details');
        if([1440,390,320].includes(width))await screenshot(`tenant-booking-lease-details-${width}`);
        await evaluate(`document.querySelector('.tenant-booking-close').click();document.querySelector('.tenant-booking-actions .tenant-danger').click()`);await ready('.tenant-cancel-confirm');
        await check(`tenant cancellation confirmation ${width}x${height}`);checks++;
        assert.equal(tenantCancellations.length,0);assert(await evaluate(`document.activeElement.classList.contains('tenant-cancel-keep')`),'Cancellation must focus the safe option');
        if([1440,390,320].includes(width))await screenshot(`tenant-booking-cancel-${width}`);
        await evaluate(`document.querySelector('.tenant-cancel-keep').click()`);await wait(80);assert.equal(tenantCancellations.length,0);
        await evaluate(`document.querySelector('.tenant-booking-dialog footer .tenant-danger').click()`);await ready('.tenant-cancel-confirm');
        await evaluate(`document.querySelector('.tenant-cancel-confirm').click()`);await ready('app-tenant-bookings:not(:has(.tenant-booking-dialog))');
        assert.deepEqual(tenantCancellations,[{id:1,body:{confirmCancellation:true}}]);assert.equal(await evaluate(`document.querySelector('.tenant-booking-row .tenant-status').textContent`),'Cancelled');assert.equal(await evaluate(`document.querySelectorAll('.tenant-booking-row').length`),24,'Cancellation must retain the historical record');
        const bookingPositions=()=>evaluate(`(()=>{const c=document.querySelector('.tenant-bookings-card').getBoundingClientRect(),f=document.querySelector('.tenant-booking-filters').getBoundingClientRect(),r=document.querySelector('.tenant-booking-records').getBoundingClientRect();return [c.top,f.top,r.top,r.height];})()`);
        await evaluate(`document.querySelector('.tenant-booking-filters select').value='pending';document.querySelector('.tenant-booking-filters select').dispatchEvent(new Event('change',{bubbles:true}));`);await wait(80);
        const beforeSelection=await bookingPositions();
        await evaluate(`document.querySelector('.tenant-booking-select-all').click()`);await ready('.tenant-bulk-cancel:not(:disabled)');
        assert.deepEqual(await bookingPositions(),beforeSelection,'Bulk actions must have reserved space and not shift filters or records');
        assert(await evaluate(`!document.querySelector('.tenant-booking-dialog')&&document.querySelectorAll('.tenant-booking-row .tenant-booking-check input:checked').length===3&&document.querySelector('.tenant-bulk-cancel').textContent.includes('(3)')`),'Select-all must select only remaining pending requests without opening details');
        const hoverTarget=await evaluate(`(()=>{const b=document.querySelector('.tenant-bulk-cancel'),r=b.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2,color:getComputedStyle(b).backgroundColor};})()`);
        await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:hoverTarget.x,y:hoverTarget.y});await wait(200);
        assert.notEqual(await evaluate(`getComputedStyle(document.querySelector('.tenant-bulk-cancel')).backgroundColor`),hoverTarget.color,'Enabled booking buttons must have a visible hover background');
        await check(`tenant selected bookings ${width}x${height}`);checks++;
        if([1440,390,320].includes(width))await screenshot(`tenant-booking-bulk-${width}`);
        await evaluate(`document.querySelector('.tenant-bulk-cancel').click()`);await ready('.tenant-bulk-dialog');
        assert.equal(tenantCancellations.length,1);assert(await evaluate(`document.activeElement.classList.contains('tenant-bulk-keep')&&document.querySelector('.tenant-bookings-card').hasAttribute('inert')`),'Bulk cancellation must focus the safe action and leave the list inactive');
        await check(`tenant bulk booking confirmation ${width}x${height}`);checks++;
        await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape'});await wait(80);assert.equal(tenantCancellations.length,1);assert(await evaluate(`!document.querySelector('.tenant-bulk-dialog')`));
        await evaluate(`document.querySelector('.tenant-bulk-cancel').click()`);await ready('.tenant-bulk-confirm');await evaluate(`document.querySelector('.tenant-bulk-confirm').click()`);await ready('app-tenant-bookings:not(:has(.tenant-bulk-dialog))');await wait(150);
        assert.deepEqual(tenantCancellations.map(row=>row.id).sort((a,b)=>a-b),[1,7,13,19]);assert(tenantCancellations.every(row=>row.body.confirmCancellation===true));
        await evaluate(`document.querySelector('.tenant-booking-filters select').value='all';document.querySelector('.tenant-booking-filters select').dispatchEvent(new Event('change',{bubbles:true}));`);await wait(80);
        assert.equal(await evaluate(`document.querySelectorAll('.tenant-booking-row').length`),24);assert(await evaluate(`document.querySelector('.tenant-booking-success').textContent.includes('3 booking requests cancelled')&&!document.querySelector('.tenant-booking-actions .tenant-danger:not(.tenant-delete-booking)')`),'Bulk cancellation must preserve history and show the actual count');
        await check(`tenant bulk booking result ${width}x${height}`);checks++;
        await evaluate(`document.querySelector('.tenant-booking-row').click()`);await ready('.tenant-booking-dialog');
        await evaluate(`document.querySelector('.tenant-booking-dialog header .tenant-message').click()`);await ready('.browse-message[open] app-message-record .summary');
        assert(await evaluate(`location.search.includes('tab=bookings')`),'Message owner must preserve the bookings route');
        await evaluate(`document.querySelector('.browse-message .dismiss').click()`);
        await evaluate(`localStorage.setItem('bhms_user',${JSON.stringify(JSON.stringify({...owner,role:'tenant'}))});`);
        ownerRecordsMode='empty';await send('Page.navigate',{url:origin+'/dashboard?tab=bookings'});await ready('.tenant-booking-empty');await check(`tenant empty bookings ${width}x${height}`);checks++;
        assert(await evaluate(`document.querySelector('.tenant-booking-records').clientHeight>80`),'Empty booking records must still fill the remaining card area');
        console.log(`Passed tenant booking layout, filters, details, linked lease, cancellation and messaging: ${width}x${height}`);continue;
      }
      if (leasesOnly) {
        currentRole = 'owner'; currentTab = 'leases'; ownerRecordsMode = 'many';
        await evaluate(`localStorage.setItem('bhms_token','layout-test');localStorage.setItem('bhms_user',${JSON.stringify(JSON.stringify(owner))});`);
        await send('Page.navigate', { url: origin + '/dashboard?tab=leases' }); await ready('.owner-leases-table .lease-record');
        if(process.argv.includes('--confirmation-checks-only')) {
          await evaluate(`[...document.querySelectorAll('.lease-record')].find(el=>el.getClientRects().length).click()`);await ready('.lease-details-modal');
          const checkDecision=async(name,selector)=>{
            await ready(selector);
            const decision=await evaluate(`(()=>{const d=document.querySelector('${selector}'),r=d.getBoundingClientRect(),buttons=[...d.querySelectorAll('button')].map(b=>{const r=b.getBoundingClientRect();return {top:r.top,bottom:r.bottom,height:r.height,close:b.classList.contains('lease-edit-close')};});return {compact:d.classList.contains('confirmation-card'),top:r.top,bottom:r.bottom,width:d.clientWidth,scroll:d.scrollWidth,buttons};})()`);
            assert(decision.compact&&decision.top>=0&&decision.bottom<=height+1&&decision.scroll<=decision.width+1&&decision.buttons.every(b=>b.top>=0&&b.bottom<=height+1&&b.height>=(b.close?40:44)),name+': '+JSON.stringify(decision));
            await check(`compact ${name} confirmation ${width}x${height}`);checks++;
            if([1920,390,320,844].includes(width))await screenshot('uniform-'+name+'-'+width);
          };
          await evaluate(`document.querySelector('.lease-end-trigger').click()`);await checkDecision('end-lease','.lease-end-confirmation');
          await evaluate(`document.querySelector('.lease-end-cancel').click()`);assert.equal(leaseEnds.length,0);
          await evaluate(`document.querySelector('.lease-end-trigger').click()`);await ready('.lease-end-confirmation');
          await evaluate(`document.querySelector('.lease-end-confirmation .reject').click()`);await ready('.lease-reactivate-trigger');
          await evaluate(`document.querySelector('.lease-reactivate-trigger').click()`);await checkDecision('reactivate-lease','.lease-reactivate-confirmation');
          await evaluate(`document.querySelector('.lease-reactivate-cancel').click()`);assert.equal(leaseReactivations.length,0);
          await evaluate(`document.querySelector('.lease-delete-trigger').click()`);await checkDecision('delete-lease','.lease-delete-confirmation');
          await evaluate(`document.querySelector('.lease-delete-cancel').click()`);assert.equal(leaseDeletes.length,0);
          await evaluate(`document.querySelector('.lease-edit-trigger').click()`);await ready('.lease-edit-fields');
          await evaluate(`(()=>{const input=document.querySelector('[name="leaseMonthlyRate"]');input.value='1800';input.dispatchEvent(new Event('input',{bubbles:true}));})()`);
          await evaluate(`document.querySelector('.lease-edit-review').click()`);await checkDecision('save-lease','.lease-editor-modal.confirmation-card');
          await evaluate(`document.querySelector('.lease-edit-back').click()`);await ready('.lease-edit-fields');assert.equal(leaseEdits.length,0);
          await evaluate(`document.querySelector('.lease-edit-close').click()`);await ready('.editor-confirmation[open]');
          await evaluate(`document.querySelector('.editor-confirm-action').click()`);await ready('.lease-details-modal:not([inert])');
          console.log(`PASS compact lease decisions ${width}x${height}`);continue;
        }
        await check(`owner leases ${width}x${height}`); checks++;
        assert(await evaluate(`document.querySelectorAll('.owner-lease-summary > div').length===3`),'Owner leases must summarize active leases, rent and remaining balance');
        assert(await evaluate(`document.querySelectorAll('.lease-filter-bar > label').length===3&&!document.querySelector('.lease-filter-bar input[type="date"]')`),'Lease filters must replace both date inputs with one room selector');
        if(width<=700){await evaluate(`document.querySelector('app-owner-leases .filter-summary').click()`);await ready('.filter-panel[role="dialog"]');}
        await evaluate(`(() => {const field=document.querySelector('[name="lease-room-filter"]');field.value='id:2';field.dispatchEvent(new Event('change',{bubbles:true}));})()`);await wait(80);
        assert(await evaluate(`(() => {const rows=[...document.querySelectorAll('.owner-lease-desktop-table tbody .lease-record')];return rows.length>0&&rows.length<60&&rows.every(row=>row.children[1].querySelector('strong').textContent==='Room 102');})()`),'Room selection must filter records by the actual room ID');
        await evaluate(`(() => {const field=document.querySelector('[name="lease-room-filter"]');field.value='all';field.dispatchEvent(new Event('change',{bubbles:true}));})()`);await wait(80);
        if(width<=700){await evaluate(`document.querySelector('app-owner-leases .filter-show-results').click()`);await wait(80);}
        assert(await evaluate(`(() => {const title=document.querySelector('app-owner-leases .card-heading > div').getBoundingClientRect(),button=document.querySelector('app-owner-leases .dashboard-add-button').getBoundingClientRect();return button.left>=title.right && button.top<=title.bottom;})()`), 'Add lease must stay at the top right beside the title, including mobile');
        if (width===844) await screenshot('owner-leases-landscape');
        const leaseLayout = await evaluate(`(() => { const list=document.querySelector('.owner-leases-table'),r=list.getBoundingClientRect(),button=document.querySelector('app-owner-leases .dashboard-add-button').getBoundingClientRect(); return {height:list.clientHeight,scroll:list.scrollHeight,width:list.clientWidth,scrollWidth:list.scrollWidth,bottom:r.bottom,buttonTop:button.top,buttonBottom:button.bottom}; })()`);
        assert(leaseLayout.height>80 && leaseLayout.scroll>leaseLayout.height && leaseLayout.bottom<=height+1 && leaseLayout.buttonTop>=0 && leaseLayout.buttonBottom<=height && (width<=850 || leaseLayout.scrollWidth<=leaseLayout.width+1), 'Lease records must scroll internally with no desktop horizontal overflow and keep Add lease visible: '+JSON.stringify(leaseLayout));
        assert(await evaluate(`(() => { const row=document.querySelector('tbody .lease-record'); return row.children[1].querySelector('strong').textContent==='Room 101' && getComputedStyle(row.children[3]).textAlign==='right'; })()`), 'Room-first hierarchy and numeric alignment must be preserved');
        if(width>850) assert(await evaluate(`(() => {const table=document.querySelector('.owner-lease-desktop-table'),headers=table.querySelectorAll('th'),rows=[...table.querySelectorAll('tbody .lease-record')];return rows.every(row=>{const rate=row.querySelector('.lease-amount'),due=row.querySelector('.lease-due'),a=rate.querySelector('strong').getBoundingClientRect(),b=due.querySelector('strong').getBoundingClientRect();return Math.abs(a.top-b.top)<1&&Math.abs(a.height-b.height)<1&&b.left-a.right>=24&&getComputedStyle(rate).paddingRight===getComputedStyle(headers[3]).paddingRight&&getComputedStyle(due).paddingLeft===getComputedStyle(headers[4]).paddingLeft;});})()`),'Desktop rent and payment schedule must align their primary values, preserve header alignment, and have a clear column gutter');
        if ([1440,390,320].includes(width)) await screenshot(`owner-leases-${width}`);
        await evaluate(`document.querySelector('app-owner-leases .dashboard-add-button').click()`); await ready('.lease-editor');
        await check(`add lease ${width}x${height}`); checks++;
        assert(await evaluate(`(() => {const editor=document.querySelector('.lease-editor'),body=editor.querySelector('.lease-editor-body'),footer=editor.querySelector('footer').getBoundingClientRect();return editor.scrollHeight<=editor.clientHeight+1&&body.clientHeight>0&&footer.bottom<=innerHeight&&document.activeElement.id==='lease-tenancy-type';})()`), 'Editor must focus Tenancy type and keep its footer in view while fields scroll internally');
        if ([1440,390,320].includes(width)) await screenshot(`owner-add-lease-${width}`);
        await evaluate(`(() => { const values={tenantEmail:'maria.santos@example.com',roomId:'1',startDate:'2026-10-10',rentDueTiming:'after_first_month',monthlyRate:'1500',depositMonths:'0'};for(const [name,value] of Object.entries(values)){const field=document.querySelector('.lease-editor [name="'+name+'"]');field.value=name==='depositMonths'? [...field.options].find(o=>o.textContent==='None').value:value;field.dispatchEvent(new Event(field.tagName==='SELECT'?'change':'input',{bubbles:true}));}document.querySelector('.lease-agreement input').click();document.querySelector('.lease-editor').requestSubmit(); })()`);
        await ready('.lease-success'); assert.equal(leaseWrites.length, 1); assert.equal(leaseWrites[0].termsConfirmed, true);
        assert.equal(await evaluate(`Boolean(document.querySelector('.lease-editor'))`), false);
        await evaluate(`(() => {const record=[...document.querySelectorAll('app-owner-leases .lease-record')].find(el=>el.getClientRects().length);record.click();})()`); await ready('.lease-details-modal');
        await check(`lease details ${width}x${height}`); checks++;
        assert(await evaluate(`(() => {const card=document.querySelector('.lease-details-modal'),body=card.querySelector('.lease-details-body'),footer=card.querySelector('.lease-details-footer').getBoundingClientRect();return card.clientWidth<=760&&card.scrollHeight<=card.clientHeight+1&&body.clientHeight>0&&body.scrollWidth<=body.clientWidth+1&&footer.bottom<=innerHeight&&document.activeElement.classList.contains('lease-details-close');})()`), 'Details must be compact, focusable and internally scrollable with a visible footer');
        const detailText = await evaluate(`document.querySelector('.lease-details-modal').textContent`);
        for (const text of ['Maria Santos','Estancia','09171234567','Open ended','No smoking.','Please provide a desk.','Received','Pending']) assert(detailText.includes(text), 'Lease details must retain '+text);
        assert(await evaluate(`(()=>{const card=document.querySelector('.lease-details-modal'),header=card.querySelector('header'),message=card.querySelector('.lease-message-icon'),close=card.querySelector('.lease-details-close'),a=message.getBoundingClientRect(),b=close.getBoundingClientRect();return getComputedStyle(header).backgroundImage.includes('gradient')&&a.height>=44&&a.width>=44&&a.right<=b.left&&Math.abs(a.top-b.top)<1&&!!card.querySelector('.owner-lease-current-rent')&&!card.querySelector('footer').textContent.includes('Message tenant')&&[...card.querySelectorAll('details')].every(el=>!el.open);})()`),'Lease details must show a colored payment summary, adjacent header message and close icons, and collapsed optional information');
        if ([1440,390,320].includes(width)) await screenshot(`owner-lease-details-compact-${width}`);
        assert.equal(await evaluate(`Boolean(document.querySelector('.lease-delete-trigger'))`), false, 'Active leases cannot be deleted');
        await checkLeaseFeedback('.lease-edit-trigger');
        await checkLeaseFeedback('.lease-payments-trigger');
        await evaluate(`document.querySelector('.lease-edit-trigger').click()`); await ready('.lease-editor-modal [name="leaseMonthlyRate"]');
        assert(await evaluate(`document.querySelector('.lease-edit-review').disabled`),'Unchanged lease review must be disabled');
        await check(`edit lease ${width}x${height}`); checks++;
        assert(await evaluate(`innerWidth>700||[...document.querySelectorAll('.lease-editor-modal button')].every(button=>button.getBoundingClientRect().height>=44)`),'Mobile edit actions must remain comfortably tappable');
        assert(await evaluate(`(() => {const modal=document.querySelector('.lease-editor-modal'),body=modal.querySelector('.lease-edit-body'),footer=modal.querySelector('footer').getBoundingClientRect();return document.querySelector('.lease-details-modal').inert&&modal.scrollHeight<=modal.clientHeight+1&&body.clientHeight>0&&footer.bottom<=innerHeight&&document.activeElement.name==='leaseMonthlyRate';})()`),'Lease edit fields must scroll internally and keep actions in view with inert background details');
        await evaluate(`(() => {const field=document.querySelector('[name="leaseMonthlyRate"]');field.value='1800';field.dispatchEvent(new Event('input',{bubbles:true}));})()`); await wait(50);
        await evaluate(`(()=>{const field=document.querySelector('[name="leaseRentDueTiming"]');field.value='custom';field.dispatchEvent(new Event('change',{bubbles:true}));})()`);await ready('[name="leaseRentDueDate"]');
        await evaluate(`(()=>{const field=document.querySelector('[name="leaseRentDueDate"]');field.value='2026-12-25';field.dispatchEvent(new Event('input',{bubbles:true}));})()`);await wait(50);

        await evaluate(`document.querySelector('.lease-edit-close').click()`);await ready('.editor-confirmation.is-discard[open]');
        await check(`lease draft discard ${width}x${height}`);checks++;
        if([1440,390,320,844].includes(width))await screenshot(`lease-discard-confirmation-${width}`);
        await evaluate(`document.querySelector('.editor-keep-editing').click()`);await wait(60);
        assert.equal(await evaluate(`document.querySelector('[name="leaseMonthlyRate"]').value`),'1800');
        if([1440,390,320].includes(width))await screenshot(`owner-edit-lease-${width}`);
        await evaluate(`document.querySelector('.lease-edit-review').click()`); await ready('.lease-edit-save');
        await check(`edit lease confirmation ${width}x${height}`); checks++;
        assert.equal(leaseEdits.length,0,'Reviewing changes must not save the lease');
        assert(await evaluate(`document.querySelector('.lease-change-list').textContent.includes('1,800.00')&&document.querySelector('.lease-change-list').textContent.includes('1,500.00')`),'Confirmation must display the old and new rent');
        if([1440,390,320].includes(width))await screenshot(`owner-edit-lease-confirmation-${width}`);
        await checkLeaseFeedback('.lease-edit-back');
        await checkLeaseFeedback('.lease-edit-save');
        await evaluate(`document.querySelector('.lease-edit-back').click()`); await ready('.lease-edit-review'); assert.equal(leaseEdits.length,0);
        await evaluate(`document.querySelector('.lease-edit-review').click()`); await ready('.lease-edit-save');
        await evaluate(`document.querySelector('.lease-edit-save').click()`); await ready('.lease-details-modal:not([inert])');
        assert.equal(leaseEdits.length,1); assert.deepEqual(leaseEdits[0].body,{confirmEdit:true,expectedVersion:'a'.repeat(32),monthlyRate:1800,depositMonths:0,rentDueTiming:'custom',rentDueDate:'2026-12-25',numberOfOccupants:1,endDate:null,notes:'Please provide a desk.'});
        assert(await evaluate(`document.querySelector('.lease-key-metrics').textContent.includes('1,800.00')&&!document.querySelector('.lease-editor-modal')`),'Saved edits must update the details and close the editor');
        await evaluate(`document.querySelector('.lease-end-trigger').click()`); await ready('.lease-end-confirmation');
        assert.equal(leaseEnds.length,0,'Opening End lease must not change the lease');
        assert(await evaluate(`document.querySelector('.lease-end-confirmation').textContent.includes('End this lease?')`),'End lease must display a clear confirmation message');
        await check(`end lease confirmation ${width}x${height}`); checks++;
        if([1440,390,320].includes(width))await screenshot(`owner-lease-end-confirmation-${width}`);
        await evaluate(`document.querySelector('.lease-end-cancel').click()`);await wait(80);assert.equal(leaseEnds.length,0);
        await evaluate(`document.querySelector('.lease-end-trigger').click()`);await ready('.lease-end-confirmation');
        await evaluate(`document.querySelector('.lease-end-confirmation .reject').click()`); await ready('.lease-archive-trigger');
        assert(await evaluate(`!document.querySelector('.lease-delete-trigger')`),'Ending a lease must preserve its history');
        await evaluate(`document.querySelector('.lease-reactivate-trigger').click()`);await ready('.lease-reactivate-confirmation');
        await check(`reactivate lease confirmation ${width}x${height}`);checks++;
        assert.equal(leaseReactivations.length,0);
        assert(await evaluate(`(() => {const button=document.querySelector('.lease-reactivate-cancel'),r=button.getBoundingClientRect();return document.activeElement===button&&r.top>=0&&r.bottom<=innerHeight;})()`),'Reactivation confirmation must keep cancellation visible and focused');
        if([1440,390,320].includes(width))await screenshot(`owner-lease-reactivate-confirmation-${width}`);
        await evaluate(`document.querySelector('.lease-reactivate-cancel').click()`);await wait(80);assert.equal(leaseReactivations.length,0);
        await evaluate(`document.querySelector('.lease-reactivate-trigger').click()`);await ready('.lease-reactivate-confirmation');
        await evaluate(`(() => {const input=document.querySelector('.lease-reactivate-confirmation input');input.value='2099-01-01';input.dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('.lease-reactivate-confirm').click();})()`);await ready('.lease-end-trigger');
        assert.equal(leaseReactivations.length,1);assert.deepEqual(leaseReactivations[0].body,{confirmReactivation:true,endDate:'2099-01-01'});
        assert(await evaluate(`!document.querySelector('.lease-archive-trigger')`),'Reactivated leases must no longer offer archiving');
        await evaluate(`document.querySelector('.lease-end-trigger').click()`);await ready('.lease-end-confirmation');
        await evaluate(`document.querySelector('.lease-end-confirmation .reject').click()`);await ready('.lease-archive-trigger');
        await check(`ended lease actions ${width}x${height}`); checks++;
        assert(await evaluate(`(() => {
          const footer = document.querySelector('.lease-normal-actions').getBoundingClientRect();
          const archive = document.querySelector('.lease-archive-trigger').getBoundingClientRect();
          return archive.left>=footer.left-1 && archive.right<=footer.right+1 &&
            (innerWidth>700 || archive.height>=44);
        })()`),'Archive must be reachable in the lease footer');
        await evaluate(`document.querySelector('.lease-details-close').click()`);
        if(width>850){
          assert(await evaluate(`(() => {const button=document.querySelector('.owner-lease-desktop-table .lease-archive-button'),cell=button.closest('td').getBoundingClientRect(),box=button.getBoundingClientRect();return box.left>=cell.left&&box.right<=cell.right&&button.getAttribute('aria-label').startsWith('Archive ended lease');})()`),'Archive must be labelled and contained in the desktop action cell');
          assert(await evaluate(`(() => {const badge=document.querySelector('.owner-lease-desktop-table [data-state="overdue"]'),style=getComputedStyle(badge);return badge.clientHeight<=parseFloat(style.lineHeight)+parseFloat(style.paddingTop)+parseFloat(style.paddingBottom)+1;})()`),'Short payment badges must not split words across lines on compact desktops');
          if([1440,1920,1024].includes(width))await screenshot(`owner-lease-desktop-actions-${width}`);
        }
        assert.equal(leaseDeletes.length,0,'Owners keep access to ended lease records');
        // Long names, references and written content must never escape the card.
        ownerRecordsMode = 'normal';
        leaseOverrides.set(2,{...leases[1],tenant_name:'Maria Santos With A Longer Registered Full Name',tenant_email:'maria.santos.with.a.long.registered.email.address@example.com',room_number:'North Wing Premium Room 102',booking_reference:'BK-1790702371234567-LONG-REFERENCE',notes:'Full tenancy notes and special requests.\n'.repeat(40)+'Full notes end here.',property_rules:'Please follow the property rules and quiet hours.\n'.repeat(30)+'Full rules end here.'});
        await send('Page.navigate',{url:origin+'/dashboard?tab=leases'}); await ready('.owner-leases-table .lease-record');
        await evaluate(`(() => {const row=[...document.querySelectorAll('.lease-record')].find(el=>el.getClientRects().length&&el.getAttribute('aria-label').startsWith('View lease 2 for'));row.click();})()`); await ready('.lease-details-modal');
        await evaluate(`document.querySelectorAll('.lease-details-modal .lease-notes').forEach(el=>el.open=true)`);
        await check(`long lease details ${width}x${height}`); checks++;
        assert(await evaluate(`(() => {const card=document.querySelector('.lease-details-modal'),body=card.querySelector('.lease-details-body');return card.scrollHeight<=card.clientHeight+1&&body.scrollHeight>body.clientHeight&&body.scrollWidth<=body.clientWidth+1&&body.textContent.includes('Full notes end here.')&&body.textContent.includes('Full rules end here.');})()`),'Full written content must remain available in the internally scrolling details body');
        await evaluate(`document.querySelector('.lease-details-close').click()`);
        ownerRecordsMode = 'empty'; await send('Page.navigate', { url: origin + '/dashboard?tab=leases' }); await ready('.owner-leases-table .empty');
        await check(`empty leases ${width}x${height}`); checks++;
        assert(await evaluate(`document.querySelector('.owner-leases-table').clientHeight>80`), 'Empty lease card must keep the remaining-height record area');
        console.log(`Passed lease list, creation, compact details, ended lease actions and empty state: ${width}x${height}`);
        continue;
      }
      if (visitDetailsOnly) {
        for (const role of ['owner','tenant']) {
          visitDetailsLong=false;
          currentRole=role; currentTab='visits'; ownerRecordsMode='normal';
          await evaluate(`localStorage.setItem('bhms_token','layout-test');localStorage.setItem('bhms_user',${JSON.stringify(JSON.stringify({...owner,role}))});`);
          await send('Page.navigate',{url:origin+'/dashboard?tab=visits'}); await ready('.visit-tenant-link');
          if(role==='owner'){
            await check(`owner visit list ${width}x${height}`);checks++;
            assert(await evaluate(`(()=>{const row=document.querySelector(innerWidth<=700?'.owner-visits-card .visit-mobile-card':'.owner-visits-card .visit-request-record'),date=row.querySelector('.visit-date'),time=row.querySelector('.visit-time');return !!row.dataset.status&&date.textContent.includes('Oct 5, 2026')&&time.textContent.includes('2:00 PM')&&getComputedStyle(date).color==='rgb(21, 110, 103)';})()`),'Owner visit records must highlight the date and separate the 12-hour visit time');
            if([1440,390,320,844].includes(width))await screenshot('owner-visit-list-refresh-'+width);
            const actionScope=width<=700?'.visit-mobile-card':'.visit-requests-table tbody';
            assert.deepEqual(await evaluate(`[...document.querySelector('${actionScope} .visit-row-actions').querySelectorAll('button')].map(button=>{const style=getComputedStyle(button);return [style.backgroundColor,style.color];})`),[['rgb(22, 118, 109)','rgb(255, 255, 255)'],['rgb(255, 255, 255)','rgb(155, 54, 57)']],'Visit row action colors must match Bookings');
            await checkLeaseFeedback(actionScope+' .visit-approve','rgb(16, 91, 84)');
            await checkLeaseFeedback(actionScope+' .visit-decline','rgb(250, 233, 235)');
          }
          await evaluate(`document.querySelector('${role==='owner'?(width<=700?'.visit-mobile-card .visit-row-actions':'.visit-request-record td:last-child'):(width<=700?'.tenant-visit-mobile-list .visit-mobile-title':'.tenant-visits-table .visit-tenant-link')}').click()`);
          await ready('.visit-details-modal');
          await check(`${role} visit details ${width}x${height}`); checks++;
          if ([1440,390,320].includes(width)) await screenshot(`${role}-visit-details-${process.argv.includes('--baseline')?'before':'after'}-${width}`);
          if (!process.argv.includes('--baseline') && role==='owner') {
            assert(await evaluate(`(()=>{const d=document.querySelector('.owner-visit-details'),date=d.querySelector('.visit-detail-date'),time=d.querySelector('.visit-detail-time');return getComputedStyle(d.querySelector('header')).backgroundImage.includes('linear-gradient')&&getComputedStyle(date).backgroundColor==='rgb(234, 246, 240)'&&getComputedStyle(time).backgroundColor==='rgb(237, 244, 251)';})()`),'Owner visit details must match the tenant schedule hierarchy and colors');
            const compactLayout=await evaluate(`(() => {const modal=document.querySelector('.owner-visit-details'),body=modal.querySelector('.visit-detail-body'),footer=modal.querySelector('.visit-detail-footer');return {height:modal.clientHeight,scroll:modal.scrollHeight,rectHeight:modal.getBoundingClientRect().height,bottom:modal.getBoundingClientRect().bottom,footerBottom:footer.getBoundingClientRect().bottom,bodyHeight:body.clientHeight,buttons:[...footer.querySelectorAll('button')].map(el=>({height:el.getBoundingClientRect().height,minHeight:getComputedStyle(el).minHeight,transform:getComputedStyle(el).transform}))};})()`);
            assert(compactLayout.scroll<=compactLayout.height+1&&compactLayout.rectHeight<=Math.min(660,height-(width<=850?16:24))+1&&compactLayout.footerBottom<=compactLayout.bottom+1&&compactLayout.bodyHeight>0&&compactLayout.buttons.every(button=>button.height>=(width<=850?44:36)),'Owner details must be compact, internally scrollable and keep actions visible: '+JSON.stringify(compactLayout));
            assert(await evaluate(`document.querySelector('.owner-visit-details').clientWidth<=600&&document.querySelector('.visit-detail-contact').getClientRects().length>0&&document.querySelector('.visit-detail-heading .badge').textContent==='Pending'`),'Compact header must show the tenant contact and status');
            assert.deepEqual(await evaluate(`[...document.querySelectorAll('.owner-visit-details .visit-detail-decision-actions button')].map(button=>{const style=getComputedStyle(button);return [style.backgroundColor,style.color];})`),[['rgb(18, 111, 104)','rgb(255, 255, 255)'],['rgb(255, 255, 255)','rgb(166, 61, 81)']],'Visit detail decision buttons must preserve clear primary and decline colors');
            await checkLeaseFeedback('.owner-visit-details .modal-close');
            await checkLeaseFeedback('.owner-visit-details .visit-message');
            await checkLeaseFeedback('.owner-visit-details .visit-detail-decision-actions .approve');
            await checkLeaseFeedback('.owner-visit-details .visit-detail-decision-actions .reject');
            const text=await evaluate(`document.querySelector('.owner-visit-details').textContent`);
            for(const fact of ['Maria Santos','maria.santos@example.com',property.name,'101','Oct 5, 2026','2:00 PM','Pending','I would like to view this room.','Approve visit','Decline visit']) assert(text.includes(fact),'Visit details must retain '+fact);
            visitDetailsLong=true; await send('Page.reload'); await ready('.visit-tenant-link');
            await evaluate(`document.querySelector('${width<=700?'.visit-mobile-title':'.visit-tenant-link'}').click()`); await ready('.owner-visit-details');
            const longLayout=await evaluate(`(() => {const modal=document.querySelector('.owner-visit-details'),body=modal.querySelector('.visit-detail-body'),footer=modal.querySelector('.visit-detail-footer');return {height:modal.clientHeight,scroll:modal.scrollHeight,bodyHeight:body.clientHeight,bodyScroll:body.scrollHeight,footerTop:footer.getBoundingClientRect().top,email:modal.querySelector('.visit-detail-contact').textContent,message:modal.querySelector('.booking-notes p').textContent};})()`);
            assert(longLayout.scroll<=longLayout.height+1&&longLayout.bodyScroll>longLayout.bodyHeight&&longLayout.email==='maria.santos.with.a.long.email.address.for.visit.requests@example.com'&&longLayout.message.endsWith('Full message ends here.'),'Long contact details and the full message must remain available without overflowing the dialog');
            await evaluate(`document.querySelector('.owner-visit-details .visit-detail-body').scrollTop=10000`); await wait(60);
            assert.equal(await evaluate(`document.querySelector('.owner-visit-details .visit-detail-footer').getBoundingClientRect().top`),longLayout.footerTop,'Scrolling long messages must not move the action buttons');
            await check(`long owner visit details ${width}x${height}`); checks++;
            if([390,320].includes(width)) await screenshot(`owner-visit-details-long-${width}`);
            await evaluate(`document.querySelector('.owner-visit-details .modal-close').click()`); await wait(60);
            assert(await evaluate(`!document.querySelector('.visit-details-modal')`),'Close must dismiss the compact details card');
          }
        }
        console.log(`PASS ${width}x${height}: owner and tenant visit details`); continue;
      }
      if (roomFiltersOnly) {
        currentRole='owner'; currentTab='rooms'; ownerRecordsMode='normal';
        await evaluate(`localStorage.setItem('bhms_token','layout-test');localStorage.setItem('bhms_user',${JSON.stringify(JSON.stringify(owner))});`);
        await send('Page.navigate',{url:origin+'/dashboard?tab=rooms'}); await ready('.owner-room-card');
        const countRooms = () => evaluate(`document.querySelectorAll('.owner-room-card').length`);
        const set = async (name,value) => {
          await evaluate(`(() => { const input=document.querySelector('[name="${name}"]'); if(input.type==='checkbox'){input.checked=${JSON.stringify(value)};}else input.value=${JSON.stringify(String(value))}; input.dispatchEvent(new Event(input.tagName==='SELECT'||input.type==='checkbox'?'change':'input',{bubbles:true})); })()`); await wait(100);
        };
        const reset = async () => { for(const [name,value] of [['inventorySearch',''],['inventoryAvailability','all'],['inventoryProperty','all'],['inventoryType','all'],['inventorySort','default']])await set(name,value); };
        assert.equal(await countRooms(),24);
        assert(await evaluate(`!document.querySelector('app-room-inventory-filters .room-filter-clear,app-room-inventory-filters .filter-reset')`),'Room filters must not offer Reset buttons');
        if(width>700)assert(await evaluate(`(()=>{const count=document.querySelector('.room-filter-count').getBoundingClientRect(),record=document.querySelector('.owner-room-card').getBoundingClientRect();return record.top-count.bottom<=14;})()`),'Room cards must start directly below the compact results count');
        await check(`owner room filters ${width}x${height}`); checks++;
        if ([1440,390,320].includes(width)) await screenshot(`owner-room-filters-${width}`);
        if (width<=700) { await evaluate(`document.querySelector('app-room-inventory-filters .filter-search-button').click()`); await ready('.filter-panel[role="dialog"]'); assert(await evaluate(`document.activeElement.name==='inventorySearch'`),'Mobile search shortcut must focus the search field'); }
        await set('inventorySearch','bhms 101'); assert.equal(await countRooms(),6); await reset();
        for (const [availability,expected] of [['vacant',6],['partial',12],['full',6]]) { await set('inventoryAvailability',availability); assert.equal(await countRooms(),expected); }
        await reset();
        assert(await evaluate(`!document.querySelector('.room-financial-filters,[name="inventoryMinSlots"],[name="inventoryFreeWifi"]')`),'Removed price, inclusion and minimum-slot filters must be absent');
        await set('inventoryProperty','2'); assert.equal(await countRooms(),12);
        await set('inventoryType','double'); assert.equal(await countRooms(),6); await reset();
        for (const [sort,prefix] of [['price-asc','202-'],['price-desc','201-'],['occupancy-asc','101-'],['occupancy-desc','201-'],['name','101-']]) {
          await set('inventorySort',sort); assert(await evaluate(`document.querySelector('.owner-room-card h4').textContent.includes('${prefix}')`),'Sort order must apply instantly');
        }
        await reset(); await set('inventorySearch','room that does not exist'); await ready('.owner-room-empty');
        assert(await evaluate(`document.querySelector('.owner-room-empty').textContent.includes('No matching rooms')`),'No-match results must differ from an empty inventory');
        if(width<=700){await evaluate(`document.querySelector('.filter-show-results').click()`);await wait(70);}
        await evaluate(`document.querySelector('.owner-room-empty button').click()`); await wait(100); assert.equal(await countRooms(),24);
        await evaluate(`document.querySelector('.owner-view-toggle [aria-label="List view"]').click()`); await wait(100);
        await checkRoomText(`filtered room list ${width}`); await check(`filtered room list ${width}x${height}`); checks++;
        assert(await evaluate(`(() => {const grid=document.querySelector('.owner-room-grid');grid.scrollTop=150;return grid.scrollTop>0;})()`),'Room records must still scroll internally');
        currentTab='properties';
        await send('Page.navigate',{url:origin+'/dashboard?tab=properties'}); await ready('.manage-rooms-button');
        await evaluate(`document.querySelectorAll('.manage-rooms-button')[1].click()`); await ready('app-room-inventory-filters');
        assert.equal(await countRooms(),12,'Manage rooms must show only the selected property rooms');
        assert(await evaluate(`document.querySelector('[name="inventoryProperty"]').value==='2' && [...document.querySelectorAll('.owner-room-card .room-property')].every(el=>el.textContent.includes('ABL Sports Complex')) && !document.querySelector('.room-details-modal')`),'Manage rooms must select the property filter without opening property details');
        await check(`Manage property rooms ${width}x${height}`); checks++;
        console.log(`PASS ${width}x${height}: compact room search, availability, property, classification and sorting`);
        continue;
      }
      if (capacityOnly) {
        for (const [role,route,card,detail] of [
          ['owner','/dashboard?tab=rooms','.owner-room-card','.owner-room-details'],
          ['tenant','/browse','.tenant-browse .room-card','.room-details-card'],
          ['guest','/','.home-room-card','.public-room-modal'],
        ]) {
          currentRole = role; currentTab = role === 'owner' ? 'rooms' : ''; ownerRecordsMode = 'normal';
          await evaluate(role === 'guest' ? `localStorage.removeItem('bhms_token');localStorage.removeItem('bhms_user');sessionStorage.clear();` : `localStorage.setItem('bhms_token','layout-test');localStorage.setItem('bhms_user',${JSON.stringify(JSON.stringify({ ...owner,role }))});`);
          await send('Page.navigate',{ url:origin+route }); await ready(card);
          if (role === 'owner') { await evaluate(`document.querySelector('.owner-view-toggle [aria-label="Grid view"]').click()`); await wait(80); }
          if (role === 'tenant') {
            const slots = await evaluate(`[...document.querySelectorAll('${card}')].slice(0,3).map(el => ({
              open: el.querySelector('.browse-availability').textContent.trim(),
              capacity: el.querySelector('.browse-capacity strong')?.textContent.trim()
            }))`);
            assert.deepEqual(slots,[
              {open:'4 slots open',capacity:'5'},
              {open:'Full',capacity:'5'},
              {open:'5 slots open',capacity:'5'},
            ],'Tenant cards must show remaining slots, full status and total capacity');
          } else {
            const ratios = await evaluate(`[...document.querySelectorAll('${card} .room-capacity-value')].map(el=>el.textContent.trim())`);
            if(role==='guest')assert.deepEqual(ratios,['4 / 5','5 / 5'],'Homepage must hide full rooms');
            else assert(ratios[0].includes('4 / 5') && ratios[1].includes('0 / 5') && ratios[2].includes('5 / 5'),'Owner cards must show remaining/total slots, including full and vacant rooms');
            if(role==='owner')assert.deepEqual(await evaluate(`[...document.querySelectorAll('.owner-room-card .room-status')].slice(0,3).map(el=>el.textContent.trim())`),['Available','Occupied','Available'],'Full cards must display Occupied');
            const indicators = await evaluate(`[...document.querySelectorAll('${card} app-room-capacity')].slice(0,3).map(el=>({status:el.querySelector('.capacity-pill').textContent,caption:el.querySelector('.room-capacity-caption').textContent,occupied:el.querySelector('[role="meter"]').getAttribute('aria-valuenow'),width:el.querySelector('.capacity-fill').style.width}))`);
            const expectedIndicators=[{status:'Partial',caption:'4 of 5 slots available',occupied:'1',width:'20%'},{status:'Full',caption:'0 slots available',occupied:'5',width:'100%'},{status:'Vacant',caption:'5 of 5 slots available',occupied:'0',width:'0%'}];
            assert.deepEqual(indicators,role==='guest'?expectedIndicators.filter(item=>item.status!=='Full'):expectedIndicators,'The bar must measure occupied slots while the label and caption show available slots');
          }
          assert(await evaluate(`[...document.querySelectorAll('${card}')].every(el=>el.scrollWidth<=el.clientWidth+1 && el.scrollHeight<=el.clientHeight+1)`),'Capacity captions must not overflow cards');
          await check(`${role} capacity cards ${width}x${height}`); checks++;
          if (role === 'owner') await checkRoomText(`capacity cards ${width}x${height}`);
          if (role === 'owner' && [1440,390,320].includes(width)) await screenshot(`owner-capacity-cards-${width}`);
          const opener = role === 'tenant' ? card + ' h3 button' : card;
          await evaluate(`document.querySelector('${opener}').click()`); await ready(`${detail} .room-capacity-value`);
          assert(await evaluate(`document.querySelector('${detail} .room-capacity-value').textContent.includes('4 / 5')`),'Room details must match card availability');
          await check(`${role} capacity details ${width}x${height}`); checks++;
          if ([1440,390,320].includes(width)) await screenshot(`${role}-capacity-${width}`);
        }
        console.log(`PASS ${width}x${height}: owner, tenant and home capacity cards/details`);
        continue;
      }
      for (const role of paymentEditorsOnly ? ['owner','admin'] : bookingsOnly || inventoryViewsOnly || roomsOnly ? ['owner'] : headersOnly || messagesOnly ? ['owner','tenant'] : usersOnly || adminOnly || propertiesOnly || overviewOnly ? ['admin'] : ['owner', 'tenant', 'admin']) {
        currentRole = role;
        await evaluate(`localStorage.setItem('bhms_token', 'layout-test'); localStorage.setItem('bhms_user', ${JSON.stringify(JSON.stringify({ ...owner, role }))});`);
        for (const tab of paymentEditorsOnly ? ['payments'] : messagesOnly ? ['messages'] : bookingsOnly ? ['bookings'] : propertyViewsOnly ? ['properties'] : inventoryViewsOnly ? ['properties','rooms'] : roomsOnly ? ['rooms'] : role === 'owner' ? ['overview', 'rooms', 'properties', 'bookings', 'visits', 'leases', 'payments', 'messages'] : role === 'tenant' ? ['overview', 'bookings', 'visits', 'leases', 'payments', 'messages'] : usersOnly ? ['users'] : propertiesOnly ? ['properties'] : overviewOnly ? ['overview'] : ['overview','users','properties']) {
          currentTab = tab;
          ownerRecordsMode = role === 'owner' && ['rooms', 'properties', 'leases', 'payments'].includes(tab) ? 'many' : 'normal';
          await send('Page.navigate', { url: `${origin}/dashboard?tab=${tab}${tab === 'messages' ? '&conversation=1' : ''}` });
          await ready(tab === 'messages' ? '.messenger' : '.main-content :is(.content-card,.owner-overview,.admin-overview,.tenant-overview,.tenant-bookings-card,.tenant-leases-card)');
          if(role === 'tenant' && tab === 'overview') {
            assert(await evaluate(`!!document.querySelector('app-tenant-overview')&&document.querySelectorAll('.tenant-overview-metrics article').length===4`),'Tenant overview must show the focused tenancy metrics');
            assert(await evaluate(`document.querySelectorAll('.tenant-overview-booking').length<=3&&document.querySelectorAll('.tenant-overview-actions button').length===4`),'Tenant overview must keep recent applications and shortcut cards compact');
          }
          await check(`${role} ${tab} ${width}x${height}`);
          checks++;
          if (bookingsOnly && width<=850) await screenshot(`bookings-mobile-${process.argv.includes('--baseline')?'before':'after'}-${width}`);
          if (inventoryViewsOnly) {
            const record = tab === 'rooms' ? '.owner-room-card' : '.owner-property-card';
            const region = tab === 'rooms' ? '.owner-room-grid' : '.property-card-grid';
            assert(await evaluate(`(() => { const heading = document.querySelector('.owner-inventory-card > .card-heading'), add = heading.querySelector('.dashboard-add-button'), toggle = heading.querySelector('.owner-view-toggle'), h = heading.getBoundingClientRect(), a = add.getBoundingClientRect(), t = toggle.getBoundingClientRect(); return Math.abs(a.top-t.top) <= 3 && a.right <= h.right+1 && h.right-a.right <= 2 && a.width < h.width*.6 && h.height <= 55; })()`),'Add and view controls must share a compact top-right row, including on phones');
            for (const view of ['list','grid']) {
              await evaluate(`document.querySelector('.owner-view-toggle [aria-label="${view === 'list' ? 'List' : 'Grid'} view"]').click()`); await wait(100);
              const cardAppearance = () => evaluate(`(() => { const card = document.querySelector('${record}'), style = getComputedStyle(card), rect = card.getBoundingClientRect(); return { transform:style.transform,background:style.backgroundColor,top:rect.top,left:rect.left,width:rect.width,height:rect.height }; })()`);
              const beforeHover = await cardAppearance();
              const { root } = await send('DOM.getDocument');
              const { nodeId } = await send('DOM.querySelector',{ nodeId:root.nodeId,selector:record });
              await send('CSS.forcePseudoState',{ nodeId,forcedPseudoClasses:['hover'] }); await wait(220);
              const onHover = await cardAppearance();
              assert.notEqual(onHover.background,beforeHover.background,'Room and property cards must have a shaded hover background');
              assert.deepEqual({ ...onHover,background:beforeHover.background },beforeHover,'Hover shading must not move or resize cards in either view');
              await send('CSS.forcePseudoState',{ nodeId,forcedPseudoClasses:[] });
              for (const selector of [...(tab === 'properties' ? [`${record} .owner-property-primary`,`${record} .owner-property-more`] : [`${record} button.mini:not(.reject)`,`${record} button.reject`]),'.owner-inventory-actions .dashboard-add-button']) {
                const appearance = () => evaluate(`(() => { const button = document.querySelector('${selector}'), style = getComputedStyle(button), rect = button.getBoundingClientRect(); return { background:style.backgroundColor,transform:style.transform,top:rect.top,left:rect.left,width:rect.width,height:rect.height }; })()`);
                const normal = await appearance();
                const button = await send('DOM.querySelector',{ nodeId:root.nodeId,selector });
                await send('CSS.forcePseudoState',{ nodeId:button.nodeId,forcedPseudoClasses:['hover'] }); await wait(220);
                const hovered = await appearance();
                assert.notEqual(hovered.background,normal.background,'Edit, Delete, Add and Manage buttons must visibly shade on hover');
                assert.deepEqual({ ...hovered,background:normal.background },normal,'Hover must not move action buttons');
                await send('CSS.forcePseudoState',{ nodeId:button.nodeId,forcedPseudoClasses:[] });
              }
              assert(await evaluate(`document.querySelector('${region}').getAttribute('data-view') === '${view}' && document.querySelector('.owner-view-toggle [aria-pressed="true"]').getAttribute('aria-label') === '${view === 'list' ? 'List' : 'Grid'} view' && document.querySelectorAll('${record}').length === 60`),'Switching view must preserve every record and expose the active state');
              const overflowingCards = await evaluate(`[...document.querySelectorAll('${record}')].map((card,index) => ({ index,width:card.clientWidth,scrollWidth:card.scrollWidth,height:card.clientHeight,scrollHeight:card.scrollHeight })).filter(card => card.scrollWidth>card.width+1 || card.scrollHeight>card.height+1).slice(0,3)`);
              if (overflowingCards.length) await screenshot('inventory-card-overflow-debug');
              assert.deepEqual(overflowingCards,[],`All ${tab} ${view} contents must fit at ${width}x${height}`);
              if (tab === 'rooms') await checkRoomText(`${view} cards ${width}x${height}`);
              if(tab==='properties'){
                if(propertyViewsOnly)assert(await evaluate("!document.querySelector('.owner-property-permit')"),"Owner property cards show approval without permit badges");
                const propertyButtons=await evaluate(`[...document.querySelectorAll('.owner-property-card')].map(card=>({count:card.querySelectorAll('.owner-property-card-actions button').length,heights:[...card.querySelectorAll('.owner-property-card-actions button')].map(button=>button.getBoundingClientRect().height),extra:!!card.querySelector('.property-edit-action,.owner-property-delete')}))`);
                if(propertyButtons.some(card=>card.count!==2||card.extra||card.heights.some(height=>height<43.9)))await screenshot('owner-property-buttons-debug');
                assert(propertyButtons.every(card=>card.count===2&&!card.extra&&card.heights.every(height=>height>=43.9)),'Property cards must show just one primary action and a usable More button: '+JSON.stringify({width,view,buttons:propertyButtons.slice(0,2)}));
                if(width<=700&&view==='grid')assert(await evaluate(`(()=>{const cards=[...document.querySelectorAll('.owner-property-card')].slice(0,2).map(c=>c.getBoundingClientRect());return cards[1].top>=cards[0].bottom;})()`),'Phone property cards must use one readable column');
                await evaluate(`document.querySelector('.owner-property-more').click()`);await ready('.owner-property-action-menu[open]');
                assert(await evaluate(`(()=>{const menu=document.querySelector('.owner-property-action-menu[open]'),r=menu.getBoundingClientRect();return menu.matches(':modal')&&r.left>=0&&r.right<=innerWidth&&r.top>=0&&r.bottom<=innerHeight&&document.activeElement.getAttribute('role')==='menuitem';})()`),'Property actions must open above the scrolling list and fit within the screen');
                await check(`owner property menu ${view} ${width}x${height}`);checks++;
                if([1440,390,320].includes(width))await screenshot(`owner-property-menu-${view}-${width}`);
                await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape'});await wait(60);
                assert(await evaluate(`!document.querySelector('.owner-property-action-menu[open]')&&document.activeElement.matches('.owner-property-more')`),'Escape must close the menu and restore its trigger');
              }

              if (tab === 'rooms') {
                const summaries=await evaluate(`(() => {const rect=el=>{const r=el.getBoundingClientRect();return{left:r.left,right:r.right,top:r.top,width:r.width};};return [...document.querySelectorAll('.owner-room-card')].map(card=>({card:rect(card),labels:[...card.querySelectorAll('.room-stat-row > span > small')].map(rect),values:[rect(card.querySelector('.room-capacity-value')),rect(card.querySelector('.room-stat-row > span > strong'))],buttons:[...card.querySelectorAll('.room-card-actions > button')].map(rect)}));})()`);
                for(const summary of summaries){
                  const [edit,remove]=summary.buttons;
                  assert(Math.abs(edit.top-remove.top)<1&&Math.abs(edit.width-remove.width)<1,'Room Edit and Delete must be equal-width, aligned buttons');
                  if(view==='list'||width>480)assert(Math.abs(summary.labels[0].top-summary.labels[1].top)<1&&Math.abs(summary.values[0].top-summary.values[1].top)<1,'Slot and rate labels and values must share a top alignment');
                  if(view==='list')assert(summary.labels.every((label,index)=>Math.abs(label.left-summaries[0].labels[index].left)<1)&&summary.labels.every((label,index)=>Math.abs(label.left-summary.buttons[index].left)<1),'List summaries must keep identical columns across vacant, partial and full rooms, aligned with their action buttons');
                  if(view==='grid'){
                    const peers=summaries.filter(other=>Math.abs(other.card.top-summary.card.top)<1);
                    if(!peers.every(other=>Math.abs(other.buttons[0].top-edit.top)<1))await screenshot('room-summary-alignment-debug');
                    assert(peers.every(other=>Math.abs(other.buttons[0].top-edit.top)<1),'Grid action rows must align even with different room names and descriptions: '+JSON.stringify(peers));
                  }
                }
              }
              if (tab === 'rooms' && view === 'grid' && width <= 850) {
                assert(await evaluate(`(() => { const cards = [...document.querySelectorAll('${record}')].slice(0,3).map(card => card.getBoundingClientRect()); return Math.abs(cards[0].top-cards[1].top)<1 && cards[1].left >= cards[0].right && Math.abs(cards[0].width-cards[1].width)<1 && cards[2].top >= cards[0].bottom; })()`),'Mobile Grid mode must show exactly two equal-width rooms or properties per row');
                assert(await evaluate(`[...document.querySelectorAll('${record} button')].every(button => { const b=button.getBoundingClientRect(), card=button.closest('${record}').getBoundingClientRect(); return b.height >= 40 && b.left >= card.left && b.right <= card.right+1 && b.bottom <= card.bottom+1; })`),'Two-column mobile cards must retain usable buttons inside each card');

              }
              const layout = await evaluate(`(() => { const records = document.querySelector('${region}'), main = document.querySelector('.main-content'); records.scrollTop=150; return { scroll:records.scrollHeight,height:records.clientHeight,scrollTop:records.scrollTop,mainScroll:main.scrollHeight,mainHeight:main.clientHeight }; })()`);
              assert(layout.scroll > layout.height && layout.scrollTop > 0 && layout.mainScroll <= layout.mainHeight+1,'Grid and list records must scroll internally');
              await evaluate(`document.querySelector('${region}').scrollTop=0`); await wait(50);
              if (view === 'list') assert(await evaluate(`(() => { const cards = [...document.querySelectorAll('${record}')].slice(0,3).map(card => card.getBoundingClientRect()); return cards.every(card => Math.abs(card.left-cards[0].left)<1 && Math.abs(card.width-cards[0].width)<1) && cards[1].top >= cards[0].bottom; })()`),'List mode must use full-width rows');
              await check(`owner ${tab} ${view} ${width}x${height}`); checks++;
              if ([1440,390,320].includes(width)) await screenshot(`owner-${tab}-${view}-view-${width}`);
              if (view === 'list') { await send('Page.reload'); await ready('.owner-inventory-card'); assert(await evaluate(`document.querySelector('${region}').getAttribute('data-view') === 'list'`),'Owner layout choice must survive reload'); }
            }
            await evaluate(`document.querySelector('${record}').click()`); await ready(tab === 'rooms' ? '.room-details-modal' : '.owner-property-details');
            if (tab === 'rooms') {
              assert(await evaluate(`document.querySelector('.owner-room-details').getAttribute('role') === 'dialog' && document.querySelector('.app-shell').inert && document.activeElement.matches('.owner-room-details > .modal-close') && document.querySelector('.room-detail-description').textContent.includes('Full room description ends here.')`),'Room details must preserve the full description, use a labelled dialog and take focus');
              if (width <= 850) {
                await evaluate(`document.querySelector('.owner-room-details .room-description-toggle')?.click()`);await wait(60);
                const roomLayout = await evaluate(`(() => { const modal=document.querySelector('.owner-room-details'), body=modal.querySelector('.room-detail-content'), gallery=modal.querySelector('.room-gallery'), footer=modal.querySelector('.room-detail-actions'); return { modalHeight:modal.clientHeight,modalScroll:modal.scrollHeight,bodyHeight:body.clientHeight,bodyScroll:body.scrollHeight,galleryHeight:gallery.getBoundingClientRect().height,footerBottom:footer.getBoundingClientRect().bottom,modalBottom:modal.getBoundingClientRect().bottom,stats:[...modal.querySelectorAll('.room-detail-stats > span')].map(el=>el.getBoundingClientRect().top),buttons:[...footer.querySelectorAll('button')].map(b=>b.getBoundingClientRect().height) }; })()`);
                assert(roomLayout.modalScroll<=roomLayout.modalHeight+1 && roomLayout.bodyScroll>roomLayout.bodyHeight && roomLayout.galleryHeight<=192 && roomLayout.footerBottom<=roomLayout.modalBottom+1 && roomLayout.stats.every(top=>Math.abs(top-roomLayout.stats[0])<1) && roomLayout.buttons.every(height=>height>=44),'Mobile details must use a bounded gallery, three compact information tiles and fixed usable actions while only the body scrolls: '+JSON.stringify(roomLayout));
                const footerTop = await evaluate(`document.querySelector('.owner-room-details .room-detail-actions').getBoundingClientRect().top`);
                await evaluate(`document.querySelector('.owner-room-details .room-detail-content').scrollTop=300`); await wait(60);
                assert.equal(await evaluate(`document.querySelector('.owner-room-details .room-detail-actions').getBoundingClientRect().top`),footerTop,'Scrolling the room information must not move the action buttons');
                await evaluate(`document.querySelector('.owner-room-details .room-detail-content').scrollTop=0`); await wait(60);
              }
              await evaluate(`document.querySelector('.owner-room-details .room-gallery .next').click()`); await wait(60);
              assert(await evaluate(`document.querySelector('.owner-room-details .gallery-counter').textContent.includes('2 / 2')`),'Room photos must remain navigable');
              if ([1440,390,320].includes(width)) await screenshot(`compact-owner-room-details-${width}`);
              const { root } = await send('DOM.getDocument');
              for (const selector of ['.room-details-modal .room-edit','.room-details-modal .room-detail-actions .reject']) {
                const appearance = () => evaluate(`(() => { const button = document.querySelector('${selector}'), style = getComputedStyle(button), rect = button.getBoundingClientRect(); return { background:style.backgroundColor,top:rect.top,left:rect.left,transform:style.transform }; })()`);
                const normal = await appearance();
                const { nodeId } = await send('DOM.querySelector',{ nodeId:root.nodeId,selector });
                await send('CSS.forcePseudoState',{ nodeId,forcedPseudoClasses:['hover'] }); await wait(220);
                const hovered = await appearance(); assert.notEqual(hovered.background,normal.background,'Room detail Edit and Delete buttons must shade on hover'); assert.deepEqual({ ...hovered,background:normal.background },normal,'Room detail hover feedback must not move buttons');
                await send('CSS.forcePseudoState',{ nodeId,forcedPseudoClasses:[] });
              }
            }
            await evaluate(`document.querySelector('${tab === 'rooms' ? '.room-details-modal .modal-close' : '.owner-property-details .admin-property-details-close'}').click()`); await wait(70);
            if (tab === 'rooms' && width <= 850) {
              await evaluate(`document.querySelectorAll('.owner-room-card')[1].click()`); await ready('.owner-room-details');
              assert(await evaluate(`document.querySelector('.owner-room-details .room-gallery-empty').getBoundingClientRect().height<=66 && document.querySelector('#room-details-title').textContent.includes('North Wing Premium Room 102') && document.querySelector('.room-detail-property').textContent.includes('Longer Property Name') && !document.querySelector('.owner-room-details .gallery-arrow')`),'Rooms without photos must use a compact empty state and preserve long room/property names');
              await check(`compact room details without photos ${width}x${height}`); checks++;
              await evaluate(`document.querySelector('.owner-room-details > .modal-close').click()`); await wait(60);
            }
            if (tab === 'properties') {
              await evaluate(`document.querySelector('.owner-property-more').click()`);await ready('.owner-property-action-menu[open]');await evaluate(`document.querySelector('.owner-property-action-menu[open] .owner-property-delete').click()`); await ready('.delete-property-confirmation');
              await ready('.delete-property-confirmation[aria-busy="false"]');
              assert(await evaluate(`document.querySelector('.app-shell').inert && document.querySelector('.delete-property-summary').textContent.includes('Estancia Cozy') && document.querySelector('#delete-property-title').textContent.includes('cannot be deleted') && !document.querySelector('.delete-property-confirm') && document.querySelector('.owner-property-deactivate-instead')`),'Linked property deletion must show counts and a deactivation alternative without a Delete button');
              await check(`owner property deletion confirmation ${width}x${height}`); checks++;
              if ([1440,390,320].includes(width)) await screenshot(`owner-property-delete-confirmation-${width}`);
              await send('Input.dispatchKeyEvent',{ type:'keyDown',key:'Escape',code:'Escape' }); await wait(80);
              assert(await evaluate(`!document.querySelector('.delete-property-confirmation') && !document.querySelector('.app-shell').inert && document.activeElement.matches('.owner-property-more') && document.querySelectorAll('.owner-property-card').length === 60`),'Escape must cancel deletion, restore focus and preserve every record');
            }
            await evaluate(`document.querySelector('.owner-inventory-actions .dashboard-add-button').click()`); await ready(tab === 'rooms' ? '.add-room-card' : '.property-wizard');
            await check(`owner ${tab} Add action ${width}x${height}`); checks++;
            continue;
          }
          if (roomsOnly) {
            const inventory = await evaluate(`(() => { const grid = document.querySelector('.owner-room-grid'), cards = [...grid.querySelectorAll('.owner-room-card')], main = document.querySelector('.main-content'); const rows = [...new Set(cards.map(card => Math.round(card.getBoundingClientRect().top)))]; return { rows:rows.slice(0,3),top:grid.getBoundingClientRect().top,bottom:grid.getBoundingClientRect().bottom,secondBottom:cards.filter(card => Math.round(card.getBoundingClientRect().top) === rows[1]).at(-1).getBoundingClientRect().bottom,mainHeight:main.clientHeight,mainScroll:main.scrollHeight,bodyFits:cards.every(card => card.scrollHeight <= card.clientHeight+1),gridHeight:grid.clientHeight,gridScroll:grid.scrollHeight,track:getComputedStyle(grid).gridAutoRows,wrapperHeight:grid.parentElement.clientHeight,wrapperType:getComputedStyle(grid.parentElement).containerType }; })()`);
            if (width > 850 && inventory.gridHeight >= 2*(inventory.rows[1]-inventory.rows[0])) assert(inventory.secondBottom <= inventory.bottom+1 && inventory.rows[2] >= inventory.bottom-8,`Two complete desktop room rows should fit where space permits: ${JSON.stringify(inventory)}`);
            assert(inventory.mainScroll <= inventory.mainHeight+1 && inventory.gridScroll > inventory.gridHeight,'Only the room inventory must scroll');
            if (!inventory.bodyFits) console.log('ROOM CARD OVERFLOW',await evaluate(`(() => { const card=document.querySelector('.owner-room-card'), body=card.querySelector('.owner-room-body'); return {card:{height:card.clientHeight,scroll:card.scrollHeight},body:{height:body.clientHeight,scroll:body.scrollHeight,minHeight:getComputedStyle(body).minHeight},children:[...card.children,...body.children].map(el=>({class:el.className,height:el.getBoundingClientRect().height,top:el.getBoundingClientRect().top,bottom:el.getBoundingClientRect().bottom,min:getComputedStyle(el).minHeight,shrink:getComputedStyle(el).flexShrink}))}; })()`));
            assert(inventory.bodyFits,`Room card contents must not be clipped: ${JSON.stringify(inventory)}`);
            await checkRoomText(`room inventory ${width}x${height}`);
            if ([1920,1440,1024,390,320].includes(width)) await screenshot(`owner-two-room-rows-${width}`);
            await evaluate(`document.querySelector('.rooms-page .dashboard-add-button').click()`); await ready('.add-room-card');
            await evaluate(`(() => { const form = document.querySelector('.add-room-card form'); const set = (name,value,event) => { const input=form.elements.namedItem(name); input.value=value; input.dispatchEvent(new Event(event,{bubbles:true})); }; set('house','1','change'); set('roomType','double','change'); set('roomNumber','101','input'); set('capacity','2','input'); })()`); await wait(80);
            assert(await evaluate(`document.querySelector('#room-number-hint').textContent.includes('already has')`),'Duplicate room number must be explained inline');
            await evaluate(`(() => { const input = document.querySelector('.add-room-card [name="roomNumber"]'); input.value='SERVER-DUPLICATE'; input.dispatchEvent(new Event('input',{bubbles:true})); })()`); await wait(80);
            await evaluate(`(()=>{const visibility=document.querySelector('.add-room-card [name=newRoomVisibility]');visibility.selectedIndex=1;visibility.dispatchEvent(new Event('change',{bubbles:true}));})()`);
            await evaluate(`document.querySelector('.room-create-next').click()`);await ready('.add-room-card [name=rate]');await evaluate(`(()=>{const field=document.querySelector('.add-room-card [name=rate]');field.value='1500';field.dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('.room-create-next').click();})()`);await ready('.room-create-review');await evaluate(`document.querySelector('.room-create-next').click()`); await ready('.room-create-alert');
            assert(await evaluate(`document.querySelector('.room-create-alert').textContent.includes('Choose another number') && document.querySelector('.add-room-card [name="roomNumber"]').value === 'SERVER-DUPLICATE' && !document.querySelector('.main-content > .notice')`),'Server conflicts must preserve the form and show a friendly inline error instead of a SQL banner');
            await check(`room creation conflict ${width}x${height}`); checks++;
            if ([1440,390].includes(width)) await screenshot(`room-duplicate-validation-${width}`);
            continue;
          }
          if (role === 'owner' || role === 'tenant') {
            assert(await evaluate(`(() => { const header = document.querySelector('.member-dashboard-header'); const title = header?.querySelector('h1'); const buttons = [...header.querySelectorAll('.toolbar-buttons > button')]; const rect = header.getBoundingClientRect(); return document.querySelectorAll('.member-dashboard-header').length === 1 && !header.querySelector('.eyebrow') && title.classList.contains('member-page-title') && title.getBoundingClientRect().width <= 1 && rect.height <= 50 && buttons.length === 3 && buttons.every(button => { const b = button.getBoundingClientRect(); return b.width >= 40 && b.height >= 40 && b.top >= rect.top && b.bottom <= rect.bottom; }); })()`),'Every owner and tenant tab must keep a compact header, accessible hidden page title and visible shortcuts');
            if (headersOnly) {
              for (const panel of tab === 'overview' ? ['messages','notifications','profile'] : ['messages','notifications']) {
                const label = panel === 'messages' ? 'Open messages' : panel === 'notifications' ? 'Open notifications,' : 'Open account menu';
                await evaluate(`document.querySelector('.member-dashboard-header [aria-label^="${label}"]').click()`); await ready('.toolbar-panel');
                await check(`${role} ${tab} ${panel} shortcut ${width}x${height}`); checks++;
                assert(await evaluate(`document.querySelector('.toolbar-panel').clientHeight >= 100`),'Shortcut panels must retain a useful scrollable height');
                await evaluate(`document.querySelector('.toolbar-backdrop').click()`); await wait(50);
                assert(await evaluate(`!!document.querySelector('.toolbar-panel')`),'Dashboard popup panels must remain open after outside clicks');
                await evaluate(`document.querySelector('.toolbar-panel-close').click()`);await wait(50);
              }
              if ([1440,390,320].includes(width) && (role === 'owner' && tab === 'properties' || role === 'tenant' && tab === 'visits')) await screenshot(`${role}-compact-header-${tab}-${width}`);
              if (width <= 850) {
                await evaluate(`document.querySelector('.mobile-navigation-toggle').click()`); await wait(70);
                assert(await evaluate(`document.querySelector('.sidebar-navigation').classList.contains('is-open') && document.querySelector('.main-content').inert`),'Compact headers must preserve the mobile navigation menu');
                await evaluate(`document.querySelector('.mobile-navigation-toggle').click()`); await wait(50);
              }
              continue;
            }
          }
          if (width <= 700) await checkMobileFilters(`${role} ${tab}`);
          if (role === 'admin') {
            assert(await evaluate(`!document.querySelector('.dashboard-page-header') && document.querySelector('.admin-page-title')?.textContent.trim().toLowerCase() === ${JSON.stringify(tab)}`),'Admin tabs must omit the large header while keeping an accessible page title');
            if (tab !== 'overview') {
              const compact = await evaluate(`(() => { const main = document.querySelector('.main-content'); const card = main.querySelector('.content-card'); const records = card.querySelector('.users-records,.property-card-grid,.table-wrap'); const mainRect = main.getBoundingClientRect(); const cardRect = card.getBoundingClientRect(); const padding = getComputedStyle(main); const header=main.querySelector('.admin-account-header'); const expectedTop=header ? header.getBoundingClientRect().bottom+parseFloat(getComputedStyle(header).marginBottom) : mainRect.top+parseFloat(padding.paddingTop); return { top:cardRect.top,expectedTop,bottom:cardRect.bottom,expectedBottom:mainRect.bottom-parseFloat(padding.paddingBottom),recordsHeight:records.clientHeight,mainHeight:main.clientHeight,mainScroll:main.scrollHeight }; })()`);
              assert(Math.abs(compact.top-compact.expectedTop) <= 2,`${tab} record card must start immediately after the compact account header: ${JSON.stringify(compact)}`);
              assert(Math.abs(compact.bottom-compact.expectedBottom) <= 2,`${tab} record card must fill the available height: ${JSON.stringify(compact)}`);
              assert(compact.recordsHeight >= 75 && compact.mainScroll <= compact.mainHeight+1,`${tab} must prioritize an internally scrollable record area`);
              if ([1440,390,320].includes(width)) await screenshot(`admin-compact-${tab}-${width}`);
            }
          }
          if (role === 'admin' && tab === 'overview') {
            await ready('.overview-role-pie');
            const tenantCount = accounts.filter(account => account.role === 'tenant').length, ownerCount = accounts.filter(account => account.role === 'owner').length;
            assert(await evaluate(`document.querySelector('.overview-role-pie strong').textContent === '${tenantCount+ownerCount}' && document.querySelector('.overview-role-pie').getAttribute('aria-label').includes('Owners: ${ownerCount}')`),'The overview pie must use actual owners and tenants, excluding admins and guests');
            assert(await evaluate(`document.querySelectorAll('.overview-chart-card').length === 3 && document.querySelectorAll('.overview-growth-month').length === 6 && !document.querySelector('.overview-header button') && !document.querySelector('#overview-booking-status-title')`),'Admin overview must keep only the three requested charts, with no top-right refresh button');
            assert(await evaluate(`![...document.querySelectorAll('.sidebar nav .nav-item')].some(item => /^(Bookings|Payments)$/.test(item.textContent.trim()))`),'Admin navigation must omit booking and payment tabs');
            assert(await evaluate(`[...document.querySelectorAll('.overview-chart-card,.overview-metric,.overview-recent-card')].every(card => card.scrollWidth <= card.clientWidth+1)`),'Charts, metrics and recent records must fit their cards');
            if (width > 850 && height >= 560) {
              const fit = await evaluate(`(() => { const overview = document.querySelector('.admin-overview'); return { height:overview.clientHeight,scroll:overview.scrollHeight,footnote:document.querySelector('.overview-footnote').getBoundingClientRect().bottom,recent:[...document.querySelectorAll('.overview-recent-card')].map(card => ({bottom:card.getBoundingClientRect().bottom,listHeight:card.querySelector('.overview-recent-list').clientHeight})),charts:[...document.querySelectorAll('.overview-chart-card')].map(card => ({top:card.getBoundingClientRect().top,bottom:card.getBoundingClientRect().bottom,height:card.clientHeight,scroll:card.scrollHeight})) }; })()`);
              assert(fit.scroll <= fit.height+1 && fit.footnote <= height+1 && fit.charts.every(card => Math.abs(card.top-fit.charts[0].top) <= 1 && card.bottom <= height),`Desktop overview must fit entirely in the viewport with three charts in one row: ${JSON.stringify(fit)}`);
              assert(fit.charts.every(card => card.scroll <= card.height+1),`Collapsed charts must show all their contents without scrolling: ${JSON.stringify(fit)}`);
              assert(fit.recent.every(card => card.bottom <= height+1 && card.listHeight >= 40),`Recent record cards must remain on screen with useful scrollable lists: ${JSON.stringify(fit)}`);
            }
            if ([1440,390,320].includes(width) || height < 750 && width > 850) await screenshot(`admin-overview-${width}-${height}`);
            await evaluate(`document.querySelector('.overview-chart-data summary').scrollIntoView({block:'center'}); document.querySelector('.overview-chart-data summary').click()`); await wait(80);
            assert(await evaluate(`document.querySelectorAll('.overview-chart-data tbody tr').length === 6 && document.querySelector('.overview-chart-data').open`),'Exact chart values must be accessible on phones as well as desktops');
            await check(`admin overview chart values ${width}x${height}`); checks++;
            await evaluate(`document.querySelector('.overview-chart-data summary').click()`); await wait(50);
            const visibleUser = await evaluate(`Boolean(document.querySelector('.overview-account-record'))`);
            if (visibleUser) {
              await evaluate(`document.querySelector('.overview-account-record').scrollIntoView({block:'center'}); document.querySelector('.overview-account-record').click()`); await ready('.account-review');
              await check(`admin overview account details ${width}x${height}`); checks++;
              assert(await evaluate(`document.querySelector('.account-review').textContent.includes('Registered')`),'Recent registrations must open full account information');
              await evaluate(`document.querySelector('.account-details-close').click()`); await wait(100);
            }
            if (await evaluate(`Boolean(document.querySelector('.overview-property-record'))`)) {
              await evaluate(`document.querySelector('.overview-property-record').scrollIntoView({block:'center'}); document.querySelector('.overview-property-record').click()`); await ready('.admin-property-details');
              await check(`admin overview property details ${width}x${height}`); checks++;
              await evaluate(`document.querySelector('.admin-property-details-close').click()`); await wait(100);
            }
            await evaluate(`(() => { const select = document.querySelector('#overview-period'); select.value='7'; select.dispatchEvent(new Event('change',{bubbles:true})); })()`); await wait(80);
            assert(await evaluate(`document.querySelector('.overview-recent-card header p').textContent.includes('last 7 days') && document.querySelector('.overview-role-pie strong').textContent === '${tenantCount+ownerCount}'`),'Activity window changes must not change all-time account composition');
            await evaluate(`document.querySelector('.overview-review-owners').click()`); await ready('.users-toolbar');
            assert(await evaluate(`document.querySelector('.user-filters select').value === 'all' && document.querySelectorAll('.user-filters select')[1].value === 'pending'`),'Account review shortcut must include pending owners and managers');
            await send('Page.navigate',{url:origin+'/dashboard'}); await ready('.overview-role-pie');
            overviewMode = 'error';
            await send('Page.reload'); await ready('.overview-error');
            assert(await evaluate(`!document.querySelector('.overview-role-pie') && document.querySelector('.overview-metric strong').textContent === 'Ã¢â‚¬â€' && document.querySelector('.overview-error').textContent.includes('not zero')`),'Failed requests must show unavailable data rather than false zero totals');
            await check(`admin overview partial API failure ${width}x${height}`); checks++;
            overviewMode = 'normal'; await evaluate(`document.querySelector('.overview-error button').click()`); await ready('.overview-role-pie');
            assert(await evaluate(`!document.querySelector('.overview-error')`),'Retry must recover chart data');
            overviewMode = 'empty'; await send('Page.reload'); await ready('.overview-role-pie');
            assert(await evaluate(`document.querySelector('.overview-metric strong').textContent === '0' && document.querySelector('.admin-overview').textContent.includes('No registered accounts yet.') && document.querySelector('.admin-overview').textContent.includes('No property listings yet.')`),'Successful empty API responses must have honest zero counts and empty-state messages');
            if (width > 850 && height >= 560) { const emptyFit = await evaluate(`[...document.querySelectorAll('.overview-chart-card')].map(card => ({name:card.querySelector('h3').textContent,height:card.clientHeight,scroll:card.scrollHeight}))`); if (emptyFit.some(card => card.scroll > card.height+1)) await screenshot('overview-empty-overflow'); assert(emptyFit.every(card => card.scroll <= card.height+1),'Empty charts must also fit their compact cards: '+JSON.stringify(emptyFit)); }
            await check(`admin overview empty state ${width}x${height}`); checks++;
            if ([1440,390].includes(width)) await screenshot(`admin-overview-empty-${width}`);
            overviewMode = 'normal'; await send('Page.reload'); await ready('.overview-role-pie');
            for (const removed of ['bookings','payments']) { await send('Page.navigate',{url:origin+'/dashboard?tab='+removed}); await ready('.admin-overview'); assert(await evaluate(`document.querySelector('.admin-page-title').textContent.trim() === 'Overview' && !document.querySelector('.owner-bookings-card,.payment-records-card')`),'Removed admin tab URLs must fall back to Overview'); }
            await send('Page.navigate',{url:origin+'/dashboard'}); await ready('.overview-role-pie');
          }
          if (role === 'admin' && tab === 'properties') {
            if (width <= 700) {
              assert(await evaluate(`document.querySelector('.admin-property-toolbar .filter-mobile-bar').getBoundingClientRect().height <= 55 && document.querySelector('.admin-property-toolbar .filter-search-button').getBoundingClientRect().width >= 40`),'Mobile property toolbar must remain compact with a usable search icon');
              await evaluate(`document.querySelector('.admin-property-toolbar .filter-search-button').click()`); await ready('.filter-panel[role="dialog"]');
              assert(await evaluate(`document.activeElement.id === 'admin-properties-search'`),'Property search icon must focus the search field');
            } else {
              assert(await evaluate(`(() => { const fields = [...document.querySelectorAll('.admin-property-filter-layout > *')].map(el => el.getBoundingClientRect()); return fields.every(field => Math.abs(field.bottom-fields[0].bottom) < 2); })()`),'Desktop property search and filters must share one compact row');
            }
            await evaluate(`(() => { const input = document.querySelector('#admin-properties-search'); input.value='BOARDING HOUSE 2'; input.dispatchEvent(new Event('input',{bubbles:true})); })()`); await wait(80);
            assert(await evaluate(`document.querySelectorAll('.admin-property-card').length === 1 && document.querySelector('.admin-property-results').textContent.includes('1 of 18')`),'Property search must filter records case-insensitively');
            await evaluate(`document.querySelector('.admin-property-search-clear').click()`); await wait(50);
            await evaluate(`(() => { const status = document.querySelector('#admin-properties-status'); status.value='pending'; status.dispatchEvent(new Event('change',{bubbles:true})); const location = document.querySelector('#admin-properties-barangay'); location.value='estancia'; location.dispatchEvent(new Event('change',{bubbles:true})); })()`); await wait(80);
            assert(await evaluate(`document.querySelectorAll('.admin-property-card').length === 6 && [...document.querySelectorAll('.admin-property-card .badge')].every(badge => badge.textContent === 'Pending review')`),'Status and barangay filters must combine');
            await evaluate(`(() => { const input = document.querySelector('#admin-properties-search'); input.value='no matching property'; input.dispatchEvent(new Event('input',{bubbles:true})); })()`); await wait(80);
            if (width <= 700) { await evaluate(`document.querySelector('.filter-show-results').click()`); await wait(80); }
            assert(await evaluate(`!document.querySelector('.admin-property-card') && document.querySelector('.admin-property-empty').textContent.includes('No properties match')`),'Unmatched property filters must show a resettable empty state');
            await check(`admin property filtered empty state ${width}x${height}`); checks++;
            await evaluate(`document.querySelector('.admin-property-empty button').click()`); await wait(80);
            assert.equal(propertyWrites.length,0,'Search and filtering must never write to the database');
            if ([1440,390,320].includes(width)) await screenshot(`admin-property-filters-${width}`);
            assert(await evaluate(`document.querySelectorAll('.admin-property-card').length === 18 && document.querySelector('.admin-properties-grid').scrollHeight > document.querySelector('.admin-properties-grid').clientHeight`),'All property records must be reachable through internal scrolling');
            assert(await evaluate(`document.querySelectorAll('.admin-property-card .admin-property-approve').length === 6 && document.querySelectorAll('.admin-property-card .admin-property-reject').length === 6`),'Only pending listings need review buttons');
            assert(await evaluate(`[...document.querySelectorAll('.admin-property-card')].every(card => card.scrollWidth <= card.clientWidth + 1)`),'Property cards must not overflow horizontally');
            await evaluate(`document.querySelector('.admin-property-card').focus()`);
            await send('Input.dispatchKeyEvent',{ type:'keyDown',key:'Enter',code:'Enter' }); await ready('.admin-property-details');
            await check(`admin property details ${width}x${height}`); checks++;
            assert(await evaluate(`document.activeElement?.classList.contains('admin-property-details-close') && document.querySelector('.app-shell').inert`),'Property details must take focus and make the background inert');
            assert(await evaluate(`(() => { const modal = document.querySelector('.admin-property-details'); const body = modal.querySelector('.admin-property-details-body'); const footer = modal.querySelector('.admin-property-details-footer'); const image = modal.querySelector('.admin-property-main-photo img'); return body.scrollHeight > body.clientHeight && modal.scrollHeight <= modal.clientHeight + 1 && footer.getBoundingClientRect().bottom <= modal.getBoundingClientRect().bottom + 1 && image.getBoundingClientRect().height <= 160 && modal.textContent.includes('alex.owner.with.a.long.email.address@example.com'); })()`),'Full details must retain the complete email, bounded photos and fixed footer while only the body scrolls');
            if ([1440,390,320].includes(width)) await screenshot(`admin-property-details-${width}`);
            await evaluate(`document.querySelector('.admin-property-photo-open').scrollIntoView({block:'center'}); document.querySelector('.admin-property-photo-open').click()`); await ready('.account-document-viewer');
            await check(`admin property full-size photo ${width}x${height}`); checks++;
            assert(await evaluate(`document.querySelector('.admin-property-details').inert`),'Property details must become inert behind the full-size photo');
            await send('Input.dispatchKeyEvent',{ type:'keyDown',key:'Escape',code:'Escape' }); await wait(80);
            assert(await evaluate(`!document.querySelector('.account-document-viewer') && document.querySelector('.admin-property-details')`),'Escape should close only the photo preview');
            await evaluate(`document.querySelector('.admin-property-details-close').click()`); await wait(80);
            assert(await evaluate(`document.activeElement?.classList.contains('admin-property-card')`),'Closing details must restore the originating record focus');
            await evaluate(`document.querySelector('.admin-property-card .admin-property-approve').click()`); await ready('.admin-property-action-dialog');
            assert(await evaluate(`!document.querySelector('.admin-property-details') && document.querySelector('#admin-property-action-title').textContent.includes('Approve')`),'Approve must open its own confirmation, not property details');
            assert.equal(propertyWrites.length,0,'Opening a confirmation must never change a property');
            await evaluate(`document.querySelector('.admin-property-action-cancel').click()`); await wait(80);
            await evaluate(`document.querySelector('.admin-property-card .admin-property-more').click()`); await ready('.admin-property-menu');
            await check(`admin property menu ${width}x${height}`); checks++;
            await send('Input.dispatchKeyEvent',{ type:'keyDown',key:'ArrowDown',code:'ArrowDown' }); await wait(30);
            assert(await evaluate(`document.activeElement?.classList.contains('admin-property-delete')`),'Property actions must support keyboard navigation');
            await evaluate(`document.querySelector('.admin-property-delete').click()`); await ready('.admin-property-blocked');
            await check(`admin property blocked deletion ${width}x${height}`); checks++;
            assert(await evaluate(`document.querySelector('#admin-property-action-title').textContent.includes('Cannot Delete') && document.querySelector('.admin-property-linked-records').textContent.includes('Rooms: 2') && !document.querySelector('.admin-property-action-confirm') && document.querySelector('.admin-property-deactivate-instead')`),'Linked properties must show actual counts and a deactivation alternative, never a delete confirmation');
            assert.equal(propertyWrites.length,0,'Deletion preflight must stay read-only');
            if ([1440,390].includes(width)) await screenshot(`admin-property-delete-blocked-${width}`);
            await evaluate(`document.querySelector('.admin-property-deactivate-instead').click()`); await ready('.admin-property-action-confirm');
            assert(await evaluate(`document.querySelector('#admin-property-action-title').textContent.includes('Deactivate') && document.querySelector('.admin-property-action-dialog').textContent.includes('preserved')`),'Deactivation must be explained and separately confirmed');
            await evaluate(`document.querySelector('.admin-property-action-confirm').click()`); await wait(150);
            assert.deepEqual(propertyWrites,[{ id:1,method:'POST',body:{status:'suspended',expectedStatus:'pending',confirmChange:true} }]);
            assert(await evaluate(`document.querySelector('.admin-property-card .badge').textContent === 'Inactive' && document.querySelectorAll('.admin-property-card').length === 18`),'Deactivation must preserve the card and related records');
            await evaluate(`document.querySelector('.admin-property-card .admin-property-more').click()`); await ready('.admin-property-menu');
            assert(await evaluate(`document.querySelector('.admin-property-toggle-status').textContent.includes('Activate')`),'Inactive properties must be reactivatable');
            await evaluate(`document.querySelector('.admin-property-toggle-status').click()`); await ready('.admin-property-action-dialog');
            await evaluate(`document.querySelector('.admin-property-action-cancel').click()`); await wait(80);
            await evaluate(`document.querySelectorAll('.admin-property-card')[1].querySelector('.admin-property-more').scrollIntoView({block:'nearest'})`); await wait(80);
            await evaluate(`document.querySelectorAll('.admin-property-card')[1].querySelector('.admin-property-more').click()`); await ready('.admin-property-menu');
            await evaluate(`document.querySelector('.admin-property-delete').click()`); await ready('.admin-property-delete-ack');
            await check(`admin unlinked-property deletion ${width}x${height}`); checks++;
            assert(await evaluate(`document.querySelector('.admin-property-action-confirm').disabled && getComputedStyle(document.querySelector('.admin-property-action-confirm')).backgroundColor === 'rgb(232, 236, 234)'`),'Permanent delete must start disabled and gray');
            await evaluate(`document.querySelector('.admin-property-delete-ack input').click()`); await wait(250);
            const deleteButton = await evaluate(`(() => { const button = document.querySelector('.admin-property-action-confirm'); return { disabled:button.disabled,color:getComputedStyle(button).backgroundColor }; })()`);
            assert(!deleteButton.disabled && deleteButton.color === 'rgb(183, 53, 63)',`Only explicit acknowledgment should enable the red delete button: ${JSON.stringify(deleteButton)}`);
            await evaluate(`document.querySelector('.admin-property-action-cancel').click()`); await wait(100);
            assert.equal(propertyWrites.length,1,'Canceling permanent deletion must not send a DELETE');
          }
          if (role === 'admin' && tab === 'users') {
            if(process.argv.includes('--public-references-only')){
              for(const index of [0,1]){
                const selector=width<=850?'.users-mobile-identity':'.users-desktop-table tbody tr';
                await evaluate(`document.querySelectorAll('${selector}')[${index}].click()`);
                await ready('.account-review .eyebrow');
                assert(await evaluate(`/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i.test(document.querySelector('.account-review .eyebrow').textContent)&&!document.querySelector('.account-review .eyebrow').textContent.includes('Account #')`));
                assert(await evaluate(`(()=>{const ref=document.querySelector('.account-review .eyebrow span'),identity=document.querySelector('.account-details-identity');return ref.getBoundingClientRect().right<=identity.getBoundingClientRect().right+1&&ref.scrollWidth<=ref.clientWidth+1;})()`),'The complete account reference fits its identity column');
                await check(`account public reference ${index} ${width}x${height}`);checks++;
                if([390,320].includes(width))await screenshot(`account-public-reference-${index}-${width}`);
                await evaluate(`document.querySelector('.account-details-close').click()`);
                await ready('body:not(:has(.account-review))');
              }
              continue;
            }
            if ([844,1440,390,320].includes(width)) await screenshot(`admin-users-initial-${width}`);
            const shape = await evaluate(`(() => { const records = document.querySelector('.users-records'); const main = document.querySelector('.main-content'); const search = document.querySelector('#users-search').getBoundingClientRect(); return { height:records.clientHeight,mainHeight:main.clientHeight,mainScroll:main.scrollHeight,mobile:document.querySelector('.users-mobile-list').getClientRects().length > 0,search:{ width:search.width,top:search.top,bottom:search.bottom }, sections:[...document.querySelector('.users-records-card').children].map(el => ({ name:el.className,height:el.getBoundingClientRect().height })) }; })()`);
            assert(shape.height >= 75, `Users need a useful record area at ${width}x${height}: ${JSON.stringify(shape)}`);
            assert(shape.mainScroll <= shape.mainHeight + 1, 'Users must scroll records rather than the dashboard page');
            assert.equal(shape.mobile,width <= 850,'Users must switch from table to cards on narrow screens');
            if (width <= 700) {
              assert.equal(shape.search.width,0,'Mobile user search must be collapsed until the search icon is pressed');
              assert(await evaluate(`(() => { const icon = document.querySelector('.users-toolbar .filter-search-button'); const toolbar = document.querySelector('.users-toolbar'); return icon.getBoundingClientRect().width >= 40 && toolbar.getBoundingClientRect().height <= 70 && document.querySelector('.users-records-card > .card-heading').getBoundingClientRect().height <= 30; })()`),'Mobile Users must have a compact, accessible search icon and a small card title');
            } else assert(shape.search.width > 100 && shape.search.top >= 0 && shape.search.bottom <= height,'Desktop user search must remain visible');
            const openUserSearch = async () => {
              if (width > 700) return;
              await evaluate(`document.querySelector('.users-toolbar .filter-search-button').click()`); await ready('.users-toolbar .filter-panel[role="dialog"]');
              assert(await evaluate(`document.activeElement?.id === 'users-search'`),'The search icon must focus the user search field');
              await check(`admin on-demand search ${width}x${height}`);
            };
            const closeUserSearch = async () => {
              if (width > 700) return;
              await evaluate(`document.querySelector('.users-toolbar .filter-show-results').click()`); await wait(80);
              assert(await evaluate(`document.querySelector('#users-search').getBoundingClientRect().width === 0`),'The search field must collapse after showing results');
            };
            const typeSearch = async value => { await openUserSearch(); await evaluate(`(() => { const input = document.querySelector('#users-search'); input.value = ${JSON.stringify(value)}; input.dispatchEvent(new Event('input',{ bubbles:true })); })()`); await wait(100); await closeUserSearch(); };
            assert(await evaluate(`!document.querySelector('.users-show-all')`),'The Show all accounts button must not be present');
            assert(await evaluate(`!document.querySelector('.user-pagination,.users-view-details')`),'Users must not show pagination or View details buttons');
            assert.equal(await evaluate(`document.querySelectorAll('${width <= 850 ? '.users-mobile-card' : '.users-desktop-table tbody tr'}').length`),accounts.length,'Every filtered user must be rendered in the scrollable record card');
            assert(await evaluate(`(() => { const rows = [...document.querySelectorAll('${width <= 850 ? '.users-mobile-card' : '.users-desktop-table tbody tr'}')]; const pending = ${JSON.stringify(accounts.map(account => account.role === 'owner' && account.owner_verification_status === 'pending'))}; return rows.every((row,index) => Boolean(row.querySelector('.users-approve')) === pending[index] && Boolean(row.querySelector('.users-reject')) === pending[index] && Boolean(row.querySelector('.users-more-toggle'))); })()`),'Approve and Reject must appear only for pending owners; approved/rejected accounts must retain their triple-dot actions');
            const accountCheckboxes = width <= 850 ? '.users-mobile-card input[type="checkbox"]' : '.users-desktop-table tbody input[type="checkbox"]';
            assert.equal(await evaluate(`document.querySelectorAll('${accountCheckboxes}').length`),accounts.length,'Every account, regardless of role, must have a checkbox');
            assert(await evaluate(`document.querySelector('${accountCheckboxes}').disabled`),'The signed-in account must be protected from selection');
            const initialRecords = await evaluate(`(() => { const records = document.querySelector('.users-records'); return { height:records.clientHeight,scroll:records.scrollHeight,toolbarTop:document.querySelector('.users-toolbar').getBoundingClientRect().top }; })()`);
            assert(initialRecords.scroll > initialRecords.height,'Long user lists must have their own scrollbar');
            await evaluate(`document.querySelector('.users-records').scrollTop = 300`); await wait(80);
            const scrolledRecords = await evaluate(`(() => { const records = document.querySelector('.users-records'); const header = document.querySelector(innerWidth <= 850 ? '.users-mobile-selection' : '.users-desktop-table th'); return { scroll:records.scrollTop,toolbarTop:document.querySelector('.users-toolbar').getBoundingClientRect().top,top:records.getBoundingClientRect().top,headerTop:header.getBoundingClientRect().top }; })()`);
            assert(scrolledRecords.scroll > 0 && scrolledRecords.toolbarTop === initialRecords.toolbarTop,'Only the user records should scroll, not the search/filter toolbar');
            assert(Math.abs(scrolledRecords.top-scrolledRecords.headerTop) <= 2,'Record selection or column headers must stay visible while scrolling');
            await evaluate(`document.querySelector('.users-records').scrollTop = 0`); await wait(50);
            await typeSearch('  MARIA  ');
            assert(await evaluate(`document.querySelector('.users-results-summary').textContent.includes('1 of ${accounts.length}')`),'Searching a name must narrow the entire record list');
            await check(`admin name search ${width}x${height}`); checks++;
            await typeSearch('  SANTOS@EXAMPLE.COM  ');
            assert(await evaluate(`document.querySelector('.users-results-summary').textContent.includes('1 of ${accounts.length}')`),'User search must match emails case-insensitively');
            await typeSearch('no-such-user');
            assert(await evaluate(`document.querySelector('.users-records').textContent.includes('No users match your search or filters.') && document.querySelector('.users-results-summary').textContent.includes('0 of ${accounts.length}')`),'Unmatched search must display a clear empty state');
            await check(`admin empty search ${width}x${height}`); checks++;
            await openUserSearch(); await evaluate(`document.querySelector('.users-search-clear').click()`); await wait(80); await closeUserSearch();
            assert(await evaluate(`document.querySelector('.users-results-summary').textContent.includes('${accounts.length} of ${accounts.length}')`),'Clear search must restore all accounts');
            if (width <= 850) await evaluate(`document.querySelector('.users-mobile-identity').click()`);
            else await evaluate(`(() => { const row = document.querySelector('.users-desktop-table tbody tr'); row.focus(); row.dispatchEvent(new KeyboardEvent('keydown',{ key:'Enter',bubbles:true })); })()`);
            await ready('.account-review');
            await check(`admin user details ${width}x${height}`); checks++;
            assert(await evaluate(`document.querySelector('.account-review').textContent.includes('maria.santos@example.com')`),'User details must remain accessible');
            assert(await evaluate(`document.querySelector('.account-review').getAttribute('role') === 'dialog' && document.querySelector('.app-shell').hasAttribute('inert') && document.activeElement.classList.contains('account-details-close') && document.querySelector('.account-documents-not-required') && !document.querySelector('.account-review .review-actions')`),'Tenant details must be an accessible read-only dialog with no owner-review actions');
            await evaluate(`document.querySelector('.account-details-close').click()`); await wait(80);
            const openOwnerDetails = async index => {
              const selector = width <= 850 ? '.users-mobile-identity' : '.users-desktop-table tbody tr';
              await evaluate(`document.querySelectorAll('${selector}')[${index}].scrollIntoView({ block:'nearest' })`); await wait(80);
              await evaluate(`document.querySelectorAll('${selector}')[${index}].click()`); await ready('.account-review');
            };
            await openOwnerDetails(1);
            await check(`admin full owner details ${width}x${height}`); checks++;
            assert(await evaluate(`(() => { const card = document.querySelector('.account-review'); const body = card.querySelector('.account-details-body'); const images = [...card.querySelectorAll('.account-document-image img')]; const rect = body.getBoundingClientRect(); const footer = card.querySelector('.account-details-footer').getBoundingClientRect(); return card.textContent.includes('alex.owner.with.a.long.email.address@example.com') && card.textContent.includes('09171234567') && card.querySelectorAll('.account-document-tile').length === 6 && images.every(image => image.getBoundingClientRect().height <= 125 && getComputedStyle(image).objectFit === 'contain') && body.clientHeight >= 75 && body.scrollHeight > body.clientHeight && rect.bottom <= footer.top+1 && card.querySelectorAll('.review-actions button').length === 2; })()`),'Owner details must show full contact data, bounded images, deduplicated uploads, and pending-only review actions');
            const detailsPositions = await evaluate(`(() => { const card = document.querySelector('.account-review'); return { header:card.querySelector('.account-details-header').getBoundingClientRect().top,footer:card.querySelector('.account-details-footer').getBoundingClientRect().top }; })()`);
            await evaluate(`document.querySelector('.account-details-body').scrollTop = 450`); await wait(100);
            assert(await evaluate(`(() => { const card = document.querySelector('.account-review'); return card.querySelector('.account-details-body').scrollTop > 0 && card.querySelector('.account-details-header').getBoundingClientRect().top === ${detailsPositions.header} && card.querySelector('.account-details-footer').getBoundingClientRect().top === ${detailsPositions.footer}; })()`),'Scrolling account content must keep the header, close button, and decision buttons in place');
            if ([1440,390,320].includes(width)) await screenshot(`admin-account-details-${width}`);
            await evaluate(`document.querySelector('.account-document-open').scrollIntoView({ block:'nearest' }); document.querySelector('.account-document-open').click()`); await ready('.account-document-viewer');
            await check(`admin document preview ${width}x${height}`); checks++;
            assert(await evaluate(`document.querySelector('.account-review').hasAttribute('inert') && document.querySelector('#account-document-title').textContent === 'Government-issued ID' && document.activeElement.classList.contains('document-close') && !document.querySelector('.account-document-stage [role="alert"]')`),'Opening a document must show a named full-size preview and keep focus within the viewer');
            if ([1440,390].includes(width)) await screenshot(`admin-account-document-preview-${width}`);
            await send('Input.dispatchKeyEvent',{ type:'keyDown',key:'Escape',code:'Escape' }); await wait(100);
            assert(await evaluate(`!document.querySelector('.account-document-viewer') && document.querySelector('.account-review') && document.activeElement.classList.contains('account-document-open')`),'Escape must close only the document preview and restore focus to its thumbnail');
            await evaluate(`document.querySelector('.account-review .primary').click()`); await ready('.action-confirmation[open]');
            assert(await evaluate(`!document.querySelector('.account-review') && document.querySelector('.action-confirmation .action-confirm').textContent.includes('Confirm approval')`),'Approving from full details must still require confirmation');
            await evaluate(`document.querySelector('.action-confirmation .action-cancel').click()`); await wait(100);
            await openOwnerDetails(4);
            assert(await evaluate(`!document.querySelector('.account-review .review-actions') && document.querySelector('.account-details-badges').textContent.includes('Approved')`),'Approved owner details must not offer another review');
            await send('Input.dispatchKeyEvent',{ type:'keyDown',key:'Escape',code:'Escape' }); await wait(100);
            await openOwnerDetails(7);
            assert(await evaluate(`document.querySelectorAll('.account-document-empty').length === 2 && document.querySelector('.account-review').textContent.includes('No government ID uploaded.') && !document.querySelector('.account-review .review-actions')`),'Missing uploads must have compact placeholders and rejected owners must remain read-only');
            await evaluate(`document.querySelector('.account-details-header [aria-label="Close user details"]').click()`); await wait(100);
            await evaluate(`document.querySelector('.users-records').scrollTop = 0`); await wait(80);
            const selection = width <= 850 ? '.users-mobile-selection input' : '.users-desktop-table thead input';
            await evaluate(`document.querySelector('${selection}').click()`); await ready('.users-bulk-review');
            assert(await evaluate(`document.querySelector('.users-bulk-review').textContent.includes('(${accounts.filter(account => account.role === 'owner' && account.owner_verification_status === 'pending').length})')`),'Bulk review must include only pending owners within the mixed-status selection');
            assert(await evaluate(`document.querySelector('.users-delete-selected').textContent.includes('(${accounts.length-1})')`),'Bulk deletion must include all matching accounts except the signed-in admin');
            await evaluate(`document.querySelector('.users-bulk-review').click()`); await ready('.user-action-menu');
            await check(`admin owner review menu ${width}x${height}`); checks++;
            if ([1440,390].includes(width)) await screenshot(`admin-owner-review-menu-${width}`);
            await evaluate(`document.querySelector('.user-menu-approve').click()`); await ready('.action-confirmation[open]');
            await check(`admin bulk owner confirmation ${width}x${height}`); checks++;
            assert(await evaluate(`document.querySelector('.action-confirmation .action-records').children.length === ${accounts.filter(account => account.role === 'owner' && account.owner_verification_status === 'pending').length} && document.querySelector('.action-confirmation[open]').textContent.includes('This changes owner verification only.')`),'Bulk approval must explain its exact pending accounts and limited scope');
            if ([1440,390].includes(width)) await screenshot(`admin-owner-review-confirmation-${width}`);
            await send('Input.dispatchKeyEvent',{ type:'keyDown',key:'Escape',code:'Escape' }); await wait(80);
            assert(await evaluate(`!document.querySelector('.action-confirmation[open]')`),'Escape must cancel the owner review without changing accounts');
            const reviewButton = width <= 850 ? '.users-mobile-actions .users-reject' : '.users-desktop-table .users-reject';
            await evaluate(`document.querySelector('${reviewButton}').scrollIntoView({ block:'nearest' })`); await wait(100);
            // Inspect the direct row action before clicking; review still requires confirmation.
            const menuDom = await send('DOM.getDocument');
            const rejectNode = await send('DOM.querySelector',{ nodeId:menuDom.root.nodeId,selector:reviewButton });
            await send('CSS.forcePseudoState',{ nodeId:rejectNode.nodeId,forcedPseudoClasses:['hover'] }); await wait(250);
            assert(await evaluate(`getComputedStyle(document.querySelector('${reviewButton}')).backgroundColor === 'rgb(182, 49, 59)' && getComputedStyle(document.querySelector('${reviewButton}')).color === 'rgb(255, 255, 255)'`),'Reject must show a red background with white text on hover');
            if ([1440,390].includes(width)) await screenshot(`admin-reject-hover-${width}`);
            await send('CSS.forcePseudoState',{ nodeId:rejectNode.nodeId,forcedPseudoClasses:['hover','active'] }); await wait(100);
            assert(await evaluate(`getComputedStyle(document.querySelector('${reviewButton}')).backgroundColor === 'rgb(182, 49, 59)'`),'Reject must stay red while pressed');
            await send('CSS.forcePseudoState',{ nodeId:rejectNode.nodeId,forcedPseudoClasses:[] });
            await evaluate(`document.querySelector('${reviewButton}').click()`); await ready('.action-confirmation[open]');
            await check(`admin single owner rejection ${width}x${height}`); checks++;
            assert(await evaluate(`document.querySelector('.action-confirmation .action-records').children.length === 1 && document.querySelector('.action-confirmation .action-confirm').textContent.includes('Confirm rejection')`),'Row review must target exactly that owner');
            assert(await evaluate(`getComputedStyle(document.querySelector('.action-confirmation.is-discard .action-confirm')).backgroundColor === 'rgb(181, 53, 67)'`),'The rejection confirmation must have a red action button');
            await evaluate(`document.querySelector('.action-confirmation .action-cancel').click()`); await wait(80);
            await evaluate(`document.querySelector('.users-delete-selected').click()`); await ready('.user-delete-confirmation');
            await check(`admin bulk deletion confirmation ${width}x${height}`); checks++;
            assert(await evaluate(`document.querySelector('.user-delete-confirmation .owner-review-accounts').children.length === ${accounts.length-1} && document.querySelector('.user-delete-confirm').disabled && document.querySelector('.user-delete-confirmation').textContent.includes('none will be deleted')`),'Bulk deletion must list every target, explain dependency protection, and require acknowledgment');
            assert(await evaluate(`getComputedStyle(document.querySelector('.user-delete-confirm')).backgroundColor === 'rgb(227, 231, 232)'`),'Permanent deletion must be gray before acknowledgment');
            await evaluate(`document.querySelector('.user-delete-acknowledgment input').click()`); await wait(80);
            assert(await evaluate(`!document.querySelector('.user-delete-confirm').disabled && document.querySelector('.app-shell').hasAttribute('inert')`),'Acknowledgment enables confirmation while background controls are inert');
            await wait(250); // Allow the gray-to-red button transition to finish.
            assert(await evaluate(`getComputedStyle(document.querySelector('.user-delete-confirm')).backgroundColor === 'rgb(173, 50, 60)'`),'Permanent deletion must have a distinct red destructive-action style');
            if ([1440,390].includes(width)) await screenshot(`admin-user-delete-confirmation-${width}`);
            await evaluate(`document.querySelector('.user-delete-x').click()`); await wait(80);
            await evaluate(`document.querySelector('${selection}').click(); document.querySelector('.users-records').scrollTop = 0`); await wait(80);
            const moreButton = width <= 850 ? '.users-mobile-actions .users-more-toggle' : '.users-desktop-table .users-more-toggle';
            await evaluate(`document.querySelectorAll('${moreButton}')[1].scrollIntoView({ block:'nearest' })`); await wait(100);
            await evaluate(`document.querySelectorAll('${moreButton}')[1].click()`); await ready('.user-menu-delete');
            await check(`admin account actions menu ${width}x${height}`); checks++;
            assert(await evaluate(`document.querySelector('.user-action-menu').textContent.includes('Deactivate account') && document.querySelector('.user-menu-delete').textContent.includes('Delete account')`),'The triple-dot menu must contain activation and deletion actions');
            await evaluate(`document.querySelector('.user-menu-delete').click()`); await ready('.user-delete-confirmation');
            await check(`admin single deletion confirmation ${width}x${height}`); checks++;
            assert(await evaluate(`document.querySelector('.user-delete-confirmation .owner-review-accounts').children.length === 1 && document.querySelector('.user-delete-confirmation').textContent.includes('alex.owner.with.a.long.email.address@example.com') && document.querySelector('.user-delete-confirm').disabled`),'Single deletion must show the exact target and reset acknowledgment');
            await send('Input.dispatchKeyEvent',{ type:'keyDown',key:'Escape',code:'Escape' }); await wait(80);
            assert(await evaluate(`!document.querySelector('.user-delete-confirmation') && document.querySelectorAll('${width <= 850 ? '.users-mobile-card' : '.users-desktop-table tbody tr'}').length === ${accounts.length}`),'Canceling deletion must leave all accounts intact');
            userDeletionBlockedMode = true;
            await evaluate(`document.querySelectorAll('${moreButton}')[1].scrollIntoView({ block:'nearest' })`); await wait(100);
            await evaluate(`document.querySelectorAll('${moreButton}')[1].click()`); await ready('.user-menu-delete');
            await evaluate(`document.querySelector('.user-menu-delete').click()`); await ready('.user-manage-blocked');
            await check(`admin blocked Manage Account ${width}x${height}`); checks++;
            assert(await evaluate(`document.querySelector('#user-delete-title').textContent === 'Manage Account' && document.querySelector('.user-delete-warning').textContent.includes('Action Blocked') && document.querySelector('.user-manage-summary').textContent.includes('alex.owner.with.a.long.email.address@example.com') && document.querySelector('.user-manage-links').textContent.includes('3 linked records') && document.querySelector('.user-manage-links').textContent.includes('12 linked records') && document.querySelector('.user-manage-links').textContent.includes('4 linked records')`),'Delete in the triple-dot menu must immediately show the blocked account and actual dependency counts');
            assert(await evaluate(`!document.querySelector('.user-delete-confirm,.user-delete-acknowledgment') && document.querySelector('.user-deactivate-confirm').textContent.includes('Proceed with Deactivation')`),'A blocked account must offer deactivation instead of permanent deletion');
            assert.equal(userAccountWrites.length,0,'Opening the Manage Account card must not modify an account');
            if ([1440,390,320].includes(width)) await screenshot(`admin-manage-account-blocked-${width}`);
            await evaluate(`document.querySelector('.user-deactivate-confirm').click()`); await ready('.user-deactivation-success');
            await check(`admin deactivation result ${width}x${height}`); checks++;
            assert.deepEqual(userAccountWrites,[{ id:2,body:{ isActive:false } }],'The fallback must deactivate only the displayed account, without changing its role or deleting it');
            assert(await evaluate(`document.querySelector('.user-deactivation-success').textContent.includes('preserved') && document.querySelector('.user-deactivate-confirm').disabled && document.querySelector('.user-deactivate-confirm').textContent.includes('already inactive')`),'Deactivation must confirm success and prevent repeated toggling');
            await evaluate(`document.querySelector('.user-delete-x').click()`); await wait(80); userDeletionBlockedMode = false;
            assert.equal(await evaluate(`document.querySelectorAll('${width <= 850 ? '.users-mobile-card' : '.users-desktop-table tbody tr'}').length`),accounts.length,'Deactivation must preserve the account record');
            await evaluate(`document.querySelector('.users-records').scrollTop = 0`); await wait(80);
            if ([1440,390,320].includes(width)) await screenshot(`admin-users-${width}`);
            if ([1440,390,320].includes(width)) {
              assert(await evaluate(`!document.querySelector('.users-nav-badge')`),'Existing accounts and account-status actions must not create new-registration notifications');
              extraMockUsers = [{ ...accounts[0],id:32,full_name:'New Tenant',email:'new.tenant@example.com' },{ ...accounts[1],id:33,full_name:'New Owner',email:'new.owner@example.com' }];
              await wait(5200); await ready('.users-nav-badge');
              if (width <= 850) { await evaluate(`document.querySelector('.mobile-navigation-toggle').click()`); await wait(100); }
              await check(`admin new-user badge ${width}x${height}`); checks++;
              assert(await evaluate(`(() => { const badge = document.querySelector('.users-nav-badge'); const rect = badge.getBoundingClientRect(); const button = badge.closest('button').getBoundingClientRect(); return badge.textContent.trim() === '2' && badge.getAttribute('aria-label') === '2 new users' && rect.width >= 22 && rect.left > button.left+button.width/2 && button.right-rect.right <= 24 && rect.right <= button.right; })()`),'Each new registration must increment an accessible badge aligned to the right of Users');
              await screenshot(`admin-new-users-badge-${width}`);
              await evaluate(`document.querySelector('.users-nav-badge').closest('button').click()`); await wait(150);
              assert(await evaluate(`!document.querySelector('.users-nav-badge')`),'Opening Users must mark registrations as seen and clear the badge');
              extraMockUsers = [];
            }
          }
          if (tab === 'visits' && role === 'owner') {
            const initial = await evaluate(`(() => {
              const table = document.querySelector('.visit-requests-table');
              const main = document.querySelector('.main-content');
              return { height: table.clientHeight, scrollHeight: table.scrollHeight, mainHeight: main.clientHeight, mainScrollHeight: main.scrollHeight,
                headerTop: document.querySelector('.dashboard-page-header').getBoundingClientRect().top, controlsTop: document.querySelector('.visit-record-controls').getBoundingClientRect().top };
            })()`);
            assert(initial.height >= 75 && initial.scrollHeight > initial.height, `Visit records must have their own useful scroll area at ${width}x${height}: ${JSON.stringify(initial)}`);
            assert(initial.mainScrollHeight <= initial.mainHeight + 1, 'Visit records must not scroll the main page');
            await evaluate(`document.querySelector('.visit-requests-table').scrollTop = 180`);
            await wait(50);
            const scrolled = await evaluate(`(() => {
              const table = document.querySelector('.visit-requests-table');
              return { top: table.getBoundingClientRect().top, scrollTop: table.scrollTop, headTop: (innerWidth <= 700 ? table.querySelector('.visit-mobile-selection') : table.querySelector('th')).getBoundingClientRect().top,
                headerTop: document.querySelector('.dashboard-page-header').getBoundingClientRect().top, controlsTop: document.querySelector('.visit-record-controls').getBoundingClientRect().top };
            })()`);
            assert(scrolled.scrollTop > 0, 'Visit records did not scroll');
            assert(Math.abs(scrolled.top - scrolled.headTop) <= 2, 'Visit column headers must remain visible while scrolling');
            assert(scrolled.headerTop === initial.headerTop && scrolled.controlsTop === initial.controlsTop, 'Scrolling records moved the page controls');
            if (width <= 700) {
              assert(await evaluate(`document.querySelector('.visit-requests-table').scrollWidth <= document.querySelector('.visit-requests-table').clientWidth + 1`), 'Mobile visits must not require horizontal scrolling');
              await evaluate(`document.querySelector('.filter-summary').click()`);
              await ready('.filter-panel[role="dialog"]');
              await evaluate(`(() => { const field = document.querySelector('.visit-filter-bar select:nth-of-type(1)'); const status = document.querySelectorAll('.visit-filter-bar select')[1]; status.value = 'pending'; status.dispatchEvent(new Event('change', { bubbles: true })); })()`);
              await wait(100);
              assert.equal(await evaluate(`document.querySelectorAll('.visit-mobile-card').length`), 4, 'Visit status filter must update mobile cards');
              await evaluate(`document.querySelector('.filter-reset').click(); document.querySelector('.filter-show-results').click()`);
              await wait(100);
              assert.equal(await evaluate(`document.querySelectorAll('.visit-mobile-card').length`), 12, 'Reset must restore visit cards');
            }
            if ([1440, 390].includes(width)) await screenshot(`visit-records-scroll-${width}`);
            await evaluate(`document.querySelector('.visit-requests-table').scrollTop = 0; (innerWidth <= 700 ? document.querySelector('.visit-mobile-selection input') : document.querySelector('.visit-requests-table thead input')).click()`);
            await wait(100);
            await check(`selected visit bulk controls ${width}`);
            const actions = await evaluate(`(() => { const approve = document.querySelector('.visit-bulk-actions .visit-bulk-approve:not(.visit-bulk-delete)'); const remove = document.querySelector('.visit-bulk-delete'); return { enabled: !remove.disabled, approveLeft: approve.getBoundingClientRect().left, deleteLeft: remove.getBoundingClientRect().left, approveTop: approve.getBoundingClientRect().top, deleteTop: remove.getBoundingClientRect().top }; })()`);
            assert(actions.enabled && actions.deleteLeft > actions.approveLeft && Math.abs(actions.approveTop - actions.deleteTop) <= 1, `Delete Selected must sit beside Approve Selected at ${width}`);
            if (width === 390) await screenshot('mobile-visit-bulk-actions');
            await evaluate(`document.querySelector('.visit-bulk-delete').click()`);
            await ready('.delete-visit-confirmation');
            await check(`visit deletion confirmation ${width}`);
            assert(await evaluate(`document.querySelector('#delete-visit-title').textContent.includes('8 visit requests')`), 'Confirmation must reflect the eligible selected request count');
            await evaluate(`document.querySelector('.delete-visit-confirmation .modal-actions button').click(); (innerWidth <= 700 ? document.querySelector('.visit-mobile-selection input') : document.querySelector('.visit-requests-table thead input')).click()`);
            await wait(100);
          }
          if (tab === 'visits' && role === 'tenant') {
            await ready('.tenant-visits-card');
            if (width > 700) {
              const filters = await evaluate(`(() => { const toolbar = document.querySelector('.tenant-visits-card .visit-record-controls').getBoundingClientRect(); const fields = [...document.querySelectorAll('.tenant-visits-card .visit-filter-bar input, .tenant-visits-card .visit-filter-bar select')].map(field => { const rect = field.getBoundingClientRect(); return { left: rect.left, right: rect.right, top: rect.top, height: rect.height, type: field.type }; }); return { left: toolbar.left, right: toolbar.right, fields }; })()`);
              assert.equal(filters.fields[0].type, 'search', 'Tenant visit desktop filters must start with Search');
              assert(Math.abs(filters.fields[0].left - filters.left) <= 1 && Math.abs(filters.fields[2].right - filters.right) <= 1, `Tenant desktop filters must use the full row at ${width}`);
              assert(filters.fields.every(field => Math.abs(field.top - filters.fields[0].top) <= 1 && Math.abs(field.height - filters.fields[0].height) <= 1), 'Tenant filter fields must have matching alignment and height');
            }
            assert(await evaluate(`document.querySelector('.dashboard-page-header h1').textContent.includes('My visit requests')`), 'Tenant page must be titled My visit requests');
            assert(!(await evaluate(`Boolean(document.querySelector('.visit-bulk-actions'))`)), 'Tenants must not have owner bulk actions');
            assert(await evaluate(`(() => { const main = document.querySelector('.main-content'); const records = document.querySelector('.tenant-visits-table'); return records.clientHeight >= 75 && main.scrollHeight <= main.clientHeight + 1; })()`), `Tenant visits must keep records inside the dashboard at ${width}x${height}`);
            if ([1440, 390].includes(width)) await screenshot(`tenant-visits-${width}`);
            await evaluate(`(innerWidth <= 700 ? document.querySelector('.tenant-visit-mobile-list .visit-mobile-title') : document.querySelector('.tenant-visits-table table .visit-tenant-link')).click()`);
            await ready('.visit-details-modal');
            await check(`tenant visit details ${width}`);
            assert(await evaluate(`(() => { const details = document.querySelector('.visit-details-modal'); return details.textContent.includes('I would like to view this room.') && details.textContent.includes('owner@example.com') && !details.textContent.includes('Approve visit') && !details.textContent.includes('Decline visit'); })()`), 'Tenant visit details must be complete and read-only');
            await evaluate(`document.querySelector('.visit-details-modal .modal-close').click()`);
            await wait(100);
          }
          if (tab === 'messages') {
            await ready('.send-message');
            const chat = await evaluate(`({ paneHeight: document.querySelector('.message-scroll').clientHeight, composerBottom: document.querySelector('.message-composer').getBoundingClientRect().bottom })`);
            assert(chat.paneHeight >= 40 && chat.composerBottom <= height + 1, `Chat must keep messages and composer visible at ${width}x${height}`);
            assert(await evaluate(`(()=>{const button=document.querySelector('.chat-close').getBoundingClientRect(),heading=document.querySelector('.chat-thread-heading').getBoundingClientRect();return button.width>=44&&button.height>=44&&button.right<=heading.right&&heading.right-button.right<=24&&Math.abs((button.top+button.bottom-heading.top-heading.bottom)/2)<2;})()`),'Close conversation must be a 44px target aligned to the top-right header');
            if(messagesOnly){
              await checkLeaseFeedback('.chat-close');
              await screenshot(`close-conversation-${role}-${width}`);
              const count=await evaluate(`document.querySelectorAll('.conversation-item').length`);
              await evaluate(`document.querySelector('.chat-close').click()`);await ready('.messenger:not(.has-chat)');
              assert(await evaluate(`!new URL(location.href).searchParams.has('conversation')&&new URL(location.href).searchParams.get('tab')==='messages'&&!document.querySelector('.chat-close,.message-composer')`),'Closing must clear only the active conversation and hide the composer');
              assert.equal(await evaluate(`document.querySelectorAll('.conversation-item').length`),count,'Closing must keep the inbox unchanged');
              await check(`closed conversation ${role} ${width}x${height}`);checks++;
              await evaluate(`document.querySelector('.conversation-item').click()`);await ready('.chat-close');await ready('.send-message');
              assert(await evaluate(`new URL(location.href).searchParams.get('conversation')==='1'`),'Closed conversations must reopen from the inbox');
            }
            if (role === 'owner' && width === 390) await screenshot('mobile-messages');
          }
          if (role === 'owner' && tab === 'rooms' && [1920, 390].includes(width)) await screenshot(`owner-rooms-${width}`);
          if (role === 'owner' && tab === 'properties') {
            await evaluate(`document.querySelector('.owner-property-more').click()`);await ready('.owner-property-action-menu[open]');await evaluate(`document.querySelector('.owner-property-action-menu[open] .property-edit-action').click()`);
            await ready('.property-edit-card');
            await check(`property editor ${width}x${height}`);
            assert.equal(await evaluate(`document.querySelectorAll('.property-edit-photo-grid img').length`), 1, 'Property editor must show the saved photo');
            await evaluate(`document.querySelector('.property-photo-remove').click()`);
            assert.equal(await evaluate(`document.querySelectorAll('.property-edit-photo-grid img').length`), 0, 'Removing a property photo must update the draft');
            await evaluate(`(() => { const picker = document.querySelector('.property-photo-add input'); const transfer = new DataTransfer(); const bytes = Uint8Array.from(atob(${JSON.stringify(property.permit_images[0].split(',')[1])}), char => char.charCodeAt(0)); transfer.items.add(new File([bytes], 'new-photo.png', { type: 'image/png' })); picker.files = transfer.files; picker.dispatchEvent(new Event('change', { bubbles: true })); })()`);
            await ready('.property-edit-photo-grid img');
            assert.equal(await evaluate(`document.querySelectorAll('.property-edit-photo-grid img').length`), 1, 'Adding a property photo must show its preview');
            if ([1440, 390].includes(width)) await screenshot(`edit-property-${width}`);
            await evaluate(`document.querySelector('.property-editor-footer button[type="submit"]').click()`);
            await ready('.editor-confirmation[open]');
            await check(`property editor confirmation ${width}x${height}`);
            assert(await evaluate(`document.querySelector('.editor-confirmation').matches(':modal')`), 'Property save confirmation must be above the editor');
            await evaluate(`document.querySelector('.editor-keep-editing').click()`);await wait(60);
            await evaluate(`document.querySelector('[aria-label="Close property editor"]').click()`);await ready('.editor-confirmation.is-discard[open]');
            await evaluate(`document.querySelector('.editor-confirm-action').click()`);
            await wait(100);
            assert(!(await evaluate(`Boolean(document.querySelector('.property-edit-card'))`)), 'Explicit discard should dismiss the unsaved property editor');
            assert.equal(await evaluate(`document.querySelectorAll('.owner-property-card img').length`), 60, 'Cancelling photo edits must keep the saved gallery');
          }
          if (role === 'owner' && tab === 'properties' && width === 390) {
            await evaluate(`document.querySelector('.mobile-navigation-toggle').click()`);
            await ready('.sidebar-navigation.is-open');
            const menu = await evaluate(`({ height: document.querySelector('.sidebar-navigation').getBoundingClientRect().height, visible: document.querySelector('.sidebar-navigation').getBoundingClientRect().bottom <= innerHeight })`);
            assert(menu.visible, 'Mobile navigation leaves viewport');
            await screenshot('mobile-navigation');
            await evaluate(`document.querySelector('.mobile-navigation-toggle').click(); document.querySelector('.dashboard-add-button').click()`);
            await ready('.property-creation-modal');
            await check('mobile add property');
            await screenshot('mobile-add-property');
            checks++;
          }
          if (tab === 'bookings' && role === 'owner') {
            const dateChoices = await evaluate(`(() => { const field = document.querySelector('select[aria-describedby="booking-date-help"]'); return { value: field.value, options: [...field.options].map(option => option.textContent), records: document.querySelectorAll(innerWidth <= 850 ? '.booking-mobile-card' : '.booking-record').length }; })()`);
            assert.equal(dateChoices.value, 'all', 'Bookings must default to every move-in date');
            assert.equal(dateChoices.options[0], 'All move in dates');
            assert(!dateChoices.options.some(label => /upcoming|including past/i.test(label)), 'Duplicate all-date choices must be removed');
            assert.equal(dateChoices.records, bookings.length, 'All-date view must include every past and upcoming booking');
            if (bookingsOnly && width>850 && !process.argv.includes('--baseline')) {
              const fit = await evaluate(`(() => { const table=document.querySelector('.owner-bookings-table'), card=document.querySelector('.owner-bookings-card'), labels=[...document.querySelectorAll('.booking-filter-label')], bar=document.querySelector('.booking-filter-bar'); return {width:table.clientWidth,scroll:table.scrollWidth,headingHeight:card.querySelector('.card-heading').getBoundingClientRect().height,filterHeight:bar.getBoundingClientRect().height,labels:labels.every(label=>label.textContent.trim().length>0)}; })()`);
              assert(fit.scroll<=fit.width+1 && fit.headingHeight<=55 && fit.filterHeight<=90 && fit.labels,'Desktop bookings need compact labelled filters and no horizontal table scrolling: '+JSON.stringify(fit));
              assert(await evaluate(`(()=>{const filters=document.querySelector('.owner-bookings-card app-responsive-filters'),style=getComputedStyle(filters);return style.backgroundColor==='rgba(0, 0, 0, 0)'&&parseFloat(style.paddingTop)===0&&parseFloat(style.paddingLeft)===0&&parseFloat(style.borderTopWidth)===0;})()`),'Booking filters must have a compact borderless transparent surface like visits and leases');
              assert(await evaluate(`(() => {
                const group=document.querySelector('.booking-decision-actions'), buttons=[...group.querySelectorAll('button')], menu=group.parentElement.querySelector('.booking-menu-toggle'), cell=group.closest('td').getBoundingClientRect();
                const [approve,decline]=buttons.map(button=>button.getBoundingClientRect());
                const wide=innerWidth>1250,visible=buttons;
                return visible.every(button=>{const rect=button.getBoundingClientRect();const range=document.createRange();range.selectNodeContents(button);const text=range.getBoundingClientRect();return rect.left>=cell.left&&rect.right<=cell.right+1&&rect.height>=34&&button.scrollWidth<=button.clientWidth+1&&text.left>=rect.left&&text.right<=rect.right&&text.top>=rect.top&&text.bottom<=rect.bottom;})&&Math.abs(approve.height-decline.height)<1&&!menu&&(wide?Math.abs(approve.top-decline.top)<1:approve.bottom<=decline.top);
              })()`),'Booking decision buttons must align, fit their cell and keep the menu separate');
              await checkLeaseFeedback('.booking-decision-actions .approve');
              await checkLeaseFeedback('.booking-decision-actions .reject');
              assert(await evaluate(`!document.querySelector('.booking-view-action')`),'Booking details buttons must be absent');
              await evaluate(`document.querySelector('.booking-tenant-details').click()`);await ready('.owner-booking-details');await evaluate(`document.querySelector('.owner-booking-close').click()`);
              await check(`desktop bookings ${width}x${height}`); checks++;
              if ([1920,1440,1024].includes(width)) await screenshot(`desktop-bookings-${width}`);
            }
            const bookingArea = await evaluate(`(() => {
              const main = document.querySelector('.main-content');
              const card = document.querySelector('.owner-bookings-card').getBoundingClientRect();
              const records = document.querySelector(innerWidth <= 850 ? '.owner-booking-mobile-list' : '.owner-bookings-table');
              return { cardBottom: card.bottom, contentBottom: main.getBoundingClientRect().bottom - parseFloat(getComputedStyle(main).paddingBottom), mainHeight: main.clientHeight, mainScrollHeight: main.scrollHeight, recordsHeight: records.clientHeight, recordsScrollHeight: records.scrollHeight };
            })()`);
            assert(Math.abs(bookingArea.cardBottom - bookingArea.contentBottom) <= 2, `Booking card must fill the remaining height at ${width}x${height}`);
            assert(bookingArea.mainScrollHeight <= bookingArea.mainHeight + 1, 'Booking records must not scroll the dashboard page');
            assert(bookingArea.recordsHeight >= 75 && bookingArea.recordsScrollHeight > bookingArea.recordsHeight, `Bookings must have a useful internal scroll area at ${width}x${height}: ${JSON.stringify(bookingArea)}`);
            await evaluate(`document.querySelector(innerWidth <= 850 ? '.owner-booking-mobile-list' : '.owner-bookings-table').scrollTop = 120`);
            await wait(50);
            assert(await evaluate(`document.querySelector(innerWidth <= 850 ? '.owner-booking-mobile-list' : '.owner-bookings-table').scrollTop > 0`), 'Booking records must scroll internally');
            await evaluate(`document.querySelector(innerWidth <= 850 ? '.owner-booking-mobile-list' : '.owner-bookings-table').scrollTop = 0`);
            if (width <= 700) {
              await evaluate(`document.querySelector('.filter-summary').click()`);
              await ready('.filter-panel[role="dialog"]');
            }
            assert.equal(await evaluate(`document.querySelectorAll('.booking-custom-range input').length`), 0, 'Calendar fields must be hidden until Custom Range is chosen');
            await evaluate(`(() => { const field = document.querySelector('select[aria-describedby="booking-date-help"]'); field.value = 'custom'; field.dispatchEvent(new Event('change', { bubbles: true })); })()`);
            await ready('.booking-custom-range');
            assert.equal(await evaluate(`document.querySelectorAll('.booking-custom-range input[type="date"]').length`), 2, 'Custom Range must reveal both calendar date inputs');
            await check(`booking custom date filters ${width}x${height}`);
            if (width <= 700) {
              await evaluate(`document.querySelector('.filter-reset').click(); document.querySelector('.filter-show-results').click()`);
            } else {
              await evaluate(`(() => { const field = document.querySelector('select[aria-describedby="booking-date-help"]'); field.value = 'all'; field.dispatchEvent(new Event('change', { bubbles: true })); })()`);
            }
            await wait(100);
            assert.equal(await evaluate(`document.querySelectorAll('.booking-custom-range input').length`), 0, 'Choosing a preset must hide custom calendars');
            if (width === 1440) await screenshot('owner-bookings-1440');
            const mobile = await evaluate(`document.querySelector('.owner-booking-mobile-list').getBoundingClientRect().height > 0`);
            assert.equal(mobile, width <= 850, 'Owner booking cards must replace the table only in narrow views');
            const pendingColors = await evaluate(`(() => { const badge = document.querySelector('${width <= 850 ? '.booking-mobile-status' : '.owner-bookings-table .badge'}[data-status="pending"]'); const style = getComputedStyle(badge); return [style.backgroundColor, style.color]; })()`);
            assert.deepEqual(pendingColors, ['rgb(255, 237, 213)', 'rgb(154, 52, 18)'], 'Pending booking badges must stay orange with dark orange text at every screen size');
            if (width <= 850) {
              assert.equal(await evaluate(`document.querySelector('.owner-bookings-table').getBoundingClientRect().height`), 0, 'Owner table should be hidden in card view');
              assert(await evaluate(`(() => { const header = document.querySelector('.booking-mobile-header'); const card = document.querySelector('.booking-mobile-card'); return header.clientHeight <= 66 && card.scrollWidth <= card.clientWidth + 1; })()`), 'Booking cards must have a compact header without horizontal overflow');
              await ready('.booking-mobile-card .booking-mobile-decisions');
              await check(`owner booking direct actions ${width}`);
              if(width<=390)await screenshot(`mobile-booking-actions-${width}`);
              assert(await evaluate(`(()=>{const card=document.querySelector('.booking-mobile-card'),footer=card.querySelector('.booking-mobile-footer'),group=footer.querySelector('.booking-mobile-decisions'),buttons=[...group.querySelectorAll('button')],area=footer.getBoundingClientRect(),a=buttons[0].getBoundingClientRect(),b=buttons[1].getBoundingClientRect();return !card.querySelector('.booking-menu-toggle')&&buttons.map(button=>button.textContent.trim()).join(',')==='Approve,Decline'&&a.top===b.top&&a.right<b.left&&a.top>=footer.querySelector('.booking-mobile-rate').getBoundingClientRect().bottom&&buttons.every(button=>{const r=button.getBoundingClientRect();return r.height>=44&&r.left>=area.left&&r.right<=area.right&&button.scrollWidth<=button.clientWidth+1;});})()`),'Pending mobile cards must show two aligned, reachable decision buttons below the booking information');
              await evaluate(`document.querySelector('.booking-mobile-card').click()`);
              await ready('.booking-details-modal');
              await check(`owner booking details ${width}`);
              await evaluate(`document.querySelector('.booking-details-modal .modal-close').click()`);
              await wait(100);
              assert.equal(await evaluate(`Boolean(document.querySelector('.booking-mobile-card[data-status="pending"] .booking-row-delete'))`),false,'Owners must confirm or reject pending requests, not delete them');
              if (width === 390) await screenshot('mobile-bookings');
            }
            // A filter with no matches must not collapse the card or record area.
            if (width <= 700) {
              await evaluate(`document.querySelector('.filter-summary').click()`);
              await ready('.filter-panel[role="dialog"]');
            }
            await evaluate(`document.querySelector('.owner-bookings-card .filter-search-button').click()`);await ready('.owner-bookings-card .filter-inline-input');
            await evaluate(`(() => { const field = document.querySelector('.owner-bookings-card app-responsive-filters input[type="search"]'); field.value = 'no-such-booking-layout-test'; field.dispatchEvent(new Event('input', { bubbles: true })); })()`);
            if (width <= 700) await evaluate(`document.querySelector('.filter-show-results')?.click()`);
            await wait(100);
            const emptyBookingArea = await evaluate(`(() => { const card = document.querySelector('.owner-bookings-card').getBoundingClientRect(); const records = document.querySelector(innerWidth <= 850 ? '.owner-booking-mobile-list' : '.owner-bookings-table'); return { bottom: card.bottom, height: records.clientHeight, text: records.textContent }; })()`);
            assert(emptyBookingArea.text.includes('No bookings match these filters.'), 'Bookings must show the empty state');
            assert(Math.abs(emptyBookingArea.bottom - bookingArea.cardBottom) <= 2 && Math.abs(emptyBookingArea.height - bookingArea.recordsHeight) <= 2, 'Empty bookings must retain the full available card and records height');
            if ([1440, 390].includes(width)) await screenshot(`empty-owner-bookings-${width}`);
          }
          if (tab === 'bookings' && role !== 'owner' && width <= 390) {
            const scrollable = await evaluate(`(() => { const table = document.querySelector('.main-content .table-wrap'); return table.classList.contains('table-overflows') && table.tabIndex === 0 && table.getAttribute('role') === 'region'; })()`);
            assert(scrollable, 'Small-screen records need a scroll hint and keyboard access');
          }
          if (role === 'owner' && tab === 'leases') {
            await evaluate(`(() => { const row = [...document.querySelectorAll('.lease-record')].find(record => record.getClientRects().length); row.focus(); row.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); })()`);
            await ready('.lease-details-modal');
            await check(`lease details ${width}x${height}`); checks++;
            const detailText = await evaluate(`document.querySelector('.lease-details-modal').textContent`);
            for (const text of ['Maria Santos', 'maria.santos@example.com', '09171234567', 'Open ended', 'No smoking.', 'Please provide a desk.', 'Estancia', 'Required deposit', 'Received', 'Pending']) assert(detailText.includes(text), `Lease details must include ${text}`);
            assert.equal(await evaluate(`document.activeElement.classList.contains('lease-details-close')`), true, 'Lease modal must receive keyboard focus');
            if ([1440, 390].includes(width)) await screenshot(`lease-details-${width}`);
            await evaluate(`document.querySelector('.lease-end-trigger').click()`);
            await ready('.lease-end-confirmation');
            await check(`lease end confirmation ${width}x${height}`); checks++;
            assert(await evaluate(`(() => { const button = document.querySelector('.lease-end-cancel'); const r = button.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; })()`), 'End lease cancellation must remain reachable');
            await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape' });
            await wait(100);
            assert(await evaluate(`Boolean(document.querySelector('.lease-details-modal')) && !document.querySelector('.lease-end-confirmation')`), 'Escape must cancel ending without closing lease details');
            await evaluate(`document.querySelector('.lease-payments-trigger').click()`);
            await ready('.lease-payment-context');
            await check(`lease linked payments ${width}x${height}`); checks++;
            assert.equal(await evaluate(`document.querySelectorAll('.payment-records-table tbody tr').length`), 1, 'Lease payments must match exactly one booking');
            await evaluate(`document.querySelector('.lease-payment-context button').click()`);
            await wait(100);
            assert.equal(await evaluate(`document.querySelectorAll('.payment-records-table tbody tr').length`), 12, 'Show all payments must clear lease scope');
            await send('Page.navigate', { url: `${origin}/dashboard?tab=leases` });
            await ready('.owner-leases-table .lease-record');
          }
          if (tab === 'payments' && role === 'admin') {
            await evaluate(`document.querySelector('.gcash-merchant-trigger').click()`);await ready('.platform-owner-select');
            await check(`admin linked owner selector ${width}x${height}`);checks++;
            assert(await evaluate(`!document.querySelector('.merchant-secret-key') && document.querySelector('.platform-owner-select').options.length===1`),'Admin must select an owner without collecting API keys');
            await evaluate(`(()=>{const password=document.querySelector('.merchant-password');password.value='Admin layout test';password.dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('.merchant-ownership input').click();})()`);await wait(80);
            await evaluate(`document.querySelector('.merchant-connect-trigger').click()`);await ready('.merchant-connect-final');
            await check(`admin linked invitation confirmation ${width}x${height}`);checks++;
            if([1920,390].includes(width))await screenshot(`admin-linked-payments-${width}`);
            await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape'});await wait(80);
            await evaluate(`document.querySelector('.payment-modal-close').click()`);await ready('.editor-confirmation.is-discard[open]');
            await check(`admin invitation draft discard ${width}x${height}`);checks++;
            await evaluate(`document.querySelector('.editor-confirm-action').click()`);await wait(80);
          }
          if (tab === 'payments' && ['owner', 'tenant'].includes(role)) {
            if (role === 'owner') {
              linkedMerchantReady=false;
              await evaluate(`document.querySelector('.gcash-merchant-trigger').click()`);
              await ready('.merchant-password');
              await check(`owner linked onboarding ${width}x${height}`); checks++;
              assert(await evaluate(`!document.querySelector('.merchant-secret-key') && document.querySelector('.payment-flow-modal').textContent.includes('Owners never enter API keys')`),'Owner onboarding must not collect merchant API keys');
              await evaluate(`(() => { const password=document.querySelector('.merchant-password');password.value='Layout test only';password.dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('.merchant-ownership input').click(); })()`);await wait(80);
              await evaluate(`document.querySelector('.merchant-connect-trigger').click()`);
              await ready('.merchant-connect-final');await check(`linked invitation confirmation ${width}x${height}`);checks++;
              if([1440,390].includes(width))await screenshot(`owner-linked-invitation-${width}`);
              await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape'});await wait(80);
              await evaluate(`document.querySelector('.payment-modal-close').click()`);await ready('.editor-confirmation.is-discard[open]');
              await check(`linked invitation draft discard ${width}x${height}`);checks++;
              await evaluate(`document.querySelector('.editor-confirm-action').click()`);await wait(80);
              linkedMerchantReady=true;await evaluate(`document.querySelector('.gcash-merchant-trigger').click()`);await ready('.merchant-password');
              await evaluate(`(()=>{const password=document.querySelector('.merchant-password');password.value='Layout test only';password.dispatchEvent(new Event('input',{bubbles:true}));})()`);await wait(80);
              await evaluate(`document.querySelector('.merchant-disconnect-trigger').click()`);await ready('.merchant-connect-final');
              await check(`linked payment disable confirmation ${width}x${height}`);checks++;
              await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape'});await wait(80);
              await evaluate(`document.querySelector('.payment-modal-close').click()`);await ready('.editor-confirmation.is-discard[open]');
              await evaluate(`document.querySelector('.editor-confirm-action').click()`);await wait(80);
              await evaluate(`document.querySelector('.gcash-settings-trigger').click()`);
              await ready('.payment-flow-modal .payment-form select');
              await check(`owner GCash settings ${width}x${height}`); checks++;
              assert(await evaluate(`document.querySelector('.payment-flow-modal').textContent.includes('Set up GCash payments')`));
              assert(await evaluate(`document.querySelector('.receiving-account-save').disabled`),'Unchanged receiving accounts must not be saveable');
              if(paymentEditorsOnly){
                await evaluate(`(()=>{const field=document.querySelector('.payment-form input');field.value='Unsaved account';field.dispatchEvent(new Event('input',{bubbles:true}));})()`);await wait(60);
                assert(await evaluate(`!document.querySelector('.receiving-account-save').disabled`));
                await evaluate(`document.querySelector('.payment-modal-close').click()`);await ready('.editor-confirmation.is-discard[open]');
                await check(`GCash account discard ${width}x${height}`);checks++;await screenshot(`gcash-discard-confirmation-${width}`);
                await evaluate(`document.querySelector('.editor-keep-editing').click()`);await wait(60);
                assert.equal(await evaluate(`document.querySelector('.payment-form input').value`),'Unsaved account');
                await evaluate(`(()=>{const field=document.querySelector('.payment-form select');field.value='2';field.dispatchEvent(new Event('change',{bubbles:true}));})()`);await ready('.editor-confirmation.is-discard[open]');
                await evaluate(`document.querySelector('.editor-keep-editing').click()`);await wait(60);
                assert.equal(await evaluate(`document.querySelector('.payment-form select').value`),'1','Keeping edits restores the original property selection');
                await evaluate(`(()=>{const field=document.querySelector('.payment-form select');field.value='2';field.dispatchEvent(new Event('change',{bubbles:true}));})()`);await ready('.editor-confirmation.is-discard[open]');
                await evaluate(`document.querySelector('.editor-confirm-action').click()`);await wait(60);
                assert(await evaluate(`document.querySelector('.payment-form select').value==='2'&&document.querySelector('.payment-form input').value==='Second account'&&document.querySelector('.receiving-account-save').disabled`),'Discard before property switch must load a clean record: '+await evaluate(`JSON.stringify({selection:document.querySelector('.payment-form select').value,name:document.querySelector('.payment-form input').value,disabled:document.querySelector('.receiving-account-save').disabled,decision:!!document.querySelector('.editor-confirmation[open]')})`));
              }
              await evaluate(`document.querySelector('.payment-modal-close').click()`);
            } else {
              await evaluate(`document.querySelector('.pay-room-fee').click()`);
              await ready('.gcash-payee');
              await check(`tenant GCash payment ${width}x${height}`); checks++;
              assert(await evaluate(`document.querySelector('.gcash-number').textContent.includes('09171234567')`), 'GCash must show the configured receiving account');
              await evaluate(`(() => {
                const reference = document.querySelector('.payment-form input[type="text"]'); reference.value = '1234567890123'; reference.dispatchEvent(new Event('input', { bubbles: true }));
                const input = document.querySelector('.receipt-picker input[type="file"]'); const transfer = new DataTransfer();
                const bytes = Uint8Array.from(atob(${JSON.stringify(property.permit_images[0].split(',')[1])}), char => char.charCodeAt(0));
                transfer.items.add(new File([bytes], 'gcash-receipt.png', { type: 'image/png' })); input.files = transfer.files; input.dispatchEvent(new Event('change', { bubbles: true }));
              })()`);
              await ready('.receipt-preview img');
              if ([1440, 390].includes(width)) await screenshot(`tenant-gcash-payment-${width}`);
              await evaluate(`document.querySelector('.payment-review-submit').click()`);
              await ready('.transfer-confirmed');
              await check(`tenant GCash confirmation ${width}x${height}`); checks++;
              assert(await evaluate(`document.querySelector('.payment-submit-final').disabled`), 'A GCash submission must require confirming the transfer happened');
              await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape' });
              await wait(80);
              assert(await evaluate(`Boolean(document.querySelector('.gcash-payee')) && !document.querySelector('.transfer-confirmed')`), 'Escape must cancel only the submission confirmation');
              await evaluate(`document.querySelector('.payment-modal-close').click()`);
            }
            const table = role === 'owner' ? '.payment-records-table' : '.tenant-payment-records';
            await evaluate(`document.querySelector('${table} tbody tr button').click()`);
            await ready('.payment-receipt img');
            await check(`${role} payment details ${width}x${height}`); checks++;
            assert(await evaluate(`document.querySelector('.payment-flow-modal').textContent.includes('1234567890123')`), 'Payment details must show the full GCash reference');
            if (role === 'owner') {
              await evaluate(`document.querySelector('.payment-verify-trigger').click()`);
              await ready('.payment-review-final');
              await check(`owner payment verification ${width}x${height}`); checks++;
              assert(await evaluate(`document.querySelector('.payment-review-final').disabled`), 'Owner confirmation requires acknowledgment of actual receipt');
              await evaluate(`document.querySelector('.owner-receipt-consent input').click()`);
              assert(await evaluate(`!document.querySelector('.payment-review-final').disabled`), 'Owner receipt acknowledgment enables confirming payment');
              if ([1440,390].includes(width)) await screenshot(`owner-payment-confirmation-${width}`);
              await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape' });
              await wait(80);
            } else assert(await evaluate(`!document.querySelector('.payment-verify-trigger')`), 'Tenants must not be able to verify their own transfers');
            if ([1440, 390].includes(width)) await screenshot(`${role}-gcash-details-${width}`);
            await evaluate(`document.querySelector('.payment-modal-close').click()`);
            if (role === 'tenant') {
              gatewayMode = true;
              await evaluate(`document.querySelector('.pay-room-fee').click()`);
              await ready('.payment-checkout-trigger');
              await check(`tenant automatic GCash checkout ${width}x${height}`); checks++;
              assert(await evaluate(`document.querySelector('.payment-flow-modal').textContent.includes('TEST MODE') && !document.querySelector('.receipt-picker')`), 'Online checkout must show test mode and not require a receipt');
              if ([1440,390].includes(width)) await screenshot(`tenant-online-gcash-${width}`);
              await evaluate(`document.querySelector('.payment-checkout-trigger').click()`);
              await ready('.payment-checkout-final');
              await check(`tenant automatic GCash confirmation ${width}x${height}`); checks++;
              assert(await evaluate(`document.querySelector('.payment-confirmation').textContent.includes('merchant account')`), 'Checkout confirmation must explain the recipient');
              assert(await evaluate(`document.querySelector('.payment-checkout-final').disabled`), 'Checkout requires explicit monthly approval');
              if ([1440,390].includes(width)) await screenshot(`tenant-online-gcash-confirmation-${width}`);
              await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape' });
              await wait(80);
              await evaluate(`document.querySelector('.payment-modal-close').click()`);
              gatewayMode = false;
              await ready('.rent-approve-button');
              await check(`tenant rent reminder ${width}x${height}`); checks++;
              if ([1440,390].includes(width)) await screenshot(`tenant-rent-reminder-${width}`);
              await evaluate(`document.querySelector('.rent-approve-button').click()`);
              await ready('.payment-checkout-trigger');
              await check(`tenant reminder payment selection ${width}x${height}`); checks++;
              assert.equal(await evaluate(`document.querySelector('.payment-form select').value`), '99', 'Reminder must select its exact room instead of the default room');
              assert.equal(await evaluate(`document.querySelector('.payment-form input[type="month"]').value`), rentReminder.rent_month, 'Reminder must select its exact billing month');
              await evaluate(`document.querySelector('.payment-checkout-trigger').click()`);
              await ready('.monthly-payment-consent');
              await check(`tenant monthly approval ${width}x${height}`); checks++;
              assert(await evaluate(`document.querySelector('.payment-checkout-final').disabled`), 'Fresh approval must be required for every monthly payment');
              await evaluate(`document.querySelector('.monthly-payment-consent input').click()`);
              assert(await evaluate(`!document.querySelector('.payment-checkout-final').disabled`), 'Tenant consent should enable continuing to GCash');
              if ([1440,390].includes(width)) await screenshot(`tenant-monthly-approval-${width}`);
              // Do not click checkout: this harness must never create a payment or charge.
              await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape' });
              await wait(80);
              await evaluate(`document.querySelector('.payment-modal-close').click()`);
            }
          }
          if (role === 'owner' && ['properties', 'rooms', 'payments', 'leases'].includes(tab)) {
            const recordSelector = { properties: '.property-card-grid', rooms: '.owner-room-grid', payments: '.payment-records-table', leases: '.owner-leases-table' }[tab];
            const measureRecords = () => evaluate(`(() => {
              const main = document.querySelector('.main-content');
              const card = main.querySelector('.content-card').getBoundingClientRect();
              const records = main.querySelector('${recordSelector}');
              return { bottom: card.bottom, contentBottom: main.getBoundingClientRect().bottom - parseFloat(getComputedStyle(main).paddingBottom), height: records.clientHeight, scrollHeight: records.scrollHeight, mainHeight: main.clientHeight, mainScrollHeight: main.scrollHeight };
            })()`);
            const full = await measureRecords();
            assert(Math.abs(full.bottom - full.contentBottom) <= 2, `${tab} card must fill the remaining height at ${width}x${height}`);
            assert(full.mainScrollHeight <= full.mainHeight + 1, `${tab} must not scroll the dashboard page`);
            assert(full.height >= 75 && full.scrollHeight > full.height, `${tab} needs a useful internal record scroll area at ${width}x${height}: ${JSON.stringify(full)}`);
            await evaluate(`document.querySelector('${recordSelector}').scrollTop = 160`);
            await wait(50);
            assert(await evaluate(`document.querySelector('${recordSelector}').scrollTop > 0`), `${tab} records must scroll internally`);
            if (width === 1440) await screenshot(`full-owner-${tab}-${width}`);
            ownerRecordsMode = 'empty';
            await send('Page.navigate', { url: `${origin}/dashboard?tab=${tab}` });
            await ready(`${recordSelector} ${tab === 'rooms' ? '.owner-room-empty' : '.empty'}`);
            if(tab === 'payments')await ready('.payment-tools');
            await check(`empty owner ${tab} ${width}x${height}`);
            checks++;
            const empty = await measureRecords();
            assert(Math.abs(empty.bottom - full.bottom) <= 2 && Math.abs(empty.height - full.height) <= 2, `${tab} empty state must retain the full card and records height`);
            assert(empty.mainScrollHeight <= empty.mainHeight + 1, `${tab} empty state must not scroll the dashboard page`);
            if ([1440, 390].includes(width)) await screenshot(`empty-owner-${tab}-${width}`);
            ownerRecordsMode = 'normal';
          }
        }
      }
      if (paymentEditorsOnly || bookingsOnly || inventoryViewsOnly || roomsOnly || headersOnly || usersOnly || adminOnly || propertiesOnly || overviewOnly) { console.log(`PASS ${width}x${height}: ${paymentEditorsOnly ? 'payment editor drafts' : bookingsOnly ? 'owner Bookings' : inventoryViewsOnly ? 'owner inventory Grid/List views' : roomsOnly ? 'room inventory and creation' : headersOnly ? 'owner and tenant headers' : usersOnly ? 'admin Users' : propertiesOnly ? 'admin Properties' : overviewOnly ? 'admin Overview' : 'all admin tabs'}`); continue; }
      await evaluate(`localStorage.setItem('bhms_user', ${JSON.stringify(JSON.stringify({ ...owner, role: 'tenant' }))});`);
      await send('Page.navigate', { url: origin + '/browse' });
      await ready('.tenant-browse .room-card');
      await check(`tenant browse ${width}`);
      if (width <= 700) await checkMobileFilters('tenant browse');
      await evaluate(`document.querySelector('.tenant-browse .book').click()`);
      await ready('.booking-request-card');
      await check(`booking form ${width}x${height}`);
      if (width === 390) await screenshot('mobile-book-room');
      checks += 2;
      for (const route of ['/', '/auth/login', '/auth/signup']) {
        await send('Page.navigate', { url: origin + route });
        await ready(route === '/' ? '.home-room-card' : '.login-card');
        await check(`${route} ${width}x${height}`);
        if (route === '/' && width <= 700) await checkMobileFilters('home rooms');
        checks++;
      }
      console.log(`PASS ${width}x${height}: desktop/mobile tabs, public pages, booking dialog`);
    }
    assert.deepEqual(errors, [], 'Browser runtime errors');
    if(process.argv.includes('--check-modal-backdrops')){
      assert(persistentPopupChecks>0,'The outside-click regression run must exercise a visible popup backdrop');
      console.log(`PASS ${persistentPopupChecks} real outside-click popup checks`);
    }
    console.log(`PASS ${checks} layout checks. Screenshots: ${artifacts}`);
  } finally {
    socket?.close();
    browser.kill();
    await new Promise((resolve) => server.close(resolve));
  }
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
