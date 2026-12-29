import {
  Injectable,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { isUUID } from 'class-validator';
import type { Server as HttpServer } from 'node:http';
import { Server, type Socket } from 'socket.io';
import { allowedWebOrigins } from '../auth/auth.cookies';
import { AuthSessionGuard } from '../auth/auth.guards';
import { AuthRateLimitService } from '../auth/auth.rate-limit.service';
import { SupportService } from './support.service';

@Injectable()
export class SupportLive implements OnApplicationBootstrap, OnModuleDestroy {
  private io?: Server;
  constructor(
    private host: HttpAdapterHost,
    private auth: AuthSessionGuard,
    private support: SupportService,
    private limits: AuthRateLimitService,
  ) {}
  private async authorize(socket: Socket, id: string) {
    const user = await this.auth.authorize({ headers: socket.request.headers });
    await this.support.check(user, id);
  }
  onApplicationBootstrap() {
    const origins = allowedWebOrigins();
    const io = (this.io = new Server(
      this.host.httpAdapter.getHttpServer() as HttpServer,
      {
        path: '/support-live',
        transports: ['websocket'],
        maxHttpBufferSize: 4096,
        serveClient: false,
        allowRequest: (req, next) =>
          next(
            null,
            !!req.headers.origin && origins.includes(req.headers.origin),
          ),
      },
    ));
    io.use((socket, next) => {
      const ticket: unknown = socket.handshake.auth.ticket;
      if (typeof ticket !== 'string' || !isUUID(ticket, '4'))
        return next(new Error('Denied'));
      void this.limits
        .consume('support-connect', socket.handshake.address, undefined, 60, 60)
        .then(() => this.authorize(socket, ticket))
        .then(() => next())
        .catch(() => next(new Error('Denied')));
    });
    io.on('connection', (socket) => {
      const id = String(socket.handshake.auth.ticket);
      void socket.join(id);
      // This channel only invalidates REST data. Clients cannot select rooms or write.
      socket.onAny(() => socket.disconnect(true));
    });
  }
  changed(id: string) {
    const io = this.io;
    if (!io) return;
    for (const sid of io.sockets.adapter.rooms.get(id) ?? []) {
      const socket = io.sockets.sockets.get(sid);
      if (socket)
        void this.authorize(socket, id)
          .then(() => socket.emit('changed'))
          .catch(() => socket.disconnect(true));
    }
  }
  onModuleDestroy() {
    this.io?.disconnectSockets(true);
    this.io?.engine.close();
  }
}
