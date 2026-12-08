"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { ExternalLink } from "lucide-react";
import { setProfilePublic, setPublicHandle } from "./actions";
import { normalizeHandle, publicProfilePath } from "@/lib/eten/public-profile";

/**
 * "Public profile" in Settings: the on/off switch (on by default) and the
 * profile's address. `siteUrl` is shown in front of the address.
 */
export function PublicProfileSettings({
  initialPublic,
  initialHandle,
  siteUrl,
}: {
  initialPublic: boolean;
  initialHandle: string;
  siteUrl: string;
}) {
  const [isPublic, setIsPublic] = useState(initialPublic);
  const [handle, setHandle] = useState(initialHandle);
  const [draft, setDraft] = useState(initialHandle);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [pending, startTransition] = useTransition();

  const host = siteUrl.replace(/^https?:\/\//, "");
  const preview = normalizeHandle(draft);
  const changed = draft.trim() !== handle;

  function toggle() {
    const next = !isPublic;
    setIsPublic(next);
    setError(null);
    setSaved(false);
    startTransition(async () => {
      const res = await setProfilePublic({ isPublic: next });
      if ("error" in res) {
        setError(res.error);
        setIsPublic(!next);
      }
    });
  }

  function saveHandle(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSaved(false);
    if (!preview) {
      setError(
        "Use 2 to 48 letters, numbers or hyphens, starting with a letter or number.",
      );
      return;
    }
    startTransition(async () => {
      const res = await setPublicHandle({ handle: draft });
      if ("error" in res) {
        setError(res.error);
        return;
      }
      setHandle(res.handle);
      setDraft(res.handle);
      setSaved(true);
    });
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <p className="text-eten-ink text-sm font-medium">
            Show my profile publicly
          </p>
          <p className="text-eten-ink-muted text-xs">
            {isPublic
              ? "Anyone can see it, and it can appear in Google and other search engines."
              : "Hidden. Only signed-in ETEN members can see your profile."}
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={isPublic}
          aria-label="Show my profile publicly"
          disabled={pending}
          onClick={toggle}
          className={`relative h-6 w-11 shrink-0 rounded-full transition-colors disabled:opacity-60 ${
            isPublic ? "bg-eten-accent" : "bg-eten-hover"
          }`}
        >
          <span
            className={`absolute top-0.5 left-0 size-5 rounded-full bg-white transition-transform ${
              isPublic ? "translate-x-5" : "translate-x-0.5"
            }`}
          />
        </button>
      </div>

      {isPublic && (
        <Link
          href={publicProfilePath(handle)}
          target="_blank"
          className="text-eten-accent inline-flex w-fit items-center gap-1.5 text-sm font-semibold hover:underline"
        >
          View my public profile
          <ExternalLink aria-hidden className="size-3.5" />
          <span className="sr-only">(opens in a new tab)</span>
        </Link>
      )}

      <form onSubmit={saveHandle} className="flex flex-col gap-2">
        <label
          htmlFor="public-handle"
          className="text-eten-ink text-sm font-medium"
        >
          Profile address
        </label>
        <div className="flex flex-col gap-2 sm:flex-row">
          <div className="border-eten-line bg-eten-panel-hi focus-within:border-eten-accent focus-within:ring-eten-accent/30 flex min-w-0 flex-1 items-center rounded-xl border text-sm focus-within:ring-2">
            <span className="text-eten-ink-muted shrink-0 pl-3">
              {host}/experts/
            </span>
            <input
              id="public-handle"
              value={draft}
              onChange={(e) => {
                setDraft(e.target.value);
                setSaved(false);
              }}
              maxLength={64}
              autoComplete="off"
              spellCheck={false}
              aria-describedby="public-handle-help"
              className="text-eten-ink min-w-0 flex-1 bg-transparent py-2.5 pr-3 outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={pending || !changed}
            className="bg-eten-accent rounded-xl px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
          >
            Save address
          </button>
        </div>
        <p id="public-handle-help" className="text-eten-ink-muted text-xs">
          {changed && preview && preview !== draft.trim()
            ? `Will be saved as: ${preview}. `
            : ""}
          Letters, numbers and hyphens. Changing it breaks links you have
          already shared.
        </p>
      </form>

      <div aria-live="polite">
        {error && <p className="text-destructive text-sm">{error}</p>}
        {saved && !error && (
          <p className="text-eten-verified text-sm">Address saved.</p>
        )}
      </div>

      <p className="text-eten-ink-muted border-eten-line border-t pt-4 text-xs leading-relaxed">
        Your public profile shows your name, photo, headline, job title,
        location, experience, bio, pod and verified certifications. Your phone
        number, email address and CV are never shown.
      </p>
    </div>
  );
}
