import { spawn } from "node:child_process";
import { accessSync, constants, existsSync } from "node:fs";
import { createServer } from "node:net";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import { launch } from "chrome-launcher";
import lighthouse from "lighthouse";
import { resolveLighthousePort } from "./lighthouse-port.mjs";
import { buildEnv, readStatus } from "./supabase-status.mjs";

export const BUDGETS = Object.freeze({ performance: 80, accessibility: 95, seo: 95 });
const TARGET_MOBILE_BENCHMARK_INDEX = 400;
const DEFAULT_CPU_SLOWDOWN_MULTIPLIER = 4;

/**
 * Calibrates Lighthouse's mobile CPU slowdown multiplier to target a mid-tier Moto G Power
 * (~400 benchmarkIndex). Fast developer machines (>= 1600) keep Lighthouse's standard 4x
 * multiplier; slower virtualized CI runners scale down proportionally (clamped to [1, 4])
 * instead of double-throttling. Invalid/missing indices fail safe to 4x.
 */
export function calibrateCpuSlowdownMultiplier(benchmarkIndex) {
  if (
    typeof benchmarkIndex !== "number" ||
    !Number.isFinite(benchmarkIndex) ||
    benchmarkIndex <= 0
  ) {
    return DEFAULT_CPU_SLOWDOWN_MULTIPLIER;
  }
  const calibrated = Math.round((benchmarkIndex / TARGET_MOBILE_BENCHMARK_INDEX) * 10) / 10;
  return Math.max(1, Math.min(DEFAULT_CPU_SLOWDOWN_MULTIPLIER, calibrated));
}

export function selectMedianRun(runs) {
  const sorted = runs.toSorted(
    (left, right) =>
      (left.categories?.performance?.score ?? -1) - (right.categories?.performance?.score ?? -1),
  );
  return sorted[Math.floor(sorted.length / 2)];
}

export function evaluateScores(categories, budgets = BUDGETS) {
  return Object.entries(budgets).map(([category, budget]) => {
    const rawScore = categories?.[category]?.score;
    const score =
      typeof rawScore === "number" && Number.isFinite(rawScore) ? Math.round(rawScore * 100) : null;
    return { category, score, budget, passed: score !== null && score >= budget };
  });
}

export function formatSummary(results) {
  return [
    "| Category | Score | Budget | Result |",
    "| --- | ---: | ---: | --- |",
    ...results.map(
      ({ category, score, budget, passed }) =>
        `| ${category} | ${score ?? "—"} | ${budget} | ${passed ? "PASS" : "FAIL"} |`,
    ),
  ].join("\n");
}

export function chromeLaunchFlags(options = {}) {
  const ci = "ci" in options ? options.ci : process.env.CI;
  const container = "container" in options ? options.container : existsSync("/.dockerenv");
  return [
    "--headless=new",
    ...(ci || container ? ["--no-sandbox"] : []),
    "--disable-dev-shm-usage",
    "--disable-gpu",
  ];
}

export function serverEnvironment(environment, lighthouseEnv) {
  return {
    ...(environment.PATH ? { PATH: environment.PATH } : {}),
    ...(environment.HOME ? { HOME: environment.HOME } : {}),
    NODE_ENV: environment.NODE_ENV ?? "production",
    ...lighthouseEnv,
  };
}

export function assertPortAvailable(port) {
  return new Promise((resolveAvailable, reject) => {
    const probe = createServer();
    probe.once("error", (error) => {
      if (error.code === "EADDRINUSE") {
        reject(
          new Error(
            `EADDRINUSE: Lighthouse port ${port} is already bound on 127.0.0.1; stop the existing process before retrying.`,
            { cause: error },
          ),
        );
        return;
      }
      reject(error);
    });
    probe.listen(port, "127.0.0.1", () => {
      probe.close((error) => (error ? reject(error) : resolveAvailable()));
    });
  });
}

function environmentForServer(environment = process.env) {
  const status = readStatus();
  if (status?.API_URL) {
    return buildEnv(status, environment);
  }
  const url = environment.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const key = environment.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim();
  if (url && key) {
    return buildEnv({ API_URL: url, PUBLISHABLE_KEY: key }, environment);
  }
  throw new Error("Local Supabase is not running. Start it with `npm run db:start` and retry.");
}

