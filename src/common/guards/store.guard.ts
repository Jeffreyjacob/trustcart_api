import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { PrismaService } from '../../infra/database/prisma.service.js';
import { AuthenticatedRequest } from './jwt-auth.guard.js';

@Injectable()
export class StoreGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const user = request.user;
    if (!user) throw new UnauthorizedException();

    const store = await this.prisma.store.findUnique({
      where: {
        ownerId: user.id,
      },
      select: {
        id: true,
      },
    });

    if (!store)
      throw new ForbiddenException({
        code: 'STORE_REQUIRED',
        message: 'Create a store first',
      });

    request.store = {
      id: store.id,
    };

    return true;
  }
}
