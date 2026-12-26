// العملاء — clients: CRUD, search, detail with their projects + totals.

import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Building2, Mail, MapPin, Pencil, Phone } from "lucide-react";
import { api } from "../api";
import { useT } from "../i18n";
import { fmtDA, num, type Client, type State } from "../lib";
import {
  AddButton, Card, DeleteButton, EmptyState, ErrorText, ExampleBadge,
  Field, Modal, PrimaryButton, ScreenHeader, SearchBox, inputClass,
} from "../ui";
import { SurveyGlyph } from "../HomeArt";
import { FIELDS, useInvalidate } from "../shared/state";
import type { Route } from "../shared/route";
import { ProjectCard } from "../projects/Projects";
import { L, useTri } from "../field/tri";

export function ClientForm({
  client, onClose, onSaved,
}: {
  client: Client | null;
  onClose: () => void;
  onSaved?: (id: number) => void;
}) {
  const { t } = useT();
  const t3 = useTri();
  const invalidate = useInvalidate();
  const [name, setName] = useState(client?.name ?? "");
  const [phone, setPhone] = useState(client?.phone ?? "");
  const [email, setEmail] = useState(client?.email ?? "");
  const [company, setCompany] = useState(client?.company ?? "");
  const [wilaya, setWilaya] = useState(client?.wilaya ?? "");
  const [commune, setCommune] = useState(client?.commune ?? "");
  const [notes, setNotes] = useState(client?.notes ?? "");
  const [address, setAddress] = useState(client?.address ?? "");
  const [error, setError] = useState("");
  const save = useMutation({
    mutationFn: () => api.saveClient({
      id: client?.id ?? null, name: name.trim(), phone: phone.trim(),
      email: email.trim(), company: company.trim(),
      wilaya: wilaya.trim(), commune: commune.trim(), notes: notes.trim(),
      address: address.trim(),
    }),
    onSuccess: ({ id }) => { invalidate(); onSaved?.(id); onClose(); },
    onError: () => setError(t("تعذّر الحفظ، حاول مرة أخرى.")),
  });
  return (
    <Modal title={client ? t("تعديل العميل") : t("عميل جديد")} onClose={onClose}>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim()) { setError(t("اسم العميل مطلوب.")); return; }
          if (email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
            setError(t("البريد الإلكتروني غير صالح."));
            return;
          }
          setError("");
          save.mutate();
        }}
      >
        <Field label={t("اسم العميل *")}>
          <input {...FIELDS.saveClient.name} aria-label={t("اسم العميل")} value={name} onChange={(e) => setName(e.target.value)} placeholder={t("مثال: أحمد بن يوسف")} className={inputClass} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label={t("الهاتف")}>
            <input {...FIELDS.saveClient.phone} type="tel" dir="ltr" aria-label={t("هاتف العميل")} value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="05 50 00 00 00" className={`${inputClass} num text-left`} />
          </Field>
          <Field label={t("البريد الإلكتروني")}>
            <input {...FIELDS.saveClient.email} type="email" dir="ltr" aria-label={t("بريد العميل")} value={email} onChange={(e) => setEmail(e.target.value)} placeholder="client@example.dz" className={`${inputClass} num text-left`} />
          </Field>
        </div>
        <Field label={t("الشركة / المكتب")}>
          <input {...FIELDS.saveClient.company} aria-label={t("شركة العميل")} value={company} onChange={(e) => setCompany(e.target.value)} className={inputClass} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label={t("الولاية")}>
            <input {...FIELDS.saveClient.wilaya} aria-label={t("ولاية العميل")} value={wilaya} onChange={(e) => setWilaya(e.target.value)} className={inputClass} />
          </Field>
          <Field label={t("البلدية")}>
            <input {...FIELDS.saveClient.commune} aria-label={t("بلدية العميل")} value={commune} onChange={(e) => setCommune(e.target.value)} className={inputClass} />
          </Field>
        </div>
        <Field label={t3(L("العنوان", "Adresse", "Address"))}>
          <input aria-label={t3(L("عنوان العميل", "Adresse du client", "Client address"))} value={address} onChange={(e) => setAddress(e.target.value)} className={inputClass} />
        </Field>
        <Field label={t("ملاحظات")}>
          <textarea {...FIELDS.saveClient.notes} aria-label={t("ملاحظات العميل")} value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} className={inputClass} />
        </Field>
        <ErrorText>{error}</ErrorText>
        <PrimaryButton type="submit" disabled={save.isPending}>
          {client ? t("حفظ التعديلات") : t("إضافة العميل")}
        </PrimaryButton>
      </form>
    </Modal>
  );
}

