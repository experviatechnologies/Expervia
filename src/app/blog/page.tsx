import { PageHero } from "@/components/site/page-hero";
import { Section } from "@/components/site/ui";
import { Reveal } from "@/components/site/reveal";
import { CtaPanel } from "@/components/site/cta-panel";
import { ButtonLink } from "@/components/site/ui";
import { PostCard } from "@/components/blog/post-card";
import { JsonLd } from "@/components/seo/json-ld";
import { POSTS } from "@/content/blog-posts";
import { pageMeta, absoluteUrl } from "@/lib/seo";

export const metadata = pageMeta("/blog");

export default function BlogPage() {
  const posts = [...POSTS].sort((a, b) =>
    b.publishedAt.localeCompare(a.publishedAt),
  );

  return (
    <>
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "Blog",
          name: "Expervia Blog",
          url: absoluteUrl("/blog"),
          publisher: {
            "@type": "Organization",
            name: "Expervia Technologies",
          },
          blogPost: posts.map((p) => ({
            "@type": "BlogPosting",
            headline: p.title,
            url: absoluteUrl(`/blog/${p.slug}`),
            datePublished: p.publishedAt,
          })),
        }}
      />
      <PageHero
        id="blog-heading"
        eyebrow="Expervia Blog"
        title="Insights for Africa's technology leaders and builders"
        intro="Practical thinking on AI adoption, digital HR, learning platforms and building a career in technology, from the team at Expervia and the ETEN community."
      />

      <Section tone="lavender" labelledBy="blog-posts-heading">
        <h2 id="blog-posts-heading" className="sr-only">
          Latest articles
        </h2>
        <ul className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
          {posts.map((p, i) => (
            <Reveal as="li" key={p.slug} delay={(i % 3) * 80}>
              <PostCard post={p} />
            </Reveal>
          ))}
        </ul>
      </Section>

      <CtaPanel
        id="blog-cta"
        title="Have a technology challenge to solve?"
        intro="Talk to Expervia about AI, cloud, cybersecurity and digital transformation for your organisation."
      >
        <ButtonLink href="/contact" variant="light" arrow>
          Talk to our team
        </ButtonLink>
        <ButtonLink href="/join-eten" variant="outlineLight">
          Join ETEN
        </ButtonLink>
      </CtaPanel>
    </>
  );
}
