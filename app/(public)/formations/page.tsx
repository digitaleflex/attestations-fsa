import type { Metadata } from "next";
import { getPublicFormations } from "@/lib/data-public";
import FormationsClient from "./FormationsClient";

export const metadata: Metadata = {
  title: "Formations en pisciculture, élevage et agriculture — Ferme Agro-Piscicole Saint André",
  description:
    "Consultez les formations proposées par la Ferme Agro-Piscicole Saint André à Abomey-Calavi et envoyez une demande de préinscription.",
};

export default async function PublicFormationsPage() {
  const formations = await getPublicFormations();

  return <FormationsClient initialFormations={JSON.parse(JSON.stringify(formations))} />;
}
