import { useEffect } from 'react';

/** Sets the tab title to "{Screen} — Almanac". */
export function useDocumentTitle(screen: string): void {
  useEffect(() => {
    document.title = `${screen} — Almanac`;
  }, [screen]);
}
