import { Transform } from 'class-transformer';
import { IsEmail, IsString } from 'class-validator';

export class ForgetPasswordDto {
  @Transform(({ value }) => value.trim().toLowerCase())
  @IsString()
  @IsEmail()
  email!: string;
}
