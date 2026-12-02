import { z } from "zod";

/** Types de pièce acceptés : CNI, CIP, Acte de naissance, Passeport. */
export const IDENTITY_DOC_TYPES = [
  "CNI",
  "CIP",
  "ACTE_NAISSANCE",
  "PASSEPORT",
] as const;

export type IdentityDocType = (typeof IDENTITY_DOC_TYPES)[number];

export const IDENTITY_STATUSES = ["PENDING", "VERIFIED", "REJECTED"] as const;

export type IdentityStatus = (typeof IDENTITY_STATUSES)[number];

export const IdentitySubmitSchema = z.object({
  addressStreet: z.string().trim().min(2, "Rue/quartier requis").max(120),
  addressCity: z.string().trim().min(2, "Ville/commune requise").max(80),
  addressCountry: z.string().trim().min(2).max(80).default("Bénin"),
  identityDocType: z.enum(IDENTITY_DOC_TYPES),
  // Clé stable uniquement, jamais d'URL signée.
  identityDocKey: z
    .string()
    .trim()
    .min(1, "Pièce d'identité requise")
    .regex(/^identites\//, "Clé de pièce d'identité invalide")
    .max(220),
});

export type IdentitySubmitInput = z.infer<typeof IdentitySubmitSchema>;

export const IdentityReviewSchema = z.object({
  action: z.enum(["VERIFY", "REJECT"]),
  reason: z.string().trim().min(10, "Motif de rejet requis (min 10 caractères)").max(1000).optional(),
});

export function canPassOfficial(status?: string | null): boolean {
  return status === "VERIFIED";
}

export const IDENTITY_DOC_LABELS: Record<IdentityDocType, string> = {
  CNI: "Carte d'identité nationale",
  CIP: "Certificat d'Identification Personnelle",
  ACTE_NAISSANCE: "Acte de naissance",
  PASSEPORT: "Passeport",
};
