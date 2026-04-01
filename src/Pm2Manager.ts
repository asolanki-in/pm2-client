import pm2 from 'pm2';
import { EventEmitter } from 'events';

// pm2 exposes extra methods not declared in its bundled types
interface Pm2Extended {
  flush(name: string, cb: (err: Error | null) => void): void;
  install(module: string, cb: (err: Error | null) => void): void;
  set(key: string, value: string, cb: (err: Error | null) => void): void;
}

const pm2ext = pm2 as unknown as Pm2Extended;

import type {
  ProcessConfig,
  ProcessInfo,
  ProcessMetrics,
  ProcessEventData,
  ProcessStatus,
  ExecMode,
  BusEvent,
  Pm2ManagerOptions,
  LogRotationConfig,
  Pm2ManagerEvents,
} from './types';

// ─── Internal helpers ─────────────────────────────────────────────────────────

function toStartOptions(cfg: ProcessConfig): pm2.StartOptions {
  return {
    name: cfg.name,
    script: cfg.script,
    args: cfg.args,
    cwd: cfg.cwd,
    env: cfg.env,
    instances: cfg.instances as number,
    exec_mode: cfg.execMode,
    watch: cfg.watch as boolean,
    autorestart: cfg.autorestart ?? true,
    max_restarts: cfg.maxRestarts ?? 10,
    min_uptime: cfg.minUptime ?? 1000,
    restart_delay: cfg.restartDelay ?? 0,
    max_memory_restart: cfg.maxMemoryRestart,
    out_file: cfg.disableLogs ? '/dev/null' : cfg.outFile,
    error_file: cfg.disableLogs ? '/dev/null' : cfg.errorFile,
    log_date_format: cfg.logDateFormat ?? 'YYYY-MM-DD HH:mm:ss Z',
    merge_logs: cfg.mergeLog ?? false,
    node_args: cfg.nodeArgs,
    interpreter: cfg.interpreter,
    interpreter_args: cfg.interpreterArgs,
    listen_timeout: cfg.listenTimeout ?? 3_000,
    kill_timeout: cfg.killTimeout ?? 1_600,
    // Ensure the process persists even if the node parent exits
    // pm2 daemon mode (default) handles this automatically
  } as pm2.StartOptions;
}

function toProcessInfo(p: pm2.ProcessDescription): ProcessInfo {
  const env = p.pm2_env as Record<string, unknown>;
  return {
    pmId: p.pm_id ?? 0,
    pid: p.pid ?? 0,
    name: p.name ?? '',
    status: (env?.status as ProcessStatus) ?? 'stopped',
    cpu: p.monit?.cpu ?? 0,
    memory: p.monit?.memory ?? 0,
    uptime: typeof env?.pm_uptime === 'number' ? Date.now() - env.pm_uptime : 0,
    restarts: (env?.restart_time as number) ?? 0,
    createdAt: (env?.created_at as number) ?? 0,
    autorestart: (env?.autorestart as boolean) ?? false,
    script: (env?.pm_exec_path as string) ?? '',
    cwd: (env?.pm_cwd as string) ?? '',
    execMode: ((env?.exec_mode as string) ?? 'fork') as ExecMode,
    instances: (env?.instances as number) ?? 1,
    logFile: (env?.pm_out_log_path as string) ?? '',
    errorFile: (env?.pm_err_log_path as string) ?? '',
  };
}

function toBusEvent(type: BusEvent, packet: Record<string, unknown>): ProcessEventData {
  const proc = (packet.process ?? {}) as Record<string, unknown>;
  return {
    type,
    process: {
      name: (proc.name as string) ?? '',
      pmId: (proc.pm_id as number) ?? 0,
      pid: (proc.pid as number) ?? 0,
      status: (proc.status as ProcessStatus) ?? 'stopped',
    },
    data: packet.data,
    at: (packet.at as number) ?? Date.now(),
  };
}

// ─── Pm2Manager ───────────────────────────────────────────────────────────────

/**
 * Production-grade TypeScript wrapper around the pm2 programmatic API.
 *
 * Key guarantees:
 *  - Daemon mode: started processes survive parent-process death.
 *  - No sudo required: operates entirely within PM2_HOME (default ~/.pm2).
 *  - Auto-reconnect: exponential back-off on daemon connection loss.
 *  - Single daemon connection shared across all operations.
 *  - Event bus is initialised lazily and cleaned up on disconnect.
 */
export class Pm2Manager extends EventEmitter {
  private static instance: Pm2Manager | undefined;

  private connected = false;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private bus: any | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectAttempts = 0;
  private readonly opts: Required<Pm2ManagerOptions>;

  // ── Construction ────────────────────────────────────────────────────────────

