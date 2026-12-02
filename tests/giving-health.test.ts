import { describe, expect, it } from "vitest";
import {
  evaluateGivingHealth,
  GIVING_HEALTH_POLICY,
  type GivingHealthEvidence,
} from "../artifacts/api-server/src/lib/giving-health";
import type { SourceFact } from "../artifacts/api-server/src/lib/ministry-calculation";

const anchor = "2026-11-29";
const mapping = [{ externalId: "general", effectiveFrom: "2018-01-01", effectiveTo: null }];

const addDays = (date: string, days: number) => {
  const shifted = new Date(`${date}T12:00:00Z`);
  shifted.setUTCDate(shifted.getUTCDate() + days);
  return shifted.toISOString().slice(0, 10);
};

function person(id: string, firstGift: string): SourceFact {
  return {
    type: "Person",
    id,
    attributes: { first_donated_at: `${firstGift}T12:00:00Z` },
    relationships: {},
    sourceCollection: "/giving/v2/people",
  };
}

function donation(
  id: string,
  date: string,
  personId: string | null,
  fundId: string,
  amountCents = 10_000,
): SourceFact {
  return {
    type: "Donation",
    id,
    attributes: {
      received_at: `${date}T12:00:00Z`,
      payment_status: "succeeded",
      refunded: false,
      amount_cents: amountCents,
      amount_currency: "USD",
    },
    relationships: {
      person: personId ? { data: { type: "Person", id: personId } } : { data: null },
    },
    sourceCollection: "/giving/v2/donations",
  };
}

function designation(
  id: string,
  donationId: string,
  fundId: string,
  amountCents: number,
): SourceFact {
  return {
    type: "Designation",
    id,
    attributes: { amount_cents: amountCents, amount_currency: "USD" },
    relationships: { fund: { data: { type: "Fund", id: fundId } } },
    sourceCollection: `/giving/v2/donations/${donationId}/designations`,
  };
}

function recurringSchedule(id: string, personId: string, date: string): SourceFact {
  return {
    type: "RecurringDonation",
    id,
    attributes: { created_at: `${date}T18:00:00Z`, status: "canceled" },
    relationships: { person: { data: { type: "Person", id: personId } } },
    sourceCollection: "/giving/v2/recurring_donations",
  };
}

function addGift(
  facts: SourceFact[],
  id: string,
  date: string,
  personId: string | null,
  fundId: string,
  amountCents = 10_000,
) {
  facts.push(donation(id, date, personId, fundId, amountCents));
  facts.push(designation(`${id}-designation`, id, fundId, amountCents));
}

function healthyEvidence(): GivingHealthEvidence {
  const facts: SourceFact[] = [];
  for (let index = 1; index <= 10; index++) facts.push(person(`existing-${index}`, "2018-01-01"));

  for (let month = 1; month <= 11; month++) {
    const monthDate = `2025-${String(month).padStart(2, "0")}-12`;
    for (let index = 1; index <= 5; index++)
      addGift(
        facts,
        `general-2025-${month}-${index}`,
        monthDate,
        `existing-${index}`,
        "general",
        5_000,
      );
  }

  for (let month = 1; month <= 11; month++) {
    const monthDate = `2026-${String(month).padStart(2, "0")}-12`;
    const donors = month === 10 ? 5 : 10;
    const cents = month === 11 ? 12_000 : 10_000;
    for (let index = 1; index <= donors; index++)
      addGift(
        facts,
        `general-2026-${month}-${index}`,
        monthDate,
        `existing-${index}`,
        "general",
        cents,
      );
  }

  for (let index = 1; index <= 10; index++) {
    const id = `first-only-2026-10-${index}`;
    facts.push(person(id, "2026-10-01"));
    addGift(facts, `first-${id}`, "2026-10-01", id, "other");
  }

  const timingQuarters = [
    { quarter: "2025-Q2", firstDate: "2025-04-01", convertedCount: 5, secondDays: 7, setupDays: 6 },
    { quarter: "2025-Q3", firstDate: "2025-07-01", convertedCount: 5, secondDays: 7, setupDays: 6 },
    { quarter: "2025-Q4", firstDate: "2025-10-01", convertedCount: 5, secondDays: 7, setupDays: 6 },
    { quarter: "2026-Q1", firstDate: "2026-01-01", convertedCount: 8, secondDays: 2, setupDays: 1 },
    { quarter: "2026-Q2", firstDate: "2026-04-01", convertedCount: 8, secondDays: 2, setupDays: 1 },
    { quarter: "2026-Q3", firstDate: "2026-07-01", convertedCount: 8, secondDays: 2, setupDays: 1 },
  ];
  for (const cohort of timingQuarters) {
    for (let index = 1; index <= 10; index++) {
      const id = `cohort-${cohort.quarter}-${index}`;
      const { firstDate } = cohort;
      facts.push(person(id, firstDate));
      addGift(facts, `first-${id}`, firstDate, id, "other");

      if (index <= cohort.convertedCount) {
        const secondDate = addDays(firstDate, cohort.secondDays);
        addGift(facts, `second-${id}`, secondDate, id, "other");
        facts.push(recurringSchedule(`schedule-${id}`, id, addDays(firstDate, cohort.setupDays)));
      }
    }
  }

  return {
    facts,
    fundMappings: mapping,
    anchor,
    coverageStart: "2018-01-01",
    coverageEnd: anchor,
    historyComplete: true,
    sourceReady: true,
  };
}

