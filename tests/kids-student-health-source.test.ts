import { describe, expect, it } from "vitest";
import type { CheckInReviewCandidate } from "../artifacts/api-server/src/lib/ministry-checkin-review";
import type {
  SourceFact,
  SourceMapping,
} from "../artifacts/api-server/src/lib/ministry-calculation";
import {
  collectKidsStudentAnyCheckIns,
  fingerprintKidsStudentHealthCache,
  reviewCouldAffectKidsStudentHealth,
} from "../artifacts/api-server/src/lib/kids-student-health-source";

const candidate = (overrides: Partial<CheckInReviewCandidate> = {}): CheckInReviewCandidate => ({
  checkInId: "source-checkin-1",
  serviceDate: "2026-11-08",
  eventId: "event-1",
  eventName: null,
  locationIds: [],
  locationNames: [],
  childName: null,
  gradeLabel: null,
  assumedMinistry: null,
  issueReasons: ["missing_person_profile"],
  canInclude: true,
  ...overrides,
});

const sourceFact: SourceFact = {
  type: "CheckIn",
  id: "source-checkin-1",
  attributes: { kind: "Guest" },
  relationships: {},
  sourceCollection: null,
};

const mapping = (ministry: string): SourceMapping => ({
  id: `${ministry}-mapping`,
  product: "check_ins",
  objectType: "Event",
  externalId: "event-1",
  ministry,
  measure: "attendance",
  scope: "all",
  effectiveFrom: "2022-01-01",
  effectiveTo: null,
});

const checkIn = (id: string, personId: string, periodId: string): SourceFact => ({
  type: "CheckIn",
  id,
  attributes: { kind: "Guest" },
  relationships: {
    person: { data: { type: "Person", id: personId } },
    event_period: { data: { type: "EventPeriod", id: periodId } },
  },
  sourceCollection: null,
});

const eventPeriod = (id: string): SourceFact => ({
  type: "EventPeriod",
  id,
  attributes: { starts_at: "2026-11-08T16:00:00.000Z" },
  relationships: {},
  sourceCollection: null,
});

describe("kids and student Check-In review relevance", () => {
  it("only blocks health when an unresolved record could affect a supported ministry", () => {
    expect(
      reviewCouldAffectKidsStudentHealth(
        candidate(),
        new Map([[sourceFact.id, sourceFact]]),
        [mapping("upstreet")],
        "2022-01-01",
        "2026-11-29",
      ),
    ).toBe(true);
    expect(
      reviewCouldAffectKidsStudentHealth(
        candidate(),
        new Map([[sourceFact.id, sourceFact]]),
        [mapping("service-programming")],
        "2022-01-01",
        "2026-11-29",
      ),
    ).toBe(false);
  });

  it("does not hold health back for a duplicate row when its original event remains", () => {
    expect(
      reviewCouldAffectKidsStudentHealth(
        candidate({ issueReasons: ["possible_duplicate_checkin"] }),
        new Map([[sourceFact.id, sourceFact]]),
        [mapping("transit")],
        "2022-01-01",
        "2026-11-29",
      ),
    ).toBe(false);
  });

  it("excludes pending-review Check-Ins from provisional return evidence", () => {
    const facts = [
      checkIn("pending", "person-pending", "period-pending"),
      eventPeriod("period-pending"),
      checkIn("included", "person-included", "period-included"),
      eventPeriod("period-included"),
      checkIn("excluded", "person-excluded", "period-excluded"),
      eventPeriod("period-excluded"),
    ];
    expect(
      collectKidsStudentAnyCheckIns(
        facts,
        new Map([["excluded", "exclude"]]),
        new Set(["pending"]),
        "2026-11-29",
      ),
    ).toEqual([{ personId: "person-included", serviceDate: "2026-11-08" }]);
  });

  it("changes the health cache fingerprint when source or review versions change", () => {
    const input = {
      account: "pco-account",
      role: "staff" as const,
      ministry: "upstreet",
      anchor: "2026-11-29",
      metrics: [],
      run: null,
      publication: null,
      backfill: { available: true, coverageStart: "2018-01-07" },
      checkInMappings: [],
      groupMappings: [],
      groupsRun: null,
      resolutions: new Map<string, "include" | "exclude">(),
    };
    const baseline = fingerprintKidsStudentHealthCache(input);
    expect(
      fingerprintKidsStudentHealthCache({
        ...input,
        resolutions: new Map([["checkin-1", "include"]]),
      }),
    ).not.toBe(baseline);
    expect(
      fingerprintKidsStudentHealthCache({
        ...input,
        run: {
          id: "sync-2",
          status: "complete",
          error: null,
          coverageStart: "2018-01-07",
          finishedAt: "2026-11-30T12:00:00.000Z",
        },
      }),
    ).not.toBe(baseline);
  });
});
