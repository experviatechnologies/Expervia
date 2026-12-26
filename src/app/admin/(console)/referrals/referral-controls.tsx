"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  creditReferral,
  reassignReferral,
  setReferralCodeStatus,
  setSteward,
  setReferralStatus,
  type ActionResult,
} from "./actions";

const btn =
  "border-eten-line text-eten-ink hover:bg-eten-hover inline-flex h-8 items-center rounded-lg border px-2.5 text-[12.5px] font-semibold transition-colors disabled:opacity-50";
const primary =
  "bg-eten-accent inline-flex h-9 items-center rounded-lg px-3.5 text-[13px] font-bold text-white transition-opacity hover:opacity-90 disabled:opacity-50";
const field =
  "border-eten-line bg-eten-panel-hi text-eten-ink h-9 rounded-lg border px-2.5 text-[13px]";

/** Ask for the reason every correction needs; null when cancelled. */
function askReason(question: string, min = 10): string | null {
  const r = window.prompt(
    `${question}\n\nReason (at least ${min} characters):`,
  );
  if (r === null) return null;
  return r.trim();
}

function useRun() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const run = (work: () => Promise<ActionResult>) =>
    start(async () => {
      setError(null);
      const res = await work();
      if (!res.ok) setError(res.error);
      else router.refresh();
    });
  return { pending, error, run };
}

function ErrorText({ error }: { error: string | null }) {
  return error ? (
    <p role="alert" className="text-destructive mt-1 text-xs">
      {error}
    </p>
  ) : null;
}

/** Approve / void / restore one referral. */
export function ReferralStatusButtons({
  attributionId,
  status,
}: {
  attributionId: string;
  status: "active" | "under_review" | "void";
}) {
  const { pending, error, run } = useRun();
  const act = (to: "active" | "void", question: string) => {
    const reason = askReason(question);
    if (reason === null) return;
    run(() => setReferralStatus({ attributionId, status: to, reason }));
  };
  return (
    <div>
      <div className="flex flex-wrap gap-1.5">
        {status === "under_review" && (
          <button
            type="button"
            disabled={pending}
            className={btn}
            onClick={() =>
              act(
                "active",
                "Approve this referral so it counts for the leader?",
              )
            }
          >
            Approve
          </button>
        )}
        {status !== "void" ? (
          <button
            type="button"
            disabled={pending}
            className={btn}
            onClick={() =>
              act("void", "Void this referral? It will stop counting.")
            }
          >
            Void
          </button>
        ) : (
          <button
            type="button"
            disabled={pending}
            className={btn}
            onClick={() => act("active", "Restore this referral?")}
          >
            Restore
          </button>
        )}
      </div>
      <ErrorText error={error} />
    </div>
  );
}

/** Move a referral to another Pod Leader. */
export function ReassignReferral({
  attributionId,
  leaders,
}: {
  attributionId: string;
  currentReferrerId: string;
  leaders: ReferrerOption[];
}) {
  const { pending, error, run } = useRun();
  const [to, setTo] = useState("");
  const listId = `referrers-${attributionId}`;
  return (
    <div>
      <div className="flex flex-wrap items-center gap-1.5">
        <input
          aria-label="Move credit to (email or referral code)"
          placeholder="Move credit to: email or code"
          value={to}
          list={listId}
          onChange={(e) => setTo(e.target.value)}
          className={field + " h-8 w-[220px] text-[12.5px]"}
        />
        <ReferrerSuggestions id={listId} leaders={leaders} />
        <button
          type="button"
          className={btn}
          disabled={pending || !to.trim()}
          onClick={() => {
            const reason = askReason(`Give this referral to ${to.trim()}?`);
            if (reason === null) return;
            run(() =>
              reassignReferral({ attributionId, newReferrer: to, reason }),
            );
          }}
        >
          Move
        </button>
      </div>
      <ErrorText error={error} />
    </div>
  );
}

export type ReferrerOption = { id: string; name: string; code: string };

/** Pod Leaders' codes as suggestions; any member's email or code works. */
function ReferrerSuggestions({
  id,
  leaders,
}: {
  id: string;
  leaders: ReferrerOption[];
}) {
  return (
    <datalist id={id}>
      {leaders.map((l) => (
        <option key={l.id} value={l.code}>
          {l.name} (Pod Leader)
        </option>
      ))}
    </datalist>
  );
}

