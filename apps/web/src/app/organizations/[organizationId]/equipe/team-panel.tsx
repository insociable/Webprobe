"use client";

import { useActionState } from "react";
import {
  changeMemberRoleAction,
  inviteMemberAction,
  removeMemberAction,
  resendInvitationAction,
  revokeInvitationAction,
  type TeamActionState,
} from "./actions";

const initialState: TeamActionState = { error: null, message: null };

type Member = {
  membershipId: string;
  email: string;
  displayName: string;
  role: "owner" | "admin" | "member";
};

type Invitation = {
  id: string;
  email: string;
  role: "owner" | "admin" | "member";
  expiresAt: string;
};

const ROLE_LABELS = {
  owner: "Propriétaire",
  admin: "Administrateur",
  member: "Membre",
} as const;

export function TeamPanel({
  organizationId,
  actorRole,
  members,
  invitations,
}: {
  organizationId: string;
  actorRole: "owner" | "admin" | "member";
  members: Member[];
  invitations: Invitation[];
}) {
  const inviteAction = inviteMemberAction.bind(null, organizationId);
  const [inviteState, inviteFormAction, invitePending] = useActionState(
    inviteAction,
    initialState,
  );
  const canManage = actorRole === "owner" || actorRole === "admin";

  return (
    <div className="space-y-8">
      {canManage ? (
        <section className="am-panel p-6">
          <h2 className="text-xl font-semibold">Inviter un membre</h2>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-[#8793a8]">
            L’invitation est envoyée par e-mail. Le lien expire au bout de 7
            jours et ne peut servir qu’une fois.
          </p>
          <form
            action={inviteFormAction}
            className="mt-5 grid gap-4 md:grid-cols-[1fr_180px_auto] md:items-end"
          >
            <label className="text-sm text-white/55">
              Adresse e-mail
              <input
                name="email"
                type="email"
                required
                maxLength={254}
                className="am-field mt-2"
              />
            </label>
            <label className="text-sm text-white/55">
              Rôle
              <select
                name="role"
                defaultValue="member"
                className="am-field mt-2"
              >
                <option value="member">Membre</option>
                <option value="admin">Administrateur</option>
                {actorRole === "owner" ? (
                  <option value="owner">Propriétaire</option>
                ) : null}
              </select>
            </label>
            <button
              className="am-button-primary"
              disabled={invitePending}
              type="submit"
            >
              Envoyer l’invitation
            </button>
          </form>
          {inviteState.error ? (
            <p role="alert" className="mt-3 text-sm text-amber-200">
              {inviteState.error}
            </p>
          ) : null}
          {inviteState.message ? (
            <p role="status" className="mt-3 text-sm text-emerald-200">
              {inviteState.message}
            </p>
          ) : null}
        </section>
      ) : null}

      <section className="am-panel p-6">
        <h2 className="text-xl font-semibold">Membres</h2>
        <ul className="mt-5 divide-y divide-[#242d40]">
          {members.map((member) => (
            <li
              key={member.membershipId}
              className="flex flex-col gap-3 py-4 md:flex-row md:items-center md:justify-between"
            >
              <div>
                <p className="font-medium">{member.displayName}</p>
                <p className="text-sm text-[#8793a8]">{member.email}</p>
              </div>
              {canManage ? (
                <MemberControls
                  organizationId={organizationId}
                  actorRole={actorRole}
                  member={member}
                />
              ) : (
                <p className="text-sm text-[#aab5c9]">
                  {ROLE_LABELS[member.role]}
                </p>
              )}
            </li>
          ))}
        </ul>
      </section>

      {canManage ? (
        <section className="am-panel p-6">
          <h2 className="text-xl font-semibold">Invitations en attente</h2>
          {invitations.length === 0 ? (
            <p className="mt-3 text-sm text-[#8793a8]">
              Aucune invitation en attente.
            </p>
          ) : (
            <ul className="mt-5 divide-y divide-[#242d40]">
              {invitations.map((invitation) => (
                <InvitationRow
                  key={invitation.id}
                  organizationId={organizationId}
                  invitation={invitation}
                />
              ))}
            </ul>
          )}
        </section>
      ) : null}
    </div>
  );
}

function MemberControls({
  organizationId,
  actorRole,
  member,
}: {
  organizationId: string;
  actorRole: "owner" | "admin" | "member";
  member: Member;
}) {
  const roleAction = changeMemberRoleAction.bind(
    null,
    organizationId,
    member.membershipId,
  );
  const [roleState, roleFormAction, rolePending] = useActionState(
    roleAction,
    initialState,
  );
  const canEdit =
    actorRole === "owner" || (actorRole === "admin" && member.role !== "owner");

  return (
    <div className="flex flex-col items-start gap-2 md:items-end">
      {canEdit ? (
        <form action={roleFormAction} className="flex flex-wrap gap-2">
          <select
            name="role"
            defaultValue={member.role}
            className="am-field"
            aria-label={`Rôle de ${member.email}`}
          >
            <option value="member">Membre</option>
            <option value="admin">Administrateur</option>
            {actorRole === "owner" ? (
              <option value="owner">Propriétaire</option>
            ) : null}
          </select>
          <button className="am-button-secondary" disabled={rolePending}>
            Mettre à jour
          </button>
          <button
            className="am-button-secondary"
            formAction={async () => {
              await removeMemberAction(organizationId, member.membershipId);
            }}
          >
            Retirer
          </button>
        </form>
      ) : (
        <p className="text-sm text-[#aab5c9]">{ROLE_LABELS[member.role]}</p>
      )}
      {roleState.error ? (
        <p role="alert" className="text-sm text-amber-200">
          {roleState.error}
        </p>
      ) : null}
      {roleState.message ? (
        <p role="status" className="text-sm text-emerald-200">
          {roleState.message}
        </p>
      ) : null}
    </div>
  );
}

function InvitationRow({
  organizationId,
  invitation,
}: {
  organizationId: string;
  invitation: Invitation;
}) {
  return (
    <li className="flex flex-col gap-3 py-4 md:flex-row md:items-center md:justify-between">
      <div>
        <p className="font-medium">{invitation.email}</p>
        <p className="text-sm text-[#8793a8]">
          {ROLE_LABELS[invitation.role]} · expire le{" "}
          {new Intl.DateTimeFormat("fr-FR", {
            dateStyle: "short",
            timeStyle: "short",
          }).format(new Date(invitation.expiresAt))}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <form
          action={async () => {
            await resendInvitationAction(organizationId, invitation.id);
          }}
        >
          <button className="am-button-secondary">Renvoyer</button>
        </form>
        <form
          action={async () => {
            await revokeInvitationAction(organizationId, invitation.id);
          }}
        >
          <button className="am-button-secondary">Révoquer</button>
        </form>
      </div>
    </li>
  );
}
