import { backupDataDir, migrateDataDir } from './migrate.mjs';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export const DEFAULT_UPDATE_REPO = process.env.UPDATE_REPO || 'OliverCWY/trail-trpg';

export function parseSemver(v) {
  const m = String(v || '').trim().replace(/^v/i, '').match(/^(\d+)\.(\d+)\.(\d+)/);
  if (!m) return [0, 0, 0];
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

export function isNewerVersion(remoteVer, localVer) {
  const r = parseSemver(remoteVer);
  const l = parseSemver(localVer);
  for (let i = 0; i < 3; i++) {
    if (r[i] > l[i]) return true;
    if (r[i] < l[i]) return false;
  }
  return false;
}

export async function checkGithubUpdate(currentVersion, repo = DEFAULT_UPDATE_REPO) {
  const url = `https://api.github.com/repos/${repo}/releases/latest`;
  const headers = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'trail-trpg-updater'
  };
  if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;

  const res = await fetch(url, { headers, signal: AbortSignal.timeout(12000) });
  if (res.status === 404) {
    return {
      ok: true,
      repo,
      currentVersion,
      hasUpdate: false,
      latestVersion: currentVersion,
      releaseUrl: `https://github.com/${repo}/releases`,
      checkedAt: Date.now(),
      note: '仓库暂无已发布的 Release'
    };
  }
  if (!res.ok) {
    throw new Error(`GitHub API HTTP ${res.status}`);
  }
  const rel = await res.json();
  const tag = String(rel.tag_name || '').trim();
  const latestVersion = tag.replace(/^v/i, '') || currentVersion;
  const assets = Array.isArray(rel.assets) ? rel.assets : [];
  const readyAsset =
    assets.find(a => /ready\.zip$/i.test(a.name)) ||
    assets.find(a => /\.zip$/i.test(a.name)) ||
    null;

  return {
    ok: true,
    repo,
    currentVersion,
    latestVersion,
    tag,
    hasUpdate: isNewerVersion(latestVersion, currentVersion),
    releaseName: rel.name || tag,
    releaseNotes: String(rel.body || '').slice(0, 1500),
    releaseUrl: rel.html_url || `https://github.com/${repo}/releases`,
    publishedAt: rel.published_at || '',
    downloadUrl: readyAsset?.browser_download_url || rel.zipball_url || '',
    assetName: readyAsset?.name || `trail-trpg-${tag || 'latest'}.zip`,
    assetSize: readyAsset?.size || 0,
    checkedAt: Date.now()
  };
}

export async function downloadFileTo(url, destPath) {
  fs.mkdirSync(path.dirname(destPath), { recursive: true });
  const headers = { 'User-Agent': 'trail-trpg-updater' };
  if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  const res = await fetch(url, { headers, redirect: 'follow', signal: AbortSignal.timeout(120000) });
  if (!res.ok) throw new Error(`下载更新包失败: HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  fs.writeFileSync(destPath, buf);
  return { path: destPath, size: buf.length };
}

async function extractZip(zipPath, outDir) {
  fs.mkdirSync(outDir, { recursive: true });
  const attempts = process.platform === 'win32'
    ? [
        ['tar', ['-xf', zipPath, '-C', outDir]],
        ['powershell', ['-NoProfile', '-Command', `Expand-Archive -LiteralPath '${zipPath.replace(/'/g, "''")}' -DestinationPath '${outDir.replace(/'/g, "''")}' -Force`]]
      ]
    : [
        ['unzip', ['-oq', zipPath, '-d', outDir]],
        ['python3', ['-m', 'zipfile', '-e', zipPath, outDir]],
        ['tar', ['-xf', zipPath, '-C', outDir]]
      ];
  let lastErr = null;
  for (const [cmd, args] of attempts) {
    try {
      await execFileAsync(cmd, args, { timeout: 60000 });
      return;
    } catch (e) {
      lastErr = e;
    }
  }
  throw new Error(`解压更新包失败，请确认系统已安装 unzip / python3 / tar：${lastErr?.message || ''}`);
}

function findProjectRoot(dir) {
  if (fs.existsSync(path.join(dir, 'server.mjs')) && fs.existsSync(path.join(dir, 'package.json'))) {
    return dir;
  }
  const entries = fs.readdirSync(dir, { withFileTypes: true }).filter(d => d.isDirectory());
  for (const d of entries) {
    const sub = path.join(dir, d.name);
    if (fs.existsSync(path.join(sub, 'server.mjs')) && fs.existsSync(path.join(sub, 'package.json'))) {
      return sub;
    }
  }
  return null;
}

const PRESERVED_TOP_ENTRIES = new Set(['data', 'node_modules', '.git', '.env', '.env.local', 'updates']);

function copyOverlay(srcDir, dstDir, isRoot = true) {
  fs.mkdirSync(dstDir, { recursive: true });
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    if (isRoot && PRESERVED_TOP_ENTRIES.has(entry.name)) continue;
    const s = path.join(srcDir, entry.name);
    const d = path.join(dstDir, entry.name);
    if (entry.isDirectory()) {
      copyOverlay(s, d, false);
    } else if (entry.isFile()) {
      fs.copyFileSync(s, d);
    }
  }
}

export async function applyZipUpdate(zipPath, appDir, { dataDir = '', currentVersion = '' } = {}) {
  if (!fs.existsSync(zipPath)) throw new Error(`找不到更新包文件：${zipPath}`);
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'trail-trpg-upd-'));
  try {
    await extractZip(zipPath, tmpDir);
    const srcRoot = findProjectRoot(tmpDir);
    if (!srcRoot) throw new Error('更新包结构无效：未找到 server.mjs 与 package.json');
    const newPkg = JSON.parse(fs.readFileSync(path.join(srcRoot, 'package.json'), 'utf8'));
    const hasDist = fs.existsSync(path.join(srcRoot, 'client', 'dist', 'index.html'));
    const resolvedDataDir = dataDir || path.join(appDir, 'data');
    const backupDir = backupDataDir(resolvedDataDir, `pre-update-v${currentVersion || 'old'}-to-v${newPkg.version || 'new'}`);
    copyOverlay(srcRoot, appDir, true);
    const mig = migrateDataDir(resolvedDataDir);
    return {
      ok: true,
      newVersion: newPkg.version || '',
      hasPrebuiltDist: hasDist,
      backupDir,
      migratedFiles: mig.migratedFiles || []
    };
  } finally {
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
  }
}
