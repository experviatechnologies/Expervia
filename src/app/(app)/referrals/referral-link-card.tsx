"use client";

import { useState } from "react";
import { Check, Copy, Link2, MessageCircle } from "lucide-react";

/** A link in a read-only box with a Copy button. */
export function CopyRow({ label, url }: { label: string; url: string }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard blocked: the link is selectable in the box.
    }
  }

  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-eten-faint text-[12px] font-semibold">{label}</span>
      <div className="flex flex-wrap items-center gap-2">
        <input
          readOnly
          value={url}
          aria-label={label}
          onFocus={(e) => e.currentTarget.select()}
          className="border-eten-line bg-eten-panel-hi text-eten-ink h-10 min-w-0 flex-1 rounded-lg border px-3 font-mono text-[13px]"
        />
        <button
          type="button"
          onClick={copy}
          className="border-eten-line text-eten-ink hover:bg-eten-hover inline-flex h-10 items-center gap-2 rounded-lg border px-3.5 text-[13px] font-semibold transition-colors"
        >
          {copied ? (
            <Check className="text-eten-verified size-4" aria-hidden />
          ) : (
            <Copy className="size-4" aria-hidden />
          )}
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
    </div>
  );
}

/** The leader's own link, ready to copy or share on WhatsApp. */
export function ReferralLinkCard({
  code,
  url,
  mentorshipUrl,
  suspended,
  roleRemoved = false,
}: {
  code: string;
  url: string;
  mentorshipUrl: string;
  suspended: boolean;
  /** Paused because they no longer lead a pod (not by staff). */
  roleRemoved?: boolean;
}) {
  const message = `Join me on ETEN, the Expervia Technology Experts Network. Create your free account here: ${url}`;

  return (
    <section className="bg-eten-panel border-eten-line flex flex-col gap-4 rounded-2xl border p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-eten-ink flex items-center gap-2 text-[17px] font-bold">
            <Link2 className="text-eten-accent size-5" aria-hidden />
            Your referral link
          </h2>
          <p className="text-eten-ink-muted mt-1 text-[13px]">
            Share it with people you want to bring into ETEN. Anyone who signs
            up within 30 days of opening it is counted as yours.
          </p>
        </div>
        <span className="border-eten-line text-eten-ink-muted rounded-md border px-2 py-1 font-mono text-[12px] tracking-wide">
          {code}
        </span>
      </div>

      {suspended ? (
        <p className="border-trk-warn/30 bg-trk-warn-soft text-trk-warn rounded-xl border px-4 py-3 text-sm">
          {roleRemoved ? (
            <>
              You no longer lead a pod, so your link is paused and new sign-ups
              through it aren&apos;t counted. You can still follow and check in
              on the people below. It comes back if you lead a pod again.
            </>
          ) : (
            <>
              Your link is paused, so new sign-ups through it aren&apos;t
              counted. Contact the ETEN team if you think this is a mistake.
            </>
          )}
        </p>
      ) : (
        <>
          <CopyRow label="ETEN sign-up" url={url} />
          <CopyRow label="Mentorship sign-up" url={mentorshipUrl} />
          <a
            href={`https://wa.me/?text=${encodeURIComponent(message)}`}
            target="_blank"
            rel="noopener noreferrer"
            className="bg-eten-accent inline-flex h-10 items-center gap-2 self-start rounded-lg px-4 text-[13px] font-bold text-white transition-opacity hover:opacity-90"
          >
            <MessageCircle className="size-4" aria-hidden />
            Share on WhatsApp
          </a>
        </>
      )}
    </section>
  );
}
