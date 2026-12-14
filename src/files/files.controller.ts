import { BadRequestException, Controller, Delete, Get, Param, Post, Req, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { FilesService } from './files.service.js';
import type { AuthenticatedRequest } from '../auth/request.js';
import { ownerIdFromRequest } from '../auth/request.js';

@Controller('files')
export class FilesController {
  constructor(private readonly files: FilesService) {}

  @Post()
  @UseInterceptors(FileInterceptor('file', { storage: memoryStorage(), limits: { fileSize: 20 * 1024 * 1024 } }))
  upload(@Req() req: AuthenticatedRequest, @UploadedFile() file?: Express.Multer.File) {
    if (!file) throw new BadRequestException('Choose a file to upload');
    return this.files.upload(file, ownerIdFromRequest(req));
  }

  @Get() list(@Req() req: AuthenticatedRequest) { return this.files.list(ownerIdFromRequest(req)); }
  @Get(':id/url') signedUrl(@Req() req: AuthenticatedRequest, @Param('id') id: string) { return this.files.signedUrl(id, ownerIdFromRequest(req)); }
  @Delete(':id') remove(@Req() req: AuthenticatedRequest, @Param('id') id: string) { return this.files.remove(id, ownerIdFromRequest(req)); }
}
