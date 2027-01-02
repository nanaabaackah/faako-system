import { safeErrorFields } from "./safe-error-log.js";

// After an unhandled rejection or exception the process is in an unknown
// state, so it logs the error class and code only, then exits with code 1 so
// Railway restarts it (restart policy ON_FAILURE). Node's default handling
// would print the full message and stack, which can contain personal data or
// connection details. The short pause lets the log line leave the process.
export function installProcessFailureHandlers({ logger, service, processRef = process, exit = (code) => processRef.exit(code), pauseMs = 100 }) {
  let exiting = false;
  const fail = (eventName) => (error) => {
    if (exiting) return;
    exiting = true;
    processRef.exitCode = 1;
    try {
      (logger?.fatal || logger?.error)?.call(logger, { eventName, service, ...safeErrorFields(error) }, "Unexpected failure; exiting for a restart");
    } catch {
      // Logging must never keep a broken process alive.
    }
    setTimeout(() => exit(1), pauseMs);
  };
  const handlers = {
    unhandledRejection: fail("process.unhandled_rejection"),
    uncaughtException: fail("process.uncaught_exception"),
  };
  for (const [event, handler] of Object.entries(handlers)) processRef.on(event, handler);
  return () => { for (const [event, handler] of Object.entries(handlers)) processRef.removeListener(event, handler); };
}
