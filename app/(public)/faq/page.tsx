import type { Metadata } from "next";
import React from "react";
import { HelpCircle, Sparkles, ArrowRight, MessageCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Questions fréquentes",
  description: "Réponses sur les examens, les attestations et leur vérification en ligne.",
};

const faqs = [
  {
    question: "Comment passer un examen en ligne ?",
    answer: "Créez votre compte, accédez à votre espace personnel et sélectionnez l'examen disponible. Vous pourrez répondre aux questions directement en ligne. Les notes sont publiées selon les règles de l'établissement et les paramètres de l'épreuve : elles ne sont pas nécessairement disponibles immédiatement après la soumission.",
  },
  {
    question: "Comment vérifier l'authenticité d'une attestation ?",
    answer: "Rendez-vous sur la page de vérification et saisissez le code unique présent sur le document. Le système confirmera sa validité avec les informations associées.",
  },
  {
    question: "Combien de temps faut-il pour recevoir mon attestation ?",
    answer: "Après la réussite d'un examen officiel et la vérification de votre identité, l'attestation est délivrée automatiquement lors de la soumission ou de la correction de l'épreuve. Elle est disponible dans votre espace personnel et vérifiable grâce à son code unique.",
  },
  {
    question: "Que faire si mon code est indiqué comme invalide ?",
    answer: "Vérifiez que le code est saisi exactement comme il apparaît (majuscules, tirets). Si le problème persiste, contactez l'administration FSA pour qu'on vérifie votre dossier.",
  },
  {
    question: "Puis-je partager mon attestation sur les réseaux sociaux ?",
    answer: "Vous pouvez communiquer le code de vérification de votre attestation à un tiers (employeur, recruteur). La plateforme ne propose pas de bouton de partage vers les réseaux sociaux.",
  },
  {
    question: "Le service de vérification est-il gratuit ?",
    answer: "Oui, la vérification d'attestation est entièrement gratuite, publique et ne nécessite aucune inscription.",
  },
  {
    question: "Mes données personnelles sont-elles protégées ?",
    answer: "Lors d'une vérification, les informations publiées sont le code de l'attestation, le nom du titulaire, le type, le statut, les dates de validité et d'émission, la formation, le score et les données de preuve (scellement et PDF). Aucune donnée sensible (email, téléphone, adresse, date et lieu de naissance) n'est accessible publiquement.",
  },
  {
    question: "Quels types de certifications puis-je obtenir ?",
    answer: "La FSA propose des certifications en pisciculture, élevage, agriculture et agro-pisciculture. Chaque certification est unique et vérifiable en ligne.",
  },
  {
    question: "Qui peut vérifier une attestation ?",
    answer: "Tout le monde ! Le service est public, gratuit et sans inscription. Employeurs, recruteurs ou particuliers peuvent vérifier un document à tout moment.",
  },
];

export default function FAQPage() {
  return (
    <div className="min-h-screen bg-white selection:bg-brand/10 selection:text-brand-dark pb-24 overflow-x-hidden">
      {/* Decorative Glows */}
      <div className="fixed inset-0 z-0 pointer-events-none overflow-hidden">
      </div>

      <div className="relative z-10 max-w-4xl mx-auto px-6 pt-24 md:pt-36">
        <div className="flex flex-col items-center text-center space-y-8 mb-20">
          <Badge className="rounded-full border-brand/20 bg-brand/5 px-4 py-1.5 text-xs font-bold text-brand shadow-sm">
             <Sparkles className="mr-2 h-3.5 w-3.5 fill-brand/50 text-brand" aria-hidden="true" />
             Aide & Support
          </Badge>
          
          <div className="space-y-4">
            <h1 className="text-4xl font-bold leading-[0.95] tracking-tight text-brand-ink sm:text-5xl md:text-6xl">
               Des questions ? <br />
               On a les <span className="text-brand">réponses.</span>
            </h1>
            <p className="text-lg md:text-xl text-brand-muted font-medium max-w-2xl mx-auto leading-relaxed">
              Tout ce que vous devez savoir sur la plateforme FSA, les examens et la vérification des attestations.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-6">
          {faqs.map((faq, i) => (
            <div 
              key={i} 
              className="group rounded-2xl border border-brand-line bg-white p-5 shadow-sm transition-colors duration-300 sm:p-8"
            >
              <div className="flex gap-6">
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-brand/10 text-brand transition-colors duration-300 group-hover:bg-brand group-hover:text-white">
                    <HelpCircle className="w-6 h-6" />
                </div>
                <div className="space-y-4">
                  <h3 className="text-xl font-bold text-brand-ink transition-colors group-hover:text-brand-dark md:text-2xl">
                    {faq.question}
                  </h3>
                  <p className="text-brand-muted font-medium text-base md:text-lg leading-relaxed">
                    {faq.answer}
                  </p>
                </div>
              </div>
            </div>
          ))}
        </div>

        {/* CTA Support */}
        <div className="relative mt-16 overflow-hidden rounded-2xl bg-brand-ink p-6 text-white shadow-md sm:p-10 md:mt-24">
           <div className="absolute right-0 top-0 h-full w-1/3 translate-x-1/2 skew-x-12 bg-brand/5" />
           <div className="relative z-10 flex flex-col md:flex-row items-center justify-between gap-12">
              <div className="space-y-6 max-w-xl text-center md:text-left">
                <h2 className="text-3xl md:text-4xl font-bold tracking-tight leading-tight">Vous ne trouvez pas votre réponse ?</h2>
                <p className="text-white/70 font-medium text-lg leading-relaxed">
                  Notre équipe de conseillers techniques est disponible pour vous accompagner dans vos démarches.
                </p>
                <div className="flex flex-wrap justify-center md:justify-start gap-4">
                  <Link href="/contact">
                    <Button className="h-14 rounded-2xl bg-brand px-8 font-bold text-white shadow-sm hover:bg-brand-dark">
                      Contacter le support
                      <ArrowRight className="w-5 h-5 ml-2 transition-transform group-hover:translate-x-1" />
                    </Button>
                  </Link>
                </div>
              </div>
              <div className="w-48 h-48 bg-white/5 rounded-2xl border border-white/10 flex items-center justify-center rotate-3 relative overflow-hidden">
                  <MessageCircle className="h-20 w-20 text-white/10" aria-hidden="true" />
              </div>
           </div>
        </div>
      </div>
    </div>
  );
}
