import { redirect } from "next/navigation";
import { WorkspaceShell } from "@/components/product-shell";
import { requireCurrentSession } from "@/lib/current-session";
import { getUserMemberships } from "@/lib/membership-context";
import { listPendingInvitationsForEmail } from "@/lib/organization-invitations";
import { organizationRoleLabel } from "@/lib/organization-permissions";
import { OrganizationForm } from "./organization-form";
import { PendingInvitations } from "./pending-invitations";

export default async function OnboardingPage({
  searchParams,
}: {
  searchParams: Promise<{ offre?: string }>;
}) {
  const showPlans = (await searchParams).offre === "pro";
  const session = await requireCurrentSession();
  const userMemberships = await getUserMemberships(session.user.id);

  if (userMemberships.length > 0) {
    redirect(showPlans ? "/abonnement" : "/dashboard");
  }

  const pendingInvitations = await listPendingInvitationsForEmail(
    session.user.email,
  );
  const emailFallbackName = session.user.email.split("@")[0] ?? "";
  const initialDisplayName =
    session.user.name.trim().toLowerCase() ===
      emailFallbackName.trim().toLowerCase() ||
    session.user.name === "Utilisateur"
      ? ""
      : session.user.name;

  return (
    <WorkspaceShell trail={[{ label: "Configuration initiale" }]}>
      <section className="max-w-3xl">
        <p className="am-kicker">Première mise en route</p>
        <h1 className="mt-4 text-4xl font-semibold tracking-[-0.045em] sm:text-5xl">
          Comment devons-nous vous appeler ?
        </h1>
        <p className="mt-4 max-w-2xl leading-7 text-[#8793a8]">
          Le compte <span className="text-[#c5cedd]">{session.user.email}</span>{" "}
          est vérifié. Indiquez le nom à afficher. L’étape suivante sera
          d’ajouter l’adresse de votre site.
        </p>
      </section>

      <PendingInvitations
        invitations={pendingInvitations.map((invitation) => ({
          id: invitation.id,
          organizationName: invitation.organizationName,
          roleLabel: organizationRoleLabel(invitation.role),
        }))}
      />

      <section className="am-panel mt-10 max-w-3xl p-6 sm:p-8">
        <div className="grid gap-6 sm:grid-cols-[150px_1fr]">
          <div>
            <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#627087]">
              Étape 01 / 01
            </p>
            <div className="mt-4 h-px w-12 bg-[#6d7cff]" />
          </div>
          <div>
            <h2 className="text-2xl font-semibold tracking-[-0.03em]">
              Votre identité
            </h2>
            <p className="mt-3 leading-7 text-[#7f8a9f]">
              Ce nom apparaît dans votre espace. Ensuite, ajoutez votre site :
              le premier audit peut démarrer tout de suite, sans modification
              DNS.
            </p>
            <OrganizationForm
              showPlans={showPlans}
              initialDisplayName={initialDisplayName}
            />
          </div>
        </div>
      </section>
    </WorkspaceShell>
  );
}
