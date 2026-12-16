import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ChevronRight, Compass } from "lucide-react";
import { getCurrentManager } from "@/lib/supabase-server";
import { isOperations } from "@/lib/auth";
import {
  careerAdminReady,
  loadDomainPodIds,
  loadDomains,
  loadOwnerOptions,
  loadPodOptions,
  loadRoles,
} from "@/lib/eten/career-admin";
import { NewAreaForm } from "./career-editors";
import { StatusPill } from "./status-pill";
import { formatDay, MigrationNotice } from "./shared";

export const metadata: Metadata = {
  title: "Career Paths",
  robots: { index: false, follow: false },
};

export default async function CareersAdminPage() {
  const manager = await getCurrentManager();
  if (!manager) redirect("/admin/login");
  if (!(await isOperations())) redirect("/dashboard");

  const header = (
    <header className="mb-6">
      <h1 className="text-eten-ink text-2xl font-extrabold tracking-[-0.02em]">
        Career Paths
      </h1>
      <p className="text-eten-ink-muted mt-1 max-w-2xl text-sm">
        Career areas and roles members use to plan their development. Everything
        starts as a draft. Members only see an area and its roles once both are
        published, so a subject-matter owner should review each one first.
      </p>
    </header>
  );

  if (!(await careerAdminReady())) {
    return (
      <div className="mx-auto w-full max-w-[1180px] px-4 py-6 md:px-6">
        {header}
        <MigrationNotice />
      </div>
    );
  }

  const [domains, roles, pods, owners] = await Promise.all([
    loadDomains(),
    loadRoles(),
    loadPodOptions(),
    loadOwnerOptions(),
  ]);
  const podIdsByDomain = await loadDomainPodIds(domains.map((d) => d.id));
  const podName = new Map(pods.map((p) => [p.id, p.name]));
  const ownerName = new Map(owners.map((o) => [o.id, o.name]));

  return (
    <div className="mx-auto w-full max-w-[1180px] px-4 py-6 md:px-6">
      {header}

      <section className="bg-eten-panel border-eten-line mb-6 rounded-2xl border p-5">
        <h2 className="text-eten-ink mb-3 text-sm font-bold">
          Add a career area
        </h2>
        <NewAreaForm />
      </section>

      {domains.length === 0 ? (
        <div className="bg-eten-panel border-eten-line text-eten-faint flex flex-col items-center gap-3 rounded-2xl border p-12 text-center">
          <Compass className="text-eten-faint/50 size-9" />
          <p className="text-sm">No career areas yet.</p>
        </div>
      ) : (
        <ul className="grid gap-3 md:grid-cols-2">
          {domains.map((d) => {
            const mine = roles.filter((r) => r.domainId === d.id);
            const published = mine.filter(
              (r) => r.status === "published",
            ).length;
            const podList = (podIdsByDomain.get(d.id) ?? [])
              .map((id) => podName.get(id))
              .filter(Boolean);
            return (
              <li key={d.id}>
                <Link
                  href={`/admin/careers/areas/${d.id}`}
                  className="bg-eten-panel border-eten-line hover:border-eten-faint group flex h-full flex-col gap-3 rounded-2xl border p-5 transition-colors"
                >
                  <div className="flex items-start justify-between gap-3">
                    <h2 className="text-eten-ink font-bold">{d.name}</h2>
                    <StatusPill status={d.status} />
                  </div>
                  {d.summary && (
                    <p className="text-eten-ink-muted line-clamp-2 text-sm">
                      {d.summary}
                    </p>
                  )}
                  <p className="text-eten-faint text-xs">
                    {mine.length} role{mine.length === 1 ? "" : "s"} ·{" "}
                    {published} published
                    {podList.length > 0 && <> · {podList.join(", ")}</>}
                  </p>
                  <div className="text-eten-faint mt-auto flex items-center justify-between text-xs">
                    <span>
                      Owner:{" "}
                      {d.ownerId
                        ? (ownerName.get(d.ownerId) ?? "Former owner")
                        : "None yet"}{" "}
                      · Reviewed: {formatDay(d.reviewedAt)}
                    </span>
                    <ChevronRight className="size-4 transition-transform group-hover:translate-x-0.5" />
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
