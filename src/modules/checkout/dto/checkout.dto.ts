import { Transform, Type } from 'class-transformer';
import { lowerTrim, trim } from '../../../common/transforms/trim.js';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsEmail,
  IsNotEmpty,
  IsOptional,
  IsString,
  Length,
  Matches,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { NG_PHONE_REGEX, SLUG_REGEX } from '../../stores/store.constants.js';
import { OrderItemDto } from './orderItem.dto.js';
import { normalizeNgPhone } from '../../stores/store.transforms.js';

export class CheckoutDto {
  @Transform(lowerTrim)
  @IsString()
  @Length(3, 30)
  @Matches(SLUG_REGEX, {
    message: 'Slug can only contain lowercase',
  })
  storeSlug!: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => OrderItemDto)
  items!: OrderItemDto[];

  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  buyerName!: string;

  @Transform(trim)
  @IsString()
  @IsEmail()
  @MaxLength(254)
  buyerEmail!: string;

  @Transform(normalizeNgPhone)
  @Matches(NG_PHONE_REGEX, {
    message: 'Enter a valid Nigerian phone number, for example 08012345678',
  })
  buyerPhone!: string;

  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  addressLine!: string;

  @Transform(trim)
  @IsString()
  @IsOptional()
  @MaxLength(200)
  landmark?: string;

  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  city!: string;

  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  state!: string;
}
