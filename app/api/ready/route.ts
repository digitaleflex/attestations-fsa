import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getRedis, isRedisReady } from "@/lib/redis";

export const dynamic = "force-dynamic";

export async function GET() {
  const checks: Record<string, { ok: boolean; latencyMs?: number; error?: string }> = {};

  // 1. PostgreSQL
  const dbStart = Date.now();
  try {
    await prisma.$queryRaw`SELECT 1`;
    checks.db = { ok: true, latencyMs: Date.now() - dbStart };
  } catch (error) {
    checks.db = {
      ok: false,
      latencyMs: Date.now() - dbStart,
      error: error instanceof Error ? error.message : "unknown",
    };
  }

  // 2. Redis (optionnel — absent = non bloquant)
  if (process.env.UPSTASH_REDIS_REST_URL) {
    const redisStart = Date.now();
    try {
      const res = await fetch(`${process.env.UPSTASH_REDIS_REST_URL}/ping`, {
        headers: { Authorization: `Bearer ${process.env.UPSTASH_REDIS_REST_TOKEN}` },
        signal: AbortSignal.timeout(3000),
      });
      checks.redis = { ok: res.ok, latencyMs: Date.now() - redisStart };
    } catch (error) {
      checks.redis = {
        ok: false,
        latencyMs: Date.now() - redisStart,
        error: error instanceof Error ? error.message : "unknown",
      };
    }
  } else if (isRedisReady()) {
    // Production auto-hébergée : le client natif (fsa-redis) est utilisé, pas
    // l'URL Upstash. Sans ce PING, /api/ready restait vert alors que le
    // brouillon et le rate-limit distribué étaient tombés.
    const redisStart = Date.now();
    const redis = getRedis();
    try {
      const pong = await Promise.race([
        redis?.ping() ?? Promise.reject(new Error("client Redis absent")),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error("timeout")), 3000),
        ),
      ]);
      checks.redis = {
        ok: String(pong).toUpperCase() === "PONG",
        latencyMs: Date.now() - redisStart,
      };
    } catch (error) {
      checks.redis = {
        ok: false,
        latencyMs: Date.now() - redisStart,
        error: error instanceof Error ? error.message : "unknown",
      };
    }
  }

  const allOk = Object.values(checks).every((c) => c.ok);

  return NextResponse.json(
    { status: allOk ? "ready" : "degraded", checks, uptime: process.uptime() },
    { status: allOk ? 200 : 503 },
  );
}