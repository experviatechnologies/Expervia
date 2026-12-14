"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { UserCheck } from "lucide-react";

type RunResult =
  | {
      ok: true;
      activated: number;
      emailed: number;
      skipped: number;
      failed: { memberId: string; error: string }[];
      remaining: number;
    }
  | { ok: false; error: string };

type Action = (input: {
  memberIds?: string[];
  next?: boolean;
}) => Promise<RunResult>;

/**
 * "Activate account" for one person (memberId), or "Activate all" for every
 * never-activated account (bulkCount). Bulk runs in small chunks, calling the
 * server again until none are left, and shows progress. Each person gets an
 * email that their account is active, with a link to set a password.
 */
export function ActivateAccountsButton({
  action,
  memberId,
  bulkCount,
  className,
  label,
}: {
  action: Action;
  memberId?: string;
  bulkCount?: number;
  className?: string;
  label?: string;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const bulk = !memberId;

  if (bulk && !bulkCount) return null;

  function run() {
    const question = bulk
      ? `Activate all ${bulkCount} accounts that were never activated? Each person is emailed that their account is active, with a link to set a password. They count toward the member-details figures only once they sign in themselves.`
      : "Activate this account now? The person is emailed that their account is active, with a link to set a password.";
    if (!window.confirm(question)) return;
    setError(null);

    start(async () => {
      let activated = 0;
      let emailed = 0;
      const problems: string[] = [];
      for (;;) {
        const res = await action(
          bulk ? { next: true } : { memberIds: [memberId!] },
        );
        if (!res.ok) {
          setError(res.error);
          break;
        }
        activated += res.activated;
        emailed += res.emailed;
        problems.push(...res.failed.map((f) => f.error));
        setStatus(
          bulk
            ? `Activated ${activated} so far, ${res.remaining} to go…`
            : null,
        );
        // Stop when done, for a single person, or if a round made no
        // progress (everything left failed), so it can't loop forever.
        if (!bulk || res.remaining === 0 || res.activated === 0) break;
      }
      setStatus(
        `Activated ${activated} account${activated === 1 ? "" : "s"}, ${emailed} email${emailed === 1 ? "" : "s"} sent.` +
          (problems.length
            ? ` ${problems.length} problem${problems.length === 1 ? "" : "s"}: ${problems[0]}`
            : ""),
      );
      router.refresh();
    });
  }

  return (
    <div className="flex flex-col items-start gap-1.5">
      <button
        type="button"
        onClick={run}
        disabled={pending}
        className={
          className ??
          "bg-eten-accent inline-flex h-9 items-center gap-2 rounded-lg px-3.5 text-[13px] font-bold text-white transition-opacity hover:opacity-90 disabled:opacity-60"
        }
      >
        <UserCheck className="size-4" strokeWidth={2} aria-hidden />
        {pending
          ? "Activating…"
          : (label ??
            (bulk ? `Activate all (${bulkCount})` : "Activate account"))}
      </button>
      {(status || error) && (
        <p
          role="status"
          className={`text-xs ${error ? "text-red-600" : "opacity-80"}`}
        >
          {error ?? status}
        </p>
      )}
    </div>
  );
}
