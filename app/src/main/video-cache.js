'use strict';
const fs = require('fs');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const { stageVideoArchive } = require('./video-archive');
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
// Two silent black frames generated locally, so Flash can reach the end of the stream.
// ffmpeg -f lavfi -i color=black:s=16x16:r=25 -frames:v 2 -c:v flv -fflags +bitexact -flags:v +bitexact -f flv short.flv
const shortClip = Buffer.from('RkxWAQEAAAAJAAAAABIAAJ8AAAAAAAAAAgAKb25NZXRhRGF0YQgAAAAHAAhkdXJhdGlvbgA/tHrhR64UewAFd2lkdGgAQDAAAAAAAAAABmhlaWdodABAMAAAAAAAAAANdmlkZW9kYXRhcmF0ZQBAaGoAAAAAAAAJZnJhbWVyYXRlAEA5AAAAAAAAAAx2aWRlb2NvZGVjaWQAQAAAAAAAAAAACGZpbGVzaXplAEBuIAAAAAAAAAAJAAAAqgkAAA8AAAAAAAAAEgAAhAAICBEmICAgIf/+AAAAGgkAAAkAACgAAAAAIgAAhAQICDEgAAAAFA==', 'base64');
function videoKey(value) {
  try {
    const u = new URL(value);
    if (u.protocol !== 'https:' || u.hostname !== 'res.huoying.qq.com' || u.port || u.username || u.password) return null;
    if (!/^\/NarutoBeta[\w.]+\/assets\/battle\/video\/[\w.-]+\.flv$/.test(u.pathname)) return null;
    return u.pathname; // Build directory is part of identity. Never match just the filename.
  } catch (_) { return null; }
}
function byteRange(value, size) {
  if (!value) return null;
  const m = /^bytes=(\d*)-(\d*)$/.exec(value);
  if (!m || (!m[1] && !m[2])) return false;
  const start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
  const end = m[1] ? (m[2] ? Math.min(Number(m[2]), size - 1) : size - 1) : size - 1;
  return Number.isSafeInteger(start) && Number.isSafeInteger(end) && start >= 0 && end >= start && start < size ? { start, end } : false;
}
class VideoCache {
  constructor({ directory, resources, manifest, log = () => {} }) {
    this.directory = path.resolve(directory); this.resources = resources; this.log = log;
    this.minimal = false;
    this.clipPath = '/short/' + crypto.randomBytes(16).toString('hex');
    this.entries = new Map(); this.tokens = new Map(); this.sockets = new Set(); this.enabled = true; this.base = ''; this.server = null;
    this.verified = new Map(); this.revision = 0; this.starting = null;
    this.manifest = manifest || JSON.parse(fs.readFileSync(path.join(resources, 'manifest.json'), 'utf8'));
    if (!Array.isArray(this.manifest) || this.manifest.length > 100) throw new Error('无效视频清单');
    let total = 0;
    for (const item of this.manifest) {
      if (!/^[\w.-]+\.flv$/.test(item.file) || !videoKey(item.source) || !/^[a-f0-9]{64}$/.test(item.sha256) || !Number.isSafeInteger(item.bytes) || item.bytes <= 0) throw new Error('无效视频条目');
      total += item.bytes;
    }
    if (total > 128 * 1024 * 1024) throw new Error('视频清单超出缓存上限');
  }
  safeDirectory(create=true) {
    for (const dir of [path.dirname(this.directory), this.directory]) {
      if(create)fs.mkdirSync(dir, { recursive: true });
      if (fs.lstatSync(dir).isSymbolicLink() || path.resolve(fs.realpathSync(dir)).toLowerCase() !== dir.toLowerCase()) throw new Error('拒绝链接视频缓存目录');
    }
  }
  fingerprint(stat) { return [stat.dev,stat.ino,stat.size,stat.mtimeMs,stat.ctimeMs].join(':'); }
  async valid(file, item) {
    try {
      const stat=await fs.promises.lstat(file);
      if(!stat.isFile()||stat.isSymbolicLink()||stat.size!==item.bytes)return false;
      const signature=this.fingerprint(stat)+':'+item.sha256, previous=this.verified.get(file);
      if(previous&&previous.signature===signature)return previous.result;
      const result=(async()=>{
        const handle=await fs.promises.open(file,'r');
        try {
          if(this.fingerprint(await handle.stat())!==this.fingerprint(stat))return false;
          const digest=crypto.createHash('sha256');
          // Bounded streaming hash: never allocate an entire movie on the main thread.
          for await(const chunk of fs.createReadStream(file,{fd:handle.fd,autoClose:false,highWaterMark:64*1024}))digest.update(chunk);
          return digest.digest('hex')===item.sha256&&this.fingerprint(await handle.stat())===this.fingerprint(stat);
        } finally { await handle.close(); }
      })().catch(()=>false);
      this.verified.set(file,{signature,result});return result;
    } catch (_) { return false; }
  }
  async prepare() {
    const revision=++this.revision;
    this.safeDirectory(); this.entries.clear(); this.tokens.clear(); this.verified.clear();
    for (const item of this.manifest) {
      if(revision!==this.revision)return;
      try {
        const file = path.join(this.directory, item.file);
        if (!await this.valid(file, item)) {
          const source = path.join(this.resources, item.file);
          if (!await this.valid(source, item)) continue;
          if(revision!==this.revision)return;
          if (fs.existsSync(file) && fs.lstatSync(file).isSymbolicLink()) continue;
          const temp = file + '.' + crypto.randomBytes(8).toString('hex') + '.tmp';
          try { await fs.promises.copyFile(source, temp, fs.constants.COPYFILE_EXCL);if(revision!==this.revision)return;await fs.promises.rename(temp, file); }
          finally { if (fs.existsSync(temp)) fs.unlinkSync(temp); }
        }
        if(revision!==this.revision)return;
        this.register(item, file);
      } catch (_) { this.log('奥义缓存：文件准备失败，使用官方原片'); }
    }
  }
  register(item, file) {
    const key = videoKey(item.source);
    if (this.entries.has(key)) return;
    const entry = { ...item, path: file, token: crypto.randomBytes(16).toString('hex'), hits: false };
    this.entries.set(key, entry);
    this.tokens.set(entry.token, entry);
  }
  async importArchive(archive) {
    if (this.importing) throw new Error('奥义视频正在导入');
    this.importing = true;
    let stage;
    try {
      this.safeDirectory();
      stage = await fs.promises.mkdtemp(path.join(this.directory, '.import-'));
      const items = await stageVideoArchive(archive, this.manifest, stage, (file, item) => this.valid(file, item));
      for (const item of items) {
        const destination = path.join(this.directory, item.file);
        const existing = await fs.promises.lstat(destination).catch(error => {
          if (error.code !== 'ENOENT') throw error;
          return null;
        });
        if (existing && (!existing.isFile() || existing.isSymbolicLink()))
          throw new Error('奥义缓存中有无法替换的文件：' + item.file);
      }
      for (const item of items) {
        const destination = path.join(this.directory, item.file);
        const staged = path.join(stage, item.file);
        if (!await this.valid(destination, item)) await fs.promises.rename(staged, destination);
        this.verified.delete(staged);
      }
      await this.starting;
      if (this.server?.listening) for (const item of items) this.register(item, path.join(this.directory, item.file));
      if (this.enabled) await this.start();
      return items.length;
    } finally {
      try {
        if (stage) {
          for (const file of await fs.promises.readdir(stage)) {
            const staged = path.join(stage, file);
            this.verified.delete(staged);
            await fs.promises.unlink(staged);
          }
          await fs.promises.rmdir(stage);
        }
      } finally {
        this.importing = false;
      }
    }
  }
  async start() {
    if(this.starting)return this.starting;
    this.starting=this.openServer().finally(()=>{this.starting=null;});return this.starting;
  }
  async openServer() {
    if (this.enabled && !this.entries.size) {
      try { await this.prepare(); }
      catch (_) {
        // The in-memory clip does not depend on writable H.264 storage.
        this.entries.clear();
        this.tokens.clear();
        this.log('奥义缓存：磁盘缓存不可用，跳过 H.264 优化');
      }
    }
    if (this.server && this.server.listening) return;
    try {
      if (!this.minimal && !this.entries.size) return;
      const revision=this.revision;
      const server = http.createServer((req, res) => {this.serve(req, res).catch(()=>{if(!res.headersSent){res.writeHead(503);res.end();}else res.destroy();});}); this.server = server;
      server.on('connection', socket => { this.sockets.add(socket); socket.on('close', () => this.sockets.delete(socket)); });
      server.on('error', () => { this.base = ''; this.log('奥义缓存：本地服务不可用，使用官方原片'); });
      await new Promise(resolve => { server.once('error', resolve); server.listen(0, '127.0.0.1', resolve); });
      if(revision!==this.revision){server.close();if(this.server===server)this.server=null;return;}
      if (server.listening) { this.base = 'http://127.0.0.1:' + server.address().port; this.log('奥义缓存：已准备 ' + this.entries.size + ' 部 H.264 视频'); }
      else this.server = null;
    } catch (_) { this.base = ''; this.log('奥义缓存：初始化失败，使用官方原片'); }
  }
  match(url) {
    const key = videoKey(url);
    if (key && this.minimal && this.base) return this.base + this.clipPath;
    const entry = this.entries.get(key);
    return this.enabled && this.base && entry ? this.base + '/video/' + entry.token : null;
  }
  fallback(entry, res) {
    this.entries.delete(videoKey(entry.source)); this.tokens.delete(entry.token);
    this.log('奥义缓存：文件不可用，已回退官方原片');
    res.writeHead(307, { Location: entry.source, 'Cache-Control': 'no-store' }); res.end();
  }
  async serve(req, res) {
    const deny = status => { res.writeHead(status, { 'Cache-Control': 'no-store' }); res.end(); };
    if (!['GET', 'HEAD'].includes(req.method)) return deny(405);
    if (req.url === '/crossdomain.xml') {
      const policy = '<?xml version="1.0"?><cross-domain-policy><allow-access-from domain="*" secure="false" /></cross-domain-policy>';
      res.writeHead(200, { 'Content-Type': 'text/x-cross-domain-policy', 'Cache-Control': 'no-store' }); return res.end(req.method === 'HEAD' ? '' : policy);
    }
    if (req.url === this.clipPath) {
      if (!this.minimal) return deny(404);
      const range = byteRange(req.headers.range, shortClip.length);
      if (range === false) { res.writeHead(416, { 'Content-Range': 'bytes */' + shortClip.length }); return res.end(); }
      const bytes = range ? shortClip.subarray(range.start, range.end + 1) : shortClip;
      const headers = { 'Content-Type': 'video/x-flv', 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store',
        'Access-Control-Allow-Origin': '*', 'Content-Length': bytes.length };
      if (range) headers['Content-Range'] = `bytes ${range.start}-${range.end}/${shortClip.length}`;
      res.writeHead(range ? 206 : 200, headers);
      return res.end(req.method === 'HEAD' ? undefined : bytes);
    }
    const entry = this.tokens.get(String(req.url).replace(/^\/video\//, ''));
    if (!req.url.startsWith('/video/') || !entry) return deny(404);
    // Revalidate before response headers, so missing/corrupt data can still fall back to CDN.
    if (!await this.valid(entry.path, entry)) return this.fallback(entry, res);
    if(res.destroyed)return;
    if(this.tokens.get(entry.token)!==entry||!this.enabled)return deny(404);
    const range = byteRange(req.headers.range, entry.bytes);
    if (range === false) { res.writeHead(416, { 'Content-Range': 'bytes */' + entry.bytes }); return res.end(); }
    const headers = { 'Content-Type': 'video/x-flv', 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*', 'Content-Length': range ? range.end - range.start + 1 : entry.bytes };
    if (range) headers['Content-Range'] = `bytes ${range.start}-${range.end}/${entry.bytes}`;
    if (req.method === 'HEAD') { res.writeHead(range ? 206 : 200, headers); return res.end(); }
    const stream = fs.createReadStream(entry.path, range || {});
    stream.once('open', () => {
      res.writeHead(range ? 206 : 200, headers); stream.pipe(res);
      if (!entry.hits) { entry.hits = true; this.log('奥义缓存：本地 H.264 命中 ' + entry.file); }
    });
    stream.once('error', () => { if (!res.headersSent) this.fallback(entry, res); else { this.entries.delete(videoKey(entry.source)); this.tokens.delete(entry.token); res.destroy(); } });
    res.once('close', () => stream.destroy());
  }
  async cacheBytes() {
    try { this.safeDirectory(false); }
    catch(error) { if(error.code==='ENOENT')return 0; throw error; }
    let bytes=0;
    for(const {file} of this.manifest){
      try{
        const stat=await fs.promises.lstat(path.join(this.directory,file));
        if(stat.isFile())bytes+=stat.size;
      }catch(error){if(error.code!=='ENOENT')throw error;}
    }
    return bytes;
  }
  clear() {
    if (this.importing) throw new Error('请等奥义视频导入完成再清理');
    this.revision++;this.safeDirectory(); this.entries.clear(); this.tokens.clear();this.verified.clear();
    for (const item of this.manifest) {
      const file = path.join(this.directory, item.file);
      if (fs.existsSync(file) && !fs.lstatSync(file).isSymbolicLink()) fs.unlinkSync(file);
    }
  }
  stop() { this.revision++;this.verified.clear();this.base = ''; if (this.server) this.server.close(); for (const socket of this.sockets) socket.destroy(); this.server = null; }
}
module.exports = { VideoCache, videoKey, byteRange, hash };