/** Pause or restore a leader's link. */
/** Copies a leader's full referral link. */
export function CopyLinkButton({ url }: { url: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  }
  return (
    <button
      type="button"
      onClick={copy}
      className={btn}
      aria-label={`Copy ${url}`}
    >
      {copied ? "Copied" : "Copy"}
    </button>
  );
}

export function ReferralCodeToggle({
  codeId,
  status,
}: {
  codeId: string;
  status: "active" | "suspended";
}) {
  const { pending, error, run } = useRun();
  const to = status === "active" ? "suspended" : "active";
  return (
    <div>
      <button
        type="button"
        className={btn}
        disabled={pending}
        onClick={() => {
          const reason = askReason(
            to === "suspended"
              ? "Pause this leader's link? New sign-ups through it won't count."
              : "Turn this leader's link back on?",
            5,
          );
          if (reason === null) return;
          run(() => setReferralCodeStatus({ codeId, status: to, reason }));
        }}
      >
        {to === "suspended" ? "Pause link" : "Turn on"}
      </button>
      <ErrorText error={error} />
    </div>
  );
}

/** Credit a leader by hand with a member the link missed. */
export function ManualCreditForm({ leaders }: { leaders: ReferrerOption[] }) {
  const { pending, error, run } = useRun();
  const [email, setEmail] = useState("");
  const [referrer, setReferrer] = useState("");
  const [reason, setReason] = useState("");
  const [saved, setSaved] = useState(false);

  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        setSaved(false);
        run(async () => {
          const res = await creditReferral({
            memberEmail: email,
            referrer,
            reason,
          });
          if (res.ok) {
            setEmail("");
            setReferrer("");
            setReason("");
            setSaved(true);
          }
          return res;
        });
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-eten-ink-muted flex flex-col gap-1 text-[12px] font-semibold">
          Member&apos;s email
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className={field}
          />
        </label>
        <label className="text-eten-ink-muted flex flex-col gap-1 text-[12px] font-semibold">
          Credit to (their email or referral code)
          <input
            required
            value={referrer}
            list="manual-credit-referrers"
            onChange={(e) => setReferrer(e.target.value)}
            placeholder="e.g. ada@example.com or ET-7KQ3MX"
            className={field}
          />
          <ReferrerSuggestions id="manual-credit-referrers" leaders={leaders} />
        </label>
      </div>
      <label className="text-eten-ink-muted flex flex-col gap-1 text-[12px] font-semibold">
        Reason (at least 10 characters)
        <input
          required
          minLength={10}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="e.g. Joined on another phone after Ada shared her link"
          className={field}
        />
      </label>
      <div className="flex items-center gap-3">
        <button type="submit" disabled={pending} className={primary}>
          {pending ? "Saving…" : "Credit referral"}
        </button>
        {saved && (
          <span className="text-eten-verified text-[13px] font-semibold">
            Credited.
          </span>
        )}
      </div>
      <ErrorText error={error} />
    </form>
  );
}

/** Hand someone to another Pod Leader to look after (credit unchanged). */
export function ChangeSteward({
  attributionId,
  currentStewardId,
  leaders,
}: {
  attributionId: string;
  currentStewardId: string | null;
  leaders: { id: string; name: string }[];
}) {
  const { pending, error, run } = useRun();
  const [to, setTo] = useState("");
  const options = leaders.filter((l) => l.id !== currentStewardId);
  if (options.length === 0) return null;
  return (
    <div>
      <div className="flex flex-wrap items-center gap-1.5">
        <select
          aria-label="New steward"
          value={to}
          onChange={(e) => setTo(e.target.value)}
          className={field + " h-8 text-[12.5px]"}
        >
          <option value="">New steward…</option>
          {options.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </select>
        <button
          type="button"
          className={btn}
          disabled={pending || !to}
          onClick={() => {
            const leader = options.find((l) => l.id === to);
            const reason = askReason(
              `Ask ${leader?.name ?? "this leader"} to look after this person? The referral credit stays where it is.`,
            );
            if (reason === null) return;
            run(() => setSteward({ attributionId, stewardId: to, reason }));
          }}
        >
          Hand over
        </button>
      </div>
      <ErrorText error={error} />
    </div>
  );
}
