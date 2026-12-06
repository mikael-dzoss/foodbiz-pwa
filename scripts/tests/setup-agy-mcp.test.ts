// @vitest-environment node
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { buildMcpConfig, installAgyMcp, parseArgs } from "../setup-agy-mcp.mjs";

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "setup-agy-mcp-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

describe("parseArgs", () => {
  it("parses --config, --repo-root, and --timeout-ms flags", () => {
    expect(
      parseArgs([
        "--config",
        "/tmp/mcp.json",
        "--repo-root",
        "/workspaces/foodbiz-pwa",
        "--timeout-ms",
        "150000",
      ]),
    ).toEqual({
      configPath: "/tmp/mcp.json",
      repoRoot: "/workspaces/foodbiz-pwa",
      timeoutMs: 150_000,
    });
  });
});

describe("buildMcpConfig", () => {
  it("creates a clean-host config using env.STITCH_API_KEY only and preserves unrelated servers", () => {
    const existing = {
      mcpServers: {
        custom: { command: "echo", args: ["hi"] },
      },
    };
    const res = buildMcpConfig(existing, {
      repoRoot: "/workspaces/foodbiz-pwa",
      stitchApiKey: "test-stitch-api-key",
      vercelApiToken: "test-vercel-token",
      timeoutMs: 180_000,
    });

    expect(res.configuredStitch).toBe(true);
    expect(res.configuredVercel).toBe(true);
    expect(res.warnings).toEqual([]);
    expect(res.config.mcpServers.custom).toEqual({ command: "echo", args: ["hi"] });
    expect(res.config.mcpServers.stitch).toEqual({
      disabled: false,
      command: "node",
      args: ["/workspaces/foodbiz-pwa/scripts/stitch-mcp-bridge.mjs"],
      env: {
        STITCH_API_KEY: "test-stitch-api-key",
        STITCH_TIMEOUT_MS: "180000",
      },
    });
    expect(res.config.mcpServers.vercel).toEqual({
      disabled: false,
      headers: { Authorization: "Bearer test-vercel-token" },
      serverUrl: "https://mcp.vercel.com",
    });
  });

  it("migrates legacy serverUrl + X-Goog-Api-Key headers into env.STITCH_API_KEY", () => {
    const legacy = {
      mcpServers: {
        stitch: {
          disabled: false,
          serverUrl: "https://stitch.googleapis.com/mcp",
          headers: { "X-Goog-Api-Key": "test-legacy-stitch-key" },
        },
      },
    };

    const res = buildMcpConfig(legacy, {
      repoRoot: "/workspaces/foodbiz-pwa",
      timeoutMs: 180_000,
    });

    expect(res.configuredStitch).toBe(true);
    expect(res.config.mcpServers.stitch).toEqual({
      disabled: false,
      command: "node",
      args: ["/workspaces/foodbiz-pwa/scripts/stitch-mcp-bridge.mjs"],
      env: {
        STITCH_API_KEY: "test-legacy-stitch-key",
        STITCH_TIMEOUT_MS: "180000",
      },
    });
    expect("serverUrl" in (res.config.mcpServers.stitch as Record<string, unknown>)).toBe(false);
    expect("headers" in (res.config.mcpServers.stitch as Record<string, unknown>)).toBe(false);
  });

  it("warns cleanly without failing when STITCH_API_KEY is absent on a clean host", () => {
    const res = buildMcpConfig({}, { repoRoot: "/workspaces/foodbiz-pwa" });
    expect(res.configuredStitch).toBe(false);
    expect(res.configuredSupabase).toBe(false);
    expect(res.warnings).toHaveLength(1);
    expect(res.config.mcpServers).toEqual({});
  });

  it("configures read-only Supabase MCP when both token and valid 20-char project ref are set", () => {
    const res = buildMcpConfig(
      {},
      {
        repoRoot: "/workspaces/foodbiz-pwa",
        stitchApiKey: "test-stitch-api-key",
        supabaseMcpToken: "test-supabase-mcp-token",
        supabaseProjectRef: "abcdefghijklmnop1234",
      },
    );

    expect(res.configuredSupabase).toBe(true);
    expect(res.warnings).toEqual([]);
    expect(res.config.mcpServers.supabase).toEqual({
      disabled: false,
      headers: { Authorization: "Bearer test-supabase-mcp-token" },
      serverUrl:
        "https://mcp.supabase.com/mcp?project_ref=abcdefghijklmnop1234&read_only=true&features=database,debugging,development,docs",
    });
  });

  it("warns naming SUPABASE_MCP_PROJECT_REF and omits supabase entry when only token is set", () => {
    const res = buildMcpConfig(
      {},
      {
        repoRoot: "/workspaces/foodbiz-pwa",
        stitchApiKey: "test-stitch-api-key",
        supabaseMcpToken: "test-supabase-mcp-token",
      },
    );

    expect(res.configuredSupabase).toBe(false);
    expect(res.warnings).toEqual([expect.stringContaining("SUPABASE_MCP_PROJECT_REF")]);
    expect("supabase" in res.config.mcpServers).toBe(false);
  });

  it("warns naming SUPABASE_MCP_TOKEN and omits supabase entry when only project ref is set", () => {
    const res = buildMcpConfig(
      {},
      {
        repoRoot: "/workspaces/foodbiz-pwa",
        stitchApiKey: "test-stitch-api-key",
        supabaseProjectRef: "abcdefghijklmnop1234",
      },
    );

    expect(res.configuredSupabase).toBe(false);
    expect(res.warnings).toEqual([expect.stringContaining("SUPABASE_MCP_TOKEN")]);
    expect("supabase" in res.config.mcpServers).toBe(false);
  });

  it("warns and skips when SUPABASE_MCP_PROJECT_REF does not match /^[a-z0-9]{20}$/", () => {
    for (const badRef of [
      "short",
      "ABCDEFGHIJKLMNOP1234",
      "abcdefghijklmnop123!",
      "a".repeat(21),
    ]) {
      const res = buildMcpConfig(
        {},
        {
          repoRoot: "/workspaces/foodbiz-pwa",
          stitchApiKey: "test-stitch-api-key",
          supabaseMcpToken: "test-supabase-mcp-token",
          supabaseProjectRef: badRef,
        },
      );

      expect(res.configuredSupabase).toBe(false);
      expect(res.warnings).toEqual([expect.stringContaining("SUPABASE_MCP_PROJECT_REF")]);
      expect("supabase" in res.config.mcpServers).toBe(false);
    }
  });

  it("drops a stale supabase entry when the new project ref is invalid", () => {
    const res = buildMcpConfig(
      { mcpServers: { supabase: { serverUrl: "https://mcp.supabase.com/mcp?project_ref=old" } } },
      {
        repoRoot: "/workspaces/foodbiz-pwa",
        supabaseMcpToken: "test-supabase-mcp-token",
        supabaseProjectRef: "NOT-A-REF",
      },
    );

    expect(res.configuredSupabase).toBe(false);
    expect("supabase" in res.config.mcpServers).toBe(false);
  });

  it("preserves an existing supabase entry when both Supabase options are unset", () => {
    const existingSupabase = {
      disabled: false,
      headers: { Authorization: "Bearer existing-token" },
      serverUrl:
        "https://mcp.supabase.com/mcp?project_ref=existingref123456789&read_only=true&features=database,debugging,development,docs",
    };
    const res = buildMcpConfig(
      { mcpServers: { supabase: existingSupabase } },
      { repoRoot: "/workspaces/foodbiz-pwa", stitchApiKey: "test-stitch-api-key" },
    );

    expect(res.configuredSupabase).toBe(false);
    expect(res.warnings).toEqual([]);
    expect(res.config.mcpServers.supabase).toEqual(existingSupabase);
  });

  it("never mutates the existing config object", () => {
    const existing = {
      mcpServers: {
        custom: { command: "echo", args: ["hi"] },
      },
    };
    const snapshot = structuredClone(existing);

    buildMcpConfig(existing, {
      repoRoot: "/workspaces/foodbiz-pwa",
      stitchApiKey: "test-stitch-api-key",
      vercelApiToken: "test-vercel-token",
      supabaseMcpToken: "test-supabase-mcp-token",
      supabaseProjectRef: "abcdefghijklmnop1234",
    });

    expect(existing).toEqual(snapshot);
  });
});

