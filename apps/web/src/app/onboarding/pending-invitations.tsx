"use client";

import { useActionState } from "react";
import {
  acceptPendingInvitationAction,
  type TeamActionState,
} from "../organizations/[organizationId]/equipe/actions";

const initialState: TeamActionState = { error: null, message: null };

export function PendingInvitations({
  invitations,
  description = "Vous pouvez rejoindre une organisation sans créer votre propre espace.",
}: {
  invitations: Array<{
    id: string;
    organizationName: string;
    roleLabel: string;
  }>;
  description?: string;
}) {
  if (invitations.length === 0) return null;

  return (
    <section className="am-panel mt-8 max-w-3xl p-6">
      <h2 className="text-xl font-semibold">Invitations en attente</h2>
      <p className="mt-2 text-sm leading-6 text-[#8793a8]">{description}</p>
      <ul className="mt-4 space-y-3">
        {invitations.map((invitation) => (
          <PendingInvitationRow key={invitation.id} invitation={invitation} />
        ))}
      </ul>
    </section>
  );
}

function PendingInvitationRow({
  invitation,
}: {
  invitation: { id: string; organizationName: string; roleLabel: string };
}) {
  const [state, formAction, pending] = useActionState(
    async () => acceptPendingInvitationAction(invitation.id),
    initialState,
  );

  return (
    <li className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
      <p>
        {invitation.organizationName} · {invitation.roleLabel}
      </p>
      <form action={formAction}>
        <button className="am-button-secondary" disabled={pending}>
          Rejoindre
        </button>
      </form>
      {state.error ? (
        <p role="alert" className="text-sm text-amber-200">
          {state.error}
        </p>
      ) : null}
    </li>
  );
}
