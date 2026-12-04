# Audit UI/UX mobile — Plateforme FSA

**Date** : 1er décembre 2026  
**Version auditée** : `3.0.1` (branche `main`, commit `353f43a`)  
**Périmètre** : espace public, espace candidat, back-office admin  
**Méthode** : revue de code + parcours navigateur automatisés + mesures DOM + axe-core  
**Auteur** : audit technique automatisé, à valider par un test utilisateur réel

---

## 1. Verdict

**Note de maturité mobile : 6,0 / 10 — « utilisable, mais pas fini ».**

Le socle est bon : la barre d’onglets candidat, les cibles 44 px des primitives, les états de chargement/erreur/vide et la plupart des formulaires sont déjà pensés mobile-first. Le parcours public (consulter → vérifier) et le parcours candidat (dashboard → épreuves → résultats → documents) restent utilisables sur un téléphone.

En revanche, l’audit a trouvé **3 régressions de mise en page visibles**, **1 action admin inaccessible**, **1 dialogue non borné**, **1 formulaire qui se désaligne**, et **un passif d’accessibilité** (contrastes, labels, cibles tactiles) qui empêche de qualifier l’ensemble de « mobile-friendly » au sens WCAG AA.

**Lecture métier.** Un candidat peut toujours s’inscrire, consulter ses épreuves et vérifier une attestation sur mobile. Les frictions se concentrent sur trois écrans (documents, stages, profil) et sur le back-office : une action d’export disparaît, quatre liens de menu sont cachés, et plusieurs actions admin sont trop petites au doigt. **Environ 1 jour de correctifs de mise en page + 2 jours de passe tactile/contraste** changeraient fortement la qualité perçue sans refonte.

### Ce qu’il faut retenir

| Indicateur | Résultat |
|---|---|
| Pages / états chargés | **74** (15 pages publiques, 7 candidat, 15 admin × 2 viewports) |
| Viewports principaux | **390 × 844** et **360 × 640** (spot-check 320 × 568) |
| Débordements horizontaux confirmés | **2 pages** : `/internships` (394 px) et `/profile` (416 px) |
| Actions hors écran | **1** : `Exporter PDF` sur `/admin/users` |
| Onglets cassés | **1** : `Mes attestations` (3 onglets dans une piste de 44 px) |
| Dialogues non scrollables | **1 primitif** (`Dialog`), utilisé par plusieurs écrans |
| Signalements axe sérieux/critiques | **16 occurrences** sur 37 exécutions |
| Problèmes « bloquants » (P0) | **0** — aucun parcours principal n’est totalement impossible |

### Scores par domaine (non normatifs)

| Domaine | Note | Lecture |
|---|---:|---|
| Navigation & repères | 7,0 | Bonne barre candidat, header public à recaler, navigation admin à revoir |
| Pages publiques | 6,5 | Responsives, mais densité verticale et contrastes à corriger |
| Espace candidat | 6,0 | Très bon socle, 3 bugs de layout sur les écrans annexes |
| Back-office admin | 4,5 | Vues cartes présentes, mais cibles trop petites, actions masquées, tableaux non adaptés |
| Formulaires & clavier mobile | 5,5 | 16 px globalement, mais contact/sélecteurs à 12–14 px (zoom iOS) |
| Accessibilité | 5,5 | Focus et skip-link soignés, mais contrastes, labels et structure `dl` en défaut |
| Cohérence design system | 5,5 | Charte solide, mais dérive visible sur `attestations` et `examens` |
| PWA / installation mobile | 4,0 | Manifest avec icônes 404, service worker désinscrit ; performances non mesurées en prod |

---

## 2. Top 10 des priorités

| # | Sévérité | Écran | Problème | Preuve | Correctif recommandé |
|---|---|---|---|---|---|
| 1 | **Majeur** | `/attestations` | Les 3 onglets s’empilent dans une piste de 44 px : les onglets 2 et 3 passent **sous** les cartes de statistiques | `TabsList` : 44 px de haut ; 3 triggers de 44 px à `y=78/122/166` ; capture `02` | `h-auto` sur la piste mobile ou passer les onglets en 3 colonnes avec libellés courts |
| 2 | **Majeur** | `/internships` | Débordement horizontal : le bouton `Nouvelle demande` sort de l’écran | page 394 px pour 390 px ; filtre `scrollWidth 361` pour `clientWidth 324` ; captures `03` | `flex-wrap`, bouton pleine largeur sous le filtre, `min-w-0` sur le select |
| 3 | **Majeur** | `/profile` | Le bouton `Changer mon mot de passe` sort de la carte et de l’écran | bouton `right=416`, carte `right=374`, viewport 390 ; page 416 px ; capture `04` | En-tête `flex-col sm:flex-row`, bouton `w-full sm:w-auto` |
| 4 | **Majeur** | `/admin/users` | `Exporter PDF` est hors écran et invisible | bouton `x=364 → right=511` ; seul un liseré apparaît ; capture `05` | `flex-wrap` + `w-full sm:w-auto`, ou menu « Exporter » sur mobile |
| 5 | **Majeur** | Dialogues | Le primitif `Dialog` n’a ni marge latérale mobile ni hauteur max : plein écran, pas de scroll interne | `DialogContent` = `x=0`, `w=390`, `h=598`, `overflowY: visible` ; à 320×568 le dialogue dépasse | Reprendre le pattern déjà présent dans `AlertDialog` : `w-[calc(100%-2rem)] max-h-[calc(100dvh-2rem)] overflow-y-auto` |
| 6 | **Majeur** | `/profile` | Formulaire mot de passe en 2 colonnes : le label de gauche passe sur 2 lignes, les champs ne sont plus alignés | capture `04` / test interaction : 2 champs de 138 px, positions verticales différentes | `grid-cols-1 sm:grid-cols-2` |
| 7 | **Majeur** | Admin (menu) | 4 destinations `Administration` (Codes FSA, Réclamations, Demandes, Notifications) sont hors de l’écran initial du tiroir, sans indice de scroll | capture `10` | Un seul conteneur défilant pour tout le tiroir, ou sections repliables |
| 8 | **Majeur** | Contact / sélecteurs | Champs à 14 px et select à 12 px → **zoom automatique iOS** au focus | mesures : inputs 14 px, select 12 px, textarea 14 px | `text-base md:text-sm` sur tous les contrôles ; le composant `Input` partagé le fait déjà |
| 9 | **Majeur** | Public / Profil / Admin | 6 pages avec contrastes insuffisants (AA) | axe + calculs : 2,56:1 à 4,32:1 | Supprimer les opacités `/60` `/70`, assombrir `rose-700`, revoir le gris sur navy |
| 10 | **Modéré** | Admin (transverse) | Cibles tactiles de 34–40 px sur les vues mobiles | 16 cibles < 44 px sur `/admin/exams`, 34 sur `/admin/formations` | Ne jamais utiliser `size="sm"` en mobile ; plancher 44 px |

