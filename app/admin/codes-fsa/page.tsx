import Link from "next/link";
import { CheckCircle2, Clock, Key, MailCheck, MailWarning, ShieldAlert, ShieldCheck, Users } from "lucide-react";
import { Card } from "@/components/ui/card";
import { PageHeader } from "@/components/admin/PageHeader";
import { StatCard } from "@/components/admin/StatCard";
import { formatDate, formatDateTime } from "@/lib/admin/format";
import { getFsaOverview, type AccountRow } from "@/lib/admin/fsa-overview";
import { buildFunnel, percentOf, reminderProgress, sealHealth } from "@/lib/admin/fsa-overview-calc";

export const dynamic = "force-dynamic";
export const metadata = { title: "Codes FSA et rappels" };

const num = (value: number | null) => (value === null ? "—" : value);

/** Un chiffre illisible n'est jamais présenté comme un zéro. */
function Figure({ value, label }: { value: number | null; label: string }) {
  if (value !== null) return <span>{value}</span>;
  return (
    <span>
      <span aria-hidden="true">—</span>
      <span className="sr-only">{label} : indisponible</span>
    </span>
  );
}

function Section({ id, title, description, children }: { id: string; title: string; description?: string; children: React.ReactNode }) {
  return (
    <section aria-labelledby={id} className="space-y-3">
      <div>
        <h2 id={id} className="text-lg font-bold text-brand-ink dark:text-slate-100">{title}</h2>
        {description && <p className="text-sm text-slate-600 dark:text-slate-400">{description}</p>}
      </div>
      {children}
    </section>
  );
}

