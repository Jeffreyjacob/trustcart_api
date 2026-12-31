import { IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

export class MarkOrderShippedDto {
  @IsOptional()
  @IsString()
  @MaxLength(250)
  note?: string;
}
