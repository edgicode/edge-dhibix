export const ACCOUNTS_URL_PUBLIC = (
  process.env.NEXT_PUBLIC_ACCOUNTS_BASE_URL ??
  process.env.NEXT_PUBLIC_EDGICODE_ACCOUNTS_URL ??
  "https://accounts.edgicode.com"
).replace(/\/$/, "");

export function parseIndex(raw: string | undefined | null): number | null {
  if (raw == null || !/^\d{1,2}$/.test(raw)) return null;
  return Number(raw);
}

export function tabPath(path: string, index: number): string {
  const normalized = path.startsWith("/") ? path : `/${path}`;
  if (/^\/u\/\d{1,2}(?:\/|$)/.test(normalized)) {
    return normalized;
  }
  return `/u/${index}${normalized === "/" ? "" : normalized}`;
}

export function stripSlotPrefix(pathname: string): string {
  const stripped = pathname.replace(/^\/u\/\d{1,2}(?=\/|$)/, "");
  return stripped === "" ? "/" : stripped;
}
