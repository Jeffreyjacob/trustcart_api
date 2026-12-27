import { Transform, Type } from 'class-transformer';
import { lowerTrim } from '../../../common/transforms/trim.js';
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

  @IsString()
  @IsNotEmpty()
  buyerName!: string;

  @IsString()
  @IsEmail()
  @IsNotEmpty()
  buyerEmail!: string;

  @Transform(normalizeNgPhone)
  @Matches(NG_PHONE_REGEX, {
    message: 'Enter a valid Nigerian phone number, for example 08012345678',
  })
  buyerPhone!: string;

  @IsString()
  @IsNotEmpty()
  addressLine!: string;

  @IsString()
  @IsOptional()
  landmark?: string;

  @IsString()
  @IsNotEmpty()
  city!: string;

  @IsString()
  @IsNotEmpty()
  state!: string;
}
