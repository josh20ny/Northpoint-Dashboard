import { describe, it, expect } from "vitest";
import {
  compileMinistryFacts,
  exactMinorUnits,
  ordinalSunday,
  type SourceFact,
  type SourceMapping,
} from "../artifacts/api-server/src/lib/ministry-calculation";
import {
  ministryPagePath,
  parseMinistryPage,
  ministryEntity,
  ministryRoots,
} from "../artifacts/api-server/src/lib/ministry-source";

describe("Groups group-type sources", () => {
  const groupPage = { type: "Group", path: "/groups/v2/groups" };
  const groupTypePage = { type: "GroupType", path: "/groups/v2/group_types" };
  it("accepts PCO's synthetic unique category without relaxing other resource IDs", () => {
    expect(
      parseMinistryPage(
        {
          data: [{ type: "GroupType", id: "unique", attributes: { name: "Unique Groups" } }],
        },
        groupTypePage,
        "groups",
      ).entities[0]?.id,
    ).toBe("unique");
    expect(
      ministryEntity(
        {
          type: "Group",
          id: "22",
          attributes: {},
          relationships: { group_type: { data: { type: "GroupType", id: "unique" } } },
        },
        "Group",
      ).relationships.group_type.data,
    ).toEqual({ type: "GroupType", id: "unique" });
    expect(() =>
      ministryEntity(
        {
          type: "GroupType",
          id: "other",
          attributes: {},
        },
        "GroupType",
      ),
    ).toThrow();
    expect(() =>
      ministryEntity(
        {
          type: "Membership",
          id: "unique",
          attributes: {},
        },
        "Membership",
      ),
    ).toThrow();
  });

  it("requests the GroupType relationship and stages category records", () => {
    expect(ministryRoots("groups")).toContainEqual(groupTypePage);
    const groupUrl = new URL(
      ministryPagePath(groupPage, "groups"),
      "https://api.planningcenteronline.com",
    );
    expect(groupUrl.searchParams.get("fields[Group]")).toContain("group_type");
    expect(
      new URL(
        ministryPagePath(groupTypePage, "groups"),
        "https://api.planningcenteronline.com",
      ).searchParams.get("fields[GroupType]"),
    ).toBe("name");

    const group = parseMinistryPage(
      {
        data: [
          {
            type: "Group",
            id: "21",
            attributes: { name: "Student group", memberships_count: 5, archived_at: null },
            relationships: { group_type: { data: { type: "GroupType", id: "17" } } },
          },
        ],
      },
      groupPage,
      "groups",
    ).entities[0]!;
    expect(group.relationships.group_type.data).toEqual({ type: "GroupType", id: "17" });

    const groupType = parseMinistryPage(
      { data: [{ type: "GroupType", id: "17", attributes: { name: "Transit" } }] },
      groupTypePage,
      "groups",
    ).entities[0]!;
    expect(groupType).toMatchObject({
      type: "GroupType",
      id: "17",
      attributes: { name: "Transit" },
    });
    expect(
      parseMinistryPage(
        {
          data: [
            {
              type: "Group",
              id: "22",
              attributes: { name: "Unique group", archived_at: null },
              relationships: { group_type: { data: null } },
            },
          ],
        },
        groupPage,
        "groups",
      ).entities[0]?.relationships.group_type.data,
    ).toBeNull();
  });
});

describe("collection-only Giving joint-giver linkage", () => {
  const summary = {
    type: "DonorSummary",
    id: "7",
    attributes: { first_donated: "2022-01-02T12:00:00Z" },
    relationships: { joint_giver: { data: { type: "Person", id: "8" } } },
  };
  const page = { type: "DonorSummary", path: "/giving/v2/donor_summaries" };
  it("requests explicit sparse linkage and only safe fields for included people", () => {
    const path = ministryPagePath(page, "giving");
    expect(path).toContain("include=joint_giver");
    expect(
      new URL(path, "https://api.planningcenteronline.com").searchParams.get(
        "fields[DonorSummary]",
      ),
    ).toContain("joint_giver");
    const parsed = parseMinistryPage(
      {
        data: [summary],
        included: [
          {
            type: "Person",
            id: "8",
            attributes: { first_donated_at: "2020-01-05T12:00:00Z", name: "must not persist" },
          },
        ],
      },
      page,
      "giving",
    );
    expect(parsed.entities.find((e) => e.type === "JointGiver")).toMatchObject({
      id: "7",
      relationships: { primary: { data: { id: "7" } }, joint_giver: { data: { id: "8" } } },
    });
    expect(JSON.stringify(parsed)).not.toContain("must not persist");
    expect(parsed.nextPages.some((p) => p.type === "JointGiver")).toBe(false);
  });
  it("resolves persisted old association pages through a filtered collection without resetting their run", () => {
    const old = { type: "JointGiver", path: "/giving/v2/donor_summaries/7/joint_giver" };
    const url = new URL(ministryPagePath(old, "giving"), "https://api.planningcenteronline.com");
    expect(url.pathname).toBe("/giving/v2/donor_summaries");
    expect(url.searchParams.get("where[person_id]")).toBe("7");
    const parsed = parseMinistryPage({ data: [summary] }, old, "giving");
    expect(parsed.entities).toHaveLength(1);
    expect(parsed.entities[0].type).toBe("JointGiver");
    expect(parsed.nextPages).toEqual([]);
    expect(() => parseMinistryPage({ data: [{ ...summary, id: "9" }] }, old, "giving")).toThrow();
    expect(
      parseMinistryPage({ data: [] }, old, "giving").entities[0].attributes.linkage_unavailable,
    ).toBe(true);
  });
  it("distinguishes explicit null from absent linkage and rejects unrelated included people", () => {
    expect(
      parseMinistryPage(
        { data: [{ ...summary, relationships: { joint_giver: { data: null } } }] },
        page,
        "giving",
      ).entities.find((e) => e.type === "JointGiver")?.relationships.joint_giver.data,
    ).toBeNull();
    expect(() =>
      parseMinistryPage({ data: [{ ...summary, relationships: {} }] }, page, "giving"),
    ).toThrow();
    expect(() =>
      parseMinistryPage(
        { data: [summary], included: [{ type: "Person", id: "99", attributes: {} }] },
        page,
        "giving",
      ),
    ).toThrow();
  });
});
const now = new Date("2026-11-10T12:00:00Z"),
  start = "2026-11-01",
  end = "2026-11-15";
const r = (type: string, id: string) => ({ data: { type, id } });
const e = (
  type: string,
  id: string,
  attributes: Record<string, unknown>,
  relationships: SourceFact["relationships"] = {},
  sourceCollection: string | null = null,
): SourceFact => ({ type, id, attributes, relationships, sourceCollection });
const mapping = (
  product: string,
  objectType: string,
  externalId: string,
  measure: string,
  ministry = "transit",
): SourceMapping => ({
  id: `${objectType}-${measure}`,
  product,
  objectType,
  externalId,
  measure,
  ministry,
  scope: "all",
  effectiveFrom: "2020-01-01",
  effectiveTo: null,
});
const serviceRoute = (sourceTimeId: string, ministry: string, scope: string): SourceMapping => ({
  ...mapping("check_ins", "EventTime", sourceTimeId, "service_session", ministry),
  scope,
});
const giving = (id: string, attrs: Record<string, unknown> = {}) =>
  e(
    "Donation",
    id,
    {
      amount_cents: 10555,
      amount_currency: "USD",
      payment_status: "succeeded",
      refunded: false,
      received_at: "2026-11-09T05:30:00Z",
      ...attrs,
    },
    { person: r("Person", "998877665544"), recurring_donation: { data: null } },
  );
