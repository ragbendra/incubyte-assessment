import { Link } from 'react-router';
import { useDocumentTitle } from '../lib/document-title';
import { PageHeader } from './PageHeader';

// Admin is a placeholder until stage 15.

export function Page({ children }: { children: React.ReactNode }) {
  return (
    <div className="mx-auto w-full max-w-[1200px] flex-1 px-base py-2xl sm:px-xl">
      <div className="flex flex-col gap-xl">{children}</div>
    </div>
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
