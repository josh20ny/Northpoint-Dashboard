import { useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Activity, AlertCircle, ArrowRight, CalendarDays, Check, ChevronDown, ClipboardList, Clock3, FileSpreadsheet, LockKeyhole, Save } from "lucide-react";
import {
  getGetScorecardsQueryKey,
  useCreateScorecardResponse,
  useGetAdminScorecardHistoryDetails,
  useGetScorecards,
} from "@workspace/api-client-react";
import type {
  ScorecardAnswerInput,
  ScorecardHistoricalResult,
  ScorecardHistoryResponseDetail,
  ScorecardOccurrence,
  ScorecardOccurrenceTemplate,
  ScorecardQuestion,
} from "@workspace/api-client-react";
import { useAuth } from "@workspace/replit-auth-web";
import { Skeleton } from "@/components/ui/skeleton";
import { csrfRequest } from "@/lib/attendance";

function dateLabel(value: string) {
  const parsed = new Date(`${value}T12:00:00`);
  return Number.isNaN(parsed.getTime()) ? value : new Intl.DateTimeFormat(undefined, { dateStyle: "full" }).format(parsed);
}
function shortDate(value: string) {
  const parsed = new Date(`${value}T12:00:00`);
  return Number.isNaN(parsed.getTime()) ? value : new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" }).format(parsed);
}
function qualityLabel(value: string) {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

type WeeklyHistoryEntry = ScorecardHistoricalResult;

function localTimestampLabel(value: string) {
  const [date, time] = value.split("T");
  const [year, month, day] = date!.split("-").map(Number);
  const [hour, minute, second] = time!.split(":").map(Number);
  const hour12 = hour! % 12 || 12;
  return `${month}/${day}/${year} ${hour12}:${String(minute).padStart(2, "0")}:${String(second).padStart(2, "0")} ${hour! >= 12 ? "PM" : "AM"}`;
}

function WeeklyResponseTable({
  responses,
  entries,
}: {
  responses: ScorecardHistoryResponseDetail[];
  entries: WeeklyHistoryEntry[];
}) {
  const groups = useMemo(() => {
    const byVersion = new Map<string, ScorecardHistoryResponseDetail[]>();
    for (const response of responses) {
      const current = byVersion.get(response.templateVersionId) ?? [];
      current.push(response);
      byVersion.set(response.templateVersionId, current);
    }
    return [...byVersion.entries()];
  }, [responses]);

  return (
    <div className="space-y-4" data-testid="weekly-history-response-details">
      {groups.map(([versionId, versionResponses]) => {
        const template = versionResponses[0]!;
        const questions = entries
          .filter((entry) => entry.versionId === versionId)
          .flatMap((entry) => entry.questions)
          .filter((question, index, all) => all.findIndex((item) => item.questionId === question.questionId) === index);
        const totals = new Map<string, { sum: number; count: number }>();
        for (const response of versionResponses) {
          for (const answer of response.answers) {
            const total = totals.get(answer.questionId) ?? { sum: 0, count: 0 };
            total.sum += answer.value;
            total.count += 1;
            totals.set(answer.questionId, total);
          }
        }

        return (
          <section key={versionId} className="overflow-hidden rounded-lg border bg-card" aria-label={`${template.templateName} version ${template.version}`}>
            <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
              <h5 className="font-display text-[13px] font-semibold">{template.templateName} · Version {template.version}</h5>
              <span className="text-[11.5px] text-muted-foreground">{versionResponses.length} individual responses</span>
            </div>
            <div className="overflow-x-auto" role="region" aria-label="Historical responses table" tabIndex={0}>
              <table className="min-w-[1200px] w-full border-collapse text-left text-[12px]">
                <thead className="bg-muted/50 text-muted-foreground">
                  <tr>
                    <th scope="col" className="whitespace-nowrap px-3 py-2.5 font-semibold">Timestamp</th>
                    <th scope="col" className="whitespace-nowrap px-3 py-2.5 font-semibold">Service watched</th>
                    {questions.map((question) => <th key={question.questionId} scope="col" className="min-w-24 max-w-36 px-3 py-2.5 font-semibold">{question.prompt}</th>)}
                    <th scope="col" className="min-w-[300px] px-3 py-2.5 font-semibold">Comments</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/70">
                  {versionResponses.map((response) => (
                    <tr key={response.id} className="align-top hover:bg-muted/20" data-testid={`weekly-response-${response.id}`}>
                      <td className="whitespace-nowrap px-3 py-2.5 font-mono text-[11px] text-muted-foreground">{localTimestampLabel(response.submittedAtLocal)}</td>
                      <td className="px-3 py-2.5"><span className="inline-flex rounded-md border border-border/80 bg-background px-2 py-1 text-[11px] font-medium">{response.audienceLabel}</span></td>
                      {questions.map((question) => {
                        const answer = response.answers.find((item) => item.questionId === question.questionId);
                        return <td key={question.questionId} className="px-3 py-2.5 text-center font-mono tabular-nums">{answer ? answer.value : <span className="text-muted-foreground">—</span>}</td>;
                      })}
                      <td className="whitespace-pre-wrap break-words px-3 py-2.5 text-muted-foreground">{response.comment || "—"}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="border-t-2 border-border bg-muted/40 font-semibold">
                  <tr>
                    <th scope="row" colSpan={2} className="whitespace-nowrap px-3 py-3">Average of visible responses</th>
                    {questions.map((question) => {
                      const total = totals.get(question.questionId);
                      return (
                        <td key={question.questionId} className="px-3 py-3 text-center font-mono tabular-nums">
                          {total ? <>{(total.sum / total.count).toFixed(2)}<span className="block text-[10px] font-normal text-muted-foreground">{total.count} ratings</span></> : "—"}
                        </td>
                      );
                    })}
                    <td className="px-3 py-3 text-muted-foreground">{versionResponses.filter((response) => response.comment).length} comments</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </section>
        );
      })}
    </div>
  );
}

function WeeklyHistorySunday({
  ministry,
  serviceDate,
  entries,
}: {
  ministry: string;
  serviceDate: string;
  entries: WeeklyHistoryEntry[];
}) {
  const { user } = useAuth();
  const isAdmin = user?.role === "admin";
  const [open, setOpen] = useState(false);
  const detailsQuery = useGetAdminScorecardHistoryDetails(ministry, serviceDate, {
    query: { enabled: isAdmin && open, staleTime: 30000 },
  });
  const visibleResponses = detailsQuery.data?.responses.filter(
    (response) => entries.some((entry) => entry.versionId === response.templateVersionId),
  ) ?? [];
  const responseCount = entries.reduce((sum, entry) => sum + entry.responseCount, 0);

  return (
    <details
      className="group overflow-hidden rounded-xl border border-border/80 bg-card shadow-sm"
      data-testid={`weekly-history-${serviceDate}`}
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors hover:bg-secondary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring [&::-webkit-details-marker]:hidden sm:px-5">
        <span className="flex min-w-0 items-center gap-3">
          <span aria-hidden className="grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-border bg-background text-primary">
            <CalendarDays size={16} />
          </span>
          <span className="min-w-0">
            <span className="block truncate font-semibold">{dateLabel(serviceDate)}</span>
            <span className="mt-0.5 block text-[11px] text-muted-foreground">
              {responseCount} responses · {entries.length} audience groups
            </span>
          </span>
        </span>
        <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden />
      </summary>
      <div className="space-y-4 border-t border-border/70 bg-background/40 p-4 sm:p-5">
        {isAdmin ? (
          detailsQuery.isLoading ? (
            <Skeleton className="h-40 w-full" />
          ) : detailsQuery.isError ? (
            <div role="alert" className="flex items-center gap-3 rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-[12px] text-destructive">
              <AlertCircle size={16} aria-hidden />
              <span>Individual responses and comments could not be loaded.</span>
              <button type="button" className="ml-auto rounded-md border border-destructive/30 px-2.5 py-1.5 font-medium hover:bg-destructive/10" onClick={() => void detailsQuery.refetch()}>Retry</button>
            </div>
          ) : visibleResponses.length ? (
            <WeeklyResponseTable responses={visibleResponses} entries={entries} />
          ) : (
            <div className="flex items-start gap-3 rounded-lg border border-dashed border-border bg-card px-4 py-3.5 text-[12px]">
              <span aria-hidden className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-md bg-accent text-accent-foreground"><FileSpreadsheet size={15} /></span>
              <span>
                <span className="block font-medium text-foreground">Individual response details aren’t in the current import.</span>
                <span className="mt-1 block leading-relaxed text-muted-foreground">The Sunday summary scores are available. An Admin can add the individual ratings, service choices, timestamps, and comments from Administration → Scorecards → Import evidence.</span>
              </span>
            </div>
          )
        ) : (
          <>
            <p className="text-[11px] text-muted-foreground">Individual ratings and comments are available to Admins only.</p>
            <div className="grid gap-3 xl:grid-cols-2">
              {entries.map((entry) => (
                <article key={entry.id} className="rounded-lg border border-border/80 bg-background/60 p-4">
                  <header className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="text-sm font-bold">{entry.audienceLabel}</h4>
                    <span className="scorecard-status scorecard-status-muted">{entry.responseCount} responses</span>
                  </header>
                  <div className="mt-4 space-y-3">
                    {entry.questions.filter((question) => question.responses > 0).map((question) => (
                      <div key={question.questionId} className="border-l-2 border-accent pl-3">
                        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                          <p className="text-xs font-semibold">{question.prompt}</p>
                          <p className="font-mono text-[10px] text-muted-foreground">
                            {question.average === null ? "No average" : `Mean ${question.average.toFixed(2)}`} · {question.responses} ratings
                          </p>
                        </div>
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {question.distribution.map((value) => (
                            <span key={`${String(value.value)}-${value.count}`} className="rounded border border-border/80 bg-muted/40 px-2 py-1 text-[10px]">
                              {value.label} <span className="font-mono text-muted-foreground">× {value.count}</span>
                            </span>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </article>
              ))}
            </div>
          </>
        )}
      </div>
    </details>
  );
}

function ResponseEditor({ occurrence, scorecard, ministry }: { occurrence: ScorecardOccurrence; scorecard: ScorecardOccurrenceTemplate; ministry: string }) {
  const queryClient = useQueryClient();
  const { csrfToken } = useAuth();
  const createResponse = useCreateScorecardResponse(csrfRequest(csrfToken));
  const [answers, setAnswers] = useState<Record<string, string | number | boolean>>(
    () => Object.fromEntries((scorecard.myResponse?.answers ?? []).map((answer) => [answer.questionId, answer.value])),
  );
  const [saved, setSaved] = useState(false);
  const questions = scorecard.definition.sections.flatMap((section) => section.questions);
  const completedRequired = questions.filter((q) => q.required).every((q) => answers[q.id] !== undefined && answers[q.id] !== "");
  const hasAnswer = questions.some((question) => answers[question.id] !== undefined && answers[question.id] !== "");
  const setAnswer = (question: ScorecardQuestion, value: string | number | boolean) => {
    setSaved(false);
    setAnswers((current) => ({ ...current, [question.id]: value }));
  };
  const submit = () => {
    const payload: ScorecardAnswerInput[] = questions
      .filter((question) => answers[question.id] !== undefined && answers[question.id] !== "")
      .map((question) => ({ questionId: question.id, value: answers[question.id] }));
    createResponse.mutate({
      data: {
        templateVersionId: scorecard.versionId,
        occurrenceId: occurrence.id,
        ...(scorecard.myResponse ? { supersedesId: scorecard.myResponse.id } : {}),
        answers: payload,
      },
    }, {
      onSuccess: () => {
        setSaved(true);
        void queryClient.invalidateQueries({ queryKey: getGetScorecardsQueryKey(ministry) });
      },
    });
  };
  return (
    <div className="mt-5 border-t border-border/70 pt-5">
      <div className="mb-4 flex items-start justify-between gap-4">
        <div>
          <p className="scorecard-kicker">Your observation</p>
          <p className="mt-1 text-sm text-muted-foreground">Only your own manual response is shown here. Save a new revision to replace it.</p>
        </div>
        {scorecard.myResponse && <span className="scorecard-status"><Check size={12} /> Response on file</span>}
      </div>
      <div className="space-y-5">
        {scorecard.definition.sections.map((section) => (
          <fieldset key={section.id} className="space-y-4">
            <legend className="mb-2 text-sm font-bold">{section.title}</legend>
            {section.questions.map((question) => (
              <div key={question.id} className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(230px,.8fr)] sm:items-center">
                <label htmlFor={`answer-${question.id}`} className="text-[13px] leading-5">
                  {question.prompt}{question.required && <span className="ml-1 text-primary" aria-label="required">*</span>}
                  {question.weight !== null && <span className="ml-2 font-mono text-[10px] text-muted-foreground">weight {question.weight}</span>}
                </label>
                {question.responseType === "choice" ? (
                  <select id={`answer-${question.id}`} className="scorecard-input" value={String(answers[question.id] ?? "")} onChange={(event) => setAnswer(question, event.target.value)}>
                    <option value="">No response</option>
                    {question.choices.map((choice) => <option key={choice.value} value={choice.value}>{choice.label}{choice.scoreValue !== null ? ` · ${choice.scoreValue}` : ""}</option>)}
                  </select>
                ) : question.responseType === "scale" ? (
                  <div className="flex items-center gap-3">
                    <input id={`answer-${question.id}`} aria-label={question.prompt} className="w-full accent-teal-800" type="range" min={question.minimum ?? 0} max={question.maximum ?? 100} step="1" value={Number(answers[question.id] ?? question.minimum ?? 0)} onChange={(event) => setAnswer(question, Number(event.target.value))} />
                    <output className="min-w-10 rounded-md bg-muted px-2 py-1 text-center font-mono text-xs">{answers[question.id] ?? "—"}</output>
                  </div>
                ) : question.responseType === "boolean" ? (
                  <select id={`answer-${question.id}`} className="scorecard-input" value={answers[question.id] === undefined ? "" : String(answers[question.id])} onChange={(event) => setAnswer(question, event.target.value === "true")}>
                    <option value="">No response</option><option value="true">Yes</option><option value="false">No</option>
                  </select>
                ) : (
                  <textarea id={`answer-${question.id}`} className="scorecard-input min-h-20 resize-y" value={String(answers[question.id] ?? "")} onChange={(event) => setAnswer(question, event.target.value)} />
                )}
                {question.rubric?.length ? (
                  <details className="rounded-md border border-border/70 bg-muted/30 px-3 py-2 text-xs sm:col-span-2">
                    <summary className="cursor-pointer font-semibold">View the 1–4 criteria</summary>
                    <dl className="mt-3 grid gap-3 sm:grid-cols-2">
                      {question.rubric.map((anchor) => (
                        <div key={anchor.value}>
                          <dt className="font-semibold">{anchor.value} · {anchor.label}</dt>
                          <dd className="mt-1 whitespace-pre-line text-muted-foreground">{anchor.description}</dd>
                        </div>
                      ))}
                    </dl>
                  </details>
                ) : null}
                {!question.required && <span className="text-[11px] text-muted-foreground sm:col-start-2">Optional · missing evidence stays unreported</span>}
              </div>
            ))}
          </fieldset>
        ))}
      </div>
      {createResponse.isError && <p role="alert" className="mt-3 text-sm text-destructive">Response could not be saved. Check your connection and try again.</p>}
      {saved && <p role="status" className="mt-3 text-sm text-emerald-700">Your response is saved against version {scorecard.version}.</p>}
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button type="button" className="scorecard-button scorecard-button-primary" disabled={!completedRequired || !hasAnswer || createResponse.isPending} onClick={submit} data-testid="button-save-scorecard-response">
          <Save size={15} /> {createResponse.isPending ? "Saving…" : scorecard.myResponse ? "Save revision" : "Save observation"}
        </button>
        {!completedRequired && <span className="text-xs text-muted-foreground">Complete required questions to save.</span>}
        {completedRequired && !hasAnswer && <span className="text-xs text-muted-foreground">Record at least one rating before saving.</span>}
      </div>
    </div>
  );
}

function OccurrenceCard({ occurrence, ministry }: { occurrence: ScorecardOccurrence; ministry: string }) {
  const [openTemplate, setOpenTemplate] = useState<string | null>(null);
  return (
    <article className="scorecard-panel overflow-hidden">
      <header className="flex flex-col gap-3 border-b border-border/70 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex gap-3">
          <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-accent text-accent-foreground"><CalendarDays size={18} /></div>
          <div>
            <h3 className="font-display text-base font-bold">{dateLabel(occurrence.serviceDate)}</h3>
            <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
              <span className="inline-flex items-center gap-1"><Clock3 size={12} />{occurrence.startAt} · {occurrence.timezone}</span>
              {occurrence.planTitle && <span>{occurrence.planTitle}</span>}
              {occurrence.planExternalId && <span className="font-mono">Plan {occurrence.planExternalId}</span>}
            </p>
          </div>
        </div>
        <span className="scorecard-kicker">{occurrence.templates.length} version{occurrence.templates.length === 1 ? "" : "s"} attached</span>
      </header>
      {occurrence.templates.length === 0 ? (
        <div className="px-5 py-5 text-sm text-muted-foreground">No scorecard version is effective for this service date.</div>
      ) : (
        <div className="divide-y divide-border/70">
          {occurrence.templates.map((template) => {
            const key = `${template.templateId}:${template.versionId}`;
            const isOpen = openTemplate === key;
            return (
              <section key={key} className="px-5 py-5">
                <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h4 className="font-semibold">{template.name}</h4>
                      <span className="scorecard-status scorecard-status-muted">Version {template.version}</span>
                      <span className="scorecard-status scorecard-status-muted">{template.definition.evidenceMode === "manual" ? "Manual form" : "Sheet aggregate"}</span>
                      <span className={`scorecard-status ${template.quality === "complete" ? "" : "scorecard-status-muted"}`}>{qualityLabel(template.quality)} evidence</span>
                    </div>
                    <p className="mt-1 font-mono text-[10px] text-muted-foreground">Version ID {template.versionId} · effective {template.effectiveFrom}</p>
                  </div>
                  <div className="grid grid-cols-2 gap-x-8 gap-y-2 text-right">
                    <div><p className="scorecard-kicker">Responses included</p><p className="mt-1 font-mono text-sm">{template.responseCount}</p></div>
                    <div><p className="scorecard-kicker">Question responses</p><p className="mt-1 font-mono text-sm">{template.questions.reduce((n, q) => n + q.responses, 0)}</p></div>
                  </div>
                </div>
                <div className="mt-4 space-y-3">
                  {template.questions.map((question) => (
                    <div key={question.questionId} className="grid gap-2 border-l-2 border-accent pl-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
                      <div><p className="text-[13px] font-medium">{question.prompt}</p><p className="mt-0.5 text-[11px] text-muted-foreground">{question.responses} responses · {question.missingPolicy === "require_complete" ? "required complete" : "missing excluded"}{question.average !== null ? ` · mean ${question.average.toFixed(1)}` : ""}</p></div>
                      {question.distribution.length > 0 ? (
                        <div className="flex flex-wrap gap-1.5">
                          {question.distribution.map((item, i) => <span key={`${String(item.value)}-${i}`} className="rounded-md border border-border/80 bg-background px-2 py-1 text-[11px]"><b>{item.label}</b><span className="ml-1.5 font-mono text-muted-foreground">{item.count}</span></span>)}
                        </div>
                      ) : <span className="text-xs italic text-muted-foreground">No evidence recorded</span>}
                    </div>
                  ))}
                </div>
                {template.definition.evidenceMode === "manual" && template.myResponse && (
                  <div className="mt-4 rounded-lg bg-muted/70 px-4 py-3">
                    <p className="flex items-center gap-2 text-xs font-semibold"><LockKeyhole size={13} /> Your saved response <span className="font-normal text-muted-foreground">· {new Date(template.myResponse.createdAt).toLocaleString()}</span></p>
                    <div className="mt-2 flex flex-wrap gap-2">{template.myResponse.answers.map((answer) => <span key={answer.questionId} className="rounded bg-background px-2 py-1 text-[11px]">{answer.questionId}: <b>{String(answer.value)}</b></span>)}</div>
                  </div>
                )}
                {template.definition.evidenceMode === "manual" ? (
                  <>
                    <button type="button" aria-expanded={isOpen} onClick={() => setOpenTemplate(isOpen ? null : key)} className="mt-4 inline-flex items-center gap-2 text-xs font-semibold text-primary hover:underline" data-testid={`button-record-${template.versionId}`}>
                      {isOpen ? "Close response form" : template.myResponse ? "Revise your response" : "Record an observation"} <ArrowRight size={13} />
                    </button>
                    {isOpen && <ResponseEditor key={key} occurrence={occurrence} scorecard={template} ministry={ministry} />}
                  </>
                ) : (
                  <p className="mt-4 text-xs text-muted-foreground">Aggregate sheet evidence is imported and maintained by administrators.</p>
                )}
              </section>
            );
          })}
        </div>
      )}
    </article>
  );
}

export default function ScorecardHistory({ ministry }: { ministry: string }) {
  const query = useGetScorecards(ministry);
  const [selectedVersion, setSelectedVersion] = useState("all");
  const trends = useMemo(() => query.data?.trends.filter((trend) => selectedVersion === "all" || trend.versionId === selectedVersion) ?? [], [query.data?.trends, selectedVersion]);
  const historicalByDate = useMemo(() => {
    const groups = new Map<string, NonNullable<typeof query.data>["historical"]>();
    for (const entry of query.data?.historical ?? []) {
      if (selectedVersion !== "all" && entry.versionId !== selectedVersion) continue;
      const current = groups.get(entry.serviceDate) ?? [];
      current.push(entry);
      groups.set(entry.serviceDate, current);
    }
    return [...groups.entries()].sort(([a], [b]) => b.localeCompare(a));
  }, [query.data?.historical, selectedVersion]);
  if (query.isLoading) return <section className="scorecard-shell mt-8 space-y-4"><Skeleton className="h-28 w-full" /><Skeleton className="h-56 w-full" /></section>;
  if (query.isError) return <section className="scorecard-panel mt-8 p-6" role="alert"><div className="flex items-center gap-3"><AlertCircle className="text-destructive" /><div><h2 className="font-semibold">Scorecards could not be loaded</h2><p className="text-sm text-muted-foreground">The service history is unchanged. Retry to fetch the latest evidence.</p></div></div><button className="scorecard-button mt-4" onClick={() => query.refetch()}>Retry</button></section>;
  const workspace = query.data;
  if (!workspace) return null;
  const versions = Array.from(new Map(workspace.trends.map((trend) => [trend.versionId, trend])).values());
  return (
    <section className="scorecard-shell mt-10 space-y-6" aria-labelledby="scorecard-history-heading" data-testid="section-scorecard-history">
      <header className="np-rise mb-0 flex flex-col gap-4 border-b pb-6 md:flex-row md:items-end md:justify-between">
        <div>
          <p className="scorecard-kicker">Observation record</p>
          <h2 id="scorecard-history-heading" className="mt-2 font-display text-[28px] font-semibold leading-tight tracking-[-0.02em] sm:text-[32px]">Service scorecards</h2>
          <p className="mt-2 max-w-2xl text-[15px] leading-relaxed text-muted-foreground">Evidence by dated service. Results stay attached to the exact published version that was in effect.</p>
        </div>
        <p className="inline-flex items-center gap-2 text-[11.5px] text-muted-foreground"><Activity size={14} /> As of {new Date(workspace.asOf).toLocaleString()}</p>
      </header>

      {historicalByDate.length > 0 && (
        <section className="scorecard-panel overflow-hidden" aria-labelledby="weekly-survey-history-heading">
          <div className="border-b border-border p-5 sm:p-6">
            <p className="scorecard-kicker">Historical survey · audience groups stay separate</p>
            <h3 id="weekly-survey-history-heading" className="mt-1 font-display text-lg font-bold">Weekly Sunday evaluation</h3>
            <p className="mt-2 max-w-3xl text-sm text-muted-foreground">
              Each Sunday keeps service groups separate. Admins can expand response-level ratings and comments; other viewers see aggregate scores only. Missing ratings stay unreported, not zero.
            </p>
          </div>
          <div className="space-y-3 bg-muted/20 p-4 sm:p-5">
            {historicalByDate.map(([serviceDate, entries]) => (
              <WeeklyHistorySunday key={serviceDate} ministry={ministry} serviceDate={serviceDate} entries={entries} />
            ))}
          </div>
        </section>
      )}

      <section className="scorecard-panel p-5 sm:p-6" aria-labelledby="trend-heading">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div><p className="scorecard-kicker">History · no cross-version blending</p><h3 id="trend-heading" className="mt-1 font-display text-lg font-bold">Observed trends</h3></div>
          <label className="text-xs font-semibold">Exact version
            <select className="scorecard-input mt-1 min-w-52" value={selectedVersion} onChange={(event) => setSelectedVersion(event.target.value)} aria-label="Filter trends by exact version">
              <option value="all">All version series</option>
              {versions.map((version) => <option key={version.versionId} value={version.versionId}>{version.templateName} · v{version.version}</option>)}
            </select>
          </label>
        </div>
        {trends.length === 0 ? (
          <div className="mt-5 flex items-center gap-3 rounded-lg border border-dashed border-border p-5 text-sm text-muted-foreground"><ClipboardList size={18} />No trend points are available yet. Missing data is not represented as zero.</div>
        ) : (
          <div className="mt-5 grid gap-3 lg:grid-cols-2">
            {trends.map((trend) => (
              <article key={`${trend.versionId}-${trend.questionId}`} className="rounded-lg border border-border/80 bg-background/60 p-4">
                <div className="flex items-start justify-between gap-3"><div><p className="text-sm font-bold">{trend.prompt}</p><p className="mt-1 font-mono text-[10px] text-muted-foreground">{trend.templateName} · v{trend.version} · {trend.versionId}</p></div><span className="scorecard-kicker">{trend.points.length} services</span></div>
                <div className="mt-4 flex min-h-[78px] items-end gap-2 overflow-x-auto border-b border-border/70 pb-2">
                  {trend.points.map((point) => {
                    const present = point.average !== null;
                    return <div key={point.occurrenceId} className="flex min-w-10 flex-col items-center gap-1" title={`${point.serviceDate} · ${point.quality} · ${point.average === null ? "no average" : `average ${point.average}`}`}>
                      <span className="font-mono text-[10px]">{point.average === null ? "—" : point.average.toFixed(1)}</span>
                      <div className="w-5 rounded-t bg-primary/80" style={{ height: present ? `${Math.max(8, Math.min(44, point.average! * 0.44))}px` : "3px", opacity: present ? 1 : 0.22 }} />
                      <span className="text-[9px] text-muted-foreground">{shortDate(point.serviceDate)}</span>
                    </div>;
                  })}
                </div>
                <p className="mt-2 text-[10px] text-muted-foreground">Each point includes response count and evidence quality; blank values indicate no reportable average.</p>
              </article>
            ))}
          </div>
        )}
      </section>

      <div className="flex items-center gap-2"><span className="scorecard-kicker">Dated service occurrences</span><span className="h-px flex-1 bg-border" /></div>
      {workspace.occurrences.length === 0 ? (
        <div className="scorecard-panel border-dashed p-9 text-center"><CalendarDays className="mx-auto text-muted-foreground" size={22} /><h3 className="mt-3 font-display font-bold">No service history yet</h3><p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">When a dated occurrence has a published scorecard version, its evidence and response form will appear here.</p></div>
      ) : <div className="space-y-4">{workspace.occurrences.map((occurrence) => <OccurrenceCard key={occurrence.id} occurrence={occurrence} ministry={ministry} />)}</div>}
    </section>
  );
}
