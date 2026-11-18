import { describe, it, expect } from "vitest";
import {
  analyzeGivingPatterns,
  DEFAULT_GIVING_POLICY,
  summarizeGivingPatternsByWeeks,
} from "../artifacts/api-server/src/lib/giving-patterns";
import type { SourceFact } from "../artifacts/api-server/src/lib/ministry-calculation";
const person = (id: string, first: string): SourceFact => ({
  type: "Person",
  id,
  attributes: { first_donated_at: `${first}T12:00:00Z` },
  relationships: {},
  sourceCollection: "/giving/v2/people",
});
const gift = (id: string, date: string, personId = "1"): SourceFact => ({
  type: "Donation",
  id,
  attributes: { received_at: `${date}T12:00:00Z`, payment_status: "succeeded", refunded: false },
  relationships: { person: { data: { type: "Person", id: personId } } },
  sourceCollection: "/giving/v2/donations",
});
const joint = (primary: string, other: string): SourceFact => ({
  type: "JointGiver",
  id: primary,
  attributes: {},
  relationships: {
    primary: { data: { type: "Person", id: primary } },
    joint_giver: { data: { type: "Person", id: other } },
  },
  sourceCollection: `/giving/v2/donor_summaries/${primary}/joint_giver`,
});
describe("owner-defined, adjustable Giving signals", () => {
  it("counts each joint-giving unit once across repeated gifts and designations", () => {
    const facts = [
      person("1", "2026-11-09"),
      person("2", "2026-11-09"),
      person("3", "2026-11-09"),
      joint("1", "2"),
      gift("first", "2026-11-09", "1"),
      gift("repeat", "2026-11-11", "1"),
      gift("joint", "2026-11-12", "2"),
      gift("other", "2026-11-15", "3"),
      {
        type: "Designation",
        id: "designation-a",
        attributes: { amount_cents: 4000 },
        relationships: { fund: { data: { type: "Fund", id: "10" } } },
        sourceCollection: "/giving/v2/donations/first/designations",
      } satisfies SourceFact,
      {
        type: "Designation",
        id: "designation-b",
        attributes: { amount_cents: 6000 },
        relationships: { fund: { data: { type: "Fund", id: "11" } } },
        sourceCollection: "/giving/v2/donations/first/designations",
      } satisfies SourceFact,
    ];
    const summary = summarizeGivingPatternsByWeeks(
      facts,
      new Date("2026-11-18T12:00:00Z"),
      true,
      DEFAULT_GIVING_POLICY,
      ["2026-11-15"],
    ).weeks[0];
    expect(summary).toMatchObject({ givingUnits: 2, givingUnitsComplete: true });
  });

  it("publishes only the known lower bound when joint-giver linkage is unavailable", () => {
    const unavailable = {
      ...joint("1", "2"),
      attributes: { linkage_unavailable: true },
      relationships: {
        primary: { data: { type: "Person", id: "1" } },
        joint_giver: { data: null },
      },
    };
    const summary = summarizeGivingPatternsByWeeks(
      [
        person("1", "2026-11-09"),
        person("3", "2026-11-09"),
        unavailable,
        gift("linked-unknown", "2026-11-10", "1"),
        gift("known", "2026-11-11", "3"),
      ],
      new Date("2026-11-18T12:00:00Z"),
      true,
      DEFAULT_GIVING_POLICY,
      ["2026-11-15"],
    ).weeks[0];
    expect(summary).toMatchObject({ givingUnits: 1, givingUnitsComplete: false });
  });

  it("does not classify unresolved family linkage as a separate healthy/first-time unit", () => {
    const unavailable = {
      ...joint("1", "2"),
      attributes: { linkage_unavailable: true },
      relationships: {
        primary: { data: { type: "Person", id: "1" } },
        joint_giver: { data: null },
      },
    };
    const facts = [
      person("1", "2026-01-04"),
      unavailable,
      ...["2026-01-04", "2026-01-11", "2026-01-18", "2026-01-25"].map((d, i) => gift(String(i), d)),
    ];
    expect(analyzeGivingPatterns(facts, new Date("2026-03-01T12:00:00Z"), true)[0]).toMatchObject({
      firstRecordedAt: null,
      lapsed: null,
      reason: "joint_giver_linkage_unavailable",
    });
    expect(
      analyzeGivingPatterns(facts, new Date("2026-03-01T12:00:00Z"), true, {
        ...DEFAULT_GIVING_POLICY,
        grouping: "person",
      })[0].lapsed,
    ).toBe(true);
  });
  it("uses lifetime metadata, not a window's first imported gift, and explicit family linkage", () => {
    const facts = [
      person("1", "2018-03-04"),
      person("2", "2024-01-07"),
      joint("1", "2"),
      gift("8", "2026-01-04", "2"),
    ];
    const units = analyzeGivingPatterns(facts, new Date("2026-03-01T12:00:00Z"), true);
    expect(units).toHaveLength(1);
    expect(units[0]).toMatchObject({ personIds: ["1", "2"], firstRecordedAt: "2018-03-04" });
    expect(
      analyzeGivingPatterns(facts, new Date("2026-03-01T12:00:00Z"), true, {
        ...DEFAULT_GIVING_POLICY,
        grouping: "person",
      }),
    ).toHaveLength(2);
  });
  it("does not guess lifetime first gifts from incomplete transaction history", () => {
    const units = analyzeGivingPatterns(
      [gift("1", "2026-01-04")],
      new Date("2026-03-01T12:00:00Z"),
      false,
    );
    expect(units[0]).toMatchObject({
      firstRecordedAt: null,
      lapsed: null,
      reason: "historical_backfill_required",
    });
  });
  it("classifies three missed weekly expected gifts, but not on the due date itself", () => {
    const facts = [
      person("1", "2026-01-04"),
      ...["2026-01-04", "2026-01-11", "2026-01-18", "2026-01-25"].map((d, i) => gift(String(i), d)),
    ];
    expect(analyzeGivingPatterns(facts, new Date("2026-02-15T12:00:00Z"), true)[0]).toMatchObject({
      cadence: "weekly",
      missedExpected: 2,
      lapsed: false,
    });
    expect(analyzeGivingPatterns(facts, new Date("2026-02-16T12:00:00Z"), true)[0]).toMatchObject({
      cadence: "weekly",
      missedExpected: 3,
      lapsed: true,
      expectedDates: ["2026-02-01", "2026-02-08", "2026-02-15"],
    });
  });
  it("handles monthly cadence and closed historical Sundays without future gifts erasing a prior lapse", () => {
    const facts = [
      person("1", "2025-09-10"),
      ...["2025-09-10", "2025-10-10", "2025-11-10", "2025-12-10", "2026-05-10"].map((d, i) =>
        gift(String(i), d),
      ),
    ];
    const unit = analyzeGivingPatterns(
      facts,
      new Date("2026-06-01T12:00:00Z"),
      true,
      DEFAULT_GIVING_POLICY,
      "2026-03-15",
    )[0];
    expect(unit).toMatchObject({
      cadence: "monthly",
      missedExpected: 3,
      lapsed: true,
      lastGiftDate: "2025-12-10",
    });
    const timeline = summarizeGivingPatternsByWeeks(
      facts,
      new Date("2026-06-01T12:00:00Z"),
      true,
      DEFAULT_GIVING_POLICY,
      ["2026-03-15", "2026-05-10"],
    );
    expect(timeline.weeks).toMatchObject([
      { week: "2026-03-15", lapsedGivers: 1, lapsedDenominator: 1 },
      { week: "2026-05-10", lapsedGivers: null, lapsedDenominator: 0 },
    ]);
    for (const summary of timeline.weeks) {
      const eligible = analyzeGivingPatterns(
        facts,
        new Date("2026-06-01T12:00:00Z"),
        true,
        DEFAULT_GIVING_POLICY,
        summary.week,
      ).filter((unit) => unit.lapsed !== null);
      expect(summary.lapsedDenominator).toBe(eligible.length);
      expect(summary.lapsedGivers).toBe(
        eligible.length ? eligible.filter((unit) => unit.lapsed).length : null,
      );
    }
  });
  it("preserves first-time and lapsed counts on closed weekly periods", () => {
    const facts = [
      person("1", "2026-01-04"),
      ...["2026-01-04", "2026-01-11", "2026-01-18", "2026-01-25"].map((date, i) =>
        gift(String(i), date),
      ),
    ];
    const timeline = summarizeGivingPatternsByWeeks(
      facts,
      new Date("2026-03-01T12:00:00Z"),
      true,
      DEFAULT_GIVING_POLICY,
      ["2026-02-15", "2026-02-22"],
    );
    expect(timeline.weeks).toMatchObject([
      {
        week: "2026-02-15",
        firstTimeGivers: 0,
        lapsedGivers: 1,
        lapsedDenominator: 1,
      },
      {
        week: "2026-02-22",
        firstTimeGivers: 0,
        lapsedGivers: 1,
        lapsedDenominator: 1,
      },
    ]);
  });
  it("leaves irregular or insufficient histories unclassified, not healthy", () => {
    const irregular = ["2026-01-01", "2026-01-03", "2026-02-19", "2026-04-20"].map((d, i) =>
      gift(String(i), d),
    );
    expect(
      analyzeGivingPatterns(irregular, new Date("2026-08-01T12:00:00Z"), true)[0],
    ).toMatchObject({ cadence: null, lapsed: null, reason: "irregular_giving_pattern" });
    expect(
      analyzeGivingPatterns(irregular.slice(0, 3), new Date("2026-08-01T12:00:00Z"), true)[0],
    ).toMatchObject({ lapsed: null, reason: "insufficient_distinct_gift_dates" });
  });
  it("applies adjustable minimum gifts, tolerance, missed-gift threshold and cadence choices", () => {
    const facts = ["2026-01-04", "2026-01-12", "2026-01-18"].map((d, i) => gift(String(i), d));
    expect(
      analyzeGivingPatterns(facts, new Date("2026-02-02T12:00:00Z"), true, {
        ...DEFAULT_GIVING_POLICY,
        minimumGifts: 3,
        missedExpected: 2,
      })[0],
    ).toMatchObject({ cadence: "weekly", lapsed: true, missedExpected: 2 });
    expect(
      analyzeGivingPatterns(facts, new Date("2026-02-02T12:00:00Z"), true, {
        ...DEFAULT_GIVING_POLICY,
        minimumGifts: 3,
        toleranceDays: 0,
      })[0].lapsed,
    ).toBeNull();
    expect(
      analyzeGivingPatterns(facts, new Date("2026-02-02T12:00:00Z"), true, {
        ...DEFAULT_GIVING_POLICY,
        minimumGifts: 3,
        cadences: ["monthly"],
      })[0].lapsed,
    ).toBeNull();
  });
  it("does not let pending, failed, refunded or anonymous gifts establish a cadence", () => {
    const facts = ["2026-01-04", "2026-01-11", "2026-01-18", "2026-01-25"].map((d, i) =>
      gift(String(i), d),
    );
    facts[0].attributes.payment_status = "failed";
    facts[1].attributes.refunded = true;
    expect(
      analyzeGivingPatterns(facts, new Date("2026-03-01T12:00:00Z"), true)[0].lapsed,
    ).toBeNull();
    expect(
      analyzeGivingPatterns(
        [{ ...gift("1", "2026-01-04"), relationships: { person: { data: null } } }],
        new Date("2026-03-01T12:00:00Z"),
        true,
      ),
    ).toEqual([]);
  });
  it("matches per-period analysis across joint units, policy changes and incomplete history", () => {
    const facts = [
      person("1", "2025-09-10"),
      person("2", "2026-01-04"),
      person("3", "2026-01-04"),
      joint("1", "2"),
      ...["2025-09-10", "2025-10-10", "2025-11-10", "2025-12-10", "2026-05-10"]
        .map((date, i) => gift(`monthly-${i}`, date, i % 2 ? "2" : "1")),
      ...["2026-01-04", "2026-01-11", "2026-01-18", "2026-01-25"]
        .map((date, i) => gift(`weekly-${i}`, date, "3")),
    ];
    const asOf = new Date("2026-04-01T12:00:00Z");
    const weeks = ["2025-09-14", "2026-01-04", "2026-02-15", "2026-03-15", "2026-05-10"];
    for (const policy of [
      DEFAULT_GIVING_POLICY,
      { ...DEFAULT_GIVING_POLICY, grouping: "person" as const },
      { ...DEFAULT_GIVING_POLICY, minimumGifts: 3, missedExpected: 2 },
    ]) {
      for (const historyComplete of [true, false]) {
        const result = summarizeGivingPatternsByWeeks(facts, asOf, historyComplete, policy, weeks);
        expect(result.givingUnits).toEqual(
          analyzeGivingPatterns(facts, asOf, historyComplete, policy),
        );
        for (const summary of result.weeks) {
          const units = analyzeGivingPatterns(facts, asOf, historyComplete, policy, summary.week);
          const eligible = units.filter((unit) => unit.lapsed !== null);
          expect(summary.lapsedDenominator).toBe(eligible.length);
          expect(summary.lapsedGivers).toBe(
            historyComplete && eligible.length
              ? eligible.filter((unit) => unit.lapsed === true).length
              : null,
          );
          const weekStart = new Date(`${summary.week}T12:00:00Z`);
          weekStart.setUTCDate(weekStart.getUTCDate() - 6);
          expect(summary.firstTimeGivers).toBe(units.filter(
            (unit) => unit.firstRecordedAt &&
              unit.firstRecordedAt <= summary.week &&
              unit.firstRecordedAt >= weekStart.toISOString().slice(0, 10),
          ).length);
        }
      }
    }
  });
});
