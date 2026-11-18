import type { AttendanceChartPoint, AttendanceRevision } from "@workspace/api-zod";
import { calculateWeeks, shiftDate } from "./attendance-calculation";
import { comparisonDates } from "./attendance-comparisons";

function firstSunday(year: number) {
  const janFirst = `${year}-01-01`;
  return shiftDate(janFirst, (7 - new Date(`${janFirst}T12:00:00Z`).getUTCDay()) % 7);
}

export function attendanceChartReadStart(anchor: string) {
  return firstSunday(Number(anchor.slice(0, 4)) - 1);
}

export function calculateAttendanceChart(
  revisions: AttendanceRevision[],
  anchor: string,
  today: string,
  effectiveFrom: string,
): AttendanceChartPoint[] {
  const year = Number(anchor.slice(0, 4));
  const yearStart = firstSunday(year);
  const calculationStart = firstSunday(year - 1);
  const weeks = calculateWeeks(revisions, calculationStart, anchor, today, effectiveFrom);
  const byWeek = new Map(weeks.map((week) => [week.week, week]));
  const points: AttendanceChartPoint[] = [];

  for (let week = yearStart; week <= anchor; week = shiftDate(week, 7)) {
    const actual = byWeek.get(week);
    const alignedWeek = comparisonDates(week, 1).prior;
    const prior = alignedWeek ? byWeek.get(alignedWeek) : undefined;
    const recent = Array.from({ length: 8 }, (_, index) =>
      byWeek.get(shiftDate(week, -index * 7)),
    ).filter((item) => item?.quality === "complete");
    points.push({
      week,
      value: actual?.value ?? null,
      quality: actual?.quality ?? "missing",
      priorWeek: alignedWeek,
      priorValue: prior?.quality === "complete" ? prior.value : null,
      average8: recent.length
        ? recent.reduce((sum, item) => sum + item!.value!, 0) / recent.length
        : null,
      average8RecordedWeeks: recent.length,
      sourceAsOf: actual?.lastUpdatedAt ?? null,
      priorSourceAsOf: prior?.quality === "complete" ? prior.lastUpdatedAt : null,
    });
  }
  return points;
}