function AccountTable({ caption, rows, max, mode }: { caption: string; rows: AccountRow[] | null; max: number; mode: "verification" | "code" }) {
  if (rows === null) {
    return <p role="status" className="text-sm text-slate-600 dark:text-slate-400">Liste indisponible pour le moment.</p>;
  }
  if (rows.length === 0) {
    return <p className="text-sm text-slate-600 dark:text-slate-400">Aucun compte à suivre.</p>;
  }
  return (
    <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
      <table className="w-full min-w-[34rem] text-left text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead className="bg-slate-50 text-xs font-bold uppercase tracking-wide text-slate-600 dark:bg-slate-800 dark:text-slate-300">
          <tr>
            <th scope="col" className="px-3 py-2">Candidat</th>
            <th scope="col" className="px-3 py-2">{mode === "code" ? "Code envoyé le" : "Inscrit le"}</th>
            <th scope="col" className="px-3 py-2">Rappels</th>
            <th scope="col" className="px-3 py-2">Dernier rappel</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
          {rows.map((row) => (
            <tr key={row.id}>
              <td className="px-3 py-2">
                <Link href={`/admin/users/${row.id}`} className="font-semibold text-brand-ink hover:underline dark:text-slate-100">
                  {row.name || "Sans nom"}
                </Link>
                <span className="block truncate text-xs text-slate-600 dark:text-slate-400">{row.email}</span>
                {mode === "code" && !row.emailVerified && (
                  <span className="mt-0.5 inline-block rounded-md bg-amber-100 px-1.5 py-0.5 text-xs font-bold text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                    E-mail non confirmé
                  </span>
                )}
              </td>
              <td className="px-3 py-2 text-slate-700 dark:text-slate-300">{mode === "code" && !row.since ? "Pas encore" : formatDate(row.since)}</td>
              <td className="px-3 py-2 font-semibold tabular-nums text-slate-800 dark:text-slate-200">{reminderProgress(row.remindersSent, max)}</td>
              <td className="px-3 py-2 text-slate-700 dark:text-slate-300">{row.lastReminderAt ? formatDateTime(row.lastReminderAt) : "Aucun"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default async function FsaCodesOverviewPage() {
  const data = await getFsaOverview();
  const funnel = buildFunnel(data.totals);
  const health = sealHealth(data.seals);

  return (
    <div className="mx-auto max-w-6xl space-y-8 p-4 md:p-8">
      <PageHeader
        title="Codes FSA et rappels"
        description="Suivi des codes personnels, des e-mails envoyés, des rappels et de l'intégrité des sceaux."
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard title="Candidats" value={num(data.totals.candidates)} icon={Users} color="brand" trend={data.totals.withAttestation === null ? undefined : `${data.totals.withAttestation} avec attestation`} />
        <StatCard title="Codes attribués" value={num(data.totals.withCode)} icon={Key} color="success" trend={data.totals.codeSent === null ? undefined : `${data.totals.codeSent} envoyés par e-mail`} />
        <StatCard title="Codes utilisés" value={num(data.totals.codeUsed)} icon={CheckCircle2} color="success" trend="connexion avec le code" />
        <StatCard title="E-mails à confirmer" value={num(data.totals.unverified)} icon={MailWarning} color="warning" trend={data.verification.exhausted === null ? undefined : `${data.verification.exhausted} sans réponse après ${data.verification.maxReminders} rappels`} />
      </div>

      <Section id="funnel-title" title="Parcours des candidats" description="Part des candidats à chaque étape. Un compte qui a déjà une attestation n'a pas besoin de code personnel.">
        <Card className="rounded-2xl border-none bg-white p-5 shadow-sm dark:bg-slate-900">
          <ol className="space-y-4">
            {funnel.map((step) => (
              <li key={step.key}>
                <div className="mb-1 flex items-baseline justify-between gap-3 text-sm">
                  <span className="font-semibold text-brand-ink dark:text-slate-100">{step.label}</span>
                  <span className="tabular-nums text-slate-700 dark:text-slate-300">
                    <strong><Figure value={step.count} label={step.label} /></strong>
                    {step.count !== null && <span> · {step.percent} %</span>}
                  </span>
                </div>
                <div
                  role="progressbar"
                  aria-label={step.label}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={step.percent}
                  className="h-2.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800"
                >
                  <div className="h-full rounded-full bg-brand" style={{ width: `${step.percent}%` }} />
                </div>
              </li>
            ))}
          </ol>
        </Card>
      </Section>

      <Section id="next-title" title="Prochain envoi automatique" description="Calculé avec les mêmes règles que le cron : ce qui est affiché est ce qui partira.">
        <Card className="rounded-2xl border-none bg-white p-5 shadow-sm dark:bg-slate-900">
          <p className="mb-4 flex items-center gap-2 text-sm font-semibold text-brand-ink dark:text-slate-100">
            <Clock aria-hidden="true" className="h-4 w-4" />
            {formatDateTime(data.nextRun.at)} <span className="font-normal text-slate-600 dark:text-slate-400">(08:00 UTC, 9 h au Bénin)</span>
          </p>
          <dl className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            {[
              { label: "Premiers envois du code", value: data.nextRun.firstCodes },
              { label: "Rappels du code", value: data.nextRun.codeReminders },
              { label: "Rappels de confirmation d'e-mail", value: data.nextRun.verification },
            ].map((item) => (
              <div key={item.label} className="rounded-xl bg-slate-50 p-4 dark:bg-slate-800">
                <dt className="text-xs font-bold uppercase tracking-wide text-slate-600 dark:text-slate-300">{item.label}</dt>
                <dd className="mt-1 text-2xl font-black text-brand-ink dark:text-slate-100"><Figure value={item.value} label={item.label} /></dd>
              </div>
            ))}
          </dl>
        </Card>
      </Section>

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-2">
        <Section id="codes-title" title="Code FSA : état des rappels" description={`Deux rappels par semaine, ${data.codes.maxReminders} au plus, arrêt à la première connexion avec le code.`}>
          <dl className="grid grid-cols-3 gap-3 text-center">
            {[
              { label: "En attente du 1er envoi", value: data.codes.awaitingFirstEmail },
              { label: "Rappels en cours", value: data.codes.inReminders },
              { label: "Plafond atteint", value: data.codes.exhausted },
            ].map((item) => (
              <div key={item.label} className="rounded-xl bg-white p-3 shadow-sm dark:bg-slate-900">
                <dd className="text-2xl font-black text-brand-ink dark:text-slate-100"><Figure value={item.value} label={item.label} /></dd>
                <dt className="text-xs font-semibold text-slate-600 dark:text-slate-400">{item.label}</dt>
              </div>
            ))}
          </dl>
          <AccountTable caption="Candidats dont le code n'a pas encore été utilisé" rows={data.attention.codes} max={data.codes.maxReminders} mode="code" />
        </Section>

        <Section id="verify-title" title="E-mails à confirmer" description={`Deux rappels par semaine, ${data.verification.maxReminders} au plus, 24 h après l'inscription.`}>
          <dl className="grid grid-cols-3 gap-3 text-center">
            {[
              { label: "Jamais relancés", value: data.verification.neverReminded },
              { label: "Rappels en cours", value: data.verification.inReminders },
              { label: "Plafond atteint", value: data.verification.exhausted },
            ].map((item) => (
              <div key={item.label} className="rounded-xl bg-white p-3 shadow-sm dark:bg-slate-900">
                <dd className="text-2xl font-black text-brand-ink dark:text-slate-100"><Figure value={item.value} label={item.label} /></dd>
                <dt className="text-xs font-semibold text-slate-600 dark:text-slate-400">{item.label}</dt>
              </div>
            ))}
          </dl>
          <AccountTable caption="Candidats dont l'adresse e-mail n'est pas confirmée" rows={data.attention.unverified} max={data.verification.maxReminders} mode="verification" />
        </Section>
      </div>

      <Section id="seal-title" title="Intégrité des sceaux" description="Chaque attestation validée est recontrôlée : son sceau doit correspondre aux données enregistrées.">
        <Card className="rounded-2xl border-none bg-white p-5 shadow-sm dark:bg-slate-900">
          {health === "unavailable" && (
            <p role="status" className="flex items-center gap-2 text-sm font-semibold text-amber-800 dark:text-amber-300">
              <ShieldAlert aria-hidden="true" className="h-5 w-5" /> Contrôle indisponible (clé de scellement absente ou lecture impossible).
            </p>
          )}
          {health === "empty" && <p className="text-sm text-slate-700 dark:text-slate-300">Aucune attestation scellée à contrôler.</p>}
          {health === "ok" && (
            <p className="flex items-center gap-2 text-sm font-semibold text-emerald-800 dark:text-emerald-300">
              <ShieldCheck aria-hidden="true" className="h-5 w-5" />
              {data.seals.checked} attestation(s) contrôlée(s), toutes valides ({percentOf(data.seals.checked, data.seals.checked)} %).
            </p>
          )}
          {health === "attention" && (
            <div className="space-y-2">
              <p className="flex items-center gap-2 text-sm font-bold text-rose-800 dark:text-rose-300">
                <ShieldAlert aria-hidden="true" className="h-5 w-5" />
                {data.seals.mismatching} attestation(s) sur {data.seals.checked} dont le sceau ne correspond pas aux données
                {data.seals.stageMismatching > 0 && ` (dont ${data.seals.stageMismatching} de stage)`}.
              </p>
              <p className="text-sm text-slate-700 dark:text-slate-300">
                Le vérificateur public les affiche « altérées ». Lancez le workflow GitHub « FSA maintenance » (tâche reseal-stage-attestations) en simulation pour obtenir la liste des codes.
              </p>
            </div>
          )}
        </Card>
      </Section>

      <p className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
        <MailCheck aria-hidden="true" className="h-4 w-4" />
        Données lues le {formatDateTime(data.generatedAt)}. Les codes personnels ne sont jamais affichés ici.
      </p>
    </div>
  );
}
