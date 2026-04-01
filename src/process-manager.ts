import type { Connection } from './connection';
import {
  PM2Error,
  PM2ErrorCode,
  type ProcessConfig,
  type ProcessInfo,
  type ProcessStatus,
  type PM2RawProcessDescription,
} from './types';

export class ProcessManager {
  readonly #connection: Connection;

  constructor(connection: Connection) {
    this.#connection = connection;
  }

  /** Start a new process with the given configuration. */
  async start(config: ProcessConfig): Promise<ProcessInfo> {
    this.#connection.ensureConnected();

    const startOptions = {
      name: config.name,
      script: config.script,
      args: config.args ? [...config.args] : undefined,
      cwd: config.cwd,
      interpreter: config.interpreter,
      env: config.env ? { ...config.env } : undefined,
      instances: config.instances,
      exec_mode: config.exec_mode,
      autorestart: config.restart_policy?.autorestart,
      max_restarts: config.restart_policy?.max_restarts,
      restart_delay: config.restart_policy?.restart_delay,
      max_memory_restart: config.restart_policy?.max_memory_restart,
      output: config.log?.out_file,
      error: config.log?.error_file,
      log_date_format: config.log?.log_date_format,
      merge_logs: config.log?.merge_logs,
    };

    return new Promise<ProcessInfo>((resolve, reject) => {
      this.#connection.pm2.start(startOptions, (err, proc) => {
        if (err) {
          reject(
            new PM2Error(PM2ErrorCode.START_FAILED, err.message, config.name),
          );
          return;
        }

        const raw = Array.isArray(proc) ? proc[0] : proc;
        resolve(mapRawToProcessInfo(raw as PM2RawProcessDescription));
      });
    });
  }

  /** Stop a process by name. */
  async stop(name: string): Promise<void> {
    this.#connection.ensureConnected();

    return new Promise<void>((resolve, reject) => {
      this.#connection.pm2.stop(name, (err) => {
        if (err) {
          reject(new PM2Error(PM2ErrorCode.STOP_FAILED, err.message, name));
          return;
        }
        resolve();
      });
    });
  }

  /** Restart a process by name. */
  async restart(name: string): Promise<void> {
    this.#connection.ensureConnected();

    return new Promise<void>((resolve, reject) => {
      this.#connection.pm2.restart(name, (err) => {
        if (err) {
          reject(new PM2Error(PM2ErrorCode.RESTART_FAILED, err.message, name));
          return;
        }
        resolve();
      });
    });
  }

  /** Delete a process from PM2 entirely. */
  async delete(name: string): Promise<void> {
    this.#connection.ensureConnected();

    return new Promise<void>((resolve, reject) => {
      this.#connection.pm2.delete(name, (err) => {
        if (err) {
          reject(new PM2Error(PM2ErrorCode.DELETE_FAILED, err.message, name));
          return;
        }
        resolve();
      });
    });
  }

  /** List all managed processes. */
  async list(): Promise<ReadonlyArray<ProcessInfo>> {
    this.#connection.ensureConnected();

    return new Promise<ReadonlyArray<ProcessInfo>>((resolve, reject) => {
      this.#connection.pm2.list((err, list) => {
        if (err) {
          reject(new PM2Error(PM2ErrorCode.LIST_FAILED, err.message));
          return;
        }
        resolve(
          (list as ReadonlyArray<PM2RawProcessDescription>).map(mapRawToProcessInfo),
        );
      });
    });
  }

  /** Describe a single process by name. */
  async describe(name: string): Promise<ProcessInfo> {
    this.#connection.ensureConnected();

    return new Promise<ProcessInfo>((resolve, reject) => {
      this.#connection.pm2.describe(name, (err, descList) => {
        if (err) {
          reject(new PM2Error(PM2ErrorCode.DESCRIBE_FAILED, err.message, name));
          return;
        }

        const raw = descList as ReadonlyArray<PM2RawProcessDescription>;
        if (raw.length === 0) {
          reject(
            new PM2Error(
              PM2ErrorCode.PROCESS_NOT_FOUND,
              `Process "${name}" not found`,
              name,
            ),
          );
          return;
        }

        resolve(mapRawToProcessInfo(raw[0]));
      });
    });
  }
}

function mapRawToProcessInfo(raw: PM2RawProcessDescription): ProcessInfo {
  const env = raw.pm2_env;
  const monit = raw.monit;

  return {
    pm_id: raw.pm_id ?? -1,
    name: raw.name ?? 'unknown',
    status: (env?.status as ProcessStatus) ?? 'stopped',
    pid: raw.pid ?? null,
    cpu: monit?.cpu ?? 0,
    memory: monit?.memory ?? 0,
    uptime: env?.pm_uptime ? Date.now() - env.pm_uptime : null,
    restarts: env?.restart_time ?? 0,
    created_at: env?.created_at ?? null,
  };
}
