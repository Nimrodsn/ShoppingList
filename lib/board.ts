import type { BoardItem } from "@/types/board";

/** A single unchecked list. Urgent items keep their priority without a separate section. */
export function splitBoard(items: BoardItem[]) {
  const open = items
    .filter((item) => !item.isChecked)
    .sort((a, b) => Number(b.isUrgent) - Number(a.isUrgent));
  const checked = items
    .filter((item) => item.isChecked)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  return { open, checked, openCount: open.length, checkedCount: checked.length };
}

const OPTIMISTIC_ID_PREFIX = "optimistic-";

/**
 * Marks a row that only exists on this device until the server hands back a real id.
 * The add's clientId is embedded, so a later mutation on this row can name it through
 * the `itemClientId` channel: the server resolves the add once it replays.
 */
export function optimisticId(clientId: string): string {
  return `${OPTIMISTIC_ID_PREFIX}${clientId}`;
}

export function isOptimisticId(id: string): boolean {
  return id.startsWith(OPTIMISTIC_ID_PREFIX);
}

/** The add's clientId behind an optimistic row id, or null for a synced row. */
export function optimisticClientId(id: string): string | null {
  if (!isOptimisticId(id)) return null;
  const clientId = id.slice(OPTIMISTIC_ID_PREFIX.length);
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(clientId)
    ? clientId
    : null;
}

/** A persisted row and its optimistic stand-in use the same render key. */
export function boardItemKey(item: BoardItem): string {
  return item.clientId ?? optimisticClientId(item.id) ?? item.id;
}

function matchesItem(item: BoardItem, id: string): boolean {
  const optimisticClient = optimisticClientId(id);
  return item.id === id || (optimisticClient !== null && item.clientId === optimisticClient);
}

export type BoardMutation =
  | { type: "add"; item: BoardItem }
  | { type: "toggle"; itemId: string; isChecked: boolean; by: string | null }
  | { type: "delete"; itemId: string }
  | { type: "update"; itemId: string; patch: Partial<BoardItem> }
  | { type: "mergeQuantity"; itemId: string; quantity: number };

/**
 * Applies one mutation on top of server data. Used by `useOptimistic` for the online
 * 0ms path and by the offline queue, which replays its whole log on every render.
 */
export function applyMutation(
  items: BoardItem[],
  mutation: BoardMutation,
): BoardItem[] {
  switch (mutation.type) {
    case "add": {
      // The same add can still be in React's optimistic state and in the offline
      // log. It can also be in a fresh server response before the log clears.
      const clientId = mutation.item.clientId ?? optimisticClientId(mutation.item.id);
      if (items.some((item) => item.id === mutation.item.id ||
        (clientId !== null && item.clientId === clientId))) return items;
      return [...items, mutation.item];
    }

    case "toggle":
      return items.map((item) =>
        matchesItem(item, mutation.itemId)
          ? {
              ...item,
              isChecked: mutation.isChecked,
              checkedBy: mutation.isChecked ? mutation.by : null,
              updatedAt: new Date().toISOString(),
            }
          : item,
      );

    case "delete":
      return items.filter((item) => !matchesItem(item, mutation.itemId));

    case "update":
      return items.map((item) =>
        matchesItem(item, mutation.itemId) ? { ...item, ...mutation.patch } : item,
      );

    case "mergeQuantity":
      return items.map((item) =>
        matchesItem(item, mutation.itemId)
          ? { ...item, quantity: mutation.quantity }
          : item,
      );
  }
}

export function applyMutations(
  items: BoardItem[],
  mutations: readonly BoardMutation[],
): BoardItem[] {
  return mutations.reduce(applyMutation, items);
}

/** Matches the server-side merge rule: same normalized name, still open, oldest first. */
export function findOpenByNorm(
  items: BoardItem[],
  nameNorm: string,
  normalize: (value: string) => string,
): BoardItem | undefined {
  return items.reduce<BoardItem | undefined>((oldest, item) => {
    if (item.isChecked || normalize(item.name) !== nameNorm) return oldest;
    if (!oldest || item.createdAt < oldest.createdAt ||
        (item.createdAt === oldest.createdAt && item.id < oldest.id)) return item;
    return oldest;
  }, undefined);
}
