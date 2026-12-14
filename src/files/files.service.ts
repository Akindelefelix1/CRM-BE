import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { and, eq, desc } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import { DatabaseService } from '../database/database.service.js';
import { storedFiles } from '../database/schema.js';

@Injectable()
export class FilesService {
  private client?: S3Client;

  constructor(private readonly database: DatabaseService) {}

  async upload(file: Express.Multer.File, ownerId: string, isPrivate = true) {
    const client = this.storage();
    const bucket = this.bucket();
    const id = randomUUID();
    const safeName = file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_').slice(-120) || 'upload';
    const objectKey = `crm/${id}/${safeName}`;
    await client.send(new PutObjectCommand({ Bucket: bucket, Key: objectKey, Body: file.buffer, ContentType: file.mimetype }));
    try {
      const [row] = await this.database.db.insert(storedFiles).values({
        ownerId,
        objectKey,
        originalName: file.originalname,
        mimeType: file.mimetype || 'application/octet-stream',
        sizeBytes: file.size,
        isPrivate,
      }).returning();
      return row;
    } catch (error) {
      await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: objectKey })).catch(() => undefined);
      throw error;
    }
  }

  list(ownerId: string) {
    return this.database.db.select().from(storedFiles).where(eq(storedFiles.ownerId, ownerId)).orderBy(desc(storedFiles.createdAt));
  }

  async signedUrl(id: string, ownerId: string) {
    const [file] = await this.database.db.select().from(storedFiles).where(and(eq(storedFiles.id, id), eq(storedFiles.ownerId, ownerId))).limit(1);
    if (!file) throw new NotFoundException('File not found');
    const command = new GetObjectCommand({ Bucket: this.bucket(), Key: file.objectKey });
    return { url: await getSignedUrl(this.storage(), command, { expiresIn: 300 }), expiresIn: 300 };
  }

  async publicImage(id: string) {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) {
      throw new NotFoundException('Image not found');
    }
    const [file] = await this.database.db.select().from(storedFiles).where(eq(storedFiles.id, id)).limit(1);
    if (!file || file.isPrivate || file.sizeBytes > 20 * 1024 * 1024 || !['image/jpeg', 'image/png', 'image/gif', 'image/webp'].includes(file.mimeType)) {
      throw new NotFoundException('Image not found');
    }
    const result = await this.storage().send(new GetObjectCommand({ Bucket: this.bucket(), Key: file.objectKey }));
    if (!result.Body) throw new NotFoundException('Image not found');
    const body = Readable.fromWeb(result.Body.transformToWebStream() as import('node:stream/web').ReadableStream<Uint8Array>);
    return { body, mimeType: file.mimeType };
  }

  async remove(id: string, ownerId: string) {
    const [file] = await this.database.db.select().from(storedFiles).where(and(eq(storedFiles.id, id), eq(storedFiles.ownerId, ownerId))).limit(1);
    if (!file) throw new NotFoundException('File not found');
    await this.storage().send(new DeleteObjectCommand({ Bucket: this.bucket(), Key: file.objectKey }));
    await this.database.db.delete(storedFiles).where(and(eq(storedFiles.id, id), eq(storedFiles.ownerId, ownerId)));
    return { deleted: true, id };
  }

  private bucket() {
    const bucket = process.env.NEON_STORAGE_BUCKET;
    if (!bucket) throw new ServiceUnavailableException('Neon Object Storage is not configured');
    return bucket;
  }

  private storage() {
    if (this.client) return this.client;
    const endpoint = process.env.AWS_ENDPOINT_URL_S3;
    const accessKeyId = process.env.AWS_ACCESS_KEY_ID;
    const secretAccessKey = process.env.AWS_SECRET_ACCESS_KEY;
    if (!endpoint || !accessKeyId || !secretAccessKey) {
      throw new ServiceUnavailableException('Neon Object Storage credentials are not configured');
    }
    this.client = new S3Client({
      endpoint,
      region: process.env.AWS_REGION || 'us-west-2',
      forcePathStyle: true,
      credentials: { accessKeyId, secretAccessKey },
    });
    return this.client;
  }
}
