import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronRight } from "lucide-react";
import { Section, SectionIntro, ButtonLink } from "@/components/site/ui";
import { Reveal } from "@/components/site/reveal";
import { PostCard, PostMeta } from "@/components/blog/post-card";
import { RichText, plainText } from "@/components/blog/rich-text";
import { JsonLd } from "@/components/seo/json-ld";
import {
  POSTS,
  getPost,
  type Post,
  postFaqs,
  type PostBlock,
} from "@/content/blog-posts";
import { siteConfig } from "@/config/site";
import { absoluteUrl, buildMeta } from "@/lib/seo";

export function generateStaticParams() {
  return POSTS.map((p) => ({ slug: p.slug }));
}

export const dynamicParams = false;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const post = getPost((await params).slug);
  if (!post) return {};
  return buildMeta({
    title: post.seoTitle,
    description: post.description,
    path: `/blog/${post.slug}`,
    article: {
      publishedTime: post.publishedAt,
      section: post.category,
      authors: ["Expervia Technologies"],
    },
  });
}

function Block({ block }: { block: PostBlock }) {
  switch (block.type) {
    case "h2":
      return (
        <h2
          id={block.id}
          className="font-jakarta text-brand-950 mt-14 scroll-mt-28 text-2xl leading-tight font-extrabold tracking-tight text-balance sm:text-[1.9rem]"
        >
          {block.text}
        </h2>
      );
    case "h3":
      return (
        <h3
          id={block.id}
          className="font-jakarta text-brand-950 mt-10 scroll-mt-28 text-xl leading-snug font-bold tracking-tight"
        >
          {block.text}
        </h3>
      );
    case "ul":
      return (
        <ul className="mt-5 space-y-3">
          {block.items.map((item) => (
            <li key={item} className="flex gap-3">
              <span
                aria-hidden
                className="bg-brand-500 mt-[0.7rem] size-1.5 shrink-0 rounded-full"
              />
              <span>
                <RichText text={item} />
              </span>
            </li>
          ))}
        </ul>
      );
    case "table":
      return (
        <div className="border-brand-100 mt-6 overflow-x-auto rounded-2xl border">
          <table className="w-full min-w-[32rem] border-collapse text-left text-[0.95rem] leading-relaxed">
            <thead className="bg-lavender text-brand-950">
              <tr>
                {block.head.map((h, i) => (
                  <th
                    key={i}
                    scope="col"
                    className="font-jakarta px-4 py-3 font-bold"
                  >
                    {h || <span className="sr-only">Aspect</span>}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {block.rows.map((row) => (
                <tr key={row[0]} className="border-brand-100 border-t">
                  {row.map((cell, i) =>
                    i === 0 ? (
                      <th
                        key={i}
                        scope="row"
                        className="text-brand-950 px-4 py-3 font-semibold"
                      >
                        {cell}
                      </th>
                    ) : (
                      <td key={i} className="px-4 py-3">
                        {cell}
                      </td>
                    ),
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    default:
      return (
        <p className="mt-5">
          <RichText text={block.text} />
        </p>
      );
  }
}

function ProductCard({ post }: { post: Post }) {
  const { cta } = post;
  return (
    <aside
      aria-labelledby="post-cta-heading"
      className="from-brand-950 via-brand-900 to-brand-700 mt-16 rounded-[1.75rem] bg-gradient-to-br p-8 text-white shadow-[0_30px_60px_-30px_rgba(33,0,93,0.8)] sm:p-10"
    >
      <p className="text-brand-200 text-xs font-bold tracking-[0.2em] uppercase">
        {cta.eyebrow}
      </p>
      <h2
        id="post-cta-heading"
        className="font-jakarta mt-3 text-2xl leading-tight font-extrabold tracking-tight text-balance sm:text-3xl"
      >
        {cta.title}
      </h2>
      <p className="text-brand-100/90 mt-4 text-lg leading-relaxed">
        {cta.body}
      </p>
      <div className="mt-7 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
        <ButtonLink href={cta.href} variant="light" arrow>
          {cta.label}
        </ButtonLink>
        <ButtonLink href={cta.secondaryHref} variant="outlineLight">
          {cta.secondaryLabel}
        </ButtonLink>
      </div>
    </aside>
  );
}

export default async function BlogPostPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const post = getPost((await params).slug);
  if (!post) notFound();

  const url = absoluteUrl(`/blog/${post.slug}`);
  const toc = post.blocks.filter(
    (b): b is Extract<PostBlock, { id: string }> => b.type === "h2",
  );
  // Same topic first, then newest.
  const more = POSTS.filter((p) => p.slug !== post.slug)
    .sort(
      (a, b) =>
        Number(b.category === post.category) -
          Number(a.category === post.category) ||
        b.publishedAt.localeCompare(a.publishedAt),
    )
    .slice(0, 3);
  const firstParagraph = post.blocks.find((b) => b.type === "p");
  const faqs = postFaqs(post);

  return (
    <>
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@graph": [
            {
              "@type": "BlogPosting",
              headline: post.title,
              description: post.description,
              datePublished: post.publishedAt,
              dateModified: post.publishedAt,
              articleSection: post.category,
              mainEntityOfPage: url,
              url,
              author: {
                "@type": "Organization",
                name: "Expervia Technologies",
                url: siteConfig.url,
              },
              publisher: {
                "@type": "Organization",
                name: "Expervia Technologies",
                url: siteConfig.url,
              },
              ...(firstParagraph?.type === "p" && {
                abstract: plainText(firstParagraph.text),
              }),
            },
            ...(faqs.length
              ? [
                  {
                    "@type": "FAQPage",
                    mainEntity: faqs.map((f) => ({
                      "@type": "Question",
                      name: f.question,
                      acceptedAnswer: {
                        "@type": "Answer",
                        text: plainText(f.answer),
                      },
                    })),
                  },
                ]
              : []),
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
                  name: "Blog",
                  item: absoluteUrl("/blog"),
                },
                {
                  "@type": "ListItem",
                  position: 3,
                  name: post.title,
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
        <div className="mx-auto max-w-4xl px-4 pt-12 pb-16 sm:px-6 sm:pt-16 lg:px-8 lg:pb-20">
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
                <Link href="/blog" className="hover:text-white">
                  Blog
                </Link>
              </li>
              <li aria-hidden>
                <ChevronRight className="size-3.5" />
              </li>
              <li aria-current="page" className="text-brand-100">
                {post.category}
              </li>
            </ol>
          </nav>
          <h1 className="font-jakarta mt-6 text-[2rem] leading-[1.1] font-extrabold tracking-tight text-balance sm:text-[2.6rem] lg:text-5xl">
            {post.title}
          </h1>
          <p className="text-brand-100/90 mt-6 max-w-3xl text-lg leading-relaxed">
            {post.description}
          </p>
          <PostMeta post={post} className="text-brand-100/75 mt-6" />
        </div>
      </header>

      <div className="bg-white">
        <div className="mx-auto grid max-w-7xl gap-12 px-4 py-14 sm:px-6 sm:py-16 lg:grid-cols-[minmax(0,1fr)_17rem] lg:px-8">
          <article className="text-ink/85 mx-auto w-full max-w-3xl text-[1.075rem] leading-[1.8] [&>*:first-child]:mt-0">
            {post.blocks.map((b, i) => (
              <Block key={i} block={b} />
            ))}
            <ProductCard post={post} />
          </article>

          <aside aria-labelledby="toc-heading" className="hidden lg:block">
            <div className="sticky top-28">
              <p
                id="toc-heading"
                className="text-brand-600 text-xs font-bold tracking-[0.2em] uppercase"
              >
                On this page
              </p>
              <ol className="border-brand-100 mt-4 space-y-3 border-l pl-4 text-sm">
                {toc.map((h) => (
                  <li key={h.id}>
                    <a
                      href={`#${h.id}`}
                      className="text-ink/65 hover:text-brand-700 leading-snug transition-colors"
                    >
                      {h.text}
                    </a>
                  </li>
                ))}
              </ol>
            </div>
          </aside>
        </div>
      </div>

      <Section tone="lavender" labelledBy="more-posts-heading">
        <SectionIntro
          id="more-posts-heading"
          eyebrow="Keep reading"
          title="More from the Expervia blog"
        />
        <ul className="mt-12 grid gap-6 md:grid-cols-2 lg:grid-cols-3">
          {more.map((p, i) => (
            <Reveal as="li" key={p.slug} delay={i * 80}>
              <PostCard post={p} headingLevel="h3" />
            </Reveal>
          ))}
        </ul>
      </Section>
    </>
  );
}
