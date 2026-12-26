// Shared preferences hook + backup export, used by Settings, Reports,
// the floating button and the reminder banner.

import { useMemo } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";
import {
  downloadText, mergePrefs, todayStr, type Prefs, type State,
} from "./lib";
import type { Tri } from "./field/tri";

/** Shown wherever a backup is offered/restored (AR, FR, EN): the
 *  JSON backup carries rows + metadata only, never file bytes. */
export const BACKUP_FILE_BYTES_WARNING: Tri = [
  "تنبيه: النسخة الاحتياطية لا تشمل المرفقات ولا محتوى الملفات (ملفات المكتبة والصور والتسجيلات الصوتية وشعار الشركة) — تحفظ البيانات والبيانات الوصفية فقط. احتفظ بالملفات الأصلية منفصلة؛ الاستعادة لن تعيدها.",
  "Attention : la sauvegarde n'inclut ni les pièces jointes ni le contenu des fichiers (fichiers de la bibliothèque, photos, enregistrements audio et logo d'entreprise) — seules les données et les métadonnées sont conservées. Gardez les fichiers originaux à part ; la restauration ne les ramènera pas.",
  "Warning: the backup does not include attachments or file contents (library files, photos, audio recordings, or the company logo) — only data and metadata are saved. Keep the original files separately; restoring will not bring them back.",
];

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

/** The JSON backup payload (same shape importBackup restores).
 *  Attachments and every file's bytes are deliberately absent —
 *  see BACKUP_FILE_BYTES_WARNING; `fileBytesIncluded: false` records
 *  that in the file itself (older importers ignore the extra field). */
export function buildBackupPayload(state: State, prefs: Prefs) {
  return {
    app: "TOPOX",
    exportedAt: new Date().toISOString(),
    fileBytesIncluded: false,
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
}

/** Download the full JSON backup (same shape importBackup restores). */
export function downloadBackup(state: State, prefs: Prefs): void {
  downloadText(
    `topox-backup-${todayStr()}.json`,
    JSON.stringify(buildBackupPayload(state, prefs), null, 2),
    "application/json;charset=utf-8",
  );
}
