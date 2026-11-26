export type SyncTenderItem = {
  referenceId: string;
  title: string;
  description?: string;
  category: string;
  deadline: Date;
  url?: string;
  projectLabel: string;
  /** Raw portal status when the adapter knows it. */
  status?: string;
  /** False when the source had no real closing date. */
  hasHardDeadline?: boolean;
};

/**
 * An adapter result that stopped early (e.g. rate limited on page 3).
 * The items are still good; `partial` says why the rest is missing.
 */
export type AdapterItems = SyncTenderItem[] & {
  partial?: { message: string; retryAt?: Date };
};

export function markPartial(
  items: SyncTenderItem[],
  partial: { message: string; retryAt?: Date },
): AdapterItems {
  const marked = items as AdapterItems;
  marked.partial = partial;
  return marked;
}
