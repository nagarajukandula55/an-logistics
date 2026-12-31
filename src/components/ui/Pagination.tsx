import Link from "next/link";

export function parsePage(value: string | undefined) {
  const page = Number(value);
  return Number.isSafeInteger(page) && page > 0 ? page : 1;
}

export function Pagination({ basePath, page, total, pageSize, params = {}, pageParam = "page", anchor }: { basePath: string; page: number; total: number; pageSize: number; params?: Record<string, string | undefined>; pageParam?: string; anchor?: string }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (pages <= 1) return null;
  const href = (target: number) => {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) if (value) query.set(key, value);
    query.set(pageParam, String(target));
    return `${basePath}?${query}${anchor ? `#${anchor}` : ""}`;
  };
  return <nav aria-label="Pages" className="flex flex-wrap items-center justify-between gap-3 text-sm text-ink-2">
    <span>Showing {(page - 1) * pageSize + 1}–{Math.min(page * pageSize, total)} of {total}</span>
    <div className="flex items-center gap-3">
      {page > 1 && <Link href={href(page - 1)} className="rounded-control border border-border px-3 py-2 text-accent hover:bg-surface-2">Previous</Link>}
      <span>Page {page} of {pages}</span>
      {page < pages && <Link href={href(page + 1)} className="rounded-control border border-border px-3 py-2 text-accent hover:bg-surface-2">Next</Link>}
    </div>
  </nav>;
}
