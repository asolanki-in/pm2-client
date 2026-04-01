import { Connection } from './connection';
import { ProcessManager } from './process-manager';
import { Monitor } from './monitor';
import { Bus } from './bus';
import { LogManager } from './log-manager';
import type {
  PM2ManagerOptions,
  ProcessConfig,
  ProcessInfo,
  ProcessMetrics,
  PM2EventType,
  PM2BusEvent,
} from './types';

export {
  PM2Error,
  PM2ErrorCode,
  type PM2ManagerOptions,
  type ProcessConfig,
  type ProcessInfo,
  type ProcessMetrics,
  type ProcessStatus,
  type PM2EventType,
  type PM2BusEvent,
  type RestartPolicy,
  type LogConfig,
} from './types';

type BusHandler = (event: PM2BusEvent) => void;

/** Typed wrapper around PM2 for managing long-running processes in daemon mode. */
export class PM2Manager {
  readonly #connection: Connection;
  readonly #processManager: ProcessManager;
  readonly #monitor: Monitor;
  readonly #bus: Bus;
  readonly #logManager: LogManager;

  constructor(options?: PM2ManagerOptions) {
    this.#connection = new Connection(options);
    this.#processManager = new ProcessManager(this.#connection);
    this.#monitor = new Monitor(this.#connection);
    this.#bus = new Bus(this.#connection);
    this.#logManager = new LogManager(this.#connection);
  }

  /** Connect to PM2 daemon. Idempotent. */
  async connect(): Promise<void> {
    return this.#connection.connect();
  }

  /** Disconnect from PM2 daemon. */
  async disconnect(): Promise<void> {
    this.#bus.close();
    return this.#connection.disconnect();
  }

  /** Start a named process. */
  async start(config: ProcessConfig): Promise<ProcessInfo> {
    return this.#processManager.start(config);
  }

  /** Stop a process by name. */
  async stop(name: string): Promise<void> {
    return this.#processManager.stop(name);
  }

  /** Restart a process by name. */
  async restart(name: string): Promise<void> {
    return this.#processManager.restart(name);
  }

  /** Delete a process from PM2 entirely. */
  async delete(name: string): Promise<void> {
    return this.#processManager.delete(name);
  }

  /** List all managed processes. */
  async list(): Promise<ReadonlyArray<ProcessInfo>> {
    return this.#processManager.list();
  }

  /** Describe a single process by name. */
  async describe(name: string): Promise<ProcessInfo> {
    return this.#processManager.describe(name);
  }

  /** Get CPU and memory snapshot for a named process. */
  async getMetrics(name: string): Promise<ProcessMetrics> {
    return this.#monitor.getMetrics(name);
  }

  /** Trigger PM2 log rotation. */
  async rotateLogs(): Promise<void> {
    return this.#logManager.rotateLogs();
  }

  /** Subscribe to PM2 bus events. */
  on(event: PM2EventType, handler: BusHandler): void {
    this.#bus.on(event, handler);
  }

  /** Unsubscribe from PM2 bus events. */
  off(event: PM2EventType, handler: BusHandler): void {
    this.#bus.off(event, handler);
  }
}
