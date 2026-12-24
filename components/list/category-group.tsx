"use client";

import { motion } from "motion/react";
import { boardItemKey } from "@/lib/board";
import type { BoardItem } from "@/types/board";
import { ItemRow } from "@/components/list/item-row";

export function ItemList({
  items,
  onToggle,
  onDelete,
  onEdit,
  large,
}: {
  items: BoardItem[];
  onToggle: (item: BoardItem) => void;
  onDelete?: (item: BoardItem) => void;
  onEdit?: (item: BoardItem) => void;
  large?: boolean;
}) {
  return (
    <ul aria-label="רשימת קניות" className="space-y-2">
      {items.map((item) => (
        <motion.li
          key={boardItemKey(item)}
          layout
          transition={{ type: "spring", stiffness: 500, damping: 40 }}
        >
          <ItemRow
            item={item}
            onToggle={onToggle}
            onDelete={onDelete ?? noop}
            onEdit={onEdit ?? noop}
            large={large}
          />
        </motion.li>
      ))}
    </ul>
  );
}

function noop() {}
