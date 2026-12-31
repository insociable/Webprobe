import Link from "next/link";
import { ProductMark } from "@/components/product-mark";
import { WorkspaceShell } from "@/components/product-shell";
import { getCurrentSession } from "@/lib/current-session";
import { AcceptInvitationForm } from "./accept-form";

function InvitationCopy({
  token,
  signedIn,
}: {
  token: string;
  signedIn: boolean;
}) {
  const signInHref = token
    ? `/sign-in?suite=${encodeURIComponent(`/invitations/accepter?jeton=${token}`)}`
    : "/sign-in";

  return (
    <section className="max-w-2xl">
      <p className="am-kicker">Invitation</p>
      <h1 className="mt-4 text-4xl font-semibold tracking-[-0.045em]">
        Rejoindre une organisation
      </h1>
      <p className="mt-4 leading-7 text-[#8793a8]">
        Connectez-vous avec l’adresse e-mail invitée, puis confirmez
        l’acceptation. Un lien expiré, révoqué ou déjà utilisé ne peut plus
        servir.
      </p>
      {!signedIn ? (
        <p className="mt-8">
          <Link href={signInHref} className="am-button-primary">
            Se connecter pour continuer
          </Link>
        </p>
      ) : (
        <AcceptInvitationForm token={token} />
      )}
    </section>
  );
}

export default async function AcceptInvitationPage({
  searchParams,
}: {
  searchParams: Promise<{ jeton?: string }>;
}) {
  const token = (await searchParams).jeton?.trim() ?? "";
  const session = await getCurrentSession();

  if (!session) {
    return (
      <main className="mx-auto flex min-h-screen max-w-3xl flex-col px-6 py-12">
        <ProductMark />
        <div className="mt-12">
          <InvitationCopy token={token} signedIn={false} />
        </div>
      </main>
    );
  }

  return (
    <WorkspaceShell trail={[{ label: "Invitation" }]}>
      <InvitationCopy token={token} signedIn />
    </WorkspaceShell>
  );
}
