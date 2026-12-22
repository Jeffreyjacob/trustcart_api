import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Post,
  Req,
  Res,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { AuthService } from './auth.service.js';
import { CreateUserDto } from './dto/createUser.js';
import { VerifyUserDto } from './dto/verifyUser.js';
import { LoginDto } from './dto/loginUser.js';
import type { Request, Response } from 'express';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { TokenService } from './auth.token.service.js';
import { ForgetPasswordDto } from './dto/forgetPassword.js';
import { ResetPasswordDto } from './dto/reset-password.js';
import { Throttle } from '@nestjs/throttler';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly tokenService: TokenService,
  ) {}

  @Throttle({ default: { limit: 10, ttl: 60 * 60 * 1000 } })
  @Post('/create')
  async createUser(@Body() dto: CreateUserDto) {
    return await this.authService.createUser(dto);
  }

  @Post('/verify-email')
  @HttpCode(200)
  async verifyUser(@Body() dto: VerifyUserDto) {
    return await this.authService.verifyUser(dto.token);
  }

  @Throttle({ default: { limit: 10, ttl: 15 * 60 * 1000 } })
  @Post('/login')
  @HttpCode(200)
  async login(
    @Body() dto: LoginDto,
    @Headers('user-agent') userAgent: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { accessToken, refreshToken, refreshExpiresAt } =
      await this.authService.login(dto, userAgent);
    res.cookie('refresh_token', refreshToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/auth',
      expires: refreshExpiresAt,
    });

    return { accessToken };
  }

  @UseGuards(JwtAuthGuard)
  @Get('/me')
  async me(@CurrentUser() user: { id: string }) {
    return await this.authService.me(user.id);
  }

  @Throttle({ default: { limit: 30, ttl: 15 * 60 * 1000 } })
  @Post('/refresh')
  @HttpCode(200)
  async refresh(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const token = req.cookies?.refresh_token;
    if (!token) throw new UnauthorizedException();
    const userAgent = req.headers['user-agent'];
    const { accessToken, refreshToken, refreshExpiresAt } =
      await this.tokenService.rotate(token, userAgent);
    res.cookie('refresh_token', refreshToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/auth',
      expires: refreshExpiresAt,
    });
    return { accessToken };
  }

  @UseGuards(JwtAuthGuard)
  @Post('/logout')
  @HttpCode(200)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const token = req.cookies.refresh_token;
    if (token) await this.tokenService.revokeByRawToken(token);
    res.clearCookie('refresh_token', {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/auth',
    });
    return {
      message: 'User has been logout',
    };
  }

  @Throttle({ default: { limit: 5, ttl: 15 * 60 * 1000 } })
  @Post('/forget-password')
  @HttpCode(200)
  async forgetPassword(@Body() dto: ForgetPasswordDto) {
    return this.authService.forgetPassword(dto.email);
  }

  @Throttle({ default: { limit: 5, ttl: 15 * 60 * 1000 } })
  @Post('/resend-verification')
  @HttpCode(200)
  async resendVerification(@Body() dto: ForgetPasswordDto) {
    return this.authService.resendVerification(dto.email);
  }

  @Throttle({ default: { limit: 10, ttl: 15 * 60 * 1000 } })
  @Post('/reset-password')
  @HttpCode(200)
  async resetPassword(@Body() dto: ResetPasswordDto) {
    return this.authService.resetPassword(dto);
  }
}
