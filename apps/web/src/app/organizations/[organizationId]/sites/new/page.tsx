import Link from "next/link";
import { planFor, hostedPlans, usageFor } from "@agency-saas/db";
import { db } from "@/lib/database";
import { OrganizationReadSchema } from "@agency-saas/contracts";
import { notFound } from "next/navigation";
import { WorkspaceShell } from "@/components/product-shell";
import { requireCurrentSession } from "@/lib/current-session";
import {
  canManageOrganization,
  OrganizationAccessError,
  requireOrganizationAccess,
} from "@/lib/organization-site-service";
import { SiteForm } from "./site-form";

type NewSitePageProps = {
  params: Promise<{ organizationId: string }>;
};

export default async function NewSitePage({ params }: NewSitePageProps) {
  const { organizationId } = await params;
  if (!OrganizationReadSchema.shape.id.safeParse(organizationId).success) {
    notFound();
  }

  const session = await requireCurrentSession();

  let access;
  try {
    access = await requireOrganizationAccess(session.user.id, organizationId);
  } catch (error) {
    if (error instanceof OrganizationAccessError) {
      notFound();
    }
    throw error;
  }

  if (!canManageOrganization(access.role)) {
    notFound();
  }

  const plan = await planFor(db, organizationId);
  const full =
    plan !== "community" &&
    plan !== "owner" &&
    (await usageFor(db, organizationId)).sites >= hostedPlans[plan].sites;
  return (
    <WorkspaceShell trail={[{ label: "Nouveau site" }]}>
      <section className="max-w-2xl">
        <p className="am-kicker">Premier audit</p>
        <h1 className="mt-4 text-4xl font-semibold tracking-[-0.045em] sm:text-5xl">
          Ajoutez l’adresse de votre site
        </h1>
        <p className="mt-4 max-w-xl leading-7 text-[#8793a8]">
          WebProbe regarde ce qu’un visiteur peut déjà voir. Il ne tente pas de
          s’introduire dans le site, et le premier audit ne demande pas de
          modification DNS.
        </p>

        <div className="am-panel mt-9 p-6 sm:p-8">
          {full ? (
            <p>
              Vous avez atteint la limite de sites.{" "}
              <Link href="/abonnement" className="underline">
                Voir mon offre et mes quotas
              </Link>
            </p>
          ) : (
            <SiteForm organizationId={organizationId} />
          )}
        </div>

        <p className="mt-5 max-w-xl text-xs leading-5 text-[#59647a]">
          WebProbe respecte robots.txt et les limites de l’audit public.
          Certaines parties du site peuvent donc ne pas être analysées. Ce
          rapport n’est pas une certification.
        </p>
      </section>
    </WorkspaceShell>
  );
}
