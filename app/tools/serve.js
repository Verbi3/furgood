// Tiny static server for local testing. Usage: node tools/serve.js [root=..] [port=8765]
// Serves furgood/ so that app/ is at /app/ and ../models/ resolves to /models/.
const http = require('http'), fs = require('fs'), path = require('path');
const root = path.resolve(process.argv[2] || path.join(__dirname, '..', '..')), port = +(process.argv[3] || 8765);
const T = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.wasm': 'application/wasm', '.onnx': 'application/octet-stream', '.png': 'image/png' };
exports.start = (r = root, p = port) => new Promise(res => { const s = http.createServer((q, o) => {
  const f = path.join(r, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html'));
  if (!f.startsWith(r)) { o.writeHead(403); return o.end(); }
  fs.readFile(f, (e, d) => { if (e) { o.writeHead(404); return o.end('not found'); } o.writeHead(200, { 'content-type': T[path.extname(f)] || 'application/octet-stream' }); o.end(d); });
}).listen(p, '127.0.0.1', () => res(s)); });
if (require.main === module) exports.start().then(() => console.log('http://127.0.0.1:' + port + '/app/'));
