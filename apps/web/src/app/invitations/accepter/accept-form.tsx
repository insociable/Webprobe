"use client";

import { useActionState } from "react";
import {
  acceptInvitationTokenAction,
  type AcceptInvitationState,
} from "./actions";

const initialState: AcceptInvitationState = { error: null };

export function AcceptInvitationForm({ token }: { token: string }) {
  const [state, formAction, pending] = useActionState(
    acceptInvitationTokenAction,
    initialState,
  );

  return (
    <form action={formAction} className="mt-8 space-y-4">
      <input type="hidden" name="jeton" value={token} />
      <button className="am-button-primary" disabled={pending || !token}>
        Accepter l’invitation
      </button>
      {state.error ? (
        <p role="alert" className="text-sm text-amber-200">
          {state.error}
        </p>
      ) : null}
    </form>
  );
}
