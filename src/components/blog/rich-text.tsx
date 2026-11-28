import Link from "next/link";
import { ArrowUpRight } from "lucide-react";

const TOKEN = /\*\*(.+?)\*\*|\[([^\]]+)\]\(([^)\s]+)\)/g;

const linkClass =
  "text-brand-700 decoration-brand-300 hover:decoration-brand-700 font-semibold underline underline-offset-4 transition-colors";

/**
 * Render a post's inline markup: **bold** and [label](href). Internal links
 * ("/...") use next/link; links to other sites get an external-link mark.
 */
export function RichText({ text }: { text: string }) {
  const out: React.ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(TOKEN)) {
    const i = m.index ?? 0;
    if (i > last) out.push(text.slice(last, i));
    const [, bold, label, href] = m;
    if (bold) {
      out.push(
        <strong key={i} className="text-brand-950 font-semibold">
          {bold}
        </strong>,
      );
    } else if (href.startsWith("/")) {
      out.push(
        <Link key={i} href={href} className={linkClass}>
          {label}
        </Link>,
      );
    } else {
      out.push(
        <a key={i} href={href} rel="noopener" className={linkClass}>
          {label}
          <ArrowUpRight
            aria-hidden
            className="ml-0.5 inline size-3.5 align-[-1px]"
          />
        </a>,
      );
    }
    last = i + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return <>{out}</>;
}

/** Plain text without markup (for descriptions and schema). */
export function plainText(text: string) {
  return text.replace(TOKEN, (_, bold, label) => bold ?? label);
}
