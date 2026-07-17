import app from "./app";
import { logger } from "./lib/logger";
import { initFolderSync } from "./lib/folderSync";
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
