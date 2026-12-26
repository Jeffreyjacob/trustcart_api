import {
  BadRequestException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import { fileTypeFromBuffer } from 'file-type';

const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

export async function assertImageFile(
  file: Express.Multer.File,
): Promise<Express.Multer.File> {
  if (!file) {
    throw new BadRequestException(
      'An Image file is required (field name: file)',
    );
  }

  const detected = await fileTypeFromBuffer(file.buffer);

  if (!detected || !ALLOWED_IMAGE_TYPES.includes(detected.mime)) {
    throw new UnsupportedMediaTypeException(
      'Only JPEG, PNG and WebP images are allowed',
    );
  }

  return file;
}
