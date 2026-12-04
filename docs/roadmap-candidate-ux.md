# Roadmap UX — Espace candidat (mobile-first)

> Objectif : rendre le parcours candidat (inscription → code FSA → examen → résultat → attestation) intuitif, accessible et fluide sur mobile et desktop.
> Chaque item est une issue proposée avec justification, fichiers concernés et impact.

## Principes directeurs
- Mobile-first : touch targets ≥ 44px, navigation basse (tab bar), gestes swipe pour les listes.
- Contraste AA (≥ 4,5:1) sur tous les textes secondaires (pas de `text-slate-300/400` sur fond clair).
- Un seul CTA primaire par écran ; états vides avec action suivante.
- Cohérence des tokens (brand-ink, brand-line) et primitives (`Card`, `Button`, `Badge`).

---

## Epic 1 — Parcours guidé (stepper global)

### Issue 1.1 — Stepper global du parcours candidat — LIVRÉ (révisé 2026-12-04)
- **Justification** : aujourd’hui les étapes sont dispersées ; le candidat ne sait pas où il en est.
- **Fichiers** : `components/candidate/JourneyStepper.tsx`, `lib/candidate/dashboard.ts`, `app/(user)/dashboard/page.tsx`.
- **Implémentation** : `JourneyStepper` avec 5 étapes toujours numérotées et visibles (Inscription, Code FSA, Examen, Résultat, Attestation), états dérivés de `buildJourney` (profil, code FSA, sessions, attestations, identité). Fil de progression animé et respect de `prefers-reduced-motion`.
- **Impact** : réduction des abandons, meilleure orientation.
- **Mobile** : une seule rangée compacte de 5 pastilles (pas de carrousel, aucune étape masquée) + une ligne de détail pour l’action en cours ; ≈170 px de haut à 390 px.

### Issue 1.2 — Dashboard : carte formation visée avec CTA
- **Justification** : la formation est déjà stockée (`User.formationId`) mais peu mise en valeur.
- **Fichiers** : `app/(user)/dashboard/page.tsx`, `app/api/user/dashboard-data/route.ts`.
- **Implémentation** : carte avec nom, CTA « Voir mes examens pour cette formation » et « Modifier ma formation ».
- **Impact** : lien direct formation ↔ examen.
- **Mobile** : carte pleine largeur, CTA empilés.

---

## Epic 2 — Code FSA & sécurité

### Issue 2.1 — Masquer le code FSA par défaut côté candidat — LIVRÉ (2026-12-04)
- **Justification** : cohérence avec l’admin ; évite l’exposition accidentelle.
- **Fichiers** : `app/(user)/dashboard/page.tsx`, `app/(user)/profile/page.tsx`, `lib/accounts/fsa-code.ts`.
- **Implémentation** : masquage **côté serveur** (`fsaCodeMasked` = `•••••xxxxx`, `hasFsaCode`) dans `/api/user/dashboard-data` et `/api/user/profile` ; le code complet ne quitte le serveur qu'à la demande.
- **Impact** : protection contre le shoulder-surfing **et** contre l'exposition du code dans le payload JSON.
- **Mobile** : boutons 44px, révélation au tap.

### Issue 2.2 — Endpoint dédié « révéler code FSA » avec audit — LIVRÉ (2026-12-04)
- **Justification** : tracer les révélations (RGPD / preuve).
- **Fichiers** : `app/api/user/fsa-code/reveal/route.ts`, `lib/candidate/fsa-code-client.ts`, `lib/audit.ts` (`FSA_CODE_REVEALED`).
- **Implémentation** : POST authentifié, quota par IP + utilisateur, réponse `Cache-Control: no-store`, journal d'audit sans la valeur du code.
- **Impact** : traçabilité et secret non mis en cache.
- **Mobile** : N/A (backend).

---

## Epic 3 — Examens

