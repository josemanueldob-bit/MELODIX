import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import zlib from 'node:zlib';

const ROOT = process.cwd();
const PERF_DIR = path.join(ROOT, 'perf');
const DIST_DIR = path.join(ROOT, 'dist');
const METRICS_FILE = path.join(PERF_DIR, 'metrics.json');
const BASE_URL = process.env.MELODIX_BENCH_URL || 'http://127.0.0.1:3000';
const MAX_HISTORY = 30;

function runTimedCommand(cmd) {
  const start = performance.now();
  try {
    execSync(cmd, { cwd: ROOT, stdio: 'pipe' });
    return { ok: true, ms: Math.round(performance.now() - start) };
  } catch (err) {
    return {
      ok: false,
      ms: Math.round(performance.now() - start),
      error: err?.message || 'Command failed',
    };
  }
}

function walkFiles(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(full));
    else out.push(full);
  }
  return out;
}

function measureDist() {
  const files = walkFiles(DIST_DIR);
  let totalBytes = 0;
  let jsRawBytes = 0;
  let jsGzipBytes = 0;
  let cssRawBytes = 0;
  let cssGzipBytes = 0;
  const jsChunks = [];

  for (const file of files) {
    const rel = path.relative(DIST_DIR, file).replaceAll('\\', '/');
    const stat = fs.statSync(file);
    totalBytes += stat.size;

    if (file.endsWith('.js')) {
      const buf = fs.readFileSync(file);
      const gz = zlib.gzipSync(buf, { level: 6 }).length;
      jsRawBytes += buf.length;
      jsGzipBytes += gz;
      jsChunks.push({ file: rel, rawBytes: buf.length, gzipBytes: gz });
    } else if (file.endsWith('.css')) {
      const buf = fs.readFileSync(file);
      const gz = zlib.gzipSync(buf, { level: 6 }).length;
      cssRawBytes += buf.length;
      cssGzipBytes += gz;
    }
  }

  jsChunks.sort((a, b) => b.rawBytes - a.rawBytes);
  const leakedPerf =
    fs.existsSync(path.join(DIST_DIR, 'perf')) ||
    files.some((f) => path.relative(DIST_DIR, f).replaceAll('\\', '/').startsWith('perf/'));

  return {
    fileCount: files.length,
    totalBytes,
    jsRawBytes,
    jsGzipBytes,
    cssRawBytes,
    cssGzipBytes,
    topJsChunks: jsChunks.slice(0, 5),
    leakedPerf,
  };
}

async function probeEndpoint(route) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  const start = performance.now();
  try {
    const res = await fetch(`${BASE_URL}${route}`, { signal: controller.signal });
    const body = await res.arrayBuffer();
    return {
      route,
      status: res.status,
      ok: res.ok,
      ms: Math.round(performance.now() - start),
      bytes: body.byteLength,
    };
  } catch (err) {
    return {
      route,
      status: 0,
      ok: false,
      ms: Math.round(performance.now() - start),
      bytes: 0,
      error: err?.name === 'AbortError' ? 'timeout' : err?.message || 'fetch failed',
    };
  } finally {
    clearTimeout(timeout);
  }
}

function fmtKB(bytes) {
  return `${(bytes / 1024).toFixed(1)} KB`;
}

function fmtMB(bytes) {
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

async function main() {
  const timestamp = new Date().toISOString();
  const tsc = runTimedCommand('npx tsc --noEmit');
  const build = runTimedCommand('npm run build');
  const dist = measureDist();

  const routes = [
    '/',
    '/api/music/explore',
    '/api/catalog/spanish/artists',
    '/api/catalog/latin/artists',
    '/api/music/suggest?q=bad',
  ];
  const endpoints = [];
  for (const route of routes) {
    endpoints.push(await probeEndpoint(route));
  }

  const record = {
    timestamp,
    tscMs: tsc.ms,
    tscOk: tsc.ok,
    buildMs: build.ms,
    buildOk: build.ok,
    dist,
    endpoints,
  };

  fs.mkdirSync(PERF_DIR, { recursive: true });
  let history = [];
  if (fs.existsSync(METRICS_FILE)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(METRICS_FILE, 'utf8'));
      if (Array.isArray(parsed)) history = parsed;
    } catch {
      history = [];
    }
  }
  history.push(record);
  if (history.length > MAX_HISTORY) {
    history = history.slice(history.length - MAX_HISTORY);
  }
  fs.writeFileSync(METRICS_FILE, JSON.stringify(history, null, 2) + '\n', 'utf8');

  const epMap = Object.fromEntries(endpoints.map((e) => [e.route, e]));
  console.log('=== MeloDix Benchmark ===');
  console.log(`Fecha: ${timestamp}`);
  console.log(`tsc --noEmit: ${tsc.ms} ms (${tsc.ok ? 'OK' : 'FAIL'})`);
  console.log(`vite build: ${build.ms} ms (${build.ok ? 'OK' : 'FAIL'})`);
  console.log(
    `dist/: ${dist.fileCount} archivos, ${fmtMB(dist.totalBytes)} total | JS: ${fmtKB(dist.jsRawBytes)} (${fmtKB(dist.jsGzipBytes)} gz) | CSS: ${fmtKB(dist.cssRawBytes)} (${fmtKB(dist.cssGzipBytes)} gz)`,
  );
  console.log(`perf/ filtrado en dist/: ${dist.leakedPerf ? 'SI (ERROR)' : 'NO (OK)'}`);
  console.log('Top 5 JS chunks:');
  for (const c of dist.topJsChunks) {
    console.log(`  - ${c.file}: ${fmtKB(c.rawBytes)} (${fmtKB(c.gzipBytes)} gz)`);
  }
  console.log('Endpoints:');
  for (const e of endpoints) {
    console.log(`  - ${e.route}: ${e.status} in ${e.ms} ms (${fmtKB(e.bytes)})${e.error ? ` [${e.error}]` : ''}`);
  }
  console.log('\nMarkdown row for perf/REPORTES.md:');
  console.log(
    `| ${timestamp.slice(0, 16).replace('T', ' ')} | ${tsc.ms} ms | ${build.ms} ms | ${fmtMB(dist.totalBytes)} | ${fmtKB(dist.jsGzipBytes)} gz | ${epMap['/']?.ms ?? '-'} ms | ${epMap['/api/catalog/spanish/artists']?.ms ?? '-'} ms | ${epMap['/api/music/explore']?.ms ?? '-'} ms | ${dist.leakedPerf ? 'LEAK' : 'OK'} |`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
