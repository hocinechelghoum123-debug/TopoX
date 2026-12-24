// Split from App.tsx (P0 modularisation) — behaviour unchanged.
import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { CalendarClock, CheckSquare, NotebookPen, Pencil } from "lucide-react";
import { api } from "../api";
import { useT } from "../i18n";
import { daysUntil, formatDate, formatDateTime, type Note, type Project, type State, type Task } from "../lib";
import { AddButton, Card, DeleteButton, EmptyState, ErrorText, ExampleBadge, Field, Modal, PrimaryButton, ScreenHeader, SearchBox, inputClass } from "../ui";
import { FIELDS, useInvalidate } from "../shared/state";
import type { Route } from "../shared/route";
import { SiteNotesPanel } from "../field/FieldPanels";

export function ProjectSelect({
  projects, value, onChange, label,
}: {
  projects: Project[];
  value: string;
  onChange: (v: string) => void;
  label: string;
}) {
  const { t } = useT();
  return (
    <Field label={label}>
      <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} className={inputClass}>
        <option value="">{t("بدون مشروع")}</option>
        {projects.map((p) => (
          <option key={p.id} value={p.id}>{p.name}</option>
        ))}
      </select>
    </Field>
  );
}

export function NoteForm({
  note, projects, defaultProjectId, onClose,
}: {
  note: Note | null;
  projects: Project[];
  defaultProjectId: number | null;
  onClose: () => void;
}) {
  const { t } = useT();
  const invalidate = useInvalidate();
  const [title, setTitle] = useState(note?.title ?? "");
  const [body, setBody] = useState(note?.body ?? "");
  const [projectId, setProjectId] = useState(
    note?.projectId != null ? String(note.projectId) : defaultProjectId != null ? String(defaultProjectId) : "",
  );
  const [error, setError] = useState("");
  const save = useMutation({
    mutationFn: () => api.saveNote({
      id: note?.id ?? null, title: title.trim(), body,
      projectId: projectId ? Number(projectId) : null,
    }),
    onSuccess: () => { invalidate(); onClose(); },
    onError: () => setError(t("تعذّر الحفظ، حاول مرة أخرى.")),
  });
  const remove = useMutation({
    mutationFn: () => api.deleteNote({ id: note?.id ?? 0 }),
    onSuccess: () => { invalidate(); onClose(); },
    onError: () => setError(t("تعذّر الحذف، حاول مرة أخرى.")),
  });
  return (
    <Modal title={note ? t("تعديل الملاحظة") : t("ملاحظة جديدة")} onClose={onClose}>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (!title.trim()) { setError(t("عنوان الملاحظة مطلوب.")); return; }
          setError("");
          save.mutate();
        }}
      >
        <Field label={t("العنوان *")}>
          <input {...FIELDS.saveNote.title} aria-label={t("عنوان الملاحظة")} value={title} onChange={(e) => setTitle(e.target.value)} placeholder={t("مثال: نقاط ارتكاز الجهة الشرقية")} className={inputClass} />
        </Field>
        <Field label={t("النص")}>
          <textarea {...FIELDS.saveNote.body} aria-label={t("نص الملاحظة")} value={body} onChange={(e) => setBody(e.target.value)} rows={6} placeholder={t("اكتب ملاحظاتك الميدانية هنا…")} className={inputClass} />
        </Field>
        <ProjectSelect projects={projects} value={projectId} onChange={setProjectId} label={t("المشروع المرتبط")} />
        <ErrorText>{error}</ErrorText>
        <PrimaryButton type="submit" disabled={save.isPending}>{t("حفظ الملاحظة")}</PrimaryButton>
        {note && (
          <div className="flex justify-start pt-1">
            <DeleteButton label={t(`حذف ملاحظة ${note.title}`)} onDelete={() => remove.mutate()} />
          </div>
        )}
      </form>
    </Modal>
  );
}

