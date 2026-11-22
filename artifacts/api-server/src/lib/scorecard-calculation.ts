export type ScorecardScalar = string | number | boolean;
export type ScorecardChoice = {
  value: string;
  label: string;
  scoreValue: number | null;
};
export type ScorecardRubricAnchor = {
  value: number;
  label: string;
  description: string;
};
export type ScorecardQuestion = {
  id: string;
  prompt: string;
  responseType: "scale" | "choice" | "text" | "boolean";
  required: boolean;
  missingPolicy: "exclude" | "require_complete";
  weight: number | null;
  minimum: number | null;
  maximum: number | null;
  choices: ScorecardChoice[];
  rubric?: ScorecardRubricAnchor[];
};
export type ScorecardDefinition = {
  evidenceMode: "manual" | "sheet";
  sections: Array<{ id: string; title: string; questions: ScorecardQuestion[] }>;
};
export type ManualAnswer = { questionId: string; value: ScorecardScalar };
export type ImportedValue = { value: ScorecardScalar; count: number; sourceRef: string };
export type ImportedAnswer = { questionId: string; distribution: ImportedValue[] };
export type StoredAnswer = ManualAnswer | ImportedAnswer;

export type StoredSubmission = {
  sourceKind: "manual" | "sheet";
  responseCount: number;
  answers: unknown;
};

export type QuestionSummary = {
  questionId: string;
  prompt: string;
  responseType: ScorecardQuestion["responseType"];
  responses: number;
  average: number | null;
  distribution: Array<{ value: ScorecardScalar; label: string; count: number }>;
  textResponseCount: number;
  missingPolicy: ScorecardQuestion["missingPolicy"];
};

export type ScorecardSummary = {
  responseCount: number;
  score: number | null;
  quality: "complete" | "partial" | "insufficient" | "missing";
  questions: QuestionSummary[];
};

export function questionsIn(definition: ScorecardDefinition): ScorecardQuestion[] {
  return definition.sections.flatMap((section) => section.questions);
}

export function validateDefinition(definition: ScorecardDefinition): string | null {
  if (definition.evidenceMode !== "manual" && definition.evidenceMode !== "sheet")
    return "Choose whether this version accepts manual forms or aggregate sheets.";
  const sectionIds = new Set<string>();
  const questionIds = new Set<string>();
  let questionCount = 0;

  for (const section of definition.sections) {
    if (sectionIds.has(section.id)) return "Section identifiers must be unique.";
    sectionIds.add(section.id);
    for (const question of section.questions) {
      questionCount += 1;
      if (questionIds.has(question.id)) return "Question identifiers must be unique.";
      questionIds.add(question.id);
      const hasBounds = question.minimum !== null && question.maximum !== null;
      if (question.responseType === "scale") {
        if (!hasBounds || question.minimum! >= question.maximum!)
          return `Scale question “${question.prompt}” needs an increasing minimum and maximum.`;
        if (question.choices.length)
          return `Scale question “${question.prompt}” cannot include choices.`;
        if (
          question.rubric &&
          (question.rubric.length < 2 ||
            question.rubric.length > 4 ||
            new Set(question.rubric.map((anchor) => anchor.value)).size !== question.rubric.length ||
            question.rubric.some(
              (anchor) =>
                !Number.isInteger(anchor.value) ||
                anchor.value < question.minimum! ||
                anchor.value > question.maximum! ||
                !anchor.label.trim() ||
                !anchor.description.trim(),
            ))
        )
          return `Scale rubric for “${question.prompt}” must use unique in-range values with descriptions.`;
      } else {
        if (question.minimum !== null || question.maximum !== null)
          return `Question “${question.prompt}” cannot include numeric bounds.`;
        if (question.rubric?.length)
          return `Question “${question.prompt}” cannot include a scale rubric.`;
      }
      if (question.responseType === "choice") {
        if (question.choices.length < 2)
          return `Choice question “${question.prompt}” needs at least two choices.`;
        const values = question.choices.map((choice) => choice.value);
        if (new Set(values).size !== values.length)
          return `Choice values must be unique for “${question.prompt}”.`;
        if (
          question.weight !== null &&
          question.choices.some((choice) => choice.scoreValue === null)
        )
          return `Weighted choice question “${question.prompt}” needs an explicit score value for every choice.`;
      } else if (question.choices.length) {
        return `Question “${question.prompt}” cannot include choice options.`;
      }
      if (
        (question.responseType === "text" || question.responseType === "boolean") &&
        question.weight !== null
      )
        return `Question “${question.prompt}” cannot be weighted without an explicit numeric rubric.`;
    }
  }
  if (questionCount > 100) return "A scorecard can contain at most 100 questions.";
  return null;
}

