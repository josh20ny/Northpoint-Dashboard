import { describe, expect, it } from "vitest";
import {
  summarizeScorecard,
  validateDefinition,
  validateImportedAnswers,
  validateManualAnswers,
  type ScorecardDefinition,
} from "../artifacts/api-server/src/lib/scorecard-calculation";

const scale: ScorecardDefinition = {
  evidenceMode: "manual",
  sections: [
    {
      id: "service",
      title: "Service",
      questions: [
        {
          id: "clarity",
          prompt: "How clear was the message?",
          responseType: "scale",
          required: true,
          missingPolicy: "exclude",
          weight: 2,
          minimum: 0,
          maximum: 4,
          choices: [],
        },
      ],
    },
  ],
};
const sheetScale: ScorecardDefinition = { ...scale, evidenceMode: "sheet" };

describe("scorecard rubric validation and summary calculations", () => {
  it("does not assign default scores or weights to unmapped labels", () => {
    const definition: ScorecardDefinition = {
      evidenceMode: "manual",
      sections: [
        {
          id: "students",
          title: "Students",
          questions: [
            {
              id: "energy",
              prompt: "How engaged were students?",
              responseType: "choice",
              required: false,
              missingPolicy: "exclude",
              weight: null,
              minimum: null,
              maximum: null,
              choices: [
                { value: "double", label: "Double", scoreValue: null },
                { value: "triple", label: "Triple", scoreValue: null },
                { value: "homerun", label: "Homerun", scoreValue: null },
              ],
            },
          ],
        },
      ],
    };
    const result = summarizeScorecard(
      definition,
      [
        {
          sourceKind: "manual",
          responseCount: 1,
          answers: [{ questionId: "energy", value: "double" }],
        },
      ],
    );
    expect(result.questions[0]).toMatchObject({ average: null, responses: 1 });
    expect(result.score).toBeNull();
    expect(result.quality).toBe("insufficient");
  });

  it("calculates weighted results only from explicitly numeric rubrics", () => {
    const definition: ScorecardDefinition = {
      evidenceMode: "manual",
      sections: [
        {
          id: "service",
          title: "Service",
          questions: [
            ...scale.sections[0]!.questions,
            {
              id: "participation",
              prompt: "Participation",
              responseType: "choice",
              required: false,
              missingPolicy: "exclude",
              weight: 1,
              minimum: null,
              maximum: null,
              choices: [
                { value: "low", label: "Low", scoreValue: 0 },
                { value: "high", label: "High", scoreValue: 4 },
              ],
            },
          ],
        },
      ],
    };
    expect(validateDefinition(definition)).toBeNull();
    const result = summarizeScorecard(
      definition,
      [
        {
          sourceKind: "manual",
          responseCount: 1,
          answers: [
            { questionId: "clarity", value: 0 },
            { questionId: "participation", value: "low" },
          ],
        },
        {
          sourceKind: "manual",
          responseCount: 1,
          answers: [
            { questionId: "clarity", value: 2 },
            { questionId: "participation", value: "high" },
          ],
        },
      ],
    );
    expect(result.responseCount).toBe(2);
    expect(result.questions[0]?.average).toBe(1);
    expect(result.questions[1]?.distribution).toEqual([
      { value: "high", label: "High", count: 1 },
      { value: "low", label: "Low", count: 1 },
    ]);
    expect(result.score).toBe(1.33);
    expect(result.quality).toBe("complete");
  });

  it("validates and preserves descriptive scale anchors without inventing a weighted score", () => {
    const definition: ScorecardDefinition = {
      evidenceMode: "manual",
      sections: [{
        id: "experience",
        title: "Experience",
        questions: [{
          ...scale.sections[0]!.questions[0]!,
          required: false,
          weight: null,
          minimum: 1,
          rubric: [
            { value: 1, label: "Negative", description: "Needs significant improvement." },
            { value: 2, label: "Okay", description: "Meets basic expectations." },
            { value: 3, label: "Positive", description: "Strong experience." },
            { value: 4, label: "Wow", description: "Exceptional experience." },
          ],
        }],
      }],
    };
    expect(validateDefinition(definition)).toBeNull();
    const result = summarizeScorecard(definition, [
      { sourceKind: "manual", responseCount: 1, answers: [{ questionId: "clarity", value: 3 }] },
    ]);
    expect(result).toMatchObject({ score: null, quality: "insufficient" });
    expect(validateDefinition({
      ...definition,
      sections: [{
        ...definition.sections[0]!,
        questions: [{
          ...definition.sections[0]!.questions[0]!,
          rubric: [
            ...definition.sections[0]!.questions[0]!.rubric!.slice(0, 3),
            { value: 5, label: "Wow", description: "Out of range." },
          ],
        }],
      }],
    })).toContain("in-range");
  });

  it("distinguishes a real zero from missing and incomplete evidence", () => {
    const completeZero = summarizeScorecard(scale, [
      { sourceKind: "manual", responseCount: 1, answers: [{ questionId: "clarity", value: 0 }] },
    ]);
    expect(completeZero).toMatchObject({ score: 0, quality: "complete", responseCount: 1 });

    const missing = summarizeScorecard(scale, []);
    expect(missing).toMatchObject({ score: null, quality: "missing", responseCount: 0 });

    const incomplete = summarizeScorecard(
      {
        evidenceMode: "sheet",
        sections: [
          {
            id: "service",
            title: "Service",
            questions: [
              {
                ...scale.sections[0]!.questions[0]!,
                missingPolicy: "require_complete",
              },
            ],
          },
        ],
      },
      [
        {
          sourceKind: "sheet",
          responseCount: 4,
          answers: [
            {
              questionId: "clarity",
              distribution: [{ value: 0, count: 2, sourceRef: "row:2" }],
            },
          ],
        },
      ],
    );
    expect(incomplete).toMatchObject({ score: null, quality: "insufficient", responseCount: 4 });
    expect(incomplete.questions[0]?.responses).toBe(2);
  });

  it("combines repeated aggregate values without losing source rows", () => {
    const answers = [
      {
        questionId: "clarity",
        distribution: [
          { value: 1, count: 1, sourceRef: "row:2" },
          { value: 1, count: 2, sourceRef: "row:3" },
        ],
      },
    ];
    expect(validateImportedAnswers(sheetScale, answers, 3)).toBeNull();
    const result = summarizeScorecard(sheetScale, [
      { sourceKind: "sheet", responseCount: 3, answers },
    ]);
    expect(result.questions[0]).toMatchObject({
      responses: 3,
      average: 1,
      distribution: [{ value: 1, count: 3 }],
    });
  });

  it("marks excluded missing values partial and preserves aggregate counts", () => {
    const result = summarizeScorecard(
      sheetScale,
      [
        {
          sourceKind: "sheet",
          responseCount: 10,
          answers: [
            {
              questionId: "clarity",
              distribution: [
                { value: 1, count: 4, sourceRef: "row:2" },
                { value: 3, count: 4, sourceRef: "row:3" },
              ],
            },
          ],
        },
      ],
    );
    expect(result).toMatchObject({ score: 2, quality: "partial", responseCount: 10 });
    expect(result.questions[0]?.responses).toBe(8);
  });

  it("rejects implicit choice scoring, duplicate identifiers, and unsupported text imports", () => {
    const unmappedWeightedChoice: ScorecardDefinition = {
      evidenceMode: "manual",
      sections: [
        {
          id: "section",
          title: "Section",
          questions: [
            {
              id: "rating",
              prompt: "Rating",
              responseType: "choice",
              required: false,
              missingPolicy: "exclude",
              weight: 1,
              minimum: null,
              maximum: null,
              choices: [
                { value: "one", label: "One", scoreValue: 1 },
                { value: "two", label: "Two", scoreValue: null },
              ],
            },
          ],
        },
      ],
    };
    expect(validateDefinition(unmappedWeightedChoice)).toContain("explicit score value");
    expect(
      validateManualAnswers(scale, [{ questionId: "clarity", value: "0" }]),
    ).toContain("published question");
    expect(validateManualAnswers(sheetScale, [{ questionId: "clarity", value: 1 }])).toContain(
      "aggregate sheets",
    );
    expect(
      validateImportedAnswers(scale, [
        { questionId: "clarity", distribution: [{ value: 1, count: 1, sourceRef: "row:2" }] },
      ], 1),
    ).toContain("manual responses");
    expect(
      validateImportedAnswers(
        {
          evidenceMode: "sheet",
          sections: [
            {
              id: "words",
              title: "Words",
              questions: [
                {
                  id: "comment",
                  prompt: "Comment",
                  responseType: "text",
                  required: false,
                  missingPolicy: "exclude",
                  weight: null,
                  minimum: null,
                  maximum: null,
                  choices: [],
                },
              ],
            },
          ],
        },
        [
          {
            questionId: "comment",
            distribution: [{ value: "private response", count: 1, sourceRef: "row:2" }],
          },
        ],
        1,
      ),
    ).toContain("published rubric");
  });
});
