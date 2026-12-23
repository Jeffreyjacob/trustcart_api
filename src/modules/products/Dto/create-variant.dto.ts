import { Transform } from 'class-transformer';
import { trim } from '../../../common/transforms/trim.js';
import { IsInt, IsString, Length, Max, Min } from 'class-validator';

export class CreateVariantDto {
  @Transform(trim)
  @IsString()
  @Length(1, 60)
  label!: string;

  @IsInt()
  @Min(0)
  @Max(100_000)
  stock!: number;
}
