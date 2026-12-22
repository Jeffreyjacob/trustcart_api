import { PickType } from '@nestjs/mapped-types';
import { CreateStoreDto } from './createstor.dto.js';

export class SlugQueryDto extends PickType(CreateStoreDto, ['slug'] as const) {}
