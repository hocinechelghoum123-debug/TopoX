// Shared preferences hook + backup export, used by Settings, Reports,
// the floating button and the reminder banner.

import { useMemo } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";
import {
  downloadText, mergePrefs, todayStr, type Prefs, type State,
} from "./lib";

export function usePrefs(state: State) {
  const queryClient = useQueryClient();
  const prefs = useMemo(
    () => mergePrefs(state.settings.prefs),
    [state.settings.prefs],
  );
  const save = useMutation({
    mutationFn: (next: Prefs) =>
      api.savePrefs({ prefs: next as unknown as Record<string, unknown> }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["state"] }),
    onError: () => {},
  });
  const update = (patch: Partial<Prefs>) => save.mutate({ ...prefs, ...patch });
  return { prefs, update, save };
}

/** Download the full JSON backup (same shape importBackup restores). */
export function downloadBackup(state: State, prefs: Prefs): void {
  const payload = {
    app: "TOPOX",
    exportedAt: new Date().toISOString(),
    settings: {
      coordDecimals: state.settings.coordDecimals,
      angleUnit: state.settings.angleUnit,
      language: state.settings.language,
      prefs,
      companyName: state.settings.companyName ?? "",
    },
    projects: state.projects,
    clients: state.clients,
    projectEvents: state.projectEvents,
    points: state.points,
    notes: state.notes,
    tasks: state.tasks,
    calculations: state.calculations,
    quantityJobs: state.jobs,
    quantityItems: state.quantityItems,
    equipment: state.equipment,
    library: state.library,
    sketches: state.sketches,
    benchmarks: state.benchmarks ?? [],
    siteNotes: state.siteNotes ?? [],
    expenses: state.expenses ?? [],
  };
  downloadText(
    `topox-backup-${todayStr()}.json`,
    JSON.stringify(payload, null, 2),
    "application/json;charset=utf-8",
  );
}
