import { NextResponse } from "next/server";
import { z } from "zod";
import { getAdminUser } from "@/lib/auth";
import { applyRateLimit } from "@/lib/rate-limit";
import { createAuditLog } from "@/lib/audit";
import { prisma } from "@/lib/prisma";
import { getFsaOverview } from "@/lib/admin/fsa-overview";
import { runFsaCodeReminders } from "@/lib/accounts/fsa-code-reminders";
import { runEmailVerificationReminders } from "@/lib/accounts/email-verification-reminders";

function maskCode(code: string | null | undefined): string | null {
  if (!code) return null;
  if (code.length <= 10) return "••••••";
  return `${code.slice(0, 8)}•••••${code.slice(-5)}`;
}

const UserIdsSchema = z.array(z.string().min(1)).max(50).optional();
const ActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("dry-run"), userIds: UserIdsSchema }),
  z.object({ action: z.literal("send-verification"), dryRun: z.boolean().optional(), confirm: z.boolean().optional(), userIds: UserIdsSchema }),
  z.object({ action: z.literal("send-codes"), dryRun: z.boolean().optional(), confirm: z.boolean().optional(), userIds: UserIdsSchema }),
  z.object({ action: z.literal("send-all"), dryRun: z.boolean().optional(), confirm: z.boolean().optional(), userIds: UserIdsSchema }),
  z.object({ action: z.literal("reveal"), userId: z.string().min(1), reason: z.string().trim().min(3).max(200) }),
]);

function maskOverview(data: Awaited<ReturnType<typeof getFsaOverview>>) {
  const maskRows = (rows: typeof data.attention.codes) => rows?.map((r) => ({ ...r, fsaCode: null, fsaCodeMasked: maskCode(r.fsaCode) })) ?? null;
  return {
    ...data,
    attention: {
      ...data.attention,
      unverified: maskRows(data.attention.unverified),
      codes: maskRows(data.attention.codes),
    },
  };
}

export async function GET(request: Request) {
  const adminUser = await getAdminUser(request);
  if (!adminUser) return NextResponse.json({ error: "Non autorisé" }, { status: 401 });

  const rl = await applyRateLimit(request, "adminFsaCodes");
  if (!rl.allowed) return rl.response!;

  try {
    const url = new URL(request.url);
    const q = url.searchParams.get("q") || undefined;
    const codesPage = parseInt(url.searchParams.get("codesPage") || "1", 10);
    const verifyPage = parseInt(url.searchParams.get("verifyPage") || "1", 10);
    const pageSize = parseInt(url.searchParams.get("pageSize") || "15", 10);
    const data = await getFsaOverview({ q, codesPage, verifyPage, pageSize });
    return NextResponse.json(maskOverview(data));
  } catch (error) {
    console.error("[GET /api/admin/codes-fsa]", error);
    return NextResponse.json({ error: "Erreur chargement codes FSA" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const adminUser = await getAdminUser(request);
  if (!adminUser) return NextResponse.json({ error: "Non autorisé" }, { status: 401 });

  const rl = await applyRateLimit(request, "adminFsaCodes");
  if (!rl.allowed) return rl.response!;

  const body = await request.json().catch(() => null);
  const parsed = ActionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Requête invalide", details: parsed.error.flatten() }, { status: 400 });
  }

  const input = parsed.data;
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || null;

  try {
    if (input.action === "reveal") {
      const user = await prisma.user.findUnique({
        where: { id: input.userId },
        select: { id: true, fsaCode: true, email: true },
      });
      if (!user) return NextResponse.json({ error: "Utilisateur introuvable" }, { status: 404 });

      await createAuditLog({
        userId: adminUser.id,
        action: "USER_MANAGEMENT",
        resource: "User",
        resourceId: user.id,
        newValue: { type: "FSA_CODE_REVEALED", targetEmail: user.email, reason: input.reason },
        ipAddress: ip,
      });

      return NextResponse.json({ ok: true, userId: user.id, fsaCode: user.fsaCode });
    }

    const dryRun = input.action === "dry-run" ? true : input.dryRun === true;
    if (!dryRun && input.action !== "dry-run" && input.confirm !== true) {
      return NextResponse.json({ error: "Confirmation requise pour un envoi réel (confirm: true)" }, { status: 400 });
    }

    const userIds = input.userIds?.length ? input.userIds : undefined;
    // Envoi ciblé = l'admin a sélectionné des comptes : on contourne les
    // garde-fous temporels (70 h / 24 h) pour que l'action parte vraiment.
    // Sans ciblage (cron/global), les garde-fous restent en place.
    const force = !!userIds;
    let codes: Awaited<ReturnType<typeof runFsaCodeReminders>> | null = null;
    let verification: Awaited<ReturnType<typeof runEmailVerificationReminders>> | null = null;

    if (input.action === "dry-run" || input.action === "send-all") {
      [codes, verification] = await Promise.all([
        runFsaCodeReminders({ dryRun, userIds, force }),
        runEmailVerificationReminders({ dryRun, userIds, force }),
      ]);
    } else if (input.action === "send-verification") {
      verification = await runEmailVerificationReminders({ dryRun, userIds, force });
    } else if (input.action === "send-codes") {
      codes = await runFsaCodeReminders({ dryRun, userIds, force });
    }

    await createAuditLog({
      userId: adminUser.id,
      action: "BULK_ACTION",
      resource: "User",
      resourceId: adminUser.id,
      newValue: { type: "FSA_CODES_ADMIN_ACTION", action: input.action, dryRun, userIds: userIds ?? null, codes, verification },
      ipAddress: ip,
    });

    return NextResponse.json({ ok: true, dryRun, codes, verification, targeted: !!userIds });
  } catch (error) {
    console.error("[POST /api/admin/codes-fsa]", error);
    return NextResponse.json({ error: "Erreur action codes FSA" }, { status: 500 });
  }
}
