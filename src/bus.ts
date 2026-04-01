import { EventEmitter } from 'events';
import type { Connection } from './connection';
import {
  PM2Error,
  PM2ErrorCode,
  type PM2EventType,
  type PM2BusEvent,
  type PM2Bus,
} from './types';

type BusHandler = (event: PM2BusEvent) => void;

export class Bus {
  readonly #connection: Connection;
  readonly #emitter = new EventEmitter();
  #bus: PM2Bus | null = null;
  #launched = false;

  constructor(connection: Connection) {
    this.#connection = connection;
  }

  /** Subscribe to a typed PM2 bus event. */
  on(event: PM2EventType, handler: BusHandler): void {
    this.#emitter.on(event, handler);
    this.#ensureBusLaunched();
  }

  /** Unsubscribe from a PM2 bus event. */
  off(event: PM2EventType, handler: BusHandler): void {
    this.#emitter.off(event, handler);
  }

  /** Close the bus connection. */
  close(): void {
    if (this.#bus) {
      this.#bus.close();
      this.#bus = null;
      this.#launched = false;
    }
    this.#emitter.removeAllListeners();
  }

  #ensureBusLaunched(): void {
    if (this.#launched) return;
    this.#connection.ensureConnected();
    this.#launchBus();
  }

  #launchBus(): void {
    this.#launched = true;

    this.#connection.pm2.launchBus((err, bus) => {
      if (err) {
        this.#launched = false;
        this.#emitter.emit(
          'error',
          new PM2Error(PM2ErrorCode.BUS_LAUNCH_FAILED, err.message),
        );
        return;
      }

      this.#bus = bus as unknown as PM2Bus;

      this.#bus.on('process:event', (data: unknown) => {
        this.#emitter.emit('process:event', data as PM2BusEvent);
      });

      this.#bus.on('log:out', (data: unknown) => {
        this.#emitter.emit('log:out', data as PM2BusEvent);
      });

      this.#bus.on('log:err', (data: unknown) => {
        this.#emitter.emit('log:err', data as PM2BusEvent);
      });

      this.#bus.on('close', () => {
        this.#bus = null;
        this.#launched = false;
        this.#reconnectBus();
      });
    });
  }

  #reconnectBus(): void {
    if (this.#emitter.listenerCount('process:event') === 0
      && this.#emitter.listenerCount('log:out') === 0
      && this.#emitter.listenerCount('log:err') === 0) {
      return;
    }

    if (this.#connection.isConnected) {
      this.#launchBus();
    }
  }
}
