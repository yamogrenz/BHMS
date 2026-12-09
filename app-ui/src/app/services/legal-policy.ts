export const PRIVACY_NOTICE_VERSION = '2026-12-09.1';
export const TERMS_OF_USE_VERSION = '2026-12-09.1';
export const LEGAL_DOCUMENT_REVISION_DATE = 'December 9, 2026';
export const IDENTITY_CONSENT_VERSION = '2026-11-13.1';
export const PRIVACY_CONTACT = 'corelink.bhms@gmail.com';
export interface LegalAcknowledgment {
  privacyAcknowledged: boolean;
  privacyNoticeVersion: string;
  termsAccepted: boolean;
  termsVersion: string;
}
export function legalAcknowledgment(
  privacyAcknowledged: boolean,
  termsAccepted: boolean,
): LegalAcknowledgment {
  return {
    privacyAcknowledged,
    privacyNoticeVersion: PRIVACY_NOTICE_VERSION,
    termsAccepted,
    termsVersion: TERMS_OF_USE_VERSION,
  };
}
export interface LegalSection {
  id: string;
  title: string;
  paragraphs: string[];
}
export const PRIVACY_SECTIONS: LegalSection[] = [
  {
    id: 'operator',
    title: 'Who handles your data',
    paragraphs: [
      'KALIrent administration operates this boarding-house management system for tenants, property owners and administrators in Kalibo, Aklan. Contact ' +
        PRIVACY_CONTACT +
        ' for privacy questions and requests, including if you do not have an account.',
      'This notice explains our handling of personal data. Acknowledging it records that you have been given the notice; it is not blanket permission for every use of your information.',
    ],
  },
  {
    id: 'information',
    title: 'Information we collect',
    paragraphs: [
      'Account information includes your name, email, Philippine mobile number, role, optional profile photo, password hash, email-verification records and your privacy/terms acknowledgment history.',
      'Owners and managers provide identity and, where applicable, authorization documents for administrator verification. For property and room listings, we collect property details, addresses, contact details, room information and listing photos.',
      'Rental records include visit requests, bookings, accepted reservation and cancellation terms, leases, payment details, receipt images, payment acknowledgments, refund records, utility charges and maintenance reports. Messages and support requests may include text, photos and videos.',
      'Security records include session/device information, browser information, request/network information used for security and rate limiting, and authentication/audit events. The application uses session cookies and browser storage for sign-in, preferences and activity indicators.',
    ],
  },
  {
    id: 'purposes',
    title: 'Why we use it',
    paragraphs: [
      'We use necessary account and rental information to provide account access, directory and booking functions, manage tenancies, reconcile payments, answer support requests and send operational verification, invitation and account/rental notifications.',
      'We use security and audit information to prevent misuse, protect accounts and investigate incidents. Administrators review property submissions before owners can add rooms. Public listings depend on property approval, property availability and room listing settings. Owners or administrators review booking requests.',
      'Processing may rely on steps you request before a contract, performing an agreement, applicable legal obligations or legitimate interests assessed against your rights. Some records, such as government-issued identifiers, need a lawful basis applicable to sensitive information. We request specific permission before collecting owner identity-verification documents. If a use relies on consent, you may contact us to withdraw it; we will explain any separate lawful basis requiring continued retention or use.',
      'We do not ask you to consent to optional marketing as part of registration. A new optional use requiring consent must have a separate choice.',
    ],
  },
  {
    id: 'access',
    title: 'Who can see information',
    paragraphs: [
      'Approved property/room listing information and listing photos can appear in the public directory. Do not put IDs, receipts, private contact details or unrelated personal information in public listing descriptions or photos.',
      'Tenants and the relevant property owner can access the booking, lease, payment and maintenance information needed for their tenancy. Direct messages and attachments are ordinarily available to conversation participants. Support conversations are available to the requester and authorized administrators; internal support notes are restricted to administrators.',
      'Owner identity and authorization documents are restricted to the applicant and authorized administrators. Previously submitted permit details and document photos remain private. Within KALIrent, access is limited to the property owner and authorized administrators. Authorized administrators may access records to perform their duties and investigate problems.',
      'Hosting, database/storage and transactional-email providers may process information needed to run the system. External payment services handle transfers made to an owner; KALIrent records payment evidence and owner verification and does not itself transfer those funds. We may disclose information when required by law or necessary to establish or defend lawful claims.',
    ],
  },
  {
    id: 'retention',
    title: 'Retention and deletion',
    paragraphs: [
      'We retain operational records for active accounts, ongoing tenancies, payment reconciliation, unresolved support matters and disputes, and applicable legal obligations. Closing an account does not necessarily erase linked lease, payment or audit history. Contact us to request deletion or ask which records are retained and why; we will assess each request against the purpose and lawful retention requirements.',
      'Previous permit records are kept as part of the property review history. Retention depends on whether they are needed for the original review, an unresolved dispute or an applicable legal obligation. You may contact us to ask about a record or request deletion.',
      'Authentication events are scheduled for cleanup after 90 days and expired sessions after 30 days. Verification and recovery challenges have limited validity and expired authentication records are cleaned up by background tasks. Cleanup depends on the scheduled tasks running.',
      'Replacing an owner verification document removes its previous live copy; review events keep decisions and reasons. Copies may remain in protected backups until those backups are retired under the recovery/retention process. Administrators must review backup retention and access as part of operation.',
    ],
  },
  {
    id: 'security',
    title: 'Protection and your responsibilities',
    paragraphs: [
      'The system uses access controls, password hashing, authenticated document access and upload validation. Large photos are resized/compressed before upload where needed. Protect your password, authenticator and recovery codes, and avoid sending unrelated financial or identity details in messages and receipts. No online system can guarantee absolute security.',
    ],
  },
  {
    id: 'rights',
    title: 'Your choices and rights',
    paragraphs: [
      'Subject to applicable Philippine law, you may request information about processing, access or correction, object to processing, withdraw consent where it is the basis, and request erasure, blocking or portability where applicable. Some records may need to be retained for a lawful reason.',
      'Email ' +
        PRIVACY_CONTACT +
        ' with your request. Provide enough detail to identify the account and request, but do not email passwords, authenticator codes or unnecessary ID copies. We may request proportionate identity verification before releasing or changing account information. You can also raise a concern with the Philippine National Privacy Commission.',
    ],
  },
  {
    id: 'updates',
    title: 'Notice updates',
    paragraphs: [
      'The version and revision date are shown on this page. We will notify affected users of material changes before they take effect through the system or operational account contact channels. A notice update does not itself create consent to an unrelated new purpose. Any new consent-based use requires an appropriate separate choice.',
    ],
  },
];
export const TERMS_SECTIONS: LegalSection[] = [
  {
    id: 'service',
    title: 'Using KALIrent',
    paragraphs: [
      'KALIrent administration provides account, property-directory, booking, tenancy, communication and payment-record tools. These Terms of Use govern use of the system. A lease, property rules and reservation/cancellation terms are separate agreements that you must review before accepting. These terms do not waive rights provided by applicable law.',
    ],
  },
  {
    id: 'accounts',
    title: 'Accounts and access',
    paragraphs: [
      'Provide accurate information, use an account only as authorized, protect credentials and verification codes, and report suspected misuse. Owners/managers must be authorized to list and manage their properties. Administrative access must be used only for authorized system duties. Do not access another person’s records without permission or bypass security controls.',
    ],
  },
  {
    id: 'records',
    title: 'Bookings, payments and records',
    paragraphs: [
      'A booking request does not guarantee a spot. Acceptance depends on review, availability and the stated reservation requirements. Review the amount, payment window, refund/cancellation rules and lease terms before proceeding.',
      'Pay through the owner’s stated external method and provide genuine evidence. KALIrent records payment verification, acknowledgments and external refunds; it does not itself move the money. Confirm a refund only after returning the funds. Existing financial and tenancy records may be preserved for reconciliation, disputes and lawful obligations.',
    ],
  },
  {
    id: 'content',
    title: 'Uploads and communication',
    paragraphs: [
      'Upload only material you are authorized to share. Keep public listing photos free from private documents. Do not submit false permits, IDs or receipts, impersonate someone, harass users, distribute unlawful content or upload malicious files. Photos/video must meet the system’s supported formats and processing limits.',
    ],
  },
  {
    id: 'owners',
    title: 'Owner and tenant responsibilities',
    paragraphs: [
      'Owners may submit a property without uploading a Mayor\'s Permit. A KALIrent administrator must approve the property before the owner can add rooms. This approval applies only to the platform. Owners remain responsible for obtaining and maintaining permits required by applicable laws and ordinances, keeping listings accurate, providing rental services, meeting agreed payment/refund obligations and responding to tenant concerns. Tenants must provide accurate requests and follow their accepted agreements.',
    ],
  },
  {
    id: 'support',
    title: 'Problems, privacy and changes',
    paragraphs: [
      'Use KALIrent Support for account or platform issues. For privacy matters, review the separate Privacy Notice or email ' +
        PRIVACY_CONTACT +
        '. Access may be restricted to protect accounts, investigate misuse or enforce legitimate system rules, subject to applicable rights.',
      'We may update these terms as the service changes. Material changes should be communicated and the current version made available for review. Your acknowledgment history records versions you accepted; it does not replace a separate lease or consent for a specific data-processing purpose.',
    ],
  },
];
