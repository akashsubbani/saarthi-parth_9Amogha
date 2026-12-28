// Local test server: serves the site and needs nothing installed.
//   node tests/dev_server.js [port]
'use strict';
const http = require('http'), fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.glb': 'model/gltf-binary', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  const rel = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
  if (!/^(index\.html|styles\.css|icon\.svg|manifest\.webmanifest|(js|vendor)\/\w+\.js|img\/\w+\.svg|model\/\w+\.glb|fonts\/[\w-]+\.woff2)$/.test(rel)) { res.statusCode = 404; return res.end('not found'); }
  res.setHeader('Content-Type', types[path.extname(rel)]);
  fs.createReadStream(path.join(root, rel)).pipe(res);
});
if (require.main === module) { const port = Number(process.argv[2]) || 8080; server.listen(port, () => console.log('http://localhost:' + port)); }
module.exports = server;
