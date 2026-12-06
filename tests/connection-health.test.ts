import { describe, expect, it } from "vitest";
import {
  evaluateConnectionHealth,
  type ConnectionHealthEvidence,
} from "../artifacts/api-server/src/lib/connection-health";
import { shiftDate } from "../artifacts/api-server/src/lib/attendance-calculation";

const anchor = "2026-11-29";

function latestSundayOnOrBefore(day: string) {
  const weekday = new Date(`${day}T12:00:00Z`).getUTCDay();
  return shiftDate(day, -weekday);
}

function evidence(): ConnectionHealthEvidence {
  const volumeCurrentStart = shiftDate(anchor, -90);
  const volumeReferenceEnd = shiftDate(volumeCurrentStart, -1);
  const volumeReferenceStart = shiftDate(volumeReferenceEnd, -90);
  const timingEnd = latestSundayOnOrBefore(shiftDate(anchor, -90));
  const timingStart = shiftDate(timingEnd, -90);
  const timingReferenceEnd = shiftDate(timingStart, -1);
  const timingReferenceStart = shiftDate(timingReferenceEnd, -90);
  const submissions: ConnectionHealthEvidence["submissions"] = [];
  const memberships: ConnectionHealthEvidence["memberships"] = [];

  for (let index = 0; index < 5; index++) {
    const referencePerson = `reference-${index}`;
    const currentPerson = `current-${index}`;
    const referenceSubmission = shiftDate(timingReferenceStart, index);
    const currentSubmission = shiftDate(timingStart, index);
    submissions.push(
      { personId: referencePerson, submittedAt: `${referenceSubmission}T16:00:00Z` },
      { personId: currentPerson, submittedAt: `${currentSubmission}T16:00:00Z` },
    );
    if (index < 3) {
      memberships.push(
        {
          personId: referencePerson,
          joinedAt: shiftDate(referenceSubmission, 20),
        },
        {
          personId: currentPerson,
          joinedAt: shiftDate(currentSubmission, 10),
        },
      );
    }
  }

  for (let index = 0; index < 12; index++)
    submissions.push({
      personId: `volume-current-${index}`,
      submittedAt: `${shiftDate(volumeCurrentStart, index)}T16:00:00Z`,
    });
  for (let index = 0; index < 3; index++)
    submissions.push({
      personId: `volume-reference-${index}`,
      submittedAt: `${shiftDate(volumeReferenceStart, index)}T16:00:00Z`,
    });

  return {
    week: anchor,
    submissions,
    memberships,
    metrics: [
      { measure: "group_count", week: anchor, value: 12, quality: "complete" },
      {
        measure: "group_count",
        week: shiftDate(anchor, -364),
        value: 10,
        quality: "complete",
      },
      { measure: "group_participants", week: anchor, value: 150, quality: "complete" },
      {
        measure: "group_participants",
        week: shiftDate(anchor, -364),
        value: 120,
        quality: "complete",
      },
    ],
    formSourceReady: true,
    groupsSourceReady: true,
  };
}

