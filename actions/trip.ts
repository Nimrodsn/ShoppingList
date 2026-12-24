"use server";

import { revalidatePath } from "next/cache";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { getMember, requireHousehold } from "@/lib/auth/household";
import { AddStaplesSchema, ItemNameSchema } from "@/lib/schemas";
import { addItem } from "@/actions/items";
import { normalizeHebrew } from "@/lib/hebrew";

export type CloseTripResult = {
  archived: number;
  remaining: number;
};

/**
 * Ends a shopping trip: every checked item moves to purchase_history, the catalog
 * learns it was bought, and the rows are removed from the list. Open items stay.
 * Each stored list is closed in a locked SQL transaction (public.close_trip): the archived
 * set and the deleted set are exactly the same rows, a retry heals instead of
 * losing items, and the item's own id stays the history client_id, so a replay
 * can never duplicate history.
 */
export async function closeTrip(): Promise<CloseTripResult> {
  const householdId = await requireHousehold();
  const supabase = supabaseAdmin();
  const member = await getMember();

  const { data: lists, error: listError } = await supabase.from("lists")
    .select("id").eq("household_id", householdId).order("id");
  if (listError) throw new Error("לא הצלחנו לסגור את הקנייה");

  const result: CloseTripResult = { archived: 0, remaining: 0 };
  try {
    for (const list of lists) {
      const { data, error } = await supabase.rpc("close_trip", {
        p_household_id: householdId,
        p_list_id: list.id,
        p_purchased_by: member?.name ?? null,
      });
      if (error) throw new Error("לא הצלחנו לסגור את הקנייה");

      const outcome = data as { archived?: unknown; remaining?: unknown } | null;
      if (typeof outcome?.archived === "number") result.archived += outcome.archived;
      if (typeof outcome?.remaining === "number") result.remaining += outcome.remaining;
    }
  } finally {
    // If a legacy list fails, show the true state of the lists already archived.
    // Closing again is safe: the RPC never archives a row twice.
    revalidatePath("/");
    revalidatePath("/shop");
    revalidatePath("/history");
  }
  return result;
}

export type AddStaplesResult = { added: number; merged: number };

/** Adds the weekly basket in one tap, item by item so repeats merge instead of failing. */
export async function addStaples(raw: unknown): Promise<AddStaplesResult> {
  const householdId = await requireHousehold();
  const { listId, catalogItemIds } = AddStaplesSchema.parse(raw);
  const supabase = supabaseAdmin();

  const { data: entries } = await supabase
    .from("catalog_items")
    .select("id, name, default_unit")
    .in("id", catalogItemIds)
    .or(`household_id.is.null,household_id.eq.${householdId}`);

  const summary: AddStaplesResult = { added: 0, merged: 0 };

  for (const entry of entries ?? []) {
    const result = await addItem({
      clientId: crypto.randomUUID(),
      listId,
      name: entry.name,
      unit: entry.default_unit,
    });

    if (result.status === "merged") summary.merged += 1;
    else if (result.status === "added") summary.added += 1;
  }

  revalidatePath("/");
  return summary;
}

/**
 * Marks a product as part of the weekly basket. Works from the item sheet, where all we
 * have is a name, and from the weekly screen. The shared global catalog is never edited:
 * the household gets its own row, which overrides the global one for this family only.
 */
export async function setStaple(rawName: string, isStaple: boolean): Promise<void> {
  const householdId = await requireHousehold();
  const name = ItemNameSchema.parse(rawName);
  const supabase = supabaseAdmin();

  const { data: known } = await supabase
    .from("catalog_items")
    .select("category_key, default_unit, emoji")
    .or(`household_id.is.null,household_id.eq.${householdId}`)
    .eq("name_norm", normalizeHebrew(name))
    .order("household_id", { nullsFirst: false })
    .limit(1)
    .maybeSingle();

  const { error } = await supabase.from("catalog_items").upsert(
    {
      household_id: householdId,
      name,
      category_key: known?.category_key ?? "other",
      default_unit: known?.default_unit ?? "יח׳",
      emoji: known?.emoji ?? null,
      is_staple: isStaple,
    },
    { onConflict: "household_id, name_norm" },
  );

  if (error) throw new Error("לא הצלחנו לעדכן את הקנייה השבועית");

  revalidatePath("/staples");
  revalidatePath("/");
}
