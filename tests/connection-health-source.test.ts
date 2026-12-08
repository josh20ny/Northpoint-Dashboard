import { describe, expect, it } from "vitest";
import type { SourceMapping } from "../artifacts/api-server/src/lib/ministry-calculation";
import {
  collectConnectionHealthEvidence,
  selectConnectionHealthMetrics,
  type ConnectionHealthSourceRow,
} from "../artifacts/api-server/src/lib/connection-health-source";

function row(
  objectType: string,
  externalId: string,
  attributes: Record<string, unknown>,
  sourceRelationships: Record<string, { data: unknown }> = {},
): ConnectionHealthSourceRow {
  return {
    objectType,
    externalId,
    normalized: {
      sourceType: objectType,
      sourceId: externalId,
      attributes,
      sourceRelationships,
    },
  };
}

function mapping(
  objectType: string,
  externalId: string,
  effectiveTo: string | null = null,
): SourceMapping {
  return {
    id: `${objectType}-${externalId}`,
    product: "groups",
    objectType,
    externalId,
    ministry: "connection",
    measure: "group_attendance",
    scope: "active-groups",
    effectiveFrom: "2025-01-01",
    effectiveTo,
  };
}

const reference = (type: string, id: string) => ({ data: { type, id } });

describe("Connection health source shaping", () => {
  it("uses only exact PCO Sunday snapshots and exact-year workbook group counts", () => {
    const points = [
      {
        measure: "group_count",
        scope: "all",
        week: "2026-12-06",
        period: "week",
        value: 196,
        unit: "groups",
        quality: "complete",
        source: "pco",
        sourceAsOf: "2026-12-02T17:00:00.000Z",
      },
      {
        measure: "group_participants",
        scope: "all",
        week: "2026-12-06",
        period: "week",
        value: 808,
        unit: "people",
        quality: "complete",
        source: "pco",
        sourceAsOf: "2026-12-02T17:00:00.000Z",
      },
      {
        measure: "workbook_group_count_2025",
        scope: "all",
        week: "2025-12-07",
        period: "week",
        value: 76,
        unit: "groups",
        quality: "complete",
        source: "workbook",
        sourceAsOf: "2026-11-07T12:00:00.000Z",
      },
      {
        measure: "group_participants",
        scope: "all",
        week: "2025-12-07",
        period: "week",
        value: 684,
        unit: "people",
        quality: "complete",
        source: "workbook",
        sourceAsOf: "2026-11-07T12:00:00.000Z",
      },
      {
        measure: "workbook_group_count_2026",
        scope: "all",
        week: "2025-12-07",
        period: "week",
        value: 90,
        unit: "groups",
        quality: "complete",
        source: "workbook",
        sourceAsOf: "2026-11-07T12:00:00.000Z",
      },
      {
        measure: "workbook_group_count_2025",
        scope: "active-only",
        week: "2025-12-07",
        period: "week",
        value: 88,
        unit: "groups",
        quality: "complete",
        source: "workbook",
        sourceAsOf: "2026-11-07T12:00:00.000Z",
      },
    ];

    expect(selectConnectionHealthMetrics(points, "2026-12-06")).toEqual([
      {
        measure: "group_count",
        week: "2025-12-07",
        value: 76,
        quality: "complete",
      },
      {
        measure: "group_participants",
        week: "2025-12-07",
        value: 684,
        quality: "complete",
      },
    ]);
  });

  it("prefers an exact PCO group snapshot over a workbook count", () => {
    const points = [
      {
        measure: "group_count",
        scope: "all",
        week: "2025-12-07",
        period: "week",
        value: 81,
        unit: "groups",
        quality: "complete",
        source: "pco",
        sourceAsOf: "2025-12-08T05:59:00.000Z",
      },
      {
        measure: "workbook_group_count_2025",
        scope: "all",
        week: "2025-12-07",
        period: "week",
        value: 76,
        unit: "groups",
        quality: "complete",
        source: "workbook",
        sourceAsOf: "2026-11-07T12:00:00.000Z",
      },
    ];

    expect(selectConnectionHealthMetrics(points, "2026-12-06")).toEqual([
      {
        measure: "group_count",
        week: "2025-12-07",
        value: 81,
        quality: "complete",
      },
    ]);
  });

  it("keeps only submission dates/person links and eligible active-group joins", () => {
    const peopleRows = [
      row(
        "FormSubmission",
        "submission-1",
        {
          created_at: "2026-10-04T15:00:00Z",
          selected_options_by_field: { privateAnswer: "not retained" },
        },
        { person: reference("Person", "1") },
      ),
      row("FormSubmission", "submission-2", { created_at: "2026-10-05T15:00:00Z" }),
    ];
    const groupsRows = [
      row("Group", "100", { archived_at: null }, { group_type: reference("GroupType", "10") }),
      row("Group", "101", { archived_at: null }, { group_type: reference("GroupType", "11") }),
      row(
        "Group",
        "102",
        { archived_at: "2026-09-01T12:00:00Z" },
        { group_type: reference("GroupType", "10") },
      ),
      row(
        "Membership",
        "membership-eligible",
        { joined_at: "2026-10-10T17:51:49Z" },
        {
          person: reference("Person", "1"),
          group: reference("Group", "100"),
        },
      ),
      row(
        "Membership",
        "membership-unmapped",
        { joined_at: "2026-10-10" },
        {
          person: reference("Person", "2"),
          group: reference("Group", "101"),
        },
      ),
      row(
        "Membership",
        "membership-archived",
        { joined_at: "2026-10-10" },
        {
          person: reference("Person", "3"),
          group: reference("Group", "102"),
        },
      ),
    ];
    const result = collectConnectionHealthEvidence(
      "2026-11-29",
      peopleRows,
      groupsRows,
      [mapping("GroupType", "10")],
      [],
      true,
      true,
    );
    expect(result.submissions).toEqual([
      { personId: "1", submittedAt: "2026-10-04T15:00:00Z" },
      { personId: null, submittedAt: "2026-10-05T15:00:00Z" },
    ]);
    expect(result.memberships).toEqual([{ personId: "1", joinedAt: "2026-10-10" }]);
    expect(JSON.stringify(result)).not.toContain("privateAnswer");
    expect(JSON.stringify(result)).not.toContain("membership-eligible");
  });

  it("respects mapping effective dates when matching a membership", () => {
    const groupRows = [
      row("Group", "201", { archived_at: null }, { group_type: reference("GroupType", "20") }),
      row(
        "Membership",
        "membership-1",
        { joined_at: "2024-12-31" },
        {
          person: reference("Person", "1"),
          group: reference("Group", "201"),
        },
      ),
    ];
    const result = collectConnectionHealthEvidence(
      "2026-11-29",
      [],
      groupRows,
      [mapping("GroupType", "20")],
      [],
      true,
      true,
    );
    expect(result.memberships).toEqual([]);
  });

  it("supports the synthetic Groups category identifier used for uncategorized groups", () => {
    const groupRows = [
      row("Group", "301", { archived_at: null }, { group_type: reference("GroupType", "unique") }),
      row(
        "Membership",
        "membership-unique",
        { joined_at: "2026-10-10" },
        {
          person: reference("Person", "1"),
          group: reference("Group", "301"),
        },
      ),
    ];
    const result = collectConnectionHealthEvidence(
      "2026-11-29",
      [],
      groupRows,
      [mapping("GroupType", "unique")],
      [],
      true,
      true,
    );
    expect(result.memberships).toEqual([{ personId: "1", joinedAt: "2026-10-10" }]);
  });

  it("withholds source readiness when relevant submission or membership dates are missing", () => {
    const result = collectConnectionHealthEvidence(
      "2026-11-29",
      [row("FormSubmission", "submission-missing-date", {}, { person: reference("Person", "1") })],
      [
        row("Group", "401", { archived_at: null }, { group_type: reference("GroupType", "40") }),
        row(
          "Membership",
          "membership-missing-date",
          {},
          {
            person: reference("Person", "1"),
            group: reference("Group", "401"),
          },
        ),
      ],
      [mapping("GroupType", "40")],
      [],
      true,
      true,
    );
    expect(result.formSourceReady).toBe(false);
    expect(result.groupsSourceReady).toBe(false);
  });
});
