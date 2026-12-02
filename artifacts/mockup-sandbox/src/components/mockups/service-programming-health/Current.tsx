import "./_group.css";

export function Current() {
  return (
    <main className="min-h-screen bg-background p-5 font-sans text-foreground sm:p-8">
      <section className="mx-auto max-w-3xl rounded-xl border bg-card shadow-[0_2px_8px_rgba(34,50,66,0.035)]">
        <div className="flex items-center justify-between gap-3 border-b px-5 py-3">
          <h2 className="font-display text-[13px] font-semibold tracking-tight">Health metrics</h2>
          <span className="font-mono text-[11px] text-muted-foreground">Week of Nov 29, 2026</span>
        </div>
        <div className="p-5">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-muted px-2 py-0.5 text-[11.5px] font-medium leading-5 text-muted-foreground">
            <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-[hsl(215_10%_60%)]" />
            Unconfigured
          </span>
          <p className="mt-2 text-[13px] text-muted-foreground">
            No published health rules apply to this ministry yet. No health score is inferred.
          </p>
        </div>
      </section>
    </main>
  );
}
