import { IsInt, IsUUID, Max, Min } from 'class-validator';

export class OrderItemDto {
  @IsUUID()
  variantId!: string;

  @IsInt()
  @Min(1)
  @Max(20)
  quantity!: number;
}
