import * as XLSX from "xlsx";
import type { ScorecardHistoryBatch } from "@workspace/api-client-react";

const AUDIENCE_GROUPS = {
  online: "online",
  "1st service - in person": "first_service",
  "2nd service - in person": "second_service",
  "served as guest services or production volunteer": "guest_services_or_production_volunteer",
} as const;

const QUESTION_HEADERS = [
  ["Rate the Welcome/Opening on a Scale of 1 to 4", "welcome"],
  ["Rate Music on a scale of 1-4", "music"],
  ["Rate the Vision Moment on a scale of 1-4", "vision"],
  ["Rate the Message on a scale of 1-4", "message"],
  ["Rate the Production Quality on a scale of 1-4", "production"],
  ["How did you FEEL walking away from the experience?", "walk_away"],
] as const;

type AudienceGroup = ScorecardHistoryBatch["audienceGroup"];
type QuestionId = (typeof QUESTION_HEADERS)[number][1];
type RatingMap = Map<QuestionId, Map<number, number>>;
type MutableBatch = {
  serviceDate: string;
  audienceGroup: AudienceGroup;
  responseCount: number;
  sourceRows: string[];
  ratings: RatingMap;
};

export type WeeklyHistoryPreview = {
  batches: ScorecardHistoryBatch[];
  responseCount: number;
  excludedRows: number;
  firstSunday: string;
  lastSunday: string;
};

function normalizeHeader(value: unknown) {
  return typeof value === "string" ? value.trim().replace(/\s+/g, " ").toLowerCase() : "";
}

function excelDate(value: unknown): string | null {
  if (typeof value === "number" && Number.isFinite(value)) {
    const parsed = XLSX.SSF.parse_date_code(value);
    if (!parsed || !parsed.y || !parsed.m || !parsed.d) return null;
    return `${String(parsed.y).padStart(4, "0")}-${String(parsed.m).padStart(2, "0")}-${String(parsed.d).padStart(2, "0")}`;
  }
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value.trim())) return value.trim();
  return null;
}

function mostRecentSunday(value: string) {
  const date = new Date(`${value}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() - date.getUTCDay());
  return date.toISOString().slice(0, 10);
}

export function normalizeWeeklyHistoryRows(rows: unknown[][]): WeeklyHistoryPreview {
  const headerIndex = rows.findIndex((row) => {
    const headers = row.map(normalizeHeader);
    return (
      headers.includes("timestamp") &&
      headers.includes("did you watch online or attend in person?") &&
      QUESTION_HEADERS.every(([title]) => headers.includes(normalizeHeader(title)))
    );
  });
  if (headerIndex < 0) throw new Error("Could not find the expected weekly evaluation columns.");

  const headers = rows[headerIndex]!.map(normalizeHeader);
  const timestampIndex = headers.indexOf("timestamp");
  const audienceIndex = headers.indexOf("did you watch online or attend in person?");
  const questionIndexes = QUESTION_HEADERS.map(([title, questionId]) => ({
    index: headers.indexOf(normalizeHeader(title)),
    questionId,
  }));
  const batches = new Map<string, MutableBatch>();
  let excludedRows = 0;
  let responseCount = 0;

  for (let rowIndex = headerIndex + 1; rowIndex < rows.length; rowIndex += 1) {
    const row = rows[rowIndex] ?? [];
    const relevantValues = [timestampIndex, audienceIndex, ...questionIndexes.map((entry) => entry.index)]
      .map((index) => row[index]);
    if (relevantValues.every((value) => value === undefined || value === null || value === "")) continue;

    const timestampDate = excelDate(row[timestampIndex]);
    const audienceText = normalizeHeader(row[audienceIndex]);
    const audienceGroup = AUDIENCE_GROUPS[audienceText as keyof typeof AUDIENCE_GROUPS];
    if (audienceText && !audienceGroup)
      throw new Error(`Unrecognized audience on source row ${rowIndex + 1}.`);
    if (!timestampDate || !audienceGroup) {
      excludedRows += 1;
      continue;
    }

    const serviceDate = mostRecentSunday(timestampDate);
    const key = `${serviceDate}:${audienceGroup}`;
    const batch = batches.get(key) ?? {
      serviceDate,
      audienceGroup,
      responseCount: 0,
      sourceRows: [],
      ratings: new Map<QuestionId, Map<number, number>>(),
    };
    batch.responseCount += 1;
    batch.sourceRows.push(`row:${rowIndex + 1}`);
    responseCount += 1;

    for (const { index, questionId } of questionIndexes) {
      const raw = row[index];
      if (raw === undefined || raw === null || raw === "") continue;
      const value = typeof raw === "number" ? raw : Number(String(raw).trim());
      if (!Number.isFinite(value) || value < 1 || value > 4)
        throw new Error(`Rating on source row ${rowIndex + 1} must be between 1 and 4.`);
      const distribution = batch.ratings.get(questionId) ?? new Map<number, number>();
      distribution.set(value, (distribution.get(value) ?? 0) + 1);
      batch.ratings.set(questionId, distribution);
    }
    batches.set(key, batch);
  }

  if (!responseCount) throw new Error("No dated responses with a recognized audience were found.");
  const result: ScorecardHistoryBatch[] = [...batches.values()]
    .sort((a, b) => a.serviceDate.localeCompare(b.serviceDate) || a.audienceGroup.localeCompare(b.audienceGroup))
    .map(({ serviceDate, audienceGroup, responseCount: count, sourceRows, ratings }) => ({
      serviceDate,
      audienceGroup,
      responseCount: count,
      sourceRows,
      answers: QUESTION_HEADERS.flatMap(([, questionId]) => {
        const distribution = ratings.get(questionId);
        return distribution
          ? [{
              questionId,
              distribution: [...distribution.entries()]
                .sort(([left], [right]) => left - right)
                .map(([value, valueCount]) => ({ value, count: valueCount })),
            }]
          : [];
      }),
    }));

  const sundays = result.map((batch) => batch.serviceDate);
  return {
    batches: result,
    responseCount,
    excludedRows,
    firstSunday: sundays[0]!,
    lastSunday: sundays.at(-1)!,
  };
}

export function parseWeeklyHistoryWorkbook(data: ArrayBuffer): WeeklyHistoryPreview {
  const workbook = XLSX.read(data, { type: "array", cellDates: false });
  const responseSheetName = workbook.SheetNames.find(
    (name) => normalizeHeader(name) === "form responses",
  );
  const sheetName = responseSheetName ?? workbook.SheetNames[0];
  const sheet = sheetName ? workbook.Sheets[sheetName] : undefined;
  if (!sheet) throw new Error("The workbook does not contain a readable sheet.");
  const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    raw: true,
    defval: "",
    blankrows: true,
  });
  return normalizeWeeklyHistoryRows(rows);
}