function questionMap(definition: ScorecardDefinition) {
  return new Map(questionsIn(definition).map((question) => [question.id, question]));
}

function valueIsValid(question: ScorecardQuestion, value: unknown): value is ScorecardScalar {
  if (question.responseType === "scale")
    return (
      typeof value === "number" &&
      Number.isFinite(value) &&
      value >= question.minimum! &&
      value <= question.maximum!
    );
  if (question.responseType === "choice")
    return typeof value === "string" && question.choices.some((choice) => choice.value === value);
  if (question.responseType === "boolean") return typeof value === "boolean";
  return typeof value === "string" && value.length <= 2000;
}

export function validateManualAnswers(
  definition: ScorecardDefinition,
  answers: ManualAnswer[],
): string | null {
  if (definition.evidenceMode !== "manual")
    return "This version accepts aggregate sheets, not manual responses.";
  const questions = questionMap(definition);
  if (!answers.length) return "Enter at least one response.";
  const seen = new Set<string>();
  for (const answer of answers) {
    if (seen.has(answer.questionId)) return "A question can only be answered once.";
    seen.add(answer.questionId);
    const question = questions.get(answer.questionId);
    if (!question || !valueIsValid(question, answer.value))
      return "A response does not match its published question and rubric.";
  }
  if (questionsIn(definition).some((question) => question.required && !seen.has(question.id)))
    return "Complete all required questions.";
  return null;
}

export function validateImportedAnswers(
  definition: ScorecardDefinition,
  answers: ImportedAnswer[],
  responseCount: number,
): string | null {
  if (definition.evidenceMode !== "sheet")
    return "This version accepts manual responses, not aggregate sheets.";
  const questions = questionMap(definition);
  if (!answers.length) return "The sheet has no recognized question answers.";
  const seen = new Set<string>();
  for (const answer of answers) {
    if (seen.has(answer.questionId)) return "A question can only be included once per import.";
    seen.add(answer.questionId);
    const question = questions.get(answer.questionId);
    if (!question || question.responseType === "text" || !answer.distribution.length)
      return "An imported question does not match the published rubric.";
    let count = 0;
    for (const entry of answer.distribution) {
      if (!valueIsValid(question, entry.value) || !Number.isInteger(entry.count) || entry.count < 1)
        return "An imported value or count does not match the published rubric.";
      if (!/^row:[1-9][0-9]{0,5}$/.test(entry.sourceRef))
        return "An imported source row reference is invalid.";
      count += entry.count;
    }
    if (count > responseCount)
      return "A question has more answers than the import response count.";
  }
  return null;
}

function answersOf(submission: StoredSubmission, questionId: string) {
  const answers = Array.isArray(submission.answers) ? submission.answers : [];
  return answers.filter(
    (answer): answer is Record<string, unknown> =>
      typeof answer === "object" &&
      answer !== null &&
      (answer as Record<string, unknown>).questionId === questionId,
  );
}

function valueLabel(question: ScorecardQuestion, value: ScorecardScalar) {
  if (question.responseType === "choice")
    return question.choices.find((choice) => choice.value === value)?.label ?? String(value);
  if (question.responseType === "boolean") return value ? "Yes" : "No";
  return String(value);
}

function mappedScore(question: ScorecardQuestion, value: ScorecardScalar): number | null {
  if (question.responseType === "scale" && typeof value === "number") return value;
  if (question.responseType === "choice" && typeof value === "string")
    return question.choices.find((choice) => choice.value === value)?.scoreValue ?? null;
  return null;
}

