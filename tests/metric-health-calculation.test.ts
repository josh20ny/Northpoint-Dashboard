import { describe, expect, it } from "vitest";
import {
  evaluateMetricHealth,
  formatHealthNumber,
  nextEffectiveRule,
  sundayRange,
} from "../artifacts/api-server/src/lib/metric-health-calculation";
import {
  connectionHealthHistoryStart,
  createMetricHealthRule,
  createMetricHealthRuleDraft,
  previewMetricHealthRule,
  publishMetricHealthRule,
  updateMetricHealthRule,
  validateMetricHealthRuleInput,
} from "../artifacts/api-server/src/lib/metric-health";
import type { Principal } from "../artifacts/api-server/src/lib/auth";

const rule = {
  id: "rule-1",
  version: 1,
  effectiveFrom: "2026-01-04",
  ministry: "connection",
  measure: "group_participants",
  scope: "all",
  direction: "higher" as const,
  referenceMode: "previous_week" as const,
  targetValue: null,
  greenThreshold: 100,
  yellowThreshold: 70,
  minimumEvidence: 10,
};
const identity = {
  ministry: "connection",
  measure: "group_participants",
  title: "Distinct group participants",
  scope: "all",
  unit: "people",
  week: "2026-11-15",
};
const point = {
  ...identity,
  value: 110,
  quality: "complete",
  denominator: 18,
  sourceAsOf: "2026-11-16T12:00:00.000Z",
};
const previous = { ...point, week: "2026-11-08", value: 105 };
const allowedRuleInput = {
  ministry: "giving",
  measure: "giving_total",
  scope: "all",
  direction: "higher" as const,
  referenceMode: "previous_week" as const,
  targetValue: null,
  greenThreshold: 100,
  yellowThreshold: 70,
  minimumEvidence: 0,
};
const admin: Principal = {
  userId: "11111111-1111-4111-8111-111111111111",
  role: "admin",
  identity: { provider: "replit", subject: "test-admin", verifiedEmail: "admin@example.invalid" },
};

