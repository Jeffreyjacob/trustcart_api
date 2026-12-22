import { IsNotEmpty, IsString, MinLength } from 'class-validator';

export class ResetPasswordDto {
  @IsString()
  @IsNotEmpty()
  @MinLength(10)
  token!: string;

  @IsString()
  @IsNotEmpty()
  @MinLength(7)
  password!: string;
}
