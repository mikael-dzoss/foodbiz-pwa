#!/usr/bin/env node
// Idempotent installer/migrator for Antigravity's `~/.gemini/config/mcp_config.json`.
//
// Wires Stitch through `scripts/stitch-mcp-bridge.mjs` using `env.STITCH_API_KEY` only (removing
// any legacy direct `serverUrl`/`headers` entry) and preserves unrelated MCP servers. Safe to run
// from `.devcontainer/post-create.sh` or manually on any new/clean host.
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { DEFAULT_TIMEOUT_MS, parseTimeoutMs } from "./stitch-mcp-bridge.mjs";

export const DEFAULT_CONFIG_PATH = join(homedir(), ".gemini", "config", "mcp_config.json");
export const DEFAULT_VERCEL_MCP_URL = "https://mcp.vercel.com";
export const DEFAULT_SUPABASE_MCP_URL = "https://mcp.supabase.com/mcp";
export const SUPABASE_MCP_FEATURES = "database,debugging,development,docs";
const SUPABASE_PROJECT_REF_RE = /^[a-z0-9]{20}$/;

/**
 * Pure config builder: merges the Stitch stdio bridge (and optional Vercel / read-only Supabase
 * servers) into an existing Antigravity `mcp_config.json` object without mutating `existing`.
 * @param {Record<string, unknown> | null | undefined} existing
 * @param {{
 *   repoRoot: string,
 *   stitchApiKey?: string,
 *   vercelApiToken?: string,
 *   supabaseMcpToken?: string,
 *   supabaseProjectRef?: string,
 *   timeoutMs?: number,
 * }} options
 */
export function buildMcpConfig(
  existing,
  {
    repoRoot,
    stitchApiKey,
    vercelApiToken,
    supabaseMcpToken,
    supabaseProjectRef,
    timeoutMs = DEFAULT_TIMEOUT_MS,
  },
) {
  const existingRoot = existing && typeof existing === "object" ? existing : {};
  const existingServers =
    existingRoot.mcpServers && typeof existingRoot.mcpServers === "object"
      ? /** @type {Record<string, Record<string, unknown>>} */ (existingRoot.mcpServers)
      : {};

  const nextServers = { ...existingServers };
  const warnings = [];

  const prevStitch = existingServers.stitch;
  const prevStitchEnv =
    prevStitch && typeof prevStitch.env === "object" && prevStitch.env !== null
      ? /** @type {Record<string, unknown>} */ (prevStitch.env)
      : {};
  const prevStitchHeaders =
    prevStitch && typeof prevStitch.headers === "object" && prevStitch.headers !== null
      ? /** @type {Record<string, unknown>} */ (prevStitch.headers)
      : {};

  const resolvedStitchKey =
    (typeof stitchApiKey === "string" && stitchApiKey.trim()) ||
    (typeof prevStitchEnv.STITCH_API_KEY === "string" && prevStitchEnv.STITCH_API_KEY.trim()) ||
    (typeof prevStitchHeaders["X-Goog-Api-Key"] === "string" &&
      prevStitchHeaders["X-Goog-Api-Key"].trim()) ||
    "";

  const bridgePath = resolve(repoRoot, "scripts", "stitch-mcp-bridge.mjs");
  const normalizedTimeout = parseTimeoutMs(timeoutMs, DEFAULT_TIMEOUT_MS);

  let configuredStitch = false;
  if (resolvedStitchKey) {
    nextServers.stitch = {
      disabled: false,
      command: "node",
      args: [bridgePath],
      env: {
        STITCH_API_KEY: resolvedStitchKey,
        STITCH_TIMEOUT_MS: String(normalizedTimeout),
      },
    };
    configuredStitch = true;
  } else {
    warnings.push(
      "STITCH_API_KEY is not set (and no existing Stitch key was found); skipped configuring Stitch MCP.",
    );
  }

  let configuredVercel = false;
  const trimmedVercel = typeof vercelApiToken === "string" ? vercelApiToken.trim() : "";
  if (trimmedVercel) {
    nextServers.vercel = {
      disabled: false,
      headers: {
        Authorization: `Bearer ${trimmedVercel}`,
      },
      serverUrl: DEFAULT_VERCEL_MCP_URL,
    };
    configuredVercel = true;
  }

  let configuredSupabase = false;
  const trimmedSupabaseToken = typeof supabaseMcpToken === "string" ? supabaseMcpToken.trim() : "";
  const trimmedSupabaseRef =
    typeof supabaseProjectRef === "string" ? supabaseProjectRef.trim() : "";
  if (trimmedSupabaseToken && trimmedSupabaseRef) {
    if (SUPABASE_PROJECT_REF_RE.test(trimmedSupabaseRef)) {
      nextServers.supabase = {
        disabled: false,
        headers: {
          Authorization: `Bearer ${trimmedSupabaseToken}`,
        },
        serverUrl: `${DEFAULT_SUPABASE_MCP_URL}?project_ref=${encodeURIComponent(trimmedSupabaseRef)}&read_only=true&features=${SUPABASE_MCP_FEATURES}`,
      };
      configuredSupabase = true;
    } else {
      delete nextServers.supabase;
      warnings.push(
        "SUPABASE_MCP_PROJECT_REF must be a 20-character lowercase alphanumeric project ref; skipped configuring Supabase MCP.",
      );
    }
  } else if (trimmedSupabaseToken) {
    delete nextServers.supabase;
    warnings.push(
      "SUPABASE_MCP_TOKEN is set without SUPABASE_MCP_PROJECT_REF; skipped configuring Supabase MCP.",
    );
  } else if (trimmedSupabaseRef) {
    delete nextServers.supabase;
    warnings.push(
      "SUPABASE_MCP_PROJECT_REF is set without SUPABASE_MCP_TOKEN; skipped configuring Supabase MCP.",
    );
  }

  return {
    config: {
      ...existingRoot,
      mcpServers: nextServers,
    },
    configuredStitch,
    configuredVercel,
    configuredSupabase,
    bridgePath,
    warnings,
  };
}

