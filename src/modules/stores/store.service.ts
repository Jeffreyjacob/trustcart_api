import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../infra/database/prisma.service.js';
import { CreateStoreDto } from './dto/createstor.dto.js';
import { OutboxService } from '../mails/outbox.service.js';
import { MailType } from '../mails/mail.type.js';
import { UpdateStoreDto } from './dto/updatestore.dto.js';
import { Prisma } from '../../generated/prisma/client.js';

const STORE_SELECT_FIELDS = {
  id: true,
  slug: true,
  name: true,
  description: true,
  logoUrl: true,
  whatsappNumber: true,
  createdAt: true,
};

@Injectable()
export class StoreService {
  private readonly logger = new Logger(StoreService.name);
  constructor(
    private readonly prisma: PrismaService,
    private readonly outbox: OutboxService,
  ) {}

  async createStore(userId: string, data: CreateStoreDto) {
    try {
      const result = await this.prisma.$transaction(async (tx) => {
        const store = await tx.store.create({
          data: {
            ownerId: userId,
            name: data.name,
            slug: data.slug,
            description: data.description,
            whatsappNumber: data.whatsappNumber,
          },
          select: {
            ...STORE_SELECT_FIELDS,
            owner: { select: { name: true, email: true } },
          },
        });

        const event = await this.outbox.add<MailType.CreateStore>(
          tx,
          MailType.CreateStore,
          {
            slug: store.slug,
            storeName: store.name,
            name: store.owner.name,
            to: store.owner.email,
          },
        );

        const { owner: _owner, ...publicStore } = store;
        return { store: publicStore, eventId: event.id };
      });

      await this.outbox.dispatch(result.eventId);

      return result.store;
    } catch (error: any) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        this.logger.debug(`P20002 meta: ${JSON.stringify(error.message)}`);

        const alreadyHasStore = await this.prisma.store.findUnique({
          where: { ownerId: userId },
          select: { id: true },
        });

        throw new ConflictException(
          alreadyHasStore
            ? 'You already have a store'
            : 'this slug is already taken',
        );
        throw error;
      }
    }
  }

  async findMine(userId: string) {
    const store = await this.prisma.store.findUnique({
      where: {
        ownerId: userId,
      },
      select: STORE_SELECT_FIELDS,
    });

    if (!store) throw new NotFoundException();
    return store;
  }

  async update(userId: string, storeId: string, data: UpdateStoreDto) {
    if (Object.values(data).every((v) => v === undefined)) {
      throw new BadRequestException('Nothing to update');
    }

    try {
      return await this.prisma.store.update({
        where: { id: storeId, ownerId: userId },
        data,
        select: STORE_SELECT_FIELDS,
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2025'
      ) {
        throw new NotFoundException('Store not found');
      }
      throw error;
    }
  }

  async availableSlug(slug: string) {
    const store = await this.prisma.store.findUnique({
      where: {
        slug,
      },
    });

    return { available: store == null };
  }
}
