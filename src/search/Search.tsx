// Split from App.tsx (P0 modularisation) — behaviour unchanged.
import { useState, type ReactNode } from "react";
import { useT } from "../i18n";
import { CATEGORY_LABELS, FOLDER_LABELS, formatDate, formatDateTime, type State } from "../lib";
import { EmptyState, ExampleBadge, ScreenHeader, SearchBox } from "../ui";
import type { Route } from "../shared/route";

export function SearchScreen({ state, go }: { state: State; go: (r: Route) => void }) {
  const { t, lang } = useT();
  const [query, setQuery] = useState("");
  const q = query.trim();
  const match = (s: string) => q.length > 0 && s.toLowerCase().includes(q.toLowerCase());
  const projects = state.projects.filter((p) => match(p.name) || match(p.wilaya) || match(p.commune) || match(p.client));
  const notes = state.notes.filter((n) => match(n.title) || match(n.body));
  const tasks = state.tasks.filter((t) => match(t.title));
  const equipment = state.equipment.filter((e) => match(e.name) || match(e.model) || match(e.serial));
  const library = state.library.filter((l) => !l.deletedAt && match(l.name));
  const calcs = state.calculations.filter((c) => match(c.title));
  const clients = state.clients.filter((c) =>
    match(c.name) || match(c.company) || match(c.phone) || match(c.email));
  const total = projects.length + clients.length + notes.length + tasks.length + equipment.length + library.length + calcs.length;

  const group = (title: string, children: ReactNode, count: number) =>
    count > 0 ? (
      <section key={title}>
        <h2 className="mb-2 text-lg font-bold">{title} ({count})</h2>
        <div className="space-y-2">{children}</div>
      </section>
    ) : null;

  const row = (key: string, title: string, sub: string, route: Route, isExample = false) => (
    <button
      key={key}
      type="button"
      onClick={() => go(route)}
      className="block w-full rounded-[var(--radius)] bg-[var(--surface)] p-4 text-start shadow-sm ring-1 ring-[var(--border)] active:scale-[0.99]"
      aria-label={t(`فتح ${title}`)}
    >
      <span className="flex flex-wrap items-center gap-2 font-bold leading-snug">{title}{isExample && <ExampleBadge />}</span>
      {sub && <span className="block text-sm text-[var(--dim)]">{sub}</span>}
    </button>
  );

  return (
    <div className="pt-2">
      <ScreenHeader title={t("بحث")} subtitle={t("في المشاريع والعملاء والملاحظات والمعدات والمكتبة والتقارير")} onBack={() => go({ kind: "home" })} />
      <div className="space-y-5">
        <SearchBox value={query} onChange={setQuery} label={t("ابحث عن مشروع، ملاحظة، جهاز…")} />
        {!q && (
          <EmptyState
            title={t("ابحث في كل شيء")}
            body={t("اكتب اسم مشروع أو زبون أو جهاز أو كلمة من ملاحظة، وستظهر النتائج مجمّعة هنا.")}
          />
        )}
        {q && total === 0 && (
          <EmptyState title={t("لا نتائج")} body={t(`لا شيء يطابق «${q}». جرّب كلمة أقصر أو تحقق من الإملاء.`)} />
        )}
        {group(t("المشاريع"), projects.map((p) =>
          row(`p${p.id}`, p.name, [p.commune, p.wilaya, p.client].filter(Boolean).join(" • "), { kind: "project", id: p.id }, p.isExample),
        ), projects.length)}
        {group(t("العملاء"), clients.map((c) =>
          row(`cl${c.id}`, c.name, [c.company, c.phone, c.commune, c.wilaya].filter(Boolean).join(" • "), { kind: "client", id: c.id }, c.isExample),
        ), clients.length)}
        {group(t("الملاحظات"), notes.map((n) =>
          row(`n${n.id}`, n.title, n.body.slice(0, 90), { kind: "notes" }, n.isExample),
        ), notes.length)}
        {group(t("المهام"), tasks.map((task) =>
          row(`t${task.id}`, task.title, task.done ? t("منجزة") : task.dueDate ? t(`تستحق ${formatDate(lang, task.dueDate)}`) : t("مفتوحة"), { kind: "notes" }, task.isExample),
        ), tasks.length)}
        {group(t("الأجهزة والمعدات"), equipment.map((e) =>
          row(`e${e.id}`, e.name, [t(CATEGORY_LABELS[e.category]), e.model, e.serial].filter(Boolean).join(" • "), { kind: "equipment" }, e.isExample),
        ), equipment.length)}
        {group(t("المكتبة"), library.map((l) =>
          row(`l${l.id}`, l.name, `${t(FOLDER_LABELS[l.folder])} • ${l.kind}`, { kind: "library" }, l.isExample),
        ), library.length)}
        {group(t("التقارير"), calcs.map((c) =>
          row(`c${c.id}`, c.title, formatDateTime(lang, c.createdAt), { kind: "report", id: c.id }, c.isExample),
        ), calcs.length)}
      </div>
    </div>
  );
}

// ---------------- Floating quick-action button ----------------