> Le détail des sévérités et des preuves est donné sections 4 à 7.

---

## 3. Ce qui fonctionne déjà bien

À conserver, ce sont les fondations qui rendent les corrections ciblées rentables :

1. **Barre d’onglets candidat** (`components/CandidateTabBar.tsx`) : 5 destinations, 56 px de haut, `aria-current`, `safe-area-inset-bottom`, masquée en desktop. C’est le bon pattern mobile.
2. **Primitives dimensionnées** : `Button` (44 px), `Input` (44 px, 16 px mobile), `SelectTrigger` (44 px), `AlertDialog` (marges + scroll). Le problème est surtout l’usage de `size="sm"` et les surcharges locales.
3. **États systématiques** : chargement, erreur, vide, reprise, brouillon d’examen, autosave, messages `role="alert"` / `aria-live`. Le candidat n’est jamais laissé devant un écran blanc.
4. **Navigation publique mobile** : sheet sous le header, bouton 44 px, fermeture au clic sur le voile, lien d’évitement clavier.
5. **Vues cartes admin déjà présentes** : utilisateurs, examens, formations, soumissions. Le travail de fond « tableaux → cartes » est fait ; il reste à le finir sur Codes FSA et Analytique.
6. **Sobriété globale** : palette, typographie, focus visible, `prefers-reduced-motion`, contrastes de base testés dans `tests/design-system-a11y.test.ts`.
7. **Résilience** : la plupart des pages n’ont aucun débordement horizontal ; les formulaires partagés évitent déjà le zoom iOS.

---

## 4. Constats majeurs (à corriger avant diffusion large)

### 4.1 Onglets `Mes attestations` superposés — `/attestations`

![Onglets superposés](./audit-ui-ux-mobile-2026-12/02-onglets-attestations-390.png)

**Constat.** La page force `grid grid-cols-1 sm:grid-cols-3` sur la `TabsList` (`app/(user)/attestations/page.tsx:203`). Sous 640 px, les trois triggers s’empilent verticalement, mais la piste garde `h-11` (`components/ui/tabs.tsx:17`). Résultat : la piste mesure 44 px, ses enfants 132 px. Les onglets 2 et 3 sont recouverts par les cartes de statistiques.

**Mesures.** `role=tablist` : `y=72`, hauteur **44 px**. Triggers : `y=78`, `y=122`, `y=166`, hauteur 44 px chacun. Le clic sur le 2e onglet fonctionne encore (il reste au-dessus dans l’ordre de peinture), mais l’utilisateur voit un écran cassé.

**Impact.** Confusion immédiate sur un écran clé du parcours (récupération des documents). Le candidat peut croire que les autres onglets n’existent pas.

**Correctif.** Soit `h-auto` sur la piste mobile et libellés courts, soit 3 colonnes égales avec libellés compacts (`Attestations`, `Relevés`, `Résultats`). Ajouter un test de non-chevauchement (`trigger.bottom <= stats.top`).

---

### 4.2 Débordement horizontal sur `/internships`

![Filtre stage qui déborde](./audit-ui-ux-mobile-2026-12/03-filtre-internships-390.png)

**Constat.** La ligne de filtre (`app/(user)/internships/page.tsx:187-209`) contient trois blocs dans un `flex items-center justify-between` sans `flex-wrap` : le libellé « Filtrer par statut », un `Select` de 160 px et un bouton `Nouvelle demande` de 207 px. La somme dépasse la largeur utile.

**Mesures.** Page : `scrollWidth 394` pour `innerWidth 390` (et 394 pour 360, 394 pour 320). La ligne de filtre : `scrollWidth 361` pour `clientWidth 324`. Le bouton va jusqu’à `x=394`.

**Impact.** Le bouton principal de création de candidature est partiellement hors écran ; le contenu de la carte est tronqué. Sur un petit téléphone, l’action est difficile à atteindre.

**Correctif.**
```tsx
<div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
  <span className="...">Filtrer par statut</span>
  <SelectTrigger className="w-full sm:w-40" />
  <Button className="w-full sm:w-auto">Nouvelle demande</Button>
</div>
```
Ajouter `min-w-0` sur les conteneurs flex si le libellé doit rester sur une ligne.

---

### 4.3 Débordement horizontal sur `/profile`

![Bouton sécurité hors carte](./audit-ui-ux-mobile-2026-12/04-profil-securite-390.png)

