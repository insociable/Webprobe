"use server";

import {
  MembershipIdSchema,
  OrganizationInvitationIdSchema,
  OrganizationInviteEmailSchema,
  OrganizationReadSchema,
  OrganizationRoleSchema,
} from "@agency-saas/contracts";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireCurrentSession } from "@/lib/current-session";
import {
  acceptOrganizationInvitationById,
  changeOrganizationMemberRole,
  inviteOrganizationMember,
  OrganizationInvitationError,
  removeOrganizationMember,
  resendOrganizationInvitation,
  revokeOrganizationInvitation,
} from "@/lib/organization-invitations";
import { OrganizationAccessError } from "@/lib/organization-site-service";
import { getOrganizationSeatLimit } from "@/lib/organization-seats";

export type TeamActionState = {
  error: string | null;
  message: string | null;
};

async function teamError(
  error: unknown,
  organizationId?: string,
): Promise<TeamActionState> {
  if (error instanceof OrganizationAccessError) {
    return { error: "Accès à l’organisation refusé.", message: null };
  }
  if (error instanceof OrganizationInvitationError) {
    switch (error.code) {
      case "forbidden":
        return {
          error: "Vous n’êtes pas autorisé à gérer l’équipe.",
          message: null,
        };
      case "already-member":
        return {
          error: "Cette adresse appartient déjà à l’équipe.",
          message: null,
        };
      case "already-invited":
        return {
          error: "Une invitation est déjà en attente pour cette adresse.",
          message: null,
        };
      case "seat-limit": {
        const limit = organizationId
          ? await getOrganizationSeatLimit(organizationId)
          : 5;
        return {
          error: `Cette organisation a atteint sa limite de ${limit} membres. Les invitations en attente comptent dans cette limite.`,
          message: null,
        };
      }
      case "rate-limited":
        return {
          error: "Trop de demandes. Réessayez dans quelques minutes.",
          message: null,
        };
      case "owner-org-protected":
        return {
          error:
            "L’organisation propriétaire du service ne peut pas recevoir de membres.",
          message: null,
        };
      case "last-owner":
        return {
          error:
            "Le dernier propriétaire ne peut pas être retiré ni rétrogradé.",
          message: null,
        };
      case "owner-protected":
        return {
          error: "Le compte propriétaire du service est protégé.",
          message: null,
        };
      case "not-found":
      case "invalid":
        return { error: "Invitation ou membre introuvable.", message: null };
      default:
        return {
          error: "Impossible de mettre à jour l’équipe pour le moment.",
          message: null,
        };
    }
  }
  return {
    error: "Impossible de mettre à jour l’équipe pour le moment.",
    message: null,
  };
}

export async function inviteMemberAction(
  organizationId: string,
  _previous: TeamActionState,
  formData: FormData,
): Promise<TeamActionState> {
  void _previous;
  if (!OrganizationReadSchema.shape.id.safeParse(organizationId).success) {
    return { error: "Organisation invalide.", message: null };
  }
  const email = OrganizationInviteEmailSchema.safeParse(formData.get("email"));
  const role = OrganizationRoleSchema.safeParse(formData.get("role"));
  if (!email.success || !role.success) {
    return { error: "Adresse e-mail ou rôle invalide.", message: null };
  }
  const session = await requireCurrentSession();
  try {
    await inviteOrganizationMember({
      actorUserId: session.user.id,
      organizationId,
      email: email.data,
      role: role.data,
    });
  } catch (error) {
    return teamError(error, organizationId);
  }
  revalidatePath(`/organizations/${organizationId}/equipe`);
  return { error: null, message: "Invitation envoyée." };
}

export async function resendInvitationAction(
  organizationId: string,
  invitationId: string,
): Promise<TeamActionState> {
  if (
    !OrganizationReadSchema.shape.id.safeParse(organizationId).success ||
    !OrganizationInvitationIdSchema.safeParse(invitationId).success
  ) {
    return { error: "Invitation introuvable.", message: null };
  }
  const session = await requireCurrentSession();
  try {
    await resendOrganizationInvitation({
      actorUserId: session.user.id,
      organizationId,
      invitationId,
    });
  } catch (error) {
    return teamError(error, organizationId);
  }
  revalidatePath(`/organizations/${organizationId}/equipe`);
  return { error: null, message: "Invitation renvoyée." };
}

export async function revokeInvitationAction(
  organizationId: string,
  invitationId: string,
): Promise<TeamActionState> {
  if (
    !OrganizationReadSchema.shape.id.safeParse(organizationId).success ||
    !OrganizationInvitationIdSchema.safeParse(invitationId).success
  ) {
    return { error: "Invitation introuvable.", message: null };
  }
  const session = await requireCurrentSession();
  try {
    await revokeOrganizationInvitation({
      actorUserId: session.user.id,
      organizationId,
      invitationId,
    });
  } catch (error) {
    return teamError(error, organizationId);
  }
  revalidatePath(`/organizations/${organizationId}/equipe`);
  return { error: null, message: "Invitation révoquée." };
}

export async function changeMemberRoleAction(
  organizationId: string,
  membershipId: string,
  _previous: TeamActionState,
  formData: FormData,
): Promise<TeamActionState> {
  void _previous;
  if (
    !OrganizationReadSchema.shape.id.safeParse(organizationId).success ||
    !MembershipIdSchema.safeParse(membershipId).success
  ) {
    return { error: "Membre introuvable.", message: null };
  }
  const role = OrganizationRoleSchema.safeParse(formData.get("role"));
  if (!role.success) {
    return { error: "Rôle invalide.", message: null };
  }
  const session = await requireCurrentSession();
  try {
    await changeOrganizationMemberRole({
      actorUserId: session.user.id,
      organizationId,
      membershipId,
      role: role.data,
    });
  } catch (error) {
    return teamError(error, organizationId);
  }
  revalidatePath(`/organizations/${organizationId}/equipe`);
  return { error: null, message: "Rôle mis à jour." };
}

export async function removeMemberAction(
  organizationId: string,
  membershipId: string,
): Promise<TeamActionState> {
  if (
    !OrganizationReadSchema.shape.id.safeParse(organizationId).success ||
    !MembershipIdSchema.safeParse(membershipId).success
  ) {
    return { error: "Membre introuvable.", message: null };
  }
  const session = await requireCurrentSession();
  try {
    await removeOrganizationMember({
      actorUserId: session.user.id,
      organizationId,
      membershipId,
    });
  } catch (error) {
    return teamError(error, organizationId);
  }
  revalidatePath(`/organizations/${organizationId}/equipe`);
  revalidatePath("/dashboard");
  revalidatePath("/equipe");
  return { error: null, message: "Membre retiré." };
}

export async function acceptPendingInvitationAction(
  invitationId: string,
): Promise<TeamActionState> {
  if (!OrganizationInvitationIdSchema.safeParse(invitationId).success) {
    return {
      error: "Cette invitation ne peut pas être acceptée.",
      message: null,
    };
  }
  const session = await requireCurrentSession();
  try {
    await acceptOrganizationInvitationById({
      userId: session.user.id,
      userEmail: session.user.email,
      invitationId,
    });
  } catch (error) {
    if (
      error instanceof OrganizationInvitationError &&
      error.code === "rate-limited"
    ) {
      return {
        error: "Trop de tentatives. Réessayez dans quelques minutes.",
        message: null,
      };
    }
    return {
      error: "Cette invitation ne peut pas être acceptée.",
      message: null,
    };
  }
  revalidatePath("/dashboard");
  revalidatePath("/equipe");
  redirect("/dashboard");
}