/**
 * Reads, updates, and writes `~/.gemini/config/mcp_config.json` with `0600` permissions.
 * @param {{
 *   configPath?: string,
 *   repoRoot?: string,
 *   env?: Record<string, string | undefined>,
 *   timeoutMs?: number,
 * }} [options]
 */
export function installAgyMcp({
  configPath = DEFAULT_CONFIG_PATH,
  repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), ".."),
  env = process.env,
  timeoutMs,
} = {}) {
  let existing = {};
  if (existsSync(configPath)) {
    const raw = readFileSync(configPath, "utf8").trim();
    if (raw) {
      existing = JSON.parse(raw);
    }
  }

  const effectiveTimeout = parseTimeoutMs(timeoutMs ?? env.STITCH_TIMEOUT_MS, DEFAULT_TIMEOUT_MS);
  const result = buildMcpConfig(existing, {
    repoRoot,
    stitchApiKey: env.STITCH_API_KEY,
    vercelApiToken: env.VERCEL_API_TOKEN,
    supabaseMcpToken: env.SUPABASE_MCP_TOKEN,
    supabaseProjectRef: env.SUPABASE_MCP_PROJECT_REF,
    timeoutMs: effectiveTimeout,
  });

  if (
    result.configuredStitch ||
    result.configuredVercel ||
    result.configuredSupabase ||
    !existsSync(configPath)
  ) {
    mkdirSync(dirname(configPath), { recursive: true });
    writeFileSync(configPath, `${JSON.stringify(result.config, null, 2)}\n`, { mode: 0o600 });
    chmodSync(configPath, 0o600);
  }

  return { ...result, configPath };
}

/**
 * Parses CLI flags: `--config <path>`, `--repo-root <path>`, `--timeout-ms <ms>`.
 * @param {string[]} argv
 */
export function parseArgs(argv) {
  const value = (flag) => {
    const idx = argv.indexOf(flag);
    return idx !== -1 && idx + 1 < argv.length ? argv[idx + 1] : undefined;
  };
  return {
    configPath: value("--config"),
    repoRoot: value("--repo-root"),
    timeoutMs: value("--timeout-ms") ? parseTimeoutMs(value("--timeout-ms")) : undefined,
  };
}

const isMain =
  Boolean(process.argv[1]) && resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  const args = parseArgs(process.argv.slice(2));
  const res = installAgyMcp({
    ...(args.configPath ? { configPath: resolve(args.configPath) } : {}),
    ...(args.repoRoot ? { repoRoot: resolve(args.repoRoot) } : {}),
    ...(args.timeoutMs !== undefined ? { timeoutMs: args.timeoutMs } : {}),
  });
  for (const warning of res.warnings) {
    process.stderr.write(`[setup-agy-mcp] Warning: ${warning}\n`);
  }
  const configured = [
    res.configuredStitch ? `stitch (stdio -> ${res.bridgePath})` : null,
    res.configuredVercel ? "vercel" : null,
    res.configuredSupabase ? "supabase (read-only)" : null,
  ].filter(Boolean);
  if (configured.length > 0) {
    process.stdout.write(`[setup-agy-mcp] Updated ${res.configPath}: ${configured.join(", ")}\n`);
  }
}
