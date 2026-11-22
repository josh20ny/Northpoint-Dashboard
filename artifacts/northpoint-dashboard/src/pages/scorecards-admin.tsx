import { useMemo, useState } from "react";
import Papa from "papaparse";
import { useQueryClient } from "@tanstack/react-query";
import { AlertCircle, ArrowDownToLine, BookOpenCheck, Check, Clock3, FileSpreadsheet, FileText, History, Plus, Save, ShieldAlert, Upload } from "lucide-react";
import {
  getGetAdminScorecardsQueryKey, getGetScorecardsQueryKey,
  useCreateScorecardDraft, useCreateScorecardTemplate, useGetAdminScorecards, useGetScorecards,
  useImportScorecardSheet, usePublishScorecardVersion, useUpdateScorecardVersion,
} from "@workspace/api-client-react";
import type { ScorecardDefinition, ScorecardSheetImportInput, ScorecardTemplate, ScorecardTemplateVersion } from "@workspace/api-client-react";
import { useAuth } from "@workspace/replit-auth-web";
import { Skeleton } from "@/components/ui/skeleton";
import { usePageTitle } from "@/components/kit";
import { ScorecardWeeklyImport } from "@/components/scorecard-weekly-import";
import { csrfRequest } from "@/lib/attendance";

const EMPTY_DEFINITION: ScorecardDefinition = {
  evidenceMode: "manual",
  sections: [{ id: "service_observation", title: "Service observation", questions: [{
    id: "observation", prompt: "What did you observe?", responseType: "text", required: true,
    missingPolicy: "require_complete", weight: null, minimum: null, maximum: null, choices: [],
  }] }],
};
type AdminTab = "versions" | "legacy" | "audit" | "sources" | "import";
type CsvRow = { questionId?: string; value?: string; count?: string };
type ParsedImport = { input: ScorecardSheetImportInput; rows: number } | null;

function formatDate(value: string) {
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? value : parsed.toLocaleString();
}
function blankVersion(template: ScorecardTemplate): ScorecardTemplateVersion | undefined {
  return template.versions.find((version) => version.status === "draft");
}
function SkeletonAdmin() {
  return <div className="scorecard-shell space-y-5"><Skeleton className="h-28 w-full" /><Skeleton className="h-72 w-full" /><Skeleton className="h-52 w-full" /></div>;
}

