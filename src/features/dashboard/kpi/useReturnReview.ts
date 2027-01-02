import { useState } from "react";
import { setReturnExcluded } from "@/services/workspace";
import type { Snapshot } from "@/types/workspace";
import { useSaveScorecard } from "./useSaveScorecard";

type Decision = { id: string; excluded: boolean };

export const useReturnReview = (snapshot: Snapshot) => {
  const [selected, select] = useState<string>();
  const save = useSaveScorecard(snapshot, ({ id, excluded }: Decision) =>
    setReturnExcluded(
      snapshot.scope,
      snapshot.revision ?? snapshot.report.asOf,
      id,
      excluded,
    ),
  );
  return {
    selected,
    select,
    close: () => {
      if (save.isPending) return;
      select(undefined);
      save.reset();
    },
    save,
  };
};
