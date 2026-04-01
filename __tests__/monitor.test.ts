import { Monitor } from '../src/monitor';
import { PM2Error, PM2ErrorCode } from '../src/types';
import type { Connection } from '../src/connection';

function createMockConnection(): Connection {
  return {
    isConnected: true,
    ensureConnected: jest.fn(),
    pm2: {
      describe: jest.fn(),
    },
  } as unknown as Connection;
}

describe('Monitor', () => {
  let conn: Connection;
  let monitor: Monitor;

  beforeEach(() => {
    conn = createMockConnection();
    monitor = new Monitor(conn);
  });

  describe('getMetrics', () => {
    it('returns cpu and memory for a process', async () => {
      (conn.pm2.describe as jest.Mock).mockImplementation((_name: string, cb: Function) => {
        cb(null, [{
          monit: { cpu: 12.5, memory: 104_857_600 },
        }]);
      });

      const metrics = await monitor.getMetrics('my-app');
      expect(metrics.cpu).toBe(12.5);
      expect(metrics.memory).toBe(104_857_600);
    });

    it('returns zeros when monit is absent', async () => {
      (conn.pm2.describe as jest.Mock).mockImplementation((_name: string, cb: Function) => {
        cb(null, [{ monit: undefined }]);
      });

      const metrics = await monitor.getMetrics('my-app');
      expect(metrics.cpu).toBe(0);
      expect(metrics.memory).toBe(0);
    });

    it('rejects with PROCESS_NOT_FOUND on empty result', async () => {
      (conn.pm2.describe as jest.Mock).mockImplementation((_name: string, cb: Function) => {
        cb(null, []);
      });

      await expect(monitor.getMetrics('ghost'))
        .rejects
        .toMatchObject({ code: PM2ErrorCode.PROCESS_NOT_FOUND });
    });

    it('rejects with METRICS_FAILED on error', async () => {
      (conn.pm2.describe as jest.Mock).mockImplementation((_name: string, cb: Function) => {
        cb(new Error('describe failed'));
      });

      await expect(monitor.getMetrics('x'))
        .rejects
        .toMatchObject({ code: PM2ErrorCode.METRICS_FAILED });
    });

    it('guards against disconnected state', async () => {
      const disconnected = {
        isConnected: false,
        ensureConnected: jest.fn(() => {
          throw new PM2Error(PM2ErrorCode.DAEMON_NOT_CONNECTED, 'not connected');
        }),
        pm2: { describe: jest.fn() },
      } as unknown as Connection;

      const m = new Monitor(disconnected);
      await expect(m.getMetrics('x'))
        .rejects
        .toMatchObject({ code: PM2ErrorCode.DAEMON_NOT_CONNECTED });
    });
  });
});
