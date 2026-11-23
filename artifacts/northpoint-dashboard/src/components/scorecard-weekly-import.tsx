import { useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { AlertCircle, Check, FileSpreadsheet, Upload } from "lucide-react";
import {
  useImportScorecardHistory,
  type ScorecardHistoryImportInput,
  type ScorecardTemplate,
} from "@workspace/api-client-react";
import { useAuth } from "@workspace/replit-auth-web";
import { csrfRequest } from "@/lib/attendance";
import { parseWeeklyHistoryWorkbook, type WeeklyHistoryPreview } from "@/lib/scorecard-history-import";

type PreparedImport = WeeklyHistoryPreview & {
  sourceName: string;
  sourceHash: string;
};

export function ScorecardWeeklyImport({
  templates,
  onImported,
}: {
  templates: ScorecardTemplate[];
  onImported: () => void;
}) {
  const queryClient = useQueryClient();
  const { csrfToken } = useAuth();
  const importHistory = useImportScorecardHistory(csrfRequest(csrfToken));
  const [versionId, setVersionId] = useState("");
  const [prepared, setPrepared] = useState<PreparedImport | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const versionOptions = useMemo(
    () =>
      templates
        .filter((template) => template.ministry === "service-programming")
        .flatMap((template) =>
          template.versions
            .filter((version) => version.status === "published" && version.definition.evidenceMode === "sheet")
            .map((version) => ({ template, version })),
        ),
    [templates],
  );
  const selectedVersionId = versionId || versionOptions[0]?.version.id || "";
  const selectedVersion = versionOptions.find((item) => item.version.id === selectedVersionId)?.version;

  const fileChanged = async (file?: File) => {
    setPrepared(null);
    setError("");
    setNotice("");
    if (!file) return;
    if (!selectedVersion) {
      setError("Publish an aggregate-history version for Service Programming before importing.");
      return;
    }
    try {
      const bytes = await file.arrayBuffer();
      const digest = await crypto.subtle.digest("SHA-256", bytes);
      const sourceHash = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
      const preview = parseWeeklyHistoryWorkbook(bytes);
      setPrepared({
        ...preview,
        sourceName: file.name,
        sourceHash,
      });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The workbook could not be read.");
    }
  };

  const submitImport = () => {
    if (!prepared || !selectedVersion) return;
    setError("");
    const input: ScorecardHistoryImportInput = {
      templateVersionId: selectedVersion.id,
      sourceName: prepared.sourceName,
      sourceHash: prepared.sourceHash,
      batches: prepared.batches,
      responses: prepared.responses,
    };
    importHistory.mutate(
      { data: input },
      {
        onSuccess: (result) => {
          const groups = result.importedGroups
            ? `Imported ${result.importedGroups} Sunday audience groups`
            : "Weekly aggregates were already present";
          setNotice(`${groups}; added ${result.importedResponseDetails} Admin-only response details.`);
          setPrepared(null);
          void queryClient.invalidateQueries({
            predicate: (query) =>
              typeof query.queryKey[0] === "string" &&
              query.queryKey[0].startsWith("/api/v1/admin/scorecard-history-details/"),
          });
          onImported();
        },
        onError: () => setError("The workbook was not imported. Check the version, source, and prior-import status."),
      },
    );
  };

  const audienceTotals = prepared?.batches.reduce<Record<string, number>>((totals, batch) => {
    totals[batch.audienceGroup] = (totals[batch.audienceGroup] ?? 0) + batch.responseCount;
    return totals;
  }, {});

  return (
    <section className="scorecard-panel p-5 sm:p-6" aria-labelledby="weekly-history-import-heading">
      <div className="flex items-center gap-3">
        <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-accent text-accent-foreground"><FileSpreadsheet size={18} /></div>
        <div>
          <p className="scorecard-kicker">Historical Sunday evaluation</p>
          <h2 id="weekly-history-import-heading" className="font-display text-lg font-bold">Import the weekly workbook</h2>
        </div>
      </div>
      <p className="mt-3 max-w-3xl text-sm text-muted-foreground">
        Monday and Tuesday submissions map to the prior Sunday. The original workbook is not stored. Individual ratings, timestamps, and comments are available to Admins only.
      </p>

      <div className="mt-5 grid gap-4 md:grid-cols-2">
        <label className="text-xs font-semibold">Published SPD history version
          <select
            className="scorecard-input mt-1"
            value={selectedVersionId}
            onChange={(event) => { setVersionId(event.target.value); setPrepared(null); setError(""); }}
            data-testid="select-weekly-history-version"
          >
            {versionOptions.length === 0 && <option value="">No published history version</option>}
            {versionOptions.map(({ template, version }) => (
              <option key={version.id} value={version.id}>{template.name} · v{version.version} · from {version.effectiveFrom}</option>
            ))}
          </select>
        </label>
        <label className="text-xs font-semibold">Weekly evaluation workbook
          <input
            className="scorecard-input mt-1 file:mr-3 file:rounded file:border-0 file:bg-accent file:px-2 file:py-1 file:text-xs"
            type="file"
            accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            disabled={!selectedVersion}
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.currentTarget.value = "";
              void fileChanged(file);
            }}
            data-testid="input-weekly-scorecard-workbook"
          />
        </label>
      </div>

      {selectedVersion && (
        <p className="mt-3 text-[11px] text-muted-foreground">
          History version effective {selectedVersion.effectiveFrom}. Rows before that date will be rejected.
        </p>
      )}
      {prepared && (
        <div className="mt-4 rounded-lg border border-emerald-300 bg-emerald-50 p-4" data-testid="weekly-history-import-preview">
          <div className="flex items-center gap-2 text-sm font-semibold text-emerald-700"><Check size={15} />Workbook ready for review</div>
          <p className="mt-1 break-words text-xs text-muted-foreground">{prepared.sourceName} · {prepared.firstSunday} to {prepared.lastSunday}</p>
          <p className="mt-2 text-xs text-muted-foreground">
            {prepared.responseCount} dated responses · {prepared.batches.length} Sunday/audience groups · {prepared.excludedRows} incomplete rows excluded
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            {prepared.responses.length} individual responses · {prepared.responses.filter((response) => response.comment !== null).length} with comments
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {Object.entries(audienceTotals ?? {}).map(([group, count]) => (
              <span key={group} className="rounded-md border border-border bg-background px-2 py-1 text-[10px]">
                {group.replaceAll("_", " ")} · <b>{count}</b>
              </span>
            ))}
          </div>
          <p className="mt-3 break-all font-mono text-[10px] text-muted-foreground">SHA-256 · {prepared.sourceHash}</p>
          <p className="mt-2 text-[11px] text-muted-foreground">
            Only timestamp, service choice, numeric ratings, comments, and source row references are imported. Comments and response-level details are Admin-only.
          </p>
        </div>
      )}
      {error && <p role="alert" className="mt-3 flex items-center gap-2 text-xs text-destructive"><AlertCircle size={14} />{error}</p>}
      {notice && <p role="status" className="mt-3 text-xs font-semibold text-emerald-700">{notice}</p>}
      <div className="mt-5 flex flex-wrap items-center gap-3">
        <button
          className="scorecard-button scorecard-button-primary"
          type="button"
          disabled={!prepared || importHistory.isPending}
          onClick={submitImport}
          data-testid="button-import-weekly-scorecard-history"
        >
          <Upload size={14} />{importHistory.isPending ? "Importing…" : "Import reviewed history and details"}
        </button>
        <span className="text-[11px] text-muted-foreground">If its aggregates already exist, this adds the missing response details without duplicating them.</span>
      </div>
    </section>
  );
}
