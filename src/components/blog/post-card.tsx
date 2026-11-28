import Link from "next/link";
import { ArrowRight } from "lucide-react";
import type { Post } from "@/content/blog-posts";
import { cardClass } from "@/components/site/ui";
import { cn } from "@/lib/utils";

/** "28 November 2026", in Lagos time so server and browser agree. */
export function formatPostDate(iso: string) {
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Africa/Lagos",
  }).format(new Date(`${iso}T12:00:00Z`));
}

export function PostMeta({
  post,
  className,
}: {
  post: Post;
  className?: string;
}) {
  return (
    <p className={cn("text-sm", className)}>
      <time dateTime={post.publishedAt}>
        {formatPostDate(post.publishedAt)}
      </time>
      <span aria-hidden className="mx-2">
        ·
      </span>
      {post.readMinutes} min read
    </p>
  );
}

/** Card for the blog index and "keep reading". The whole card is the link. */
export function PostCard({
  post,
  headingLevel: H = "h2",
}: {
  post: Post;
  headingLevel?: "h2" | "h3";
}) {
  return (
    <article className={cn(cardClass, "group relative flex h-full flex-col")}>
      <p className="text-brand-600 text-xs font-bold tracking-[0.18em] uppercase">
        {post.category}
      </p>
      <H className="font-jakarta text-brand-950 mt-4 text-xl leading-snug font-extrabold tracking-tight text-balance">
        <Link
          href={`/blog/${post.slug}`}
          className="after:absolute after:inset-0 after:rounded-3xl focus-visible:outline-none"
        >
          {post.title}
        </Link>
      </H>
      <p className="text-ink/70 mt-3 leading-relaxed">{post.description}</p>
      <div className="mt-auto flex items-center justify-between gap-4 pt-7">
        <PostMeta post={post} className="text-ink/55" />
        <span
          aria-hidden
          className="text-brand-700 bg-lavender group-hover:bg-brand-700 inline-flex size-10 items-center justify-center rounded-full transition-colors group-hover:text-white"
        >
          <ArrowRight className="size-4" />
        </span>
      </div>
      {/* Keyboard focus ring for the stretched link. */}
      <span
        aria-hidden
        className="group-has-[a:focus-visible]:outline-brand-400 pointer-events-none absolute inset-0 rounded-3xl group-has-[a:focus-visible]:outline-2 group-has-[a:focus-visible]:outline-offset-4"
      />
    </article>
  );
}
