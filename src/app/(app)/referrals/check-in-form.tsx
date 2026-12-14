"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { MessageSquarePlus } from "lucide-react";
import { logCheckIn } from "./actions";

/** Log a check-in or note on someone the leader looks after. */
export function CheckInForm({
  attributionId,
  name,
}: {
  attributionId: string;
  name: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<"check_in" | "note">("check_in");
  const [body, setBody] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="text-eten-accent inline-flex items-center gap-1.5 text-[12.5px] font-semibold hover:underline"
      >
        <MessageSquarePlus className="size-4" aria-hidden />
        Log a check-in
      </button>
    );
  }

  return (
    <form
      className="flex w-full flex-col gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          setError(null);
          const res = await logCheckIn({ attributionId, kind, body });
          if (!res.ok) {
            setError(res.error);
            return;
          }
          setBody("");
          setOpen(false);
          router.refresh();
        });
      }}
    >
      <div
        role="radiogroup"
        aria-label="Type"
        className="flex gap-1.5 text-[12.5px] font-semibold"
      >
        {(
          [
            ["check_in", "I got in touch"],
            ["note", "Note"],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            role="radio"
            aria-checked={kind === k}
            onClick={() => setKind(k)}
            className={
              "rounded-full border px-3 py-1 transition-colors " +
              (kind === k
                ? "border-eten-accent bg-eten-accent-soft text-eten-accent"
                : "border-eten-line text-eten-ink-muted hover:bg-eten-hover")
            }
          >
            {label}
          </button>
        ))}
      </div>
      <textarea
        required
        minLength={3}
        maxLength={1000}
        rows={3}
        value={body}
        onChange={(e) => setBody(e.target.value)}
        aria-label={`Check-in for ${name}`}
        placeholder={
          kind === "check_in"
            ? `e.g. Called ${name.split(" ")[0]}, helping with the details form this week`
            : "Anything worth remembering"
        }
        className="border-eten-line bg-eten-panel-hi text-eten-ink w-full rounded-lg border px-3 py-2 text-[13px]"
      />
      <p className="text-eten-faint text-[11.5px]">
        Only you, any leader who looks after {name.split(" ")[0]} later, and the
        ETEN team can read this. {name.split(" ")[0]} can&apos;t.
      </p>
      <div className="flex items-center gap-2">
        <button
          type="submit"
          disabled={pending}
          className="bg-eten-accent inline-flex h-8 items-center rounded-lg px-3 text-[12.5px] font-bold text-white disabled:opacity-50"
        >
          {pending ? "Saving…" : "Save"}
        </button>
        <button
          type="button"
          onClick={() => {
            setOpen(false);
            setError(null);
          }}
          className="text-eten-ink-muted h-8 px-2 text-[12.5px] font-semibold hover:underline"
        >
          Cancel
        </button>
      </div>
      {error && (
        <p role="alert" className="text-destructive text-xs">
          {error}
        </p>
      )}
    </form>
  );
}
