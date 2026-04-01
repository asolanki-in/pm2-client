export type ExecMode = 'fork' | 'cluster';

export type ProcessStatus =
  | 'online'
  | 'stopping'
  | 'stopped'
  | 'launching'
  | 'errored'
  | 'one-launch-status';

export type BusEvent = 'process:event' | 'log:out' | 'log:err';

// ─── Process Configuration ────────────────────────────────────────────────────

export interface ProcessConfig {
  /** Unique process name (used as identifier for stop/restart/delete). */
  name: string;
  /** Absolute or relative path to the entry script. */
  script: string;
  args?: string | string[];
  cwd?: string;
  env?: Record<string, string>;
  /** Number of instances. Use 'max' for all CPU cores (cluster mode only). */
  instances?: number | 'max';
  execMode?: ExecMode;
  watch?: boolean | string[];

  // ── Restart Policy ──────────────────────────────────────────────────────────
  /** Auto-restart on crash. Default: true */
  autorestart?: boolean;
  /** Max consecutive restarts before marking errored. Default: 10 */
  maxRestarts?: number;
  /** Minimum uptime (ms) before a restart is counted. Default: 1000 */
  minUptime?: number;
  /** Delay (ms) between restarts. Default: 0 */
  restartDelay?: number;
  /** Restart when RSS exceeds this (e.g. '512M'). */
  maxMemoryRestart?: string;

  // ── Logging ─────────────────────────────────────────────────────────────────
  /** Path for stdout logs. Defaults to PM2_HOME/logs/<name>-out.log */
  outFile?: string;
  /** Path for stderr logs. Defaults to PM2_HOME/logs/<name>-error.log */
  errorFile?: string;
  /** Date format prefix on each log line. Default: 'YYYY-MM-DD HH:mm:ss Z' */
  logDateFormat?: string;
  /** Merge stdout/stderr into a single file. Default: false */
  mergeLog?: boolean;
  /** Disable log files entirely. Default: false */
  disableLogs?: boolean;

  // ── Node-specific ───────────────────────────────────────────────────────────
  nodeArgs?: string | string[];
  /** Custom interpreter (e.g. 'python', 'ts-node'). Defaults to 'node'. */
  interpreter?: string;
  interpreterArgs?: string | string[];

  /** ms to wait for process to be ready before considering it failed. Default: 3000 */
  listenTimeout?: number;
  /** ms to wait for graceful shutdown before SIGKILL. Default: 1600 */
  killTimeout?: number;
}

// ─── Runtime Info ─────────────────────────────────────────────────────────────

export interface ProcessInfo {
  pmId: number;
  pid: number;
  name: string;
  status: ProcessStatus;
  cpu: number;       // percentage  0-100
  memory: number;    // bytes
  uptime: number;    // ms since last start
  restarts: number;
  createdAt: number; // epoch ms
  autorestart: boolean;
  script: string;
  cwd: string;
  execMode: ExecMode;
  instances: number;
  logFile: string;
  errorFile: string;
}

export interface ProcessMetrics {
  pmId: number;
  pid: number;
  name: string;
  status: ProcessStatus;
  cpu: number;
  memory: number;
  uptime: number;
  restarts: number;
}

// ─── Events ───────────────────────────────────────────────────────────────────

export interface ProcessEventData {
  type: BusEvent;
  process: {
    name: string;
    pmId: number;
    pid: number;
    status: ProcessStatus;
  };
  data?: unknown;
  at: number;
}

// ─── Manager Options ──────────────────────────────────────────────────────────

export interface Pm2ManagerOptions {
  /**
   * Override PM2_HOME directory. Useful for no-sudo installs or isolating
   * multiple pm2 daemons per user. Default: ~/.pm2
   */
  pm2Home?: string;
  /**
   * Automatically attempt to reconnect to pm2 daemon on connection loss.
   * Default: true
   */
  autoReconnect?: boolean;
  /** Max reconnect attempts before emitting a fatal error. Default: 5 */
  maxReconnectAttempts?: number;
}

export interface LogRotationConfig {
  /** Max log size before rotation (e.g. '10M'). Default: '10M' */
  maxSize?: string;
  /** Number of rotated files to retain. Default: 30 */
  retain?: number;
  /** Compress rotated files with gzip. Default: false */
  compress?: boolean;
  /** Rotation schedule cron expression. Default: '0 0 * * *' (daily midnight) */
  workerInterval?: string;
  rotateInterval?: string;
}

// ─── Typed EventEmitter interface ────────────────────────────────────────────

export interface Pm2ManagerEvents {
  'process:event': (event: ProcessEventData) => void;
  'log:out': (event: ProcessEventData) => void;
  'log:err': (event: ProcessEventData) => void;
  reconnect: () => void;
  error: (err: Error) => void;
}
