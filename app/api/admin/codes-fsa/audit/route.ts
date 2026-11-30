import { NextResponse } from "next/server";
import { getAdminUser } from "@/lib/auth";
import { applyRateLimit } from "@/lib/rate-limit";
import { prisma } from "@/lib/prisma";

export async function GET(request: Request) {
  const adminUser = await getAdminUser(request);
  if (!adminUser) return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
  const rl = await applyRateLimit(request, "adminFsaCodes");
  if (!rl.allowed) return rl.response!;

  try {
    const logs = await prisma.auditLog.findMany({
      where: {
        action: { in: ["BULK_ACTION", "USER_MANAGEMENT"] },
        resource: "User",
      },
      orderBy: { timestamp: "desc" },
      take: 100,
      include: { user: { select: { id: true, name: true, email: true } } },
    });

    const filtered = logs
      .filter((l) => {
        const v = l.newValue as any;
        return v?.type === "FSA_CODES_ADMIN_ACTION" || v?.type === "FSA_CODE_REVEALED";
      })
      .slice(0, 30)
      .map((l) => ({
        id: l.id,
        action: l.action,
        type: (l.newValue as any)?.type ?? null,
        details: l.newValue,
        timestamp: l.timestamp,
        actor: l.user ? { id: l.user.id, name: l.user.name, email: l.user.email } : null,
      }));

    return NextResponse.json({ logs: filtered });
  } catch (error) {
    console.error("[GET /api/admin/codes-fsa/audit]", error);
    return NextResponse.json({ error: "Erreur chargement audit" }, { status: 500 });
  }
}
