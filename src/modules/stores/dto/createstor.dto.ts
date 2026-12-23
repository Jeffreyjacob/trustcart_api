import { Transform } from 'class-transformer';
import { normalizeNgPhone } from '../store.transforms.js';
import {
  IsNotIn,
  IsOptional,
  IsString,
  Length,
  Matches,
  MaxLength,
} from 'class-validator';
import {
  NG_PHONE_REGEX,
  RESERVED_SLUGS,
  SLUG_REGEX,
} from '../store.constants.js';
import { lowerTrim, trim } from '../../../common/transforms/trim.js';

export class CreateStoreDto {
  @Transform(trim)
  @IsString()
  @Length(2, 60)
  name!: string;

  @Transform(lowerTrim)
  @IsString()
  @Length(3, 30)
  @Matches(SLUG_REGEX, {
    message: 'Slug can only contain lowercase',
  })
  @IsNotIn(RESERVED_SLUGS, { message: 'This slug is not available' })
  slug!: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  description?: string;

  @Transform(normalizeNgPhone)
  @Matches(NG_PHONE_REGEX, {
    message: 'Enter a valid Nigerian phone number, for example 08012345678',
  })
  whatsappNumber!: string;
}
