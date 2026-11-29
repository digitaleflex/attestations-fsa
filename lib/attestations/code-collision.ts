/**
 * Garde de collision à l'émission d'un code d'attestation.
 *
 * Un code d'attestation et un code FSA PERSONNEL (`User.fsaCode`) ont la même
 * forme. Les tables sont distinctes, donc aucune contrainte SQL n'empêche une
 * coïncidence (même numéro, même mois, même suffixe : ~1 chance sur un million).
 * La connexion cherche l'attestation d'abord : en cas de coïncidence, le code
 * personnel deviendrait inutilisable pour son titulaire.
 *
 * On ne retire QUE le suffixe aléatoire : le numéro séquentiel d'attestation est
 * conservé, la numérotation officielle ne présente donc aucun trou.
 */
export const MAX_SUFFIX_ATTEMPTS = 8;

export async function pickCodeAvoidingPersonalCodes(
  prefix: string,
  randomSuffix: () => string,
  isPersonalCode: (code: string) => Promise<boolean>,
): Promise<string> {
  for (let attempt = 0; attempt < MAX_SUFFIX_ATTEMPTS; attempt++) {
    const code = `${prefix}${randomSuffix()}`;
    if (!(await isPersonalCode(code))) return code;
  }
  throw new Error("Impossible de générer un code d'attestation distinct des codes personnels.");
}