  private constructor(options: Pm2ManagerOptions = {}) {
    super();
    this.opts = {
      pm2Home: options.pm2Home ?? `${process.env.HOME ?? '/tmp'}/.pm2`,
      autoReconnect: options.autoReconnect ?? true,
      maxReconnectAttempts: options.maxReconnectAttempts ?? 5,
    };
    // Must be set before pm2 module loads its config paths
    process.env.PM2_HOME = this.opts.pm2Home;
  }

  /**
   * Returns the singleton instance. Pass options only on the first call.
   */
  static getInstance(options?: Pm2ManagerOptions): Pm2Manager {
    if (!Pm2Manager.instance) {
      Pm2Manager.instance = new Pm2Manager(options);
    }
    return Pm2Manager.instance;
  }

  // ── Connection ──────────────────────────────────────────────────────────────

  /**
   * Connect to the pm2 daemon (launches daemon if not running).
   * Safe to call multiple times — subsequent calls are no-ops.
   */
  async connect(): Promise<void> {
    if (this.connected) return;
    await new Promise<void>((resolve, reject) => {
      // `false` = do NOT run in no-daemon mode → daemon outlives this process
      pm2.connect(false, (err) => (err ? reject(err) : resolve()));
    });
    this.connected = true;
    this.reconnectAttempts = 0;
  }

