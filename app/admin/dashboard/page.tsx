import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/admin/PageHeader";
import {
  UserPlus, CheckCircle, Trophy, ArrowRight, AlertTriangle, RotateCw,
} from "lucide-react";
import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { Worklist } from "@/components/admin/Worklist";
import { getWorkQueues } from "@/lib/admin/worklist-data";

/** Un compteur, avec la trace de son éventuel échec. */
type Counter = { value: number | null; failed: boolean };

/**
 * Un compteur qui ne fait pas tomber la page (#84).
 *
 * Le détail de l'échec part dans le journal serveur — il n'est
 * jamais renvoyé au navigateur. L'écran admin affiche `null` (un tiret), pas un
 * message technique, pas un nom de table.
 */
async function countSafely(
  operation: string,
  run: () => Promise<number>,
): Promise<Counter> {
  try {
    return { value: await run(), failed: false };
  } catch (error) {
    console.error(`[admin/dashboard] Compteur en échec : ${operation}`, error);
    return { value: null, failed: true };
  }
}

async function getDashboardData() {
  const now = new Date();
  const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);

  const [totalUsers, newUsersThisMonth, totalAdmins, totalAttestations, validatedExams, pendingCorrections] =
    await Promise.all([
      countSafely("users.total", () => prisma.user.count()),
      countSafely("users.newThisMonth", () =>
        prisma.user.count({ where: { createdAt: { gte: startOfMonth } } }),
      ),
      countSafely("users.admins", () =>
        prisma.user.count({ where: { role: "admin" } }),
      ),
      countSafely("attestations.total", () => prisma.attestation.count()),
      countSafely("exams.validated", () =>
        prisma.examSession.count({ where: { status: "PASSED" } }),
      ),
      countSafely("corrections.pending", () => prisma.correctionRequest.count({ where: { status: "PENDING" } })),
    ]);

  // On ne compte que les compteurs AFFICHÉS : `users.admins` ne sert qu'au
  // total de candidats, non présent sur l'écran. Compter les six ferait
  // annoncer « un indicateur manquant » alors qu'aucun tiret n'apparaît.
  const displayed = [
    totalUsers,
    newUsersThisMonth,
    totalAttestations,
    validatedExams,
    pendingCorrections,
  ];
  const failures = displayed.filter((counter) => counter.failed).length;

  // Aucun indicateur lisible : l'écran ne porterait que des tirets, ce qui se
  // lit comme une base vide. On rend la main à `app/admin/error.tsx`, qui
  // présente l'incident et propose un nouvel essai.
  if (failures === displayed.length) {
    throw new Error(
      "Tableau de bord indisponible : aucun indicateur n'a pu être lu.",
    );
  }

  const candidates =
    totalUsers.value !== null && totalAdmins.value !== null
      ? totalUsers.value - totalAdmins.value
      : null;

  return {
    stats: {
      total: totalAttestations.value,
      validated: validatedExams.value,
    },
    usersStats: {
      total: totalUsers.value,
      newThisMonth: newUsersThisMonth.value,
      admins: totalAdmins.value,
      candidates,
    },
    corrections: pendingCorrections.value,
    /** Nombre de compteurs illisibles — pilote l'avertissement sous l'en-tête. */
    failures,
  };
}

/**
 * Grand chiffre. Un compteur illisible ne doit pas laisser croire à un zéro :
 * l'emplacement garde sa place (pas de saut de mise en page) et porte un tiret
 * annoncé comme tel aux lecteurs d'écran.
 */
function Figure({ value, label }: { value: number | null; label: string }) {
  if (value !== null) {
    return <p className="text-3xl font-bold text-brand-ink dark:text-slate-100">{value}</p>;
  }
  return (
    <p className="text-3xl font-bold text-brand-muted dark:text-slate-400">
      <span aria-hidden="true">—</span>
      <span className="sr-only">{label} : indisponible</span>
    </p>
  );
}

/** Légende sous un chiffre : même règle, formulée en mots. */
function FigureCaption({ value, suffix }: { value: number | null; suffix: string }) {
  return (
    <p className="text-xs text-brand-muted dark:text-slate-400 mt-1">
      {value === null ? "Valeur indisponible" : `${value} ${suffix}`}
    </p>
  );
}

