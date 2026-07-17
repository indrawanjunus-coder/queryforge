import app from "./app";
import { logger } from "./lib/logger";
import { initFolderSync, startScheduler } from "./lib/folderSync";
import { logActivity } from "./lib/activityLogger";
import { initPemasukanBahanBaku } from "./lib/seedPemasukanBahanBaku";

const rawPort = process.env["PORT"];

if (!rawPort) {
  throw new Error(
    "PORT environment variable is required but was not provided.",
  );
}

const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

// Run startup tasks then begin listening
Promise.all([initFolderSync(), initPemasukanBahanBaku()])
  .then(() => {
    // Start the scheduled-sync ticker; log each scheduled sync to activity_logs.
    // Callback is async — the scheduler awaits it and suppresses any errors.
    startScheduler(async (tableName, result) => {
      await logActivity({
        action: "SYNC_TABLE",
        category: "database",
        entityType: "table",
        entityName: tableName,
        details: {
          file: result.file,
          inserted: result.inserted,
          trigger: "scheduled",
          ok: result.ok,
          error: result.error ?? null,
        },
      });
    });

    app.listen(port, (err) => {
      if (err) {
        logger.error({ err }, "Error listening on port");
        process.exit(1);
      }
      logger.info({ port }, "Server listening");
    });
  })
  .catch((err) => {
    logger.error({ err }, "Startup failed");
    process.exit(1);
  });
