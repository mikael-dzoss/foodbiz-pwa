import { describe, expect, it, vi } from "vitest";
import { getRepositories } from "../factory";
import { DEMO_BUSINESS_ID, resetMockData, setMockSessionRole } from "../mock";

describe("getRepositories factory", () => {
  it("returns mock adapter when DATA_SOURCE is mock", () => {
    const repos = getRepositories("mock");
    expect(repos).toBeDefined();
    expect(repos.products).toBeDefined();
    expect(repos.categories).toBeDefined();
    expect(repos.orders).toBeDefined();
    expect(repos.guests).toBeDefined();
    expect(repos.expenses).toBeDefined();
    expect(repos.business).toBeDefined();
    expect(repos.members).toBeDefined();
    expect(repos.collectionPoints).toBeDefined();
    expect(repos.feedback).toBeDefined();
    expect(repos.invitations).toBeDefined();
  });

  it("reads default from getServerEnv when no argument is passed", () => {
    vi.stubEnv("DATA_SOURCE", "mock");
    vi.stubEnv("NODE_ENV", "development");
    try {
      const repos = getRepositories();
      expect(repos).toBeDefined();
      expect(repos.products).toBeDefined();
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("returns supabase adapter when DATA_SOURCE is supabase", () => {
    const repos = getRepositories("supabase");
    expect(repos).toBeDefined();
    expect(repos.products).toBeDefined();
    expect(repos.categories).toBeDefined();
    expect(repos.orders).toBeDefined();
    expect(repos.guests).toBeDefined();
    expect(repos.expenses).toBeDefined();
    expect(repos.business).toBeDefined();
    expect(repos.members).toBeDefined();
    expect(repos.collectionPoints).toBeDefined();
    expect(repos.feedback).toBeDefined();
    expect(repos.invitations).toBeDefined();
  });

  it("scopes mock repositories to the active mock session role when overridden (#519)", async () => {
    try {
      setMockSessionRole("staff");
      const staffRepos = getRepositories("mock");
      expect(await staffRepos.expenses.list(DEMO_BUSINESS_ID)).toEqual([]);
    } finally {
      resetMockData();
    }
    expect((await getRepositories("mock").expenses.list(DEMO_BUSINESS_ID)).length).toBeGreaterThan(
      0,
    );
  });
});