describe("installAgyMcp", () => {
  it("creates parent directories, writes 0600 permissions, and is idempotent", () => {
    const dir = makeTempDir();
    const configPath = join(dir, "nested", "mcp_config.json");

    const first = installAgyMcp({
      configPath,
      repoRoot: "/workspaces/foodbiz-pwa",
      env: { STITCH_API_KEY: "test-stitch-api-key", STITCH_TIMEOUT_MS: "180000" },
    });
    expect(first.configuredStitch).toBe(true);

    const mode = statSync(configPath).mode & 0o777;
    expect(mode).toBe(0o600);
    const firstContent = readFileSync(configPath, "utf8");

    const second = installAgyMcp({
      configPath,
      repoRoot: "/workspaces/foodbiz-pwa",
      env: { STITCH_API_KEY: "test-stitch-api-key", STITCH_TIMEOUT_MS: "180000" },
    });
    expect(second.configuredStitch).toBe(true);
    expect(readFileSync(configPath, "utf8")).toBe(firstContent);
  });

  it("preserves unrelated entries when updating an existing file", () => {
    const dir = makeTempDir();
    const configPath = join(dir, "mcp_config.json");
    writeFileSync(
      configPath,
      JSON.stringify({
        mcpServers: {
          stitch: {
            disabled: false,
            serverUrl: "https://stitch.googleapis.com/mcp",
            headers: { "X-Goog-Api-Key": "test-old-key" },
          },
          other: { disabled: false, serverUrl: "https://example.com/mcp" },
        },
      }),
    );

    installAgyMcp({
      configPath,
      repoRoot: "/workspaces/foodbiz-pwa",
      env: { STITCH_API_KEY: "test-new-key" },
    });

    const parsed = JSON.parse(readFileSync(configPath, "utf8")) as {
      mcpServers: Record<string, Record<string, unknown>>;
    };
    expect(parsed.mcpServers.other).toEqual({
      disabled: false,
      serverUrl: "https://example.com/mcp",
    });
    expect(parsed.mcpServers.stitch).toEqual({
      disabled: false,
      command: "node",
      args: ["/workspaces/foodbiz-pwa/scripts/stitch-mcp-bridge.mjs"],
      env: {
        STITCH_API_KEY: "test-new-key",
        STITCH_TIMEOUT_MS: "180000",
      },
    });
  });

  it("writes read-only Supabase MCP config from env.SUPABASE_MCP_TOKEN and env.SUPABASE_MCP_PROJECT_REF", () => {
    const dir = makeTempDir();
    const configPath = join(dir, "mcp_config.json");

    const res = installAgyMcp({
      configPath,
      repoRoot: "/workspaces/foodbiz-pwa",
      env: {
        SUPABASE_MCP_TOKEN: "test-supabase-mcp-token",
        SUPABASE_MCP_PROJECT_REF: "abcdefghijklmnop1234",
      },
    });

    expect(res.configuredSupabase).toBe(true);
    expect(statSync(configPath).mode & 0o777).toBe(0o600);
    const parsed = JSON.parse(readFileSync(configPath, "utf8")) as {
      mcpServers: Record<string, Record<string, unknown>>;
    };
    expect(parsed.mcpServers.supabase).toEqual({
      disabled: false,
      headers: { Authorization: "Bearer test-supabase-mcp-token" },
      serverUrl:
        "https://mcp.supabase.com/mcp?project_ref=abcdefghijklmnop1234&read_only=true&features=database,debugging,development,docs",
    });
  });
});
