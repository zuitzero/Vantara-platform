import { auditMutation } from '../rbac/audit.service';
import { AuditAction } from '@prisma/client';
import { RoomReadinessService } from '../room-readiness/room-readiness.service';
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import {
  Prisma,
  GuestRequestCategory,
  GuestRequestPriority,
  GuestRequestStatus,
  OperationsPriority,
} from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { CreateGuestRequestDto, UpdateGuestRequestDto } from './requests.dto';
import { guestRequestCreatedEvent } from './requests.notifications';
import { guestRequestStatusNotification } from './requests.events';

@Injectable()
export class RequestsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly readiness: RoomReadinessService,
  ) {}

  listForTenant(tenantId: string) {
    return this.prisma.guestRequest.findMany({
      where: { tenantId },
      include: { guest: true, property: true, room: { include: { roomType: true } } },
      orderBy: [{ priority: 'desc' }, { createdAt: 'desc' }],
    });
  }

  async getForTenant(tenantId: string, requestId: string) {
    const request = await this.prisma.guestRequest.findFirst({
      where: { id: requestId, tenantId },
      include: { guest: true, property: true, room: { include: { roomType: true } } },
    });
    if (!request) throw new NotFoundException('Guest request not found.');
    return request;
  }

  async createForTenant(tenantId: string, guestId: string, input: CreateGuestRequestDto) {
    const request = await this.readiness.transaction(async (tx) => {
      const guest = await tx.guest.findFirst({
        where: { id: guestId, tenantId },
        include: { property: true, room: true },
      });
      if (!guest) throw new BadRequestException('Guest does not belong to the active hotel.');
      if (!guest.propertyId) throw new BadRequestException('Guest must be assigned to a property before creating a request.');

      if (guest.roomId && !await tx.room.findFirst({ where: { id: guest.roomId, propertyId: guest.propertyId, property: { tenantId } } })) {
        throw new BadRequestException('Guest room does not belong to the active hotel property.');
      }
      const created = await tx.guestRequest.create({
        data: {
          tenantId,
          guestId,
          propertyId: guest.propertyId!,
          roomId: guest.roomId,
          title: input.title.trim(),
          message: input.message.trim(),
          category: input.category,
          priority: input.priority ?? GuestRequestPriority.NORMAL,
          guestCount: input.guestCount ?? 1,
        },
        include: { guest: true, property: true, room: { include: { roomType: true } } },
      });

      if (guest.roomId && input.category === GuestRequestCategory.HOUSEKEEPING) {
        const task = await tx.housekeepingTask.create({
          data: {
            tenantId,
            propertyId: guest.propertyId!,
            roomId: guest.roomId,
            title: input.title.trim(),
            blocksRoom: false,
            notes: `Guest request ${created.id}: ${input.message.trim()}`,
            priority: this.toOperationsPriority(input.priority),
          },
        });
        await auditMutation(tx, tenantId, AuditAction.HOUSEKEEPING_CREATED, 'housekeeping', task.id, { roomId: guest.roomId, blocksRoom: false, reason: 'GUEST_REQUEST' });
      }

      if (guest.roomId && input.category === GuestRequestCategory.MAINTENANCE) {
        const ticket = await tx.maintenanceTicket.create({
          data: {
            tenantId,
            propertyId: guest.propertyId!,
            roomId: guest.roomId,
            title: input.title.trim(),
            description: input.message.trim(),
            blocksRoom: false,
            priority: this.toOperationsPriority(input.priority),
          },
        });
        await auditMutation(tx, tenantId, AuditAction.MAINTENANCE_CREATED, 'maintenance', ticket.id, { roomId: guest.roomId, blocksRoom: false, reason: 'GUEST_REQUEST' });
      }

      if (guest.roomId && (input.category === GuestRequestCategory.HOUSEKEEPING || input.category === GuestRequestCategory.MAINTENANCE)) {
        await this.readiness.recalculate(tx, tenantId, guest.roomId);
      }
      return created;
    });

    const events = guestRequestCreatedEvent({
      tenantId,
      guestId,
      requestId: request.id,
      roomId: request.roomId,
      title: request.title,
      message: request.message,
      priority: request.priority,
    });

    await Promise.all(events.map((event) => this.notifications.publish(event)));
    return request;
  }

  async createForReservationGuest(tenantId: string, reservationId: string, input: CreateGuestRequestDto) {
    const request = await this.readiness.transaction(tx => this.createReservationRequestInTransaction(tx, tenantId, reservationId, input));
    await this.publishReservationRequest(request);
    return request;
  }

  // Trusted internal entry point. Caller owns authorization, locks, transaction and retries.
  async createReservationRequestInTransaction(tx: Prisma.TransactionClient, tenantId: string, reservationId: string, input: CreateGuestRequestDto) {
    const reservation = await tx.reservation.findFirst({ where: { id: reservationId, tenantId }, include: { guest: true, property: true, room: true } });
    if (!reservation || reservation.guest.tenantId !== tenantId || reservation.property.tenantId !== tenantId) throw new BadRequestException('Reservation does not belong to the active hotel.');
    const created = await tx.guestRequest.create({
      data: {
        tenantId,
        guestId: reservation.guestId,
        propertyId: reservation.propertyId,
        reservationId: reservation.id,
        roomId: reservation.roomId,
        title: input.title.trim(),
        message: input.message.trim(),
        category: input.category,
        priority: input.priority ?? GuestRequestPriority.NORMAL,
        guestCount: input.guestCount ?? 1,
      },
      include: { guest: true, property: true, room: { include: { roomType: true } } },
    });
    if (reservation.roomId && input.category === GuestRequestCategory.HOUSEKEEPING) {
      const task = await tx.housekeepingTask.create({
        data: {
          tenantId, propertyId: reservation.propertyId, roomId: reservation.roomId,
          title: input.title.trim(), blocksRoom: false,
          notes: `Guest request ${created.id}: ${input.message.trim()}`,
          priority: this.toOperationsPriority(input.priority),
        },
      });
      await auditMutation(tx, tenantId, AuditAction.HOUSEKEEPING_CREATED, 'housekeeping', task.id, { roomId: reservation.roomId, blocksRoom: false, reason: 'GUEST_REQUEST' });
    }
    if (reservation.roomId && input.category === GuestRequestCategory.MAINTENANCE) {
      const ticket = await tx.maintenanceTicket.create({
        data: {
          tenantId, propertyId: reservation.propertyId, roomId: reservation.roomId,
          title: input.title.trim(), description: input.message.trim(), blocksRoom: false,
          priority: this.toOperationsPriority(input.priority),
        },
      });
      await auditMutation(tx, tenantId, AuditAction.MAINTENANCE_CREATED, 'maintenance', ticket.id, { roomId: reservation.roomId, blocksRoom: false, reason: 'GUEST_REQUEST' });
    }
    if (reservation.roomId && (input.category === GuestRequestCategory.HOUSEKEEPING || input.category === GuestRequestCategory.MAINTENANCE)) {
      await this.readiness.recalculate(tx, tenantId, reservation.roomId);
    }
    return created;
  }

  async publishReservationRequest(request: { tenantId: string; guestId: string; id: string; roomId: string | null; title: string; message: string; priority: GuestRequestPriority }) {
    const tenantId = request.tenantId;
    await Promise.all(guestRequestCreatedEvent({
      tenantId, guestId: request.guestId, requestId: request.id, roomId: request.roomId,
      title: request.title, message: request.message, priority: request.priority,
    }).map(event => this.notifications.publish(event)));
  }

  async updateForTenant(tenantId: string, requestId: string, input: UpdateGuestRequestDto) {
    return this.notifications.transaction(async tx => {
      const current = await tx.guestRequest.findFirst({ where: { id: requestId, tenantId } });
      if (!current) throw new NotFoundException('Guest request not found.');
      const status = input.status ?? current.status;
      const changed = status !== current.status;
      if (changed && (current.status === GuestRequestStatus.COMPLETED || current.status === GuestRequestStatus.CANCELLED)) {
        throw new BadRequestException('A closed request cannot be reopened.');
      }
      const request = await tx.guestRequest.update({
        where: { id: current.id, tenantId, status: current.status },
        data: {
          status: input.status,
          priority: input.priority,
          resolutionNote: input.resolutionNote?.trim(),
          completedAt: changed && status === GuestRequestStatus.COMPLETED ? new Date() : undefined,
        },
        include: { guest: true, property: true, room: { include: { roomType: true } } },
      }).catch(error => {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
          throw new ConflictException('Request changed. Refresh and retry.');
        }
        throw error;
      });

      if (changed) {
        await auditMutation(tx, tenantId, AuditAction.UPDATE, 'guest_request', request.id, {
          previousStatus: current.status, status,
        });
        const event = guestRequestStatusNotification({ tenantId, guestId: request.guestId, requestId: request.id, status });
        if (event) await this.notifications.queue(tx, event);
      }
      return request;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
  }

  private toOperationsPriority(priority?: GuestRequestPriority): OperationsPriority {
    switch (priority) {
      case GuestRequestPriority.LOW:
        return OperationsPriority.LOW;
      case GuestRequestPriority.HIGH:
        return OperationsPriority.HIGH;
      case GuestRequestPriority.URGENT:
        return OperationsPriority.URGENT;
      default:
        return OperationsPriority.NORMAL;
    }
  }
}

