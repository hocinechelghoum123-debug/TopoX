// Adapted from ReUI (keenthemes/reui, MIT) free example c-table-4
// "Table card with actions column" — https://reui.io/components/table/c-table-4
// Registry: https://reui.io/r/styles/base-nova/c-table-4.json
// The upstream pattern composes shadcn Card/Table/DropdownMenu; TOPOX has
// no shadcn/Radix, so the same card + header-rail + actions-column layout
// is rebuilt with plain table markup and TOPOX tokens (no new dependency),
// keeping the existing copy/delete actions wired per row. Search, column
// sorting and a render cap are TOPOX additions for large point lists.
// MIT notice: ./LICENSE-reui.txt
import { useMemo, useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown, Copy, Search } from "lucide-react";
import { fmt, type SurveyPoint } from "../lib";
import { DeleteButton } from "../ui";
import { L, useTri } from "../field/tri";

export type PointSortKey = "name" | "e" | "n" | "z";
export type PointSort = { key: PointSortKey; dir: 1 | -1 };

/** Filter by name/code/description, then sort. Pure; input untouched. */
export function filterSortPoints(
  points: SurveyPoint[],
  query: string,
  sort: PointSort,
): SurveyPoint[] {
  const q = query.trim().toLowerCase();
  const rows = q
    ? points.filter((p) =>
        [p.name, p.code ?? "", p.description ?? "", p.layer ?? ""]
          .join(" ")
          .toLowerCase()
          .includes(q))
    : [...points];
  const value = (p: SurveyPoint): string | number =>
    sort.key === "name" ? p.name : sort.key === "z" ? (p.z ?? Number.NEGATIVE_INFINITY) : p[sort.key];
  rows.sort((a, b) => {
    const va = value(a);
    const vb = value(b);
    const cmp = typeof va === "string"
      ? va.localeCompare(String(vb), undefined, { numeric: true })
      : va - Number(vb);
    return cmp * sort.dir;
  });
  return rows;
}

const PAGE = 200;

