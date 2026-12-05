const DEFAULT_LIGHTHOUSE_PORT = 3107;

/**
 * Resolve and validate the local port used by both the build metadata and Lighthouse runner.
 * @param {Record<string, string | undefined>} [environment]
 */
export function resolveLighthousePort(environment = process.env) {
  const raw = environment.LIGHTHOUSE_PORT?.trim() || String(DEFAULT_LIGHTHOUSE_PORT);
  const port = Number(raw);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`LIGHTHOUSE_PORT must be an integer from 1 to 65535, got ${raw}.`);
  }
  return port;
}
