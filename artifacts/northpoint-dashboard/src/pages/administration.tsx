import { useState, type FormEvent } from "react";
import { Link } from "wouter";
import { useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@workspace/replit-auth-web";
import {
  getGetAdminWorkspaceQueryKey,
  useGetAdminWorkspace,
  useCreateInvitation,
  useRevokeInvitation,
  useUpdateAccessUser,
  type AccessUser,
} from "@workspace/api-client-react";
import { ClipboardList, Mail, Plug, ShieldCheck, Users } from "lucide-react";
import { PageHeader, Panel, QueryError, RefreshButton, StatusPill, usePageTitle, formatDate } from "@/components/kit";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyRecord, FormError, InvitationRow, RestrictedState, SectionHeading, SelectField, SubmitButton, TextField } from "@/components/admin-controls";
import { AuditTable, UserTable } from "@/components/admin-record-tables";
import { MinistryCheckInReview } from "@/components/ministry-checkin-review";
import { MetricHealthAdmin } from "@/components/metric-health-admin";

const WORKSPACE_PREFIX = ["/api/v1/admin/workspace"];
const ROLES = ["staff", "leadership", "admin"] as const;
type Role = (typeof ROLES)[number];
type AccessStatus = "active" | "suspended";
const csrfRequest = (csrfToken: string | null) => ({ request: { headers: { "X-CSRF-Token": csrfToken ?? "" } } });

