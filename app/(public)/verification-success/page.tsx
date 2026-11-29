import type { Metadata } from "next";
import { div as MotionDiv } from "framer-motion/client";
import { CheckCircle2, ArrowRight, ShieldCheck, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Adresse email confirmée",
  description: "Votre adresse email FSA a été vérifiée avec succès.",
};

export default function VerificationSuccessPage() {
  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden bg-white px-5 py-28 md:py-36">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0">
      </div>

      <MotionDiv
        initial={{ opacity: 0, scale: 0.9, y: 20 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ duration: 0.6 }}
        className="max-w-xl w-full relative z-10"
      >
        <div className="relative overflow-hidden rounded-2xl border border-brand-line bg-white p-8 text-center shadow-md md:p-14">
          <div className="absolute inset-x-0 top-0 h-1 bg-emerald-400" />
          <div className="relative">
            <div className="w-24 h-24 md:w-32 md:h-32 bg-brand/10 rounded-2xl flex items-center justify-center mx-auto text-brand mb-6">
              <CheckCircle2 className="w-12 h-12 md:w-16 md:h-16" />
            </div>
            <MotionDiv
              animate={{ rotate: 360 }}
              transition={{ duration: 10, repeat: Infinity, ease: "linear" }}
              className="absolute top-0 right-1/4"
            >
              <Sparkles className="w-6 h-6 text-brand/60 opacity-50" />
            </MotionDiv>
          </div>

          <div className="space-y-4 pt-3">
            <h1 className="text-4xl md:text-5xl font-bold text-brand-ink leading-[0.9] tracking-tight">
              Email <br />
              <span className="bg-clip-text text-transparent bg-brand">
                Confirmé.
              </span>
            </h1>
            <p className="text-brand-muted text-base md:text-lg font-medium leading-relaxed max-w-sm mx-auto">
              Votre adresse email a été vérifiée avec succès. Votre compte est désormais pleinement sécurisé.
            </p>
          </div>

          <div className="p-5 rounded-2xl bg-brand-line/30 border border-brand-line flex items-center gap-4 text-left">
            <ShieldCheck className="w-8 h-8 text-brand shrink-0" />
            <div>
              <p className="text-xs font-bold text-brand-muted mb-0.5">Sécurité Active</p>
              <p className="text-sm font-bold text-brand-ink">Votre profil est certifié authentique.</p>
            </div>
          </div>

          <Link href="/auth?mode=login">
            <Button className="w-full h-16 mt-2 rounded-2xl bg-brand hover:bg-brand-dark text-white font-bold text-xs shadow-xl transition-all duration-500 group/btn">
              Me connecter
              <ArrowRight className="w-4 h-4 md:w-5 md:h-5 ml-4 transition-transform group-hover/btn:translate-x-2 shrink-0" />
            </Button>
          </Link>
          
          <p className="text-xs font-bold text-brand-muted">
            Ferme Agro-Piscicole Cité St André
          </p>
        </div>
      </MotionDiv>
    </main>
  );
}
