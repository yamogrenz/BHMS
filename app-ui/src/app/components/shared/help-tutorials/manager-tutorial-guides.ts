import type { TutorialGuide, TutorialStep } from './tutorial-guides';

export interface ManagerTutorialProperty {
  id: number;
  name: string;
  permissions: readonly string[];
}

const step = (highlight: string, title: string, text: string): TutorialStep => ({ highlight, title, text });

export function managerQuickTour(): TutorialGuide {
  return {
    id: 'quick-tour', title: 'Getting started', description: 'Find your way around the manager workspace.',
    destination: 'overview', feature: 'Overview',
    steps: [
      step('Manager workspace', 'Check which property you’re managing',
        'The header shows the property and its owner. If you manage several properties, use Switch property before opening a record.'),
      { ...step('My access', 'Check your permissions',
        'Open My access below the tabs to see what the owner allows you to do here and when your access ends.'),
        target: { destination: 'access', feature: 'My access' } },
      step('Overview', 'Find your next task',
        'Open a tab to see its records. A number beside the tab shows new items. Overview also shows shortcuts for assigned requests.'),
      { ...step('Help & tutorials', 'Return to a guide',
        'Select your profile icon, then choose Help & tutorials. Select a topic to see the steps for this property or continue where you left off.'),
        target: null },
    ],
  };
}