describe("versioned metric health evaluation", () => {
  it("keeps the Connection health history window aligned to Sundays", () => {
    const historyStart = connectionHealthHistoryStart(undefined, "2026-12-06");
    expect(historyStart).toBe("2025-11-02");
    expect(new Date(`${historyStart}T12:00:00Z`).getUTCDay()).toBe(0);
    expect(connectionHealthHistoryStart("2024-01-07", "2026-12-06")).toBe("2024-01-07");
  });

  it("scores only complete values against explicit thresholds", () => {
    expect(evaluateMetricHealth(rule, identity, point, previous)).toMatchObject({
      currentValue: 110,
      referenceValue: 105,
      difference: 5,
      status: "healthy",
      ruleVersion: 1,
      effectiveFrom: "2026-01-04",
      freshness: new Date("2026-11-16T12:00:00.000Z"),
    });
    expect(
      evaluateMetricHealth({ ...rule, greenThreshold: 120 }, identity, point, previous).status,
    ).toBe("watch");
    expect(
      evaluateMetricHealth(
        { ...rule, greenThreshold: 125, yellowThreshold: 120 },
        identity,
        point,
        previous,
      ).status,
    ).toBe("at_risk");
  });

  it("formats financial rule thresholds in the same USD units as the card", () => {
    expect(formatHealthNumber(110, "USD_minor")).toBe("$1.10");
    const financialPoint = { ...point, value: 110, unit: "USD_minor" };
    const financialRule = {
      ...rule,
      measure: "giving_total",
      greenThreshold: 100,
      yellowThreshold: 70,
    };
    expect(
      evaluateMetricHealth(
        financialRule,
        {
          ...identity,
          ministry: "giving",
          measure: "giving_total",
          title: "General Giving",
          unit: "USD_minor",
        },
        financialPoint,
        undefined,
      ).reason,
    ).toContain("Value is $1.10");
  });

  it("keeps missing, partial, stale and insufficient data distinct", () => {
    expect(evaluateMetricHealth(rule, identity, undefined, previous).status).toBe("missing");
    expect(
      evaluateMetricHealth(rule, identity, { ...point, quality: "partial" }, previous).status,
    ).toBe("partial");
    expect(
      evaluateMetricHealth(rule, identity, { ...point, quality: "invalidated" }, previous).status,
    ).toBe("stale");
    expect(
      evaluateMetricHealth(rule, identity, { ...point, quality: "insufficient" }, previous).status,
    ).toBe("insufficient_data");
    expect(
      evaluateMetricHealth(rule, identity, { ...point, denominator: null }, previous).status,
    ).toBe("insufficient_data");
    expect(
      evaluateMetricHealth({ ...rule, minimumEvidence: 20 }, identity, point, previous).status,
    ).toBe("insufficient_data");
  });

  it("keeps unconfigured periods neutral and never substitutes zero", () => {
    expect(evaluateMetricHealth(null, identity, undefined, undefined)).toMatchObject({
      status: "unconfigured",
      currentValue: null,
      referenceValue: null,
      difference: null,
    });
    expect(
      evaluateMetricHealth(rule, identity, { ...point, value: null, quality: "missing" }, previous),
    ).toMatchObject({ status: "missing", currentValue: null });
  });

  it("measures target rules by absolute distance from the configured target", () => {
    const targetRule = {
      ...rule,
      direction: "target" as const,
      referenceMode: "target" as const,
      targetValue: 100,
      greenThreshold: 5,
      yellowThreshold: 15,
    };
    expect(
      evaluateMetricHealth(targetRule, identity, { ...point, value: 103 }, undefined),
    ).toMatchObject({ referenceValue: 100, difference: 3, status: "healthy" });
    expect(
      evaluateMetricHealth(targetRule, identity, { ...point, value: 112 }, undefined).status,
    ).toBe("watch");
    expect(
      evaluateMetricHealth(targetRule, identity, { ...point, value: 120 }, undefined).status,
    ).toBe("at_risk");
  });

  it("uses the newest published version effective on each Sunday", () => {
    const versions = [
      { version: 1, effectiveFrom: "2026-01-04" },
      { version: 2, effectiveFrom: "2026-11-22" },
      { version: 3, effectiveFrom: "2026-11-08" },
    ];
    expect(nextEffectiveRule(versions, "2026-11-15")?.version).toBe(3);
    expect(nextEffectiveRule(versions, "2026-11-22")?.version).toBe(2);
    expect(nextEffectiveRule(versions, "2026-11-29")?.version).toBe(2);
  });

  it("enumerates Sunday reporting periods without changing calendar labels", () => {
    expect(sundayRange("2026-11-01", "2026-11-22")).toEqual([
      "2026-11-01",
      "2026-11-08",
      "2026-11-15",
      "2026-11-22",
    ]);
  });

  it("accepts only fixed safe aggregate measures and excludes donor signals and formulas", () => {
    const allowed = {
      ministry: "giving",
      measure: "giving_total",
      scope: "all",
      direction: "higher" as const,
      referenceMode: "previous_week" as const,
      targetValue: null,
      greenThreshold: 100,
      yellowThreshold: 70,
      minimumEvidence: 0,
    };
    expect(() => validateMetricHealthRuleInput(allowed)).not.toThrow();
    expect(() =>
      validateMetricHealthRuleInput({ ...allowed, measure: "first_time_givers" }),
    ).toThrow("supported ministry aggregate");
    expect(() => validateMetricHealthRuleInput({ ...allowed, measure: "all_fund_giving" })).toThrow(
      "supported ministry aggregate",
    );
    expect(() =>
      validateMetricHealthRuleInput({ ...allowed, measure: "SELECT * FROM donors" }),
    ).toThrow("supported ministry aggregate");
    expect(() =>
      validateMetricHealthRuleInput({
        ...allowed,
        direction: "target",
        referenceMode: "target",
        targetValue: 50,
        greenThreshold: 20,
        yellowThreshold: 10,
      }),
    ).toThrow("Thresholds, direction and reference do not agree");
    expect(() =>
      validateMetricHealthRuleInput({
        ...allowed,
        ministry: "service-programming",
        measure: "adult_in_person_attendance",
      }),
    ).toThrow("supported ministry aggregate");
    expect(() =>
      validateMetricHealthRuleInput({
        ...allowed,
        ministry: "service-programming",
        measure: "adult_in_person_attendance",
        scope: "service-1",
      }),
    ).toThrow("supported ministry aggregate");
  });

  it("pauses database rule creation, editing, preview and publishing without deleting saved rows", async () => {
    await expect(createMetricHealthRule(admin, allowedRuleInput)).rejects.toMatchObject({
      status: 409,
    });
    await expect(
      createMetricHealthRuleDraft(admin, "22222222-2222-4222-8222-222222222222"),
    ).rejects.toMatchObject({ status: 409 });
    await expect(
      updateMetricHealthRule(admin, "22222222-2222-4222-8222-222222222222", allowedRuleInput),
    ).rejects.toMatchObject({ status: 409 });
    await expect(
      previewMetricHealthRule(admin, "22222222-2222-4222-8222-222222222222", { weeks: 12 }),
    ).rejects.toMatchObject({ status: 409 });
    await expect(
      publishMetricHealthRule(admin, "22222222-2222-4222-8222-222222222222", {
        effectiveFrom: "2026-11-29",
        note: "Test only",
      }),
    ).rejects.toMatchObject({ status: 409 });
  });
});