export default function Administration() {
  usePageTitle("Administration");
  const { user, enabled, isLoading: authLoading, csrfToken, refresh } = useAuth();
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const params = { page };
  const q = useGetAdminWorkspace(params, {
    query: { enabled: user?.role === "admin", queryKey: getGetAdminWorkspaceQueryKey(params), staleTime: 30000, refetchOnWindowFocus: true },
  });
  const invitationMutation = useCreateInvitation(csrfRequest(csrfToken));
  const revokeMutation = useRevokeInvitation(csrfRequest(csrfToken));
  const userMutation = useUpdateAccessUser(csrfRequest(csrfToken));
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<Role>("staff");
  const [editingUser, setEditingUser] = useState<AccessUser | null>(null);
  const [userRole, setUserRole] = useState<Role>("staff");
  const [userStatus, setUserStatus] = useState<AccessStatus>("active");
  const workspace = q.data;
  const invalidateWorkspace = () => queryClient.invalidateQueries({ queryKey: WORKSPACE_PREFIX });
  const submitInvitation = (event: FormEvent) => {
    event.preventDefault();
    invitationMutation.mutate({ data: { email: inviteEmail.trim(), role: inviteRole } }, {
      onSuccess: () => { setInviteEmail(""); setInviteRole("staff"); void invalidateWorkspace(); },
    });
  };
  const submitUser = (event: FormEvent) => {
    event.preventDefault();
    if (!editingUser) return;
    if (editingUser.id === user?.id && (userRole !== editingUser.role || userStatus !== editingUser.status) &&
      !window.confirm("Changing your own access may end this session. Continue?")) return;
    userMutation.mutate({ id: editingUser.id, data: { role: userRole, status: userStatus } }, {
      onSuccess: () => {
        const changedSelf = editingUser.id === user?.id;
        setEditingUser(null);
        void invalidateWorkspace();
        if (changedSelf) void refresh();
      },
    });
  };

  if (authLoading) return <><PageHeader eyebrow="Access" title="Administration" /><Skeleton className="h-56 w-full" /></>;
  if (!enabled) return <><PageHeader eyebrow="Access" title="Administration" /><RestrictedState title="Authentication is not enabled" detail="Administrative workflows are unavailable until invite-only sign-in is enabled." /></>;
  if (!user) return <><PageHeader eyebrow="Restricted" title="Administration" /><RestrictedState title="Log in to continue" detail="This workspace is limited to verified Northpoint Austin staff." /></>;
  if (user.role !== "admin") return <><PageHeader eyebrow="Restricted" title="Administration" /><RestrictedState title="Administrator access required" detail={`Signed in as ${user.email} · ${user.role}.`} /></>;

  return (
    <>
      <PageHeader
        eyebrow="Northpoint Austin · Admin"
        title="Administration"
        description="Access, Sunday Check-In review and the administrative activity log."
        actions={<>
          <Link href="/administration/scorecards" className="inline-flex h-9 items-center gap-2 rounded-lg border bg-card px-3 text-[13px] font-medium hover:bg-secondary" data-testid="link-admin-scorecards"><ClipboardList className="h-3.5 w-3.5" aria-hidden /> Scorecards</Link>
          <Link href="/administration/integrations" className="inline-flex h-9 items-center gap-2 rounded-lg border bg-card px-3 text-[13px] font-medium hover:bg-secondary" data-testid="link-admin-integrations"><Plug className="h-3.5 w-3.5" aria-hidden /> Integrations</Link>
          <Link href="/administration/imports" className="inline-flex h-9 items-center rounded-lg border bg-card px-3 text-[13px] font-medium hover:bg-secondary" data-testid="link-admin-imports">Legacy imports</Link>
          <RefreshButton busy={q.isFetching} onClick={() => void q.refetch()} />
        </>}
      />
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card px-4 py-3">
        <div className="flex items-center gap-2"><ShieldCheck className="h-4 w-4 text-primary" aria-hidden /><span className="text-[13px] font-medium">{user.email}</span><StatusPill status={user.role} label="Admin" /></div>
        <p className="text-[11.5px] text-muted-foreground">{workspace ? `Updated ${formatDate(workspace.asOf, true)} · Page ${workspace.page}` : "Admin workspace"}</p>
      </div>
      {q.isError && !workspace ? <QueryError title="Admin workspace unavailable" error={q.error} onRetry={() => void q.refetch()} /> :
        !workspace ? <div className="space-y-4"><Skeleton className="h-52 w-full" /><Skeleton className="h-48 w-full" /></div> : (
          <div className="space-y-5">
            {q.isRefetchError && <p role="alert" className="rounded-md border border-amber-300 bg-amber-50 px-4 py-3 text-[12px] text-amber-950">Refresh failed. Showing previously loaded admin data.</p>}
            <Panel className="p-5 sm:p-6">
              <SectionHeading icon={Users} title="User access" detail="Manage active accounts. Role changes and suspension may end an active session." />
              {workspace.users.length ? <UserTable users={workspace.users} currentUserId={user.id} onEdit={(item) => {
                setEditingUser(item); setUserRole(item.role as Role); setUserStatus(item.status as AccessStatus);
              }} /> : <EmptyRecord>There are no user accounts on this page.</EmptyRecord>}
              {editingUser && <form onSubmit={submitUser} className="mt-4 grid gap-3 rounded-lg border bg-muted/35 p-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
                <p className="sm:col-span-3 text-[12px] text-muted-foreground">Updating managed account: <strong className="text-foreground">{editingUser.email}</strong></p>
                <SelectField name="managed-role" label="Managed account role" value={userRole} onChange={(value) => setUserRole(value as Role)}>{ROLES.map((role) => <option key={role} value={role}>{role}</option>)}</SelectField>
                <SelectField name="managed-status" label="Account status" value={userStatus} onChange={(value) => setUserStatus(value as AccessStatus)}><option value="active">Active</option><option value="suspended">Suspended</option></SelectField>
                <div className="flex gap-2"><SubmitButton pending={userMutation.isPending}>Save access</SubmitButton><button type="button" onClick={() => setEditingUser(null)} className="h-9 rounded-md border px-3 text-[12px]">Cancel</button></div>
                <div className="sm:col-span-3"><FormError error={userMutation.error} /></div>
              </form>}
            </Panel>
            <Panel className="p-5 sm:p-6">
              <SectionHeading icon={Mail} title="Invitations" detail="Invite a verified email address to staff, leadership or admin access." />
              <form onSubmit={submitInvitation} className="grid gap-3 sm:grid-cols-[1.5fr_1fr_auto] sm:items-end">
                <TextField name="invite-email" label="Email address" type="email" value={inviteEmail} onChange={setInviteEmail} required placeholder="name@example.org" />
                <SelectField name="invite-role" label="Invitation role" value={inviteRole} onChange={(value) => setInviteRole(value as Role)}>{ROLES.map((role) => <option key={role} value={role}>{role}</option>)}</SelectField>
                <SubmitButton pending={invitationMutation.isPending}>Create invitation</SubmitButton>
              </form>
              <p className="mt-3 rounded-md bg-accent/55 px-3 py-2.5 text-[12px] leading-relaxed text-accent-foreground">An invitation reserves access; share the dashboard link separately. No email is sent. Invitations expire after 7 days.</p>
              <div className="mt-3"><FormError error={invitationMutation.error} /></div>
              {workspace.invitations.length === 0 ? <EmptyRecord>No invitations on this page.</EmptyRecord> : <div className="mt-3 divide-y border-t">{workspace.invitations.map((item) => <InvitationRow key={item.id} item={item} busy={revokeMutation.isPending} onRevoke={() => {
                if (window.confirm(`Revoke the unused invitation for ${item.email}?`)) revokeMutation.mutate({ id: item.id }, { onSuccess: () => void invalidateWorkspace() });
              }} />)}</div>}
              <FormError error={revokeMutation.error} />
            </Panel>
            <MinistryCheckInReview csrfToken={csrfToken} />
            <MetricHealthAdmin />
            <Panel className="p-5 sm:p-6">
              <SectionHeading icon={ClipboardList} title="Audit" detail="Read-only activity log. Personal data snapshots are not shown." />
              {workspace.audit.length === 0 ? <EmptyRecord>No audit entries on this page.</EmptyRecord> : <AuditTable records={workspace.audit} users={workspace.users} />}
              <div className="mt-4 flex items-center justify-between border-t pt-4">
                <span className="text-[11px] text-muted-foreground">Page {workspace.page} · {workspace.quality}</span>
                <div className="flex gap-2">
                  <button type="button" data-testid="button-page-previous" disabled={page <= 1 || q.isFetching} onClick={() => setPage((value) => Math.max(1, value - 1))} className="h-8 rounded-md border px-3 text-[12px] disabled:opacity-45">Previous</button>
                  <button type="button" data-testid="button-page-next" disabled={q.isFetching || !workspace.hasMore} onClick={() => setPage((value) => value + 1)} className="h-8 rounded-md border px-3 text-[12px] disabled:opacity-45">Next</button>
                </div>
              </div>
            </Panel>
          </div>
        )}
    </>
  );
}
