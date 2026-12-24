import { describe, expect, it } from "vitest";
import {
  applyMutation,
  applyMutations,
  findOpenByNorm,
  boardItemKey,
  splitBoard,
  isOptimisticId,
  optimisticId,
} from "@/lib/board";
import { normalizeHebrew } from "@/lib/hebrew";
import type { BoardItem } from "@/types/board";

function item(overrides: Partial<BoardItem> & { id: string; name: string }): BoardItem {
  return {
    quantity: null,
    unit: null,
    note: null,
    isChecked: false,
    isUrgent: false,
    position: 0,
    categoryId: null,
    addedBy: null,
    checkedBy: null,
    createdAt: "2026-01-01T10:00:00.000Z",
    updatedAt: "2026-01-01T10:00:00.000Z",
    ...overrides,
  };
}

describe("splitBoard", () => {
  it("keeps items from different lists and all categories in one list, with urgency first", () => {
    const items = [
      item({ id: "1", name: "עגבניות", listId: "main", categoryId: "cat-produce" }),
      item({ id: "2", name: "חלב", listId: "old", categoryId: "cat-dairy" }),
      item({ id: "3", name: "סוללות", listId: "main" }),
      item({ id: "4", name: "קמח", listId: "old", categoryId: "archived", isUrgent: true }),
      item({ id: "5", name: "לחם", isChecked: true, updatedAt: "2026-01-01T11:00:00.000Z" }),
      item({ id: "6", name: "ביצים", isChecked: true, updatedAt: "2026-01-01T12:00:00.000Z" }),
    ];

    const board = splitBoard(items);
    expect(board.open.map((entry) => entry.id)).toEqual(["4", "1", "2", "3"]);
    expect(board.checked.map((entry) => entry.id)).toEqual(["6", "5"]);
    expect(board.openCount).toBe(4);
    expect(board.checkedCount).toBe(2);
  });
});

describe("applyMutation", () => {
  const base = [
    item({ id: "1", name: "חלב", quantity: 1 }),
    item({ id: "2", name: "לחם" }),
  ];

  const clientId = "00000000-0000-4000-8000-000000000001";
  const optimistic = item({ id: optimisticId(clientId), name: "גבינה", quantity: 2 });
  const add = { type: "add", item: optimistic } as const;

  it("does not display an add twice when both the transition and offline queue apply it", () => {
    expect(applyMutations(base, [add, add])).toEqual([...base, optimistic]);
  });

  it("reconciles a server echo with the queued row without changing its render key", () => {
    const synced = item({ ...optimistic, id: "server-4", clientId, quantity: 3 });
    expect(applyMutation([...base, synced], add)).toEqual([...base, synced]);
    expect(boardItemKey(synced)).toBe(boardItemKey(optimistic));
  });

  it("preserves a queued edit for a new item even after the real id has arrived", () => {
    const synced = item({ ...optimistic, id: "server-4", clientId });
    const rows = applyMutations([synced], [add, {
      type: "update", itemId: optimistic.id, patch: { quantity: 5 },
    }]);
    expect(rows).toEqual([{ ...synced, quantity: 5 }]);
  });

  it("keeps different rows with the same name instead of erasing quantities or notes", () => {
    const existing = item({ id: "4", name: optimistic.name, note: "ללא לקטוז" });
    expect(applyMutation([existing], add)).toEqual([existing, optimistic]);
  });

  it("adds, deletes and updates", () => {
    const added = applyMutation(base, {
      type: "add",
      item: item({ id: "3", name: "ביצים" }),
    });
    expect(added.map((entry) => entry.id)).toEqual(["1", "2", "3"]);

    expect(
      applyMutation(base, { type: "delete", itemId: "1" }).map((entry) => entry.id),
    ).toEqual(["2"]);

    const updated = applyMutation(base, {
      type: "update",
      itemId: "2",
      patch: { note: "פרוס" },
    });
    expect(updated[1].note).toBe("פרוס");
    expect(updated[0]).toBe(base[0]);
  });

  it("records who checked an item and clears it on undo", () => {
    const checked = applyMutation(base, {
      type: "toggle",
      itemId: "1",
      isChecked: true,
      by: "דני",
    });
    expect(checked[0].isChecked).toBe(true);
    expect(checked[0].checkedBy).toBe("דני");

    const undone = applyMutation(checked, {
      type: "toggle",
      itemId: "1",
      isChecked: false,
      by: null,
    });
    expect(undone[0].isChecked).toBe(false);
    expect(undone[0].checkedBy).toBeNull();
  });

  it("merges a quantity instead of duplicating the row", () => {
    const merged = applyMutation(base, {
      type: "mergeQuantity",
      itemId: "1",
      quantity: 3,
    });
    expect(merged).toHaveLength(2);
    expect(merged[0].quantity).toBe(3);
  });

  it("replays a whole log in order", () => {
    const result = applyMutations(base, [
      { type: "add", item: item({ id: "3", name: "ביצים" }) },
      { type: "toggle", itemId: "3", isChecked: true, by: "אמא" },
      { type: "delete", itemId: "1" },
    ]);

    expect(result.map((entry) => entry.id)).toEqual(["2", "3"]);
    expect(result[1].checkedBy).toBe("אמא");
  });

  it("leaves the source array untouched", () => {
    applyMutation(base, { type: "delete", itemId: "1" });
    expect(base.map((entry) => entry.id)).toEqual(["1", "2"]);
  });
});

describe("findOpenByNorm", () => {
  const items = [
    item({ id: "1", name: "לחם אחיד", isChecked: true }),
    item({ id: "2", name: "לֶחֶם אָחִיד" }),
  ];

  it("matches the open row across spelling differences", () => {
    const found = findOpenByNorm(items, normalizeHebrew("לחם אחיד"), normalizeHebrew);
    expect(found?.id).toBe("2");
  });

  it("returns nothing when every match is already taken", () => {
    const found = findOpenByNorm(
      [items[0]],
      normalizeHebrew("לחם אחיד"),
      normalizeHebrew,
    );
    expect(found).toBeUndefined();
  });
});

describe("optimistic ids", () => {
  it("round-trips through the marker", () => {
    const id = optimisticId("00000000-0000-0000-0000-000000000001");
    expect(isOptimisticId(id)).toBe(true);
    expect(isOptimisticId(crypto.randomUUID())).toBe(false);
  });
});