### Issue 3.1 — Résumé des réponses avant soumission
- **Justification** : évite les soumissions accidentelles (issue #114).
- **Fichiers** : `app/(user)/exams/[id]/page.tsx`, `app/(user)/exams/[id]/_components/*`.
- **Implémentation** : modal de confirmation listant les questions non répondues.
- **Impact** : réduction des pertes de réponses.
- **Mobile** : modal plein écran, boutons larges.

### Issue 3.2 — Compte à rebours fixe et soumission hors fenêtre bloquée
- **Justification** : contrainte serveur déjà partiellement (issue #119) ; UX doit être claire.
- **Fichiers** : `components/CountdownTimer.tsx`, `app/api/exams/[id]/submit/route.ts`.
- **Implémentation** : timer sticky top, désactivation du bouton submit si temps écoulé, message explicite.
- **Impact** : expérience prévisible.
- **Mobile** : timer compact en haut, ne masque pas le contenu.

### Issue 3.3 — Filtrer les examens par formation visée
- **Justification** : le candidat ne voit que ce qui le concerne.
- **Fichiers** : `app/(user)/exams/page.tsx`, `app/api/user/exams/route.ts`.
- **Implémentation** : tri prioritaire des examens dont `formationId === profile.formationId`, badge « Concerné ».
- **Impact** : moins de bruit.
- **Mobile** : liste verticale, badge inline.

---

## Epic 4 — Résultats & attestations

### Issue 4.1 — Regroupement par formation visée
- **Justification** : meilleure lisibilité des résultats.
- **Fichiers** : `app/(user)/results/page.tsx`, `app/(user)/results/[id]/page.tsx`.
- **Implémentation** : sections par formation, mention colorée.
- **Impact** : clarté.
- **Mobile** : accordéon par formation.

### Issue 4.2 — Téléchargement PDF + vérification QR en un clic
- **Justification** : accès rapide au document officiel.
- **Fichiers** : `app/(user)/attestations/[id]/page.tsx`, `app/api/verifier/pdf/route.ts`.
- **Implémentation** : bouton « Télécharger » et « Vérifier » avec lien QR.
- **Impact** : autonomie du candidat.
- **Mobile** : boutons pleine largeur, partage natif (Web Share API).

### Issue 4.3 — États vides avec CTA
- **Justification** : éviter les écrans blancs.
- **Fichiers** : `components/EmptyState.tsx`, pages résultats/attestations/examens.
- **Implémentation** : chaque liste vide propose l’action suivante (ex. « Passer un examen »).
- **Impact** : guidance.
- **Mobile** : CTA centré, icône grande.

---

## Epic 5 — Accessibilité & contraste

### Issue 5.1 — Audit contraste automatisé
- **Justification** : test existant (`candidate-states-accessibility.test.ts`) ; étendre à toutes les pages candidat.
- **Fichiers** : `tests/candidate-states-accessibility.test.ts`, pages `app/(user)/**`.
- **Implémentation** : scan `text-slate-300/400` + `text-white/40-80` sur fond clair/sombre.
- **Impact** : AA garanti.
- **Mobile** : idem.

### Issue 5.2 — Focus rings et navigation clavier
- **Justification** : accessibilité clavier.
- **Fichiers** : composants `Button`, `Input`, `Card` ; pages candidat.
- **Implémentation** : `focus-visible:ring-2` partout, skip-link déjà présent.
- **Impact** : conformité WCAG 2.4.7.

---

## Epic 6 — Performance & mobile

### Issue 6.1 — Audit `force-dynamic` et ISR
- **Justification** : dette documentée (CLAUDE.md).
- **Fichiers** : `app/(user)/**`, `app/(public)/formations/**`.
- **Implémentation** : convertir les pages statiques (formations publiques, légal) en ISR ; garder dynamic pour données utilisateur.
- **Impact** : réduction charge serveur.
- **Mobile** : temps de chargement réduit (3G).

### Issue 6.2 — Optimistic UI et skeletons
- **Justification** : perception de rapidité.
- **Fichiers** : `components/SkeletonLoader.tsx`, pages listes.
- **Implémentation** : skeletons cohérents + optimistic updates pour les actions simples (marquer notification lue).
- **Impact** : fluidité.
- **Mobile** : évite les flashes.

### Issue 6.3 — Support multi-appareils (PWA / responsive)
- **Justification** : candidats souvent sur mobile.
- **Fichiers** : `app/manifest.ts` (à créer), `next.config.mjs`, layouts.
- **Implémentation** : manifest PWA, icônes, splash ; safe-area insets ; viewport meta.
- **Impact** : installation possible, UX native.
- **Mobile** : priorité haute.

---

## Ordre de priorité recommandé
1. Epic 1 (stepper + formation visée) — impact UX maximal.
2. Epic 2.1 (masquage code FSA) — sécurité rapide.
3. Epic 3.1/3.2 (examens) — réduction des erreurs critiques.
4. Epic 4.2 (PDF/QR) — autonomie.
5. Epic 5/6 — qualité et performance.

## Critères de succès
- Taux d’abandon examen < 5 %.
- Taux de complétion du parcours (inscription → attestation) mesurable par formation.
- Lighthouse mobile ≥ 90 (perf, a11y, best practices).
- 0 violation contraste sur les pages candidat (test automatisé).