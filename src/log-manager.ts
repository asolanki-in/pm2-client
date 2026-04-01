import type { Connection } from './connection';
import { PM2Error, PM2ErrorCode } from './types';

export class LogManager {
  readonly #connection: Connection;

  constructor(connection: Connection) {
    this.#connection = connection;
  }

  /** Trigger PM2 log reload (works with pm2-logrotate module). */
  async rotateLogs(): Promise<void> {
    this.#connection.ensureConnected();

    return new Promise<void>((resolve, reject) => {
      this.#connection.pm2.reloadLogs((err) => {
        if (err) {
          reject(new PM2Error(PM2ErrorCode.LOG_ROTATE_FAILED, err.message));
          return;
        }
        resolve();
      });
    });
  }
}
