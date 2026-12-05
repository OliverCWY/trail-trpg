<script>
  import { apiHeaders } from '@/lib/game.svelte.js';

  let { isHost = false, updateInfo = null, onUpdateInfo = () => {}, onClose = () => {} } = $props();

  let checking = $state(false);
  let busy = $state(false);
  let statusMsg = $state('');
  let errMsg = $state('');
  let downloadDir = $state('./updates');
  let localZipPath = $state('');

  async function reqJson(url, method = 'GET', body = null) {
    const res = await fetch(url, {
      method,
      headers: apiHeaders(body ? { 'Content-Type': 'application/json' } : {}),
      body: body ? JSON.stringify(body) : undefined
    });
    const j = await res.json().catch(() => ({}));
    if (!res.ok || j.ok === false) throw new Error(j.error || `HTTP ${res.status}`);
    return j;
  }

  async function handleCheck() {
    checking = true;
    errMsg = '';
    statusMsg = '';
    try {
      const res = await reqJson('/api/update/check', 'POST', {});
      if (res.info) onUpdateInfo(res.info);
      statusMsg = res.info?.hasUpdate
        ? `发现新版本 v${res.info.latestVersion}（当前 v${res.info.currentVersion}）`
        : `已是最新版本 v${res.info?.currentVersion || ''}`;
    } catch (e) {
      errMsg = e.message || '检查更新失败';
    } finally {
      checking = false;
    }
  }

  async function handleApply(mode) {
    busy = true;
    errMsg = '';
    statusMsg = '';
    try {
      const payload = { mode };
      if (mode === 'download_only') payload.targetDir = downloadDir.trim() || './updates';
      if (mode === 'local_zip') {
        if (!localZipPath.trim()) { errMsg = '请先填写本地 zip 文件路径'; busy = false; return; }
        payload.localZipPath = localZipPath.trim();
      }
      const res = await reqJson('/api/update/apply', 'POST', payload);
      if (mode === 'download_only') {
        statusMsg = `✅ 更新包已下载至：${res.savedPath}（${Math.round((res.size || 0) / 1024)} KB）`;
      } else {
        const bakHint = res.backupDir ? '（已自动备份旧存档并完成数据迁移）' : '（已保留 data/ 存档与 node_modules）';
        if (res.restarting) {
          statusMsg = `🚀 已覆盖更新至 v${res.newVersion || '新版'}${bakHint}，服务端正在自动重启，2.5 秒后自动刷新页面…`;
          setTimeout(() => location.reload(), 2500);
        } else {
          statusMsg = `✅ 已覆盖更新至 v${res.newVersion || '新版'}${bakHint}。请重启服务进程（或改用 npm run serve:watch 支持一键自动重启）。`;
        }
      }
    } catch (e) {
      errMsg = e.message || '更新失败';
    } finally {
      busy = false;
    }
  }

  $effect(() => {
    if (!updateInfo) {
      reqJson('/api/update/status').then(r => { if (r?.info) onUpdateInfo(r.info); }).catch(() => {});
    }
  });
</script>