describe("Connection health policy", () => {
  it("scores the four approved indicators and exposes timing cohort evidence", () => {
    const result = evaluateConnectionHealth(evidence());
    expect(result).toMatchObject({
      week: anchor,
      status: "healthy",
      matchedAgeDays: 90,
      sourceQuality: "complete",
    });
    expect(result.indicators).toMatchObject([
      { key: "group_interest", status: "healthy", currentValue: 12, referenceValue: 8 },
      {
        key: "time_to_join",
        status: "healthy",
        currentValue: 10,
        referenceValue: 20,
        currentSampleSize: 8,
        referenceSampleSize: 5,
        currentConversions: 3,
        referenceConversions: 3,
        currentShare: 37.5,
        referenceShare: 60,
      },
      { key: "group_count", status: "healthy", currentValue: 12, referenceValue: 10 },
      {
        key: "group_participants",
        status: "healthy",
        currentValue: 150,
        referenceValue: 120,
      },
    ]);
    expect(result.cohortCurrentStart.localeCompare(result.cohortCurrentEnd)).toBeLessThan(0);
    expect(result.cohortReferenceEnd.localeCompare(result.cohortCurrentStart)).toBeLessThan(0);
    expect(
      result.indicators.find((indicator) => indicator.key === "group_count")?.currentLabel,
    ).toBe("As of Nov 29, 2026");
  });

  it("requires complete matched-date snapshots instead of substituting nearby weeks", () => {
    const source = evidence();
    source.metrics = source.metrics.filter(
      (metric) => !(metric.measure === "group_count" && metric.week === shiftDate(anchor, -364)),
    );
    const result = evaluateConnectionHealth(source);
    expect(result.status).toBe("insufficient_data");
    expect(result.indicators.find((item) => item.key === "group_count")).toMatchObject({
      status: "insufficient_data",
      currentValue: 12,
      referenceValue: null,
    });
  });

  it("withholds status when a cohort is below the agreed person or conversion floors", () => {
    const source = evidence();
    source.submissions = source.submissions.filter(
      (submission) =>
        !["current-1", "current-2", "current-3", "current-4"].includes(submission.personId ?? ""),
    );
    const result = evaluateConnectionHealth(source);
    expect(result.indicators.find((item) => item.key === "time_to_join")).toMatchObject({
      status: "insufficient_data",
      currentSampleSize: 4,
      currentConversions: 1,
    });
  });

  it("does not score unidentified form submissions or missing source scans", () => {
    const source = evidence();
    source.submissions.push({ personId: null, submittedAt: `${anchor}T16:00:00Z` });
    let result = evaluateConnectionHealth(source);
    expect(result.indicators.find((item) => item.key === "group_interest")?.status).toBe(
      "insufficient_data",
    );

    result = evaluateConnectionHealth({ ...source, formSourceReady: false });
    expect(result).toMatchObject({
      status: "insufficient_data",
      sourceQuality: "missing",
    });
  });

  it("scores a negative majority as At Risk", () => {
    const source = evidence();
    source.submissions = source.submissions.filter(
      (submission) =>
        !submission.personId?.startsWith("volume-current-") &&
        !submission.personId?.startsWith("volume-reference-"),
    );
    const currentVolumeStart = shiftDate(anchor, -90);
    const referenceVolumeEnd = shiftDate(currentVolumeStart, -1);
    const referenceVolumeStart = shiftDate(referenceVolumeEnd, -90);
    for (let index = 0; index < 2; index++)
      source.submissions.push({
        personId: `volume-current-${index}`,
        submittedAt: `${shiftDate(currentVolumeStart, index)}T16:00:00Z`,
      });
    for (let index = 0; index < 6; index++)
      source.submissions.push({
        personId: `volume-reference-${index}`,
        submittedAt: `${shiftDate(referenceVolumeStart, index)}T16:00:00Z`,
      });
    const submitDayByPerson = new Map(
      source.submissions.map((submission) => [
        submission.personId,
        submission.submittedAt.slice(0, 10),
      ]),
    );
    source.memberships = source.memberships.map((membership) => ({
      ...membership,
      joinedAt: shiftDate(
        submitDayByPerson.get(membership.personId)!,
        membership.personId.startsWith("current-") ? 30 : 10,
      ),
    }));
    source.metrics = source.metrics.map((metric) =>
      metric.week === anchor
        ? {
            ...metric,
            value: (metric.value ?? 0) - (metric.measure === "group_count" ? 3 : 30),
          }
        : metric,
    );
    const result = evaluateConnectionHealth(source);
    expect(result.status).toBe("at_risk");
  });

  it("maps four unchanged indicators to Watch", () => {
    const source = evidence();
    const referenceStart = shiftDate(shiftDate(anchor, -90), -91);
    for (let index = 0; index < 4; index++)
      source.submissions.push({
        personId: `volume-reference-extra-${index}`,
        submittedAt: `${shiftDate(referenceStart, index + 3)}T16:00:00Z`,
      });
    const submittedByPerson = new Map(
      source.submissions.map((submission) => [
        submission.personId,
        submission.submittedAt.slice(0, 10),
      ]),
    );
    source.memberships = source.memberships.map((membership) => ({
      ...membership,
      joinedAt: shiftDate(submittedByPerson.get(membership.personId)!, 20),
    }));
    source.metrics = source.metrics.map((metric) =>
      metric.week === anchor
        ? {
            ...metric,
            value: source.metrics.find(
              (candidate) =>
                candidate.measure === metric.measure && candidate.week === shiftDate(anchor, -364),
            )!.value,
          }
        : metric,
    );
    const result = evaluateConnectionHealth(source);
    expect(result.indicators.map((indicator) => indicator.status)).toEqual([
      "watch",
      "watch",
      "watch",
      "watch",
    ]);
    expect(result.status).toBe("watch");
  });
});
