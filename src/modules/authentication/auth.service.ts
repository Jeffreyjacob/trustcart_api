import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { PrismaService } from '../../infra/database/prisma.service.js';
import { ConfigService } from '@nestjs/config';
import { CreateUserDto } from './dto/createUser.js';
import argon2 from 'argon2';
import {
  generateToken,
  hashToken,
} from '../../common/utils/auth.token.utils.js';
import { LoginDto } from './dto/loginUser.js';
import { TokenService } from './auth.token.service.js';
import { OutboxService } from '../mails/outbox.service.js';
import { MailType } from '../mails/mail.type.js';
import { AuthTokenType } from '../../generated/prisma/enums.js';
import { Prisma } from '../../generated/prisma/client.js';
import { ResetPasswordDto } from './dto/reset-password.js';

const EMAIL_VERIFICATION_TTL_MS = 60 * 60 * 1000;
const PASSWORD_RESET_TTL_MS = 30 * 60 * 1000;
const RATE_WINDOW_MS = 15 * 60 * 1000;
const MAX_PER_WINDOW = 3;

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
    private readonly tokenService: TokenService,
    private readonly outBox: OutboxService,
  ) {}

  private readonly dummyHash = argon2.hash('trustcart-dummy-password', {
    type: argon2.argon2id,
  });

  async createUser(dto: CreateUserDto) {
    try {
      const hashPassword = await argon2.hash(dto.password, {
        type: argon2.argon2id,
      });

      const user = await this.prisma.$transaction(async (tx) => {
        const userAlreadyExist = await tx.user.findUnique({
          where: {
            email: dto.email,
          },
        });

        if (userAlreadyExist)
          throw new ConflictException(
            'An Account with this email already exist',
          );

        const newUser = await tx.user.create({
          data: {
            name: dto.name,
            email: dto.email,
            passwordHash: hashPassword,
          },
        });
        const { raw, hash } = generateToken();
        await tx.authToken.create({
          data: {
            userId: newUser.id,
            type: AuthTokenType.EMAIL_VERIFICATION,
            tokenHash: hash,
            expiresAt: new Date(Date.now() + EMAIL_VERIFICATION_TTL_MS),
          },
        });

        const event = await this.outBox.add(tx, MailType.VerifyEmail, {
          to: newUser.email,
          token: raw,
        });

        return {
          user: {
            id: newUser.id,
            name: newUser.name,
            email: newUser.email,
          },
          event,
        };
      });

      await this.outBox.dispatch(user.event.id);

      return {
        user: user.user,
        message: 'User created successfully!',
      };
    } catch (error: any) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException('An Account with this email already exist');
      }

      throw error;
    }
  }

  async verifyUser(token: string) {
    const hash = hashToken(token);
    const user = await this.prisma.authToken.findFirst({
      where: {
        type: AuthTokenType.EMAIL_VERIFICATION,
        tokenHash: hash,
        expiresAt: { gt: new Date() },
        usedAt: null,
      },
    });

    if (!user) throw new BadRequestException('Invalid or expired token');

    await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.authToken.updateMany({
        where: {
          type: AuthTokenType.EMAIL_VERIFICATION,
          tokenHash: hash,
          expiresAt: { gt: new Date() },
          usedAt: null,
        },
        data: {
          usedAt: new Date(),
        },
      });

      if (claimed.count !== 1)
        throw new BadRequestException('Invalid or expired token');

      await tx.user.update({
        where: {
          id: user.userId,
        },
        data: {
          emailVerifiedAt: new Date(),
          emailVerified: true,
        },
      });
    });

    return {
      message: 'Email has been verified',
    };
  }

  async login(
    dto: LoginDto,
    userAgent?: string,
  ): Promise<{
    accessToken: string;
    refreshToken: string;
    refreshExpiresAt: Date;
  }> {
    const user = await this.prisma.user.findUnique({
      where: { email: dto.email },
      select: {
        id: true,
        role: true,
        emailVerified: true,
        passwordHash: true,
      },
    });

    const hashPassword = user?.passwordHash ?? (await this.dummyHash);

    const comparePassword = await argon2.verify(hashPassword, dto.password);

    if (!user || !comparePassword)
      throw new UnauthorizedException('Invalid Credentials');

    if (!user.emailVerified)
      throw new ForbiddenException('Please verify user email');

    const { accessToken, refreshToken, refreshExpiresAt } =
      await this.tokenService.issueSession(
        { id: user.id, role: user.role },
        userAgent,
      );

    return { accessToken, refreshToken, refreshExpiresAt };
  }

  async me(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        role: true,
        email: true,
        name: true,
      },
    });

    if (!user) throw new NotFoundException('user not found');

    return user;
  }

  async resendVerification(email: string) {
    const GenericMessage =
      'Email with the email verification link would be send to your email';

    const user = await this.prisma.user.findUnique({
      where: { email },
      select: {
        id: true,
        emailVerified: true,
        email: true,
        name: true,
      },
    });

    if (!user) return GenericMessage;

    if (user.emailVerified) return GenericMessage;

    const recent = await this.prisma.authToken.count({
      where: {
        userId: user.id,
        type: AuthTokenType.EMAIL_VERIFICATION,
        createdAt: { gt: new Date(Date.now() - RATE_WINDOW_MS) },
      },
    });

    if (recent >= MAX_PER_WINDOW) return GenericMessage;

    const { raw, hash } = generateToken();

    const event = await this.prisma.$transaction(async (tx) => {
      await tx.authToken.updateMany({
        where: {
          userId: user.id,
          type: AuthTokenType.EMAIL_VERIFICATION,
          usedAt: null,
        },
        data: {
          usedAt: new Date(),
        },
      });

      await tx.authToken.create({
        data: {
          userId: user.id,
          type: AuthTokenType.EMAIL_VERIFICATION,
          tokenHash: hash,
          expiresAt: new Date(Date.now() + EMAIL_VERIFICATION_TTL_MS),
        },
      });

      const event = await this.outBox.add(tx, MailType.VerifyEmail, {
        to: user.email,
        token: raw,
      });

      return event;
    });

    await this.outBox.dispatch(event.id);

    return {
      message: GenericMessage,
    };
  }

  async forgetPassword(email: string) {
    const GenericMessage =
      'if that account exist,a link would be sent to you reset your password';

    const user = await this.prisma.user.findUnique({
      where: { email },
      select: {
        id: true,
        email: true,
      },
    });

    if (!user) return GenericMessage;

    const recents = await this.prisma.authToken.count({
      where: {
        type: AuthTokenType.PASSWORD_RESET,
        userId: user.id,
        createdAt: { gt: new Date(Date.now() - RATE_WINDOW_MS) },
      },
    });

    if (recents >= MAX_PER_WINDOW) return GenericMessage;

    const { raw, hash } = generateToken();

    const event = await this.prisma.$transaction(async (tx) => {
      await tx.authToken.updateMany({
        where: {
          userId: user.id,
          type: AuthTokenType.PASSWORD_RESET,
          usedAt: null,
        },
        data: {
          usedAt: new Date(),
        },
      });

      await tx.authToken.create({
        data: {
          tokenHash: hash,
          type: AuthTokenType.PASSWORD_RESET,
          userId: user.id,
          expiresAt: new Date(Date.now() + PASSWORD_RESET_TTL_MS),
        },
      });

      const event = await this.outBox.add(tx, MailType.ResetPasswordEmail, {
        to: user.email,
        token: raw,
      });

      return event;
    });

    await this.outBox.dispatch(event.id);

    return {
      message: GenericMessage,
    };
  }

  async resetPassword(data: ResetPasswordDto) {
    const reset = await this.prisma.authToken.findFirst({
      where: {
        tokenHash: hashToken(data.token),
        type: AuthTokenType.PASSWORD_RESET,
        expiresAt: { gt: new Date() },
        usedAt: null,
      },
    });

    if (!reset) throw new BadRequestException('Invalid or expires Token');

    const hashPassword = await argon2.hash(data.password, {
      type: argon2.argon2id,
    });

    const user = await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.authToken.updateMany({
        where: {
          tokenHash: hashToken(data.token),
          type: AuthTokenType.PASSWORD_RESET,
          expiresAt: { gt: new Date() },
          usedAt: null,
        },
        data: {
          usedAt: new Date(),
        },
      });

      if (claimed.count !== 1)
        throw new BadRequestException('invalid or expires token');

      const user = await tx.user.update({
        where: {
          id: reset.userId,
        },
        data: {
          passwordHash: hashPassword,
        },
        select: {
          id: true,
        },
      });

      return user;
    });

    try {
      await this.tokenService.revokeAllForUser(user.id);
    } catch (error: any) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error(message);
      throw error;
    }

    return {
      message: 'User password has been changed',
    };
  }
}
