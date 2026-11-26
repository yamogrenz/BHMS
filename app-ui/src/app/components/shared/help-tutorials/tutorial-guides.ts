export interface TutorialTarget { destination: string; feature: string; }
export interface TutorialStep { title: string; text: string; highlight: string; note?: string; target?: TutorialTarget | null; }
export interface TutorialGuide { id: string; title: string; description: string; destination: string; feature: string; steps: TutorialStep[]; }
const s = (title: string, text: string, highlight: string, note?: string): TutorialStep => ({title, text, highlight, note});
export function tutorialGuides(role: 'owner' | 'tenant'): TutorialGuide[] {
  const guides: TutorialGuide[] = role === 'tenant' ? [
    {id:'find',title:'Find and save a room',description:'Compare rooms and keep your favorites.',destination:'browse',feature:'Browse rooms',steps:[
      s('Explore listings','Open Browse rooms. Choose Rooms or Properties to decide how you want to explore.','Browse rooms'),
      s('Narrow your search','Use filters and search to find a suitable location, room type and budget.','Filters and search'),
      s('Read the details','Select a room to review photos, price, capacity, deposits and property rules. Transient availability depends on your stay dates.','Room details'),
      s('Keep a favorite','Press the bookmark icon. You can find the room again in Saved rooms.','Save room'),
    ]},
    {id:'visit',title:'Request a visit',description:'Arrange a viewing with the owner.',destination:'visits',feature:'My visit requests',steps:[
      s('Choose a room','In Browse rooms, select Request visit on the room you want to see.','Request visit'),
      s('Pick your schedule','Choose your preferred visit date and time. Add an optional message for the owner.','Visit date and time'),
      s('Send the request','Check the details and send your visit request. A visit does not reserve the room.','Send visit request'),
      s('Check for a response','Open My visit requests for status updates. Open the record to read details or use the message icon to contact the owner.','My visit requests'),
    ]},
    {id:'booking',title:'Request a booking',description:'Send your move-in plans for review.',destination:'bookings',feature:'My bookings',steps:[
      s('Enter move-in details','Choose Request booking on a room. Enter your move-in date and stay details. For transient rooms, also select the time, days of stay and guests.','Move-in details'),
      s('Review price and rules','Check the price, deposits, cancellation policy and property rules. Select the required acknowledgments after reading them.','Review booking'),
      s('Send the request','Send your request for owner review. No payment is collected when you send a request.','Send booking request'),
      s('Follow the next action','Open the record in My bookings. If the owner requests a reservation payment, follow the instructions and displayed deadline.','My bookings'),
    ]},
    {id:'reservation',title:'Pay a reservation',description:'Submit proof before the displayed deadline.',destination:'bookings',feature:'My bookings',steps:[
      s('Open the accepted booking','Select the booking marked Awaiting payment. Read the exact amount, deadline and cancellation terms.','Awaiting payment'),
      s('Check the recipient','Use the receiving details shown for this booking. Confirm the recipient and amount in your payment app before sending money.','Receiving details'),
      s('Submit proof','After paying, upload a clear receipt and enter the requested details before the displayed deadline.','Submit payment proof','Proof still needs owner verification. Contact the owner promptly if you paid but cannot submit proof.'),
      s('Check the result','Check the booking status for verification or a correction request. Follow the instructions shown on your record.','Payment review'),
    ]},
    {id:'payments',title:'Payments and acknowledgments',description:'Review bills, receipts and payment history.',destination:'payments',feature:'Payments',steps:[
      s('Check what is due','Open Payments to review outstanding rent, utilities and room deposits separately.','Outstanding balance'),
      s('Submit a receipt','Open the relevant bill. Follow its receiving instructions, then enter payment details and upload proof after paying.','Payment details'),
      s('Track the review','Pending proof needs owner review. A Paid status means that the payment was confirmed.','Payment history'),
      s('Keep your acknowledgment','Open a confirmed payment for its acknowledgment and available download or print actions. Privacy acknowledgments are under Profile > Privacy and terms.','View acknowledgment'),
    ]},
    {id:'stay',title:'Leases and maintenance',description:'Read your lease and report room issues.',destination:'leases',feature:'My leases',steps:[
      s('Read your lease','Open Leases and select a record to check tenancy dates, rent and available contract details.','My leases'),
      s('Contact the owner','Use the message icon in the relevant record or open Messages for questions about your stay.','Messages'),
      s('Report a repair','In Maintenance, select New request. Choose the room, describe the issue and attach useful photos.','New request'),
      s('Track the repair','Open your maintenance record for updates. Use KALIrent Support for problems with the platform.','Maintenance'),
    ]},
  ] : [
    {id:'identity',title:'Complete owner verification',description:'Verify your email and government-issued ID.',destination:'onboarding',feature:'Owner verification',steps:[
      s('Verify your email','Open Owner verification and enter the verification code sent to your account email.','Verify email'),
      s('Confirm your role','Under Identity details, check that Your role shows Property owner. Authorized managers join through an invitation from the owner.','Your role'),
      s('Upload your ID','Read Document privacy and give consent to enable uploads. Add a clear photo of your own government-issued ID with the name, photo and edges visible.','Your government-issued ID'),
      s('Submit for review','Confirm the details and submit your application. Check for approval or correction requests before setting up a property.','Submit for review'),
    ]},
    {id:'property',title:'Add a property and permit',description:'Submit a complete property for review.',destination:'properties',feature:'Properties',steps:[
      s('Enter property details','Select Add property. Enter location, contact details, property rules and listing photos.','Add property'),
      s('Save or continue','Use Save draft to continue later, or proceed to Mayor’s Permit when the required details are complete.','Next: Mayor’s Permit'),
      s('Upload the permit','Upload readable permit photos and match the fields to your document. Check the year and displayed expiry date.','Mayor’s Permit'),
      s('Follow the review','Submit for approval and check the property and permit statuses. Provide corrections or a current permit when requested.','Submit for approval','Public visibility also depends on approval, a valid verified permit and listing settings.'),
    ]},
    {id:'rooms',title:'Add rooms and set visibility',description:'Publish clear pricing and room information.',destination:'rooms',feature:'Rooms',steps:[
      s('Enter room details and visibility','Select Add room. Choose an approved property, then enter the room number, type and capacity. Under Listing visibility, choose Public for browsing or Hidden for your inventory.','Listing visibility'),
      s('Set pricing and terms','Enter the monthly or daily rate. Review deposits, reservation payment, payment window and cancellation policy.','Pricing'),
      s('Review photos and save','In Photos & review, use Choose room photos to add at least one photo for a public listing. You can save a hidden room without photos. Check the summary, then select Add room.','Choose room photos'),
      s('Publish a hidden room','In Rooms, edit the room. Keep or upload at least one room photo before saving it as Public. The property also needs approval and a valid verified permit to appear in browsing.','Listing visibility','Hiding a room keeps its existing bookings and leases accessible.'),
    ]},
    {id:'managers',title:'Invite a property manager',description:'Give a manager access to a specific property.',destination:'property-team',feature:'Property team & access',steps:[
      s('Open the property team','From Profile, open Property team & access. Select the property you want to share, then open Team and select Invite manager.','Invite manager'),
      s('Set the manager’s access','Enter the manager’s email and choose the Allowed actions they need. You can set an access end date. Confirm that you authorize the selected actions for this property, then select Send invitation.','Send invitation'),
      s('Have the manager accept','The manager opens the email link and uses the invited email to sign in or create a manager account. If verification is required, they submit their own government-issued ID and your signed authorization for approval before accepting.','Accept manager invitation'),
      s('Manage access','Check Pending invitations in Team. After the manager accepts, open Permissions to change their access or Revoke to remove it. Revoking access preserves the property’s records.','Permissions'),
    ]},
    {id:'bookings',title:'Review bookings and payments',description:'Accept requests and verify payment proof.',destination:'bookings',feature:'Bookings',steps:[
      s('Review the request','Open a booking to check dates, capacity, agreed price and the tenant’s move-in plans.','Booking details'),
      s('Accept or decline','Accept a suitable request or decline with a reason. If reservation payment is required, acceptance starts the displayed payment window.','Accept request'),
      s('Verify money received','Review payment proof and confirm the actual money received in your account before marking it paid.','Review payment','A receipt image alone does not prove the money reached your account.'),
      s('Follow the status','Prepare the room after confirmation and review the lease. Follow the record’s available actions for cancellation and refund handling.','Confirmed booking'),
    ]},
    {id:'accounts',title:'Receiving accounts and utilities',description:'Set receiving details and split monthly bills.',destination:'payments',feature:'Payments',steps:[
      s('Set receiving details','In Payments, open Receiving accounts. Add supported GCash or bank receiving details for your tenants.','Receiving accounts'),
      s('Check account information','Verify the account name and number before saving. Never enter bank passwords, PINs or one-time codes.','Save receiving details'),
      s('Create a utility bill','Open Utility bills and select Create bill. Choose a room and month, enter electricity and water totals, and add bill photos if available.','Create bill'),
      s('Review the split','Check the included tenants and their shares before confirming. Open the bill record later for its details and payment statuses.','Review split'),
    ]},
    {id:'leases',title:'Leases and maintenance',description:'Keep tenancy records and repairs up to date.',destination:'leases',feature:'Leases',steps:[
      s('Review the tenancy','Open a lease record to check dates, rent, occupants and available contract information.','Lease details'),
      s('Update carefully','Use the available lease actions to update supported details. Review changes before saving and keep the tenant informed.','Review changes'),
      s('Review repairs','In Maintenance, open a request to see the issue, priority, room and attached photos.','Review request'),
      s('Track the work','Update repair progress and resolution using the available actions. Contact the tenant through Messages when you need more information.','Maintenance'),
    ]},
  ];
  // Some guides span multiple tabs. Each step must link to the feature it describes.
  const browse = {destination:'browse', feature:'Browse rooms'};
  const maintenance = {destination:'maintenance', feature:'Maintenance'};
  const messages = {destination:'messages', feature:'Messages'};
  const targets: Record<string, (TutorialTarget | undefined)[]> = role === 'tenant' ? {
    find: [browse, browse, browse, {destination:'saved', feature:'Saved rooms'}],
    visit: [browse, browse, browse],
    booking: [browse, browse, browse],
    stay: [undefined, messages, maintenance, maintenance],
  } : {
    leases: [undefined, undefined, maintenance, maintenance],
  };
  return guides.map(guide => ({...guide, steps: guide.steps.map((step, index) => ({...step, target: targets[guide.id]?.[index]}))}));
}
export function quickTour(role: 'owner' | 'tenant'): TutorialGuide {
  const tour: TutorialGuide = {id:'quick-tour',title:'Your quick tour',description:'Get to know your workspace.',destination:'overview',feature:'Overview',steps: role === 'owner' ? [
    s('Start with your overview','See collections, room capacity and requests that need attention.','Overview'),
    s('Set up your listings','Complete owner verification, add a property and permit, then add rooms. Include at least one photo for each room you list publicly.','Properties and Rooms'),
    s('Manage requests and payments','Review visits and bookings. Configure Receiving accounts in Payments before requesting money.','Bookings and Payments'),
    s('Find help anytime','Reopen these guides from Profile > Help & tutorials. Use KALIrent Support for platform questions.','Help & tutorials'),
  ] : [
    s('Start with your overview','See your room, upcoming dates, payment reminders and open requests.','Overview'),
    s('Find your next room','Browse rooms, save favorites and request a visit or booking. Read rules and terms before sending a request.','Browse rooms'),
    s('Track your requests','Check owner responses in My bookings and My visit requests. Follow payment instructions and submit proof before the displayed deadline.','My bookings'),
    s('Manage your stay','Use Payments, Leases and Maintenance. Reopen guides anytime from Profile > Help & tutorials.','Help & tutorials'),
  ]};
  tour.steps[1].target = role === 'owner' ? {destination:'properties', feature:'Properties'} : {destination:'browse', feature:'Browse rooms'};
  tour.steps[2].target = {destination:'bookings', feature:role === 'owner' ? 'Bookings' : 'My bookings'};
  tour.steps[3].target = null; // Already inside Help & tutorials; no unrelated navigation.
  return tour;
}
