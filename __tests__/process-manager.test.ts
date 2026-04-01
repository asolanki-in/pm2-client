import { ProcessManager } from '../src/process-manager';
import { PM2Error, PM2ErrorCode } from '../src/types';
import type { Connection } from '../src/connection';

function createMockConnection(overrides: Partial<Connection> = {}): Connection {
  return {
    isConnected: true,
    ensureConnected: jest.fn(),
    pm2: {
      start: jest.fn(),
      stop: jest.fn(),
      restart: jest.fn(),
      delete: jest.fn(),
      list: jest.fn(),
      describe: jest.fn(),
    },
    ...overrides,
  } as unknown as Connection;
}

const RAW_PROCESS = {
  pm_id: 0,
  name: 'test-app',
  pid: 1234,
  pm2_env: {
    status: 'online',
    pm_uptime: Date.now() - 5000,
    restart_time: 0,
    created_at: Date.now(),
  },
  monit: { cpu: 1.5, memory: 50_000_000 },
};

describe('ProcessManager', () => {
  let conn: Connection;
  let pm: ProcessManager;

  beforeEach(() => {
    conn = createMockConnection();
    pm = new ProcessManager(conn);
  });

  describe('start', () => {
    it('resolves with ProcessInfo on success', async () => {
      (conn.pm2.start as jest.Mock).mockImplementation((_opts: unknown, cb: Function) => {
        cb(null, [RAW_PROCESS]);
      });

      const info = await pm.start({ name: 'test-app', script: 'app.js' });

      expect(info.name).toBe('test-app');
      expect(info.status).toBe('online');
      expect(info.pm_id).toBe(0);
      expect(info.pid).toBe(1234);
    });

    it('rejects with PM2Error on failure', async () => {
      (conn.pm2.start as jest.Mock).mockImplementation((_opts: unknown, cb: Function) => {
        cb(new Error('script not found'));
      });

      await expect(pm.start({ name: 'bad', script: 'nope.js' }))
        .rejects
        .toThrow(PM2Error);

      await expect(pm.start({ name: 'bad', script: 'nope.js' }))
        .rejects
        .toMatchObject({ code: PM2ErrorCode.START_FAILED });
    });

    it('passes restart policy and log config to pm2', async () => {
      (conn.pm2.start as jest.Mock).mockImplementation((opts: Record<string, unknown>, cb: Function) => {
        expect(opts['max_restarts']).toBe(5);
        expect(opts['restart_delay']).toBe(1000);
        expect(opts['output']).toBe('/tmp/out.log');
        cb(null, [RAW_PROCESS]);
      });

      await pm.start({
        name: 'test-app',
        script: 'app.js',
        restart_policy: { max_restarts: 5, restart_delay: 1000 },
        log: { out_file: '/tmp/out.log' },
      });
    });

    it('guards against disconnected state', async () => {
      const disconnected = createMockConnection({
        ensureConnected: jest.fn(() => {
          throw new PM2Error(PM2ErrorCode.DAEMON_NOT_CONNECTED, 'not connected');
        }),
      } as unknown as Partial<Connection>);
      const mgr = new ProcessManager(disconnected);

      await expect(mgr.start({ name: 'x', script: 'x.js' }))
        .rejects
        .toMatchObject({ code: PM2ErrorCode.DAEMON_NOT_CONNECTED });
    });
  });

  describe('stop', () => {
    it('resolves on success', async () => {
      (conn.pm2.stop as jest.Mock).mockImplementation((_name: string, cb: Function) => cb(null));
      await expect(pm.stop('test-app')).resolves.toBeUndefined();
    });

    it('rejects with STOP_FAILED', async () => {
      (conn.pm2.stop as jest.Mock).mockImplementation((_name: string, cb: Function) => {
        cb(new Error('not running'));
      });
      await expect(pm.stop('test-app')).rejects.toMatchObject({ code: PM2ErrorCode.STOP_FAILED });
    });
  });

  describe('restart', () => {
    it('resolves on success', async () => {
      (conn.pm2.restart as jest.Mock).mockImplementation((_name: string, cb: Function) => cb(null));
      await expect(pm.restart('test-app')).resolves.toBeUndefined();
    });

    it('rejects with RESTART_FAILED', async () => {
      (conn.pm2.restart as jest.Mock).mockImplementation((_name: string, cb: Function) => {
        cb(new Error('failed'));
      });
      await expect(pm.restart('x')).rejects.toMatchObject({ code: PM2ErrorCode.RESTART_FAILED });
    });
  });

  describe('delete', () => {
    it('resolves on success', async () => {
      (conn.pm2.delete as jest.Mock).mockImplementation((_name: string, cb: Function) => cb(null));
      await expect(pm.delete('test-app')).resolves.toBeUndefined();
    });

    it('rejects with DELETE_FAILED', async () => {
      (conn.pm2.delete as jest.Mock).mockImplementation((_name: string, cb: Function) => {
        cb(new Error('not found'));
      });
      await expect(pm.delete('x')).rejects.toMatchObject({ code: PM2ErrorCode.DELETE_FAILED });
    });
  });

  describe('list', () => {
    it('returns array of ProcessInfo', async () => {
      (conn.pm2.list as jest.Mock).mockImplementation((cb: Function) => {
        cb(null, [RAW_PROCESS, { ...RAW_PROCESS, pm_id: 1, name: 'other' }]);
      });

      const result = await pm.list();
      expect(result).toHaveLength(2);
      expect(result[0].name).toBe('test-app');
      expect(result[1].name).toBe('other');
    });

    it('rejects with LIST_FAILED', async () => {
      (conn.pm2.list as jest.Mock).mockImplementation((cb: Function) => {
        cb(new Error('daemon error'));
      });
      await expect(pm.list()).rejects.toMatchObject({ code: PM2ErrorCode.LIST_FAILED });
    });
  });

  describe('describe', () => {
    it('returns ProcessInfo for a named process', async () => {
      (conn.pm2.describe as jest.Mock).mockImplementation((_name: string, cb: Function) => {
        cb(null, [RAW_PROCESS]);
      });

      const info = await pm.describe('test-app');
      expect(info.name).toBe('test-app');
      expect(info.cpu).toBe(1.5);
    });

    it('rejects with PROCESS_NOT_FOUND when empty', async () => {
      (conn.pm2.describe as jest.Mock).mockImplementation((_name: string, cb: Function) => {
        cb(null, []);
      });

      await expect(pm.describe('ghost'))
        .rejects
        .toMatchObject({ code: PM2ErrorCode.PROCESS_NOT_FOUND });
    });

    it('rejects with DESCRIBE_FAILED on error', async () => {
      (conn.pm2.describe as jest.Mock).mockImplementation((_name: string, cb: Function) => {
        cb(new Error('describe failed'));
      });
      await expect(pm.describe('x')).rejects.toMatchObject({ code: PM2ErrorCode.DESCRIBE_FAILED });
    });
  });
});
