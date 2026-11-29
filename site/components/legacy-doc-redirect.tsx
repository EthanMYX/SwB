'use client';

import { useEffect } from 'react';

export function LegacyDocRedirect({ href, fragments }: { href: string; fragments: Record<string, string> }) {
  useEffect(() => {
    const { hash, search } = window.location;
    let [id, ...options] = hash.slice(1).split('&');
    try { id = decodeURIComponent(id); } catch {}
    const mapped = Object.hasOwn(fragments, id);
    const target = new URL(mapped ? fragments[id] : href, window.location.href);
    target.search = search;
    target.hash = mapped ? [target.hash.slice(1), ...options].join('&') : hash;
    window.location.replace(target);
  }, [fragments, href]);
  return null;
}
