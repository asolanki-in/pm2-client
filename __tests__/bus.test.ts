import { Bus } from '../src/bus';
import { PM2Error, PM2ErrorCode } from '../src/types';
import type { Connection } from '../src/connection';
import type { PM2BusEvent } from '../src/types';

function createMockBus() {
  const handlers: Record<string, Function[]> = {};
  return {
    on(event: string, handler: Function) {
      if (!handlers[event]) handlers[event] = [];
      handlers[event].push(handler);
      return this;
    },
    close: jest.fn(),
    emit(event: string, data: unknown) {
      (handlers[event] ?? []).forEach((h) => h(data));
    },
  };
}

function createMockConnection(launchBusImpl?: Function): Connection {
  const mockBus = createMockBus();
  return {
    isConnected: true,
    ensureConnected: jest.fn(),
    pm2: {
      launchBus: launchBusImpl ?? jest.fn((cb: Function) => cb(null, mockBus)),
    },
    _mockBus: mockBus,
  } as unknown as Connection & { _mockBus: ReturnType<typeof createMockBus> };
}

describe('Bus', () => {
  let conn: Connection & { _mockBus: ReturnType<typeof createMockBus> };
  let bus: Bus;

  beforeEach(() => {
    conn = createMockConnection() as Connection & { _mockBus: ReturnType<typeof createMockBus> };
    bus = new Bus(conn);
  });

  afterEach(() => {
    bus.close();
  });

  it('subscribes to process:event and receives data', (done) => {
    const testEvent: PM2BusEvent = {
      process: { name: 'app', pm_id: 0 },
      event: 'restart',
      at: Date.now(),
    };

    bus.on('process:event', (evt) => {
      expect(evt).toEqual(testEvent);
      done();
    });

    // Simulate pm2 bus emitting an event
    setTimeout(() => conn._mockBus.emit('process:event', testEvent), 10);
  });

  it('subscribes to log:out events', (done) => {
    const testEvent: PM2BusEvent = {
      process: { name: 'app', pm_id: 0 },
      event: 'log:out',
      data: 'hello world',
      at: Date.now(),
    };

    bus.on('log:out', (evt) => {
      expect(evt.data).toBe('hello world');
      done();
    });

    setTimeout(() => conn._mockBus.emit('log:out', testEvent), 10);
  });

  it('unsubscribes with off()', () => {
    const handler = jest.fn();
    bus.on('log:err', handler);
    bus.off('log:err', handler);

    conn._mockBus.emit('log:err', {
      process: { name: 'x', pm_id: 0 },
      event: 'log:err',
      at: Date.now(),
    });

    // Handler should not be called after off()
    expect(handler).not.toHaveBeenCalled();
  });

  it('guards against disconnected state', () => {
    const disconnected = {
      isConnected: false,
      ensureConnected: jest.fn(() => {
        throw new PM2Error(PM2ErrorCode.DAEMON_NOT_CONNECTED, 'not connected');
      }),
      pm2: { launchBus: jest.fn() },
    } as unknown as Connection;

    const b = new Bus(disconnected);
    expect(() => b.on('process:event', jest.fn())).toThrow(PM2Error);
  });

  it('close() stops the bus and removes listeners', () => {
    bus.on('process:event', jest.fn());
    bus.close();

    // Should not throw on double-close
    expect(() => bus.close()).not.toThrow();
  });
});