function worseningTimingEvidence() {
  const evidence = healthyEvidence();
  evidence.facts = evidence.facts.filter(
    (fact) => !fact.id.startsWith("second-cohort-") && !fact.id.startsWith("schedule-cohort-"),
  );
  const currentQuarters = [
    { quarter: "2026-Q1", firstDate: "2026-01-01" },
    { quarter: "2026-Q2", firstDate: "2026-04-01" },
    { quarter: "2026-Q3", firstDate: "2026-07-01" },
  ];
  const referenceQuarters = [
    { quarter: "2025-Q2", firstDate: "2025-04-01" },
    { quarter: "2025-Q3", firstDate: "2025-07-01" },
    { quarter: "2025-Q4", firstDate: "2025-10-01" },
  ];
  for (const cohort of currentQuarters) {
    for (let index = 1; index <= 5; index++) {
      const id = `cohort-${cohort.quarter}-${index}`;
      addGift(evidence.facts, `second-${id}`, addDays(cohort.firstDate, 9), id, "other");
      evidence.facts.push(recurringSchedule(`schedule-${id}`, id, addDays(cohort.firstDate, 8)));
    }
  }
  for (const cohort of referenceQuarters) {
    for (let index = 1; index <= 8; index++) {
      const id = `cohort-${cohort.quarter}-${index}`;
      addGift(evidence.facts, `second-${id}`, addDays(cohort.firstDate, 2), id, "other");
      evidence.facts.push(recurringSchedule(`schedule-${id}`, id, addDays(cohort.firstDate, 1)));
    }
  }
  return evidence;
}

