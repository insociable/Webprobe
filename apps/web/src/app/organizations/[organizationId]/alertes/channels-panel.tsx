"use client";

import { useActionState } from "react";
import {
  createChannelAction,
  deleteChannelAction,
  testChannelAction,
  type ChannelActionState,
} from "./actions";

const initialState: ChannelActionState = {
  error: null,
  message: null,
  hmacSecretOnce: null,
};

type MemberView = {
  userId: string;
  email: string;
  displayName: string;
};

type ChannelView = {
  id: string;
  kind: string;
  name: string;
  enabled: boolean;
  destinationHint: string | null;
  emailMemberUserIds: string[];
  alertIncidentOpen: boolean;
  alertIncidentClose: boolean;
  alertTlsExpiry: boolean;
  alertScanScoreDrop: boolean;
};

export function ChannelsPanel({
  organizationId,
  canManage,
  members,
  channels,
}: {
  organizationId: string;
  canManage: boolean;
  members: MemberView[];
  channels: ChannelView[];
}) {
  const action = createChannelAction.bind(null, organizationId);
  const [state, formAction, pending] = useActionState(action, initialState);

  return (
    <div className="grid gap-8">
      <section>
        <h2 className="text-xl font-semibold">Canaux existants</h2>
        {channels.length === 0 ? (
          <p className="mt-3 text-sm text-[#7f8a9f]">Aucun canal configuré.</p>
        ) : (
          <ul className="mt-4 divide-y divide-[#242d40] border-y border-[#242d40]">
            {channels.map((channel) => (
              <li
                key={channel.id}
                className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div>
                  <p className="font-medium">
                    {channel.name} · {channel.kind}
                  </p>
                  <p className="text-sm text-[#7f8a9f]">
                    {channel.destinationHint ??
                      `${channel.emailMemberUserIds.length} destinataire(s)`}
                  </p>
                </div>
                {canManage ? (
                  <div className="flex gap-2">
                    <form
                      action={testChannelAction.bind(
                        null,
                        organizationId,
                        channel.id,
                      )}
                    >
                      <button type="submit" className="am-button-secondary">
                        Tester
                      </button>
                    </form>
                    <form
                      action={deleteChannelAction.bind(
                        null,
                        organizationId,
                        channel.id,
                      )}
                    >
                      <button type="submit" className="am-button-secondary">
                        Supprimer
                      </button>
                    </form>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>

      {canManage ? (
        <form action={formAction} className="am-panel grid gap-4 p-5">
          <h2 className="text-xl font-semibold">Ajouter un canal</h2>
          <label className="grid gap-1 text-sm">
            Nom
            <input
              name="name"
              required
              className="rounded-md border border-[#303a50] bg-[#0d121d] px-3 py-2"
            />
          </label>
          <label className="grid gap-1 text-sm">
            Type
            <select
              name="kind"
              className="rounded-md border border-[#303a50] bg-[#0d121d] px-3 py-2"
              defaultValue="email"
            >
              <option value="email">E-mail</option>
              <option value="webhook">Webhook générique</option>
              <option value="slack">Slack</option>
              <option value="discord">Discord</option>
            </select>
          </label>
          <label className="grid gap-1 text-sm">
            URL (webhook, Slack ou Discord)
            <input
              name="destinationUrl"
              className="rounded-md border border-[#303a50] bg-[#0d121d] px-3 py-2"
              placeholder="https://"
            />
          </label>
          <fieldset className="grid gap-2 text-sm">
            <legend>Destinataires e-mail</legend>
            {members.map((member) => (
              <label key={member.userId} className="flex items-center gap-2">
                <input
                  type="checkbox"
                  name="emailMemberUserIds"
                  value={member.userId}
                />
                {member.displayName} · {member.email}
              </label>
            ))}
          </fieldset>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="alertIncidentOpen" defaultChecked />
            Incident ouvert
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="alertIncidentClose" defaultChecked />
            Incident clos
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="alertTlsExpiry" defaultChecked />
            Certificat TLS bientôt expiré
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="alertScanScoreDrop" />
            Hausse des constats après un scan
          </label>
          {state.error ? (
            <p role="alert" className="text-sm text-amber-200">
              {state.error}
            </p>
          ) : null}
          {state.message ? (
            <p role="status" className="text-sm text-[#51d3a5]">
              {state.message}
            </p>
          ) : null}
          {state.hmacSecretOnce ? (
            <p className="text-sm text-[#dfe5f2]">
              Secret HMAC (affiché une seule fois) :{" "}
              <code>{state.hmacSecretOnce}</code>
            </p>
          ) : null}
          <button
            type="submit"
            className="am-button-primary w-fit"
            disabled={pending}
          >
            Enregistrer le canal
          </button>
        </form>
      ) : (
        <p className="text-sm text-[#7f8a9f]">
          Les membres consultent les canaux. Seuls les propriétaires et
          administrateurs peuvent les modifier.
        </p>
      )}
    </div>
  );
}
