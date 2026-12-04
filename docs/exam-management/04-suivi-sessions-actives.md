# #477 — Suivi des sessions actives et des brouillons

## Besoin retenu

La supervision affiche, pour chaque session : **catégorie**, **progression par
partie (compteurs uniquement)**, **date de dernière synchronisation** et, si le
brouillon n'est pas synchronisé ou est trop ancien (> 2 min), un avertissement
« Les réponses non synchronisées peuvent ne pas être visibles. » Le contenu des
réponses n'est consultable que dans le détail et uniquement par les admins
autorisés.

| Catégorie        | Signification                                                    |
| ---------------- | ---------------------------------------------------------------- |
| `DRAFT`          | Session ouverte **avec** un brouillon Redis synchronisé (réponses) |
| `IN_PROGRESS`    | Session ouverte, **aucun** brouillon synchronisé                  |
| `PENDING_REVIEW` | Copie officiellement soumise, en attente de correction            |
| `GRADED`         | Copie corrigée (`GRADED` ou `COMPLETED`)                          |
| `EXPIRED`        | `EXPIRED` ou échéance `expiresAt` dépassée                         |
| `ABANDONED`      | Session archivée/abandonnée                                       |

Une session `DRAFT` reste une session **en cours** : le libellé et la route de
détail signalent explicitement que ce n'est pas une soumission.

## Interface de lecture du brouillon (intégration #479 / #474-#480)

Toute la lecture Redis admin passe par `lib/admin/live-sessions.ts` :

```ts
readDraftSync(examId, userId, session, now?)      // métadonnées seulement (liste)
readAdminDraftView(examId, userId, session, now?) // réponses de la dernière version synchronisée (détail)
```

- Les identifiants sont **toujours résolus depuis la ligne `ExamSession`** lue
  en base. Aucun `userId` arbitraire n'est accepté depuis la query string.
- La clé Redis `exam:draft:<examId>:<userId>` et son TTL restent encapsulés dans
  `lib/exam-draft.ts` (`saveDraft`/`loadDraft`/`deleteDraft`) : ils ne sont ni
  exposés dans une réponse, ni journalisés.
- `loadDraft` valide le contenu et le TTL : brouillon expiré, invalide ou trop
  volumineux ⇒ `synced: false` et avertissement. Redis indisponible ⇒
  `reason: "REDIS_UNAVAILABLE"`, la liste continue à fonctionner en mode dégradé.
- `readAdminDraftView` refuse toute session soumise/expirée/archivée
  (`SESSION_LOCKED`) même si une clé Redis résiduelle subsiste après la
  soumission. Le détail revérifie le statut en base après la lecture Redis pour
  couvrir une soumission simultanée.
- Les réponses renvoyées sont `Record<string, string>` (clés = IDs de questions
  ou `part2`/`part3`). Aucune note, barème, `isCorrect`, `modelAnswer`,
  `gradingNotes` ni observation n'est sélectionné ou renvoyé par ces routes.

## Routes et UI

- `GET /api/admin/sessions` — pagination (`page`, `pageSize` ≤ 50), filtres
  `examId`, `formationId`, `candidateId`, `candidate` (recherche libre) et
  `status`. Réponse : `sessions`, `stats`, `pagination`. `Cache-Control: no-store`.
- `GET /api/admin/sessions/[id]` — détail et lecture du brouillon sous réserve
  de la politique. `Cache-Control: no-store`.
- UI : `/admin/sessions` (liste filtrable et paginée) et
  `/admin/sessions/[id]` (détail, warnings, réponses synchronisées). Lien
  « Sessions actives » dans la barre latérale admin.

Pour les filtres `DRAFT` / `IN_PROGRESS`, la catégorie dépend de Redis : la route
analyse un ballon borné de 500 sessions actives, puis pagine en mémoire. La
pagination est exacte pour les autres filtres.

## Politique d'accès

- `getAdminUser(request)` (rôle `admin` ou ID dans `ADMIN_USER_IDS`, session
  valide, compte non bloqué) est exigé sur les deux routes ; un candidat reçoit
  401.
- `canAdminViewLiveDrafts(admin)` autorise la lecture du **contenu** du
  brouillon aux seuls admins. Si `ADMIN_LIVE_DRAFT_VIEWER_IDS` est défini
  (liste d'IDs séparés par des virgules), seuls ces admins peuvent lire les
  réponses ; les autres voient la liste et les métadonnées mais reçoivent 403
  sur le contenu du brouillon.
- Chaque consultation est journalisée via `createAuditLog` :
  `ADMIN_LIVE_SESSIONS_VIEWED` (liste) et `ADMIN_LIVE_DRAFT_VIEWED` (détail,
  y compris les refus). Le journal contient des métadonnées (IDs, catégorie,
  horodatage, motif) — **jamais** les réponses ni les données de correction.
