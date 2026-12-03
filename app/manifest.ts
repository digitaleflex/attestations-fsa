import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "FSA — Ferme Agro-Piscicole Saint André",
    short_name: "FSA — Ferme Agro-Piscicole Saint André",
    description: "Formations en pisciculture, agriculture et élevage, sessions d’examen et attestations vérifiables de la Ferme Agro-Piscicole Saint André, à Abomey-Calavi au Bénin.",
    id: "/",
    scope: "/",
    start_url: "/",
    display: "standalone",
    background_color: "#ffffff",
    theme_color: "#d2100f",
    lang: "fr",
    orientation: "portrait",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
  };
}
