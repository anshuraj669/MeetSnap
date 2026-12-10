import { defineConfig, loadEnv, type Plugin, type ViteDevServer } from 'vite';
import { SourceMapConsumer, type RawSourceMap } from 'source-map-js';
import path from 'node:path';

/**
 * Dev-server endpoint for src/telemetry.ts: maps browser stack frames back to the TypeScript source
 * (src/store.ts:142 instead of a line in the served JavaScript) and forwards the events to Tracebase.
 * The Tracebase token stays on the server; the browser never sees it.
 */
function tracebaseTelemetry(url: string, token: string, service: string): Plugin {
  const root = process.cwd();
  async function original(server: ViteDevServer, frame: string): Promise<string> {
    const m = frame.match(/https?:\/\/[^/\s)]+(\/[^?:\s)]+)(?:\?[^:\s)]*)?:(\d+):(\d+)/);
    if (!m || m[1].includes('/node_modules/')) return frame;
    const mod = await server.moduleGraph.getModuleByUrl(m[1]);
    const map = mod?.transformResult?.map as RawSourceMap | null | undefined;
    let file = m[1].replace(/^\//, ''), line = Number(m[2]), col = Number(m[3]);
    if (map?.mappings) {
      const pos = new SourceMapConsumer(map).originalPositionFor({ line, column: Math.max(col - 1, 0) });
      if (pos.line) {
        line = pos.line;
        col = (pos.column ?? 0) + 1;
        // sources in the map are relative to the served file (store.ts next to /src/store.ts)
        if (pos.source) file = path.relative(root, path.resolve(path.dirname(path.join(root, m[1])), pos.source)) || file;
      }
    }
    return frame.replace(m[0], `${file}:${line}:${col}`);
  }
  return {
    name: 'tracebase-telemetry',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__telemetry', (req, res) => {
        let body = '';
        req.on('data', (c) => (body += c));
        req.on('end', async () => {
          res.statusCode = 204;
          res.end();
          try {
            const { events = [] } = JSON.parse(body || '{}');
            for (const e of events) {
              e.service = service;
              e.stack = await Promise.all((e.stack ?? []).map((f: string) => original(server, f)));
            }
            await fetch(`${url.replace(/\/$/, '')}/api/logs/ingest?service=${service}`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
              body: JSON.stringify({ events }),
            });
          } catch (err) {
            server.config.logger.warn(`[telemetry] could not forward to Tracebase: ${err}`);
          }
        });
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = { ...loadEnv(mode, process.cwd(), ''), ...process.env };
  return {
    plugins: env.TRACEBASE_URL ? [tracebaseTelemetry(env.TRACEBASE_URL, env.TRACEBASE_TOKEN ?? '', env.TRACEBASE_SERVICE || 'meetsnap-web')] : [],
    server: { host: '127.0.0.1', port: 5173 },
  };
});