**Constat.** L’en-tête de la carte « Sécurité & Mot de passe » (`app/(user)/profile/page.tsx:522-532`) place un titre et un bouton de 250 px dans un `flex items-center justify-between` sans wrap. La carte a 32 px de padding et une largeur utile d’environ 294 px.

**Mesures.** Page : `scrollWidth 416` pour 390 (416 pour 360 et 320). Bouton : `x=166`, `right=416` ; bord droit de la carte : `374`. Le bouton dépasse donc de **42 px** et est coupé par le viewport.

**Impact.** L’action « Changer mon mot de passe » est visuellement cassée. Le bouton reste cliquable sur sa partie visible, mais l’écran paraît non fini, et le débordement crée un scroll horizontal sur toute la page.

**Correctif.**
```tsx
<div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
  <h3 className="...">…</h3>
  <Button className="w-full sm:w-auto">…</Button>
</div>
```

---

### 4.4 `Exporter PDF` invisible sur `/admin/users`

![Exports admin et libellés tronqués](./audit-ui-ux-mobile-2026-12/05-admin-users-390.png)

**Constat.** Les trois boutons d’export sont dans un `flex gap-2` sans wrap (`app/admin/users/page.tsx:374-384`). À 390 px, seuls CSV et Excel sont visibles ; le bouton PDF commence à `x=364` et sort à `right=511`.

**Mesures.** `Exporter PDF` : `x=364`, `right=511`, largeur 147 px. Le viewport s’arrête à 390. Aucun scroll horizontal n’est proposé (le parent clippe), donc l’action est **inatteignable**.

**Impact.** Fonctionnalité admin perdue sur téléphone, sans message. C’est le seul cas d’action totalement inaccessible trouvé.

**Correctif.** `flex flex-wrap`, et sur mobile un menu « Exporter » ou des boutons pleine largeur. Vérifier aussi que le bouton actif reste visible sans scroll.

---

### 4.5 Le dialogue mobile n’est ni borné ni défilable

**Constat.** Le primitif `DialogContent` (`components/ui/dialog.tsx:36-52`) utilise `w-full max-w-lg` sans marge mobile, sans `max-height` et sans `overflow-y-auto`. Plusieurs écrans l’utilisent sans surcharge : `app/(user)/internships/page.tsx:211` (`Postuler pour un stage`), `components/admin/users/UserCreateDialog.tsx:90`, `UserAssignDialog.tsx:68`.

**Mesures.** À 390 × 844, le dialogue stage : `x=0`, `w=390`, `h=598`, `overflowY: visible`. À 320 × 568, 598 px dépasse déjà la hauteur du viewport. Avec le clavier iOS/Android ouvert (−250 à −300 px), les champs du bas et les boutons passent sous le clavier, sans scroll interne.

**Impact.** Sur petit écran ou clavier ouvert, **on ne peut plus atteindre le bouton de validation**. Le problème est reproductible sur tout nouveau dialogue qui ne surcharge pas `max-h`.

**Correctif.** Aligner le primitif sur `AlertDialog`, qui fait déjà bien les choses (`components/ui/alert-dialog.tsx:39`) :
```tsx
"w-[calc(100%-2rem)] max-h-[calc(100dvh-2rem)] overflow-y-auto"
```
Et sur les formulaires : `grid-cols-1 sm:grid-cols-2` (voir 4.6).

---

### 4.6 Formulaire « mot de passe » désaligné sur mobile

**Constat.** Dans `/profile`, les champs « Nouveau mot de passe » et « Confirmer » sont dans `grid grid-cols-2 gap-4` (`app/(user)/profile/page.tsx:546`). À 390 px, chaque champ fait 138 px. Le label « Nouveau mot de passe » passe sur deux lignes, celui de « Confirmer » sur une seule : les deux inputs ne sont plus sur la même ligne.

**Impact.** Formulaire visuellement instable, difficile à scanner ; risque d’erreur de saisie. À 360 px, les labels se coupent encore plus.

**Correctif.** `grid-cols-1 sm:grid-cols-2` ; associer les labels (`htmlFor`/`id`) et ajouter `autoComplete="new-password"` (déjà signalé dans `docs/audit-formulaires-ui.md`).

---

### 4.7 Navigation admin mobile incomplète

![Tiroir admin](./audit-ui-ux-mobile-2026-12/10-admin-menu-390.png)

**Constat.** Le tiroir admin (`components/admin/AdminSidebar.tsx:214-239`) met la navigation dans une zone `overflow-y-auto`, puis le pied « Système » dans un `SidebarFooter max-h-[50%]` séparé. Dans l’écran initial, on voit `Attestations`, `Analytique`, puis directement `Système` : `Codes FSA`, `Réclamations`, `Demandes` et `Notifications` sont dans la partie défilante non visible.

**Impact.** Quatre destinations importantes semblent absentes. Le défilement interne n’a aucun indicateur, et le pied de menu occupe une grande partie de la hauteur. Sur un téléphone, l’admin doit deviner qu’il faut faire défiler *la bonne zone*.

**Correctif.** Un seul scroll pour tout le tiroir mobile, ou sections `Administration` repliables (`<details>` / accordéon) ; ne pas épingler le footer sur mobile.

---

### 4.8 Zoom iOS : champs à 14 px, select à 12 px

**Constat.** Le composant `Input` partagé est correct (`text-base md:text-sm`). Mais :
- le formulaire de contact force `text-sm` sur ses trois inputs et son textarea (`app/(public)/contact/page.tsx:277,296,317,364`) ;
- le select de contact est en `text-xs` (`:334`) ;
- `SelectTrigger` global est en `text-sm` (`components/ui/select.tsx:24`), donc **tous les selects Radix** de l’application sont à 14 px sur mobile.

**Mesures.** Contact : inputs `14px`, select `12px`, textarea `14px`. La charte (`Design.md`) demande 16 px sur mobile.

