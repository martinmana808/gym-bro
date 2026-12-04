import Link from "next/link";

/**
 * The way back out of a screen you drilled into. Every page used to draw its
 * own circled arrow — a mystery button, seven copies of it, each a slightly
 * different grey. This is a plain text link in the top-left corner, on its own
 * line above the title, which is both the standard and easier to hit.
 */
export function BackLink({ href, label = "Back" }: { href: string; label?: string }) {
  return (
    <Link
      href={href}
      className="-mb-1 -ml-1 inline-flex w-fit items-center gap-1 py-1 pl-1 pr-3 text-sm font-semibold text-ink/60 transition hover:text-ink"
    >
      <span aria-hidden className="text-base leading-none">
        ‹
      </span>
      {label}
    </Link>
  );
}
