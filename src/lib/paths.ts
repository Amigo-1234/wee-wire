/**
 * Base path the site is served under: '' normally, or e.g. '/wee-wire' for a
 * GitHub Pages project site (set with BASE_PATH at build time).
 */
const BASE = import.meta.env.BASE_URL.replace(/\/$/, '');

/** Prefixes an internal root-relative path with the base path. */
export function url(path: string): string {
  if (!BASE || !path.startsWith('/') || path.startsWith('//')) return path;
  if (path === BASE || path.startsWith(`${BASE}/`)) return path; // already prefixed
  return path === '/' ? `${BASE}/` : `${BASE}${path}`;
}

/**
 * Normalises a request path to its public URL form, without the base path.
 * Static builds use build.format 'file', so Astro reports paths like
 * /services.html or /index.html; the site is served without extensions.
 */
export function publicPath(pathname: string): string {
  const path = BASE && pathname.startsWith(BASE) ? pathname.slice(BASE.length) || '/' : pathname;
  return path.replace(/(index)?\.html$/, '').replace(/\/$/, '') || '/';
}
