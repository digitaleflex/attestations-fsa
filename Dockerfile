FROM node:24-alpine AS deps

# libc6-compat : compat glibc ; openssl : requis par le moteur Prisma
RUN apk add --no-cache libc6-compat openssl

WORKDIR /app

COPY package.json pnpm-lock.yaml ./
COPY prisma ./prisma/

RUN corepack enable && corepack prepare pnpm@9.15.4 --activate && \
    pnpm install --frozen-lockfile

FROM node:24-alpine AS builder

RUN apk add --no-cache libc6-compat openssl
RUN corepack enable && corepack prepare pnpm@9.15.4 --activate

WORKDIR /app

# NEXT_PUBLIC_* bakées au build — passées via compose.prod.yml build.args
ARG NEXT_PUBLIC_APP_URL
ARG NEXT_PUBLIC_PUSHER_KEY
ARG NEXT_PUBLIC_PUSHER_CLUSTER
ARG NEXT_PUBLIC_VAPID_PUBLIC_KEY
ENV NEXT_PUBLIC_APP_URL=$NEXT_PUBLIC_APP_URL
ENV NEXT_PUBLIC_PUSHER_KEY=$NEXT_PUBLIC_PUSHER_KEY
ENV NEXT_PUBLIC_PUSHER_CLUSTER=$NEXT_PUBLIC_PUSHER_CLUSTER
ENV NEXT_PUBLIC_VAPID_PUBLIC_KEY=$NEXT_PUBLIC_VAPID_PUBLIC_KEY

COPY --from=deps /app/node_modules ./node_modules
COPY --from=deps /app/prisma ./prisma
COPY . .

ENV NEXT_TELEMETRY_DISABLED=1
ENV NODE_ENV=production

# Secrets factices pour le build uniquement (les vraies valeurs sont
# injectées au runtime via environment:). Nécessaire car `next build`
# évalue les routes (lib/auth.ts lève une erreur sans secret en prod).
ENV BETTER_AUTH_SECRET=dummy-build-only-secret-do-not-use
ENV DATABASE_URL=postgresql://build:dummy@localhost:5432/build?sslmode=disable

# `pnpm build` exécute déjà `prisma generate` (cf. package.json)
RUN pnpm build

# Le générateur PDF canonique est chargé À L'EXÉCUTION par
# `ATTESTATION_PDF_GENERATOR_MODULE` via `import()` + `webpackIgnore` : Next ne
# le trace donc PAS dans `.next/standalone`, et pnpm ne expose pas ses
# dépendances à la racine de node_modules. On matérialise ici un arbre
# déréférencé (qrcode + ses seules dépendances runtime ; yargs ne sert qu'au
# CLI) que le runner pourra copier sans réinstaller ni réseau.
RUN set -eux; \
    qr_dir="$(find node_modules/.pnpm -maxdepth 1 -type d -name 'qrcode@*' | head -n 1)"; \
    test -n "$qr_dir"; \
    mkdir -p /app/pdf-runtime/node_modules; \
    for dep in qrcode dijkstrajs pngjs; do \
      src="$qr_dir/node_modules/$dep"; \
      test -e "$src"; \
      cp -aL "$src" "/app/pdf-runtime/node_modules/$dep"; \
    done; \
    ls -la /app/pdf-runtime/node_modules

# pnpm (node-linker isolé) génère le client Prisma sous
# node_modules/.pnpm/@prisma+client@.../node_modules/.prisma, PAS à la racine.
# On matérialise un arbre déréférencé (client + .prisma frères) pour le runner.
RUN set -eux; \
    real="$(readlink -f node_modules/@prisma/client)"; \
    mkdir -p /app/prisma-runtime; \
    cp -a "$real" /app/prisma-runtime/client; \
    engine="$(find node_modules/.pnpm -maxdepth 5 -type d -name '.prisma' | head -n 1)"; \
    test -n "$engine"; \
    cp -a "$engine" /app/prisma-runtime/engine; \
    ls -la /app/prisma-runtime /app/prisma-runtime/engine

FROM node:24-alpine AS runner

WORKDIR /app

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1

# openssl requis au runtime par le moteur Prisma (query engine)
RUN apk add --no-cache openssl

RUN addgroup --system --gid 1001 nodejs && \
    adduser --system --uid 1001 nextjs

COPY --from=builder /app/.next/standalone ./
COPY --from=builder /app/.next/static ./.next/static
COPY --from=builder /app/public ./public
# Police Unicode du relevé de notes (noms béninois : ɛ, ɔ, ẹ …).
COPY --from=builder /app/assets ./assets
COPY --from=builder /app/prisma ./prisma
COPY --from=builder /app/prisma-runtime/client ./node_modules/@prisma/client
COPY --from=builder /app/prisma-runtime/engine ./node_modules/.prisma
COPY --from=builder /app/node_modules/pg ./node_modules/pg

# Générateur PDF + dépendances runtime (voir l'étape builder ci-dessus).
# Sans ces copies, ATTESTATION_PDF_GENERATOR_MODULE pointe vers un fichier
# absent et l'émission/le téléchargement échouent en 503/409.
COPY --from=builder /app/lib/attestations/pdf-generator ./lib/attestations/pdf-generator
COPY --from=builder /app/pdf-runtime/node_modules/qrcode ./node_modules/qrcode
COPY --from=builder /app/pdf-runtime/node_modules/dijkstrajs ./node_modules/dijkstrajs
COPY --from=builder /app/pdf-runtime/node_modules/pngjs ./node_modules/pngjs

# Cache ISR/Next inscriptible par l'utilisateur non-root (sinon EACCES sur /app/.next/cache)
RUN mkdir -p /app/.next/cache && chown -R nextjs:nodejs /app/.next

# Répertoires d'upload : CV/images (public) et scans d'examen (private).
# Créés DANS l'image et cédés à l'utilisateur applicatif, pour deux raisons :
#   1. `public/` est copié en root et `private/` n'existe pas du tout dans
#      l'image : sans cela, le `mkdir` fait par l'app en uid 1001 lève EACCES
#      et l'upload échoue (le fichier n'est jamais écrit).
#   2. Un volume NOMMÉ monté sur un dossier existant hérite de son contenu ET
#      de sa propriété au premier montage : l'écriture reste donc possible.
# Les volumes sont déclarés dans compose.prod.yml (fsa-uploads-public/private).
RUN mkdir -p /app/public/uploads /app/private/uploads/scans \
    && chown -R nextjs:nodejs /app/public/uploads /app/private/uploads

USER nextjs

EXPOSE 3000

ENV PORT=3000
ENV HOSTNAME=0.0.0.0

CMD ["node", "server.js"]