export default async function AdminDashboardPage() {
  const [data, queues] = await Promise.all([getDashboardData(), getWorkQueues()]);

  return (
    <div className="p-4 md:p-8 max-w-6xl mx-auto space-y-8 animate-in fade-in duration-500">
      <PageHeader
        title="Tableau de bord"
        description="Vue d'ensemble des attestations, examens et inscriptions."
        action={
          <Button asChild className="min-h-11 w-full sm:w-auto">
            <Link href="/admin/users">
              Gérer les utilisateurs
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </Link>
          </Button>
        }
      />

      {/* Données partielles : l'échec est annoncé, jamais masqué. `role="status"`
          (annonce polie) suffit — rien n'est en danger, et un `role="alert"`
          interromprait la lecture d'un administrateur au clavier. La relance
          passe par une vraie navigation `<a>` (et non `Link`) : le compteur
          est recalculé par le serveur, ce qu'une navigation cliente vers la
          même URL n'est pas capable de garantir. */}
      {data.failures > 0 && (
        <div
          role="status"
          className="flex flex-col gap-3 rounded-2xl border border-amber-200 bg-amber-50 dark:border-amber-900 dark:bg-amber-950 px-5 py-4 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex items-start gap-3">
            <AlertTriangle
              aria-hidden="true"
              className="mt-0.5 h-5 w-5 shrink-0 text-amber-600"
            />
            <p className="text-sm text-amber-900 dark:text-amber-200">
              {data.failures === 1
                ? "Un indicateur n’a pas pu être récupéré. Le chiffre concerné est remplacé par un tiret."
                : `${data.failures} indicateurs n’ont pas pu être récupérés. Les chiffres concernés sont remplacés par un tiret.`}
            </p>
          </div>
          <a
            href="/admin/dashboard"
            className="inline-flex h-11 min-h-11 shrink-0 items-center justify-center gap-2 self-start rounded-xl bg-amber-600 px-5 text-sm font-bold text-white shadow-sm transition-colors hover:bg-amber-700 sm:self-auto"
          >
            <RotateCw aria-hidden="true" className="h-4 w-4" />
            Recharger
          </a>
        </div>
      )}

      <Worklist queues={queues} />

      <div>
        <h2 className="text-lg font-bold text-brand-ink dark:text-slate-100 mb-4">Vue d'ensemble</h2>
        <div className="grid grid-cols-2 gap-4 md:grid-cols-2 lg:grid-cols-4 lg:gap-6">
          <Card className="p-4 sm:p-6 border-none shadow-sm bg-white dark:bg-slate-900 rounded-2xl group hover:shadow-md transition-all">
            <div className="w-12 h-12 rounded-2xl bg-brand/10 flex items-center justify-center mb-6">
              <UserPlus className="w-6 h-6 text-brand" />
            </div>
            <p className="text-sm font-medium text-brand-muted dark:text-slate-400 mb-1">Candidats</p>
            <Figure value={data.usersStats.total} label="Candidats totaux" />
            <FigureCaption value={data.usersStats.newThisMonth} suffix="inscrits ce mois-ci" />
          </Card>

          <Card className="p-4 sm:p-6 border-none shadow-sm bg-white dark:bg-slate-900 rounded-2xl group hover:shadow-md transition-all">
            <div className="w-12 h-12 rounded-2xl bg-brand-accent/10 flex items-center justify-center mb-6">
              <Trophy className="w-6 h-6 text-brand-accent" />
            </div>
            <p className="text-sm font-medium text-brand-muted dark:text-slate-400 mb-1">Attestations</p>
            <Figure value={data.stats.total} label="Attestations" />
            <FigureCaption value={data.stats.validated} suffix="validées" />
          </Card>

          <Card className="p-4 sm:p-6 border-none shadow-sm bg-white dark:bg-slate-900 rounded-2xl group hover:shadow-md transition-all">
            <div className="w-12 h-12 rounded-2xl bg-brand/10 flex items-center justify-center mb-6">
              <CheckCircle className="w-6 h-6 text-brand" />
            </div>
            <p className="text-sm font-medium text-brand-muted dark:text-slate-400 mb-1">Examens validés</p>
            <Figure value={data.stats.validated} label="Examens validés" />
            <p className="text-xs text-brand-muted dark:text-slate-400 mt-1">Sessions terminées</p>
          </Card>

          <Card className="p-4 sm:p-6 border-none shadow-sm bg-white dark:bg-slate-900 rounded-2xl group hover:shadow-md transition-all">
            <div className="w-12 h-12 rounded-2xl bg-amber-50 dark:bg-amber-950 flex items-center justify-center mb-6">
              <UserPlus className="w-6 h-6 text-amber-600" />
            </div>
            <p className="text-sm font-medium text-brand-muted dark:text-slate-400 mb-1">Corrections</p>
            <Figure value={data.corrections} label="Demandes de correction en attente" />
            <p className="text-xs text-brand-muted dark:text-slate-400 mt-1">Demandes en attente</p>
          </Card>
        </div>
      </div>
    </div>
  );
}
