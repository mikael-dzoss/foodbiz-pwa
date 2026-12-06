import "server-only";
import { getServerEnv } from "./env";

/**
 * Returns whether beta demo mode is enabled on the server.
 * Read in Server Components and passed down to client components as a serializable prop.
 */
export function isBetaMode(): boolean {
  return getServerEnv().BETA_MODE;
}
