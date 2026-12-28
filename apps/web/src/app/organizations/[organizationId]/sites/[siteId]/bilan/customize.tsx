"use client";

import { useRef, useState } from "react";

export function CustomizeReport() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const job = useRef(0);
  const [hasLogo, setLogo] = useState(false);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  async function readLogo(file?: File) {
    const request = ++job.current;
    setLogo(false);
    setError("");
    if (!file) return;
    if (
      file.size > 1024 * 1024 ||
      !["image/png", "image/jpeg"].includes(file.type)
    ) {
      setError("Choisissez une image PNG ou JPEG de 1 Mo maximum.");
      return;
    }
    try {
      const image = await createImageBitmap(file);
      try {
        const target = canvas.current;
        if (!target || request !== job.current) return;
        const scale = Math.min(1, 640 / image.width, 180 / image.height);
        target.width = Math.max(1, Math.round(scale * image.width));
        target.height = Math.max(1, Math.round(scale * image.height));
        const context = target.getContext("2d");
        if (!context) throw new Error();
        context.drawImage(image, 0, 0, target.width, target.height);
        setLogo(true);
      } finally {
        image.close();
      }
    } catch {
      if (request === job.current)
        setError("Image illisible. Choisissez un autre fichier.");
    }
  }
  return (
    <>
      <details className="am-panel no-print mb-6 p-4">
        <summary className="cursor-pointer font-semibold">
          Ajouter mon logo ou une note client
        </summary>
        <p className="my-4 text-sm leading-6 text-[var(--muted-strong)]">
          Ces éléments restent dans cet onglet et seront intégrés à
          l’impression. Changer de mois ou recharger la page les efface.
        </p>
        <label className="block text-sm">
          Logo PNG ou JPEG · 1 Mo maximum
          <input
            ref={input}
            className="am-field mt-2 max-w-full"
            type="file"
            accept="image/png,image/jpeg"
            onChange={(event) => void readLogo(event.target.files?.[0])}
          />
        </label>
        {error && <p role="alert">{error}</p>}
        {hasLogo && (
          <button
            type="button"
            className="my-2 text-sm underline"
            onClick={() => {
              if (input.current) input.current.value = "";
              void readLogo();
            }}
          >
            Retirer le logo
          </button>
        )}
        <label className="mt-4 block text-sm">
          Note de l’agence
          <textarea
            className="am-field mt-2"
            rows={3}
            maxLength={700}
            value={note}
            onChange={(event) => setNote(event.target.value)}
            placeholder="Intervention réalisée, résultat vérifié, prochaine étape…"
          />
        </label>
      </details>
      <canvas
        ref={canvas}
        hidden={!hasLogo}
        aria-label="Logo de l’agence"
        role="img"
        className="mb-4 h-auto max-h-20 max-w-full"
      />
      {note.trim() && (
        <div className="mb-6">
          <h2 className="mb-2 text-lg font-semibold">Note de l’agence</h2>
          <p className="leading-7 whitespace-pre-wrap [overflow-wrap:anywhere]">
            {note.trim()}
          </p>
        </div>
      )}
    </>
  );
}
