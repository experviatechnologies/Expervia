import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { getCurrentMember } from "@/lib/auth";
import { createSupabaseServerClient } from "@/lib/supabase-server";
import {
  NotificationPreferences,
  type PrefCategory,
} from "./notification-preferences";
import { BlockedMembers, type BlockedRow } from "./blocked-members";
import {
  PushSettings,
  type PushOption,
} from "@/components/shared/push-settings";
import { getMutedPush } from "@/lib/pwa/push-actions";
import { PublicProfileSettings } from "./public-profile-settings";
import { siteConfig } from "@/config/site";

const PUSH_OPTIONS: PushOption[] = [
  {
    key: "message",
    label: "Messages",
    hint: "When someone sends you a direct message",
  },
  {
    key: "mentorship",
    label: "Mentorship",
    hint: "Requests, bookings, Circle updates and payments",
  },
  {
    key: "session_reminder",
    label: "Session reminders",
    hint: "Shortly before a session or live class starts",
  },
  { key: "mention", label: "Mentions", hint: "When someone mentions you" },
  {
    key: "comment",
    label: "Comments",
    hint: "When someone comments on your post",
  },
  {
    key: "reaction",
    label: "Reactions",
    hint: "When someone reacts to your post",
  },
  {
    key: "pod_activity",
    label: "Pod activity",
    hint: "New posts in pods you follow",
  },
];
const PRESALES_OPTION: PushOption = {
  key: "presales",
  label: "Presales",
  hint: "Tracker requests, invitations and reminders",
};

export const metadata: Metadata = {
  title: "Settings",
  robots: { index: false, follow: false },
};

const CATEGORIES: { key: PrefCategory; label: string; hint: string }[] = [
  {
    key: "comment",
    label: "Comments",
    hint: "When someone comments on your post or replies to you",
  },
  {
    key: "reaction",
    label: "Reactions",
    hint: "When someone reacts to your post or comment",
  },
  {
    key: "message",
    label: "Messages",
    hint: "When someone sends you a direct message",
  },
];

export default async function SettingsPage() {
  const member = await getCurrentMember();
  if (!member) redirect("/signin");

  const supabase = await createSupabaseServerClient();

  const [
    { data: prefRows },
    { data: blockRows },
    pushMuted,
    { data: presales },
    { data: publicProfile },
  ] = await Promise.all([
    supabase
      .from("notification_preferences")
      .select("category, mode")
      .eq("member_id", member.id),
    supabase.from("blocks").select("blocked_id").eq("blocker_id", member.id),
    getMutedPush(),
    supabase
      .from("presales_profiles")
      .select("member_id")
      .eq("member_id", member.id)
      .maybeSingle(),
    // Null until SQL 72 (public profiles) has run: the section stays hidden.
    supabase
      .from("profiles")
      .select("public_handle, profile_public")
      .eq("member_id", member.id)
      .maybeSingle(),
  ]);
  const pushOptions =
    presales || member.role === "operations"
      ? [...PUSH_OPTIONS, PRESALES_OPTION]
      : PUSH_OPTIONS;

  // Default is "realtime" (on) when no row exists.
  const modeByCategory = new Map(
    (prefRows ?? []).map((p) => [p.category, p.mode]),
  );
  const prefs = CATEGORIES.map((c) => ({
    ...c,
    enabled: (modeByCategory.get(c.key) ?? "realtime") !== "off",
  }));

  const blockedIds = (blockRows ?? []).map((b) => b.blocked_id);
  const { data: blockedNames } = blockedIds.length
    ? await supabase
        .from("profiles")
        .select("member_id, full_name")
        .in("member_id", blockedIds)
    : { data: [] };
  const nameById = new Map(
    (blockedNames ?? []).map((n) => [n.member_id, n.full_name]),
  );
  const blocked: BlockedRow[] = blockedIds.map((id) => ({
    memberId: id,
    name: nameById.get(id) ?? "A member",
  }));

  return (
    <div className="mx-auto min-h-screen w-full max-w-2xl px-6 py-12">
      <header className="mb-8">
        <Link
          href="/profile"
          className="text-eten-ink-muted hover:text-eten-ink mb-4 inline-flex items-center gap-1.5 text-sm"
        >
          <ArrowLeft className="size-4" />
          Back to profile
        </Link>
        <h1 className="font-display text-headline-md text-eten-ink font-bold">
          Settings
        </h1>
      </header>

      {publicProfile?.public_handle && (
        <section
          id="public-profile"
          className="bg-eten-panel border-eten-line mb-6 scroll-mt-6 rounded-2xl border p-6"
        >
          <h2 className="font-display text-body-lg text-eten-ink mb-1 font-bold">
            Public profile
          </h2>
          <p className="text-eten-ink-muted mb-5 text-sm">
            Your ETEN profile has its own page on the web, so clients, employers
            and collaborators can find you.
          </p>
          <PublicProfileSettings
            initialPublic={publicProfile.profile_public !== false}
            initialHandle={publicProfile.public_handle as string}
            siteUrl={siteConfig.url}
          />
        </section>
      )}

      <section className="bg-eten-panel border-eten-line mb-6 rounded-2xl border p-6">
        <h2 className="font-display text-body-lg text-eten-ink mb-1 font-bold">
          Notifications
        </h2>
        <p className="text-eten-ink-muted mb-5 text-sm">
          Choose what shows up in your notifications.
        </p>
        <NotificationPreferences prefs={prefs} />
      </section>

      <section
        id="device-notifications"
        className="bg-eten-panel border-eten-line mb-6 scroll-mt-6 rounded-2xl border p-6"
      >
        <h2 className="font-display text-body-lg text-eten-ink mb-1 font-bold">
          Phone and computer notifications
        </h2>
        <p className="text-eten-ink-muted mb-5 text-sm">
          Alerts that reach you outside ETEN. Turn them on separately on each
          device you use.
        </p>
        <PushSettings options={pushOptions} muted={pushMuted} />
      </section>

      <section className="bg-eten-panel border-eten-line rounded-2xl border p-6">
        <h2 className="font-display text-body-lg text-eten-ink mb-1 font-bold">
          Blocked members
        </h2>
        <p className="text-eten-ink-muted mb-5 text-sm">
          Blocked members can&apos;t message you, and you can&apos;t message
          them.
        </p>
        <BlockedMembers blocked={blocked} />
      </section>
    </div>
  );
}