function clientProjects(state: State, client: Client) {
  return state.projects.filter((p) => p.clientId === client.id);
}

export function ClientsScreen({ state, go }: { state: State; go: (r: Route) => void }) {
  const { t } = useT();
  const [query, setQuery] = useState("");
  const [form, setForm] = useState<Client | "new" | null>(null);
  const q = query.trim().toLowerCase();
  const visible = state.clients.filter((c) =>
    !q || [c.name, c.company, c.phone, c.email, c.wilaya, c.commune]
      .join(" ").toLowerCase().includes(q));
  return (
    <div className="pt-2">
      <ScreenHeader
        title={`${t("العملاء")} · ${num(state.clients.length)}`}
        subtitle={t("زبائنك ومشاريعهم في مكان واحد")}
        onBack={() => go({ kind: "home" })}
        action={<AddButton label={t("عميل جديد")} onClick={() => setForm("new")} />}
      />
      <div className="space-y-3">
        <SearchBox value={query} onChange={setQuery} label={t("ابحث عن عميل (الاسم، الشركة، الهاتف)")} />
        {state.clients.length === 0 ? (
          <EmptyState
            title={t("لا عملاء بعد")}
            body={t("أضف أول عميل: الاسم والهاتف والشركة، ثم اربط مشاريعه به من نموذج المشروع.")}
            actionLabel={t("عميل جديد")}
            onAction={() => setForm("new")}
          />
        ) : visible.length === 0 ? (
          <EmptyState title={t("لا عملاء يطابقون البحث")} body={t("جرّب كلمة أخرى في البحث.")} />
        ) : (
          visible.map((c) => {
            const projects = clientProjects(state, c);
            const place = [c.commune, c.wilaya].filter(Boolean).join(t("، "));
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => go({ kind: "client", id: c.id })}
                aria-label={t(`فتح عميل ${c.name}`)}
                className="block w-full rounded-[var(--radius)] bg-[var(--surface)] p-4 text-start shadow-sm ring-1 ring-[var(--border)] transition active:scale-[0.99]"
              >
                <span className="flex items-center gap-3">
                  <span className="h-12 w-12 shrink-0 overflow-hidden rounded-2xl">
                    <SurveyGlyph kind="clients" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-2 text-lg font-bold leading-snug">
                      {c.name}
                      {c.isExample && <ExampleBadge />}
                    </span>
                    <span className="mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5 text-sm text-[var(--dim)]">
                      {c.company && <span className="flex items-center gap-1"><Building2 size={14} aria-hidden />{c.company}</span>}
                      {c.phone && <span className="num flex items-center gap-1"><Phone size={14} aria-hidden />{c.phone}</span>}
                      {place && <span className="flex items-center gap-1"><MapPin size={14} aria-hidden />{place}</span>}
                      <span>{num(projects.length)} {t(projects.length === 1 ? "مشروع واحد" : "مشروع")}</span>
                    </span>
                  </span>
                </span>
              </button>
            );
          })
        )}
      </div>
      {form && (
        <ClientForm
          client={form === "new" ? null : form}
          onClose={() => setForm(null)}
          onSaved={(id) => { if (form === "new") go({ kind: "client", id }); }}
        />
      )}
    </div>
  );
}