export function TaskForm({
  task, projects, onClose,
}: {
  task: Task | null;
  projects: Project[];
  onClose: () => void;
}) {
  const { t } = useT();
  const invalidate = useInvalidate();
  const [title, setTitle] = useState(task?.title ?? "");
  const [dueDate, setDueDate] = useState(task?.dueDate ?? "");
  const [projectId, setProjectId] = useState(task?.projectId != null ? String(task.projectId) : "");
  const [error, setError] = useState("");
  const save = useMutation({
    mutationFn: () => api.saveTask({
      id: task?.id ?? null, title: title.trim(), dueDate,
      projectId: projectId ? Number(projectId) : null,
    }),
    onSuccess: () => { invalidate(); onClose(); },
    onError: () => setError(t("تعذّر الحفظ، حاول مرة أخرى.")),
  });
  const remove = useMutation({
    mutationFn: () => api.deleteTask({ id: task?.id ?? 0 }),
    onSuccess: () => { invalidate(); onClose(); },
    onError: () => setError(t("تعذّر الحذف، حاول مرة أخرى.")),
  });
  return (
    <Modal title={task ? t("تعديل المهمة") : t("مهمة جديدة")} onClose={onClose}>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (!title.trim()) { setError(t("عنوان المهمة مطلوب.")); return; }
          setError("");
          save.mutate();
        }}
      >
        <Field label={t("المهمة *")}>
          <input {...FIELDS.saveTask.title} aria-label={t("عنوان المهمة")} value={title} onChange={(e) => setTitle(e.target.value)} placeholder={t("مثال: تسليم المخطط للزبون")} className={inputClass} />
        </Field>
        <Field label={t("تاريخ الاستحقاق")}>
          <input type="date" aria-label={t("تاريخ استحقاق المهمة")} value={dueDate} onChange={(e) => setDueDate(e.target.value)} className={`${inputClass} num`} />
        </Field>
        <ProjectSelect projects={projects} value={projectId} onChange={setProjectId} label={t("المشروع المرتبط")} />
        <ErrorText>{error}</ErrorText>
        <PrimaryButton type="submit" disabled={save.isPending}>{t("حفظ المهمة")}</PrimaryButton>
        {task && (
          <div className="flex justify-start pt-1">
            <DeleteButton label={t(`حذف مهمة ${task.title}`)} onDelete={() => remove.mutate()} />
          </div>
        )}
      </form>
    </Modal>
  );
}

