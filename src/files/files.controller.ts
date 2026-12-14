import { BadRequestException, Controller, Delete, Get, Header, Param, Post, Req, StreamableFile, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { FilesService } from './files.service.js';
import type { AuthenticatedRequest } from '../auth/request.js';
import { ownerIdFromRequest } from '../auth/request.js';
import { Public } from '../auth/public.decorator.js';

const supportedImageSignatures: Record<string, (buffer: Buffer) => boolean> = {
  'image/jpeg': (buffer) => buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff,
  'image/png': (buffer) => buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  'image/gif': (buffer) => buffer.length >= 6 && ['GIF87a', 'GIF89a'].includes(buffer.toString('ascii', 0, 6)),
  'image/webp': (buffer) => buffer.length >= 12 && buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP',
};

@Controller('files')
export class FilesController {
  constructor(private readonly files: FilesService) {}

  @Post()
  @UseInterceptors(FileInterceptor('file', { storage: memoryStorage(), limits: { fileSize: 20 * 1024 * 1024 } }))
  upload(@Req() req: AuthenticatedRequest, @UploadedFile() file?: Express.Multer.File) {
    if (!file) throw new BadRequestException('Choose a file to upload');
    return this.files.upload(file, ownerIdFromRequest(req));
  }

  @Post('campaign-images')
  @UseInterceptors(FileInterceptor('file', { storage: memoryStorage(), limits: { fileSize: 20 * 1024 * 1024 } }))
  uploadCampaignImage(@Req() req: AuthenticatedRequest, @UploadedFile() file?: Express.Multer.File) {
    if (!file) throw new BadRequestException('Choose an image to upload');
    if (!supportedImageSignatures[file.mimetype]?.(file.buffer)) {
      throw new BadRequestException('Choose a PNG, JPEG, GIF, or WebP image');
    }
    return this.files.upload(file, ownerIdFromRequest(req), false);
  }

  @Get() list(@Req() req: AuthenticatedRequest) { return this.files.list(ownerIdFromRequest(req)); }
  @Public()
  @Get('public/:id')
  @Header('X-Content-Type-Options', 'nosniff')
  @Header('Cache-Control', 'public, max-age=3600')
  async publicImage(@Param('id') id: string) {
    const image = await this.files.publicImage(id);
    return new StreamableFile(image.body, { type: image.mimeType, disposition: 'inline' });
  }
  @Get(':id/url') signedUrl(@Req() req: AuthenticatedRequest, @Param('id') id: string) { return this.files.signedUrl(id, ownerIdFromRequest(req)); }
  @Delete(':id') remove(@Req() req: AuthenticatedRequest, @Param('id') id: string) { return this.files.remove(id, ownerIdFromRequest(req)); }
}
