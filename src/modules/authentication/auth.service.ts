import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import { PrismaService } from '../../infra/database/prisma.service.js';
import { ConfigService } from '@nestjs/config';
import { CreateUserDto } from './dto/createUser.js';
import argon2d from 'argon2';
import {
  generateToken,
  hashToken,
} from '../../common/utils/auth.token.utils.js';
import { AuthTokenType } from '../../../generated/prisma/enums.js';
import { Prisma } from '../../../generated/prisma/client.js';
import { LoginDto } from './dto/loginUser.js';

const EMAIL_VERIFICATION_EXPIRES_MS = 60 * 60 * 1000;

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
  ) {}

  async createUser(dto: CreateUserDto) {
    try {
      const hashPassword = await argon2d.hash(dto.password, {
        type: argon2d.argon2id,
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
            expiresAt: new Date(Date.now() + EMAIL_VERIFICATION_EXPIRES_MS),
          },
        });

        return {
          user: {
            id: newUser.id,
            name: newUser.name,
            email: newUser.email,
          },
          token: raw,
        };
      });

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

  async login(dto: LoginDto) {}
}
