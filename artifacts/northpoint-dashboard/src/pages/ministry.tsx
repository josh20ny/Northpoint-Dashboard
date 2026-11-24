import { Link, useParams } from "wouter";
import { ArrowLeft } from "lucide-react";
import { useGetFoundation } from "@workspace/api-client-react";
import { Skeleton } from "@/components/ui/skeleton";
import { PageHeader, Panel, QueryError, usePageTitle } from "@/components/kit";
import AttendanceDetails from "@/pages/attendance";
import { CollapsibleSection } from "@/components/collapsible-section";
import { GivingTransactions, MinistryDataView } from "@/components/ministry-data";
import { MinistryHealthSection } from "@/components/ministry-health-section";
import { GivingHealth, GivingPolicyForm } from "@/components/giving-admin";
import { isDataMinistry } from "@/lib/ministry-data";
import { useAuth } from "@workspace/replit-auth-web";
import ScorecardHistory from "@/components/scorecard-history";

const FUTURE = [
  [
    "Weekly summary",
    "A short narrative of the week for this ministry, with the source of every figure one click away.",
  ],
  ["Trends", "Comparisons against prior weeks and seasons, once enough verified history exists."],
  ["Evidence", "The underlying records and their provenance, visible only to authorised staff."],
];
const SPD_PENDING = [
  ["Online attendance", "Online connections, kept distinct from estimated viewers or people."],
  [
    "Service capacity",
    "Capacity and attendance distribution by service, using the relevant dated capacity.",
  ],
  ["Volunteers and service plans", "Serving and programming data associated with each service."],
];
const SCORECARD_MINISTRIES = new Set([
  "service-programming",
  "waumba-land",
  "upstreet",
  "transit",
  "insideout",
]);

export default function Ministry() {
  const { slug } = useParams<{ slug: string }>();
  const q = useGetFoundation();
  const { user } = useAuth();
  const m = q.data?.ministries.find((x) => x.slug === slug);
  usePageTitle(m?.name ?? "Ministry");

  const back = (
    <Link
      href="/ministries"
      className="mb-6 inline-flex items-center gap-1.5 rounded text-[13px] text-muted-foreground hover:text-foreground"
      data-testid="link-back-ministries"
    >
      <ArrowLeft className="h-3.5 w-3.5" aria-hidden /> All ministries
    </Link>
  );

  if (q.isError)
    return (
      <>
        {back}
        <QueryError error={q.error} onRetry={() => q.refetch()} />
      </>
    );
  if (q.isLoading)
    return (
      <>
        {back}
        <Skeleton className="h-8 w-64" />
        <Skeleton className="mt-3 h-4 w-96 max-w-full" />
      </>
    );
  if (!m)
    return (
      <>
        {back}
        <div
          className="rounded-xl border border-dashed bg-card/60 p-10 text-center"
          data-testid="status-not-found"
        >
          <p className="text-sm font-medium">Ministry not found</p>
          <p className="mt-1 text-[13px] text-muted-foreground">
            This ministry is not in the directory.
          </p>
        </div>
      </>
    );

  return (
    <>
      {back}
      <PageHeader
        eyebrow="Ministry"
        title={m.name}
        description={m.description}
      />
      {slug === "service-programming" && (
        <AttendanceDetails
          supportingSections={
            <>
              <section aria-label="Health metrics" data-testid="section-ministry-health">
                <MinistryHealthSection ministry={slug} />
              </section>
              <section aria-label="Serving KPIs" data-testid="section-ministry-serving">
                <MinistryDataView ministry={slug} mode="serving" />
              </section>
              <Panel
                title="Other KPIs"
                meta={<span className="font-mono text-[11px] text-muted-foreground">Planned</span>}
              >
                <ol className="divide-y">
                  {SPD_PENDING.map(([title, description], index) => (
                    <li key={title} className="flex gap-4 px-5 py-4">
                      <span className="font-mono text-[12px] text-muted-foreground">
                        0{index + 1}
                      </span>
                      <div>
                        <p className="text-[14px] font-medium">{title}</p>
                        <p className="mt-0.5 text-[13px] text-muted-foreground">{description}</p>
                      </div>
                    </li>
                  ))}
                </ol>
                <p className="border-t px-5 py-3 text-[12px] text-muted-foreground">
                  These service-programming KPIs are not connected yet.
                </p>
              </Panel>
            </>
          }
        />
      )}
      {isDataMinistry(slug) && (
        <>
          <section className="mb-8" aria-label="Ministry data" data-testid="section-ministry-data">
            <MinistryDataView ministry={slug} />
          </section>
          <section className="mb-8" aria-label="Ministry health" data-testid="section-ministry-health">
            <MinistryHealthSection ministry={slug} />
          </section>
          {slug === "giving" && user?.role === "admin" && (
            <section aria-label="Giving administration" data-testid="section-giving-policy">
              <CollapsibleSection
                title="Admin-only giving details"
                description="Formula settings and person-linked giving records are restricted to administrators."
                testId="section-giving-admin-details"
              >
                <div className="space-y-5">
                  <section
                    aria-label="Giving transactions"
                    data-testid="section-giving-transactions"
                  >
                    <GivingTransactions />
                  </section>
                  <GivingPolicyForm />
                  <GivingHealth />
                </div>
              </CollapsibleSection>
            </section>
          )}
        </>
      )}
      {slug && SCORECARD_MINISTRIES.has(slug) && <ScorecardHistory ministry={slug} />}
      {!isDataMinistry(slug) && slug !== "service-programming" && (
        <>
          <Panel
            title="Planned for this view"
            meta={<span className="font-mono text-[11px] text-muted-foreground">Planned</span>}
          >
            <ol className="divide-y">
              {FUTURE.map(([t, d], i) => (
                <li key={t} className="flex gap-4 px-5 py-4">
                  <span className="font-mono text-[12px] text-muted-foreground">0{i + 1}</span>
                  <div>
                    <p className="text-[14px] font-medium">{t}</p>
                    <p className="mt-0.5 text-[13px] text-muted-foreground">{d}</p>
                  </div>
                </li>
              ))}
            </ol>
          </Panel>
          <p className="mt-4 text-[12.5px] text-muted-foreground">
            No ministry reports are available.
          </p>
        </>
      )}
    </>
  );
}
