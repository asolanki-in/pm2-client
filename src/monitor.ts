import type { Connection } from './connection';
import {
  PM2Error,
  PM2ErrorCode,
  type ProcessMetrics,
  type PM2RawProcessDescription,
} from './types';

export class Monitor {
  readonly #connection: Connection;

  constructor(connection: Connection) {
    this.#connection = connection;
  }

  /** Pull current CPU and memory for a named process. Caller controls frequency. */
  async getMetrics(name: string): Promise<ProcessMetrics> {
    this.#connection.ensureConnected();

    return new Promise<ProcessMetrics>((resolve, reject) => {
      this.#connection.pm2.describe(name, (err, descList) => {
        if (err) {
          reject(new PM2Error(PM2ErrorCode.METRICS_FAILED, err.message, name));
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

        const monit = raw[0].monit;
        resolve({
          cpu: monit?.cpu ?? 0,
          memory: monit?.memory ?? 0,
        });
      });
    });
  }
}
