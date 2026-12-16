"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  LayoutDashboard,
  Users,
  Boxes,
  FileText,
  CalendarCheck,
  CalendarDays,
  BadgeCheck,
  IdCard,
  ShieldAlert,
  Tags,
  UserPlus,
  ScrollText,
  GraduationCap,
  Sparkles,
  Mail,
  LogOut,
  Menu,
  X,
  ChevronRight,
  Bell,
  LifeBuoy,
  Share2,
  type LucideIcon,
  BriefcaseBusiness,
  ClipboardCheck,
  Compass,
} from "lucide-react";
import { createSupabaseBrowserClient } from "@/lib/supabase-browser";
import { ThemeToggle } from "@/components/shared/theme-toggle";
import { GlobalSearch } from "@/components/shared/global-search";
import { adminSearch } from "./search-actions";

type NavItem = {
  label: string;
  href?: string;
  Icon: LucideIcon;
  soon?: boolean;
};
type NavGroup = { heading: string; items: NavItem[] };

// Grouped navigation for the console (approved in the Step 1.1 mockup). Items
// without an href are future phases, shown disabled with a "Soon" tag so the
// full shape of the admin is visible: Pods = Phase 4, Identity & Address =
// Phase 6.
const GROUPS: NavGroup[] = [
  {
    heading: "Dashboard",
    items: [
      { label: "Overview", href: "/admin/overview", Icon: LayoutDashboard },
    ],
  },
  {
    heading: "Community",
    items: [
      { label: "Members", href: "/admin/members", Icon: Users },
      {
        label: "Member Details",
        href: "/admin/member-details",
        Icon: ClipboardCheck,
      },
      { label: "Pods", href: "/admin/pods", Icon: Boxes },
      { label: "Referrals", href: "/admin/referrals", Icon: Share2 },
      { label: "Applications", href: "/admin/applications", Icon: FileText },
      {
        label: "Events",
        href: "/admin/site-events",
        Icon: CalendarDays,
      },
      {
        label: "Event Registrations",
        href: "/admin/events",
        Icon: CalendarCheck,
      },
      { label: "Mentorship", href: "/admin/mentorship", Icon: Sparkles },
      {
        label: "Tracker Readiness",
        href: "/admin/tracker-readiness",
        Icon: BriefcaseBusiness,
      },
    ],
  },
  {
    heading: "Trust & Verification",
    items: [
      {
        label: "Certifications",
        href: "/admin/certifications",
        Icon: BadgeCheck,
      },
      {
        label: "Identity & Address",
        href: "/admin/verifications",
        Icon: IdCard,
      },
      { label: "Mentors", href: "/admin/mentors", Icon: GraduationCap },
      { label: "Reports", href: "/admin/reports", Icon: ShieldAlert },
    ],
  },
  {
    heading: "System",
    items: [
      { label: "Send Email", href: "/admin/email", Icon: Mail },
      { label: "Skills Taxonomy", href: "/admin/taxonomy", Icon: Tags },
      { label: "Career Paths", href: "/admin/careers", Icon: Compass },
      { label: "Migration", href: "/admin/migration", Icon: UserPlus },
      { label: "Audit Log", href: "/admin/audit", Icon: ScrollText },
    ],
  },
];

function isActive(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(href + "/");
}