export default function ScorecardsAdmin() {
  usePageTitle("Scorecard administration");
  const { user, enabled, isLoading: authLoading, csrfToken } = useAuth();
  const queryClient = useQueryClient();
  const adminQuery = useGetAdminScorecards({ query: { enabled: user?.role === "admin" } });
  const csrf = csrfRequest(csrfToken);
  const createTemplate = useCreateScorecardTemplate(csrf);
  const createDraft = useCreateScorecardDraft(csrf);
  const updateVersion = useUpdateScorecardVersion(csrf);
  const publishVersion = usePublishScorecardVersion(csrf);
  const importSheet = useImportScorecardSheet(csrf);

  const [tab, setTab] = useState<AdminTab>("versions");
  const [templateId, setTemplateId] = useState("");
  const [versionId, setVersionId] = useState("");
  const [ministry, setMinistry] = useState("");
  const [templateName, setTemplateName] = useState("");
  const [definitionText, setDefinitionText] = useState(JSON.stringify(EMPTY_DEFINITION, null, 2));
  const [editorError, setEditorError] = useState("");
  const [effectiveFrom, setEffectiveFrom] = useState("");
  const [publishNote, setPublishNote] = useState("");
  const [filename, setFilename] = useState("");
  const [sourceHash, setSourceHash] = useState("");
  const [responseCount, setResponseCount] = useState("");
  const [occurrenceId, setOccurrenceId] = useState("");
  const [replaceSourceId, setReplaceSourceId] = useState("");
  const [parsedImport, setParsedImport] = useState<ParsedImport>(null);
  const [importError, setImportError] = useState("");
  const [notice, setNotice] = useState("");

  const templates = adminQuery.data?.templates ?? [];
  const activeTemplate = templateId ? templates.find((template) => template.id === templateId) : undefined;
  const activeVersion = activeTemplate?.versions.find((version) => version.id === versionId) ?? activeTemplate?.versions.find((version) => version.status === "draft") ?? activeTemplate?.versions[0];
  const ministryScorecards = useGetScorecards(activeTemplate?.ministry ?? "", {
    query: { enabled: tab === "import" && !!activeTemplate?.ministry, queryKey: getGetScorecardsQueryKey(activeTemplate?.ministry ?? "") },
  });
  const occurrences = useMemo(() => ministryScorecards.data?.occurrences ?? [], [ministryScorecards.data?.occurrences]);
  const replaceableSources = (adminQuery.data?.recentSources ?? []).filter((source) =>
    source.sourceKind === "sheet" &&
    !!activeVersion &&
    activeVersion.definition.evidenceMode === "sheet" &&
    source.templateVersionId === activeVersion.id &&
    source.occurrenceId === occurrenceId,
  );
  const selectedReplacement = replaceableSources.find((source) => source.id === replaceSourceId);
  const sheetVersionOptions = templates.flatMap((template) =>
    template.versions
      .filter((version) => version.definition.evidenceMode === "sheet")
      .map((version) => ({ template, version })),
  );
  const definitionResult = useMemo(() => {
    try {
      const definition = JSON.parse(definitionText) as ScorecardDefinition;
      if (!["manual", "sheet"].includes(definition.evidenceMode)) throw new Error("Choose manual forms or aggregate sheets as this version's evidence source.");
      if (!Array.isArray(definition.sections) || definition.sections.length === 0) throw new Error("Add at least one section.");
      for (const section of definition.sections) {
        if (!section.id || !section.title || !Array.isArray(section.questions) || section.questions.length === 0) throw new Error("Each section needs an ID, title, and at least one question.");
        for (const question of section.questions) if (!question.id || !question.prompt || !["scale", "choice", "text", "boolean"].includes(question.responseType)) throw new Error("Every question needs a valid ID, prompt, and response type.");
      }
      return { value: definition, error: "" };
    } catch (error) {
      return { value: null, error: error instanceof Error ? error.message : "Definition JSON is invalid." };
    }
  }, [definitionText]);

  const refresh = (ministrySlug?: string) => {
    void queryClient.invalidateQueries({ queryKey: getGetAdminScorecardsQueryKey() });
    if (ministrySlug) void queryClient.invalidateQueries({ queryKey: getGetScorecardsQueryKey(ministrySlug) });
  };
  const pickTemplate = (template: ScorecardTemplate) => {
    setTemplateId(template.id);
    setReplaceSourceId("");
    setMinistry(template.ministry);
    setTemplateName(template.name);
    const version = blankVersion(template) ?? template.versions[0];
    setVersionId(version?.id ?? "");
    setDefinitionText(JSON.stringify(version?.definition ?? EMPTY_DEFINITION, null, 2));
    setNotice("");
  };
  const parseDefinition = () => {
    if (!definitionResult.value) {
      setEditorError(definitionResult.error);
      return null;
    }
    setEditorError("");
    return definitionResult.value;
  };
  const saveDraft = () => {
    const definition = parseDefinition();
    if (!definition) return;
    setNotice("");
    if (activeVersion?.status === "draft") {
      updateVersion.mutate({ versionId: activeVersion.id, data: { definition } }, {
        onSuccess: () => { setNotice("Draft version updated."); refresh(activeTemplate?.ministry); },
        onError: () => setEditorError("Could not update this draft. Retry after checking your access."),
      });
    } else if (activeTemplate) {
      createDraft.mutate({ templateId: activeTemplate.id, data: { definition } }, {
        onSuccess: (version) => {
          setVersionId(version.id);
          setNotice(`Draft version ${version.version} created.`);
          refresh(activeTemplate.ministry);
        },
        onError: () => setEditorError("Could not create a draft version. Retry after checking your access."),
      });
    } else {
      if (!ministry.trim() || !templateName.trim()) {
        setEditorError("Enter the ministry slug and template name before creating a template.");
        return;
      }
      createTemplate.mutate({ data: { ministry: ministry.trim(), name: templateName.trim(), definition } }, {
        onSuccess: (template) => {
          setNotice("Template created with its first immutable draft version.");
          refresh(template.ministry);
          pickTemplate(template);
        },
        onError: () => setEditorError("Could not create the template. Review the ministry slug and try again."),
      });
    }
  };
  const publish = () => {
    if (!activeVersion || activeVersion.status !== "draft") return;
    if (!effectiveFrom || publishNote.trim().length < 3) {
      setEditorError("Set an effective date and a publish note of at least three characters.");
      return;
    }
    setEditorError("");
    publishVersion.mutate({ versionId: activeVersion.id, data: { effectiveFrom, publishNote: publishNote.trim() } }, {
      onSuccess: () => { setNotice("Version published with the selected effective date."); refresh(activeTemplate?.ministry); },
      onError: () => setEditorError("Publishing failed. The draft remains unchanged."),
    });
  };
  const fileChanged = async (file?: File) => {
    setParsedImport(null);
    setImportError("");
    setFilename("");
    setSourceHash("");
    if (!file) return;
    if (activeVersion?.definition.evidenceMode !== "sheet") {
      setImportError("Select a scorecard version configured for aggregate sheet evidence.");
      return;
    }
    setFilename(file.name);
    try {
      const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
      const hash = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
      setSourceHash(hash);
      Papa.parse<CsvRow>(file, {
        header: true, skipEmptyLines: false,
        complete: (result) => {
          if (result.errors.length) {
            setImportError("The CSV has parsing errors. Correct the file and try again.");
            return;
          }
          const headers = result.meta.fields ?? [];
          if (!["questionId", "value", "count"].every((field) => headers.includes(field))) {
            setImportError("CSV header must contain questionId,value,count.");
            return;
          }
          if (!activeVersion) {
            setImportError("Select a template version before choosing an import file.");
            return;
          }
          const questionMap = new Map(activeVersion.definition.sections.flatMap((section) => section.questions).map((question) => [question.id, question]));
          const grouped = new Map<string, Map<string, { value: string | number | boolean; count: number; sourceRef: string }[]>>();
          let maxResponses = 0;
          let sourceRows = 0;
          for (const [index, row] of result.data.entries()) {
            const qid = row.questionId?.trim();
            const raw = row.value?.trim();
            const rawCount = row.count?.trim();
            if (!qid && !raw && !rawCount) continue;
            sourceRows++;
            const count = Number(rawCount);
            if (!qid || raw === undefined || raw === "" || !Number.isInteger(count) || count < 1 || count > 100000) {
              setImportError(`Invalid value or count on source row ${index + 2}.`);
              return;
            }
            const question = questionMap.get(qid);
            if (!question) {
              setImportError(`Question ID “${qid}” on source row ${index + 2} is not in version ${activeVersion.version}.`);
              return;
            }
            if (question.responseType === "text") {
              setImportError(`Text answers cannot be imported as an aggregate on source row ${index + 2}.`);
              return;
            }
            let value: string | number | boolean = raw;
            if (question.responseType === "scale") {
              value = Number(raw);
              if (!Number.isFinite(value) || (question.minimum !== null && value < question.minimum) || (question.maximum !== null && value > question.maximum)) {
                setImportError(`Scale value on source row ${index + 2} is outside the selected question range.`);
                return;
              }
            } else if (question.responseType === "boolean") {
              if (raw.toLowerCase() !== "true" && raw.toLowerCase() !== "false") {
                setImportError(`Boolean value on source row ${index + 2} must be true or false.`);
                return;
              }
              value = raw.toLowerCase() === "true";
            } else if (question.responseType === "choice" && !question.choices.some((choice) => choice.value === raw)) {
              setImportError(`Choice value on source row ${index + 2} is not defined in this version.`);
              return;
            }
            const key = JSON.stringify(value);
            const questionRows = grouped.get(qid) ?? new Map();
            const list = questionRows.get(key) ?? [];
            list.push({ value, count, sourceRef: `row:${index + 2}` });
            questionRows.set(key, list);
            grouped.set(qid, questionRows);
          }
          const answers = Array.from(grouped, ([questionId, distributions]) => ({
            questionId,
            distribution: Array.from(distributions.values()).flat(),
          }));
          for (const [, distributions] of grouped) maxResponses = Math.max(maxResponses, Array.from(distributions.values()).flat().reduce((sum, item) => sum + item.count, 0));
          if (!answers.length) {
            setImportError("This CSV has no evidence rows.");
            return;
          }
          setResponseCount(String(maxResponses));
          setParsedImport({ rows: sourceRows, input: {
            templateVersionId: activeVersion.id, occurrenceId, sourceName: file.name, sourceHash: hash,
            responseCount: maxResponses, answers,
          } });
        },
        error: () => setImportError("The CSV could not be read."),
      });
    } catch {
      setImportError("Could not calculate the file SHA-256 in this browser.");
    }
  };
  const submitImport = () => {
   if (!parsedImport || !occurrenceId || !responseCount || Number(responseCount) < 1 || activeVersion?.definition.evidenceMode !== "sheet") {
      setImportError("Choose an occurrence and confirm a positive response count.");
      return;
    }
    setImportError("");
    importSheet.mutate({ data: {
      ...parsedImport.input,
      occurrenceId,
      responseCount: Number(responseCount),
      ...(replaceSourceId ? { supersedesId: replaceSourceId } : {}),
    } }, {
      onSuccess: () => {
        setNotice(`Imported ${parsedImport.rows} evidence rows from ${filename}.`);
        setParsedImport(null);
        setFilename("");
        refresh(activeTemplate?.ministry);
      },
      onError: () => setImportError("Import was not accepted. Review the version, occurrence, and source file."),
    });
  };

  if (authLoading) return <SkeletonAdmin />;
  if (!enabled)
    return <section className="scorecard-panel p-6" role="alert"><h1 className="font-display text-xl font-bold">Administration unavailable</h1><p className="mt-2 text-sm text-muted-foreground">Invite-only sign-in is not enabled for this workspace.</p></section>;
  if (!user)
    return <section className="scorecard-panel p-6" role="status"><h1 className="font-display text-xl font-bold">Sign in to continue</h1><p className="mt-2 text-sm text-muted-foreground">Scorecard templates, imports, and audit history are restricted to administrators.</p></section>;
  if (user.role !== "admin")
    return <section className="scorecard-panel p-6" role="alert"><h1 className="font-display text-xl font-bold">Administrator access required</h1><p className="mt-2 text-sm text-muted-foreground">This page is limited to administrators.</p></section>;
  if (adminQuery.isLoading) return <SkeletonAdmin />;
  if (adminQuery.isError) return <section className="scorecard-panel p-6" role="alert"><h1 className="font-display text-xl font-bold">Administration data unavailable</h1><p className="mt-2 text-sm text-muted-foreground">Scorecard templates and audit history could not be loaded.</p><button onClick={() => adminQuery.refetch()} className="scorecard-button mt-4">Retry</button></section>;
  const tabs: { id: AdminTab; label: string; icon: typeof BookOpenCheck; count?: number }[] = [
    { id: "versions", label: "Templates & versions", icon: BookOpenCheck, count: templates.length },
    { id: "import", label: "Import evidence", icon: FileSpreadsheet },
    { id: "sources", label: "Source register", icon: FileText, count: adminQuery.data?.recentSources.length },
    { id: "legacy", label: "Legacy candidates", icon: ShieldAlert, count: adminQuery.data?.legacyCandidates.length },
    { id: "audit", label: "Audit history", icon: History, count: adminQuery.data?.auditEvents.length },
  ];
  const busy = createTemplate.isPending || createDraft.isPending || updateVersion.isPending || publishVersion.isPending;

  return (
    <main className="scorecard-shell mx-auto max-w-[1280px] space-y-6 pb-12" data-testid="page-admin-scorecards">
      <header className="relative overflow-hidden rounded-2xl bg-[hsl(28_31%_22%)] px-6 py-7 text-[hsl(38_37%_98%)] sm:px-8">
        <div className="absolute right-0 top-0 h-full w-1/3 opacity-20" style={{ backgroundImage: "linear-gradient(135deg, transparent 48%, hsl(164 31% 58%) 49%, transparent 50%)", backgroundSize: "18px 18px" }} />
        <p className="relative scorecard-kicker !text-[hsl(164_35%_76%)]">Northpoint · Administration / Phase 06</p>
        <div className="relative mt-2 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div><h1 className="font-display text-3xl font-extrabold tracking-tight">Scorecard governance</h1><p className="mt-2 max-w-2xl text-sm text-white/70">Publish dated, immutable definitions. Keep source evidence reviewable. Workbook labels remain unscored until an owner defines them.</p></div>
          <p className="shrink-0 font-mono text-[10px] text-white/60">Workspace as of {adminQuery.data?.asOf ? formatDate(adminQuery.data.asOf) : "—"}</p>
        </div>
      </header>
      {notice && <p role="status" className="flex items-center gap-2 rounded-lg border border-emerald-900/15 bg-emerald-900/5 px-4 py-3 text-sm text-emerald-900"><Check size={15} />{notice}</p>}
      <nav className="flex gap-2 overflow-x-auto border-b border-border pb-2" aria-label="Scorecard administration sections">
        {tabs.map(({ id, label, icon: Icon, count }) => <button key={id} type="button" aria-current={tab === id ? "page" : undefined} onClick={() => { setTab(id); setNotice(""); }} className={`inline-flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold ${tab === id ? "bg-foreground text-background" : "text-muted-foreground hover:bg-muted"}`} data-testid={`tab-scorecards-${id}`}><Icon size={14} />{label}{count !== undefined && <span className="font-mono opacity-70">{count}</span>}</button>)}
      </nav>

      {tab === "versions" && (
        <div className="grid gap-5 xl:grid-cols-[minmax(250px,.72fr)_minmax(0,1.5fr)]">
          <section className="scorecard-panel overflow-hidden">
            <div className="flex items-center justify-between border-b border-border px-4 py-4"><div><p className="scorecard-kicker">Catalog</p><h2 className="mt-1 font-display font-bold">Templates</h2></div><button className="scorecard-button !px-2.5" onClick={() => { setTemplateId(""); setVersionId(""); setTemplateName(""); setMinistry(""); setDefinitionText(JSON.stringify(EMPTY_DEFINITION, null, 2)); setEditorError(""); setNotice(""); }} aria-label="Create new template" data-testid="button-new-scorecard-template"><Plus size={15} />New</button></div>
            {templates.length === 0 ? <div className="p-5 text-sm text-muted-foreground">No templates yet. Start with a ministry slug and an explicit definition.</div> : <div className="divide-y divide-border/70">{templates.map((template) => <button key={template.id} onClick={() => pickTemplate(template)} className={`block w-full px-4 py-4 text-left hover:bg-muted/60 ${template.id === activeTemplate?.id ? "bg-accent/50" : ""}`} data-testid={`select-scorecard-template-${template.id}`}><span className="flex items-start justify-between gap-2"><span><span className="block text-sm font-semibold">{template.name}</span><span className="mt-1 block font-mono text-[10px] text-muted-foreground">{template.ministry} · {template.id}</span></span><span className="scorecard-status scorecard-status-muted">{template.versions.length} versions</span></span><span className="mt-2 flex flex-wrap gap-1.5">{template.versions.map((version) => <span key={version.id} className={`rounded px-1.5 py-0.5 font-mono text-[9px] ${version.status === "published" ? "bg-emerald-900/10 text-emerald-900" : "bg-muted text-muted-foreground"}`}>v{version.version} {version.status} · {version.definition.evidenceMode}</span>)}</span></button>)}</div>}
          </section>
          <div className="space-y-5">
            <section className="scorecard-panel p-5 sm:p-6">
              <div className="flex flex-wrap items-start justify-between gap-3"><div><p className="scorecard-kicker">{activeTemplate ? "Version definition" : "New template"}</p><h2 className="mt-1 font-display text-lg font-bold">{activeTemplate?.name ?? "Define a scorecard"}</h2><p className="mt-1 text-xs text-muted-foreground">{activeVersion ? `Editing ${activeVersion.status} · version ${activeVersion.version} · ${activeVersion.id}` : "A template is created with an initial draft; later changes become separate versions."}</p></div>{activeVersion && <span className={`scorecard-status ${activeVersion.status === "draft" ? "scorecard-status-muted" : ""}`}>{activeVersion.status}</span>}</div>
              <div className="mt-5 grid gap-3 sm:grid-cols-2">
                <label className="text-xs font-semibold">Ministry slug<input className="scorecard-input mt-1" value={activeTemplate?.ministry ?? ministry} onChange={(event) => setMinistry(event.target.value)} disabled={!!activeTemplate} placeholder="service-programming" data-testid="input-scorecard-ministry" /></label>
                <label className="text-xs font-semibold">Template name<input className="scorecard-input mt-1" value={activeTemplate?.name ?? templateName} onChange={(event) => setTemplateName(event.target.value)} disabled={!!activeTemplate} placeholder="Sunday service observations" data-testid="input-scorecard-name" /></label>
              </div>
              <label className="mt-4 block max-w-lg text-xs font-semibold">Evidence source
                <select
                  className="scorecard-input mt-1"
                  value={definitionResult.value?.evidenceMode ?? "manual"}
                  disabled={!definitionResult.value}
                  onChange={(event) => {
                    if (!definitionResult.value) return;
                    setDefinitionText(JSON.stringify({
                      ...definitionResult.value,
                      evidenceMode: event.target.value as "manual" | "sheet",
                    }, null, 2));
                  }}
                  data-testid="select-scorecard-evidence-mode"
                >
                  <option value="manual">Manual staff form</option>
                  <option value="sheet">Aggregate sheet distribution</option>
                </select>
                <span className="mt-1 block font-normal text-muted-foreground">Each published version accepts one source type only, so staff observations and imported survey distributions are never combined.</span>
              </label>
              {activeTemplate && <label className="mt-4 block text-xs font-semibold">Select version
                <select className="scorecard-input mt-1" value={activeVersion?.id ?? ""} onChange={(event) => { const version = activeTemplate.versions.find((item) => item.id === event.target.value); if (version) { setVersionId(version.id); setDefinitionText(JSON.stringify(version.definition, null, 2)); setEditorError(""); } }} data-testid="select-scorecard-version">
                  {activeTemplate.versions.map((version) => <option key={version.id} value={version.id}>Version {version.version} · {version.status} · {version.definition.evidenceMode}{version.effectiveFrom ? ` · effective ${version.effectiveFrom}` : ""}</option>)}
                </select>
              </label>}
              <label className="mt-4 block text-xs font-semibold">Definition JSON <span className="font-normal text-muted-foreground">· sections, question types, required/missing policy, explicit weights and choices</span>
                <textarea className="scorecard-input mt-1 min-h-[300px] resize-y font-mono text-[11px] leading-5" spellCheck={false} value={definitionText} onChange={(event) => setDefinitionText(event.target.value)} aria-describedby="definition-hint" data-testid="textarea-scorecard-definition" />
              </label>
              <p id="definition-hint" className="mt-2 text-[11px] text-muted-foreground">Only the exact definition is saved. Unassigned weights and choice score values remain null; no labels are automatically interpreted.</p>
              {(editorError || definitionResult.error) && <p role="alert" className="mt-3 flex items-start gap-2 text-xs text-destructive"><AlertCircle size={14} className="mt-0.5 shrink-0" />{editorError || definitionResult.error}</p>}
              <div className="mt-4 flex flex-wrap gap-2">
                <button className="scorecard-button scorecard-button-primary" onClick={saveDraft} disabled={busy || !definitionResult.value} data-testid="button-save-scorecard-draft"><Save size={14} />{busy ? "Saving…" : activeVersion?.status === "draft" ? "Save draft" : activeTemplate ? "Create next draft" : "Create template & draft"}</button>
                {activeVersion?.status === "draft" && <button className="scorecard-button" onClick={() => { setEditorError(""); document.getElementById("publish-effective-from")?.focus(); }}><ArrowDownToLine size={14} />Review publish details</button>}
              </div>
            </section>
            {activeVersion && (
              <section className="scorecard-panel p-5">
                <div className="flex items-center gap-2"><Clock3 size={16} className="text-primary" /><div><p className="scorecard-kicker">Effective-dated publication</p><h3 className="mt-1 font-display font-bold">Preview & publish</h3></div></div>
                <div className="mt-4 rounded-lg bg-muted/60 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-sm font-semibold">{activeTemplate?.name} · version {activeVersion.version}</p><span className={`scorecard-status ${activeVersion.status === "published" ? "" : "scorecard-status-muted"}`}>{activeVersion.status}</span></div>
                  <p className="mt-1 font-mono text-[10px] text-muted-foreground">Version ID {activeVersion.id} · {activeVersion.definition.evidenceMode} evidence · {activeVersion.definition.sections.length} sections · {activeVersion.definition.sections.reduce((sum, section) => sum + section.questions.length, 0)} questions</p>
                  {activeVersion.publishNote && <p className="mt-2 text-xs text-muted-foreground">Publish note: {activeVersion.publishNote}</p>}
                  <details className="mt-3"><summary className="cursor-pointer text-xs font-semibold">Inspect this exact version definition</summary><pre className="mt-2 max-h-64 overflow-auto rounded bg-background p-3 text-[10px]">{JSON.stringify(activeVersion.definition, null, 2)}</pre></details>
                </div>
                {activeVersion.status === "draft" ? (
                  <div className="mt-4 grid gap-3 sm:grid-cols-2">
                    <label className="text-xs font-semibold">Effective from<input id="publish-effective-from" type="date" className="scorecard-input mt-1" value={effectiveFrom} onChange={(event) => setEffectiveFrom(event.target.value)} data-testid="input-scorecard-effective-date" /></label>
                    <label className="text-xs font-semibold">Publish note<input className="scorecard-input mt-1" value={publishNote} onChange={(event) => setPublishNote(event.target.value)} placeholder="Why this definition is changing" data-testid="input-scorecard-publish-note" /></label>
                    <button className="scorecard-button scorecard-button-primary sm:col-span-2 sm:justify-self-start" onClick={publish} disabled={publishVersion.isPending} data-testid="button-publish-scorecard-version"><Check size={14} />{publishVersion.isPending ? "Publishing…" : "Publish version"}</button>
                  </div>
                ) : <p className="mt-3 text-xs text-muted-foreground">Published definitions are immutable. Create a new draft to make a change.</p>}
              </section>
            )}
          </div>
        </div>
      )}

      {tab === "legacy" && <section className="scorecard-panel overflow-hidden"><div className="border-b border-border p-5"><p className="scorecard-kicker">Source review queue</p><h2 className="mt-1 font-display text-xl font-bold">Legacy source candidates</h2><p className="mt-1 text-sm text-muted-foreground">These labels have no scorecard mapping. No automatic conversion or score is applied.</p></div>
        {!adminQuery.data?.legacyCandidates.length ? <p className="p-6 text-sm text-muted-foreground">No legacy candidates are currently listed.</p> : <div className="divide-y divide-border/70">{adminQuery.data.legacyCandidates.map((candidate, index) => <article key={`${candidate.source}-${candidate.sheet}-${index}`} className="grid gap-4 p-5 md:grid-cols-[minmax(0,1fr)_auto]"><div><div className="flex flex-wrap items-center gap-2"><h3 className="font-semibold">{candidate.sheet}</h3><span className="scorecard-status scorecard-status-muted"><ShieldAlert size={12} />Needs owner review</span></div><p className="mt-1 font-mono text-[10px] text-muted-foreground">Source: {candidate.source}</p><p className="mt-2 text-sm text-muted-foreground">{candidate.note}</p><div className="mt-3 flex flex-wrap gap-2">{candidate.fields.map((field) => <span key={field} className="rounded-md border border-border bg-muted/50 px-2 py-1 font-mono text-[11px]">{field}</span>)}</div></div><p className="max-w-48 text-xs text-muted-foreground">Owner interpretation is required before a template can be defined.</p></article>)}</div>}
      </section>}

      {tab === "audit" && <section className="scorecard-panel overflow-hidden"><div className="border-b border-border p-5"><p className="scorecard-kicker">Governance trail</p><h2 className="mt-1 font-display text-xl font-bold">Audit history</h2><p className="mt-1 text-sm text-muted-foreground">Actor, action, outcome, and target are taken directly from the administration record.</p></div>
        {!adminQuery.data?.auditEvents.length ? <p className="p-6 text-sm text-muted-foreground">No audit events are available yet.</p> : <div className="divide-y divide-border/70">{adminQuery.data.auditEvents.map((event) => <article key={event.id} className="grid gap-2 px-5 py-4 sm:grid-cols-[150px_minmax(0,1fr)_160px] sm:items-center"><p className="font-mono text-[10px] text-muted-foreground">{formatDate(event.createdAt)}</p><div><p className="text-sm font-semibold">{event.action}</p><p className="mt-0.5 text-xs text-muted-foreground">Actor {event.actor} · outcome {event.outcome}{event.targetId ? ` · target ${event.targetId}` : ""}</p></div><p className="font-mono text-[10px] text-muted-foreground">{event.id}</p></article>)}</div>}
      </section>}

      {tab === "sources" && <section className="scorecard-panel overflow-hidden">
        <div className="border-b border-border p-5"><p className="scorecard-kicker">Evidence provenance</p><h2 className="mt-1 font-display text-xl font-bold">Recent source records</h2><p className="mt-1 text-sm text-muted-foreground">Each file remains an aggregate evidence submission. Row references are preserved as provenance, not expanded into individual survey responses.</p></div>
        {!adminQuery.data?.recentSources.length ? <div className="p-6 text-sm text-muted-foreground">No source submissions are available yet.</div> : <div className="divide-y divide-border/70">{adminQuery.data.recentSources.map((source) => <article key={source.id} className="grid gap-4 p-5 xl:grid-cols-[minmax(0,1fr)_minmax(260px,.8fr)]" data-testid={`source-record-${source.id}`}>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2"><h3 className="text-sm font-semibold">{source.sourceName ?? "Manual response"}</h3><span className={`scorecard-status ${source.sourceKind !== "manual" ? "" : "scorecard-status-muted"}`}>{source.sourceKind === "weekly_history" ? "Weekly history" : source.sourceKind === "sheet" ? "Sheet aggregate" : "Manual"}</span><span className="font-mono text-[10px] text-muted-foreground">{source.responseCount} response{source.responseCount === 1 ? "" : "s"}</span></div>
            <p className="mt-1 font-mono text-[10px] text-muted-foreground">Template version {source.templateVersionId} · {source.serviceDate ? `${source.serviceDate} · ${source.audienceGroup?.replaceAll("_", " ") ?? "audience"}` : `occurrence ${source.occurrenceId}`} · record {source.id}</p>
            {source.sourceHash && <p className="mt-2 break-all font-mono text-[10px] text-muted-foreground">SHA-256 · {source.sourceHash}</p>}
            <p className="mt-2 text-[11px] text-muted-foreground">Submitted by {source.submittedBy} · {formatDate(source.createdAt)}</p>
          </div>
          <div><p className="scorecard-kicker">Source row references · {source.sourceRefs.length}</p>{source.sourceRefs.length ? <div className="mt-2 flex max-h-20 flex-wrap gap-1 overflow-auto">{source.sourceRefs.map((ref, index) => <span key={`${ref}-${index}`} className="rounded bg-muted px-2 py-1 font-mono text-[9px]">{ref}</span>)}</div> : <p className="mt-2 text-xs text-muted-foreground">No row references recorded.</p>}</div>
        </article>)}</div>}
      </section>}

      {tab === "import" && <>
        <ScorecardWeeklyImport templates={templates} onImported={() => refresh("service-programming")} />
        <section className="scorecard-panel p-5 sm:p-6">
        <div className="flex items-center gap-3"><div className="flex h-10 w-10 items-center justify-center rounded-lg bg-accent text-accent-foreground"><FileSpreadsheet size={18} /></div><div><p className="scorecard-kicker">Normalized workbook evidence</p><h2 className="font-display text-lg font-bold">Import a CSV distribution</h2></div></div>
        <p className="mt-3 max-w-3xl text-sm text-muted-foreground">Required columns: <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs">questionId,value,count</code>. Bind one file to a specific template version and service occurrence. Counts remain source evidence, not an inferred health score.</p>
        <div className="mt-5 grid gap-4 lg:grid-cols-3">
          <label className="text-xs font-semibold">Template version
            <select className="scorecard-input mt-1" value={activeVersion?.definition.evidenceMode === "sheet" ? activeVersion.id : ""} onChange={(event) => {
              const match = sheetVersionOptions.find((item) => item.version.id === event.target.value);
              if (match) { pickTemplate(match.template); setVersionId(match.version.id); setDefinitionText(JSON.stringify(match.version.definition, null, 2)); setParsedImport(null); setReplaceSourceId(""); }
            }} data-testid="select-import-version">
              <option value="">Choose an aggregate-sheet version</option>{sheetVersionOptions.map(({ template, version }) => <option key={version.id} value={version.id}>{template.name} · v{version.version} · {version.status}</option>)}
            </select>
          </label>
          <label className="text-xs font-semibold">Dated service occurrence
            <select className="scorecard-input mt-1" value={occurrenceId} onChange={(event) => { setOccurrenceId(event.target.value); setReplaceSourceId(""); setParsedImport(null); }} disabled={ministryScorecards.isLoading || !activeTemplate} data-testid="select-import-occurrence">
              <option value="">Choose an occurrence</option>{occurrences.map((occurrence) => <option key={occurrence.id} value={occurrence.id}>{occurrence.serviceDate} · {occurrence.startAt} ({occurrence.timezone}) · {occurrence.id}</option>)}
            </select>
          </label>
          <label className="text-xs font-semibold">CSV file
            <input className="scorecard-input mt-1 file:mr-3 file:rounded file:border-0 file:bg-accent file:px-2 file:py-1 file:text-xs" type="file" accept=".csv,text/csv" disabled={activeVersion?.definition.evidenceMode !== "sheet"} onChange={(event) => void fileChanged(event.target.files?.[0])} data-testid="input-scorecard-csv" />
          </label>
        </div>
        {sheetVersionOptions.length === 0 && <p className="mt-4 text-xs text-muted-foreground">Create a scorecard version with “Aggregate sheet distribution” evidence before importing a CSV.</p>}
        <label className="mt-4 block max-w-3xl text-xs font-semibold">Correct an earlier sheet import <span className="font-normal text-muted-foreground">· optional</span>
          <select className="scorecard-input mt-1" value={replaceSourceId} onChange={(event) => setReplaceSourceId(event.target.value)} disabled={!activeVersion || !occurrenceId || replaceableSources.length === 0} data-testid="select-import-supersedes">
            <option value="">Create a new source record</option>
            {replaceableSources.map((source) => <option key={source.id} value={source.id}>{source.sourceName ?? "Unnamed sheet"} · {source.responseCount} responses · {formatDate(source.createdAt)} · {source.id}</option>)}
          </select>
          <span className="mt-1 block font-normal text-muted-foreground">Only sheet sources attached to this exact version and service occurrence can be selected. A correction is append-only: it creates a new record that supersedes the selected entry; the prior source and its audit trail remain preserved.</span>
        </label>
        {ministryScorecards.isError && <p role="alert" className="mt-3 text-xs text-destructive">Service occurrences could not be loaded. Retry the ministry scorecard query before importing.</p>}
        {filename && <div className="mt-4 grid gap-3 rounded-lg bg-muted/60 p-4 sm:grid-cols-2"><p className="flex items-center gap-2 text-xs"><FileText size={14} /><span><b>Source file</b> · {filename}</span></p><p className="font-mono text-[10px]"><b>SHA-256</b> · {sourceHash || "Calculating…"}</p></div>}
        {parsedImport && <div className="mt-4 rounded-lg border border-emerald-900/20 bg-emerald-900/[.035] p-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-emerald-950"><Check size={15} />Import is ready for review</div>
          <p className="mt-1 text-xs text-muted-foreground">{parsedImport.rows} source rows · {parsedImport.input.answers.length} question distributions · each row reference is preserved as row:N.</p>
          {selectedReplacement && <p className="mt-2 rounded-md border border-amber-900/15 bg-amber-900/[.035] px-3 py-2 text-xs text-amber-950">This will append a correction to <b>{selectedReplacement.sourceName ?? "the selected sheet"}</b> ({selectedReplacement.id}). The previous source entry will not be overwritten or deleted.</p>}
          <label className="mt-3 block max-w-xs text-xs font-semibold">Response count <input type="number" min="1" className="scorecard-input mt-1" value={responseCount} onChange={(event) => setResponseCount(event.target.value)} data-testid="input-import-response-count" /></label>
          <div className="mt-3 max-h-56 overflow-auto rounded border border-border bg-background">{parsedImport.input.answers.map((answer) => <div key={answer.questionId} className="border-b border-border/70 px-3 py-2 last:border-0"><p className="font-mono text-[11px] font-semibold">{answer.questionId}</p><div className="mt-1 flex flex-wrap gap-1.5">{answer.distribution.map((item, index) => <span key={`${item.sourceRef}-${index}`} className="rounded bg-muted px-2 py-1 font-mono text-[9px]">{String(item.value)} × {item.count} · {item.sourceRef}</span>)}</div></div>)}</div>
          <p className="mt-3 flex items-center gap-2 text-[11px] text-muted-foreground"><ShieldAlert size={13} />Confirm the CSV source, version, and occurrence before importing. This action records evidence.</p>
        </div>}
        {importError && <p role="alert" className="mt-3 flex items-center gap-2 text-xs text-destructive"><AlertCircle size={14} />{importError}</p>}
        <div className="mt-5 flex flex-wrap items-center gap-2">
          <button className="scorecard-button scorecard-button-primary" disabled={!parsedImport || !occurrenceId || importSheet.isPending} onClick={submitImport} data-testid="button-import-scorecard-csv"><Upload size={14} />{importSheet.isPending ? "Importing…" : "Import reviewed evidence"}</button>
          <p className="text-[11px] text-muted-foreground">No values are filled in from legacy source labels.</p>
        </div>
        </section>
      </>}
    </main>
  );
}
