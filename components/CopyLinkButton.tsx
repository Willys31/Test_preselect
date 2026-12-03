"use client";

import { useState } from "react";

export function CopyLinkButton({ text, label = "Copier le lien" }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      window.prompt("Copiez le lien :", text);
    }
  };
  return (
    <button
      type="button"
      onClick={copy}
      className="rounded-lg border border-zinc-300 bg-white px-2.5 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
    >
      {copied ? "Copié ✓" : label}
    </button>
  );
}
