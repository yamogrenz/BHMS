// Manual recovery for existing opted-in subscriptions only. No new subscriptions
// are created. --retry-now bypasses backoff, not availability or consent checks.
const db=require('../../src/config/database');
const {processWaitlist}=require('../../src/features/rooms/room-waitlist');
const {mailConfigured}=require('../../src/features/invitations/invitation-mail');
async function main(){
  try {
    if(!mailConfigured()){console.error('Availability email configuration is missing.');process.exitCode=1;return;}
    const result=await processWaitlist(db,{retryNow:process.argv.includes('--retry-now')});
    console.log(`Availability emails accepted: ${result.sent}. Failed attempts: ${result.failed}.`);
    if(result.failed){
      const errors=await db.query("SELECT last_error_code,COUNT(*)::int AS subscriptions FROM room_availability_waitlist WHERE status='waiting' AND last_error_code IS NOT NULL GROUP BY last_error_code");
      console.log(JSON.stringify(errors.rows));process.exitCode=1;
    }
  }catch{console.error('Could not process availability email subscriptions. Check the migration and database connection.');process.exitCode=1;}
  finally{await db.end();}
}
main();
