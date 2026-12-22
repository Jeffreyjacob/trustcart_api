import { CreateStoreDto } from './createstor.dto.js';
import { OmitType, PartialType } from '@nestjs/mapped-types';

export class UpdateStoreDto extends PartialType(
  OmitType(CreateStoreDto, ['slug'] as const),
) {}
