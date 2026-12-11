import { useEffect, useState } from 'react';

/** Below Tailwind's `lg` breakpoint the UI switches to the compact (bottom-sheet) layout. */
export const COMPACT_QUERY = '(max-width: 1023px)';

export function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState<boolean>(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia(query).matches
      : false
  );

  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const mql = window.matchMedia(query);
    const onChange = () => setMatches(mql.matches);
    onChange();
    mql.addEventListener('change', onChange);
    return () => mql.removeEventListener('change', onChange);
  }, [query]);

  return matches;
}

export function useIsCompact(): boolean {
  return useMediaQuery(COMPACT_QUERY);
}
