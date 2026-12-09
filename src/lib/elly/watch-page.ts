export const WATCH_PAGE_SIZE = 5;
export function watchPage<T>(rows: readonly T[], page: number): T[] {
  return rows.slice(page * WATCH_PAGE_SIZE, (page + 1) * WATCH_PAGE_SIZE);
}