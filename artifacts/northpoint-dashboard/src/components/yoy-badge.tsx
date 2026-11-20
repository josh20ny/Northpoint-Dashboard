export function YoYBadge({
  value,
  partial = false,
  status,
  testId,
  title,
}: {
  value: number | null | undefined;
  partial?: boolean;
  status?: string;
  testId?: string;
  title?: string;
}) {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    const label =
      status === "zero_baseline"
        ? "YoY n/a · zero baseline"
        : status === "partial_current" || status === "partial_baseline"
          ? "YoY unavailable · partial"
          : "YoY unavailable";
    return (
      <span
        className="text-[11.5px] text-muted-foreground"
        data-testid={testId}
        title={title ?? "A comparable year-over-year percentage is unavailable."}
      >
        {label}
      </span>
    );
  }
  const tone =
    value < 0
      ? "bg-red-50 text-red-700"
      : value > 0
        ? "bg-emerald-50 text-emerald-700"
        : "bg-muted text-muted-foreground";
  const sign = value > 0 ? "+" : value < 0 ? "−" : "";
  return (
    <span
      className={`inline-flex items-center rounded-md px-2 py-1 text-[12px] font-semibold tabular-nums ${tone}`}
      data-testid={testId}
      title={title}
    >
      {sign}
      {Math.abs(value).toFixed(1)}% YoY
      {partial && <span className="ml-1 text-amber-800">· partial</span>}
    </span>
  );
}
