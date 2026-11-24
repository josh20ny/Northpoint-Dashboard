import { useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@workspace/replit-auth-web";
import {
  getGetMetricHealthRulesQueryKey,
  useCreateMetricHealthRule,
  useCreateMetricHealthRuleDraft,
  useGetMetricHealthRules,
  usePreviewMetricHealthRule,
  usePublishMetricHealthRule,
  useUpdateMetricHealthRule,
  type MetricHealthRuleInput,
  type MetricHealthRuleRecord,
} from "@workspace/api-client-react";
import { Panel, QueryError, formatDate } from "@/components/kit";
import { EmptyRecord, FormError, SelectField } from "@/components/admin-controls";
import { csrfRequest } from "@/lib/attendance";
import { formatMetricValue } from "@/lib/ministry-data";

const MINISTRIES = [
  ["giving", "Giving"],
  ["connection", "Connection"],
  ["waumba-land", "Waumba Land"],
  ["upstreet", "UpStreet"],
  ["transit", "Transit"],
  ["insideout", "InsideOut"],
  ["service-programming", "Service Programming"],
] as const;
const MEASURES: Record<string, Array<[string, string]>> = {
  giving: [
    ["giving_total", "General Giving"],
    ["giving_units", "Giving units"],
    ["recurring_schedules", "Active recurring schedules"],
  ],
  connection: [
    ["group_participants", "Distinct group participants"],
    ["group_count", "Active group count"],
    ["group_attendance", "Reported group attendance"],
    ["group_memberships", "Group memberships"],
    ["group_leaders", "Group leaders"],
    ["coaches", "Group coaches"],
    ["guest_services_volunteers", "Guest Services volunteers"],
    ["total_volunteers", "Volunteer total"],
    ["scheduled", "Scheduled assignments"],
    ["accepted", "Accepted assignments"],
  ],
  "waumba-land": [
    ["attendance", "Weekly participants"],
    ["first_known", "First-time check-ins"],
    ["scheduled", "Scheduled assignments"],
    ["accepted", "Accepted assignments"],
  ],
  upstreet: [
    ["attendance", "Weekly participants"],
    ["first_known", "First-time check-ins"],
    ["scheduled", "Scheduled assignments"],
    ["accepted", "Accepted assignments"],
  ],
  transit: [
    ["attendance", "Weekly participants"],
    ["first_known", "First-time check-ins"],
    ["scheduled", "Scheduled assignments"],
    ["accepted", "Accepted assignments"],
  ],
  insideout: [
    ["attendance", "Weekly participants"],
    ["first_known", "First-time check-ins"],
    ["scheduled", "Scheduled assignments"],
    ["accepted", "Accepted assignments"],
  ],
  "service-programming": [
    ["adult_in_person_attendance", "Adult in-person attendance"],
    ["scheduled", "Scheduled assignments"],
    ["accepted", "Accepted assignments"],
  ],
};
const SCOPES = [
  ["all", "Sunday total / all"],
  ["service-1", "First service"],
  ["service-2", "Second service"],
  ["service-3", "Third service"],
  ["guest-services", "Guest Services"],
  ["safety-team", "Safety"],
  ["kids-checkin", "Kids' Check-In"],
  ["rally", "Rally"],
  ["large-group", "Large group"],
  ["small-group", "Small group"],
] as const;
const MINISTRY_SCOPES: Record<string, Array<[string, string]>> = {
  giving: [["all", "All giving"]],
  "service-programming": [["all", "All services"]],
};
const UNIT_LABELS: Record<string, string> = {
  giving_total: "USD minor units (100 = $1.00)",
  giving_units: "giving units",
  recurring_schedules: "active schedules",
  group_participants: "people",
  group_count: "groups",
  group_attendance: "group attendances",
  group_memberships: "memberships",
  group_leaders: "leader memberships",
  coaches: "coaches",
  guest_services_volunteers: "people",
  total_volunteers: "people",
  attendance: "weekly unique participants",
  first_known: "people",
  scheduled: "volunteers",
  accepted: "volunteers",
  adult_in_person_attendance: "adult service attendances",
};
const STATUS_LABELS: Record<string, string> = {
  healthy: "Healthy",
  watch: "Watch",
  at_risk: "At risk",
  insufficient_data: "Insufficient",
  missing: "Missing",
  partial: "Partial",
  stale: "Stale",
};

type FormState = {
  ministry: string;
  measure: string;
  scope: string;
  direction: "higher" | "lower" | "target" | "";
  referenceMode: "previous_week" | "target" | "";
  targetValue: string;
  greenThreshold: string;
  yellowThreshold: string;
  minimumEvidence: string;
};
const emptyForm = (): FormState => ({
  ministry: "",
  measure: "",
  scope: "",
  direction: "",
  referenceMode: "",
  targetValue: "",
  greenThreshold: "",
  yellowThreshold: "",
  minimumEvidence: "",
});
const toForm = (rule: MetricHealthRuleRecord): FormState => ({
  ministry: rule.ministry,
  measure: rule.measure,
  scope: rule.scope,
  direction: rule.direction,
  referenceMode: rule.referenceMode,
  targetValue: rule.targetValue === null ? "" : String(rule.targetValue),
  greenThreshold: String(rule.greenThreshold),
  yellowThreshold: String(rule.yellowThreshold),
  minimumEvidence: String(rule.minimumEvidence),
});
const asInput = (form: FormState): MetricHealthRuleInput | null => {
  if (
    !form.ministry ||
    !form.measure ||
    !form.scope ||
    !form.direction ||
    !form.referenceMode ||
    form.greenThreshold.trim() === "" ||
    form.yellowThreshold.trim() === "" ||
    form.minimumEvidence.trim() === "" ||
    (form.referenceMode === "target" && form.targetValue.trim() === "")
  )
    return null;
  const greenThreshold = Number(form.greenThreshold);
  const yellowThreshold = Number(form.yellowThreshold);
  const minimumEvidence = Number(form.minimumEvidence);
  const targetValue = form.targetValue.trim() === "" ? null : Number(form.targetValue);
  if (
    !Number.isFinite(greenThreshold) ||
    !Number.isFinite(yellowThreshold) ||
    !Number.isInteger(minimumEvidence) ||
    minimumEvidence < 0 ||
    (targetValue !== null && !Number.isFinite(targetValue))
  )
    return null;
  return {
    ministry: form.ministry,
    measure: form.measure,
    scope: form.scope,
    direction: form.direction as MetricHealthRuleInput["direction"],
    referenceMode: form.referenceMode as MetricHealthRuleInput["referenceMode"],
    targetValue,
    greenThreshold,
    yellowThreshold,
    minimumEvidence,
  };
};
const asCsrf = (token: string | null) => csrfRequest(token);

function RuleEditor({
  form,
  setForm,
  savedDraft,
  onCreate,
  onSave,
  onPreview,
  onPublish,
  creating,
  saving,
  previewing,
  publishing,
  errors,
  preview,
  publishDate,
  onPublishDate,
  publishNote,
  onPublishNote,
  publishReady,
  formError,
}: {
  form: FormState;
  setForm: (value: FormState) => void;
  savedDraft: MetricHealthRuleRecord | null;
  onCreate: () => void;
  onSave: () => void;
  onPreview: (weeks: 12 | 52) => void;
  onPublish: () => void;
  creating: boolean;
  saving: boolean;
  previewing: boolean;
  publishing: boolean;
  errors: unknown[];
  preview: ReturnType<typeof usePreviewMetricHealthRule>["data"];
  publishDate: string;
  onPublishDate: (value: string) => void;
  publishNote: string;
  onPublishNote: (value: string) => void;
  publishReady: boolean;
  formError: string;
}) {
  const options = useMemo(() => MEASURES[form.ministry] ?? [], [form.ministry]);
  const update = (key: keyof FormState, value: string) => {
    if (key === "direction") {
      setForm({
        ...form,
        direction: value as FormState["direction"],
        referenceMode: value === "target" ? "target" : "previous_week",
        targetValue: value === "target" ? form.targetValue : "",
      });
      return;
    }
    setForm({
      ...form,
      [key]: value,
      ...(key === "ministry"
        ? {
            measure: MEASURES[value]?.[0]?.[0] ?? "",
            scope: MINISTRY_SCOPES[value]?.[0]?.[0] ?? "all",
          }
        : {}),
    });
  };
  const isDraft = savedDraft?.status === "draft";
  const isDirty =
    !!savedDraft && JSON.stringify(asInput(form)) !== JSON.stringify(asInput(toForm(savedDraft)));
  return (
    <div className="mt-4 rounded-lg border bg-muted/20 p-4">
      <h3 className="text-[13px] font-semibold">
        {isDraft ? `Edit draft · v${savedDraft.version}` : "New health rule"}
      </h3>
      <p className="mt-1 text-[11.5px] leading-relaxed text-muted-foreground">
        These settings apply only to existing server-calculated aggregates. Enter approved
        thresholds; no example values are prefilled. “Target” thresholds are maximum distances from
        the target value.
      </p>
      <p className="mt-1 text-[11px] text-muted-foreground">
        Threshold and target units:{" "}
        {UNIT_LABELS[form.measure] ?? "the selected measure’s source unit"}. Minimum evidence is
        compared with the source denominator.
      </p>
      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <SelectField
          name="health-ministry"
          label="Ministry"
          value={form.ministry}
          onChange={(value) => update("ministry", value)}
        >
          {MINISTRIES.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </SelectField>
        <SelectField
          name="health-measure"
          label="Existing measure"
          value={form.measure}
          onChange={(value) => update("measure", value)}
        >
          {options.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </SelectField>
        <SelectField
          name="health-scope"
          label="Scope"
          value={form.scope}
          onChange={(value) => update("scope", value)}
        >
          {(MINISTRY_SCOPES[form.ministry] ?? SCOPES).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </SelectField>
        <SelectField
          name="health-direction"
          label="Direction"
          value={form.direction}
          onChange={(value) => update("direction", value)}
        >
          <option value="higher">Higher is better</option>
          <option value="lower">Lower is better</option>
          <option value="target">Closer to target is better</option>
        </SelectField>
        <SelectField
          name="health-reference"
          label="Reference"
          value={form.referenceMode}
          onChange={(value) => update("referenceMode", value)}
        >
          {form.direction === "target" ? (
            <option value="target">Target value</option>
          ) : (
            <option value="previous_week">Previous week</option>
          )}
        </SelectField>
        {form.referenceMode === "target" && (
          <label className="block space-y-1.5 text-[12px] font-medium">
            Target value
            <input
              type="number"
              step="any"
              required
              value={form.targetValue}
              onChange={(event) => update("targetValue", event.target.value)}
              className="h-10 w-full rounded-md border bg-background px-3"
            />
          </label>
        )}
        <label className="block space-y-1.5 text-[12px] font-medium">
          Healthy threshold
          <input
            type="number"
            step="any"
            required
            value={form.greenThreshold}
            onChange={(event) => update("greenThreshold", event.target.value)}
            className="h-10 w-full rounded-md border bg-background px-3"
          />
          <span className="block text-[10.5px] font-normal text-muted-foreground">
            For target rules, this is the maximum healthy distance from target.
          </span>
        </label>
        <label className="block space-y-1.5 text-[12px] font-medium">
          Watch threshold
          <input
            type="number"
            step="any"
            required
            value={form.yellowThreshold}
            onChange={(event) => update("yellowThreshold", event.target.value)}
            className="h-10 w-full rounded-md border bg-background px-3"
          />
          <span className="block text-[10.5px] font-normal text-muted-foreground">
            The boundary between watch and at risk; ordering follows direction.
          </span>
        </label>
        <label className="block space-y-1.5 text-[12px] font-medium">
          Minimum evidence
          <input
            type="number"
            min="0"
            step="1"
            required
            value={form.minimumEvidence}
            onChange={(event) => update("minimumEvidence", event.target.value)}
            className="h-10 w-full rounded-md border bg-background px-3"
          />
          <span className="block text-[10.5px] font-normal text-muted-foreground">
            Enter 0 only when evidence count is not required for this rule.
          </span>
        </label>
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        {isDraft ? (
          <>
            <button
              type="button"
              disabled={saving}
              onClick={onSave}
              className="h-9 rounded-md border bg-background px-3 text-[12px] font-medium disabled:opacity-50"
            >
              {saving ? "Saving…" : "Save draft"}
            </button>
            <button
              type="button"
              disabled={previewing || saving || isDirty}
              onClick={() => onPreview(12)}
              className="h-9 rounded-md border bg-background px-3 text-[12px] disabled:opacity-50"
            >
              Preview 12 weeks
            </button>
            <button
              type="button"
              disabled={previewing || saving || isDirty}
              onClick={() => onPreview(52)}
              className="h-9 rounded-md border bg-background px-3 text-[12px] disabled:opacity-50"
            >
              Preview 52 weeks
            </button>
          </>
        ) : (
          <button
            type="button"
            disabled={creating}
            onClick={onCreate}
            className="h-9 rounded-md bg-primary px-3 text-[12px] font-semibold text-primary-foreground disabled:opacity-50"
          >
            {creating ? "Creating…" : "Create draft"}
          </button>
        )}
      </div>
      {isDraft && (
        <div className="mt-4 grid gap-3 border-t pt-4 sm:grid-cols-[1fr_1.5fr_auto] sm:items-end">
          <label className="block space-y-1.5 text-[12px] font-medium">
            Effective Sunday
            <input
              type="date"
              value={publishDate}
              onChange={(event) => onPublishDate(event.target.value)}
              className="h-10 w-full rounded-md border bg-background px-3"
            />
          </label>
          <label className="block space-y-1.5 text-[12px] font-medium">
            Publication note
            <input
              type="text"
              minLength={3}
              maxLength={1000}
              value={publishNote}
              onChange={(event) => onPublishNote(event.target.value)}
              placeholder="Why this version is changing"
              className="h-10 w-full rounded-md border bg-background px-3"
            />
          </label>
          <button
            type="button"
            disabled={publishing || !publishReady}
            onClick={onPublish}
            className="h-10 rounded-md bg-primary px-3 text-[12px] font-semibold text-primary-foreground disabled:opacity-50"
          >
            {publishing ? "Publishing…" : "Publish version"}
          </button>
        </div>
      )}
      {formError && (
        <p role="alert" className="mt-3 text-[12px] text-destructive">
          {formError}
        </p>
      )}
      {errors.map((error, index) => (
        <div className="mt-3" key={index}>
          <FormError error={error} />
        </div>
      ))}
      {preview && (
        <div
          className="mt-4 rounded-md border bg-background p-3"
          data-testid="metric-health-preview"
        >
          <p className="text-[12px] font-medium">
            {preview.weeks}-week preview · {formatDate(preview.start)} to {formatDate(preview.end)}
          </p>
          <dl className="mt-2 grid grid-cols-2 gap-2 text-[11px] sm:grid-cols-4">
            {Object.entries({
              Healthy: preview.counts.healthy,
              Watch: preview.counts.watch,
              "At risk": preview.counts.atRisk,
              Insufficient: preview.counts.insufficient,
              Missing: preview.counts.missing,
              Partial: preview.counts.partial,
              Stale: preview.counts.stale,
            }).map(([label, count]) => (
              <div key={label}>
                <dt className="text-muted-foreground">{label}</dt>
                <dd className="font-mono">{count}</dd>
              </div>
            ))}
          </dl>
          {preview.evaluations.length ? (
            <ol className="mt-3 max-h-48 divide-y overflow-auto border-t text-[11px]">
              {preview.evaluations.map((item) => (
                <li key={item.week} className="flex flex-wrap justify-between gap-2 py-2">
                  <span>{formatDate(item.week)}</span>
                  <span>
                    {formatMetricValue(item.currentValue, item.unit)} ·{" "}
                    {STATUS_LABELS[item.status] ?? item.status}
                  </span>
                  <span className="text-muted-foreground">{item.reason}</span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="mt-2 text-[11px] text-muted-foreground">
              No observations were available in this preview range.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

export function MetricHealthAdmin() {
  const { user, csrfToken } = useAuth();
  const queryClient = useQueryClient();
  const query = useGetMetricHealthRules({
    query: { enabled: user?.role === "admin", staleTime: 30000, refetchOnWindowFocus: true },
  });
  const request = asCsrf(csrfToken);
  const create = useCreateMetricHealthRule(request);
  const createDraft = useCreateMetricHealthRuleDraft(request);
  const update = useUpdateMetricHealthRule(request);
  const previewMutation = usePreviewMetricHealthRule(request);
  const publish = usePublishMetricHealthRule(request);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<FormState>(emptyForm);
  const [preview, setPreview] =
    useState<ReturnType<typeof usePreviewMetricHealthRule>["data"]>(undefined);
  const [publishDate, setPublishDate] = useState("");
  const [publishNote, setPublishNote] = useState("");
  const [formError, setFormError] = useState("");
  const rules = query.data?.rules ?? [];
  const draft = rules.find((rule) => rule.id === editingId && rule.status === "draft") ?? null;
  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: getGetMetricHealthRulesQueryKey() });
    void queryClient.invalidateQueries({
      predicate: (item) =>
        typeof item.queryKey[0] === "string" &&
        item.queryKey[0].startsWith("/api/v1/ministry-health/"),
    });
  };
  const cacheRule = (rule: MetricHealthRuleRecord) => {
    queryClient.setQueryData<NonNullable<typeof query.data>>(
      getGetMetricHealthRulesQueryKey(),
      (current) =>
        current
          ? {
              ...current,
              rules: [rule, ...current.rules.filter((item) => item.id !== rule.id)],
            }
          : current,
    );
  };
  const setCurrentDraft = (rule: MetricHealthRuleRecord) => {
    cacheRule(rule);
    setEditingId(rule.id);
    setForm(toForm(rule));
    setPreview(undefined);
    setPublishDate("");
    setPublishNote("");
    setFormError("");
  };
  const createNew = () => {
    const data = asInput(form);
    if (!data) {
      setFormError("Complete every field with a valid value before creating the draft.");
      return;
    }
    create.mutate(
      { data },
      {
        onSuccess: (rule) => {
          invalidate();
          setCurrentDraft(rule);
        },
      },
    );
  };
  const saveDraft = () => {
    if (!draft) return;
    const data = asInput(form);
    if (!data) {
      setFormError("Complete every field with a valid value before saving the draft.");
      return;
    }
    update.mutate(
      { ruleId: draft.id, data },
      {
        onSuccess: (rule) => {
          invalidate();
          setCurrentDraft(rule);
        },
      },
    );
  };
  const makePreview = (weeks: 12 | 52) => {
    if (!draft) return;
    previewMutation.mutate({ ruleId: draft.id, data: { weeks } }, { onSuccess: setPreview });
  };
  const publishDraft = () => {
    if (!draft || !preview) return;
    const effectiveFrom = publishDate;
    const note = publishNote.trim();
    if (!effectiveFrom || note.length < 3) {
      setFormError("Choose an effective Sunday and add a publication note.");
      return;
    }
    if (new Date(`${effectiveFrom}T12:00:00Z`).getUTCDay() !== 0) {
      setFormError("The effective date must be a Sunday.");
      return;
    }
    setFormError("");
    if (
      !window.confirm(
        `Publish this immutable rule version effective ${effectiveFrom}? Historical periods on or after that Sunday will be interpreted using this version; source observations will not change.`,
      )
    )
      return;
    publish.mutate(
      { ruleId: draft.id, data: { effectiveFrom, note } },
      {
        onSuccess: () => {
          setEditingId(null);
          setForm(emptyForm());
          setPreview(undefined);
          setPublishDate("");
          setPublishNote("");
          invalidate();
        },
      },
    );
  };
  const mutationErrors = [
    create.error,
    createDraft.error,
    update.error,
    previewMutation.error,
    publish.error,
  ];

  if (user?.role !== "admin") return null;
  return (
    <Panel className="p-5 sm:p-6">
      <div>
        <h2 className="font-display text-[17px] font-semibold">Health rules</h2>
        <p className="mt-1 text-[12px] leading-relaxed text-muted-foreground">
          Configure explicit, versioned thresholds for existing aggregate measures. Preview 12 or 52
          weeks before publishing. Effective-date changes replay the selected observations without
          changing ministry values or source history. Giving donor signals and person-linked data
          are excluded.
        </p>
      </div>
      {query.isError && !query.data ? (
        <div className="mt-4">
          <QueryError
            title="Health rules unavailable"
            error={query.error}
            onRetry={() => void query.refetch()}
          />
        </div>
      ) : !query.data ? (
        <p className="mt-4 text-[12px] text-muted-foreground">Loading health rules…</p>
      ) : rules.length === 0 ? (
        <EmptyRecord>
          No health rules have been created. No health scores are shown until an Admin publishes a
          rule.
        </EmptyRecord>
      ) : (
        <div className="mt-4 divide-y border-y">
          {rules.map((rule) => (
            <article
              key={rule.id}
              className="flex flex-wrap items-center justify-between gap-3 py-3"
              data-testid={`row-health-rule-${rule.id}`}
            >
              <div>
                <p className="text-[12.5px] font-medium">
                  {MINISTRIES.find(([slug]) => slug === rule.ministry)?.[1] ?? rule.ministry} ·{" "}
                  {MEASURES[rule.ministry]?.find(([measure]) => measure === rule.measure)?.[1] ??
                    rule.measure}{" "}
                  · {rule.scope}
                </p>
                <p className="mt-0.5 text-[11px] text-muted-foreground">
                  Version {rule.version} ·{" "}
                  {rule.status === "draft"
                    ? "Draft"
                    : `Effective ${rule.effectiveFrom ? formatDate(rule.effectiveFrom) : "date unavailable"}`}
                  {rule.publishNote ? ` · ${rule.publishNote}` : ""}
                </p>
              </div>
              {rule.status === "draft" ? (
                <button
                  type="button"
                  onClick={() => setCurrentDraft(rule)}
                  className="h-8 rounded-md border px-2.5 text-[11px]"
                >
                  Edit draft
                </button>
              ) : (
                <button
                  type="button"
                  disabled={createDraft.isPending}
                  onClick={() =>
                    createDraft.mutate(
                      { ruleId: rule.id },
                      {
                        onSuccess: (next) => {
                          invalidate();
                          setCurrentDraft(next);
                        },
                      },
                    )
                  }
                  className="h-8 rounded-md border px-2.5 text-[11px] disabled:opacity-50"
                >
                  {createDraft.isPending ? "Creating…" : "New version"}
                </button>
              )}
            </article>
          ))}
        </div>
      )}
      {query.isRefetchError && query.data && (
        <p role="alert" className="mt-3 text-[12px] text-amber-800">
          Refresh failed. Showing the last loaded rules.
        </p>
      )}
      {editingId && (
        <button
          type="button"
          onClick={() => {
            setEditingId(null);
            setForm(emptyForm());
            setPreview(undefined);
            setPublishDate("");
            setPublishNote("");
            setFormError("");
          }}
          className="mt-3 h-8 rounded-md border px-2.5 text-[11px]"
        >
          Start another rule
        </button>
      )}
      <RuleEditor
        key={editingId ?? "new-rule"}
        form={form}
        setForm={(value) => {
          setForm(value);
          setPreview(undefined);
          setFormError("");
        }}
        savedDraft={draft}
        onCreate={createNew}
        onSave={saveDraft}
        onPreview={makePreview}
        onPublish={publishDraft}
        creating={create.isPending}
        saving={update.isPending}
        previewing={previewMutation.isPending}
        publishing={publish.isPending}
        errors={mutationErrors}
        preview={preview}
        publishDate={publishDate}
        onPublishDate={(value) => {
          setPublishDate(value);
          setFormError("");
        }}
        publishNote={publishNote}
        onPublishNote={(value) => {
          setPublishNote(value);
          setFormError("");
        }}
        publishReady={!!preview && !!publishDate && publishNote.trim().length >= 3}
        formError={formError}
      />
    </Panel>
  );
}
