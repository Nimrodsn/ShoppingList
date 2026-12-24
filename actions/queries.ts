import "server-only";
import { cache } from "react";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { requireHousehold } from "@/lib/auth/household";
import type { Board, BoardItem, CategoryRef } from "@/types/board";

const ITEM_COLUMNS =
  "id, client_id, list_id, name, quantity, unit, note, is_checked, is_urgent, position, category_id, added_by, checked_by, created_at, updated_at";

type ItemRow = {
  id: string;
  client_id: string | null;
  list_id: string;
  name: string;
  quantity: number | null;
  unit: string | null;
  note: string | null;
  is_checked: boolean;
  is_urgent: boolean;
  position: number;
  category_id: string | null;
  added_by: string | null;
  checked_by: string | null;
  created_at: string;
  updated_at: string;
};

function toBoardItem(row: ItemRow): BoardItem {
  return {
    id: row.id,
    clientId: row.client_id,
    listId: row.list_id,
    name: row.name,
    quantity: row.quantity,
    unit: row.unit,
    note: row.note,
    isChecked: row.is_checked,
    isUrgent: row.is_urgent,
    position: row.position,
    categoryId: row.category_id,
    addedBy: row.added_by,
    checkedBy: row.checked_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export const getCategories = cache(async (): Promise<CategoryRef[]> => {
  const householdId = await requireHousehold();

  const { data, error } = await supabaseAdmin()
    .from("categories")
    .select("id, key, name, emoji, color, position")
    .eq("household_id", householdId)
    .eq("is_archived", false)
    .order("position");

  if (error) throw new Error("לא הצלחנו לטעון את הקטגוריות");
  return data;
});

/** Older lists remain in storage and in backups; all their items share one board. */
export const getBoard = cache(async (): Promise<Board | null> => {
  const householdId = await requireHousehold();
  const supabase = supabaseAdmin();

  const [primary, firstPage] = await Promise.all([
    supabase.from("lists").select("id").eq("household_id", householdId)
      .order("position").order("created_at").order("id").limit(1).maybeSingle(),
    readItems(0),
  ]);
  if (primary.error) throw new Error("לא הצלחנו לטעון את הרשימה");
  if (!primary.data) return null;

  // Supabase caps each response. Combining old lists must not hide later rows.
  const items: BoardItem[] = [];
  for (let result = firstPage, offset = 0; ; offset += pageSize, result = await readItems(offset)) {
    if (result.error) throw new Error("לא הצלחנו לטעון את הפריטים");
    items.push(...result.data.map(toBoardItem));
    if (result.data.length < pageSize) break;
  }

  return { activeListId: primary.data.id, items };

  function readItems(offset: number) {
    return supabase.from("items").select(ITEM_COLUMNS).eq("household_id", householdId)
      .order("position").order("created_at").order("id").range(offset, offset + pageSize - 1);
  }
});

const pageSize = 500;
