import { redirect } from "next/navigation";
import { getCurrentMember } from "@/lib/auth";
import { createSupabaseServerClient } from "@/lib/supabase-server";
import { getSupabaseAdmin } from "@/lib/supabase";
import { needsDetails } from "@/lib/eten/member-details-server";
import { AppNav, type NavPod } from "./app-nav";
import { InstallAppPrompt } from "@/components/shared/install-app-prompt";

/**
 * Shell for the ETEN member app: persistent navigation (Feed · Explore Pods ·
 * Messages · Notifications · My Profile) around every signed-in page.
 *
 * Gates the whole app in one place (defence-in-depth — each page still verifies
 * itself):
 *   - no session          → /signin
 *   - confirmed, non-ops, no primary pod → /onboarding (first-run setup)
 *   - confirmed, non-ops, details missing → /onboarding/details
 * Operations skip onboarding; unconfirmed members pass through so /dashboard can
 * show them the "confirm your email" notice.
 */
export default async function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const member = await getCurrentMember();
  if (!member) redirect("/signin");

  // Suspended / deactivated members can't use the app — they see the notice.
  if (member.status !== "active") redirect("/suspended");

  const supabase = await createSupabaseServerClient();

  if (member.role !== "operations" && member.emailConfirmed) {
    const { data: profile } = await supabase
      .from("profiles")
      .select("primary_specialization_pod_id")
      .eq("member_id", member.id)
      .maybeSingle();
    if (!profile?.primary_specialization_pod_id) redirect("/onboarding");
    // Required details (phone, location, job title, experience, CV, consent)
    // for every member, new and existing, before using the app (7 Nov 2026).
    if (await needsDetails(member.id)) redirect("/onboarding/details");
  }

  // Unread badges for the nav.
  const { count: unreadNotifications } = await supabase
    .from("notifications")
    .select("*", { count: "exact", head: true })
    .eq("recipient_id", member.id)
    .eq("is_read", false);

  const badges: Record<string, number> = {};
  if (unreadNotifications && unreadNotifications > 0) {
    badges["/notifications"] = unreadNotifications;
  }

  // The member's pods, shown as channels in the rail.
  const { data: podRows } = await supabase
    .from("pod_memberships")
    .select("role_in_pod, pods(name, slug, is_main)")
    .eq("member_id", member.id);

  const pods: NavPod[] = (podRows ?? [])
    .map((row) => {
      const r = row as unknown as {
        role_in_pod: NavPod["role"];
        pods: { name: string; slug: string; is_main: boolean } | null;
      };
      return r.pods && !r.pods.is_main
        ? { name: r.pods.name, slug: r.pods.slug, role: r.role_in_pod }
        : null;
    })
    .filter((p): p is NavPod => p !== null)
    .sort((a, b) => a.name.localeCompare(b.name));

  const isPodLeader = pods.some(
    (p) => p.role === "lead" || p.role === "co_lead",
  );

  // Former leaders keep "My referrals": their code stays (paused) and they may
  // still look after people they brought in. Referral tables have no RLS
  // policies, so read the member's own code row on the server.
  let hasReferrals = isPodLeader;
  if (!hasReferrals) {
    const { data: code } = await getSupabaseAdmin()
      .from("referral_codes")
      .select("id")
      .eq("member_id", member.id)
      .maybeSingle();
    hasReferrals = Boolean(code);
  }

  return (
    <div className="min-h-screen" data-app-surface>
      <AppNav
        memberName={member.fullName}
        email={member.email}
        isOps={member.role === "operations"}
        isPodLeader={isPodLeader}
        hasReferrals={hasReferrals}
        badges={badges}
        pods={pods}
      />
      <div className="md:pl-64">
        <main className="bg-eten-canvas min-h-screen pb-24 md:pb-0">
          {children}
        </main>
      </div>
      <InstallAppPrompt aboveBottomNav />
    </div>
  );
}
