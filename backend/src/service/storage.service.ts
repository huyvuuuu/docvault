import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { DeleteObjectCommand, GetObjectCommand, HeadObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";

export type StoredObject = { stream: Readable; size?: number };

export class StorageNotFoundError extends Error {
  constructor(key: string) { super(`Stored file not found: ${key}`); }
}

// Where the bytes of uploaded files live. The database only keeps the key.
export interface FileStorage {
  /** Copies a file from disk into storage under `key`. */
  putFile(key: string, filePath: string, contentType?: string): Promise<void>;
  getBuffer(key: string): Promise<Buffer>;
  getStream(key: string): Promise<StoredObject>;
  exists(key: string): Promise<boolean>;
  remove(key: string): Promise<void>;
}

const unsafeKey = (key: string) => key.split(/[\\/]/).includes("..");

// Files on this server's disk. Also reads the absolute or "data/..." paths that older uploads were saved under.
export class LocalStorage implements FileStorage {
  constructor(private readonly root: string) {}

  private resolve(key: string): string {
    if (path.isAbsolute(key) || key.startsWith("data/") || key.startsWith("data\\")) return path.resolve(key);
    if (unsafeKey(key)) throw new StorageNotFoundError(key);
    return path.join(this.root, key);
  }

  async putFile(key: string, filePath: string): Promise<void> {
    const target = this.resolve(key);
    await fs.promises.mkdir(path.dirname(target), { recursive: true });
    await fs.promises.copyFile(filePath, target);
  }

  async getBuffer(key: string): Promise<Buffer> {
    try { return await fs.promises.readFile(this.resolve(key)); } catch { throw new StorageNotFoundError(key); }
  }

  async getStream(key: string): Promise<StoredObject> {
    const target = this.resolve(key);
    let size: number;
    try { size = (await fs.promises.stat(target)).size; } catch { throw new StorageNotFoundError(key); }
    return { stream: fs.createReadStream(target), size };
  }

  async exists(key: string): Promise<boolean> {
    try { await fs.promises.access(this.resolve(key)); return true; } catch { return false; }
  }

  async remove(key: string): Promise<void> {
    await fs.promises.rm(this.resolve(key), { force: true });
  }
}

type S3Settings = { bucket: string; region: string; endpoint?: string; accessKeyId?: string; secretAccessKey?: string; forcePathStyle: boolean };

// Any S3-compatible service: Supabase Storage, Cloudflare R2, Backblaze B2, MinIO, AWS S3.
export class S3Storage implements FileStorage {
  private readonly client: S3Client;
  private readonly bucket: string;

  constructor(settings: S3Settings) {
    this.bucket = settings.bucket;
    this.client = new S3Client({
      region: settings.region,
      endpoint: settings.endpoint,
      forcePathStyle: settings.forcePathStyle,
      // The default checksum framing is not understood by every S3-compatible service and ends up inside the stored file.
      requestChecksumCalculation: "WHEN_REQUIRED",
      responseChecksumValidation: "WHEN_REQUIRED",
      credentials: settings.accessKeyId && settings.secretAccessKey ? { accessKeyId: settings.accessKeyId, secretAccessKey: settings.secretAccessKey } : undefined,
    });
  }

  async putFile(key: string, filePath: string, contentType?: string): Promise<void> {
    const { size } = await fs.promises.stat(filePath);
    await this.client.send(new PutObjectCommand({ Bucket: this.bucket, Key: key, Body: fs.createReadStream(filePath), ContentLength: size, ContentType: contentType }));
  }

  private async open(key: string) {
    try {
      return await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }));
    } catch (error) {
      const name = (error as { name?: string }).name;
      if (name === "NoSuchKey" || name === "NotFound" || (error as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode === 404) throw new StorageNotFoundError(key);
      throw error;
    }
  }

  async getBuffer(key: string): Promise<Buffer> {
    const result = await this.open(key);
    return Buffer.from(await result.Body!.transformToByteArray());
  }

  async getStream(key: string): Promise<StoredObject> {
    const result = await this.open(key);
    return { stream: result.Body as Readable, size: result.ContentLength };
  }

  async exists(key: string): Promise<boolean> {
    try {
      await this.client.send(new HeadObjectCommand({ Bucket: this.bucket, Key: key }));
      return true;
    } catch {
      return false;
    }
  }

  async remove(key: string): Promise<void> {
    await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }));
  }
}

function createStorage(): FileStorage {
  const bucket = process.env.S3_BUCKET;
  if (!bucket) return new LocalStorage(path.resolve(process.env.LOCAL_STORAGE_DIR ?? "data/files"));
  return new S3Storage({
    bucket,
    region: process.env.S3_REGION ?? "auto",
    endpoint: process.env.S3_ENDPOINT || undefined,
    accessKeyId: process.env.S3_ACCESS_KEY_ID || undefined,
    secretAccessKey: process.env.S3_SECRET_ACCESS_KEY || undefined,
    forcePathStyle: process.env.S3_FORCE_PATH_STYLE !== "false",
  });
}

export const storage: FileStorage = createStorage();

export const newStorageKey = (): string => `files/${crypto.randomUUID()}`;