describe("code-defined Giving health policy", () => {
  it("uses matched comparisons and an equal-weight majority across all five indicators", () => {
    const result = evaluateGivingHealth(healthyEvidence());
    expect(result).toMatchObject({
      week: anchor,
      status: "healthy",
      indicators: [
        {
          key: "general_giving_dollars",
          status: "healthy",
          comparisons: [
            { label: "Matched MTD vs prior month", currentValue: 1200, referenceValue: 500 },
            { label: "YTD vs same cutoff last year", currentValue: 10_700, referenceValue: 2_750 },
          ],
        },
        {
          key: "general_giving_people",
          status: "healthy",
          comparisons: [
            { currentValue: 10, referenceValue: 5 },
            { currentValue: 10, referenceValue: 5 },
          ],
        },
        {
          key: "first_time_givers",
          status: "watch",
          comparisons: [
            { currentValue: 0, referenceValue: 10 },
            { currentValue: 0, referenceValue: 0 },
          ],
        },
        {
          key: "second_gift_timing",
          status: "healthy",
          comparisons: [
            { currentValue: 2, referenceValue: 7 },
            { currentValue: 80, referenceValue: 50 },
          ],
          cohorts: {
            commonAgeDays: 151,
            currentParticipants: 30,
            currentConverted: 24,
            referenceParticipants: 30,
            referenceConverted: 15,
            currentPeriods: ["2026-Q1", "2026-Q2", "2026-Q3"],
            referencePeriods: ["2025-Q2", "2025-Q3", "2025-Q4"],
          },
        },
        {
          key: "recurring_setup_timing",
          status: "healthy",
          comparisons: [
            { currentValue: 1, referenceValue: 6 },
            { currentValue: 80, referenceValue: 50 },
          ],
        },
      ],
    });
  });

  it("caps matched month comparisons when the prior month is shorter", () => {
    const evidence: GivingHealthEvidence = {
      facts: [
        person("existing", "2018-01-01"),
        ...[29, 30].flatMap((day) => {
          const id = `march-${day}`;
          const date = `2025-03-${day}`;
          return [
            donation(id, date, "existing", "general"),
            designation(`${id}-designation`, id, "general", 10_000),
          ];
        }),
      ],
      fundMappings: mapping,
      anchor: "2025-03-30",
      coverageStart: "2018-01-01",
      coverageEnd: "2025-03-30",
      historyComplete: true,
      sourceReady: true,
    };
    const result = evaluateGivingHealth(evidence);
    expect(result.indicators[0]?.comparisons[0]).toMatchObject({
      currentValue: 0,
      referenceValue: 0,
      change: 0,
    });
    expect(result.indicators[0]?.status).toBe("watch");
  });

  it("marks timing At Risk when both the average and conversion share worsen", () => {
    const result = evaluateGivingHealth(worseningTimingEvidence());
    expect(result.indicators.find((item) => item.key === "second_gift_timing")?.status).toBe(
      "at_risk",
    );
    expect(result.indicators.find((item) => item.key === "recurring_setup_timing")?.status).toBe(
      "at_risk",
    );
    expect(result.status).toBe("watch");
  });

  it("does not turn missing identity links or incomplete history into zero outcomes", () => {
    const evidence = healthyEvidence();
    const unlinked = donation("unlinked", "2026-11-15", null, "other");
    delete unlinked.relationships.person;
    evidence.facts.push(unlinked, designation("unlinked-designation", "unlinked", "other", 10_000));

    const result = evaluateGivingHealth(evidence);
    expect(result.indicators.find((item) => item.key === "first_time_givers")?.status).toBe(
      "insufficient_data",
    );
    expect(result.indicators.find((item) => item.key === "second_gift_timing")?.status).toBe(
      "insufficient_data",
    );
    expect(result.status).toBe("insufficient_data");

    const incompleteHistory = evaluateGivingHealth({
      ...healthyEvidence(),
      historyComplete: false,
    });
    expect(
      incompleteHistory.indicators.find((item) => item.key === "recurring_setup_timing")?.status,
    ).toBe("insufficient_data");
  });

  it("does not treat an explicit unassigned gift as a broken person-link sync", () => {
    const evidence = healthyEvidence();
    addGift(evidence.facts, "unassigned-old-gift", "2019-04-15", null, "other");
    const result = evaluateGivingHealth(evidence);
    expect(result.indicators.find((item) => item.key === "first_time_givers")?.status).toBe(
      "watch",
    );
    expect(result.indicators.find((item) => item.key === "second_gift_timing")?.status).toBe(
      "healthy",
    );
  });

  it("shows available timing data while status is insufficient below the conversion floor", () => {
    const evidence = healthyEvidence();
    evidence.facts = evidence.facts.filter(
      (fact) => fact.type !== "RecurringDonation" && !fact.id.startsWith("second-"),
    );
    const result = evaluateGivingHealth(evidence);
    const recurring = result.indicators.find((item) => item.key === "recurring_setup_timing");
    expect(recurring?.status).toBe("insufficient_data");
    expect(recurring?.reason).toContain("fewer than 3 observed setups");
    expect(recurring?.comparisons).toMatchObject([
      { currentValue: null, referenceValue: null },
      { currentValue: 0, referenceValue: 0 },
    ]);
    expect(recurring?.cohorts).toMatchObject({
      currentParticipants: 30,
      currentConverted: 0,
      referenceParticipants: 30,
      referenceConverted: 0,
      currentPeriods: ["2026-Q1", "2026-Q2", "2026-Q3"],
      referencePeriods: ["2025-Q2", "2025-Q3", "2025-Q4"],
    });
    expect(result.status).toBe("insufficient_data");
    expect(GIVING_HEALTH_POLICY).toMatchObject({
      quarterlyCohortsToCompare: 3,
      minimumTimingParticipantsPerQuarter: 3,
      minimumTimingConversionsPerWindow: 3,
    });
  });

  it("keeps quarterly counts visible when a quarter is below the participant floor", () => {
    const evidence = healthyEvidence();
    for (const fact of evidence.facts) {
      if (fact.type === "Person" && /^cohort-2026-Q3-(?:[3-9]|10)$/.test(fact.id)) {
        fact.attributes.first_donated_at = "2026-10-01T12:00:00Z";
      }
    }

    const result = evaluateGivingHealth(evidence);
    const recurring = result.indicators.find((item) => item.key === "recurring_setup_timing");
    expect(recurring?.status).toBe("insufficient_data");
    expect(recurring?.reason).toContain("fewer than 3 first-time givers");
    expect(recurring?.comparisons[1]).toMatchObject({
      currentValue: 81.82,
      referenceValue: 50,
    });
    expect(recurring?.cohorts).toMatchObject({
      currentParticipants: 22,
      currentConverted: 18,
      referenceParticipants: 30,
      referenceConverted: 15,
    });
  });

  it("returns aggregate-only results without donor, donation, or schedule identifiers", () => {
    const response = JSON.stringify(evaluateGivingHealth(healthyEvidence()));
    expect(response).not.toMatch(/existing-|cohort-|general-2026|schedule-/);
  });
});