export function NotesScreen({ state, go }: { state: State; go: (r: Route) => void }) {
  const { t, lang } = useT();
  const invalidate = useInvalidate();
  const [query, setQuery] = useState("");
  const [noteForm, setNoteForm] = useState<Note | "new" | null>(null);
  const [taskForm, setTaskForm] = useState<Task | "new" | null>(null);
  const toggle = useMutation({
    mutationFn: (t: Task) => api.toggleTask({ id: t.id, done: !t.done }),
    onSuccess: invalidate,
    onError: () => {},
  });
  const q = query.trim();
  const notes = state.notes.filter((n) => !q || n.title.includes(q) || n.body.includes(q));
  const tasks = state.tasks.filter((t) => !q || t.title.includes(q));
  const projectName = (pid: number | null) => state.projects.find((p) => p.id === pid)?.name;

  return (
    <div className="pt-2">
      <ScreenHeader title={t("المفكرة والمهام")} subtitle={t("ملاحظات ميدانية ومهامك اليومية")} onBack={() => go({ kind: "home" })} />
      <div className="space-y-5">
        <SearchBox value={query} onChange={setQuery} label={t("ابحث في الملاحظات والمهام")} />

        <SiteNotesPanel state={state} />

        <section>
          <div className="mb-2 flex items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-lg font-bold">
              <CheckSquare size={22} aria-hidden /> {t("المهام")}
            </h2>
            <AddButton label={t("مهمة جديدة")} onClick={() => setTaskForm("new")} />
          </div>
          {tasks.length === 0 ? (
            <EmptyState
              title={q ? t("لا مهام مطابقة") : t("لا مهام بعد")}
              body={q ? t("جرّب كلمة أخرى في البحث.") : t("أضف مهامك: خروج ميداني، تسليم مخطط، معايرة جهاز…")}
              actionLabel={q ? undefined : t("مهمة جديدة")}
              onAction={q ? undefined : () => setTaskForm("new")}
            />
          ) : (
            <Card className="!p-2">
              <ul className="divide-y divide-[var(--border)]">
                {tasks.map((task) => {
                  const due = daysUntil(task.dueDate);
                  return (
                    <li key={task.id} className="flex items-center gap-2 px-2 py-1">
                      <label className="flex min-h-11 flex-1 cursor-pointer items-center gap-3 py-1">
                        <input
                          type="checkbox"
                          checked={task.done}
                          onChange={() => toggle.mutate(task)}
                          aria-label={t(`إنجاز مهمة ${task.title}`)}
                          className="h-6 w-6 shrink-0 accent-[#F5C400]"
                        />
                        <span className="min-w-0">
                          <span className={`block font-semibold leading-snug ${task.done ? "text-[var(--dim)] line-through" : ""}`}>
                            {task.title}
                          </span>
                          <span className="flex flex-wrap gap-x-3 text-sm text-[var(--dim)]">
                            {task.dueDate && (
                              <span className={!task.done && due !== null && due < 0 ? "font-bold text-[var(--danger)]" : ""}>
                                <CalendarClock size={14} className="me-1 inline" aria-hidden />
                                {formatDate(lang, task.dueDate)}
                                {!task.done && due !== null && due < 0 ? t(" — متأخرة") : ""}
                                {!task.done && due === 0 ? t(" — اليوم") : ""}
                              </span>
                            )}
                            {projectName(task.projectId) && <span>{projectName(task.projectId)}</span>}
                            {task.isExample && <ExampleBadge />}
                          </span>
                        </span>
                      </label>
                      <button
                        type="button"
                        onClick={() => setTaskForm(task)}
                        aria-label={t(`تعديل مهمة ${task.title}`)}
                        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[var(--dim)] ring-1 ring-[var(--border)] active:scale-95"
                      >
                        <Pencil size={18} aria-hidden />
                      </button>
                    </li>
                  );
                })}
              </ul>
            </Card>
          )}
        </section>

        <section>
          <div className="mb-2 flex items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-lg font-bold">
              <NotebookPen size={22} aria-hidden /> {t("الملاحظات")}
            </h2>
            <AddButton label={t("ملاحظة جديدة")} onClick={() => setNoteForm("new")} />
          </div>
          {notes.length === 0 ? (
            <EmptyState
              title={q ? t("لا ملاحظات مطابقة") : t("لا ملاحظات بعد")}
              body={q ? t("جرّب كلمة أخرى في البحث.") : t("دوّن ملاحظات الميدان: نقاط الارتكاز، الجيران، حالة الأرض…")}
              actionLabel={q ? undefined : t("ملاحظة جديدة")}
              onAction={q ? undefined : () => setNoteForm("new")}
            />
          ) : (
            <div className="space-y-3">
              {notes.map((n) => (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => setNoteForm(n)}
                  className="block w-full rounded-[var(--radius)] bg-[var(--surface)] p-4 text-start shadow-sm ring-1 ring-[var(--border)] active:scale-[0.99]"
                  aria-label={t(`فتح ملاحظة ${n.title}`)}
                >
                  <span className="flex flex-wrap items-center gap-2 font-bold">
                    {n.title}
                    {n.isExample && <ExampleBadge />}
                  </span>
                  {n.body && <span className="mt-1 line-clamp-3 block text-sm text-[var(--dim)]">{n.body}</span>}
                  <span className="mt-1 block text-xs text-[var(--dim)]">
                    {formatDateTime(lang, n.updatedAt)}
                    {projectName(n.projectId) ? ` • ${projectName(n.projectId)}` : ""}
                  </span>
                </button>
              ))}
            </div>
          )}
        </section>
      </div>

      {noteForm && (
        <NoteForm
          note={noteForm === "new" ? null : noteForm}
          projects={state.projects}
          defaultProjectId={null}
          onClose={() => setNoteForm(null)}
        />
      )}
      {taskForm && (
        <TaskForm
          task={taskForm === "new" ? null : taskForm}
          projects={state.projects}
          onClose={() => setTaskForm(null)}
        />
      )}
    </div>
  );
}

// ---------------- Quantities ----------------
