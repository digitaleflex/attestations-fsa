import type { Metadata } from "next";
import { getHomeFormations, getHomeSessions } from "@/lib/home/home-data";
import { Hero } from "@/components/home/Hero";
import { FormationsShowcase } from "@/components/home/FormationsShowcase";
import { SessionsList } from "@/components/home/SessionsList";
import { FarmPresentation } from "@/components/home/FarmPresentation";
import { Journey } from "@/components/home/Journey";
import { TrustFaq } from "@/components/home/TrustFaq";

export const metadata: Metadata = {
  title: "Formations et sessions d'examen — Ferme Agro-piscicole Saint André",
  description: "Découvrez les formations en pisciculture, agriculture et élevage de la FSA à Abomey-Calavi, consultez les sessions d'examen et envoyez une demande de préinscription.",
};

export default async function Home() {
  const [formations, sessions] = await Promise.all([
    getHomeFormations(),
    getHomeSessions(3),
  ]);
  const domains = Array.from(new Set(formations.map((f) => f.category)))
    .filter((category): category is string => Boolean(category))
    .sort((a, b) => a.localeCompare(b, "fr"));
  return (
    <>
      <Hero />
      <FormationsShowcase formations={formations} />
      <SessionsList sessions={sessions} />
      <FarmPresentation domains={domains} />
      <Journey />
      <TrustFaq />
    </>
  );
}
