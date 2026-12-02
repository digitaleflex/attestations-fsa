import { toast } from "sonner";
import type { User } from "@/types";
import { formatDate } from "@/lib/admin/format";
import type { UsersStats } from "./useUsersList";

type ExportRow = Record<string, string>;

const today = () => new Date().toISOString().slice(0, 10);

function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

const toRow = (u: User): ExportRow => ({
  Nom: u.name || "-",
  Email: u.email || "-",
  Statut: u.status,
  Rôle: u.role,
  Vérifié: u.emailVerified ? "Oui" : "Non",
  "Date d'inscription": formatDate(u.createdAt, "-"),
});

export function exportUsersCSV(users: User[]) {
  const rows = users.map(toRow);
  const headers = Object.keys(rows[0] || {});
  const csv = [
    headers.join(","),
    ...rows.map((r) =>
      headers.map((h) => `"${String(r[h]).replace(/"/g, '""')}"`).join(","),
    ),
  ].join("\n");
  download(new Blob([csv], { type: "text/csv;charset=utf-8;" }), `apprenants-${today()}.csv`);
  toast.success("Export CSV généré");
}

export async function exportUsersPDF(users: User[]) {
  // Chargement différé : jspdf (~350 ko) hors du bundle initial.
  const [{ default: jsPDF }, { default: autoTable }] = await Promise.all([
    import("jspdf"),
    import("jspdf-autotable"),
  ]);
  const doc = new jsPDF();
  doc.setFontSize(16);
  doc.text("Liste des apprenants", 14, 15);
  doc.setFontSize(10);
  doc.text(`Date d'export : ${formatDate(new Date())}`, 14, 22);
  autoTable(doc, {
    head: [["Nom", "Email", "Statut", "Rôle", "Vérifié", "Date d'inscription"]],
    body: users.map((u) => Object.values(toRow(u))),
    startY: 28,
    styles: { fontSize: 8 },
    headStyles: { fillColor: [67, 56, 202] },
  });
  doc.save(`apprenants-${today()}.pdf`);
  toast.success("Export PDF généré");
}

const BOLD = { font: { bold: true } };

/** Les styles de cellule SheetJS (`s`) ne figurent pas dans le type `CellObject` d'origine. */
function boldCell(ws: import("xlsx").WorkSheet, ref: string) {
  const cell = ws[ref] as (import("xlsx").CellObject & { s?: typeof BOLD }) | undefined;
  if (cell) cell.s = BOLD;
}

export async function exportUsersExcel(users: User[], stats: UsersStats) {
  // Chargement différé : xlsx (~1 Mo) hors du bundle initial.
  const XLSX = await import("xlsx");
  // Feuille 1 : Apprenants
  const rows: ExportRow[] = users.map((u) => ({
    ...toRow(u),
    "Dernière activité": formatDate(u.updatedAt, "-"),
  }));
  const ws = XLSX.utils.json_to_sheet(rows);

  const headers = Object.keys(
    rows[0] || {
      Nom: "", Email: "", Statut: "", Rôle: "", Vérifié: "",
      "Date d'inscription": "", "Dernière activité": "",
    },
  );
  ws["!cols"] = headers.map((h) => {
    const maxLen = Math.max(h.length, ...rows.map((r) => String(r[h] ?? "").length));
    return { wch: Math.min(Math.max(maxLen + 2, 10), 45) };
  });
  ws["!autofilter"] = {
    ref: XLSX.utils.encode_range({
      s: { r: 0, c: 0 },
      e: { r: rows.length, c: headers.length - 1 },
    }),
  };
  headers.forEach((_, c) => boldCell(ws, XLSX.utils.encode_cell({ r: 0, c })));

  // Feuille 2 : Statistiques
  const statsRows: (string | number)[][] = [
    ["Indicateur", "Valeur"],
    ["Total apprenants", stats.total],
    ["Comptes actifs", stats.active],
    ["Comptes vérifiés", stats.verified],
    ["Non vérifiés", stats.unverified],
    [],
    ["Par catégorie (page affichée)", ""],
    ["Administrateurs", users.filter((u) => u.role === "admin").length],
    ["Apprenants", users.filter((u) => u.role === "user").length],
    ["Suspendus", users.filter((u) => u.status === "SUSPENDED").length],
    ["Bloqués", users.filter((u) => u.status === "BLOCKED").length],
  ];
  const ws2 = XLSX.utils.aoa_to_sheet(statsRows);
  ws2["!cols"] = [{ wch: 34 }, { wch: 14 }];
  boldCell(ws2, XLSX.utils.encode_cell({ r: 0, c: 0 }));
  boldCell(ws2, XLSX.utils.encode_cell({ r: 0, c: 1 }));

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Apprenants");
  XLSX.utils.book_append_sheet(wb, ws2, "Statistiques");
  const wbout = XLSX.write(wb, { bookType: "xlsx", type: "array" });
  download(
    new Blob([wbout], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    }),
    `apprenants-${today()}.xlsx`,
  );
  toast.success("Export Excel généré");
}
