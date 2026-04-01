import pm2 from 'pm2';
import { PM2Error, PM2ErrorCode } from './types';
import type { PM2ManagerOptions } from './types';

const DEFAULT_RECONNECT_DELAY_MS = 1000;
const DEFAULT_MAX_RECONNECT_ATTEMPTS = 5;
const BACKOFF_MULTIPLIER = 2;

export class Connection {
  #connected = false;
  #connecting = false;
  #reconnectDelayMs: number;
  #maxReconnectAttempts: number;

  constructor(options?: PM2ManagerOptions) {
    this.#reconnectDelayMs = options?.reconnectDelayMs ?? DEFAULT_RECONNECT_DELAY_MS;
    this.#maxReconnectAttempts = options?.maxReconnectAttempts ?? DEFAULT_MAX_RECONNECT_ATTEMPTS;

    if (options?.pm2Home) {
      process.env['PM2_HOME'] = options.pm2Home;
    }
  }

  get isConnected(): boolean {
    return this.#connected;
  }

  /** Connect to PM2 daemon. Idempotent — safe to call multiple times. */
  async connect(): Promise<void> {
    if (this.#connected) return;
    if (this.#connecting) return;

    this.#connecting = true;
    try {
      await this.#connectWithRetry();
      this.#connected = true;
    } finally {
      this.#connecting = false;
    }
  }

  /** Disconnect from PM2 daemon. */
  async disconnect(): Promise<void> {
    if (!this.#connected) return;
    pm2.disconnect();
    this.#connected = false;
  }

  /** Guard — throws if not connected. Call at the top of every operation. */
  ensureConnected(): void {
    if (!this.#connected) {
      throw new PM2Error(
        PM2ErrorCode.DAEMON_NOT_CONNECTED,
        'Not connected to PM2 daemon. Call connect() first.',
      );
    }
  }

  /** Expose the raw pm2 module for internal use. */
  get pm2(): typeof pm2 {
    return pm2;
  }

  async #connectWithRetry(): Promise<void> {
    let attempt = 0;
    let delay = this.#reconnectDelayMs;

    while (attempt < this.#maxReconnectAttempts) {
      try {
        await this.#rawConnect();
        return;
      } catch (err: unknown) {
        attempt++;
        if (attempt >= this.#maxReconnectAttempts) {
          const message = err instanceof Error ? err.message : String(err);
          throw new PM2Error(
            PM2ErrorCode.CONNECTION_FAILED,
            `Failed to connect after ${attempt} attempts: ${message}`,
          );
        }
        await this.#sleep(delay);
        delay *= BACKOFF_MULTIPLIER;
      }
    }
  }

  #rawConnect(): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      // false = daemon mode (process survives parent exit)
      pm2.connect(false, (err: Error | null) => {
        if (err) {
          reject(err);
        } else {
          resolve();
        }
      });
    });
  }

  #sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}
