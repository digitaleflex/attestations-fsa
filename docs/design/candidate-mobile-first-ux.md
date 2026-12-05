# Espace candidat — refonte Mobile First

> **Spécification d'implémentation** — ticket de référence : [#485 — Refonte mobile-first complète de l'espace candidat](https://github.com/digitaleflex/attestations-fsa/issues/485)

Ce document est destiné aux agents de développement et aux contributeurs qui travaillent sur l'espace candidat. Il est autonome : **les captures d'audit initiales ne sont pas nécessaires**. Toutes les attentes fonctionnelles et de conception à appliquer sont décrites dans le ticket #485 et dans ce document.

## Décisions non négociables

1. Faire évoluer le code existant ; ne pas réécrire l'application et ne pas créer un deuxième design system.
2. Respecter `Design.md`, les tokens de `app/globals.css` et les composants shadcn déjà installés.
3. Garder la marque FSA `#D2100F` et les tokens `app-bg`, `app-surface`, `app-ink`, `app-muted`, `app-line`, `app-success`, `app-warning`, `app-error`.
4. Pas de gradients, glassmorphism, ombres décoratives, effets de démonstration ou animations non utiles.
5. Concevoir d'abord pour 320–430 px, puis adapter aux tablettes et desktops.
6. Ne pas ajouter de dépendance sans justification technique.
7. Aucun changement des règles métier, API, base de données, authentification, autorisations ou sécurité pour une tâche purement visuelle.
8. Aucune capture n'est attendue en entrée. Les agents doivent suivre les règles textuelles et inspecter eux-mêmes les composants et parcours du dépôt.

## Architecture existante à réutiliser

- Layout candidat : `app/(user)/layout.tsx`
- Navigation mobile existante : `components/CandidateTabBar.tsx`
- Tableau de bord : `app/(user)/dashboard/page.tsx`
- Examens : `app/(user)/exams/page.tsx`
- Composants d'examens : `components/candidate/exams/ExamParts.tsx`
- Résultats : `app/(user)/results/page.tsx`
- Attestations : `app/(user)/attestations/page.tsx`
- Stages & projets : `app/(user)/internships/page.tsx`
- Profil : `app/(user)/profile/page.tsx`
- Vérification d'identité : `components/profile/IdentityVerificationCard.tsx`
- États chargement/erreur/vide : `components/CandidateStates.tsx`
- Charte : `Design.md`
- Tokens CSS : `app/globals.css`

### Navigation et layout

`CandidateTabBar` est déjà la navigation basse mobile. Ne pas en créer une deuxième. Maintenir accessibles les six espaces candidats ; les destinations secondaires peuvent rester dans le menu mobile secondaire existant si leur accès est clair.

Conserver la sidebar desktop, le header et les liens d'évitement/accessibilité. Le layout masque intentionnellement navigation et header sur `/exams/[id]` pour le mode focus de passation : ne pas changer ce comportement.

Vérifier que le contenu garde assez de padding en bas pour ne pas passer sous la barre mobile et que la zone safe-area est respectée.

## Règles visuelles et responsive

- Une seule colonne pour le contenu principal sur smartphone.
- Cibles interactives ≥ 44 × 44 px.
- Champs de formulaire ≥ 16 px sur mobile pour éviter le zoom automatique iOS.
- Corps de texte 14–16 px ; informations secondaires 12–13 px minimum et contrastées.
- Marges latérales mobiles généralement de 16 px.
- Aucun débordement horizontal involontaire.
- Les tableaux deviennent des listes ou blocs structurés sur mobile.
- Les filtres secondaires sont repliables, sans cacher le nombre de résultats ni l'état actif.
- Les longues descriptions sont résumées dans les listes et consultables dans une vue de détail.
- Les boutons d'action doivent rester visibles, accessibles et avoir un libellé explicite.
- Éviter les cartes imbriquées ; préférer les séparateurs, les listes et les surfaces simples.
- Les états vide, chargement, erreur et succès restent distincts.

### Viewports à vérifier

320, 360, 375, 390, 430, 768, 1024 et 1440 px. Tester les pages avec textes longs, noms longs, listes vides et données réelles/variées, pas seulement des jeux de données idéaux.

## Exigences par page

### Tableau de bord

Fichier : `app/(user)/dashboard/page.tsx`

Sur mobile, prioriser :
1. prochaine épreuve ou action urgente ;
2. tâches à effectuer ;
3. progression du parcours, en version compacte ;
4. résultats récents ;
5. attestations ;
6. notifications.

Le desktop peut conserver plusieurs colonnes. Ne supprimer aucune section ni donnée utile. Respecter l'ordre de lecture clavier et lecteur d'écran.

### Examens

Fichiers : `app/(user)/exams/page.tsx`, `components/candidate/exams/ExamParts.tsx`

Garder les onglets officiels/blancs, filtres, statistiques, statuts, horaires et règles d'accès actuels.

Sur mobile, la prochaine épreuve doit être un bloc compact et équilibré, sans grand espace vide. La liste affiche titre, type, statut, durée, nombre de questions, date/heure utile et action. Ne pas dérouler le texte complet de l'énoncé dans chaque ligne.

Le libellé du compte à rebours doit préciser s'il mesure l'ouverture de l'accès ou le début de l'épreuve. Continuer à utiliser les dates et le fuseau `Africa/Porto-Novo` fournis par les fonctions existantes ; ne pas calculer une règle métier différente dans le navigateur.

Réutiliser `ExamTabs`, `StatsStrip`, `ExamRow`, `StatusBadge`, `ExamEmptyState` plutôt que recréer des composants qui font la même chose.

### Résultats

Fichier : `app/(user)/results/page.tsx`

Afficher d'abord le résultat global et son statut ; présenter ensuite date, seuil et détail par partie. Sur mobile, utiliser des lignes compactes ou un détail dépliable au lieu de plusieurs petites cartes imbriquées.

Préserver strictement les contrôles de visibilité : aucune note, réussite ou détail de correction ne doit apparaître avant publication explicite par le serveur.

### Attestations

Fichier : `app/(user)/attestations/page.tsx`

Garder recherche, filtres, vérification, QR, téléchargement officiel et demandes de réclamation. Sur mobile, résumer les statistiques, mettre la recherche en pleine largeur lorsque le panneau est ouvert, empiler les filtres et afficher les documents sous forme de blocs lisibles.

N'exposer le téléchargement que lorsque les conditions actuelles l'autorisent. Ne pas modifier le cycle de vie légal des attestations.

### Stages & Projets

Fichier : `app/(user)/internships/page.tsx`

Un seul CTA principal pour démarrer une demande : ne pas garder deux boutons concurrents ouvrant le même flux. Compacter les statistiques, afficher les candidatures comme une liste avec statut, date et action de détail.

Sur mobile, le dialogue de candidature doit tenir dans la hauteur disponible, défiler si nécessaire, garder ses actions accessibles et conserver les champs/validations actuels. Ne pas changer le contrat API ni les valeurs de statut.

### Profil

Fichiers : `app/(user)/profile/page.tsx`, `components/profile/IdentityVerificationCard.tsx`

Organiser la page en rubriques cohérentes : identité/photo, informations administratives, vérification, dossier FSA, sécurité/mot de passe, données personnelles/préférences et suppression de compte.

Sur mobile, réduire la longueur et la densité. Les rubriques secondaires peuvent être repliables, mais ne pas cacher les alertes d'identité, le statut de vérification ni les champs qui demandent une action.

Distinguer visuellement les champs modifiables des champs verrouillés et de ceux qui nécessitent une demande de correction. Préserver upload photo, demandes de correction, révélation du code FSA, changement de mot de passe, export, consentements et suppression avec confirmations/contrôles actuels.

## Sécurité et logique métier

Ne pas changer :
- les règles d'authentification, de session ou de permission ;
- l'éligibilité, les horaires, la durée, l'ouverture et la soumission des examens ;
- l'autosauvegarde/restauration et la correction manuelle ;
- la visibilité et la publication des notes ;
- les droits de téléchargement et de vérification des documents ;
- la délivrance, révocation, archivage et conservation des attestations ;
- les contrats d'API et le schéma Prisma.

Le masquage d'un bouton ou d'un champ dans le frontend n'est jamais une mesure d'autorisation.

## Processus de livraison

1. Lire le ticket #485, ce document et `Design.md`.
2. Inspecter les tests et composants avant chaque modification.
3. Travailler par lots cohérents, sur une branche dédiée ; ne jamais pousser directement sur `main`.
4. Garder les composants petits et réutilisables ; éviter le composant monolithique.
5. Tester états chargement, erreur, vide, données partielles et contenu long.
6. Exécuter les tests ciblés, puis `pnpm lint`, `npx tsc --noEmit`, `pnpm test` et les tests E2E pertinents.
7. Rapporter les commandes réellement exécutées et leurs résultats. Ne jamais prétendre qu'un test est passé s'il n'a pas été lancé.

## Critères de sortie

- Les six pages sont utilisables à 320 px et restent cohérentes jusqu'à 1440 px.
- Pas de scroll horizontal involontaire.
- Barre basse non chevauchante ; six espaces toujours accessibles.
- Navigation desktop et mode focus examen préservés.
- Formulaires et dialogues utilisables au clavier et au toucher.
- Aucune régression de fonction, de permission ou de données.
- Tests pertinents verts et rapport vérifiable.

Le ticket #485 contient les critères détaillés et le périmètre complet d'acceptation. En cas de doute, le ticket, cette spécification et `Design.md` prévalent sur toute hypothèse tirée d'une capture non disponible.
