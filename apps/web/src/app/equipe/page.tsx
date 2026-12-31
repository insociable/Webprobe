import Link from "next/link";
import { redirect } from "next/navigation";
import { WorkspaceShell } from "@/components/product-shell";
import { requireCurrentSession } from "@/lib/current-session";
import { getUserMemberships } from "@/lib/membership-context";
import { listPendingInvitationsForEmail } from "@/lib/organization-invitations";
import { organizationRoleLabel } from "@/lib/organization-permissions";
import { PendingInvitations } from "../onboarding/pending-invitations";

export default async function TeamIndexPage() {
  const session = await requireCurrentSession();
  const memberships = await getUserMemberships(session.user.id);
  if (memberships.length === 0) redirect("/onboarding");
  if (memberships.length === 1) {
    redirect(`/organizations/${memberships[0]!.organizationId}/equipe`);
  }
  const pendingInvitations = await listPendingInvitationsForEmail(
    session.user.email,
  );

  return (
    <WorkspaceShell trail={[{ label: "Équipe" }]}>
      <PendingInvitations
        description="Vous pouvez rejoindre une autre organisation avec l’adresse de ce compte."
        invitations={pendingInvitations.map((invitation) => ({
          id: invitation.id,
          organizationName: invitation.organizationName,
          roleLabel: organizationRoleLabel(invitation.role),
        }))}
      />
      <section className="border-b border-[#242d40] pb-8">
        <p className="am-kicker">Organisations</p>
        <h1 className="mt-4 text-4xl font-semibold tracking-[-0.045em]">
          Équipes
        </h1>
      </section>
      <ul className="mt-8 space-y-3">
        {memberships.map((membership) => (
          <li key={membership.organizationId}>
            <Link
              href={`/organizations/${membership.organizationId}/equipe`}
              className="am-panel flex items-center justify-between p-5 hover:border-[#3b4968]"
            >
              <span>{membership.organizationName}</span>
              <span className="text-sm text-[#8793a8]">
                {organizationRoleLabel(membership.role)}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </WorkspaceShell>
  );
}
