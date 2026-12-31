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

/** Full backup ZIP for saving on the phone (Files/Downloads or the
 *  share sheet): the JSON backup PLUS every stored file's bytes —
 *  project attachments, library files, benchmark/site photos, audio
 *  and the company logo — with a manifest. Built entirely on-device;
 *  nothing is uploaded anywhere. Files whose bytes are missing on
 *  this device are listed in the manifest instead of failing. */
export async function buildFullBackupZip(
  state: State, prefs: Prefs,
): Promise<{ blob: Blob; fileCount: number; missingCount: number }> {
  const { zipBlob, safeZipEntryName } = await import("./export/zip");
  const entries: { name: string; blob: Blob }[] = [];
  const manifest: { path: string; name: string; sizeBytes: number; kind: string }[] = [];
  const missing: string[] = [];
  const projectName = (id: number) =>
    state.projects.find((p) => p.id === id)?.name ?? `project-${id}`;

  const add = async (path: string, url: string | null, kind: string) => {
    if (!url) { missing.push(path); return; }
    try {
      const blob = await (await fetch(url)).blob();
      const safe = safeZipEntryName(path);
      entries.push({ name: safe, blob });
      manifest.push({ path: safe, name: path, sizeBytes: blob.size, kind });
    } catch {
      missing.push(path);
    }
  };

  for (const a of state.attachments) {
    await add(`attachments/${projectName(a.projectId)}/${a.id}-${a.name}`, a.url, "attachment");
  }
  for (const l of state.library) {
    if (l.deletedAt || !l.hasFile) continue;
    await add(`library/${l.folder}/${l.id}-${l.name}`, l.url, "library");
  }
  for (const b of state.benchmarks ?? []) {
    if (b.photoUrl) await add(`benchmarks/${projectName(b.projectId)}/${b.id}-${b.photoName || b.name}`, b.photoUrl, "benchmark-photo");
  }
  for (const n of state.siteNotes ?? []) {
    if (n.photoUrl) await add(`site-notes/${n.id}-${n.photoName || n.title}`, n.photoUrl, "site-photo");
    if (n.audioUrl) await add(`site-notes/${n.id}-${n.audioName || `${n.title}.audio`}`, n.audioUrl, "site-audio");
  }
  if (state.settings.companyLogoUrl) {
    await add("company/logo", state.settings.companyLogoUrl, "company-logo");
  }

  const payload = { ...buildBackupPayload(state, prefs), fileBytesIncluded: true };
  entries.unshift({
    name: "topox-backup.json",
    blob: new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" }),
  });
  entries.push({
    name: "manifest.json",
    blob: new Blob([JSON.stringify({
      app: "TOPOX",
      exportedAt: new Date().toISOString(),
      note: "Full backup: topox-backup.json (data) + attachments/library/photos/audio file bytes. Keep this ZIP in your phone Files/Downloads or your own storage. No server was involved.",
      files: manifest,
      missing,
    }, null, 2)], { type: "application/json" }),
  });
  const blob = await zipBlob(entries);
  return { blob, fileCount: manifest.length, missingCount: missing.length };
}

/** Build the full ZIP and save it to the phone via share/download. */
export async function saveFullBackupToPhone(
  state: State, prefs: Prefs,
): Promise<{ method: "share" | "download"; fileCount: number; missingCount: number; sizeBytes: number }> {
  const { saveBlobToPhone } = await import("./shared/files");
  const { blob, fileCount, missingCount } = await buildFullBackupZip(state, prefs);
  const method = await saveBlobToPhone(blob, `topox-full-backup-${todayStr()}.zip`);
  return { method, fileCount, missingCount, sizeBytes: blob.size };
}
