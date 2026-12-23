import { IsInt, Max, Min, NotEquals } from 'class-validator';

export class AdjustStockDto {
  @IsInt()
  @Min(-100_000)
  @Max(100_000)
  @NotEquals(0, { message: 'delta cannot be zero' })
  delta!: number;
}
