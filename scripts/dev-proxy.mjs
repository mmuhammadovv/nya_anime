// Только для локальной разработки в песочнице без DNS: пересылает запросы /yani/* на api.yani.tv.
// Запуск: NODE_USE_ENV_PROXY=1 node scripts/dev-proxy.mjs  и YANI_BASE=http://localhost:8788/yani в .dev.vars
import http from 'node:http';

http
  .createServer(async (req, res) => {
    const target = 'https://api.yani.tv' + req.url.replace(/^\/yani/, '');
    try {
      const r = await fetch(target, { headers: { accept: 'application/json' } });
      res.writeHead(r.status, { 'content-type': r.headers.get('content-type') || 'application/json' });
      res.end(Buffer.from(await r.arrayBuffer()));
    } catch (e) {
      res.writeHead(502);
      res.end(String(e));
    }
  })
  .listen(8788, () => console.log('dev proxy on :8788'));
