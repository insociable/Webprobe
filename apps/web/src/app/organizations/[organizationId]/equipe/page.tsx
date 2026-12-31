import { OrganizationReadSchema } from "@agency-saas/contracts";
import { notFound } from "next/navigation";
import { WorkspaceShell } from "@/components/product-shell";
import { requireCurrentSession } from "@/lib/current-session";
import { listOrganizationTeam } from "@/lib/organization-invitations";
import { OrganizationAccessError } from "@/lib/organization-site-service";
import { TeamPanel } from "./team-panel";

export default async function OrganizationTeamPage({
  params,
}: {
  params: Promise<{ organizationId: string }>;
}) {
  const { organizationId } = await params;
  if (!OrganizationReadSchema.shape.id.safeParse(organizationId).success) {
    notFound();
  }
  const session = await requireCurrentSession();
  let team;
  try {
    team = await listOrganizationTeam(session.user.id, organizationId);
  } catch (error) {
    if (error instanceof OrganizationAccessError) notFound();
    throw error;
  }

  return (
    <WorkspaceShell
      trail={[
        { label: "Équipe", href: "/equipe" },
        { label: team.access.organizationName },
      ]}
    >
      <section className="border-b border-[#242d40] pb-8">
        <p className="am-kicker">Organisation</p>
        <h1 className="mt-4 text-4xl font-semibold tracking-[-0.045em]">
          Équipe
        </h1>
        <p className="mt-4 max-w-2xl leading-7 text-[#8793a8]">
          Membres et invitations de {team.access.organizationName}.
        </p>
      </section>
      <div className="py-8">
        <TeamPanel
          organizationId={organizationId}
          actorRole={team.access.role}
          members={team.members.map((member) => ({
            membershipId: member.membershipId,
            email: member.email,
            displayName: member.displayName,
            role: member.role,
          }))}
          invitations={team.invitations.map((invitation) => ({
            id: invitation.id,
            email: invitation.email,
            role: invitation.role,
            expiresAt: invitation.expiresAt.toISOString(),
          }))}
        />
      </div>
    </WorkspaceShell>
  );
}
