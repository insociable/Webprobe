import { OrganizationReadSchema } from "@agency-saas/contracts";
import Link from "next/link";
import { notFound } from "next/navigation";
import { WorkspaceShell } from "@/components/product-shell";
import { requireCurrentSession } from "@/lib/current-session";
import { listNotificationChannels } from "@/lib/notification-channels";
import { canManageOrganization } from "@/lib/organization-permissions";
import { OrganizationAccessError } from "@/lib/organization-site-service";
import { ChannelsPanel } from "./channels-panel";

export default async function OrganizationAlertsPage({
  params,
}: {
  params: Promise<{ organizationId: string }>;
}) {
  const { organizationId } = await params;
  if (!OrganizationReadSchema.shape.id.safeParse(organizationId).success) {
    notFound();
  }
  const session = await requireCurrentSession();
  let data;
  try {
    data = await listNotificationChannels(session.user.id, organizationId);
  } catch (error) {
    if (error instanceof OrganizationAccessError) notFound();
    throw error;
  }

  return (
    <WorkspaceShell
      trail={[
        { label: "Équipe", href: "/equipe" },
        { label: data.access.organizationName },
        { label: "Alertes" },
      ]}
    >
      <section className="border-b border-[#242d40] pb-8">
        <p className="am-kicker">Organisation</p>
        <h1 className="mt-4 text-4xl font-semibold tracking-[-0.045em]">
          Canaux d’alerte
        </h1>
        <p className="mt-4 max-w-2xl leading-7 text-[#8793a8]">
          E-mail, webhook signé, Slack ou Discord pour les incidents de
          disponibilité, l’expiration TLS et, si vous l’activez, la hausse des
          constats après un scan.
        </p>
        <p className="mt-3 text-sm">
          <Link
            href={`/organizations/${organizationId}/equipe`}
            className="underline"
          >
            Retour à l’équipe
          </Link>
        </p>
      </section>
      <div className="py-8">
        <ChannelsPanel
          organizationId={organizationId}
          canManage={canManageOrganization(data.access.role)}
          members={data.members}
          channels={data.channels}
        />
      </div>
    </WorkspaceShell>
  );
}
