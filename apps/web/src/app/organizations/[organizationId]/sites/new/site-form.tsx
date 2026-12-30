"use client";

import { useActionState, useState } from "react";
import { createSiteAction, type CreateSiteActionState } from "./actions";

const initialState: CreateSiteActionState = { error: null };

export function SiteForm({ organizationId }: { organizationId: string }) {
  const action = createSiteAction.bind(null, organizationId);
  const [state, formAction, pending] = useActionState(action, initialState);
  const [url, setUrl] = useState("");
  const [name, setName] = useState("");

  return (
    <form action={formAction} className="mt-7 space-y-5">
      <label className="block">
        <span className="mb-2 block text-sm font-medium text-white/70">
          Adresse du site
        </span>
        <input
          autoFocus
          required
          inputMode="url"
          name="canonicalUrl"
          value={url}
          onChange={(event) => setUrl(event.target.value)}
          aria-invalid={!!state.error && /URL|site existe/i.test(state.error)}
          aria-describedby={
            state.error ? "site-url-help site-form-error" : "site-url-help"
          }
          placeholder="https://entreprise.example"
          className="am-field text-base"
        />
        <span
          id="site-url-help"
          className="mt-2 block text-xs leading-5 text-white/35"
        >
          Exemple : https://www.votre-commerce.fr — seules les pages publiques
          sont observées.
        </span>
      </label>

      <details className="rounded-lg border border-[#242d40] bg-[#0b1019]">
        <summary className="cursor-pointer list-none px-4 py-3 text-xs font-medium text-[#7f8a9f] [&::-webkit-details-marker]:hidden">
          Nom personnalisé — facultatif ▾
        </summary>
        <div className="border-t border-[#242d40] p-4">
          <label className="block">
            <span className="mb-2 block text-xs text-white/45">
              Nom affiché dans WebProbe
            </span>
            <input
              minLength={2}
              maxLength={160}
              name="name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Par défaut : nom de domaine"
              className="am-field"
            />
          </label>
        </div>
      </details>

      <div className="flex flex-wrap items-center gap-4">
        <button
          disabled={pending}
          className="am-button-primary disabled:cursor-not-allowed disabled:opacity-50"
        >
          {pending ? "Lancement…" : "Lancer l’audit"}
        </button>
        <span className="text-xs text-[#59647a]">
          Sécurité · Performance · SEO · Réseau · Accessibilité
        </span>
      </div>

      {state.error ? (
        <p
          id="site-form-error"
          role="alert"
          className="rounded-lg border border-red-300/20 bg-red-300/[0.06] px-4 py-3 text-sm text-red-100"
        >
          {state.error}
        </p>
      ) : null}
    </form>
  );
}
