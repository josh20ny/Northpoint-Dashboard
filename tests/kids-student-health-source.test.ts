import { describe, expect, it } from "vitest";
import type { CheckInReviewCandidate } from "../artifacts/api-server/src/lib/ministry-checkin-review";
import type {
  SourceFact,
  SourceMapping,
} from "../artifacts/api-server/src/lib/ministry-calculation";
import { reviewCouldAffectKidsStudentHealth } from "../artifacts/api-server/src/lib/kids-student-health-source";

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
});
