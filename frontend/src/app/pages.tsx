import { Link } from 'react-router';
import { useClock } from '../lib/clock';
import { useDocumentTitle } from '../lib/document-title';
import { formatTimezone } from '../lib/format';
import { PageHeader } from './PageHeader';

// Stage 10 provides the screens' titles and places. Stages 11 to 15 fill them in.

function Page({ children }: { children: React.ReactNode }) {
  return (
    <div className="mx-auto w-full max-w-[1200px] flex-1 px-base py-2xl sm:px-xl">
      <div className="flex flex-col gap-xl">{children}</div>
    </div>
  );
}

export function LoginPage() {
  useDocumentTitle('Sign in');
  return (
    <Page>
      <PageHeader
        kicker="Account counter"
        title={
          <>
            Sign in <em className="italic">to book</em>
          </>
        }
        description="Use your account, or create one in a single step."
      />
    </Page>
  );
}

export function EventsPage() {
  useDocumentTitle('Events');
  const clock = useClock();
  return (
    <Page>
      <PageHeader
        kicker="Programme"
        title={
          <>
            What&rsquo;s <em className="italic">on</em>
          </>
        }
        description={`All times shown in your local timezone (${formatTimezone(clock.now())}).`}
      />
    </Page>
  );
}

export function MyBookingsPage() {
  useDocumentTitle('My bookings');
  const clock = useClock();
  return (
    <Page>
      <PageHeader
        title={
          <>
            Your <em className="italic">bookings</em>
          </>
        }
        description={`Upcoming and past reservations in your local timezone (${formatTimezone(clock.now())}).`}
      />
    </Page>
  );
}

export function AdminPage() {
  useDocumentTitle('Admin');
  return (
    <Page>
      <PageHeader
        kicker="Programme management"
        title={
          <>
            Events <em className="italic">programme</em>
          </>
        }
      />
    </Page>
  );
}

export function NotFoundPage() {
  useDocumentTitle('Page not found');
  return (
    <Page>
      <PageHeader
        title={
          <>
            Page <em className="italic">not found</em>
          </>
        }
        description="That address doesn't match anything here."
      />
      <Link
        to="/events"
        className="bg-surface text-ink border-muted hover:bg-paper inline-flex min-h-[44px] w-fit items-center justify-center rounded border px-base py-sm font-body text-label-md"
      >
        Back to events
      </Link>
    </Page>
  );
}