export function PointsTable({
  points, dec, coordOrder, copiedId, onCopy, onDelete, symbol,
}: {
  points: SurveyPoint[];
  dec: number;
  coordOrder: "EN" | "NE";
  copiedId: number | null;
  onCopy: (p: SurveyPoint) => void;
  onDelete: (p: SurveyPoint) => void;
  symbol?: ReactNode;
}) {
  const t3 = useTri();
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<PointSort>({ key: "name", dir: 1 });
  const [shown, setShown] = useState(PAGE);
  const rows = useMemo(() => filterSortPoints(points, query, sort), [points, query, sort]);
  const visible = rows.slice(0, shown);

  const toggleSort = (key: PointSortKey) => {
    setSort((s) => (s.key === key ? { key, dir: s.dir === 1 ? -1 : 1 } : { key, dir: 1 }));
    setShown(PAGE);
  };

  const head = (key: PointSortKey, label: string, numeric = false) => {
    const active = sort.key === key;
    return (
      <th
        scope="col"
        aria-sort={active ? (sort.dir === 1 ? "ascending" : "descending") : undefined}
        className={`sticky top-0 z-10 whitespace-nowrap bg-[var(--navy)] px-3 py-2.5 font-bold text-[var(--on-navy)] ${numeric ? "text-end" : "text-start"}`}
      >
        <button
          type="button"
          onClick={() => toggleSort(key)}
          aria-label={t3(L(`فرز حسب ${label}`, `Trier par ${label}`, `Sort by ${label}`))}
          className={`inline-flex min-h-8 items-center gap-1 rounded-full px-1 active:scale-95 ${active ? "text-[var(--accent)]" : ""}`}
        >
          {label}
          {active
            ? (sort.dir === 1 ? <ArrowUp size={14} aria-hidden /> : <ArrowDown size={14} aria-hidden />)
            : <ArrowUpDown size={14} aria-hidden className="opacity-50" />}
        </button>
      </th>
    );
  };

  const coordHeads = coordOrder === "EN"
    ? <>{head("e", "E (m)", true)}{head("n", "N (m)", true)}</>
    : <>{head("n", "N (m)", true)}{head("e", "E (m)", true)}</>;
  const coordCells = (p: SurveyPoint) => {
    const e = <td key="e" dir="ltr" className="num whitespace-nowrap px-3 py-2.5 text-end">{fmt(p.e, dec)}</td>;
    const n = <td key="n" dir="ltr" className="num whitespace-nowrap px-3 py-2.5 text-end">{fmt(p.n, dec)}</td>;
    return coordOrder === "EN" ? <>{e}{n}</> : <>{n}{e}</>;
  };

  return (
    <div className="overflow-hidden rounded-[var(--radius-lg)] ring-1 ring-[var(--border)]">
      <div className="flex items-center gap-2 bg-[var(--surface-alt)] px-3 py-2">
        <Search size={17} aria-hidden className="shrink-0 text-[var(--dim)]" />
        <input
          type="search"
          value={query}
          onChange={(e) => { setQuery(e.target.value); setShown(PAGE); }}
          aria-label={t3(L("بحث في النقاط", "Rechercher dans les points", "Search points"))}
          placeholder={t3(L("ابحث باسم النقطة أو رمزها…", "Nom ou code du point…", "Point name or code…"))}
          className="min-h-10 w-full bg-transparent outline-none placeholder:text-[var(--dim)]"
        />
        <span className="num shrink-0 text-sm font-bold text-[var(--dim)]">
          {rows.length}/{points.length}
        </span>
      </div>
      <div className="max-h-[70dvh] overflow-auto">
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr>
              {head("name", t3(L("النقطة", "Point", "Point")))}
              {coordHeads}
              {head("z", "Z (m)", true)}
              <th scope="col" className="sticky top-0 z-10 whitespace-nowrap bg-[var(--navy)] px-3 py-2.5 text-end font-bold text-[var(--on-navy)]">
                {t3(L("إجراءات", "Actions", "Actions"))}
              </th>
            </tr>
          </thead>
          <tbody>
            {visible.map((p, i) => (
              <tr
                key={p.id}
                className={`border-t border-[var(--border)] ${i % 2 ? "bg-[var(--surface-alt)]/60" : ""}`}
              >
                <td className="whitespace-nowrap px-3 py-2.5">
                  <span className="inline-flex items-center gap-1.5">{symbol}<span className="num font-bold">{p.name}</span></span>
                  {p.code && (
                    <span className="num ms-1.5 rounded-full bg-[var(--surface-alt)] px-2 py-0.5 text-xs font-semibold text-[var(--dim)] ring-1 ring-[var(--border)]">
                      {p.code}
                    </span>
                  )}
                  {p.description ? (
                    <span className="block max-w-44 truncate text-[var(--dim)]">{p.description}</span>
                  ) : null}
                </td>
                {coordCells(p)}
                <td dir="ltr" className="num whitespace-nowrap px-3 py-2.5 text-end">
                  {p.z !== null ? fmt(p.z, dec) : "—"}
                </td>
                <td className="whitespace-nowrap px-3 py-2.5">
                  <span className="flex items-center justify-end gap-1.5">
                    <button
                      type="button"
                      aria-label={t3(L(`نسخ النقطة ${p.name}`, `Copier le point ${p.name}`, `Copy point ${p.name}`))}
                      onClick={() => onCopy(p)}
                      className="flex h-10 items-center gap-1 rounded-full px-3 font-semibold text-[var(--accent-ink)] ring-1 ring-[var(--accent)]/50 active:scale-95"
                    >
                      <Copy size={15} aria-hidden />
                      {copiedId === p.id
                        ? t3(L("تم النسخ", "Copié", "Copied"))
                        : t3(L("نسخ", "Copier", "Copy"))}
                    </button>
                    <DeleteButton
                      small
                      label={t3(L(`حذف النقطة ${p.name}`, `Supprimer le point ${p.name}`, `Delete point ${p.name}`))}
                      onDelete={() => onDelete(p)}
                    />
                  </span>
                </td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr className="border-t border-[var(--border)]">
                <td colSpan={5} className="px-3 py-6 text-center text-[var(--dim)]">
                  {t3(L("لا نقطة تطابق البحث.", "Aucun point ne correspond.", "No point matches the search."))}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {rows.length > shown && (
        <button
          type="button"
          onClick={() => setShown((s) => s + PAGE)}
          className="w-full bg-[var(--surface-alt)] px-3 py-3 font-bold text-[var(--accent-ink)] active:scale-[0.99]"
        >
          {t3(L(
            `عرض المزيد (${rows.length - shown} متبقية)`,
            `Afficher plus (${rows.length - shown} restants)`,
            `Show more (${rows.length - shown} remaining)`,
          ))}
        </button>
      )}
    </div>
  );
}
