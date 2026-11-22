require("./config/environment");
require("./config/security-environment").validate();
const app = require("./app");

const port = process.env.PORT || 5000;
let stopWorker;
let stopOwnerMail;
let stopAuthMail;
let stopReservations;
let stopPermits;
let server;
let closing = false;
function startApi() {
  if (closing) return;
  server = app.listen(port, (error) => {
    if (error) {
      console.error(
        error.code === "EADDRINUSE"
          ? `Cannot start API: port ${port} is already in use. Stop the existing backend before restarting.`
          : `Cannot start API listener (${error.code || "LISTEN_FAILED"}).`,
      );
      process.exitCode = 1;
      void require("./config/database")
        .end()
        .catch(() => {});
      return;
    }
    console.log(`Server running on port ${port}`);
    require('./shared/system-logger').configure(require('./config/database'));
    stopPermits = require("./features/properties/permit-compliance").start(
      require("./config/database"),
    );
    stopReservations =
      require("./features/bookings/reservation-payments").start(
        require("./config/database"),
      );
    stopWorker = require("./features/rooms/room-waitlist").startWaitlistWorker(
      require("./config/database"),
    );
    stopAuthMail = require("./features/auth/auth-mail").start(
      require("./config/database"),
    );
    stopOwnerMail =
      require("./features/auth/owner-onboarding").startOwnerMailWorker(
        require("./config/database"),
      );
  });
}
if (process.env.NODE_ENV === "production") {
  require("./shared/schema-readiness")
    .assertSchemaReady(require("./config/database"))
    .then(startApi)
    .catch((error) => {
      console.error(
        JSON.stringify({
          event: "startup_schema_not_ready",
          code: error.code || "SCHEMA_NOT_READY",
          migration: error.migration || null,
        }),
      );
      process.exitCode = 1;
      void require("./config/database")
        .end()
        .catch(() => {});
    });
} else startApi();
function shutdown() {
  if (closing) return;
  closing = true;
  stopWorker?.();
  stopOwnerMail?.();
  stopAuthMail?.();
  stopReservations?.();
  stopPermits?.();
  const finish = () =>
    require("./config/database")
      .end()
      .finally(() => {
        process.exitCode = 0;
      });
  if (server) server.close(finish);
  else finish();
  setTimeout(() => process.exit(1), 10000).unref();
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
