import * as XLSX from "xlsx";
import type {
  ScorecardHistoryBatch,
  ScorecardHistoryImportInput,
} from "@workspace/api-client-react";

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
type ResponseDetail = NonNullable<ScorecardHistoryImportInput["responses"]>[number];
type MutableBatch = {
  serviceDate: string;
  audienceGroup: AudienceGroup;
  responseCount: number;
  sourceRows: string[];
  ratings: RatingMap;
};

export type WeeklyHistoryPreview = {
  batches: ScorecardHistoryBatch[];
  responses: ResponseDetail[];
  responseCount: number;
  excludedRows: number;
  firstSunday: string;
  lastSunday: string;
};

function normalizeHeader(value: unknown) {
  return typeof value === "string" ? value.trim().replace(/\s+/g, " ").toLowerCase() : "";
}

function timestampParts(value: unknown): { date: string; local: string } | null {
  let year: number;
  let month: number;
  let day: number;
  let hour = 0;
  let minute = 0;
  let second = 0;

  if (typeof value === "number" && Number.isFinite(value)) {
    const parsed = XLSX.SSF.parse_date_code(value);
    if (!parsed) return null;
    ({ y: year, m: month, d: day, H: hour, M: minute } = parsed);
    second = Math.floor(parsed.S);
  } else if (typeof value === "string") {
    const text = value.trim();
    const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(text);
    if (iso) {
      year = Number(iso[1]);
      month = Number(iso[2]);
      day = Number(iso[3]);
      hour = Number(iso[4] ?? 0);
      minute = Number(iso[5] ?? 0);
      second = Number(iso[6] ?? 0);
    } else {
      const us = /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?)?$/i.exec(text);
      if (!us) return null;
      month = Number(us[1]);
      day = Number(us[2]);
      year = Number(us[3]);
      hour = Number(us[4] ?? 0);
      minute = Number(us[5] ?? 0);
      second = Number(us[6] ?? 0);
      if (us[7]) {
        const meridiem = us[7].toUpperCase();
        hour = hour % 12 + (meridiem === "PM" ? 12 : 0);
      }
    }
  } else {
    return null;
  }

  const parsedDate = new Date(Date.UTC(year!, month! - 1, day!));
  if (
    !Number.isFinite(parsedDate.getTime()) ||
    parsedDate.getUTCFullYear() !== year ||
    parsedDate.getUTCMonth() + 1 !== month ||
    parsedDate.getUTCDate() !== day ||
    hour! < 0 || hour! > 23 ||
    minute! < 0 || minute! > 59 ||
    second! < 0 || second! > 59
  ) return null;

  const date = `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  const local = `${date}T${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}:${String(second).padStart(2, "0")}`;
  return { date, local };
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
  const commentsIndex = headers.findIndex((header) => header.startsWith("comments,"));
  const questionIndexes = QUESTION_HEADERS.map(([title, questionId]) => ({
    index: headers.indexOf(normalizeHeader(title)),
    questionId,
  }));
  const batches = new Map<string, MutableBatch>();
  const responses: ResponseDetail[] = [];
  let excludedRows = 0;
  let responseCount = 0;

  for (let rowIndex = headerIndex + 1; rowIndex < rows.length; rowIndex += 1) {
    const row = rows[rowIndex] ?? [];
    const relevantValues = [timestampIndex, audienceIndex, ...questionIndexes.map((entry) => entry.index)]
      .map((index) => row[index]);
    if (relevantValues.every((value) => value === undefined || value === null || value === "")) continue;

    const timestamp = timestampParts(row[timestampIndex]);
    const audienceText = normalizeHeader(row[audienceIndex]);
    const audienceGroup = AUDIENCE_GROUPS[audienceText as keyof typeof AUDIENCE_GROUPS];
    if (audienceText && !audienceGroup)
      throw new Error(`Unrecognized audience on source row ${rowIndex + 1}.`);
    if (!timestamp || !audienceGroup) {
      excludedRows += 1;
      continue;
    }

    const serviceDate = mostRecentSunday(timestamp.date);
    const key = `${serviceDate}:${audienceGroup}`;
    const sourceRef = `row:${rowIndex + 1}`;
    const responseAnswers: ResponseDetail["answers"] = [];
    const batch = batches.get(key) ?? {
      serviceDate,
      audienceGroup,
      responseCount: 0,
      sourceRows: [],
      ratings: new Map<QuestionId, Map<number, number>>(),
    };
    batch.responseCount += 1;
    batch.sourceRows.push(sourceRef);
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
      responseAnswers.push({ questionId, value });
    }
    const commentValue = row[commentsIndex];
    const comment = typeof commentValue === "string" ? commentValue : commentValue == null ? "" : String(commentValue);
    responses.push({
      serviceDate,
      audienceGroup,
      sourceRef,
      submittedAtLocal: timestamp.local,
      answers: responseAnswers,
      comment: comment.trim() ? comment : null,
    });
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
    responses: responses.sort((a, b) =>
      a.serviceDate.localeCompare(b.serviceDate) ||
      a.submittedAtLocal.localeCompare(b.submittedAtLocal) ||
      a.sourceRef.localeCompare(b.sourceRef),
    ),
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
