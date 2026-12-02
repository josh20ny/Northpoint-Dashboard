import { beforeEach, describe, expect, it, vi } from "vitest";

const sourceState = vi.hoisted(() => ({
  role: "",
  validatedAs: "",
  query: vi.fn(),
}));

vi.mock("../artifacts/api-server/src/lib/attendance", () => ({
  attendanceTransaction: async (
    principal: { role: string },
    _admin: boolean,
    _write: boolean,
    callback: (client: unknown) => Promise<unknown>,
  ) => {
    sourceState.role = principal.role;
    return callback({ query: sourceState.query });
  },
}));

import { readGivingHealth } from "../artifacts/api-server/src/lib/giving-health-source";

describe("Giving health source readiness", () => {
  beforeEach(() => {
    sourceState.role = "";
    sourceState.validatedAs = "";
    sourceState.query.mockReset();
    sourceState.query.mockImplementation(async (sql: string, params: unknown[] = []) => {
      if (sql.includes("set_config('np.role'")) {
        sourceState.role = sql.includes("$1") ? String(params[0]) : "admin";
        return { rows: [] };
      }
      if (sql.includes("FROM pco_connections")) {
        return { rows: [{ accountRef: "test-account" }] };
      }
      if (sql.includes("FROM pco_sync_runs") && sql.includes("mode='backfill'")) {
        return { rows: [{ available: true, coverageStart: null }] };
      }
      if (sql.includes("FROM pco_sync_runs")) {
        return {
          rows: [
            {
              id: "complete-current-run",
              status: "complete",
              error: null,
              coverageStart: "2026-11-15",
            },
          ],
        };
      }
      if (sql.includes("FROM ministry_publications")) {
        return {
          rows: [
            {
              id: "valid-giving-publication",
              coverageStart: "2018-10-07",
              coverageEnd: "2026-12-06",
            },
          ],
        };
      }
      if (sql.includes("np_ministry_publication_valid")) {
        sourceState.validatedAs = sourceState.role;
        return { rows: [{ valid: true }] };
      }
      if (sql.includes("FROM pco_source_entities")) return { rows: [] };
      if (sql.includes("FROM ministry_source_mappings")) {
        return {
          rows: [
            {
              externalId: "general-fund",
              effectiveFrom: "2013-01-01",
              effectiveTo: null,
            },
          ],
        };
      }
      throw new Error(`Unexpected Giving health SQL: ${sql}`);
    });
  });

  it("uses publication coverage and validates under the authenticated role", async () => {
    const result = await readGivingHealth(
      { userId: "staff-user", role: "staff" } as never,
      "2026-11-29",
    );
    const dollars = result.indicators.find((item) => item.key === "general_giving_dollars");

    expect(sourceState.validatedAs).toBe("staff");
    expect(sourceState.role).toBe("staff");
    expect(dollars?.comparisons[0]?.currentValue).toBe(0);
    expect(dollars?.status).toBe("watch");
    expect(result.reason).not.toBe("A complete, reviewed Giving source scan is not available.");
  });
});