**Impact.** Sur iOS Safari, le focus ouvre un zoom automatique et décale la page ; l’utilisateur doit dézoomer après chaque champ. C’est l’un des points les plus visibles en conditions réelles.

**Correctif.** `text-base md:text-sm` sur `SelectTrigger`, sur les champs de contact et sur les textareas custom. Vérifier aussi les champs `date` natifs.

---

### 4.9 Contrastes insuffisants (WCAG AA)

**Constat.** Plusieurs textes fonctionnels passent sous 4,5:1. Les cas confirmés par axe et/ou calcul :

| Écran | Élément | Classe / couleur | Ratio mesuré |
|---|---|---|---:|
| Accueil | numéros d’étapes `01/02/03` | `text-brand-muted/60` | **2,56:1** |
| Vérificateur | pied « Ferme… / Données chiffrées » | `text-brand-muted/70` et `/60` | **3,12:1** et **2,56:1** |
| Profil | bouton « Demander la suppression » | `text-rose-700` (#ED1F3A) sur blanc | **4,32:1** |
| Signalement | « Service de vigilance » | `text-rose-700` (#ED1F3A) sur blanc | **4,32:1** |
| Admin notifications | liste « Conseil Admin » | `text-slate-400` sur navy | **3,74:1** |
| Admin réclamations | onglets inactifs | gris sur fond clair | échec axe |

**Impact.** Les utilisateurs malvoyants perdent des informations de confiance (numéros d’étape, mention de chiffrement) et des actions (suppression de compte). Un audit WCAG AA ne peut pas être validé en l’état.

**Correctif.** Supprimer les opacités sur du texte, utiliser `brand-muted` plein (6,0:1), `slate-500` ou plus sombre sur navy, et une variante `rose-800` pour les textes d’action.

---

## 5. Constats modérés

### 5.1 Header public : offset du menu et cibles

- **Offset faux de 5 px.** Le header public mesure **69 px** sur mobile (padding 24 + bouton 44 + bordure) et **77 px** à partir de `md` (padding 32 + 44 + bordure). Or `HEADER_OFFSET = "top-16 md:top-[4.5rem]"` (`components/PublicHeader.tsx:29`) vaut 64/72 px. Le panneau et son voile recouvrent donc le bas du header et son bouton. Correctif : `top-[69px]` / `md:top-[77px]`, ou calculer la hauteur avec une variable CSS.
- **Liens du menu à 40 px.** Les 4 liens principaux du sheet mesurent 40 px de haut (`px-4 py-3`, `PublicHeader.tsx:162`), sous le standard maison de 44 px. Les boutons Connexion/Inscription/Vérifier sont à 44 px.
- **Header `/inscription`** : à 360 px, « Retour au portail » passe sur 3 lignes et « Se connecter » sur 2 lignes. Le header reste lisible mais devient haut et déséquilibré. Masquer « Retour au portail » sur mobile (le logo fait déjà retour) ou le remplacer par une flèche 44 px.
- **Icône « Vérifier » seule** : sur mobile, le bouclier est le seul CTA visible dans le header. Le sens « vérifier un certificat » n’est pas évident sans ouvrir le menu. Un libellé court ou un tooltip visible au premier tap serait préférable.

### 5.2 Footer public : cibles de 16–20 px

Les liens de navigation font **20 px** de haut, les liens légaux **16 px** (`components/Footer.tsx:67,85,127`). Ce sont des liens autonomes dans des listes, pas des liens en ligne dans une phrase : le minimum WCAG 2.5.8 de 24 × 24 px s’applique, et le standard maison de 44 px est loin. Ajouter `py-2.5`/`min-h-11` sur chaque lien, ou au moins une zone cliquable de 24 px.

### 5.3 Densité verticale des pages publiques

- `/verifier` : `min-h-screen` + `justify-center` + `pt-24` (`app/(public)/verifier/page.tsx:144`). À 360 × 640, le `<h1>` commence à **190 px** et le champ à **317 px** : 30 % de l’écran est vide avant le titre.
- `/contact` : le formulaire commence à **960 px** à 360 px de large, soit **1,5 écran** sous le titre, après le hero, les coordonnées et la carte « Comment ça se passe ». Le lien « Écrire ma demande » mène bien à `#contact-form`, mais le formulaire devrait être plus haut ou l’ancre plus visible.
- `/demande-stage` : le formulaire est précédé de deux cartes d’information sur mobile ; le titre `text-5xl` occupe beaucoup de place. Mettre le formulaire en premier sur mobile, ou replier les informations.

### 5.4 Dashboard candidat

- **Stepper tronqué — CORRIGÉ le 2026-12-04.** `components/candidate/JourneyStepper.tsx` n'a plus de `overflow-x-auto` ni d'étapes `min-w-[7rem]` : les 5 étapes sont sur une seule rangée compacte et toujours visibles (numéro + libellé), avec une seule ligne de détail mobile. Aucune indication de scroll n'est nécessaire et la zone n'est plus une région scrollable non focusable.
- **En-tête de section qui casse.** `app/(user)/dashboard/page.tsx:83` : `flex items-center justify-between gap-3` sans wrap. « Toutes les épreuves » passe sur deux lignes à 390 px. Passer en `flex-col items-start sm:flex-row` ou raccourcir le libellé.
- **Titre dupliqué.** Le header candidat affiche déjà « Tableau de bord » ; la page répète un `<h1>Tableau de bord</h1>`. Sur mobile, cela consomme de la hauteur sans apporter d’information.
- **Bandeau de consentement** : très grand sur le dashboard (5 lignes + bouton pleine largeur). C’est un état first-run ; prévoir une version plus compacte ou un report après la première action.
- **Cloche de notifications** : 42 × 42 px mesurés (`components/NotificationBell.tsx:107`), 2 px sous le standard. Passer à `h-11 w-11`.

### 5.5 Écran Épreuves

- **Onglets 40 px** (`app/(user)/exams/page.tsx:215` : `h-10`). Sous le standard interne. Passer à `h-11`.
- **Structure `dl` invalide** : les `<dt>`/`<dd>` sont imbriqués dans un `<div>` intermédiaire à l’intérieur du `<dl>` (`components/CountdownTimer.tsx`, cartes d’épreuves). Axe remonte `definition-list` et `dlitem`. Utiliser des `<div>` neutres ou remonter les `<dt>/<dd>` d’un niveau.
- **Bandeau d’examen** : `min-h-screen` et header sticky non optimisé pour `dvh` ; le header prend ~140 px sur mobile quand le timer et le bouton « Soumettre » sont empilés. Acceptable, mais à surveiller avec le clavier.

### 5.6 Notifications candidat

- **Titre incohérent.** Le header du layout candidat affiche « Espace candidat » sur `/notifications` (`app/(user)/layout.tsx:312-316`), pas « Notifications ». Ajouter la route au mapping ou un titre de page dédié.
- **Filtres 36 px** : `size="sm"` (`app/(user)/notifications/page.tsx:208,216`). Passer en 44 px sur mobile.
- **Longueur** : la page est très vide en état « 0 notification » ; l’état vide est correct mais pourrait être plus compact.

### 5.7 Admin — cibles tactiles et vues cartes

Les vues cartes existent, mais beaucoup d’actions mobile utilisent encore `size="sm"` (36 px) ou `h-8` (32 px) :

| Écran | Exemples | Hauteur mesurée |
|---|---|---:|
| `/admin/exams` | toggle Grille/Liste, menu d’actions, `Gérer` | 36–40 px |
| `/admin/formations` | tabs, `Modifier`, suppression | 34–36 px |
| `/admin/internships` | filtres `Tous/En cours/...` | 36 px |
| `/admin/corrections` | filtres `En attente/...` | 36 px |
| `/admin/reclamations` | filtres | 40 px |
| `/admin/codes-fsa` | pagination, œil de révélation | 28–32 px |
| `/admin/users` | tabs, cases à cocher | 20–34 px |

Correctif transverse : dans les vues `< lg`, ne pas utiliser `size="sm"` ; ajouter `min-h-11` aux boutons icône ; agrandir les cases à cocher (ou les envelopper dans un label 44 px).

### 5.8 Admin — cartes de statistiques

- `/admin/dashboard` : grille `grid-cols-1` sous `md` (`app/admin/dashboard/page.tsx:177`) → 4 cartes empilées, le dashboard fait ~1 800 px de haut.
- `/admin/attestations` : `grid-cols-1 sm:grid-cols-3` (`app/admin/attestations/page.tsx:207`) → 6 cartes empilées sur mobile.
- `/admin/users` : `StatCard` tronque les titres (`truncate` dans `components/admin/StatCard.tsx:39`) → « Total appr… », « Compte… », « Non véri… ». À 2 colonnes, les libellés ne passent pas.

Correctif : 2 colonnes sur mobile avec `line-clamp-2` sur le titre, ou une seule colonne mais une carte plus compacte ; ne pas tronquer un libellé métier.

### 5.9 Admin — Analytique

![Graphique admin illisible](./audit-ui-ux-mobile-2026-12/06-admin-analytics-360.png)

- **Étiquettes de mois illisibles** : 12 labels dans 304 px, `text-xs truncate` (`app/admin/analytics/page.tsx:163`). À 360 px, on lit « janv.févr.marsavr. mai juin juil. aoûtsept.oct.nov.déc. ».
- **Tableau « 5 derniers apprenants »** : `overflow-x-auto` (`:198`), colonnes Date/Statut hors écran sans indication. Passer en cartes ou en liste à 2 lignes.
- **Cibles** : cartes de stats empilées, comme ci-dessus.

### 5.10 Admin — Codes FSA

- **Tableaux non adaptés** : `min-w-[48rem]` (768 px) pour le suivi des comptes (`app/admin/codes-fsa/page.tsx:58`) et `min-w-[40rem]` pour le journal (`:242`). Sur 390 px, il faut faire défiler horizontalement pour lire une ligne et atteindre l’action.
- **Pagination 32 px et sans nom accessible** : boutons `h-8 px-2` avec seulement `ChevronLeft/Right` (`:35`) ; axe remonte `button-name`.
- **Barre d’actions** : 7 boutons empilés, dont les actions ciblées désactivées ; sur mobile, cela prend ~400 px avant les indicateurs. Regrouper dans un menu « Actions ».

### 5.11 Admin — Paramètres

- **7 champs sans label associé** : `app/admin/settings/page.tsx:230-322` (dénomination, email support, logo, nom du responsable, titre, signature, objectifs). Axe remonte `label` en critique.
- **Note de bas de carte peu contrastée** : dans « Objectifs mensuels », le texte d’aide est en gris sombre sur navy, quasi illisible sur mobile.
- **Longueur** : la carte « Objectifs mensuels » répète trois grands chiffres sur ~600 px ; envisager une grille 3 colonnes compacte.

### 5.12 Accessibilité transverse

| Problème | Preuve | Correctif |
|---|---|---|
| `definition-list` / `dlitem` | axe, `/exams` | structure `dl` correcte |
| `scrollable-region-focusable` | axe, tableau analytics (stepper dashboard corrigé le 2026-12-04 : plus de scroll) | `tabIndex={0}` + nom accessible, ou éviter le scroll |
| `button-name` | axe, pager Codes FSA | `aria-label="Page précédente/suivante"` |
| `label` | axe, settings admin | `htmlFor`/`id` sur les 7 champs |
| `target-size` | axe, lien de suppression du profil | ne pas imbriquer `<Button>` dans `<Link>` ; cible 44 px |
| Contraste | 6 pages | voir 4.9 |

> Les `button-name` remontés sur les combobox Radix (attestations, internships, submissions) sont à vérifier manuellement : Playwright calcule bien un nom (« Tous les statuts »). Le vrai correctif reste d’ajouter un `aria-label` explicite (« Filtrer par statut », « Filtrer par type »).

### 5.13 Cohérence avec `Design.md`

La charte est claire, mais deux écrans s’en éloignent fortement :

- `app/(user)/attestations/page.tsx` : `rounded-[1.5rem]`, `rounded-3xl`, `rounded-[2rem]`, `rounded-[2.5rem]`, `shadow-xl shadow-slate-200/50`, `bg-gradient-to-br`, `font-black`, `uppercase tracking-widest` (lignes 203, 237, 327, 487, 491-513, 538). La charte limite à `rounded-2xl`, `shadow-sm/md`, pas de dégradé, pas de capitales ni d’interlettrage.
- `app/(user)/exams/[id]/_components/ExamInstructions.tsx` : « ⚠Important » (emoji interdit), « DÉMARRER MON EXAMEN » en capitales (ligne 162), `font-black`, ombre colorée `shadow-red-200`.
- `app/(public)/faq/page.tsx` : `font-[900]`, `bg-clip-text`, accents ambre très éloignés du rouge de marque, cartes `p-8` sur mobile.

Ces écarts ne bloquent pas l’usage, mais ils donnent une impression de « plusieurs produits » et rendent les tests visuels instables.

### 5.14 PWA et installation mobile

- `app/manifest.ts` référence `/icon-192.png` et `/icon-512.png` : **les deux renvoient 404** (vérifié sur le serveur local). Chrome peut refuser ou dégrader l’installation.
- `theme_color: "#1d4ed8"` (bleu) alors que le thème du site est `#d2100f` (rouge).
- `start_url: "/dashboard"` est une page privée : un utilisateur non connecté qui installe l’app arrive sur `/auth`, pas sur une page d’accueil.
- `app/layout.tsx:49-67` désinscrit **tous** les service workers à chaque chargement ; le service worker de push (`public/sw.js`) ne peut donc pas fonctionner durablement.

Décider clairement : soit on assume le PWA (icônes réelles, `start_url` public, SW conservé), soit on retire le manifest pour ne pas promettre une expérience qui n’existe pas.

---

## 6. Constats mineurs

1. **Placeholders trop longs** : tronqués sur `/verifier` (« Ex: FSA-2026-M01-OC… »), `/attestations`, `/internships`, `/admin/users`, `/admin/contacts`, `/admin/submissions`. Utiliser des exemples plus courts ou `aria-describedby` pour le format complet.
2. **Titres dupliqués** : header « Tableau de bord » + `<h1>` « Tableau de bord » ; header « Mes résultats » + `<h1>` « Mes résultats ». Un seul niveau de titre suffit.
3. **Header admin** : un séparateur vertical reste visible alors que le breadcrumb est masqué sur mobile (`app/admin/layout.tsx`). Le masquer aussi (`hidden sm:block`).
4. **Titres d’onglet génériques** : les pages candidat autres que l’inscription gardent le titre racine « FSA - Plateforme d’Attestations ». Utiliser `metadata` par route.
5. **Classe morte** : `bg-grid-slate-100` dans `app/(public)/layout.tsx:46` n’est définie nulle part ; l’effet de grille ne s’affiche pas.
6. **`min-h-screen`** sur les pages publiques au lieu de `min-h-dvh` préconisé par la charte ; sur iOS, la barre d’URL peut créer un blanc en bas.
7. **État de chargement du dashboard** : simple spinner + grand vide, alors que `/exams` et `/attestations` ont des squelettes. Ajouter un skeleton pour éviter le saut de mise en page.
8. **FAQ** : 9 réponses toutes dépliées, cartes `p-8` sur mobile → page très longue. Un accordéon ou une recherche seraient plus adaptés.
9. **Cases à cocher admin** : 16–20 px, sans label cliquable autour dans les cartes utilisateurs ; agrandir la zone.
10. **`StatCard`** tronque les libellés ; `line-clamp-2` plutôt que `truncate`.
11. **Bouton « Vérifier » du header** : icône seule, sans texte visible ; ajouter un libellé court sur mobile ou un `title`.
12. **`Demander la suppression`** : `<Link>` contenant un `<Button>` (HTML interactif imbriqué) ; utiliser un seul élément ou `Button asChild`.

---

## 7. Matrice écran par écran

| Écran | Responsive | Cibles / lisibilité | A11y / états | Verdict |
|---|---|---|---|---|
| `/` Accueil | OK | Numéros d’étape à 2,56:1 ; footer 16–20 px | Lien d’évitement | **À corriger** (contraste/footer) |
| `/formations` | OK | Chips en scroll horizontal sans indicateur | Recherche labellisée | OK |
| `/formations/[slug]` | OK | — | — | OK |
| `/examens` | OK | Cartes lisibles | — | OK |
| `/demande-stage` | OK | Formulaire après 2 cartes | Inputs 16 px, labels corrects | **À surveiller** (densité) |
| `/contact` | OK | Inputs 14 px, select 12 px | Erreurs inline, labels OK | **À corriger** (zoom iOS) |
| `/faq` | OK | Cartes très longues, `font-[900]` | — | **À surveiller** (design) |
| `/verifier` | OK | Grand vide en haut, footer 2,56:1 | `role=alert`, focus | **À corriger** |
| `/verifier-qr` | OK | — | — | OK |
| `/auth` | OK | 3 modes, cibles 44 | Labels/autoComplete | OK |
| `/inscription` | Header 3 lignes à 360 | Checkbox 16 px (label large) | Étapes, erreurs | **À corriger** (header) |
| `/signalement` | OK | « Service de vigilance » 3,95:1 | Labels natifs | **À corriger** (contraste) |
| `/dashboard` | OK | Stepper tronqué, action de section sur 2 lignes | Scroll non focusable | **À corriger** |
| `/exams` | OK | Onglets 40 px | `dl` invalide | **À corriger** |
| `/exams/[id]` | OK | Header sticky haut, QCM corrects | Timer, annonces, autosave | OK |
| `/results` | OK | — | — | OK |
| `/attestations` | **Cassé** | Onglets superposés | Combobox à nommer | **Majeur** |
| `/attestations/[id]` | OK | Aperçu document responsive | Téléchargement | OK |
| `/internships` | **Déborde** | Filtre + bouton hors écran | Dialogue non scrollable | **Majeur** |
| `/profile` | **Déborde** | Bouton sécurité hors carte | Switch 28 px, labels manquants | **Majeur** |
| `/notifications` | OK | Filtres 36 px | Titre « Espace candidat » | **À corriger** |
| `/admin/dashboard` | OK | 4 stats empilées | — | **À surveiller** |
| `/admin/users` | OK | PDF invisible, labels tronqués | Tabs 34 px, checkbox 20 px | **Majeur** |
| `/admin/attestations` | OK | 6 stats empilées | — | **À surveiller** |
| `/admin/exams` | OK | Actions 36–40 px | — | **À corriger** |
| `/admin/formations` | OK | Actions 36 px | — | **À corriger** |
| `/admin/internships` | OK | Filtres 36 px | — | **À corriger** |
| `/admin/corrections` | OK | Filtres 36 px, « Toutes » coupé | — | **À corriger** |
| `/admin/reclamations` | OK | Filtres 40 px | Contraste | **À corriger** |
| `/admin/contacts` | OK | Placeholder tronqué | — | OK |
| `/admin/submissions` | OK | Placeholder tronqué | — | OK |
| `/admin/notifications` | OK | Checkbox 18 px | Contraste note | **À corriger** |
| `/admin/analytics` | OK | Mois illisibles, tableau coupé | Table scroll non focusable | **À corriger** |
| `/admin/settings` | OK | Inputs, note peu contrastée | 7 labels manquants | **Majeur** |
| `/admin/codes-fsa` | Tableaux 768 px | Pager 32 px sans nom | Table non adaptée | **À corriger** |
| `/admin/profile` | OK | — | — | OK |

---

## 8. Plan d’action recommandé

### Sprint 0 — Correctifs de mise en page (≈ 1 jour)

1. `TabsList` mobile : `h-auto`, pas de chevauchement.
2. `/internships` : filtre et bouton en colonne, `flex-wrap`.
3. `/profile` : en-tête sécurité en colonne, formulaire mot de passe en 1 colonne.
4. `/admin/users` : exports en `flex-wrap`, PDF visible.
5. `Dialog` : marges + `max-h` + `overflow-y-auto` au niveau du primitif.
6. Header public : offset 69/77 px.
7. `/inscription` : masquer « Retour au portail » sur mobile.
8. Cloche de notifications : 44 × 44.

**Critère de sortie** : les 3 overflows mesurés disparaissent (`scrollWidth === innerWidth`), les onglets ne se chevauchent plus, le PDF est visible, le dialogue tient à 320 × 568 avec clavier simulé.

### Sprint 1 — Tactile, formulaires, contraste (≈ 2 jours)

1. Remplacer `size="sm"` par `min-h-11` sur toutes les vues `< lg` (admin, onglets examens, filtres notifications).
2. `SelectTrigger` et champs contact en `text-base md:text-sm`.
3. Corriger les 6 contrastes listés en 4.9.
4. Footer public : liens à 24 px minimum (idéalement 44).
5. Menu public : liens à 44 px.
6. Labels des champs admin settings + profil.
7. `dl` des cartes d’examen et `tabIndex` du stepper.

**Critère de sortie** : axe-core ne remonte plus de `serious`/`critical` sur les parcours public + candidat ; les 10 cibles les plus utilisées font ≥ 44 px.

### Sprint 2 — Admin et finitions (≈ 3–4 jours)

1. Tiroir admin : un seul scroll, sections repliables ; 4 destinations visibles.
2. Filtres admin repliés derrière un bouton « Filtrer » sur mobile.
3. Stats admin en 2 colonnes, titres non tronqués.
4. Analytique : labels de mois lisibles (rotation, tous les 2 mois, ou scroll horizontal) ; tableau en cartes.
5. Codes FSA : table en cartes ou scroll avec affordance ; pager 44 px nommé.
6. PWA : icônes réelles, `theme_color` rouge, `start_url`, décision sur le SW.
7. Nettoyage design system : `attestations`, `ExamInstructions`, `FAQ`.

### Sprint 3 — Garde-fous (≈ 1 jour)

1. Ajouter un projet Playwright mobile `390×844` + `360×640`.
2. Assertions de non-débordement sur chaque route.
3. Test d’ouverture des dialogues (stage, création utilisateur) à `320×568` et avec clavier.
4. Test axe sur les pages publiques et candidat.
5. Snapshots visuels des 6 écrans critiques.

---

## 9. Tests à ajouter (exemples)

```ts
// e2e/mobile-layout.e2e.ts
import { expect, test } from "@playwright/test";

test.use({ viewport: { width: 390, height: 844 } });

for (const path of ["/dashboard", "/exams", "/attestations", "/internships", "/profile"]) {
  test(`pas de débordement horizontal — ${path}`, async ({ page }) => {
    await page.goto(path);
    const { scrollWidth, innerWidth } = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(scrollWidth).toBeLessThanOrEqual(innerWidth);
  });
}
```

```ts
// e2e/mobile-dialogs.e2e.ts
test.use({ viewport: { width: 320, height: 568 } });

test("le dialogue stage reste atteignable", async ({ page }) => {
  await page.goto("/internships");
  await page.getByRole("button", { name: "Nouvelle demande" }).click();
  const dialog = page.getByRole("dialog");
  const box = await dialog.boundingBox();
  expect(box!.height).toBeLessThanOrEqual(568 - 16);
  await expect(dialog.getByRole("button", { name: /Envoyer|Soumettre|Postuler/ })).toBeVisible();
});
```

```ts
// e2e/mobile-a11y.e2e.ts — avec @axe-core/playwright
import AxeBuilder from "@axe-core/playwright";

const results = await new AxeBuilder({ page })
  .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
  .analyze();
expect(results.violations.filter(v => ["serious", "critical"].includes(v.impact!))).toEqual([]);
```

---

## 10. Annexe — Mesures et reproductibilité

### Viewports

| Viewport | Usage |
|---|---|
| 390 × 844 | iPhone 12/13/14 (référence principale) |
| 360 × 640 | Android compact / petit écran |
| 320 × 568 | iPhone SE 1ʳᵉ génération (spot-check) |

### Débordements

| Page | 390 | 360 | 320 | Cause |
|---|---:|---:|---:|---|
| `/internships` | 394 | 394 | 394 | bouton `Nouvelle demande` |
| `/profile` | 416 | 416 | 416 | bouton `Changer mon mot de passe` |
| `/admin/users` | 390 | 360 | 320 | pas de scroll, mais PDF hors écran |

### Onglets `/attestations`

| Élément | y | Hauteur |
|---|---:|---:|
| `TabsList` | 72 | **44** |
| Trigger 1 | 78 | 44 |
| Trigger 2 | 122 | 44 |
| Trigger 3 | 166 | 44 |

### Dialogues

| Dialogue | Viewport | x | Largeur | Hauteur | Overflow |
|---|---|---:|---:|---:|---|
| Stage | 390 × 844 | 0 | 390 | 598 | `visible` |
| Stage | 360 × 640 | 0 | 360 | 598 | `visible` |
| Création utilisateur | 390 × 844 | 0 | 390 | 675 | `visible` |
| Création utilisateur | 360 × 640 | 0 | 360 | 532 | `visible` |

### Cibles tactiles < 44 px (échantillon)

Occurrences brutes du détecteur, doublons `lien + bouton` inclus.

| Écran | Nombre | Exemples |
|---|---:|---|
| Public (footer) | 17–20 | liens 16–20 px, logo 36 px |
| Candidat | 2–4 | cloche 42 px, onglets examen 40 px, switch 28 px |
| Admin users | 6 | tabs 34 px, checkbox 20 px |
| Admin exams | 16 | menus 40 px, `Gérer` 36 px |
| Admin formations | 34 | actions 36 px |
| Admin codes FSA | 1+ | pager 32 px (non nommé) |

### Outils

- Next.js `16.4.6`, Chromium `159.0.8154.6` (Playwright `1.65.1`), axe-core `4.10.2`.
- Base E2E locale seedée (`attestation_fsa_e2e`, port 5434). Aucune donnée de production.
- Les indicateurs de développement Next.js ont été masqués dans les captures ; aucun secret ni donnée réelle n’apparaît.

### Limites

- Audit réalisé sur `next dev`, pas sur un build de production : les performances réelles (LCP, CLS, bundles) ne sont pas mesurées.
- Pas de test sur appareil physique (encoche, clavier iOS/Android réel, lecteur d’écran VoiceOver/TalkBack).
- Le mode sombre n’a pas été audité.
- Les parcours nécessitant des données non présentes dans le seed (attestation PDF scellée, QR, codes FSA avec lignes) ont été vérifiés par le code, pas par un parcours complet.
- Les signalements axe sur les combobox Radix sont à confirmer manuellement ; le nom accessible calculé par Playwright est présent.
- Node 22.23.2 a été utilisé localement alors que `package.json` demande Node ≥ 24 ; sans impact constaté sur le rendu, mais à aligner pour les tests CI.

---

## 11. Captures

| Fichier | Ce que montre |
|---|---|
| `01-entete-inscription-360.png` | Header `/inscription` qui passe sur 3 lignes |
| `02-onglets-attestations-390.png` | Onglets superposés avec les statistiques |
| `03-filtre-internships-390.png` | Bouton `Nouvelle demande` hors écran |
| `04-profil-securite-390.png` | Bouton mot de passe hors carte |
| `05-admin-users-390.png` | PDF hors écran + libellés tronqués |
| `06-admin-analytics-360.png` | Mois illisibles |
| `07-verifier-360.png` | Vide en haut + placeholder tronqué |
| `08-dialogue-stage-390.png` | Dialogue plein écran |
| `09-menu-public-390.png` | Menu mobile public |
| `10-admin-menu-390.png` | Menu admin avec destinations hors écran |

---

**Conclusion.** Le produit n’est pas « mobile-friendly » par accident : une partie du travail est déjà solide. Les corrections les plus rentables sont peu nombreuses et localisées (un primitif de dialogue, trois écrans, une passe de cibles tactiles, une passe de contrastes). Une fois ces points fermés, l’expérience mobile passerait d’un socle prometteur à une base fiable pour les candidats comme pour l’équipe administrative.