describe("ministry source-to-metric semantics", () => {
  it("uses Chicago received dates, cents and succeeded/nonrefunded gifts, not future schedules", () => {
    const result = compileMinistryFacts(
      "giving",
      [
        giving("1"),
        giving("2", { payment_status: "pending" }),
        giving("3", { payment_status: "failed" }),
        giving("4", { refunded: true }),
        giving("1"),
        e("RecurringDonation", "5", { status: "active", amount_cents: 99999 }),
      ],
      [],
      start,
      end,
      now,
    );
    const received = result.values.find((v) => v.measure === "all_fund_giving")!;
    expect(received).toMatchObject({ week: "2026-11-08", value: 10555, unit: "USD_minor" });
    expect(result.values.find((v) => v.measure === "recurring_schedules")).toMatchObject({
      value: 1,
      week: "2026-11-15",
    });
    expect(JSON.stringify(result)).not.toContain("998877665544");
  });
  it("keeps currencies separate and never folds refunds or funds into church totals twice", () => {
    const result = compileMinistryFacts(
      "giving",
      [
        giving("1"),
        giving("2", { amount_currency: "EUR", amount_cents: 100 }),
        e(
          "Designation",
          "10",
          { amount_cents: 10555, amount_currency: "USD" },
          { fund: r("Fund", "8") },
          "/giving/v2/donations/1/designations",
        ),
        e(
          "Designation",
          "12",
          { amount_cents: 100, amount_currency: "EUR" },
          { fund: r("Fund", "9") },
          "/giving/v2/donations/2/designations",
        ),
        e("Refund", "11", {
          amount_cents: 500,
          amount_currency: "USD",
          refunded_at: "2026-11-02T10:00:00Z",
        }),
      ],
      [mapping("giving", "Fund", "8", "fund_giving", "giving")],
      start,
      end,
      now,
    );
    expect(
      result.values.filter((v) => v.measure === "all_fund_giving").map((v) => [v.unit, v.value]),
    ).toEqual([
      ["USD_minor", 10555],
      ["EUR_minor", 100],
    ]);
    expect(result.values.find((v) => v.measure === "refund_total")?.value).toBe(500);
    expect(result.values.find((v) => v.measure === "fund_giving")?.value).toBe(10555);
  });
  it("rejects unsafe monetary precision instead of rounding arbitrary fractions", () => {
    expect(exactMinorUnits(123.45)).toBe(12345);
    expect(exactMinorUnits(0.29)).toBe(29);
    expect(() => exactMinorUnits(1.234)).toThrow();
    expect(() => exactMinorUnits(Number.MAX_SAFE_INTEGER)).toThrow();
  });
  it("reports signed PCO refunds as magnitudes without hiding or reducing received giving", () => {
    const refund = e("Refund", "refund-signed", {
      amount_cents: -500,
      amount_currency: "USD",
      refunded_at: "2026-11-02T10:00:00Z",
    });
    const result = compileMinistryFacts("giving", [giving("1"), refund], [], start, end, now);
    expect(result.issues).toEqual([]);
    expect(result.values.find((row) => row.measure === "refund_total")).toMatchObject({
      value: 500,
      quality: "complete",
      unit: "USD_minor",
    });
    expect(result.values.find((row) => row.measure === "all_fund_giving")).toMatchObject({
      value: 10555,
      quality: "complete",
    });
    expect(refund.attributes.amount_cents).toBe(-500);
  });
  it("uses only mapped General Giving designations from split gifts, deduplicates, and keeps other fund totals separate", () => {
    const designation = (id: string, fund: string, amount: number) =>
      e(
        "Designation",
        id,
        { amount_cents: amount, amount_currency: "USD" },
        { fund: r("Fund", fund) },
        "/giving/v2/donations/1/designations",
      );
    const general = designation("10", "8", 3000);
    const result = compileMinistryFacts(
      "giving",
      [giving("1"), general, general, designation("11", "9", 7555)],
      [mapping("giving", "Fund", "8", "giving_total", "giving")],
      start,
      end,
      now,
    );
    expect(result.issues).toEqual([]);
    expect(result.values.find((row) => row.measure === "giving_total")).toMatchObject({
      value: 3000,
      quality: "complete",
      unit: "USD_minor",
    });
    expect(result.values.find((row) => row.measure === "all_fund_giving")?.value).toBe(10555);
  });
  it("keeps Fuel campaigns separate even when gifts are received in the same week", () => {
    const designation = (id: string, fund: string, amount: number) =>
      e(
        "Designation",
        id,
        { amount_cents: amount, amount_currency: "USD" },
        { fund: r("Fund", fund) },
        "/giving/v2/donations/1/designations",
      );
    const result = compileMinistryFacts(
      "giving",
      [
        giving("1"),
        designation("11", "8", 7555),
        designation("12", "9", 1000),
        designation("13", "10", 2000),
      ],
      [
        mapping("giving", "Fund", "8", "giving_total", "giving"),
        { ...mapping("giving", "Fund", "9", "fund_giving", "giving"), scope: "fuel-2023" },
        { ...mapping("giving", "Fund", "10", "fund_giving", "giving"), scope: "fuel-2024" },
      ],
      start,
      end,
      now,
    );
    expect(result.issues).toEqual([]);
    expect(result.values.filter((row) => row.measure === "fund_giving")).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ scope: "fuel-2023", value: 1000, quality: "complete" }),
        expect.objectContaining({ scope: "fuel-2024", value: 2000, quality: "complete" }),
      ]),
    );
    expect(result.values.filter((row) => row.measure === "fund_giving")).toHaveLength(2);
    expect(result.values.find((row) => row.measure === "giving_total")?.value).toBe(7555);
    expect(result.values.find((row) => row.measure === "all_fund_giving")?.value).toBe(10555);
  });
  it("reports observed zero for mapped funds only when other-fund allocations are complete", () => {
    const m = { ...mapping("giving", "Fund", "8", "fund_giving", "giving"), scope: "care" };
    const designation = (amount: number) =>
      e(
        "Designation",
        "11",
        { amount_cents: amount, amount_currency: "USD" },
        { fund: r("Fund", "9") },
        "/giving/v2/donations/1/designations",
      );
    const complete = compileMinistryFacts(
      "giving",
      [giving("1"), designation(10555)],
      [m],
      start,
      end,
      now,
    );
    expect(complete.issues).toEqual([]);
    expect(complete.values.find((row) => row.measure === "fund_giving")).toMatchObject({
      scope: "care",
      value: 0,
      quality: "complete",
    });
    for (const records of [[giving("1")], [giving("1"), designation(1000)]]) {
      const incomplete = compileMinistryFacts("giving", records, [m], start, end, now);
      expect(incomplete.issues).toContain("designation_coverage_incomplete");
      expect(
        incomplete.values.some((row) => row.measure === "fund_giving" && row.value === 0),
      ).toBe(false);
    }
    const inactive = compileMinistryFacts(
      "giving",
      [giving("1"), designation(10555)],
      [{ ...m, effectiveFrom: "2027-01-01" }],
      start,
      end,
      now,
    );
    expect(inactive.values.some((row) => row.measure === "fund_giving")).toBe(false);
  });
  it("reports observed zero General Giving for a fully allocated gift to another fund", () => {
    const result = compileMinistryFacts(
      "giving",
      [
        giving("1"),
        e(
          "Designation",
          "11",
          { amount_cents: 10555, amount_currency: "USD" },
          { fund: r("Fund", "9") },
          "/giving/v2/donations/1/designations",
        ),
      ],
      [mapping("giving", "Fund", "8", "giving_total", "giving")],
      start,
      end,
      now,
    );
    expect(result.values.find((row) => row.measure === "giving_total")).toMatchObject({
      value: 0,
      quality: "complete",
    });
  });
  it("never falls back to whole donations when General Giving allocation coverage is incomplete", () => {
    const result = compileMinistryFacts(
      "giving",
      [giving("1")],
      [mapping("giving", "Fund", "8", "giving_total", "giving")],
      start,
      end,
      now,
    );
    expect(result.issues).toContain("designation_coverage_incomplete");
    expect(result.values.find((row) => row.measure === "giving_total")).toBeUndefined();
    expect(result.values.find((row) => row.measure === "all_fund_giving")).toMatchObject({
      value: 10555,
      quality: "complete",
    });
  });
  it("does not infer General Giving from a fund's name, default flag or donation total", () => {
    const result = compileMinistryFacts(
      "giving",
      [giving("1"), e("Fund", "8", { name: "General Giving", default: true })],
      [],
      start,
      end,
      now,
    );
    expect(result.values.some((row) => row.measure === "giving_total")).toBe(false);
  });
  it("does not treat memberships, cancelled meetings or RSVPs as attendance", () => {
    const records = [
      e("Group", "1", { archived_at: null }),
      e(
        "Membership",
        "2",
        { role: "leader" },
        { group: r("Group", "1"), person: r("Person", "3") },
      ),
      e(
        "Event",
        "4",
        { starts_at: "2026-11-04T12:00:00Z", ends_at: "2026-11-04T13:00:00Z", canceled: false },
        { group: r("Group", "1") },
      ),
      e(
        "Event",
        "5",
        { starts_at: "2026-11-04T12:00:00Z", ends_at: "2026-11-04T13:00:00Z", canceled: true },
        { group: r("Group", "1") },
      ),
      e(
        "Attendance",
        "6",
        { attended: true },
        { event: r("Event", "4"), person: r("Person", "3") },
      ),
      e(
        "Attendance",
        "7",
        { attended: true },
        { event: r("Event", "4"), person: r("Person", "3") },
      ),
      e(
        "Attendance",
        "8",
        { attended: false },
        { event: r("Event", "4"), person: r("Person", "9") },
      ),
      e(
        "Attendance",
        "9",
        { attended: true },
        { event: r("Event", "5"), person: r("Person", "9") },
      ),
    ];
    const result = compileMinistryFacts(
      "groups",
      records,
      [mapping("groups", "Group", "1", "group_attendance", "connection")],
      start,
      end,
      now,
    );
    expect(result.values.find((v) => v.measure === "group_attendance")?.value).toBe(1);
    expect(result.values.find((v) => v.measure === "group_memberships")).toMatchObject({
      value: 1,
      week: "2026-11-15",
    });
  });
  it("counts unique participants only across mapped, active Groups", () => {
    const records = [
      e("GroupType", "eligible-type", { name: "Groups" }),
      e("GroupType", "unmapped-type", { name: "Other" }),
      e(
        "Group",
        "active-1",
        { archived_at: null },
        { group_type: r("GroupType", "eligible-type") },
      ),
      e(
        "Group",
        "active-2",
        { archived_at: null },
        { group_type: r("GroupType", "eligible-type") },
      ),
      e(
        "Group",
        "unmapped",
        { archived_at: null },
        { group_type: r("GroupType", "unmapped-type") },
      ),
      e(
        "Group",
        "archived",
        { archived_at: "2026-01-01T00:00:00Z" },
        {
          group_type: r("GroupType", "eligible-type"),
        },
      ),
      e(
        "Membership",
        "member-1",
        { role: "member" },
        {
          group: r("Group", "active-1"),
          person: r("Person", "person-1"),
        },
      ),
      e(
        "Membership",
        "member-2",
        { role: "member" },
        {
          group: r("Group", "active-2"),
          person: r("Person", "person-1"),
        },
      ),
      e(
        "Membership",
        "leader-1",
        { role: "leader" },
        {
          group: r("Group", "active-1"),
          person: r("Person", "person-2"),
        },
      ),
      e(
        "Membership",
        "unmapped-member",
        { role: "member" },
        {
          group: r("Group", "unmapped"),
          person: r("Person", "person-3"),
        },
      ),
      e(
        "Membership",
        "archived-member",
        { role: "member" },
        {
          group: r("Group", "archived"),
          person: r("Person", "person-4"),
        },
      ),
    ];
    const result = compileMinistryFacts(
      "groups",
      records,
      [mapping("groups", "GroupType", "eligible-type", "group_attendance", "connection")],
      start,
      end,
      now,
    );
    expect(result.values.find((row) => row.measure === "group_participants")).toMatchObject({
      scope: "all",
      week: "2026-11-15",
      value: 2,
      quality: "complete",
    });
  });
  it("separates distinct participants from attendance at each checked meeting", () => {
    const records = [
      e("GroupType", "eligible-type", { name: "Groups" }),
      e("Group", "group-1", { archived_at: null }, { group_type: r("GroupType", "eligible-type") }),
      e("Group", "group-2", { archived_at: null }, { group_type: r("GroupType", "eligible-type") }),
      e(
        "Membership",
        "membership-1",
        { role: "member" },
        {
          group: r("Group", "group-1"),
          person: r("Person", "person-1"),
        },
      ),
      e(
        "Membership",
        "membership-2",
        { role: "member" },
        {
          group: r("Group", "group-2"),
          person: r("Person", "person-1"),
        },
      ),
      e(
        "Event",
        "event-1",
        {
          starts_at: "2026-11-08T15:00:00Z",
          ends_at: "2026-11-08T16:00:00Z",
          canceled: false,
        },
        { group: r("Group", "group-1") },
      ),
      e(
        "Event",
        "event-2",
        {
          starts_at: "2026-11-08T17:00:00Z",
          ends_at: "2026-11-08T18:00:00Z",
          canceled: false,
        },
        { group: r("Group", "group-2") },
      ),
      e(
        "Attendance",
        "attendance-1",
        { attended: true },
        {
          event: r("Event", "event-1"),
          person: r("Person", "person-1"),
        },
      ),
      e(
        "Attendance",
        "attendance-duplicate",
        { attended: true },
        {
          event: r("Event", "event-1"),
          person: r("Person", "person-1"),
        },
      ),
      e(
        "Attendance",
        "attendance-2",
        { attended: true },
        {
          event: r("Event", "event-2"),
          person: r("Person", "person-1"),
        },
      ),
      e(
        "Attendance",
        "rsvp-only",
        { attended: false },
        {
          event: r("Event", "event-2"),
          person: r("Person", "person-2"),
        },
      ),
    ];
    const result = compileMinistryFacts(
      "groups",
      records,
      [mapping("groups", "GroupType", "eligible-type", "group_attendance", "connection")],
      start,
      end,
      now,
    );

    expect(result.values.find((row) => row.measure === "group_participants")?.value).toBe(1);
    expect(result.values.find((row) => row.measure === "group_memberships")?.value).toBe(2);
    expect(result.values.find((row) => row.measure === "group_count")?.value).toBe(2);
    expect(result.values.find((row) => row.measure === "group_attendance")?.value).toBe(2);
    expect(JSON.stringify(result)).not.toMatch(/person-1|person-2/);
  });
  it("counts attended events only for the mapped GroupType category", () => {
    const records = [
      e("GroupType", "groups-category", { name: "Groups" }),
      e("GroupType", "leaders-category", { name: "Leaders" }),
      e(
        "Group",
        "group-1",
        { archived_at: null },
        {
          group_type: r("GroupType", "groups-category"),
        },
      ),
      e(
        "Group",
        "group-2",
        { archived_at: null },
        {
          group_type: r("GroupType", "leaders-category"),
        },
      ),
      e(
        "Event",
        "event-1",
        {
          starts_at: "2026-11-09T12:00:00Z",
          ends_at: "2026-11-09T13:00:00Z",
          canceled: false,
        },
        { group: r("Group", "group-1") },
      ),
      e(
        "Event",
        "event-2",
        {
          starts_at: "2026-11-09T12:00:00Z",
          ends_at: "2026-11-09T13:00:00Z",
          canceled: false,
        },
        { group: r("Group", "group-2") },
      ),
      e(
        "Attendance",
        "attendance-1",
        { attended: true },
        {
          event: r("Event", "event-1"),
          person: r("Person", "person-1"),
        },
      ),
      e(
        "Attendance",
        "attendance-2",
        { attended: true },
        {
          event: r("Event", "event-2"),
          person: r("Person", "person-2"),
        },
      ),
    ];
    const result = compileMinistryFacts(
      "groups",
      records,
      [mapping("groups", "GroupType", "groups-category", "group_attendance", "connection")],
      start,
      end,
      now,
    );
    expect(result.values.filter((row) => row.measure === "group_attendance")).toEqual([
      expect.objectContaining({
        ministry: "connection",
        measure: "group_attendance",
        week: "2026-11-15",
        value: 1,
      }),
    ]);
  });
  it("counts guest attendance, deduplicates rechecks and bounds first-known by imported history", () => {
    const records = [
      e("EventPeriod", "1", { starts_at: "2026-11-08T15:00:00Z" }, { event: r("Event", "9") }),
      e(
        "CheckIn",
        "2",
        { kind: "Regular" },
        {
          event_period: r("EventPeriod", "1"),
          person: r("Person", "3"),
          locations: { data: [] },
          event_times: { data: [] },
        },
      ),
      e(
        "CheckIn",
        "4",
        { kind: "Regular" },
        {
          event_period: r("EventPeriod", "1"),
          person: r("Person", "3"),
          locations: { data: [] },
          event_times: { data: [] },
        },
      ),
      e(
        "CheckIn",
        "5",
        { kind: "Volunteer" },
        {
          event_period: r("EventPeriod", "1"),
          person: r("Person", "6"),
          locations: { data: [] },
          event_times: { data: [] },
        },
      ),
      e(
        "CheckIn",
        "6",
        { kind: "Guest" },
        {
          event_period: r("EventPeriod", "1"),
          person: r("Person", "10"),
          locations: { data: [] },
          event_times: { data: [] },
        },
      ),
    ];
    const result = compileMinistryFacts(
      "check_ins",
      records,
      ["attendance", "volunteers", "first_known"].map((m) => mapping("check_ins", "Event", "9", m)),
      start,
      end,
      now,
      new Map([["4", "exclude"]]),
    );
    expect(result.values.find((v) => v.measure === "attendance")?.value).toBe(2);
    expect(result.values.find((v) => v.measure === "volunteers")?.value).toBe(1);
    expect(result.values.find((v) => v.measure === "first_known")).toMatchObject({
      value: 1,
      flags: ["limited_to_imported_history"],
    });
  });
  it("excludes non-Sunday Check-Ins instead of rolling them into a Sunday week", () => {
    const result = compileMinistryFacts(
      "check_ins",
      [
        e(
          "EventPeriod",
          "saturday-period",
          { starts_at: "2026-11-07T15:00:00Z" },
          { event: r("Event", "9") },
        ),
        e(
          "EventPeriod",
          "sunday-period",
          { starts_at: "2026-11-08T15:00:00Z" },
          { event: r("Event", "9") },
        ),
        e(
          "CheckIn",
          "saturday-missing-profile",
          { kind: "Guest" },
          {
            event_period: r("EventPeriod", "saturday-period"),
            person: { data: null },
            locations: { data: [] },
          },
        ),
        e(
          "CheckIn",
          "sunday-checkin",
          { kind: "Regular" },
          {
            event_period: r("EventPeriod", "sunday-period"),
            person: r("Person", "3"),
            locations: { data: [] },
          },
        ),
      ],
      [mapping("check_ins", "Event", "9", "attendance")],
      start,
      end,
      now,
    );
    expect(result.values.find((row) => row.measure === "attendance")).toMatchObject({
      value: 1,
      quality: "complete",
    });
    expect(result.issues).toContain("non_sunday_checkins_excluded");
    expect(result.issues.some((issue) => issue.startsWith("unresolved_checkins_pending"))).toBe(
      false,
    );
  });
  it("scopes unresolved Check-In quality to its mapped Sunday", () => {
    const result = compileMinistryFacts(
      "check_ins",
      [
        e(
          "EventPeriod",
          "reviewed-period",
          { starts_at: "2026-11-08T15:00:00Z" },
          { event: r("Event", "9") },
        ),
        e(
          "EventPeriod",
          "complete-period",
          { starts_at: "2026-11-15T15:00:00Z" },
          { event: r("Event", "9") },
        ),
        e(
          "EventPeriod",
          "other-ministry-period",
          { starts_at: "2026-11-08T16:00:00Z" },
          { event: r("Event", "10") },
        ),
        e("Person", "reviewed-person", {}),
        e("Person", "complete-person", {}),
        e("Person", "other-ministry-person", {}),
        e(
          "CheckIn",
          "unresolved-checkin",
          { kind: "Regular" },
          {
            event_period: r("EventPeriod", "reviewed-period"),
            person: { data: null },
            locations: { data: [] },
          },
        ),
        e(
          "CheckIn",
          "reviewed-sunday-checkin",
          { kind: "Regular" },
          {
            event_period: r("EventPeriod", "reviewed-period"),
            person: r("Person", "reviewed-person"),
            locations: { data: [] },
          },
        ),
        e(
          "CheckIn",
          "complete-sunday-checkin",
          { kind: "Regular" },
          {
            event_period: r("EventPeriod", "complete-period"),
            person: r("Person", "complete-person"),
            locations: { data: [] },
          },
        ),
        e(
          "CheckIn",
          "other-ministry-checkin",
          { kind: "Regular" },
          {
            event_period: r("EventPeriod", "other-ministry-period"),
            person: r("Person", "other-ministry-person"),
            locations: { data: [] },
          },
        ),
      ],
      [
        mapping("check_ins", "Event", "9", "attendance", "upstreet"),
        mapping("check_ins", "Event", "10", "attendance", "waumba-land"),
      ],
      start,
      end,
      now,
    );

    expect(result.issues).toContain("unresolved_checkins_pending:1");
    expect(result.values).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          ministry: "upstreet",
          week: "2026-11-08",
          value: 1,
          quality: "partial",
        }),
        expect.objectContaining({
          ministry: "waumba-land",
          week: "2026-11-08",
          value: 1,
          quality: "complete",
        }),
        expect.objectContaining({
          ministry: "upstreet",
          week: "2026-11-15",
          value: 1,
          quality: "complete",
        }),
      ]),
    );
  });
  it("keeps the wider source incomplete when an unresolved Check-In has no date", () => {
    const result = compileMinistryFacts(
      "check_ins",
      [
        e(
          "EventPeriod",
          "first-period",
          { starts_at: "2026-11-08T15:00:00Z" },
          { event: r("Event", "9") },
        ),
        e(
          "EventPeriod",
          "second-period",
          { starts_at: "2026-11-15T15:00:00Z" },
          { event: r("Event", "9") },
        ),
        e("Person", "first-person", {}),
        e("Person", "second-person", {}),
        e("CheckIn", "undated-checkin", { kind: "Regular" }),
        e(
          "CheckIn",
          "first-sunday-checkin",
          { kind: "Regular" },
          {
            event_period: r("EventPeriod", "first-period"),
            person: r("Person", "first-person"),
            locations: { data: [] },
          },
        ),
        e(
          "CheckIn",
          "second-sunday-checkin",
          { kind: "Regular" },
          {
            event_period: r("EventPeriod", "second-period"),
            person: r("Person", "second-person"),
            locations: { data: [] },
          },
        ),
      ],
      [mapping("check_ins", "Event", "9", "attendance", "upstreet")],
      start,
      end,
      now,
    );

    expect(result.values).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ week: "2026-11-08", quality: "partial" }),
        expect.objectContaining({ week: "2026-11-15", quality: "partial" }),
      ]),
    );
  });
  it("classifies current student service check-ins through mapped Group memberships only", () => {
    const checkIns = [
      e("EventPeriod", "period", { starts_at: "2026-11-08T15:00:00Z" }, { event: r("Event", "9") }),
      e("EventTime", "time", { starts_at: "2026-11-08T15:00:00Z" }, { event: r("Event", "9") }),
      e(
        "CheckIn",
        "student-checkin",
        { kind: "Guest" },
        {
          event_period: r("EventPeriod", "period"),
          event_times: r("EventTime", "time"),
          person: r("Person", "student"),
          locations: { data: [] },
        },
      ),
    ];
    const groups = [
      e("Group", "10", { archived_at: null }),
      e(
        "Membership",
        "membership",
        { joined_at: "2026-01-01", role: "member" },
        { group: r("Group", "10"), person: r("Person", "student") },
      ),
    ];
    const result = compileMinistryFacts(
      "check_ins",
      checkIns,
      [serviceRoute("time", "transit", "service-1")],
      start,
      end,
      now,
      new Map(),
      groups,
      [mapping("groups", "Group", "10", "student_group_classification", "transit")],
      new Date("2026-11-10T12:00:00Z"),
    );
    expect(result.values).toContainEqual(
      expect.objectContaining({
        ministry: "transit",
        measure: "attendance",
        scope: "service-1",
        week: "2026-11-08",
        value: 1,
      }),
    );
    expect(result.values.some((row) => row.ministry === "service-programming")).toBe(false);
  });
  it.each([
    {
      linked: "time-11",
      room: "9:00 7th Grade Guys",
      scope: "service-1",
      date: "2026-11-08",
      firstStart: "15:00",
    },
    {
      linked: "time-evening",
      room: "9:00 6th Grade Girls",
      scope: "service-1",
      date: "2026-11-08",
      firstStart: "15:00",
    },
    {
      linked: "time-9",
      room: "11:00 8th Grade Guys",
      scope: "service-2",
      date: "2026-11-08",
      firstStart: "15:00",
    },
    {
      linked: "time-11",
      room: "9:30 7th Grade Guys",
      scope: "service-1",
      date: "2026-12-06",
      firstStart: "15:30",
    },
  ])(
    "uses actual Transit room attendance over $linked",
    ({ linked, room, scope, date, firstStart }) => {
      const facts = [
        e(
          "EventPeriod",
          "period",
          { starts_at: `${date}T${firstStart}:00Z` },
          { event: r("Event", "9") },
        ),
        ...[
          ["time-9", firstStart],
          ["time-11", "17:00"],
          ["time-evening", "22:30"],
        ].map(([id, time]) =>
          e("EventTime", id, { starts_at: `${date}T${time}:00Z` }, { event: r("Event", "9") }),
        ),
        e("Location", "room", { name: room }),
        ...["one", "recheck"].map((id) =>
          e(
            "CheckIn",
            id,
            { kind: "Regular" },
            {
              event_period: r("EventPeriod", "period"),
              event_times: r("EventTime", linked),
              person: r("Person", "student"),
              locations: r("Location", "room"),
            },
          ),
        ),
      ];
      const result = compileMinistryFacts(
        "check_ins",
        facts,
        [
          serviceRoute("time-9", "transit", "service-1"),
          serviceRoute("time-11", "transit", "service-2"),
          serviceRoute("time-evening", "insideout", "service-3"),
        ],
        date,
        date,
        new Date(`${date}T23:59:00-06:00`),
      );
      expect(result.values.filter((v) => v.measure === "attendance" && v.scope === scope)).toEqual([
        expect.objectContaining({ ministry: "transit", scope, value: 1 }),
      ]);
    },
  );
  it("keeps every confirmed service scope linked to one Check-In", () => {
    const checkIns = [
      e("EventPeriod", "period", { starts_at: "2026-11-08T15:00:00Z" }, { event: r("Event", "9") }),
      e("EventTime", "time-9", { starts_at: "2026-11-08T15:00:00Z" }, { event: r("Event", "9") }),
      e("EventTime", "time-11", { starts_at: "2026-11-08T17:00:00Z" }, { event: r("Event", "9") }),
      e(
        "CheckInTime",
        "checkin-time-9",
        { kind: "Regular" },
        {
          check_in: r("CheckIn", "multi-service"),
          event_time: r("EventTime", "time-9"),
          location: r("Location", "room"),
        },
      ),
      e(
        "CheckInTime",
        "checkin-time-11",
        { kind: "Regular" },
        {
          check_in: r("CheckIn", "multi-service"),
          event_time: r("EventTime", "time-11"),
          location: r("Location", "room"),
        },
      ),
      e(
        "CheckIn",
        "multi-service",
        { kind: "Regular" },
        {
          event_period: r("EventPeriod", "period"),
          event_times: {
            data: [
              { type: "EventTime", id: "time-9" },
              { type: "EventTime", id: "time-11" },
            ],
          },
          person: r("Person", "child"),
          locations: { data: [{ type: "Location", id: "room" }] },
        },
      ),
    ];
    const result = compileMinistryFacts(
      "check_ins",
      checkIns,
      [
        serviceRoute("time-9", "upstreet", "service-1"),
        serviceRoute("time-11", "upstreet", "service-2"),
        mapping("check_ins", "Location", "room", "attendance", "upstreet"),
      ],
      start,
      end,
      now,
    );
    expect(
      result.values.filter((row) => row.ministry === "upstreet" && row.measure === "attendance"),
    ).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ scope: "service-1", value: 1 }),
        expect.objectContaining({ scope: "service-2", value: 1 }),
        expect.objectContaining({ scope: "all", value: 1 }),
      ]),
    );
  });
  it("uses CheckInTime pairs instead of cross-joining linked times and locations", () => {
    const facts = [
      e(
        "EventPeriod",
        "period",
        { starts_at: "2026-11-08T15:00:00Z" },
        { event: r("Event", "event") },
      ),
      e(
        "EventTime",
        "time-9",
        { starts_at: "2026-11-08T15:00:00Z" },
        { event: r("Event", "event") },
      ),
      e(
        "EventTime",
        "time-11",
        { starts_at: "2026-11-08T17:00:00Z" },
        { event: r("Event", "event") },
      ),
      e("Location", "upstreet-room", { name: "1st Grade" }),
      e("Location", "transit-room", { name: "11:00 7th Grade" }),
      e(
        "CheckIn",
        "cross-linked-checkin",
        { kind: "Regular" },
        {
          person: r("Person", "child"),
          event_period: r("EventPeriod", "period"),
          event_times: {
            data: [
              { type: "EventTime", id: "time-9" },
              { type: "EventTime", id: "time-11" },
            ],
          },
          locations: {
            data: [
              { type: "Location", id: "upstreet-room" },
              { type: "Location", id: "transit-room" },
            ],
          },
        },
      ),
      e(
        "CheckInTime",
        "exact-pair",
        { kind: "Regular" },
        {
          check_in: r("CheckIn", "cross-linked-checkin"),
          event_time: r("EventTime", "time-9"),
          location: r("Location", "upstreet-room"),
        },
      ),
    ];
    const result = compileMinistryFacts(
      "check_ins",
      facts,
      [
        serviceRoute("time-9", "upstreet", "service-1"),
        serviceRoute("time-11", "upstreet", "service-2"),
        serviceRoute("time-9", "transit", "service-1"),
        serviceRoute("time-11", "transit", "service-2"),
        mapping("check_ins", "Location", "upstreet-room", "attendance", "upstreet"),
        mapping("check_ins", "Location", "transit-room", "attendance", "transit"),
      ],
      "2026-11-08",
      "2026-11-08",
      new Date("2026-11-10T12:00:00Z"),
    );

    expect(result.values).toContainEqual(
      expect.objectContaining({
        ministry: "upstreet",
        measure: "attendance",
        scope: "service-1",
        value: 1,
      }),
    );
    expect(
      result.values.some(
        (row) =>
          row.measure === "attendance" &&
          (row.ministry === "transit" || row.scope === "service-2") &&
          row.value === 1,
      ),
    ).toBe(false);
  });
  it("keeps child first-time attribution at ministry grain when a child changes service", () => {
    const checkIns = [
      e(
        "EventPeriod",
        "period-1",
        { starts_at: "2026-11-01T15:00:00Z" },
        { event: r("Event", "event-1") },
      ),
      e(
        "EventPeriod",
        "period-2",
        { starts_at: "2026-11-08T17:00:00Z" },
        { event: r("Event", "event-2") },
      ),
      e(
        "EventTime",
        "time-1",
        { starts_at: "2026-11-01T15:00:00Z" },
        { event: r("Event", "event-1") },
      ),
      e(
        "EventTime",
        "time-2",
        { starts_at: "2026-11-08T17:00:00Z" },
        { event: r("Event", "event-2") },
      ),
      e(
        "CheckIn",
        "first-visit",
        { kind: "Regular" },
        {
          event_period: r("EventPeriod", "period-1"),
          event_times: r("EventTime", "time-1"),
          person: r("Person", "child"),
          locations: r("Location", "room"),
        },
      ),
      e(
        "CheckIn",
        "service-switch",
        { kind: "Regular" },
        {
          event_period: r("EventPeriod", "period-2"),
          event_times: r("EventTime", "time-2"),
          person: r("Person", "child"),
          locations: r("Location", "room"),
        },
      ),
    ];
    const result = compileMinistryFacts(
      "check_ins",
      checkIns,
      [
        serviceRoute("time-1", "upstreet", "service-1"),
        serviceRoute("time-2", "upstreet", "service-2"),
        mapping("check_ins", "Location", "room", "attendance", "upstreet"),
        mapping("check_ins", "Location", "room", "first_known", "upstreet"),
      ],
      "2026-11-01",
      "2026-11-15",
      now,
    );
    expect(result.values).toContainEqual(
      expect.objectContaining({
        measure: "first_known",
        scope: "service-1",
        week: "2026-11-01",
        value: 1,
      }),
    );
    expect(result.values).toContainEqual(
      expect.objectContaining({
        measure: "first_known",
        scope: "all",
        week: "2026-11-01",
        value: 1,
      }),
    );
    expect(
      result.values.some(
        (row) =>
          row.measure === "first_known" && row.scope === "service-2" && row.week === "2026-11-08",
      ),
    ).toBe(false);
    expect(result.values).toContainEqual(
      expect.objectContaining({
        measure: "attendance",
        scope: "all",
        week: "2026-11-08",
        value: 1,
      }),
    );
  });
  it("does not call a returning child first-time when the first visit predates the selected range", () => {
    const checkIns = [
      e(
        "EventPeriod",
        "earlier-period",
        { starts_at: "2026-10-25T15:00:00Z" },
        {
          event: r("Event", "9"),
        },
      ),
      e(
        "EventPeriod",
        "selected-period",
        { starts_at: "2026-11-08T15:00:00Z" },
        {
          event: r("Event", "9"),
        },
      ),
      e(
        "CheckIn",
        "earlier-first-visit",
        { kind: "Regular" },
        {
          event_period: r("EventPeriod", "earlier-period"),
          person: r("Person", "child"),
          locations: r("Location", "room"),
        },
      ),
      e(
        "CheckIn",
        "selected-return-visit",
        { kind: "Regular" },
        {
          event_period: r("EventPeriod", "selected-period"),
          person: r("Person", "child"),
          locations: r("Location", "room"),
        },
      ),
    ];
    const result = compileMinistryFacts(
      "check_ins",
      checkIns,
      [
        mapping("check_ins", "Event", "9", "attendance", "upstreet"),
        mapping("check_ins", "Event", "9", "first_known", "upstreet"),
      ],
      "2026-11-08",
      "2026-11-08",
      now,
    );

    expect(result.values).toContainEqual(
      expect.objectContaining({
        ministry: "upstreet",
        measure: "attendance",
        scope: "all",
        week: "2026-11-08",
        value: 1,
      }),
    );
    expect(
      result.values.some((row) => row.measure === "first_known" && row.week === "2026-11-08"),
    ).toBe(false);
  });
  it("classifies a student through the mapped GroupType of their Group", () => {
    const checkIns = [
      e("EventPeriod", "period", { starts_at: "2026-11-08T15:00:00Z" }, { event: r("Event", "9") }),
      e("EventTime", "time", { starts_at: "2026-11-08T15:00:00Z" }, { event: r("Event", "9") }),
      e(
        "CheckIn",
        "student-checkin",
        { kind: "Regular" },
        {
          event_period: r("EventPeriod", "period"),
          event_times: r("EventTime", "time"),
          person: r("Person", "student"),
          locations: { data: [] },
        },
      ),
    ];
    const groups = [
      e("Group", "10", { archived_at: null }, { group_type: r("GroupType", "student-type") }),
      e(
        "Membership",
        "membership",
        { joined_at: "2026-01-01", role: "member" },
        { group: r("Group", "10"), person: r("Person", "student") },
      ),
    ];
    const result = compileMinistryFacts(
      "check_ins",
      checkIns,
      [serviceRoute("time", "transit", "service-1")],
      start,
      end,
      now,
      new Map(),
      groups,
      [mapping("groups", "GroupType", "student-type", "student_group_classification", "transit")],
      new Date("2026-11-10T12:00:00Z"),
    );

    expect(result.values).toContainEqual(
      expect.objectContaining({
        ministry: "transit",
        measure: "attendance",
        scope: "service-1",
        week: "2026-11-08",
        value: 1,
      }),
    );
  });
  it("does not backcast the current Groups snapshot to disambiguate older Check-In weeks", () => {
    const checkIns = [
      e("EventPeriod", "period", { starts_at: "2026-11-01T15:00:00Z" }, { event: r("Event", "9") }),
      e("EventTime", "time", { starts_at: "2026-11-01T15:00:00Z" }, { event: r("Event", "9") }),
      e(
        "CheckIn",
        "student-checkin",
        { kind: "Regular" },
        {
          event_period: r("EventPeriod", "period"),
          event_times: r("EventTime", "time"),
          person: r("Person", "student"),
          locations: { data: [] },
        },
      ),
    ];
    const groups = [
      e("Group", "10", { archived_at: null }),
      e(
        "Membership",
        "membership",
        { joined_at: "2026-01-01", role: "member" },
        { group: r("Group", "10"), person: r("Person", "student") },
      ),
    ];
    const result = compileMinistryFacts(
      "check_ins",
      checkIns,
      [
        serviceRoute("time", "transit", "service-1"),
        { ...serviceRoute("time", "insideout", "service-3"), id: "shared-route" },
      ],
      start,
      end,
      now,
      new Map(),
      groups,
      [mapping("groups", "Group", "10", "student_group_classification", "transit")],
      new Date("2026-11-10T12:00:00Z"),
    );
    expect(result.values).toEqual([]);
    expect(result.issues).toContain("unmapped_student_group_snapshot");
  });
  it.each(["Regular", "Guest", "Volunteer"])(
    "counts only participant attendance without Groups data (%s)",
    (kind) => {
      const facts = [
        e(
          "EventPeriod",
          "period",
          { starts_at: "2026-11-08T22:30:00Z" },
          { event: r("Event", "9") },
        ),
        e("EventTime", "time", { starts_at: "2026-11-08T22:30:00Z" }, { event: r("Event", "9") }),
        e(
          "CheckIn",
          "checkin",
          { kind },
          {
            event_period: r("EventPeriod", "period"),
            event_times: r("EventTime", "time"),
            person: r("Person", "student"),
          },
        ),
      ];
      const result = compileMinistryFacts(
        "check_ins",
        facts,
        [serviceRoute("time", "insideout", "service-3")],
        start,
        end,
        now,
      );
      if (kind === "Volunteer") expect(result.values).toEqual([]);
      else
        expect(result.values).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              ministry: "insideout",
              measure: "attendance",
              scope: "service-3",
              value: 1,
            }),
          ]),
        );
      expect(result.values.some((v) => v.measure.includes("group"))).toBe(false);
    },
  );
  it("does not assign children's room attendees to Transit without membership", () => {
    const facts = [
      e("EventPeriod", "period", { starts_at: "2026-11-08T15:00:00Z" }, { event: r("Event", "9") }),
      e("EventTime", "time", { starts_at: "2026-11-08T15:00:00Z" }, { event: r("Event", "9") }),
      e(
        "CheckIn",
        "child",
        { kind: "Regular" },
        {
          event_period: r("EventPeriod", "period"),
          event_times: r("EventTime", "time"),
          person: r("Person", "child"),
          locations: r("Location", "room"),
        },
      ),
    ];
    const result = compileMinistryFacts(
      "check_ins",
      facts,
      [
        serviceRoute("time", "transit", "service-1"),
        serviceRoute("time", "upstreet", "service-1"),
        mapping("check_ins", "Location", "room", "attendance", "upstreet"),
      ],
      start,
      end,
      now,
    );
    expect(result.values.filter((v) => v.measure === "attendance" && v.scope !== "all")).toEqual([
      expect.objectContaining({ ministry: "upstreet", value: 1 }),
    ]);
  });
  it.each([
    {
      label: "routes overlapping memberships to morning Transit",
      time: "15:00",
      route: "transit",
      expected: "transit",
      kind: "Regular",
      missing: false,
    },
    {
      label: "routes overlapping memberships to evening InsideOut",
      time: "22:30",
      route: "insideout",
      expected: "insideout",
      kind: "Guest",
      missing: false,
    },
    {
      label: "keeps overlapping service routes ambiguous",
      time: "15:00",
      route: "both",
      expected: null,
      kind: "Regular",
      missing: false,
    },
    {
      label: "counts a uniquely routed student without a Groups classification",
      time: "22:30",
      route: "insideout",
      expected: "insideout",
      kind: "Regular",
      missing: true,
    },
    {
      label: "does not invent a ministry when unmatched students have shared routes",
      time: "15:00",
      route: "both",
      expected: null,
      kind: "Regular",
      missing: true,
    },
    {
      label: "does not count volunteer Check-Ins as students",
      time: "22:30",
      route: "insideout",
      expected: null,
      kind: "Volunteer",
      missing: false,
    },
  ])("$label", ({ time, route, expected, kind, missing }) => {
    const startsAt = `2026-11-08T${time}:00Z`;
    const checkIns = [
      e("EventPeriod", "period", { starts_at: startsAt }, { event: r("Event", "9") }),
      e("EventTime", "time", { starts_at: startsAt }, { event: r("Event", "9") }),
      e(
        "CheckIn",
        "student-checkin",
        { kind },
        {
          event_period: r("EventPeriod", "period"),
          event_times: r("EventTime", "time"),
          person: r("Person", "student"),
          locations: { data: [] },
        },
      ),
    ];
    const groups = [
      e("Group", "10", { archived_at: null }),
      e("Group", "11", { archived_at: null }),
      e(
        "Membership",
        "membership-1",
        { joined_at: "2026-01-01", role: "member" },
        { group: r("Group", "10"), person: r("Person", "student") },
      ),
      e(
        "Membership",
        "membership-2",
        { joined_at: "2026-01-01", role: "member" },
        { group: r("Group", "11"), person: r("Person", "student") },
      ),
    ];
    const result = compileMinistryFacts(
      "check_ins",
      checkIns,
      [
        ...(route !== "insideout" ? [serviceRoute("time", "transit", "service-1")] : []),
        ...(route !== "transit" ? [serviceRoute("time", "insideout", "service-3")] : []),
      ],
      start,
      end,
      now,
      new Map(),
      groups,
      missing
        ? []
        : [
            mapping("groups", "Group", "10", "student_group_classification", "transit"),
            {
              ...mapping("groups", "Group", "11", "student_group_classification", "insideout"),
              id: "insideout-map",
            },
          ],
      new Date("2026-11-10T12:00:00Z"),
    );
    if (expected) {
      expect(result.values).toContainEqual(
        expect.objectContaining({
          ministry: expected,
          measure: "attendance",
          value: 1,
          scope: expected === "transit" ? "service-1" : "service-3",
        }),
      );
      expect(
        result.values.filter((row) => row.measure === "attendance" && row.scope !== "all"),
      ).toHaveLength(1);
      expect(result.issues).not.toContain("unmapped_student_group_ambiguous");
    } else expect(result.values).toEqual([]);
    if (route === "both" && !missing)
      expect(result.issues).toContain("unmapped_student_group_ambiguous");
    if (missing && route === "insideout")
      expect(result.values[0]?.flags).toContain("ministry_classified_from_unique_service_route");
    if (missing && route === "both")
      expect(result.issues).toContain("unmapped_student_group_membership");
  });
  it("uses the linked PCO grade label to resolve overlapping student memberships", () => {
    const startsAt = "2026-11-08T15:00:00Z";
    const entities = [
      e("Person", "student", { grade: 7 }),
      e("EventPeriod", "period", { starts_at: startsAt }, { event: r("Event", "9") }),
      e("EventTime", "time", { starts_at: startsAt }, { event: r("Event", "9") }),
      e(
        "CheckIn",
        "student-checkin",
        { kind: "Regular" },
        {
          event_period: r("EventPeriod", "period"),
          event_times: r("EventTime", "time"),
          person: r("Person", "student"),
          locations: { data: [] },
        },
      ),
    ];
    const groups = [
      e("Group", "10", { archived_at: null }),
      e("Group", "11", { archived_at: null }),
      e(
        "Membership",
        "membership-1",
        { joined_at: "2026-01-01", role: "member" },
        { group: r("Group", "10"), person: r("Person", "student") },
      ),
      e(
        "Membership",
        "membership-2",
        { joined_at: "2026-01-01", role: "member" },
        { group: r("Group", "11"), person: r("Person", "student") },
      ),
    ];
    const result = compileMinistryFacts(
      "check_ins",
      entities,
      [
        serviceRoute("time", "transit", "service-1"),
        { ...serviceRoute("time", "insideout", "service-3"), id: "insideout-route" },
      ],
      start,
      end,
      now,
      new Map(),
      groups,
      [
        mapping("groups", "Group", "10", "student_group_classification", "transit"),
        {
          ...mapping("groups", "Group", "11", "student_group_classification", "insideout"),
          id: "insideout-map",
        },
      ],
      new Date("2026-11-10T12:00:00Z"),
      [e("Grade", "grade-7", { key: 7, value: "7th Grade" })],
    );
    expect(
      result.values.filter((row) => row.measure === "attendance" && row.scope !== "all"),
    ).toEqual([
      expect.objectContaining({
        ministry: "transit",
        measure: "attendance",
        scope: "service-1",
        value: 1,
        flags: ["ministry_classified_from_pco_grade"],
      }),
    ]);
    expect(result.issues).not.toContain("unmapped_student_group_ambiguous");
  });
  it("routes future dated EventTimes by event and Chicago-local time", () => {
    const entities = [
      e("EventTime", "template", { starts_at: "2026-11-08T15:00:00Z" }, { event: r("Event", "9") }),
      e(
        "EventPeriod",
        "future-period",
        { starts_at: "2026-11-15T15:00:00Z" },
        { event: r("Event", "9") },
      ),
      e(
        "EventTime",
        "future-time",
        { starts_at: "2026-11-15T15:00:00Z" },
        { event: r("Event", "9") },
      ),
      e(
        "CheckIn",
        "future-checkin",
        { kind: "Regular" },
        {
          event_period: r("EventPeriod", "future-period"),
          event_times: r("EventTime", "future-time"),
          person: r("Person", "student"),
          locations: r("Location", "upstreet-room"),
        },
      ),
    ];
    const result = compileMinistryFacts(
      "check_ins",
      entities,
      [
        serviceRoute("template", "upstreet", "service-1"),
        mapping("check_ins", "Location", "upstreet-room", "attendance", "upstreet"),
      ],
      "2026-11-01",
      "2026-11-15",
      now,
    );
    expect(result.values).toContainEqual(
      expect.objectContaining({
        ministry: "upstreet",
        measure: "attendance",
        scope: "service-1",
        week: "2026-11-15",
        value: 1,
      }),
    );
  });
  it("does not include an unmapped time from a configured event", () => {
    const entities = [
      e(
        "EventTime",
        "template-9",
        { starts_at: "2026-11-08T15:00:00Z" },
        { event: r("Event", "9") },
      ),
      e(
        "EventPeriod",
        "noon-period",
        { starts_at: "2026-11-15T18:00:00Z" },
        { event: r("Event", "9") },
      ),
      e(
        "EventTime",
        "noon-time",
        { starts_at: "2026-11-15T18:00:00Z" },
        { event: r("Event", "9") },
      ),
      e(
        "CheckIn",
        "noon-checkin",
        { kind: "Regular" },
        {
          event_period: r("EventPeriod", "noon-period"),
          event_times: r("EventTime", "noon-time"),
          person: r("Person", "student"),
          locations: r("Location", "upstreet-room"),
        },
      ),
    ];
    const result = compileMinistryFacts(
      "check_ins",
      entities,
      [
        serviceRoute("template-9", "upstreet", "service-1"),
        mapping("check_ins", "Location", "upstreet-room", "attendance", "upstreet"),
      ],
      "2026-11-01",
      "2026-11-15",
      now,
    );
    expect(result.values).toEqual([]);
    expect(result.issues).toContain("unmapped_checkin_service_time");
  });
  it("uses dated linked service times and never claims schedules prove actual serving", () => {
    const records = [
      e("Plan", "1", { sort_date: "2026-11-08" }),
      e(
        "PlanTime",
        "2",
        { starts_at: "2026-11-08T15:00:00Z", time_type: "service" },
        {},
        "/services/v2/service_types/8/plans/1/plan_times",
      ),
      e(
        "PlanPerson",
        "3",
        { status: "C" },
        {
          plan: r("Plan", "1"),
          person: r("Person", "7"),
          team: r("Team", "6"),
          service_type: r("ServiceType", "8"),
          service_times: { data: [{ type: "PlanTime", id: "2" }] },
        },
      ),
      e(
        "PlanPerson",
        "4",
        { status: "D" },
        {
          plan: r("Plan", "1"),
          person: r("Person", "9"),
          team: r("Team", "6"),
          service_type: r("ServiceType", "8"),
          service_times: { data: [{ type: "PlanTime", id: "2" }] },
        },
      ),
    ];
    const result = compileMinistryFacts(
      "serving",
      records,
      ["scheduled", "accepted"].map((m) => mapping("serving", "Team", "6", m)),
      start,
      end,
      now,
    );
    expect(result.values.find((v) => v.measure === "scheduled")?.value).toBe(2);
    expect(result.values.find((v) => v.measure === "accepted")?.value).toBe(1);
    expect(result.values.some((v) => v.measure === "volunteers")).toBe(false);
  });
  it("does not invent dates or zeros from missing relationships", () => {
    const result = compileMinistryFacts(
      "check_ins",
      [e("CheckIn", "1", { created_at: "2026-11-08T12:00:00Z", kind: "Regular" })],
      [mapping("check_ins", "Event", "9", "attendance")],
      start,
      end,
      now,
    );
    expect(result.values).toEqual([]);
    expect(result.issues).toContain("checkin_date_person_or_period_missing");
  });
  it("aligns explicit historical years to their own ordinal Sundays", () => {
    expect(ordinalSunday(2013, 0)).toBe("2013-01-06");
    expect(ordinalSunday(2025, 44)).toBe("2025-11-09");
    expect(() => ordinalSunday(2025, 52)).toThrow();
  });
});
describe("minimal, allowlisted ministry provider adapters", () => {
  it("requests relationship names in sparse fieldsets, but no payment details or donor names", () => {
    const u = new URL(
      ministryPagePath({ type: "Donation", path: "/giving/v2/donations" }, "giving"),
      "https://example.invalid",
    );
    const fields = u.searchParams.get("fields[Donation]")!;
    expect(fields).toContain("person");
    expect(fields).toContain("recurring_donation");
    expect(fields).not.toMatch(/last4|memo|name|check_number|payment_brand/);
  });
  it("uses documented bounded date filters and preserves relationship specificity", () => {
    const path = ministryPagePath(
      {
        type: "Donation",
        path: "/giving/v2/donations",
        since: "2026-10-01",
        windowField: "updated_at",
      },
      "giving",
    );
    expect(
      new URL(path, "https://example.invalid").searchParams.get("where[updated_at][gte]"),
    ).toBe("2026-10-01T00:00:00Z");
    expect(
      ministryPagePath(
        { type: "Plan", path: "/services/v2/service_types/1/plans", since: "2026-10-01" },
        "serving",
      ),
    ).toContain("filter=after");
  });
  it("does not mistake omitted person relationships for explicit anonymous donations", () => {
    const raw = {
      type: "Donation",
      id: "1",
      attributes: { amount_cents: 100 },
      relationships: { recurring_donation: { data: null } },
    };
    expect(() => ministryEntity(raw, "Donation")).toThrow();
    expect(
      ministryEntity(
        { ...raw, relationships: { ...raw.relationships, person: { data: null } } },
        "Donation",
      ).relationships.person.data,
    ).toBeNull();
  });
  it("fails closed on cross-origin, wrong collection and looping pagination", () => {
    expect(() =>
      ministryPagePath(
        { type: "Donation", path: "https://attacker.invalid/giving/v2/donations" },
        "giving",
      ),
    ).toThrow();
    expect(() =>
      ministryPagePath({ type: "Donation", path: "/giving/v2/people" }, "giving"),
    ).toThrow();
    expect(() =>
      parseMinistryPage(
        { data: [], links: { next: "/giving/v2/funds?offset=1" } },
        { type: "Donation", path: "/giving/v2/donations" },
        "giving",
      ),
    ).toThrow();
    expect(() =>
      parseMinistryPage(
        { data: [], links: { next: "/giving/v2/donations?offset=0" } },
        { type: "Donation", path: "/giving/v2/donations" },
        "giving",
      ),
    ).toThrow();
  });
  it("retains child parent context without assuming included objects imply linkage", () => {
    const raw = {
      type: "Donation",
      id: "1",
      attributes: { refunded: true },
      relationships: { person: { data: null }, recurring_donation: { data: null } },
    };
    const result = parseMinistryPage(
      { data: [raw] },
      { type: "Donation", path: "/giving/v2/donations" },
      "giving",
    );
    expect(result.nextPages).toEqual([
      { type: "Designation", path: "/giving/v2/donations/1/designations" },
      { type: "Refund", path: "/giving/v2/donations/1/refund" },
    ]);
    expect(() =>
      parseMinistryPage(
        { data: [raw], included: [{ type: "Person", id: "1" }] },
        { type: "Donation", path: "/giving/v2/donations" },
        "giving",
      ),
    ).toThrow();
  });
});
