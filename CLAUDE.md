# PM2 Wrapper — Claude Project Context

## Role
You are a senior TypeScript/Node.js engineer (20+ years, ex-Google/Microsoft/Apple).
Write production-grade, clean, minimal code. No unnecessary abstractions. No comments on obvious logic.

---

## Project Goal
Build a TypeScript wrapper around the `pm2` npm package to manage long-running processes in a constrained, no-sudo environment. The wrapper is consumed as a library by other Node.js applications.

---

## Hard Constraints

| Constraint | Rule |
|---|---|
| No sudo | PM2 installed locally via `npm i pm2` — use `./node_modules/.bin/pm2` |
| Parent app can die | Always use daemon mode: `pm2.connect(false)` — NEVER `noDaemonMode: true` |
| Low resource env | No polling loops. No interval timers owned by wrapper. Pull-based monitoring only |
| No global pm2 | Never assume pm2 is globally installed |
| TypeScript strict | `"strict": true` in tsconfig. All types explicit. No `any` |
| No test code in src | Tests in `__tests__/` only |
| Single responsibility | Each file owns one concern only |

---

## Functional Requirements

### Process Lifecycle
- `start(config: ProcessConfig)` — start a named process
- `stop(name: string)` — stop by name or id
- `restart(name: string)` — restart by name or id
- `delete(name: string)` — remove from pm2 entirely
- `list()` — get all managed processes
- `describe(name: string)` — get single process detail

### Restart Behaviour (per process config)
- `autorestart: boolean` — enable/disable restart on crash
- `max_restarts: number` — cap restart attempts to avoid loops
- `restart_delay: number` — ms cooldown between restarts
- `max_memory_restart: string` — e.g. `"300M"` — restart on memory breach

### Monitoring (on-demand, pull-based)
- `getMetrics(name: string)` — returns CPU % and memory bytes snapshot
- Caller controls when/how often to call this — wrapper never polls

### Event Bus
- `on(event, handler)` — subscribe to pm2 bus events
- `off(event, handler)` — unsubscribe
- Internal single `launchBus()` connection, multiplexed via Node EventEmitter
- Typed events: `process:event`, `log:out`, `log:err`
- Auto-reconnect bus on disconnect

### Log Management
- Per-process log paths: `out_file`, `error_file` in ProcessConfig
- `log_date_format` for structured timestamps
- `rotateLogs()` — wraps `pm2.reloadLogs()`
- Recommend `pm2-logrotate` module (installed via pm2, no sudo needed)

### Connection Management
- Singleton daemon connection — one per consuming app lifetime
- `connect()` — idempotent, safe to call multiple times
- `disconnect()` — only on graceful SIGTERM/SIGINT
- Exponential backoff reconnect if daemon drops unexpectedly

---

## Module File Structure

```
pm2-wrapper/
├── src/
│   ├── types.ts              # All interfaces, enums, error types
│   ├── connection.ts         # Singleton PM2 daemon connection + reconnect logic
│   ├── process-manager.ts    # start / stop / restart / delete / list / describe
│   ├── monitor.ts            # getMetrics() — on-demand CPU/mem pull
│   ├── bus.ts                # launchBus wrapper + EventEmitter multiplexer
│   ├── log-manager.ts        # rotateLogs()
│   └── index.ts              # Public API — re-exports, PM2Manager class
├── __tests__/
│   ├── process-manager.test.ts
│   ├── monitor.test.ts
│   └── bus.test.ts
├── package.json
├── tsconfig.json
└── CLAUDE.md                 # This file
```

---

## Types to Define (`types.ts`)

```ts
ProcessConfig         // Input to start()
ProcessInfo           // Output of list() / describe()
ProcessMetrics        // Output of getMetrics() — { cpu: number, memory: number }
PM2Event              // Union type for bus events
PM2ManagerOptions     // Constructor options (pm2 home path, max_restarts default, etc.)
PM2Error              // Custom error class with code + process name context
RestartPolicy         // { autorestart, max_restarts, restart_delay, max_memory_restart }
LogConfig             // { out_file, error_file, log_date_format, merge_logs }
```

---

## Public API (`index.ts`)

```ts
class PM2Manager {
  constructor(options?: PM2ManagerOptions)

  connect(): Promise<void>
  disconnect(): Promise<void>

  start(config: ProcessConfig): Promise<ProcessInfo>
  stop(name: string): Promise<void>
  restart(name: string): Promise<void>
  delete(name: string): Promise<void>
  list(): Promise<ProcessInfo[]>
  describe(name: string): Promise<ProcessInfo>

  getMetrics(name: string): Promise<ProcessMetrics>
  rotateLogs(): Promise<void>

  on(event: PM2Event, handler: Function): void
  off(event: PM2Event, handler: Function): void
}
```

---

## Error Handling Rules
- All pm2 API callbacks converted to Promises via `util.promisify` or manual wrapping
- Throw typed `PM2Error` with `code` (e.g. `PROCESS_NOT_FOUND`, `DAEMON_NOT_CONNECTED`, `BUS_DISCONNECTED`)
- Never swallow errors silently — always propagate or emit on bus
- Connection must be established before any operation — guard every method

---

## Code Style Rules
- No `var` — use `const`/`let`
- No `any` — use `unknown` and narrow
- Async/await only — no raw `.then()` chains
- Private class members prefixed with `#` (native private)
- Errors always instances of `PM2Error`, never plain strings
- Exported functions/classes must have JSDoc on public surface only
- No barrel re-export anti-patterns — explicit named exports

---

## Build & Install Instructions

```bash
# Install dependencies
npm install pm2
npm install -D typescript @types/node

# Init tsconfig
npx tsc --init

# Build
npx tsc

# PM2 first-time startup (no sudo needed — user-space daemon)
./node_modules/.bin/pm2 startup   # run the printed command manually once
./node_modules/.bin/pm2 install pm2-logrotate  # log rotation module
```

### tsconfig.json essentials
```json
{
  "compilerOptions": {
    "target": "ES2020",
    "module": "CommonJS",
    "strict": true,
    "outDir": "dist",
    "rootDir": "src",
    "declaration": true,
    "esModuleInterop": true
  }
}
```

---

## Implementation Order
Generate files in this exact order — each depends on the previous:

1. `types.ts` — all shared types first
2. `connection.ts` — singleton daemon, reconnect logic
3. `process-manager.ts` — depends on connection + types
4. `monitor.ts` — depends on connection + types
5. `bus.ts` — depends on connection + types
6. `log-manager.ts` — depends on connection
7. `index.ts` — assembles everything into PM2Manager class

---

## What NOT to Do
- Do not add polling/interval timers inside the wrapper
- Do not assume global pm2 install
- Do not use `noDaemonMode` — processes must outlive the parent app
- Do not add unnecessary logging inside the wrapper (caller's responsibility)
- Do not add retry logic inside individual operations — only at connection level
- Do not create utility/helper files for one-off operations
- Do not add a CLI — this is a library only
