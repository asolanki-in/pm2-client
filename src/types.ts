import type { EventEmitter } from 'events';

// ── Error Codes ──────────────────────────────────────────────────────

export const PM2ErrorCode = {
  DAEMON_NOT_CONNECTED: 'DAEMON_NOT_CONNECTED',
  PROCESS_NOT_FOUND: 'PROCESS_NOT_FOUND',
  START_FAILED: 'START_FAILED',
  STOP_FAILED: 'STOP_FAILED',
  RESTART_FAILED: 'RESTART_FAILED',
  DELETE_FAILED: 'DELETE_FAILED',
  LIST_FAILED: 'LIST_FAILED',
  DESCRIBE_FAILED: 'DESCRIBE_FAILED',
  METRICS_FAILED: 'METRICS_FAILED',
  BUS_DISCONNECTED: 'BUS_DISCONNECTED',
  BUS_LAUNCH_FAILED: 'BUS_LAUNCH_FAILED',
  LOG_ROTATE_FAILED: 'LOG_ROTATE_FAILED',
  CONNECTION_FAILED: 'CONNECTION_FAILED',
} as const;

export type PM2ErrorCodeType = typeof PM2ErrorCode[keyof typeof PM2ErrorCode];

// ── Custom Error ─────────────────────────────────────────────────────

export class PM2Error extends Error {
  readonly code: PM2ErrorCodeType;
  readonly processName?: string;

  constructor(code: PM2ErrorCodeType, message: string, processName?: string) {
    super(message);
    this.name = 'PM2Error';
    this.code = code;
    this.processName = processName;
  }
}

// ── Restart Policy ───────────────────────────────────────────────────

export interface RestartPolicy {
  readonly autorestart?: boolean;
  readonly max_restarts?: number;
  readonly restart_delay?: number;
  readonly max_memory_restart?: string;
}

// ── Log Config ───────────────────────────────────────────────────────

export interface LogConfig {
  readonly out_file?: string;
  readonly error_file?: string;
  readonly log_date_format?: string;
  readonly merge_logs?: boolean;
}

// ── Process Config (input to start) ─────────────────────────────────

export interface ProcessConfig {
  readonly name: string;
  readonly script: string;
  readonly args?: ReadonlyArray<string>;
  readonly cwd?: string;
  readonly interpreter?: string;
  readonly env?: Readonly<Record<string, string>>;
  readonly instances?: number;
  readonly exec_mode?: 'fork' | 'cluster';
  readonly restart_policy?: RestartPolicy;
  readonly log?: LogConfig;
}

// ── Process Info (output of list/describe) ──────────────────────────

export interface ProcessInfo {
  readonly pm_id: number;
  readonly name: string;
  readonly status: ProcessStatus;
  readonly pid: number | null;
  readonly cpu: number;
  readonly memory: number;
  readonly uptime: number | null;
  readonly restarts: number;
  readonly created_at: number | null;
}

export type ProcessStatus =
  | 'online'
  | 'stopping'
  | 'stopped'
  | 'launching'
  | 'errored'
  | 'one-launch-status';

// ── Process Metrics (output of getMetrics) ──────────────────────────

export interface ProcessMetrics {
  readonly cpu: number;
  readonly memory: number;
}

// ── Event Bus ────────────────────────────────────────────────────────

export type PM2EventType = 'process:event' | 'log:out' | 'log:err';

export interface PM2BusEvent {
  readonly process: {
    readonly name: string;
    readonly pm_id: number;
  };
  readonly event: string;
  readonly data?: unknown;
  readonly at: number;
}

// ── Manager Options ──────────────────────────────────────────────────

export interface PM2ManagerOptions {
  readonly pm2Home?: string;
  readonly reconnectDelayMs?: number;
  readonly maxReconnectAttempts?: number;
}

// ── PM2 raw types (subset used internally) ──────────────────────────

export interface PM2RawProcessDescription {
  pm_id?: number;
  name?: string;
  pm2_env?: {
    status?: string;
    pm_uptime?: number;
    restart_time?: number;
    created_at?: number;
    [key: string]: unknown;
  };
  pid?: number;
  monit?: {
    cpu?: number;
    memory?: number;
  };
}

export interface PM2Bus extends EventEmitter {
  on(event: string, handler: (...args: ReadonlyArray<unknown>) => void): this;
  close(): void;
}
