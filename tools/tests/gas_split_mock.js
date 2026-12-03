// 本機模擬「分帳共享」Apps Script（docs/gas-split.gs），測試用。
//   node tools/tests/gas_split_mock.js [port]
//   GET  /exec?t=…   朋友的網頁（google.script.run 換成 fetch /run/函式名）
//   POST /exec       App 呼叫（hello/create/sync/drop）
//   POST /run/<fn>   朋友網頁呼叫 gGet/gPut/gDel/gJoin
//   GET  /__time?add=毫秒  讓伺服器時間往後跳（測到期）
const http = require('http'), fs = require('fs'), path = require('path'), vm = require('vm'), crypto = require('crypto');
const PORT = +process.argv[2] || 8790;
const src = fs.readFileSync(path.join(__dirname, '..', '..', 'docs', 'gas-split.gs'), 'utf8');

const props = new Map(), cache = new Map(), files = new Map(), folders = new Map();
let offset = 0;
const mkFile = (name, body) => {
  const id = 'F' + crypto.randomBytes(6).toString('hex');
  const f = { id, name, body, trashed:false, desc:'',
    getId: () => id, setContent: b => { f.body = b; }, getBlob: () => ({ getDataAsString: () => f.body }),
    isTrashed: () => f.trashed, setTrashed: v => { f.trashed = v; }, setDescription: d => { f.desc = d; } };
  files.set(id, f); return f;
};
const ctx = {
  console,
  PropertiesService: { getScriptProperties: () => ({
    getProperty: k => props.has(k) ? props.get(k) : null, setProperty: (k, v) => props.set(k, String(v)), deleteProperty: k => props.delete(k) }) },
  CacheService: { getScriptCache: () => ({ get: k => cache.has(k) ? cache.get(k) : null, put: (k, v) => cache.set(k, v) }) },
  LockService: { getScriptLock: () => ({ waitLock(){}, releaseLock(){} }) },
  DriveApp: {
    getFoldersByName: n => { const f = folders.get(n); let used = false; return { hasNext: () => !!f && !used, next: () => { used = true; return f; } }; },
    createFolder: n => { const f = { createFile: (name, body) => mkFile(name, body) }; folders.set(n, f); return f; },
    getFileById: id => { const f = files.get(id); if(!f) throw new Error('no file'); return f; },
  },
  Utilities: {
    DigestAlgorithm: { SHA_256:'sha256' }, Charset: { UTF_8:'utf8' },
    computeDigest: (a, s) => [...crypto.createHash('sha256').update(String(s), 'utf8').digest()].map(b => b > 127 ? b - 256 : b),
    getUuid: () => crypto.randomUUID(),
  },
  HtmlService: { createHtmlOutput: s => { const o = { c:s, setTitle: () => o, addMetaTag: () => o, getContent: () => o.c }; return o; } },
  ContentService: { MimeType: { JSON:'json' }, createTextOutput: s => { const o = { c:s, setMimeType: () => o, getContent: () => o.c }; return o; } },
};
vm.createContext(ctx);
vm.runInContext(src, ctx);
vm.runInContext('now_ = function(){ return Date.now() + (globalThis.__off || 0); }', ctx);

const SHIM = `<script>
window.google = { script: { run: (function mk(ok, bad){
  return new Proxy({}, { get(_, fn){
    if(fn === 'withSuccessHandler') return h => mk(h, bad);
    if(fn === 'withFailureHandler') return h => mk(ok, h);
    return (...args) => fetch('/run/' + fn, { method:'POST', body:JSON.stringify(args) }).then(r => r.json()).then(v => ok && ok(v), e => bad && bad(e));
  } });
})() } };
</script>`;

http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  const cors = { 'Access-Control-Allow-Origin':'*' };
  let body = '';
  req.on('data', c => { body += c; });
  req.on('end', () => {
    try{
      if(u.pathname === '/__time'){ offset += +(u.searchParams.get('add') || 0); ctx.__off = offset; res.writeHead(200, cors); return res.end(JSON.stringify({ offset })); }
      if(u.pathname === '/__state'){ res.writeHead(200, { ...cors, 'Content-Type':'application/json' }); return res.end(JSON.stringify({ props:[...props], files:[...files.values()].map(f => ({ name:f.name, trashed:f.trashed, body:JSON.parse(f.body) })) })); }
      if(u.pathname === '/exec' && req.method === 'GET'){
        const out = ctx.doGet({ parameter:Object.fromEntries(u.searchParams) }).getContent();
        res.writeHead(200, { 'Content-Type':(out.startsWith('{') ? 'application/json' : 'text/html') + '; charset=utf-8' });
        return res.end(out.replace('<script>', SHIM + '<script>'));
      }
      if(u.pathname === '/exec' && req.method === 'POST'){
        const out = ctx.doPost({ postData:{ contents:body } }).getContent();
        res.writeHead(200, { ...cors, 'Content-Type':'application/json; charset=utf-8' }); return res.end(out);
      }
      if(u.pathname.startsWith('/run/')){
        const fn = u.pathname.slice(5);
        if(!/^g(Get|Put|Del|Join)$/.test(fn)) throw new Error('not callable: ' + fn);
        const out = ctx[fn](...JSON.parse(body || '[]'));
        res.writeHead(200, { 'Content-Type':'application/json; charset=utf-8' }); return res.end(JSON.stringify(out));
      }
      res.writeHead(404); res.end('404');
    }catch(e){ res.writeHead(500); res.end(String(e && e.stack || e)); }
  });
}).listen(PORT, () => console.log('split mock on http://localhost:' + PORT + '/exec'));
