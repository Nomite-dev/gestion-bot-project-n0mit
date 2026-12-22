import { redactSecrets } from './observability';

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';
const order: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40 };

export interface Logger {
  debug(msg: string, meta?: Record<string, unknown>): void;
  info(msg: string, meta?: Record<string, unknown>): void;
  warn(msg: string, meta?: Record<string, unknown>): void;
  error(msg: string, meta?: Record<string, unknown>): void;
  child(scope: string): Logger;
}

export function createLogger(level: LogLevel = 'info', scope = 'bot'): Logger {
  const log = (lvl: LogLevel, msg: string, meta?: Record<string, unknown>) => {
    if (order[lvl] < order[level]) return;
    const safeMeta = meta ? redactSecrets(meta) : {};
    const line = JSON.stringify({ ...safeMeta, t: new Date().toISOString(), level: lvl, scope, msg: redactSecrets(msg) });
    (lvl === 'error' ? console.error : console.log)(line);
  };
  return {
    debug: (m, x) => log('debug', m, x),
    info: (m, x) => log('info', m, x),
    warn: (m, x) => log('warn', m, x),
    error: (m, x) => log('error', m, x),
    child: (s) => createLogger(level, `${scope}:${s}`),
  };
}
