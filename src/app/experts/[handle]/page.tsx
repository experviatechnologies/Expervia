import Link from "next/link";
import { notFound } from "next/navigation";
import {
  Award,
  BadgeCheck,
  Briefcase,
  CalendarCheck,
  ChevronRight,
  Clock,
  Languages,
  MapPin,
  ShieldCheck,
} from "lucide-react";
import { ButtonLink, Section, SectionIntro } from "@/components/site/ui";
import { CtaPanel } from "@/components/site/cta-panel";
import { JsonLd } from "@/components/seo/json-ld";
import {
  isIndexable,
  loadPublicProfile,
  type PublicProfile,
} from "@/lib/eten/public-profile-server";
import { publicProfilePath } from "@/lib/eten/public-profile";
import { vLevelLabel } from "@/lib/eten/v-levels";
import { POD_LANDING_SLUGS } from "@/lib/eten/pod-landings";
import { siteConfig } from "@/config/site";
import { absoluteUrl, buildMeta } from "@/lib/seo";

// Rendered on first visit, then cached; Settings changes refresh it at once
// (revalidatePath), and anything else (new certification) within the hour.
export const revalidate = 3600;
export function generateStaticParams() {
  return [];
}

function roleLine(p: PublicProfile) {
  return p.headline ?? p.jobTitle ?? "Technology professional";
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ handle: string }>;
}) {
  const p = await loadPublicProfile((await params).handle);
  if (!p) return { robots: { index: false, follow: false } };

  const role = roleLine(p);
  const bits = [
    p.jobTitle && p.jobTitle !== role ? p.jobTitle : null,
    p.location ? `based in ${p.location}` : null,
    p.certifications.length
      ? `${p.certifications.length} verified certification${p.certifications.length === 1 ? "" : "s"}`
      : null,
  ].filter(Boolean);
  const description = `${p.fullName}, ${role}${bits.length ? ` (${bits.join(", ")})` : ""}. Member of ETEN, the Expervia Technology Experts Network for technology talent across Africa.`;

  return buildMeta({
    title: `${p.fullName}: ${role}`.slice(0, 70),
    description: description.slice(0, 300),
    path: publicProfilePath(p.handle),
    noindex: !isIndexable(p),
  });
}

function Fact({
  icon: Icon,
  children,
}: {
  icon: typeof MapPin;
  children: React.ReactNode;
}) {
  return (
    <li className="inline-flex items-center gap-1.5">
      <Icon aria-hidden className="text-brand-300 size-4" />
      {children}
    </li>
  );
}

function Card({
  id,
  title,
  children,
}: {
  id: string;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section
      aria-labelledby={id}
      className="border-brand-100 rounded-3xl border bg-white p-7"
    >
      <h2
        id={id}
        className="font-jakarta text-brand-950 text-lg font-extrabold tracking-tight"
      >
        {title}
      </h2>
      <div className="mt-4">{children}</div>
    </section>
  );
}

