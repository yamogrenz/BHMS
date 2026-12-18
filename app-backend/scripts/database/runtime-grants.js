// Include trigger and ON CONFLICT writes. New tables require an explicit decision.
const groups = {
  SELECT: 'schema_migrations owner_payment_accounts owner_linked_payment_accounts payment_gateway_attempts auth_passkeys',
  'SELECT,INSERT': `account_legal_acknowledgments lease_change_events lease_lifecycle_events
    owner_application_events payment_acknowledgment_items payment_acknowledgments payment_audit_events
    property_permit_events property_team_events property_team_notes property_team_record_refs
    reservation_audit_events room_utility_bill_photos room_utility_bills room_utility_charges`,
  'SELECT,INSERT,DELETE': `auth_events boarding_house_amenities images maintenance_request_events
    maintenance_request_photos owner_application_documents owner_lease_archives
    system_error_events system_log_access_events tenant_saved_rooms`,
  'SELECT,INSERT,UPDATE': `account_notifications chat_inbox_state chat_messages dashboard_revisions
    notification_snapshots owner_email_verifications owner_onboarding_mail password_resets payments
    property_manager_invitations property_memberships property_permit_submissions property_review_reports
    property_reviews property_team_messages property_team_tab_reads property_team_threads
    room_availability_waitlist support_messages support_reads support_tickets tenant_lease_invitations`,
  'SELECT,INSERT,UPDATE,DELETE': `amenities auth_challenges auth_mail_outbox auth_proofs auth_rate_limits
    auth_registrations auth_sessions boarding_houses bookings chat_conversations leases maintenance_requests
    message_video_uploads property_drafts room_images rooms users visit_requests`,
};
const quote = name => '"' + name.replaceAll('"', '""') + '"';
async function runtimeGrants(client, username) {
  if (!username) throw Error('A separate DB_USER is required.');
  const role = quote(username);
  const { rows: [user] } = await client.query(
    'SELECT rolsuper,rolname=current_user AS self FROM pg_roles WHERE rolname=$1', [username]);
  if (!user || user.rolsuper || user.self) throw Error('Choose a dedicated runtime role.');
  await client.query('GRANT USAGE ON SCHEMA public TO ' + role);
  await client.query('ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM ' + role);
  await client.query('ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM ' + role);
  await client.query('REVOKE ALL ON ALL TABLES IN SCHEMA public FROM ' + role);
  await client.query('REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM ' + role);
  for (const [permissions, names] of Object.entries(groups)) {
    const tables = names.split(/\s+/).map(name => 'public.' + quote(name));
    await client.query('GRANT ' + permissions + ' ON ' + tables.join(',') + ' TO ' + role);
  }
  await client.query('GRANT SELECT ON public.admin_system_log_entries TO ' + role);
  // PostgreSQL requires UPDATE on at least one column for SELECT FOR UPDATE.
  await client.query('GRANT UPDATE (id) ON public.room_utility_charges TO ' + role);
  // Sequence reads are also needed for backup jobs using the restricted login.
  await client.query('GRANT USAGE,SELECT ON ALL SEQUENCES IN SCHEMA public TO ' + role);
}
async function apply() {
  process.env.KALIRENT_DATABASE_ADMIN = '1';
  const db = require('../../src/config/database');
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    await runtimeGrants(client, process.env.DB_USER);
    await client.query('COMMIT');
    console.log('Runtime database permissions applied.');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
    await db.end();
  }
}
module.exports = { runtimeGrants };
if (require.main === module) apply().catch(e => {
  console.error('Permission setup failed', e.code || 'check runtime role');
  process.exitCode = 1;
});
