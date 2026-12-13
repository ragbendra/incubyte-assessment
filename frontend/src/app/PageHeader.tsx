import type { ReactNode } from 'react';

interface PageHeaderProps {
  kicker?: string;
  /** Put one word in <em> for the editorial emphasis. */
  title: ReactNode;
  description?: ReactNode;
}

/** The title block every screen starts with. The h1 can take focus when the route changes. */
export function PageHeader({ kicker, title, description }: PageHeaderProps) {
  return (
    <div className="flex flex-col gap-xs">
      {kicker && (
        <span className="font-mono text-mono-sm text-muted tracking-wider uppercase">
          <span aria-hidden="true">01 — </span>
          {kicker}
        </span>
      )}
      <h1
        tabIndex={-1}
        className="font-headline md:font-serif-display text-display-lg-mobile md:text-display-lg text-ink focus:outline-none"
      >
        {title}
      </h1>
      {description && <p className="font-body text-body-lg text-muted">{description}</p>}
    </div>
  );
}