export function summarizeScorecard(
  definition: ScorecardDefinition,
  submissions: StoredSubmission[],
): ScorecardSummary {
  const questions = questionsIn(definition);
  const responseCount = submissions.reduce((total, item) => total + item.responseCount, 0);
  const summaries: QuestionSummary[] = questions.map((question) => {
    const counts = new Map<string, { value: ScorecardScalar; count: number }>();
    let textResponseCount = 0;
    for (const submission of submissions) {
      for (const answer of answersOf(submission, question.id)) {
        const record = answer;
        if (Object.hasOwn(record, "distribution")) {
          const distribution = record.distribution;
          if (!Array.isArray(distribution))
            throw new Error("Stored scorecard distribution is invalid.");
          for (const entry of distribution) {
            if (
              typeof entry !== "object" ||
              entry === null ||
              !valueIsValid(question, entry.value) ||
              !Number.isInteger(entry.count) ||
              entry.count < 1
            )
              throw new Error("Stored scorecard value does not match its version.");
            if (question.responseType === "text") continue;
            const key = JSON.stringify(entry.value);
            const existing = counts.get(key);
            if (existing) existing.count += entry.count;
            else counts.set(key, { value: entry.value, count: entry.count });
          }
        } else {
          const value = record.value;
          if (!valueIsValid(question, value))
            throw new Error("Stored scorecard value does not match its version.");
          if (question.responseType === "text") textResponseCount += 1;
          else {
            const key = JSON.stringify(value);
            const existing = counts.get(key);
            if (existing) existing.count += 1;
            else counts.set(key, { value, count: 1 });
          }
        }
      }
    }
    const distribution = [...counts.values()]
      .map(({ value, count }) => ({ value, label: valueLabel(question, value), count }))
      .sort((a, b) => a.label.localeCompare(b.label));
    const responses =
      question.responseType === "text"
        ? textResponseCount
        : distribution.reduce((total, entry) => total + entry.count, 0);
    let scoreTotal = 0;
    let scoreCount = 0;
    for (const entry of distribution) {
      const score = mappedScore(question, entry.value);
      if (score !== null) {
        scoreTotal += score * entry.count;
        scoreCount += entry.count;
      }
    }
    const everyChoiceHasScore =
      question.responseType !== "choice" ||
      question.choices.every((choice) => choice.scoreValue !== null);
    return {
      questionId: question.id,
      prompt: question.prompt,
      responseType: question.responseType,
      responses,
      average: scoreCount && everyChoiceHasScore ? round2(scoreTotal / scoreCount) : null,
      distribution: question.responseType === "text" ? [] : distribution,
      textResponseCount,
      missingPolicy: question.missingPolicy,
    };
  });

  const weighted = questions
    .map((question, index) => ({ question, result: summaries[index]! }))
    .filter(({ question }) => question.weight !== null && question.weight > 0);
  let score: number | null = null;
  let quality: ScorecardSummary["quality"];
  if (responseCount === 0) quality = "missing";
  else if (!weighted.length) quality = "insufficient";
  else {
    let weightedTotal = 0;
    let weightTotal = 0;
    let partial = false;
    let insufficient = false;
    for (const result of summaries) {
      if (result.responses < responseCount) {
        const question = questions.find((item) => item.id === result.questionId)!;
        if (question.missingPolicy === "require_complete") insufficient = true;
        else partial = true;
      }
    }
    for (const { question, result } of weighted) {
      if (result.average === null) {
        insufficient = true;
        continue;
      }
      weightedTotal += result.average * question.weight!;
      weightTotal += question.weight!;
    }
    if (insufficient || weightTotal === 0) quality = "insufficient";
    else {
      score = round2(weightedTotal / weightTotal);
      quality = partial ? "partial" : "complete";
    }
  }
  return { responseCount, score, quality, questions: summaries };
}

function round2(value: number) {
  return Math.round(value * 100) / 100;
}