export function AdminShell({
  managerEmail,
  children,
}: {
  managerEmail: string;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  const initials = (managerEmail || "?").trim().charAt(0).toUpperCase();
  const activeGroup = GROUPS.find((g) =>
    g.items.some((i) => i.href && isActive(pathname, i.href)),
  );
  const sectionTitle =
    activeGroup?.items.find((i) => i.href && isActive(pathname, i.href))
      ?.label ?? "Admin";
  const groupHeading = activeGroup?.heading ?? "Dashboard";

  async function signOut() {
    setSigningOut(true);
    const supabase = createSupabaseBrowserClient();
    await supabase.auth.signOut();
    router.push("/admin/login");
    router.refresh();
  }

  const rail = (
    <div className="flex h-full flex-col">
      {/* Brand */}
      <div className="flex flex-col gap-2.5 px-4 pt-5 pb-2">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/expervia-logo.png"
          alt="Expervia Technologies"
          data-app-logo
          className="h-auto w-[150px]"
        />
        <div className="flex items-center gap-2 pl-0.5">
          <span className="text-eten-ink text-[13px] font-bold">ETEN</span>
          <span className="bg-eten-accent-soft text-eten-accent rounded-full px-2 py-[3px] font-mono text-[10px] font-semibold tracking-[0.1em] uppercase">
            Admin console
          </span>
        </div>
      </div>

      {/* Nav */}
      <nav className="scrollbar-subtle flex-1 overflow-y-auto px-3 pt-2 pb-4">
        {GROUPS.map((group) => (
          <div key={group.heading} className="mb-1">
            <h6 className="text-eten-faint mx-2 mt-4 mb-1.5 font-mono text-[10.5px] font-bold tracking-[0.16em] uppercase">
              {group.heading}
            </h6>
            {group.items.map((item) => {
              const active = item.href ? isActive(pathname, item.href) : false;
              const inner = (
                <>
                  <item.Icon
                    className={
                      "size-[17px] shrink-0 " +
                      (active ? "text-eten-accent" : "text-eten-faint")
                    }
                  />
                  <span className="flex-1">{item.label}</span>
                  {item.soon && (
                    <span className="border-eten-line text-eten-faint rounded-[5px] border px-1.5 py-px font-mono text-[9.5px] font-bold tracking-[0.08em]">
                      SOON
                    </span>
                  )}
                </>
              );
              const base =
                "mb-0.5 flex items-center gap-2.5 rounded-[9px] px-2.5 py-2 text-[13.5px] font-semibold";
              if (!item.href) {
                return (
                  <div
                    key={item.label}
                    className={base + " text-eten-faint/70 cursor-default"}
                    aria-disabled="true"
                  >
                    {inner}
                  </div>
                );
              }
              return (
                <Link
                  key={item.label}
                  href={item.href}
                  onClick={() => setOpen(false)}
                  className={
                    base +
                    " " +
                    (active
                      ? "bg-eten-accent-soft text-eten-accent font-bold"
                      : "text-eten-ink-muted hover:bg-eten-hover hover:text-eten-accent")
                  }
                >
                  {inner}
                </Link>
              );
            })}
          </div>
        ))}
      </nav>

      {/* Footer: account card */}
      <div className="border-eten-line bg-eten-panel-hi mx-3 mb-3 flex items-center gap-2.5 rounded-[14px] border p-3">
        <span className="bg-eten-accent grid size-9 shrink-0 place-items-center rounded-full text-sm font-bold text-white">
          {initials}
        </span>
        <div className="min-w-0 flex-1 leading-tight">
          <div className="text-eten-ink truncate text-[13px] font-bold">
            {managerEmail || "Operations"}
          </div>
          <div className="text-eten-ink-muted text-[12px]">Operations</div>
        </div>
        <button
          type="button"
          onClick={signOut}
          disabled={signingOut}
          aria-label="Sign out"
          title="Sign out"
          className="text-eten-ink-muted hover:text-eten-ink hover:bg-eten-hover grid size-9 shrink-0 place-items-center rounded-lg transition-colors disabled:opacity-50"
        >
          <LogOut className="size-[18px]" strokeWidth={1.8} />
        </button>
      </div>
    </div>
  );

  return (
    <div className="bg-eten-canvas text-eten-ink min-h-screen" data-app-surface>
      {/* Desktop sidebar */}
      <aside className="bg-eten-rail border-eten-line-soft fixed inset-y-0 left-0 z-30 hidden w-64 border-r md:block">
        {rail}
      </aside>

      {/* Mobile drawer */}
      {open && (
        <button
          type="button"
          aria-label="Close menu"
          onClick={() => setOpen(false)}
          className="fixed inset-0 z-40 bg-black/50 md:hidden"
        />
      )}
      <aside
        className={
          "bg-eten-rail border-eten-line-soft fixed inset-y-0 left-0 z-50 w-64 border-r transition-transform md:hidden " +
          (open ? "translate-x-0" : "-translate-x-full")
        }
      >
        <button
          type="button"
          aria-label="Close menu"
          onClick={() => setOpen(false)}
          className="text-eten-faint hover:text-eten-ink absolute top-4 right-3 z-10"
        >
          <X className="size-5" />
        </button>
        {rail}
      </aside>

      {/* Main */}
      <div className="md:pl-64">
        {/* Top bar: breadcrumb + theme toggle (desktop and mobile) */}
        <header className="border-eten-line bg-eten-panel sticky top-0 z-20 flex h-16 items-center gap-3 border-b px-4 md:px-8">
          <button
            type="button"
            aria-label="Open menu"
            onClick={() => setOpen(true)}
            className="text-eten-ink md:hidden"
          >
            <Menu className="size-6" />
          </button>
          <nav
            aria-label="Breadcrumb"
            className="flex min-w-0 items-center gap-2 text-[14px]"
          >
            <span className="text-eten-ink-muted hidden font-medium sm:inline">
              {groupHeading}
            </span>
            <ChevronRight className="text-eten-faint hidden size-3.5 shrink-0 sm:inline" />
            <span className="text-eten-ink truncate font-bold">
              {sectionTitle}
            </span>
          </nav>
          <div className="ml-auto flex items-center gap-2">
            <GlobalSearch
              search={adminSearch}
              placeholder="Search members, pods…"
              className="hidden w-[220px] sm:block lg:w-[280px]"
            />
            <Link
              href="/admin/audit"
              aria-label="Activity log"
              title="Activity log"
              className="border-eten-line text-eten-ink-muted hover:text-eten-ink grid size-10 place-items-center rounded-xl border transition-colors"
            >
              <Bell className="size-[18px]" strokeWidth={1.8} />
            </Link>
            <a
              href="mailto:info@experviatechnologies.com?subject=ETEN%20admin%20support"
              aria-label="Help"
              title="Help"
              className="border-eten-line text-eten-ink-muted hover:text-eten-ink grid size-10 place-items-center rounded-xl border transition-colors"
            >
              <LifeBuoy className="size-[18px]" strokeWidth={1.8} />
            </a>
            <ThemeToggle className="border-eten-line text-eten-ink-muted hover:text-eten-ink grid size-10 place-items-center rounded-xl border transition-colors" />
          </div>
        </header>

        <main className="min-w-0">{children}</main>
      </div>
    </div>
  );
}
