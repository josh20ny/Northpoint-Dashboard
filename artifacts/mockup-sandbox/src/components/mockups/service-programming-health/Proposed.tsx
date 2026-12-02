import "./_group.css";

export function Proposed() {
  return (
    <section
      aria-labelledby="service-health-title"
      className="w-full rounded-xl border border-border bg-card text-card-foreground shadow-[0_2px_8px_rgba(34,50,66,0.035)]"
    >
      <header className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-border px-4 py-3 sm:px-5">
        <h2
          id="service-health-title"
          className="font-display text-[13px] font-semibold tracking-tight"
        >
          Health metrics
        </h2>
        <span className="font-mono text-[10.5px] tabular-nums text-muted-foreground">
          Week ending Nov 29, 2026
        </span>
      </header>

      <div className="p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span
              aria-hidden="true"
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-[hsl(4_50%_82%)] bg-[hsl(4_70%_95%)] text-[hsl(4_62%_34%)]"
            >
              <svg viewBox="0 0 16 16" fill="none" className="h-3.5 w-3.5" aria-hidden="true">
                <path
                  d="M3 4.5h10M3 8h10M3 11.5h10"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                />
                <path
                  d="m10.5 3 2 1.5-2 1.5"
                  stroke="currentColor"
                  strokeWidth="1.35"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </span>
            <div>
              <p className="text-[11px] font-medium uppercase tracking-[0.08em] text-muted-foreground">
                Adult Sunday attendance
              </p>
              <p className="font-display text-[18px] font-bold leading-tight tracking-tight text-[hsl(4_62%_34%)]">
                At Risk
              </p>
            </div>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[hsl(4_50%_82%)] bg-[hsl(4_70%_95%)] px-2.5 py-1 text-[11px] font-medium text-[hsl(4_62%_34%)]">
            <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-[hsl(4_62%_43%)]" />
            Both comparisons negative
          </span>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <article className="rounded-lg border border-border bg-background/70 p-3.5">
            <div className="flex items-start justify-between gap-2">
              <h3 className="text-[12px] font-semibold leading-4">Recent momentum</h3>
              <span className="shrink-0 rounded-md bg-[hsl(4_70%_95%)] px-1.5 py-0.5 font-mono text-[11px] font-medium tabular-nums text-[hsl(4_62%_34%)]">
                −14.0%
              </span>
            </div>
            <p className="mt-1 text-[10.5px] leading-4 text-muted-foreground">
              Latest 4 completed Sundays vs preceding 4
            </p>
            <dl className="mt-3 grid grid-cols-2 gap-2 border-t border-border pt-2.5">
              <div>
                <dt className="text-[10px] leading-4 text-muted-foreground">
                  Latest 4-week average
                </dt>
                <dd className="mt-0.5 font-mono text-[15px] font-medium tabular-nums">653.8</dd>
              </div>
              <div>
                <dt className="text-[10px] leading-4 text-muted-foreground">
                  Previous 4-week average
                </dt>
                <dd className="mt-0.5 font-mono text-[15px] font-medium tabular-nums">760.3</dd>
              </div>
            </dl>
            <p className="mt-2 text-[10.5px] leading-4 text-muted-foreground">
              4 of 4 latest Sundays and 4 of 4 preceding Sundays are complete.
            </p>
          </article>

          <article className="rounded-lg border border-border bg-background/70 p-3.5">
            <div className="flex items-start justify-between gap-2">
              <h3 className="text-[12px] font-semibold leading-4">Year over year</h3>
              <span className="shrink-0 rounded-md bg-[hsl(4_70%_95%)] px-1.5 py-0.5 font-mono text-[11px] font-medium tabular-nums text-[hsl(4_62%_34%)]">
                −14.8%
              </span>
            </div>
            <p className="mt-1 text-[10.5px] leading-4 text-muted-foreground">
              Same-numbered Sundays compared with prior year
            </p>
            <dl className="mt-3 grid grid-cols-2 gap-2 border-t border-border pt-2.5">
              <div>
                <dt className="text-[10px] leading-4 text-muted-foreground">
                  Matched current-year average
                </dt>
                <dd className="mt-0.5 font-mono text-[15px] font-medium tabular-nums">653.8</dd>
              </div>
              <div>
                <dt className="text-[10px] leading-4 text-muted-foreground">
                  Matched prior-year average
                </dt>
                <dd className="mt-0.5 font-mono text-[15px] font-medium tabular-nums">767.8</dd>
              </div>
            </dl>
            <p className="mt-2 text-[10.5px] leading-4 text-muted-foreground">
              0 of 4 matched weeks are above last year; 4 are below.
            </p>
          </article>
        </div>

        <p className="mt-3 text-[10.5px] leading-4 text-muted-foreground">
          Averages are aggregate Sunday totals, not individual-week counts.
        </p>
      </div>

      <footer className="border-t border-border bg-muted/55 px-4 py-3 sm:px-5">
        <p className="text-[11.5px] leading-[1.55] text-foreground">
          The Service Programming Division is healthy when adult Sunday attendance is trending
          upward over time and is consistently growing year over year.
        </p>
        <p className="mt-1 text-[10.5px] leading-4 text-muted-foreground">
          Both indicators positive means Healthy; both negative means At Risk; mixed or neutral
          means Watch. Year-over-year signals require at least 3 of 4 comparable Sundays to move the
          same way, with the matched average confirming the direction.
        </p>
      </footer>
    </section>
  );
}
