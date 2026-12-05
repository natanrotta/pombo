import "reflect-metadata";
import "@core/container";
import { errorReporter, initErrorReporter } from "@core/service/error-reporter";

initErrorReporter();

import http from "node:http";
import { app } from "@core/http";
import { logger } from "@core/http/logger";
import { env } from "@core/config";
import { container } from "@core/container";
import { startBackgroundJobs } from "@core/service/background/background-jobs";
import {
  buildShutdownPlan,
  installGracefulShutdown,
} from "@core/service/lifecycle";

const server = http.createServer(app);

// A no-op until the jobs start.
let stopBackgroundJobs: () => Promise<void> = async () => {};

// Installed BEFORE boot so a crash during startup still tears down cleanly.
installGracefulShutdown({
  logger,
  timeoutMs: env.SHUTDOWN_TIMEOUT_MS,
  report: (error) => errorReporter.notify(error),
  plan: buildShutdownPlan({
    container,
    server,
    stopBackgroundJobs: () => stopBackgroundJobs(),
  }),
});

// The WhatsApp sessions live in apps/connector: nothing here opens a socket, so
// this process can restart at any time. The background loops keep their state
// in Postgres, so another process of the API can run them too.
stopBackgroundJobs = startBackgroundJobs();

server.listen(env.API_PORT, () => {
  logger.info(
    {
      port: env.API_PORT,
      environment: env.NODE_ENV,
      whatsappEnabled: env.WHATSAPP_ENABLED,
    },
    "Server started",
  );
});