export default async function PublicProfilePage({
  params,
}: {
  params: Promise<{ handle: string }>;
}) {
  const p = await loadPublicProfile((await params).handle);
  if (!p) notFound();

  const url = absoluteUrl(publicProfilePath(p.handle));
  const role = roleLine(p);
  const initials = p.fullName
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w.charAt(0).toUpperCase())
    .join("");
  const podHref =
    p.pod && (POD_LANDING_SLUGS as readonly string[]).includes(p.pod.slug)
      ? `/community/${p.pod.slug}`
      : null;
  const firstName = p.fullName.split(/\s+/)[0];

  return (
    <>
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@graph": [
            {
              "@type": "ProfilePage",
              url,
              ...(p.updatedAt && { dateModified: p.updatedAt }),
              mainEntity: {
                "@type": "Person",
                name: p.fullName,
                url,
                ...(p.jobTitle && { jobTitle: p.jobTitle }),
                description: p.bio ?? role,
                ...(p.location && {
                  homeLocation: { "@type": "Place", name: p.location },
                }),
                ...(p.skills.length && { knowsAbout: p.skills }),
                ...(p.languages.length && { knowsLanguage: p.languages }),
                ...(p.certifications.length && {
                  hasCredential: p.certifications.map((c) => ({
                    "@type": "EducationalOccupationalCredential",
                    name: c.name,
                    ...(c.issuer && {
                      recognizedBy: { "@type": "Organization", name: c.issuer },
                    }),
                  })),
                }),
                memberOf: {
                  "@type": "Organization",
                  name: "ETEN (Expervia Technology Experts Network)",
                  url: absoluteUrl("/join-eten"),
                },
              },
            },
            {
              "@type": "BreadcrumbList",
              itemListElement: [
                {
                  "@type": "ListItem",
                  position: 1,
                  name: "Home",
                  item: siteConfig.url,
                },
                {
                  "@type": "ListItem",
                  position: 2,
                  name: "ETEN Experts",
                  item: absoluteUrl("/experts"),
                },
                {
                  "@type": "ListItem",
                  position: 3,
                  name: p.fullName,
                  item: url,
                },
              ],
            },
          ],
        }}
      />

      <header className="bg-brand-950 relative isolate overflow-hidden pt-20 text-white">
        <div
          aria-hidden
          className="absolute inset-0 -z-10 bg-[radial-gradient(1000px_500px_at_85%_-10%,rgba(100,38,220,0.6),transparent_60%),linear-gradient(160deg,#21005D_0%,#2D006B_55%,#1A0049_100%)]"
        />
        <div className="mx-auto max-w-5xl px-4 pt-10 pb-14 sm:px-6 sm:pt-14 lg:px-8 lg:pb-16">
          <nav aria-label="Breadcrumb">
            <ol className="text-brand-100/80 flex flex-wrap items-center gap-1.5 text-sm">
              <li>
                <Link href="/" className="hover:text-white">
                  Home
                </Link>
              </li>
              <li aria-hidden>
                <ChevronRight className="size-3.5" />
              </li>
              <li>
                <Link href="/experts" className="hover:text-white">
                  ETEN Experts
                </Link>
              </li>
              <li aria-hidden>
                <ChevronRight className="size-3.5" />
              </li>
              <li aria-current="page" className="text-brand-100">
                {p.fullName}
              </li>
            </ol>
          </nav>

          <div className="mt-8 flex flex-col gap-6 sm:flex-row sm:items-center">
            <span
              aria-hidden
              className="font-jakarta from-brand-400 to-brand-700 flex size-24 shrink-0 items-center justify-center rounded-full bg-gradient-to-br text-3xl font-extrabold ring-4 ring-white/15"
            >
              {initials}
            </span>
            <div className="min-w-0">
              <h1 className="font-jakarta text-[2rem] leading-tight font-extrabold tracking-tight text-balance sm:text-[2.6rem]">
                {p.fullName}
              </h1>
              <p className="text-brand-100/90 mt-2 text-lg leading-relaxed">
                {role}
              </p>
              <ul className="text-brand-100/85 mt-4 flex flex-wrap gap-x-5 gap-y-2 text-sm">
                {p.jobTitle && p.jobTitle !== role && (
                  <Fact icon={Briefcase}>{p.jobTitle}</Fact>
                )}
                {p.location && <Fact icon={MapPin}>{p.location}</Fact>}
                {p.yearsExperience !== null && p.yearsExperience > 0 && (
                  <Fact icon={Clock}>
                    {p.yearsExperience}{" "}
                    {p.yearsExperience === 1 ? "year" : "years"} of experience
                  </Fact>
                )}
              </ul>
              <div className="mt-5 flex flex-wrap gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-3 py-1 text-xs font-semibold">
                  <ShieldCheck aria-hidden className="size-3.5" />
                  ETEN V{p.vLevel} · {vLevelLabel(p.vLevel)}
                </span>
                {p.certifications.length > 0 && (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-3 py-1 text-xs font-semibold">
                    <BadgeCheck aria-hidden className="size-3.5" />
                    {p.certifications.length} verified certification
                    {p.certifications.length === 1 ? "" : "s"}
                  </span>
                )}
              </div>
            </div>
          </div>

          {p.bookingPath && (
            <div className="mt-8">
              <ButtonLink href={p.bookingPath} variant="light" arrow>
                <CalendarCheck aria-hidden className="size-4" />
                Book a session with {firstName}
              </ButtonLink>
            </div>
          )}
        </div>
      </header>

      <Section tone="lavender" className="!py-14 sm:!py-16">
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
          <div className="flex flex-col gap-6">
            {p.bio && (
              <Card id="about-heading" title="About">
                <p className="text-ink/80 leading-relaxed whitespace-pre-line">
                  {p.bio}
                </p>
              </Card>
            )}

            <Card id="credentials-heading" title="Verified credentials">
              {p.certifications.length ? (
                <ul className="flex flex-col gap-4">
                  {p.certifications.map((c) => (
                    <li key={c.id} className="flex items-start gap-3">
                      <BadgeCheck
                        aria-hidden
                        className="text-brand-600 mt-0.5 size-5 shrink-0"
                      />
                      <span className="min-w-0">
                        <span className="text-brand-950 block font-semibold">
                          {c.name}
                        </span>
                        {(c.issuer || c.year) && (
                          <span className="text-ink/60 block text-sm">
                            {[c.issuer, c.year].filter(Boolean).join(" · ")}
                          </span>
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-ink/60 text-sm">
                  No verified certifications yet.
                </p>
              )}
              <p className="text-ink/50 border-brand-100 mt-5 border-t pt-4 text-xs leading-relaxed">
                Certifications marked verified have been checked by the ETEN
                Verification Desk.
              </p>
            </Card>

            {p.badges.length > 0 && (
              <Card id="recognition-heading" title="Recognition">
                <ul className="flex flex-wrap gap-2">
                  {p.badges.map((b) => (
                    <li
                      key={b.key}
                      title={b.description}
                      className="bg-lavender text-brand-800 inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-semibold"
                    >
                      <Award aria-hidden className="size-4" />
                      {b.label}
                    </li>
                  ))}
                </ul>
              </Card>
            )}
          </div>

          <div className="flex flex-col gap-6">
            {(p.pod || p.skills.length > 0) && (
              <Card id="specialisation-heading" title="Specialisation">
                {p.pod && (
                  <p className="text-ink/80">
                    <span className="text-ink/55 block text-xs font-bold tracking-[0.16em] uppercase">
                      ETEN Pod
                    </span>
                    {podHref ? (
                      <Link
                        href={podHref}
                        className="text-brand-700 font-semibold hover:underline"
                      >
                        {p.pod.name}
                      </Link>
                    ) : (
                      <span className="text-brand-950 font-semibold">
                        {p.pod.name}
                      </span>
                    )}
                  </p>
                )}
                {p.skills.length > 0 && (
                  <ul
                    aria-label="Skills"
                    className={`flex flex-wrap gap-2 ${p.pod ? "mt-4" : ""}`}
                  >
                    {p.skills.map((s) => (
                      <li
                        key={s}
                        className="border-brand-100 text-ink/80 rounded-full border px-3 py-1 text-sm"
                      >
                        {s}
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
            )}

            {(p.industryExperience || p.languages.length > 0) && (
              <Card id="details-heading" title="Details">
                <dl className="flex flex-col gap-4 text-sm">
                  {p.industryExperience && (
                    <div>
                      <dt className="text-ink/55 text-xs font-bold tracking-[0.16em] uppercase">
                        Industry experience
                      </dt>
                      <dd className="text-ink/85 mt-1">
                        {p.industryExperience}
                      </dd>
                    </div>
                  )}
                  {p.languages.length > 0 && (
                    <div>
                      <dt className="text-ink/55 inline-flex items-center gap-1.5 text-xs font-bold tracking-[0.16em] uppercase">
                        <Languages aria-hidden className="size-3.5" />
                        Languages
                      </dt>
                      <dd className="text-ink/85 mt-1">
                        {p.languages.join(", ")}
                      </dd>
                    </div>
                  )}
                </dl>
              </Card>
            )}

            <Card id="hire-heading" title={`Work with ${firstName}`}>
              <p className="text-ink/70 text-sm leading-relaxed">
                Expervia puts verified ETEN experts on client projects in AI,
                cloud, cybersecurity and data across Africa.
              </p>
              <ButtonLink
                href="/contact"
                variant="primary"
                className="mt-5 w-full"
              >
                Contact Expervia
              </ButtonLink>
            </Card>
          </div>
        </div>
      </Section>

      <Section tone="white" className="!pb-0">
        <SectionIntro
          eyebrow="ETEN"
          title="The network behind this profile"
          intro="ETEN, the Expervia Technology Experts Network, connects technology professionals across Africa through Pods, mentorship, webinars and client work. Every profile here belongs to a member."
        />
      </Section>
      <CtaPanel
        id="expert-cta"
        title="Build your profile with ETEN"
        intro="Join the network, verify your certifications and get found by clients, employers and collaborators."
      >
        <ButtonLink href="/join" variant="light" arrow>
          Join ETEN
        </ButtonLink>
        <ButtonLink href="/join-eten" variant="outlineLight">
          Learn about ETEN
        </ButtonLink>
      </CtaPanel>
    </>
  );
}