<div class="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-3" onclick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
  <div class="w-full max-w-lg max-h-[90vh] flex flex-col rounded-2xl bg-slate-900 border border-slate-700 shadow-2xl overflow-hidden">
    <div class="px-4 py-3 border-b border-slate-800 flex items-center justify-between">
      <h2 class="text-sm font-bold text-slate-100">🔄 版本检测与热更新</h2>
      <button onclick={onClose} class="px-2 py-1 rounded text-xs bg-slate-800 hover:bg-slate-700 text-slate-300">✕</button>
    </div>

    <div class="p-4 overflow-y-auto space-y-4 text-xs">
      <div class="p-3 rounded-lg bg-slate-950/70 border border-slate-700/70 space-y-1.5">
        <div class="flex items-center justify-between gap-2">
          <span class="text-slate-400">更新源（GitHub Releases）</span>
          <a
            href={updateInfo?.releaseUrl || 'https://github.com/OliverCWY/trail-trpg/releases'}
            target="_blank"
            rel="noreferrer"
            class="text-indigo-300 hover:underline font-mono"
          >{updateInfo?.repo || 'OliverCWY/trail-trpg'}</a>
        </div>
        <div class="flex items-center justify-between gap-2">
          <span class="text-slate-400">当前运行版本</span>
          <span class="font-mono text-slate-200">v{updateInfo?.currentVersion || '—'}</span>
        </div>
        <div class="flex items-center justify-between gap-2">
          <span class="text-slate-400">最新 Release 版本</span>
          <span class={`font-mono font-bold ${updateInfo?.hasUpdate ? 'text-emerald-300' : 'text-slate-300'}`}>
            {updateInfo?.latestVersion ? `v${updateInfo.latestVersion}` : '尚未检测'}
            {#if updateInfo?.hasUpdate}
              <span class="ml-1 px-1.5 py-0.5 rounded bg-emerald-600/30 border border-emerald-500/50 text-[10px]">有新版</span>
            {/if}
          </span>
        </div>
        {#if updateInfo?.assetName}
          <div class="flex items-center justify-between gap-2 text-[11px]">
            <span class="text-slate-500">预构建 Release 包</span>
            <span class="font-mono text-slate-300 truncate max-w-[260px]" title={updateInfo.assetName}>
              {updateInfo.assetName} {updateInfo.assetSize ? `(${Math.round(updateInfo.assetSize / 1024)} KB)` : ''}
            </span>
          </div>
        {/if}
        <div class="pt-1 flex justify-end">
          <button
            onclick={handleCheck}
            disabled={checking || busy}
            class="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-200 disabled:opacity-50"
          >{checking ? '⏳ 检查中…' : '🔍 立即检查更新'}</button>
        </div>
      </div>

      {#if updateInfo?.releaseNotes}
        <div class="p-2.5 rounded-lg bg-slate-900/60 border border-slate-800 max-h-36 overflow-y-auto whitespace-pre-wrap text-[11px] text-slate-300">
          {updateInfo.releaseNotes}
        </div>
      {/if}

      {#if isHost}
        <div class="space-y-3 pt-1">
          <div class="p-3 rounded-lg bg-indigo-950/30 border border-indigo-500/30 space-y-2">
            <div class="font-bold text-indigo-200">🚀 方式一：直接从 GitHub Release 一键热更新</div>
            <p class="text-[11px] text-slate-400">
              自动下载最新预构建 <code>ready.zip</code>（含已编译前端，无需重新 build）并安全覆盖代码；自动保留 <code>data/</code> 存档与 <code>node_modules/</code>。使用 <code>npm run serve:watch</code> 启动时会自动重启生效。
            </p>
            <button
              onclick={() => handleApply('apply')}
              disabled={busy || !updateInfo?.downloadUrl}
              class="w-full py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-bold disabled:opacity-40"
            >{busy ? '⏳ 正在下载并应用更新…' : `⚡ 立即拉取 Release 并覆盖更新${updateInfo?.latestVersion ? ` (v${updateInfo.latestVersion})` : ''}`}</button>
          </div>

          <div class="p-3 rounded-lg bg-slate-900/70 border border-slate-700/70 space-y-2">
            <div class="font-bold text-slate-200">📦 方式二：仅把 Release Zip 下载到指定路径</div>
            <div class="flex gap-2">
              <input
                type="text"
                bind:value={downloadDir}
                placeholder="./updates 或 /path/to/dir"
                class="flex-1 bg-slate-950 border border-slate-700 rounded px-2 py-1.5 text-slate-200 font-mono text-[11px]"
              />
              <button
                onclick={() => handleApply('download_only')}
                disabled={busy || !updateInfo?.downloadUrl}
                class="px-3 py-1.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-200 disabled:opacity-40 shrink-0"
              >⬇️ 下载 Zip</button>
            </div>
          </div>

          <div class="p-3 rounded-lg bg-slate-900/70 border border-slate-700/70 space-y-2">
            <div class="font-bold text-slate-200">🗂️ 方式三：从本地指定 Zip 路径覆盖更新</div>
            <div class="flex gap-2">
              <input
                type="text"
                bind:value={localZipPath}
                placeholder="./updates/trail-trpg-v13.5.0-ready.zip"
                class="flex-1 bg-slate-950 border border-slate-700 rounded px-2 py-1.5 text-slate-200 font-mono text-[11px]"
              />
              <button
                onclick={() => handleApply('local_zip')}
                disabled={busy || !localZipPath.trim()}
                class="px-3 py-1.5 rounded bg-emerald-700/80 hover:bg-emerald-600 text-white disabled:opacity-40 shrink-0"
              >🔧 导入更新</button>
            </div>
          </div>
        </div>
      {:else}
        <p class="text-[11px] text-slate-400">仅管理员可执行一键覆盖更新或下载更新包。</p>
      {/if}

      {#if statusMsg}
        <div class="p-2.5 rounded bg-emerald-950/60 border border-emerald-500/40 text-emerald-200">{statusMsg}</div>
      {/if}
      {#if errMsg}
        <div class="p-2.5 rounded bg-rose-950/60 border border-rose-500/40 text-rose-200">⚠️ {errMsg}</div>
      {/if}
    </div>
  </div>
</div>
