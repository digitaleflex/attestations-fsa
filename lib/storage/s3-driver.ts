// lib/storage/s3-driver.ts
// Driver S3-compatible : Cloudflare R2, AWS S3, MinIO, Scaleway…
// Utilise @aws-sdk/client-s3 via import dynamique : le SDK n'est chargé que
// lorsque ce driver est effectivement sélectionné (le dev local reste léger).

import type { S3Client } from "@aws-sdk/client-s3";
import { StorageConfigError, assertSafeKey, type SignedUrlOptions, type StorageDriver } from "./types";

export interface S3StorageDriverOptions {
  bucket: string;
  region: string;
  endpoint?: string;
  accessKeyId?: string;
  secretAccessKey?: string;
  /** Requis par MinIO / certains S3-compatibles (bucket dans le path). */
  forcePathStyle?: boolean;
  /**
   * Si défini, `getSignedUrl` peut retourner `<publicBaseUrl>/<key>` pour les
   * seuls objets marqués publics (bucket privé par défaut). Jamais pour un
   * CV, une image ou un PDF nominatif.
   */
  publicBaseUrl?: string;
  /** Durée de vie des URL signées. Défaut : 60 s, plafond 300 s. */
  signedUrlTtlSeconds?: number;
}

const DEFAULT_SIGNED_URL_TTL_SECONDS = 60;
const MAX_SIGNED_URL_TTL_SECONDS = 300;

export class S3StorageDriver implements StorageDriver {
  private readonly options: S3StorageDriverOptions;
  private clientPromise: Promise<S3Client> | null = null;

  constructor(options: S3StorageDriverOptions) {
    if (!options.bucket) throw new StorageConfigError("S3_BUCKET est requis pour le driver S3");
    this.options = options;
  }

  private getClient(): Promise<S3Client> {
    if (!this.clientPromise) {
      this.clientPromise = import("@aws-sdk/client-s3").then(
        ({ S3Client }) =>
          new S3Client({
            region: this.options.region,
            endpoint: this.options.endpoint,
            forcePathStyle: this.options.forcePathStyle,
            credentials:
              this.options.accessKeyId && this.options.secretAccessKey
                ? {
                    accessKeyId: this.options.accessKeyId,
                    secretAccessKey: this.options.secretAccessKey,
                  }
                : undefined,
          })
      );
    }
    return this.clientPromise;
  }

  async put(key: string, body: Buffer, contentType: string): Promise<void> {
    const { PutObjectCommand } = await import("@aws-sdk/client-s3");
    const client = await this.getClient();
    await client.send(
      new PutObjectCommand({
        Bucket: this.options.bucket,
        Key: assertSafeKey(key),
        Body: body,
        ContentType: contentType,
        // #153 — Chiffrement au repos demande explicitement (SSE-S3, clés
        // gérées par le fournisseur).
        //
        // Pourquoi ici et pas dans l'application : les lectures passent par des
        // URL SIGNÉES, donc le client récupère les octets DIRECTEMENT du
        // object store. Un chiffrement applicatif lui servirait du chiffré
        // au lieu du PDF — il faudrait router les lectures par l'application
        // (perte des URL signées, coût CPU, complexification). Cloudflare R2
        // chiffre ses objets au repos, mais le demander explicitement rend la
        // garantie visible dans le code et la protège si le backend change
        // (un MinIO ou un S3 mal configuré ne chiffreraient rien).
        ServerSideEncryption: "AES256",
      })
    );
  }

  async getSignedUrl(
    key: string,
    expiresInSeconds?: number,
    options?: SignedUrlOptions
  ): Promise<string> {
    const safeKey = assertSafeKey(key);
    if (this.options.publicBaseUrl && options?.allowPublicBaseUrl === true) {
      const base = this.options.publicBaseUrl.replace(/\/+$/, "");
      return `${base}/${safeKey}`;
    }
    const { GetObjectCommand } = await import("@aws-sdk/client-s3");
    const { getSignedUrl } = await import("@aws-sdk/s3-request-presigner");
    const client = await this.getClient();
    const ttl = this.resolveTtl(expiresInSeconds);
    return getSignedUrl(
      client,
      new GetObjectCommand({ Bucket: this.options.bucket, Key: safeKey }),
      { expiresIn: ttl }
    );
  }

  /** Bornage défensif : jamais d'URL signée longue durée sur un bucket privé. */
  private resolveTtl(expiresInSeconds?: number): number {
    const requested = expiresInSeconds ?? this.options.signedUrlTtlSeconds;
    if (requested == null || !Number.isFinite(requested) || requested <= 0) {
      return DEFAULT_SIGNED_URL_TTL_SECONDS;
    }
    return Math.min(Math.floor(requested), MAX_SIGNED_URL_TTL_SECONDS);
  }

  async delete(key: string): Promise<void> {
    const { DeleteObjectCommand } = await import("@aws-sdk/client-s3");
    const client = await this.getClient();
    await client.send(
      new DeleteObjectCommand({ Bucket: this.options.bucket, Key: assertSafeKey(key) })
    );
  }

  async exists(key: string): Promise<boolean> {
    const { HeadObjectCommand } = await import("@aws-sdk/client-s3");
    const client = await this.getClient();
    try {
      await client.send(
        new HeadObjectCommand({ Bucket: this.options.bucket, Key: assertSafeKey(key) })
      );
      return true;
    } catch (error) {
      const status = (error as { $metadata?: { httpStatusCode?: number } }).$metadata
        ?.httpStatusCode;
      if (status === 404) return false;
      throw error;
    }
  }

  async get(key: string): Promise<Buffer> {
    const { GetObjectCommand } = await import("@aws-sdk/client-s3");
    const client = await this.getClient();
    const response = await client.send(
      new GetObjectCommand({ Bucket: this.options.bucket, Key: assertSafeKey(key) })
    );
    // Body : Readable stream (Node) — collecté en mémoire. Les pièces
    // jointes administratives sont plafonnées à 5 Mo en amont.
    const chunks: Uint8Array[] = [];
    const body = response.Body as unknown as AsyncIterable<Uint8Array> | undefined;
    if (!body) throw new Error(`Objet vide ou illisible: "${key}"`);
    for await (const chunk of body) chunks.push(chunk);
    return Buffer.concat(chunks);
  }
}
