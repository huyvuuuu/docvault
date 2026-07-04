import { useState } from "react";

export function useMultiSelect() {
  const [checkedIds, setCheckedIds] = useState<Set<string>>(() => new Set());

  const toggleChecked = (fileId: string) => {
    setCheckedIds((current) => {
      const next = new Set(current);
      if (next.has(fileId)) {
        next.delete(fileId);
      } else {
        next.add(fileId);
      }
      return next;
    });
  };

  const clearChecked = () => setCheckedIds(new Set());
  const selectAll = (fileIds: string[]) => setCheckedIds(new Set(fileIds));

  return {
    checkedIds,
    checkedCount: checkedIds.size,
    toggleChecked,
    clearChecked,
    selectAll,
  };
}