export function managerTutorialGuides(permissions: readonly string[]): TutorialGuide[] {
  const can = (key: string) => permissions.includes(key);
  const full = can('full_management');
  const guides: TutorialGuide[] = [];
  function add(id: string, feature: string, description: string, steps: TutorialStep[], destination = id, title = feature) {
    guides.push({ id, title, description, steps, destination, feature });
  }

  add('access', 'My access', 'Check permissions and expiry dates.', [
    step('My access', 'See your assigned tasks', 'Expand My access below the tabs. The owner chooses your permissions for each property.'),
    full
      ? step('Full management', 'Check what the owner controls', 'You can manage day-to-day operations. The owner controls receiving accounts, invitations and team permissions.')
      : step('My access', 'Check before making changes', 'Viewing a record and changing it require different permissions. Ask the owner for access if a task you need is missing.'),
    step('Access ends', 'Check the expiry date', 'Look for an end date or “No expiry date”. Contact the owner before access expires if you need more time.'),
  ]);

  if (can('rooms')) {
    const edit = can('edit_rooms') || can('edit_rooms_full');
    const steps = [
      step('Rooms', 'Find the room', 'Select the room number. Check its type, listing status and available slots.'),
      step('View details', 'Review the listing', 'Check the rate and description. Select a photo to view it at a larger size.'),
    ];
    if (edit) {
      steps.push(
        step('Edit room', 'Update the listing', can('edit_rooms_full')
          ? 'Select Edit room to change the description, rates, capacity, photos or public visibility. Review reservation terms when changing pricing.'
          : 'Select Edit room to update the description or change whether the room appears in public browsing.'),
        step('Save changes', 'Confirm your edits', 'After making a change, select Save changes. Check the summary and confirm, or go back to keep editing.'),
      );
    }
    if (full) steps.push(step('Add room', 'Add a room', 'From Rooms, choose Add room. Enter the room number, type, capacity and rent. Review photos and visibility before confirming.'));
    add('rooms', 'Rooms', edit ? 'Inspect availability and update listings.' : 'Check availability, photos and rates.', steps);
  }

  if (can('bookings')) {
    const review = can('review_bookings');
    const steps = [
      step('Bookings', 'Find a request', 'Match the room, tenant and booking reference before opening a request.'),
      step('Booking reference', 'Review the agreed terms', 'Check dates, occupants, rate and reservation payment status. Read any notes from the tenant.'),
    ];
    if (review) steps.push(
      step('Decision', 'Choose a response', 'On a pending request, choose Accept request or Decline request. Give a clear reason for a decline.'),
      step('Confirm decision', 'Record your decision', 'Check the tenant and date again before confirming. Acceptance rechecks availability and saves the agreed terms.'),
    );
    add('bookings', 'Bookings', review ? 'Review, accept or decline requests.' : 'Check booking terms and status.', steps);
  }

  if (can('visits')) {
    const manage = can('manage_visits');
    const steps = [
      step('Visits', 'Open a viewing request', 'Find the tenant and room, then check the preferred date and time in Philippine time.'),
      step('View details', 'Check the schedule', 'Read the tenant’s message. Check the confirmed schedule and any pending proposal before coordinating a visit.'),
    ];
    if (manage) steps.push(
      step('Confirm decision', 'Respond to a pending visit', 'Choose Accept request or Decline request under Decision, then confirm. Resolve scheduling conflicts or pending proposals before approval.'),
      step('Propose another time', 'Offer another schedule', 'Select a new date and time, then send the proposal. Wait for the tenant to accept before using the new time.'),
    );
    add('visits', 'Visits', manage ? 'Approve, decline or reschedule visits.' : 'Check requested and confirmed schedules.', steps);
  }

  if (can('maintenance')) {
    const manage = can('manage_maintenance');
    const steps = [
      step('Maintenance', 'Find the repair request', 'Open the record for the correct room. Check the issue, priority and current status.'),
      step('View attached photos', 'Inspect the problem', 'Read the tenant’s description and open any attached photos before planning a repair.'),
    ];
    if (manage) steps.push(
      step('Next status', 'Update the request', 'Choose In progress while repairs are underway or Resolved when complete. You can also decline a pending request with a reason.'),
      step('Save changes', 'Share the next step', 'Use Response to explain what happened or when the tenant can expect a repair. Check the status, then save.'),
    );
    add('maintenance', 'Maintenance', manage ? 'Review repairs and send updates.' : 'Review repair details and photos.', steps);
  }

  if (can('leases')) {
    const create = can('create_leases');
    const steps = [
      step('Leases', 'Find a tenancy', 'Match the tenant and room. Open the record to check the monthly rent, lease dates and status.'),
      step('View details', 'Check the lease period', 'Compare the start and end dates with the agreed terms. Check for an existing lease before scheduling a new tenancy.'),
    ];
    if (create) steps.push(
      step('Add lease', 'Enter the tenant and room', 'Select Add lease, enter the tenant’s email and choose an available room. Check the start date, rent and payment terms.'),
      step('Create lease', 'Confirm the agreement', 'Confirm the tenant agreed to the lease details and property rules. Select Create lease and check the resulting status.'),
    );
    if (full) steps.push(step('Edit or renew lease', 'Manage an existing lease', 'Open an active lease to edit or renew it. To end it, choose End lease and review the actual end date and outstanding balances before confirming.'));
    add('leases', 'Leases', create ? 'Check existing leases and create a tenancy.' : 'Look up lease dates, rates and status.', steps);
  }

  if (can('payments')) {
    const steps = [
      step('Payments', 'Locate a payment', 'Select the tenant’s record and check its status.'),
      step('View details', 'Check the transaction', 'Compare the payment purpose, amount and method with the bill. A pending payment is awaiting verification.'),
    ];
    if (full) steps.push(
      step('Review receipt', 'Verify a pending payment', 'Open Review receipt and compare the receipt with the funds received. Choose Verify payment or Decline receipt, provide any required reason, and confirm.'),
      step('Record payment', 'Record a payment you received', 'Select the month and outstanding bill. Enter the payment method and reference, verify the funds, then select Confirm and save.'),
      step('Issue utility bill', 'Bill an occupied room', 'Choose the month and room, then enter electricity and water charges. Review the tenants sharing the bill and the total before confirming.'),
    );
    add('payments', 'Payments', full ? 'Verify receipts, record payments and bill utilities.' : 'Check payment amounts and status.', steps);
  }

  if (can('messages')) {
    const reply = can('reply_messages');
    const steps = [
      step('Messages', 'Open the shared inbox', 'Choose a tenant conversation. Read recent replies and check who is handling it.'),
      step('Internal notes', 'Check the team’s notes', 'Internal notes are visible to the owner and managers with messaging access. Select Back to chat to return to tenant messages.'),
    ];
    if (reply) steps.push(
      step('Assign to me', 'Coordinate with the team', 'Claim an unassigned conversation before replying. If another person is handling it, use Internal notes to share an update with the team.'),
      step('Send', 'Reply to the tenant', 'In the chat, check the tenant and room, type your reply, then select Send. Your name and manager role identify your reply. Choose Resolve when finished.'),
    );
    add('messages', 'Messages', reply ? 'Coordinate with the team and reply to tenants.' : 'Read tenant conversations and team notes.', steps);
  }

  if (can('reviews')) add('reviews', 'Reviews', 'Read feedback and report policy violations.', [
    step('Reviews', 'Read tenant feedback', 'Check the rating and comment for this property.'),
    step('Report review', 'Flag a policy violation', 'If the review breaks a policy, select Report review and choose a reason.'),
    step('Submit report', 'Send the report', 'Add details that help the administrator verify the issue, then select Submit report. The review will show as Reported.'),
  ]);

  if (full) {
    add('property', 'Overview', 'Edit listing details, photos and the cover image.', [
      step('Edit property', 'Check the listing', 'In Overview, choose Edit property. Check the property name, contact details and house rules.'),
      step('Property photos', 'Update the photos', 'Choose Add photos or Replace. Select a thumbnail to preview it. Keep one to five photos and use Make cover to choose the first photo tenants see.'),
      step('Confirm and save', 'Review your changes', 'Check the listing and the cover photo, tick the confirmation box and select Confirm and save. The owner receives a notification.'),
    ], 'overview', 'Property information');
    add('reports', 'Overview', 'Check monthly collections and deposits.', [
      step('Financial report', 'Open the report', 'In Overview, select Financial report to view monthly collections for this property.'),
      step('Month', 'Choose the reporting month', 'Select a month to see verified receipts grouped by payment purpose and payment date in Philippine time.'),
      step('Total received', 'Read the total', 'The total includes deposits. Check the individual categories to see how much came from rent and utilities.'),
    ], 'overview', 'Financial report');
  }
  return guides;
}