  /**
   * Disconnect this client from the pm2 daemon.
   * The daemon and all managed processes keep running.
   */
  async disconnect(): Promise<void> {
    this.stopBus();
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.connected) {
      pm2.disconnect();
      this.connected = false;
    }
  }

  private async ensureConnected(): Promise<void> {
    if (!this.connected) await this.connect();
  }

  // ── Process Lifecycle ───────────────────────────────────────────────────────

  /** Start a new process (or bring an existing stopped process online). */
  async start(config: ProcessConfig): Promise<ProcessInfo> {
    await this.ensureConnected();
    return new Promise((resolve, reject) => {
      pm2.start(toStartOptions(config), (err, apps) => {
        if (err) return reject(err);
        const first = Array.isArray(apps) ? apps[0] : apps;
        resolve(toProcessInfo(first as pm2.ProcessDescription));
      });
    });
  }

  /** Stop a process (keeps it registered in pm2 list). */
  async stop(name: string): Promise<void> {
    await this.ensureConnected();
    return new Promise((resolve, reject) => {
      pm2.stop(name, (err) => (err ? reject(err) : resolve()));
    });
  }

  /**
   * Restart a process (hard restart — kills then re-starts).
   * For zero-downtime reload in cluster mode, use `reload()` instead.
   */
  async restart(name: string): Promise<void> {
    await this.ensureConnected();
    return new Promise((resolve, reject) => {
      pm2.restart(name, (err) => (err ? reject(err) : resolve()));
    });
  }

  /**
   * Graceful reload (zero-downtime) for cluster-mode processes.
   * Falls back to hard restart for fork-mode processes.
   */
  async reload(name: string): Promise<void> {
    await this.ensureConnected();
    return new Promise((resolve, reject) => {
      pm2.reload(name, (err) => (err ? reject(err) : resolve()));
    });
  }

  /** Stop and remove a process from pm2 entirely. */
  async delete(name: string): Promise<void> {
    await this.ensureConnected();
    return new Promise((resolve, reject) => {
      pm2.delete(name, (err) => (err ? reject(err) : resolve()));
    });
  }

  // ── Process Inspection ──────────────────────────────────────────────────────

  /** List all processes known to pm2. */
  async list(): Promise<ProcessInfo[]> {
    await this.ensureConnected();
    return new Promise((resolve, reject) => {
      pm2.list((err, list) => {
        if (err) return reject(err);
        resolve(list.map(toProcessInfo));
      });
    });
  }

  /** Describe a single process by name or pm_id. Returns null if not found. */
  async describe(name: string | number): Promise<ProcessInfo | null> {
    await this.ensureConnected();
    return new Promise((resolve, reject) => {
      pm2.describe(name as string, (err, list) => {
        if (err) return reject(err);
        if (!list?.length) return resolve(null);
        resolve(toProcessInfo(list[0] as pm2.ProcessDescription));
      });
    });
  }

  // ── Metrics ─────────────────────────────────────────────────────────────────

  /**
   * Fetch CPU & memory metrics on demand.
   * @param name Optional process name filter. Omit to get all processes.
   */
  async metrics(name?: string): Promise<ProcessMetrics[]> {
    const all = await this.list();
    const filtered = name ? all.filter((p) => p.name === name) : all;
    return filtered.map(({ pmId, pid, name: n, status, cpu, memory, uptime, restarts }) => ({
      pmId,
      pid,
      name: n,
      status,
      cpu,
      memory,
      uptime,
      restarts,
    }));
  }

  // ── Log Management ──────────────────────────────────────────────────────────

  /**
   * Flush (empty) log files for a process or all processes.
   * @param name Process name. Omit to flush all.
   */
  async flush(name?: string): Promise<void> {
    await this.ensureConnected();
    return new Promise((resolve, reject) => {
      const target = name ?? 'all';
      pm2ext.flush(target, (err) => (err ? reject(err) : resolve()));
    });
  }

  /**
   * Install and configure the pm2-logrotate module.
   * No sudo required — pm2 modules install per-user.
   *
   * @example
   *   await manager.configureLogRotation({ maxSize: '20M', retain: 14, compress: true });
   */
  async configureLogRotation(cfg: LogRotationConfig = {}): Promise<void> {
    await this.ensureConnected();
    const {
      maxSize = '10M',
      retain = 30,
      compress = false,
      rotateInterval = '0 0 * * *',
      workerInterval = '30',
    } = cfg;

    // Install module (idempotent)
    await new Promise<void>((resolve, reject) => {
      pm2ext.install('pm2-logrotate', (err) => (err ? reject(err) : resolve()));
    });

    // Set configuration values
    const setConfig = (key: string, value: string): Promise<void> =>
      new Promise((resolve, reject) => {
        pm2ext.set(`pm2-logrotate:${key}`, value, (err) => (err ? reject(err) : resolve()));
      });

    await Promise.all([
      setConfig('max_size', maxSize),
      setConfig('retain', String(retain)),
      setConfig('compress', String(compress)),
      setConfig('rotateInterval', rotateInterval),
      setConfig('workerInterval', workerInterval),
    ]);
  }

  // ── Event Bus ───────────────────────────────────────────────────────────────

  /**
   * Connect to the pm2 event bus and start forwarding events through
   * this EventEmitter. Call once; subsequent calls are no-ops.
   *
   * Supported events: `'process:event'`, `'log:out'`, `'log:err'`
   *
   * @example
   *   await manager.startEventBus();
   *   manager.on('process:event', (e) => console.log(e));
   */
  async startEventBus(): Promise<void> {
    if (this.bus) return;
    await this.ensureConnected();
    this.bus = await new Promise((resolve, reject) => {
      pm2.launchBus((err, bus) => (err ? reject(err) : resolve(bus)));
    });

    const busEvents: BusEvent[] = ['process:event', 'log:out', 'log:err'];
    for (const ev of busEvents) {
      this.bus.on(ev, (packet: Record<string, unknown>) => {
        const parsed = toBusEvent(ev, packet);
        this.emit(ev, parsed);
      });
    }

    this.bus.on('close', () => this.handleBusClose());
    this.bus.on('error', (err: Error) => this.emit('error', err));
  }

  private stopBus(): void {
    if (this.bus) {
      try {
        this.bus.close();
      } catch (_) {
        /* ignore */
      }
      this.bus = null;
    }
  }

  private handleBusClose(): void {
    this.bus = null;
    if (!this.opts.autoReconnect) return;
    if (this.reconnectAttempts >= this.opts.maxReconnectAttempts) {
      this.emit('error', new Error(`pm2 reconnect failed after ${this.reconnectAttempts} attempts`));
      return;
    }

    const delay = Math.min(500 * 2 ** this.reconnectAttempts, 30_000);
    this.reconnectAttempts++;

    this.reconnectTimer = setTimeout(async () => {
      try {
        this.connected = false;
        await this.connect();
        await this.startEventBus();
        this.emit('reconnect');
      } catch (err) {
        this.emit('error', err instanceof Error ? err : new Error(String(err)));
      }
    }, delay);
  }

  // ── Typed `on` override for IDE auto-complete ────────────────────────────────

  on<K extends keyof Pm2ManagerEvents>(event: K, listener: Pm2ManagerEvents[K]): this;
  on(event: string, listener: (...args: unknown[]) => void): this;
  on(event: string, listener: (...args: unknown[]) => void): this {
    return super.on(event, listener);
  }

  once<K extends keyof Pm2ManagerEvents>(event: K, listener: Pm2ManagerEvents[K]): this;
  once(event: string, listener: (...args: unknown[]) => void): this;
  once(event: string, listener: (...args: unknown[]) => void): this {
    return super.once(event, listener);
  }

  off<K extends keyof Pm2ManagerEvents>(event: K, listener: Pm2ManagerEvents[K]): this;
  off(event: string, listener: (...args: unknown[]) => void): this;
  off(event: string, listener: (...args: unknown[]) => void): this {
    return super.off(event, listener);
  }
}