function startServer(port) {
  if (!existsSync(resolve(".next/BUILD_ID"))) {
    throw new Error(
      "No production build found at .next/BUILD_ID. Run `npm run build:local` first.",
    );
  }
  const server = spawn(
    "npx",
    ["--no-install", "next", "start", "-p", String(port), "-H", "127.0.0.1"],
    {
      detached: process.platform !== "win32",
      env: serverEnvironment(process.env, environmentForServer()),
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  server.output = "";
  for (const stream of [server.stdout, server.stderr]) {
    stream?.on("data", (chunk) => {
      server.output = `${server.output}${chunk}`.slice(-32_000);
    });
  }
  return server;
}

const sleep = (ms) => new Promise((resolveSleep) => setTimeout(resolveSleep, ms));

async function waitForServer(url, server) {
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    if (server.exitCode !== null) {
      throw new Error(`Next.js exited before Lighthouse started.\n${server.output}`);
    }
    if (/\bReady\b/i.test(server.output)) {
      try {
        const response = await fetch(url);
        if (response.ok) return;
      } catch {}
    }
    await sleep(100);
  }
  throw new Error(`Next.js did not report ready at ${url}.\n${server.output}`);
}

function signalServer(server, signal) {
  try {
    if (process.platform === "win32") server.kill(signal);
    else process.kill(-server.pid, signal);
  } catch (error) {
    if (error?.code !== "ESRCH") throw error;
  }
}

function stopChrome(chrome) {
  try {
    chrome?.kill();
  } catch (error) {
    if (error?.code !== "ESRCH") throw error;
  }
}

async function stopServer(server) {
  if (!server || server.exitCode !== null) return;
  signalServer(server, "SIGTERM");
  await Promise.race([
    new Promise((resolveExit) => server.once("exit", resolveExit)),
    sleep(3_000),
  ]);
  if (server.exitCode === null) signalServer(server, "SIGKILL");
}

function auditFailures(lhr, results) {
  const seen = new Set();
  const failures = [];
  for (const { category } of results.filter((result) => !result.passed)) {
    for (const { id, weight } of lhr.categories?.[category]?.auditRefs ?? []) {
      const audit = lhr.audits?.[id];
      if (!audit || !weight || audit.score === null || audit.score === 1 || seen.has(id)) continue;
      seen.add(id);
      failures.push(
        `- ${category}: ${audit.title} (${id})${audit.displayValue ? ` — ${audit.displayValue}` : ""}`,
      );
    }
  }
  return failures;
}

async function main() {
  const chromePath = process.env.CHROME_PATH || chromium.executablePath();
  accessSync(chromePath, constants.X_OK);
  const port = resolveLighthousePort();
  await assertPortAvailable(port);
  const url = `http://127.0.0.1:${port}/en`;
  const server = startServer(port);
  let chrome;
  let chromePromise;
  let cleanupPromise;
  const cleanup = () => {
    cleanupPromise ??= (async () => {
      try {
        const launchedChrome = chrome ?? (await chromePromise?.catch(() => undefined));
        stopChrome(launchedChrome);
      } finally {
        await stopServer(server);
      }
    })();
    return cleanupPromise;
  };
  const exitForSignal = (signal) => {
    void cleanup()
      .catch((error) => console.error(`Lighthouse cleanup failed: ${error.message}`))
      .finally(() => process.exit(signal === "SIGINT" ? 130 : 143));
  };
  const onSigint = () => exitForSignal("SIGINT");
  const onSigterm = () => exitForSignal("SIGTERM");
  process.on("SIGINT", onSigint);
  process.on("SIGTERM", onSigterm);

  try {
    await waitForServer(url, server);
    chromePromise = launch({
      chromePath,
      logLevel: "error",
      chromeFlags: chromeLaunchFlags(),
    });
    chrome = await chromePromise;

    const runAudit = async (throttling) => {
      const result = await lighthouse(url, {
        port: chrome.port,
        logLevel: "error",
        output: "json",
        onlyCategories: Object.keys(BUDGETS),
        ...(throttling ? { throttling } : {}),
      });
      if (!result?.lhr) throw new Error("Lighthouse did not return a result.");
      return result.lhr;
    };

    // Warm Chromium JIT & Next.js route once (untimed), then measure 3 runs and take the median.
    const probe = await runAudit();
    const benchmarkIndex = probe.environment?.benchmarkIndex;
    const cpuSlowdownMultiplier = calibrateCpuSlowdownMultiplier(benchmarkIndex);
    const calibratedThrottling =
      cpuSlowdownMultiplier < DEFAULT_CPU_SLOWDOWN_MULTIPLIER && probe.configSettings?.throttling
        ? { ...probe.configSettings.throttling, cpuSlowdownMultiplier }
        : undefined;

    const runs = [];
    while (runs.length < 3) {
      runs.push(await runAudit(calibratedThrottling));
    }
    const lhr = selectMedianRun(runs);
    const results = evaluateScores(lhr.categories);

    const runSummary = runs
      .map(
        (run, idx) =>
          `run ${idx + 1}: perf=${Math.round((run.categories?.performance?.score ?? 0) * 100)} (TBT ${run.audits?.["total-blocking-time"]?.displayValue ?? "n/a"})`,
      )
      .join(", ");
    console.log(
      `\nMobile Lighthouse budget — ${url} (benchmarkIndex=${benchmarkIndex ?? "n/a"}, cpuSlowdown=${cpuSlowdownMultiplier}x; ${runSummary})\n\n${formatSummary(results)}\n`,
    );
    if (results.some((result) => !result.passed)) {
      const audits = auditFailures(lhr, results);
      if (audits.length) console.error(`Failing audits:\n${audits.join("\n")}`);
      process.exitCode = 1;
    }
  } finally {
    process.off("SIGINT", onSigint);
    process.off("SIGTERM", onSigterm);
    await cleanup();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(`Lighthouse budget failed: ${error.message}`);
    process.exitCode = 1;
  });
}
