import { Body, Controller, Param, Post } from '@nestjs/common';
import { AuthService } from './auth.service.js';
import { CreateUserDto } from './dto/createUser.js';
import { VerifyUserDto } from './dto/verifyUser.js';

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('/create')
  async createUser(@Body() dto: CreateUserDto) {
    return await this.authService.createUser(dto);
  }

  @Post('/verify-email')
  async verifyUser(@Body() dto: VerifyUserDto) {
    return await this.authService.verifyUser(dto.token);
  }
}