export function ClientDetail({ state, id, go }: { state: State; id: number; go: (r: Route) => void }) {
  const { t, lang } = useT();
  const t3 = useTri();
  const invalidate = useInvalidate();
  const [editing, setEditing] = useState(false);
  const client = state.clients.find((c) => c.id === id);
  const remove = useMutation({
    mutationFn: () => api.deleteClient({ id }),
    onSuccess: () => { invalidate(); go({ kind: "clients" }); },
    onError: () => {},
  });
  if (!client) {
    return (
      <div className="pt-2">
        <ScreenHeader title={t("العميل")} onBack={() => go({ kind: "clients" })} />
        <EmptyState title={t("العميل غير موجود")} body={t("ربما حُذف.")} actionLabel={t("العملاء")} onAction={() => go({ kind: "clients" })} />
      </div>
    );
  }
  const projects = clientProjects(state, client);
  const projectIds = new Set(projects.map((p) => p.id));
  const pointCount = state.points.filter((p) => projectIds.has(p.projectId)).length;
  const reportCount = state.calculations.filter(
    (c) => c.projectId !== null && projectIds.has(c.projectId)).length;
  const jobIds = new Set(
    state.jobs.filter((j) => j.projectId !== null && projectIds.has(j.projectId))
      .map((j) => j.id));
  const quantitiesTotal = state.quantityItems
    .filter((i) => jobIds.has(i.jobId))
    .reduce((sum, i) => sum + i.qty * i.unitPrice, 0);
  const place = [client.commune, client.wilaya].filter(Boolean).join(t("، "));
  const expensesTotal = (state.expenses ?? [])
    .filter((e) => projectIds.has(e.projectId))
    .reduce((sum, e) => sum + e.amount, 0);
  const agreedTotal = projects.reduce(
    (sum, p) => sum + (p.budget && p.budget > 0 ? p.budget : 0), 0);
  const totals: [string, string][] = [
    [t("المشاريع"), num(projects.length)],
    [t("النقاط"), num(pointCount)],
    [t("التقارير"), num(reportCount)],
    [t("مجموع الكميات"), fmtDA(quantitiesTotal, lang)],
    [t3(L("المبالغ المتفق عليها", "Montants convenus", "Agreed amounts")), fmtDA(agreedTotal, lang)],
    [t3(L("مجموع المصاريف", "Total des dépenses", "Total expenses")), fmtDA(expensesTotal, lang)],
  ];
  return (
    <div className="pt-2">
      <ScreenHeader
        title={client.name}
        subtitle={[client.company, place].filter(Boolean).join(" • ") || t("عميل")}
        onBack={() => go({ kind: "clients" })}
        action={
          <button
            type="button"
            onClick={() => setEditing(true)}
            aria-label={t("تعديل العميل")}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--surface)] ring-1 ring-[var(--border)] active:scale-95"
          >
            <Pencil size={20} aria-hidden />
          </button>
        }
      />
      <div className="space-y-4">
        <Card>
          <div className="flex flex-wrap gap-2">
            {client.phone && (
              <a
                href={`tel:${client.phone.replace(/[^+0-9]/g, "")}`}
                className="flex min-h-11 items-center gap-2 rounded-full bg-[var(--navy)] px-4 font-bold text-[var(--on-navy)] active:scale-95"
              >
                <Phone size={17} aria-hidden /> <span className="num">{client.phone}</span>
              </a>
            )}
            {client.email && (
              <a
                href={`mailto:${encodeURIComponent(client.email.trim())}`}
                className="flex min-h-11 items-center gap-2 rounded-full bg-[var(--accent)] px-4 font-bold text-[var(--on-accent)] active:scale-95"
              >
                <Mail size={17} aria-hidden /> <span className="num">{client.email}</span>
              </a>
            )}
            {!client.phone && !client.email && (
              <p className="text-sm text-[var(--dim)]">{t("لا هاتف ولا بريد بعد — أضفهما من التعديل.")}</p>
            )}
          </div>
          {client.address && (
            <p className="mt-3 flex items-center gap-1.5 text-sm text-[var(--dim)]">
              <MapPin size={15} aria-hidden />{client.address}
            </p>
          )}
          {client.notes && (
            <p className="mt-3 whitespace-pre-wrap rounded-xl bg-[var(--surface-alt)] p-3 text-sm leading-relaxed ring-1 ring-[var(--border)]">
              {client.notes}
            </p>
          )}
          <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {totals.map(([label, value]) => (
              <div key={label} className="rounded-2xl bg-[var(--surface-alt)] p-3 text-center ring-1 ring-[var(--border)]">
                <p className="num text-lg font-bold leading-snug">{value}</p>
                <p className="text-xs font-semibold text-[var(--dim)]">{label}</p>
              </div>
            ))}
          </div>
        </Card>

        <section>
          <h2 className="mb-2.5 text-lg font-bold">
            {t("مشاريع العميل")} <span className="text-[var(--dim)]">·</span>{" "}
            <span className="num">{projects.length}</span>
          </h2>
          {projects.length === 0 ? (
            <EmptyState
              title={t("لا مشاريع مرتبطة بعد")}
              body={t("افتح مشروعاً واختر هذا العميل من حقل «العميل» في نموذج المشروع.")}
            />
          ) : (
            <div className="space-y-3">
              {projects.map((p) => (
                <ProjectCard
                  key={p.id} project={p} state={state}
                  onOpen={() => go({ kind: "project", id: p.id })}
                />
              ))}
            </div>
          )}
        </section>

        <div className="flex justify-start pb-2">
          <DeleteButton label={t(`حذف عميل ${client.name}`)} onDelete={() => remove.mutate()} />
        </div>
        <p data-hint className="-mt-2 text-sm text-[var(--dim)]">
          {t("حذف العميل لا يحذف مشاريعه؛ تبقى المشاريع ويبقى اسم الزبون مكتوباً فيها.")}
        </p>
      </div>
      {editing && <ClientForm client={client} onClose={() => setEditing(false)} />}
    </div>
  );
}
