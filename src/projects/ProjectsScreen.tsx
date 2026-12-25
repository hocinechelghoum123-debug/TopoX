// إدارة المشاريع — projects dashboard: statistics (inside this
// module only), search/filter/sort, upcoming deadlines, project list.

import { useState } from "react";
import { AlertTriangle, CalendarClock, FolderOpen } from "lucide-react";
import { useT } from "../i18n";
import { fmtDA, formatDate, num, todayStr, type Project, type State } from "../lib";
import {
  AddButton, Card, EmptyState, ScreenHeader, SearchBox, inputClass,
} from "../ui";
import { L, useTri } from "../field/tri";
import type { Route } from "../shared/route";
import { ProjectCard, ProjectForm } from "./Projects";
import { ProgressBar } from "./ProjectPanels";
import {
  filterProjects, projectDashboard,
  type ProjectFilter, type ProjectSort,
} from "./projectLogic";

export function ProjectsScreen({ state, go }: { state: State; go: (r: Route) => void }) {
  const { t, lang } = useT();
  const t3 = useTri();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<ProjectFilter>("all");
  const [clientId, setClientId] = useState("");
  const [sort, setSort] = useState<ProjectSort>("recent");
  const [form, setForm] = useState<Project | "new" | null>(null);
  const today = todayStr();
  const dash = projectDashboard(state.projects, state.expenses ?? [], today);
  const visible = filterProjects(state.projects, {
    query, filter, sort, today,
    clientId: clientId ? Number(clientId) : null,
  });

  const stats: [string, string, boolean][] = [
    [t3(L("كل المشاريع", "Tous les projets", "All projects")), num(dash.total), false],
    [t("جارٍ"), num(dash.active), false],
    [t3(L("متأخرة التسليم", "En retard", "Overdue")), num(dash.overdue), dash.overdue > 0],
    [t3(L("تسليم قريب", "Échéance proche", "Due soon")), num(dash.dueSoon), dash.dueSoon > 0],
    [t3(L("منتهية", "Terminés", "Finished")), num(dash.done), false],
    [t3(L("متوقف مؤقتاً", "En pause", "Paused")), num(dash.paused), false],
  ];

  return (
    <div className="pt-2">
      <ScreenHeader
        title={`${t3(L("إدارة المشاريع", "Gestion des projets", "Project management"))} · ${num(dash.total)}`}
        subtitle={t3(L(
          "مشاريعك وعملاؤك وآجال التسليم والمصاريف في مكان واحد",
          "Vos projets, clients, échéances et dépenses en un seul endroit",
          "Your projects, clients, deadlines and expenses in one place",
        ))}
        onBack={() => go({ kind: "home" })}
        action={(
          <AddButton
            label={t("مشروع جديد")}
            onClick={() => setForm("new")}
          />
        )}
      />
      <div className="space-y-4">
        <Card>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
            {stats.map(([label, value, alert]) => (
              <div
                key={label}
                className={`rounded-2xl p-3 text-center ring-1 ${alert
                  ? "bg-red-50 ring-red-300 dark:bg-red-950/40 dark:ring-red-800"
                  : "bg-[var(--surface-alt)] ring-[var(--border)]"}`}
              >
                <p className={`num text-xl font-bold leading-snug ${alert ? "text-red-700 dark:text-red-300" : ""}`}>
                  {value}
                </p>
                <p className="text-xs font-semibold text-[var(--dim)]">{label}</p>
              </div>
            ))}
          </div>
          <div className="mt-4">
            <div className="mb-1.5 flex items-center justify-between gap-2 text-sm">
              <span className="font-semibold">
                {t3(L("متوسط تقدم المشاريع المفتوحة", "Avancement moyen des projets ouverts", "Average progress of open projects"))}
              </span>
              <span className="num font-bold">{dash.avgProgressOpen}%</span>
            </div>
            <ProgressBar value={dash.avgProgressOpen} />
          </div>
          <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm text-[var(--dim)]">
            <span>
              {t3(L("مجموع المبالغ المتفق عليها", "Total des montants convenus", "Total agreed amounts"))}
              {": "}<span className="num font-bold text-[var(--text)]">{fmtDA(dash.totalBudget, lang)}</span>
            </span>
            <span>
              {t3(L("مجموع المصاريف", "Total des dépenses", "Total expenses"))}
              {": "}<span className="num font-bold text-[var(--text)]">{fmtDA(dash.totalExpenses, lang)}</span>
            </span>
          </div>
          {dash.upcoming.length > 0 && (
            <div className="mt-4 border-t border-[var(--border)] pt-3">
              <h2 className="mb-2 flex items-center gap-2 font-bold">
                <CalendarClock size={18} aria-hidden className="text-[var(--accent-ink)]" />
                {t3(L("تسليمات قادمة (30 يوماً)", "Livraisons à venir (30 j)", "Upcoming deadlines (30 days)"))}
              </h2>
              <ul className="space-y-1.5">
                {dash.upcoming.slice(0, 5).map(({ project, daysLeft }) => (
                  <li key={project.id}>
                    <button
                      type="button"
                      onClick={() => go({ kind: "project", id: project.id })}
                      aria-label={t(`فتح مشروع ${project.name}`)}
                      className="flex w-full items-center justify-between gap-3 rounded-xl bg-[var(--surface-alt)] px-3 py-2.5 text-start ring-1 ring-[var(--border)] active:scale-[0.99]"
                    >
                      <span className="min-w-0 truncate font-semibold">{project.name}</span>
                      <span className={`num shrink-0 text-sm font-bold ${daysLeft <= 7
                        ? "text-amber-700 dark:text-amber-300" : "text-[var(--dim)]"}`}>
                        {project.deadline ? formatDate(lang, project.deadline) : ""}
                        {" · "}
                        {daysLeft === 0
                          ? t3(L("اليوم", "aujourd'hui", "today"))
                          : t3(L(`بعد ${daysLeft} يوم`, `dans ${daysLeft} j`, `in ${daysLeft} days`))}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {dash.overdue > 0 && (
            <p className="mt-3 flex items-center gap-2 rounded-xl bg-red-50 px-3 py-2 text-sm font-semibold text-red-800 ring-1 ring-red-300 dark:bg-red-950/40 dark:text-red-200 dark:ring-red-800">
              <AlertTriangle size={17} aria-hidden className="shrink-0" />
              {t3(L(
                `${dash.overdue} مشروع تجاوز أجل تسليمه — رتّب حسب الأجل لرؤيتها أولاً.`,
                `${dash.overdue} projet(s) en retard — triez par échéance pour les voir d'abord.`,
                `${dash.overdue} project(s) past deadline — sort by deadline to see them first.`,
              ))}
            </p>
          )}
        </Card>

        <div className="space-y-2.5">
          <SearchBox
            value={query} onChange={setQuery}
            label={t3(L(
              "ابحث عن مشروع (الاسم، العميل، البلدية، الموقع)",
              "Rechercher un projet (nom, client, commune, lieu)",
              "Search projects (name, client, commune, location)",
            ))}
          />
          <div className="grid grid-cols-3 gap-2">
            <select
              aria-label={t3(L("تصفية حسب الحالة", "Filtrer par statut", "Filter by status"))}
              value={filter}
              onChange={(e) => setFilter(e.target.value as ProjectFilter)}
              className={inputClass}
            >
              <option value="all">{t3(L("كل الحالات", "Tous statuts", "All statuses"))}</option>
              <option value="active">{t("جارٍ")}</option>
              <option value="paused">{t("متوقف مؤقتاً")}</option>
              <option value="done">{t("منتهٍ")}</option>
              <option value="overdue">{t3(L("متأخرة فقط", "En retard seulement", "Overdue only"))}</option>
            </select>
            <select
              aria-label={t3(L("تصفية حسب العميل", "Filtrer par client", "Filter by client"))}
              value={clientId}
              onChange={(e) => setClientId(e.target.value)}
              className={inputClass}
            >
              <option value="">{t3(L("كل العملاء", "Tous les clients", "All clients"))}</option>
              {state.clients.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
            <select
              aria-label={t3(L("ترتيب المشاريع", "Trier les projets", "Sort projects"))}
              value={sort}
              onChange={(e) => setSort(e.target.value as ProjectSort)}
              className={inputClass}
            >
              <option value="recent">{t3(L("الأحدث تعديلاً", "Récemment modifiés", "Recently updated"))}</option>
              <option value="deadline">{t3(L("أقرب أجل تسليم", "Échéance la plus proche", "Nearest deadline"))}</option>
              <option value="progress">{t3(L("الأكثر تقدماً", "Plus avancés", "Most progress"))}</option>
              <option value="name">{t3(L("الاسم أ–ي", "Nom A–Z", "Name A–Z"))}</option>
            </select>
          </div>
        </div>

        {state.projects.length === 0 ? (
          <EmptyState
            title={t("لا مشاريع بعد")}
            body={t3(L(
              "أنشئ أول مشروع: العميل، الموقع، أجل التسليم، ثم نقاط الرفع والمصاريف والتقارير.",
              "Créez votre premier projet : client, lieu, échéance, puis points, dépenses et rapports.",
              "Create your first project: client, location, deadline, then points, expenses and reports.",
            ))}
            actionLabel={t("مشروع جديد")}
            onAction={() => setForm("new")}
          />
        ) : visible.length === 0 ? (
          <EmptyState
            title={t3(L("لا مشاريع تطابق البحث", "Aucun projet ne correspond", "No projects match"))}
            body={t3(L(
              "جرّب كلمة أخرى أو غيّر التصفية.",
              "Essayez un autre mot ou changez le filtre.",
              "Try another word or change the filter.",
            ))}
          />
        ) : (
          <section>
            <h2 className="mb-2.5 flex items-center gap-2 text-lg font-bold">
              <FolderOpen size={20} aria-hidden className="text-[var(--accent-ink)]" />
              {t("المشاريع")} <span className="num text-[var(--dim)]">· {visible.length}</span>
            </h2>
            <div className="grid gap-3 md:grid-cols-2">
              {visible.map((p) => (
                <ProjectCard
                  key={p.id} project={p} state={state}
                  onOpen={() => go({ kind: "project", id: p.id })}
                />
              ))}
            </div>
          </section>
        )}
      </div>
      {form && (
        <ProjectForm
          clients={state.clients}
          project={form === "new" ? null : form}
          onClose={() => setForm(null)}
          onSaved={(id) => { setForm(null); go({ kind: "project", id }); }}
        />
      )}
    </div>
  );
}
