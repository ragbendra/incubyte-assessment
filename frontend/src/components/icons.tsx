import type { ReactNode } from 'react';

interface IconProps {
  className?: string;
  size?: number;
}

/** Inline SVG icons, drawn on a 24px grid. They are decoration: the text next to them carries the meaning. */
function createIcon(children: ReactNode) {
  return function Icon({ className, size = 20 }: IconProps) {
    return (
      <svg
        viewBox="0 0 24 24"
        width={size}
        height={size}
        fill="none"
        stroke="currentColor"
        strokeWidth={1.75}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        focusable="false"
        className={className}
      >
        {children}
      </svg>
    );
  };
}

export const CalendarIcon = createIcon(
  <>
    <rect x="3.5" y="5" width="17" height="15.5" rx="2" />
    <path d="M3.5 10h17M8 3v4M16 3v4" />
  </>,
);

export const TicketIcon = createIcon(
  <>
    <path d="M3 7a1 1 0 0 1 1-1h16a1 1 0 0 1 1 1v3a2 2 0 0 0 0 4v3a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-3a2 2 0 0 0 0-4z" />
    <path d="M14 6.5v2M14 11v2M14 15.5v2" />
  </>,
);

export const SlidersIcon = createIcon(
  <>
    <path d="M4 7h9M17 7h3M4 17h3M11 17h9" />
    <circle cx="15" cy="7" r="2" />
    <circle cx="9" cy="17" r="2" />
  </>,
);

export const ArrowUpRightIcon = createIcon(<path d="M7 17 17 7M8 7h9v9" />);
export const ArrowRightIcon = createIcon(<path d="M5 12h14M13 6l6 6-6 6" />);
export const CloseIcon = createIcon(<path d="M6 6l12 12M18 6 6 18" />);
export const PlusIcon = createIcon(<path d="M12 5v14M5 12h14" />);
export const MinusIcon = createIcon(<path d="M5 12h14" />);
export const CopyIcon = createIcon(
  <>
    <rect x="8.5" y="8.5" width="11" height="11" rx="2" />
    <path d="M15.5 8.5V6.5a2 2 0 0 0-2-2h-7a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h2" />
  </>,
);
