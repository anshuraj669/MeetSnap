// Error reporting: uncaught errors, failed promises and console errors/warnings, plus a few product events,
// sent in small batches to the dev server's /__telemetry endpoint (see vite.config.ts), which forwards them to
// Tracebase. No contact data is sent: only ids, counts and the error itself.
const env = import.meta.env;
const ENDPOINT = '/__telemetry';
const enabled = env.VITE_TELEMETRY === 'true';

type Level = 'info' | 'warning' | 'error';
interface LogEvent {
  ts: string;
  level: Level;
  message: string;
  stack?: string[];
}

let queue: LogEvent[] = [];
let context: Record<string, string> = {};

export function setContext(c: Record<string, string | undefined>) {
  context = Object.fromEntries(Object.entries({ ...context, ...c }).filter(([, v]) => v)) as Record<string, string>;
}

function push(level: Level, message: string, stack?: string) {
  if (!enabled) return;
  const ctx = Object.entries(context).map(([k, v]) => `${k}=${v}`).join(', ');
  const lines = (stack ?? '').split('\n').map((l) => l.trim()).filter((l) => l.startsWith('at '));
  queue.push({ ts: new Date().toISOString(), level, message: message.slice(0, 500), stack: [...(ctx ? [`context: ${ctx}`] : []), ...lines] });
  if (queue.length >= 20) flush();
}

export const track = (message: string, fields: Record<string, string | number | boolean> = {}) =>
  push('info', [message, ...Object.entries(fields).map(([k, v]) => `${k}=${v}`)].join(' '));

function describe(e: unknown): [string, string | undefined] {
  if (e instanceof Error) return [`${e.name}: ${e.message}`, e.stack];
  return [typeof e === 'string' ? e : JSON.stringify(e), undefined];
}

export function flush() {
  if (!queue.length) return;
  const body = JSON.stringify({ events: queue });
  queue = [];
  if (!navigator.sendBeacon?.(ENDPOINT, new Blob([body], { type: 'application/json' }))) {
    fetch(ENDPOINT, { method: 'POST', body, headers: { 'Content-Type': 'application/json' }, keepalive: true }).catch(() => {});
  }
}

export function installTelemetry() {
  if (!enabled) return;
  addEventListener('error', (ev) => push('error', ...describe(ev.error ?? ev.message)));
  addEventListener('unhandledrejection', (ev) => push('error', ...describe(ev.reason)));
  for (const level of ['error', 'warn'] as const) {
    const orig = console[level].bind(console);
    console[level] = (...args: unknown[]) => {
      orig(...args);
      const err = args.find((a) => a instanceof Error) as Error | undefined;
      const text = args.filter((a) => !(a instanceof Error)).map((a) => (typeof a === 'string' ? a : '')).join(' ').trim();
      const [m, st] = err ? describe(err) : [text, undefined];
      push(level === 'warn' ? 'warning' : 'error', text && err ? `${text} ${m}` : m, st);
    };
  }
  setInterval(flush, 3000);
  addEventListener('pagehide', flush);
}
