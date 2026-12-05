<script>
  import { onMount } from 'svelte';
  import { app, checkJoinStatus, requestJoin, claimAdmin, decideJoin, setActivePlayer, formatGameClock } from '@/lib/game.svelte.js';

  import BgmPlayer from '@/components/BgmPlayer.svelte';
  import PartyPanel from '@/components/PartyPanel.svelte';
  import StoryPanel from '@/components/StoryPanel.svelte';
  import CombatPanel from '@/components/CombatPanel.svelte';
  import MapPanel from '@/components/MapPanel.svelte';
  import RightPanel from '@/components/RightPanel.svelte';
  import RulesGuideModal from '@/components/RulesGuideModal.svelte';
  import WorldManagerModal from '@/components/WorldManagerModal.svelte';
  import LibraryModal from '@/components/LibraryModal.svelte';
  import AiSettingsModal from '@/components/AiSettingsModal.svelte';
  import BattleHistoryModal from '@/components/BattleHistoryModal.svelte';
  import ThemeModal from '@/components/ThemeModal.svelte';
  import UpdateModal from '@/components/UpdateModal.svelte';
  import { initTheme } from '@/lib/theme.svelte.js';

  let nickInput = $state(app.nickname || '');
  let adminKeyInput = $state('');
  let showAdminLogin = $state(false);
  let activeView = $state('story');
  let leftCollapsed = $state(false);
  let rightCollapsed = $state(false);
  let modals = $state({ rules: false, worlds: false, library: false, ai: false, history: false, admin: false, theme: false });
  let mobileMenuOpen = $state(false);
  let clock = $derived(formatGameClock(app.state));

  let activePlayer = $derived(app.state.players.find(p => p.id === app.activePlayerId) || app.state.players[0]);
  let centerView = $derived(['story', 'combat', 'map'].includes(activeView) ? activeView : 'story');

  $effect(() => { if (app.state.combat.active) activeView = 'combat'; });
  onMount(() => { initTheme(); checkJoinStatus(); });

  async function submitAdminClaim() {
    if (!adminKeyInput.trim()) return;
    const ok = await claimAdmin(adminKeyInput, nickInput);
    if (ok) { adminKeyInput = ''; modals.admin = false; }
  }
</script>

{#if app.joinStatus !== 'host' && app.joinStatus !== 'member'}
  <div class="h-[100dvh] flex items-center justify-center bg-slate-950 p-4">
    <div class="w-full max-w-sm bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-4 shadow-2xl text-center">
      <div class="text-3xl">✨🎲</div>
      <h1 class="text-lg font-bold text-slate-100">星穹旅途 v13.3 · 联机冒险房间</h1>
      {#if app.joinStatus === 'checking'}
        <div class="text-xs text-slate-400 py-4">正在连接服务端…</div>
      {:else if app.joinStatus === 'pending'}
        <div class="space-y-2 py-2">
          <div class="text-sm text-amber-300 font-medium animate-pulse">⏳ 已发送申请，等待管理员点批准…</div>
          <p class="text-xs text-slate-400">批准后自动进入房间，无需刷新。</p>
        </div>
      {:else}
        <form onsubmit={(e) => { e.preventDefault(); requestJoin(nickInput); }} class="space-y-3">
          {#if app.joinStatus === 'rejected'}<p class="text-xs text-rose-400">管理员拒绝了上次申请。</p>{/if}
          <input bind:value={nickInput} placeholder="输入你的昵称（如：阿明）" class="inp text-center" />
          <button type="submit" class="w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-sm font-bold text-white">🚪 申请加入房间</button>
        </form>
      {/if}

      <div class="pt-3 border-t border-slate-800">
        <button onclick={() => (showAdminLogin = !showAdminLogin)} class="text-xs text-amber-300/90 hover:text-amber-200">🔑 我是房主 / 管理员（输入终端 ADMIN_KEY）</button>
        {#if showAdminLogin}
          <form onsubmit={(e) => { e.preventDefault(); submitAdminClaim(); }} class="mt-2 flex gap-1.5">
            <input bind:value={adminKeyInput} placeholder="终端打印的 ADMIN_KEY" class="inp py-1.5 text-xs uppercase font-mono" />
            <button type="submit" class="px-3 py-1.5 rounded-lg bg-amber-600 text-white text-xs font-bold shrink-0">登录</button>
          </form>
        {/if}
      </div>
    </div>
  </div>
{:else}
  <div class="h-[100dvh] flex flex-col bg-slate-950 text-slate-100 overflow-hidden">
    <header class="shrink-0 px-2.5 sm:px-3 py-2 border-b border-slate-800 bg-slate-900/90 flex items-center justify-between gap-2 relative">
      <div class="flex items-center gap-1.5 sm:gap-2 min-w-0">
        <span class="text-base sm:text-lg shrink-0">✨</span>
        <h1 class="font-bold text-xs sm:text-base truncate">{app.state.world.title}</h1>
        <span class="hidden md:inline-flex text-[11px] px-2 py-0.5 rounded-full bg-slate-800/90 border border-slate-700 text-sky-200 shrink-0">🕒 {clock.clockStr} · {clock.weather}</span>
        {#if app.isHost}
          <span class="hidden sm:inline-flex text-[10px] px-1.5 py-0.5 rounded-full bg-amber-500/20 border border-amber-500/40 text-amber-300 shrink-0">👑管理员</span>
          <button type="button" onclick={() => (app.spoilerFreeMode = !app.spoilerFreeMode)} title="开启后隐藏队友私密线索、DM纸条与未侦察敌方意图，管理员也能无剧透单窗跑团" class="text-[10px] px-2 py-0.5 rounded-full border shrink-0 {app.spoilerFreeMode ? 'bg-violet-600/30 border-violet-400 text-violet-200' : 'bg-slate-800 border-slate-700 text-slate-300 hover:text-white'}">{app.spoilerFreeMode ? '🙈 防剧透视角' : '👁️ 房主全视野'}</button>
          <button type="button" onclick={() => (app.hostDmMode = !app.hostDmMode)} title="玩家模式：手改数值会被标记为玩家作弊让 DM 接梗吐槽；DM 导演模式：手改数值视为正剧剧情修正，DM 无缝承接不吐槽" class="text-[10px] px-2 py-0.5 rounded-full border shrink-0 {app.hostDmMode ? 'bg-amber-600/30 border-amber-400 text-amber-200' : 'bg-slate-800 border-slate-700 text-slate-300 hover:text-white'}">{app.hostDmMode ? '🎬 DM导演改档' : '🎮 玩家改档'}</button>
        {:else}
          <button onclick={() => (modals.admin = true)} class="hidden sm:inline-flex text-[10px] px-1.5 py-0.5 rounded-full bg-slate-800 border border-slate-700 text-slate-300 hover:text-amber-300 shrink-0">🔑 认领管理</button>
        {/if}
        <span class="hidden sm:inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full border {app.sseConnected ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300' : 'bg-rose-500/15 border-rose-500/40 text-rose-300'}">
          {#if app.pendingActions > 0 || app.dmBusy}<span class="inline-block w-2.5 h-2.5 border-2 border-current border-t-transparent rounded-full animate-spin"></span>{/if}
          {app.pendingActions > 0 ? '同步中' : app.sseConnected ? '● 联机中' : '○ 重连'}
        </span>
      </div>
      <div class="flex items-center gap-1 sm:gap-1.5 shrink-0">
        <BgmPlayer />
        <button onclick={() => (modals.theme = true)} class="hidden sm:inline-flex px-2.5 py-1.5 rounded-lg text-xs bg-slate-800 border border-slate-700 hover:bg-slate-700">🎨 主题</button>
        <button onclick={() => (modals.update = true)} class={`hidden sm:inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs border ${app.updateInfo?.hasUpdate ? 'bg-emerald-700/80 border-emerald-400 text-white animate-pulse font-bold' : 'bg-slate-800 border-slate-700 hover:bg-slate-700 text-slate-200'}`}>{app.updateInfo?.hasUpdate ? `⬆️ v${app.updateInfo.latestVersion}` : '🔄 更新'}</button>
        <button onclick={() => (modals.rules = true)} class="hidden sm:inline-flex px-2.5 py-1.5 rounded-lg text-xs bg-slate-800 border border-slate-700 hover:bg-slate-700">📖 机制</button>
        <button onclick={() => (modals.worlds = true)} class="hidden sm:inline-flex px-2.5 py-1.5 rounded-lg text-xs bg-slate-800 border border-slate-700 hover:bg-slate-700">🌍 世界</button>
        <button onclick={() => (modals.history = true)} class="hidden sm:inline-flex px-2.5 py-1.5 rounded-lg text-xs bg-slate-800 border border-slate-700 hover:bg-slate-700">📜 战绩</button>
        <button onclick={() => (modals.ai = true)} class="hidden sm:inline-flex px-2.5 py-1.5 rounded-lg text-xs bg-slate-800 border hover:bg-slate-700 {app.hostAiStatus.configured ? 'border-emerald-500/40 text-emerald-300' : 'border-amber-500/50 text-amber-300'}">⚙️ AI</button>
        <button onclick={() => (mobileMenuOpen = !mobileMenuOpen)} aria-label="更多菜单" class="sm:hidden px-2.5 py-1.5 rounded-lg text-xs bg-slate-800 border border-slate-700 text-slate-200">☰</button>
      </div>
      {#if mobileMenuOpen}
        <div class="sm:hidden fixed right-2.5 top-12 z-50 w-44 rounded-xl bg-slate-900 border border-slate-700 shadow-2xl p-2 space-y-1 text-xs">
          <div class="px-2 py-1 text-[11px] text-sky-200 border-b border-slate-800">🕒 {clock.clockStr} · {clock.weather}</div>
          <button onclick={() => { modals.theme = true; mobileMenuOpen = false; }} class="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-slate-800">🎨 界面主题</button>
          <button onclick={() => { modals.update = true; mobileMenuOpen = false; }} class="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-slate-800">{app.updateInfo?.hasUpdate ? `⬆️ 发现新版本 v${app.updateInfo.latestVersion}` : '🔄 检查更新 / 热更新'}</button>
          <button onclick={() => { modals.rules = true; mobileMenuOpen = false; }} class="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-slate-800">📖 机制说明</button>
          <button onclick={() => { modals.worlds = true; mobileMenuOpen = false; }} class="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-slate-800">🌍 世界管理</button>
          <button onclick={() => { modals.history = true; mobileMenuOpen = false; }} class="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-slate-800">📜 历史战绩</button>
          <button onclick={() => { modals.ai = true; mobileMenuOpen = false; }} class="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-slate-800">⚙️ AI 配置</button>
          {#if !app.isHost}<button onclick={() => { modals.admin = true; mobileMenuOpen = false; }} class="w-full text-left px-2.5 py-1.5 rounded-lg text-amber-300 hover:bg-slate-800">🔑 认领管理</button>{/if}
        </div>
      {/if}
    </header>

    {#if app.isHost && app.roomMembers.pending?.length}
      <div class="shrink-0 px-3 py-2 bg-amber-950/60 border-b border-amber-500/40 flex flex-wrap items-center justify-between gap-2 text-xs">
        <span class="font-medium text-amber-200">🚪 有 {app.roomMembers.pending.length} 位玩家申请加入：</span>
        <div class="flex flex-wrap gap-2">
          {#each app.roomMembers.pending as req (req.reqId)}
            <div class="flex items-center gap-2 bg-slate-900 border border-amber-500/40 rounded-lg px-2.5 py-1">
              <span class="font-bold">{req.nickname}</span><span class="text-[10px] text-slate-400">({req.ip})</span>
              <button onclick={() => decideJoin(req.reqId, true)} class="px-2 py-0.5 rounded bg-emerald-600 text-white font-bold">✅ 批准</button>
              <button onclick={() => decideJoin(req.reqId, false)} class="px-2 py-0.5 rounded bg-rose-600 text-white">✕</button>
            </div>
          {/each}
        </div>
      </div>
    {/if}

    <div class="lg:hidden shrink-0 px-3 py-1.5 bg-slate-900/70 border-b border-slate-800 flex items-center justify-between gap-2 text-xs">
      <select value={app.activePlayerId} onchange={(e) => setActivePlayer(e.target.value)} class="bg-slate-950 border border-slate-700 rounded-lg px-2 py-1 text-xs font-medium">
        {#each app.state.players as p}<option value={p.id}>{p.avatar} {p.name}</option>{/each}
      </select>
      <div class="flex items-center gap-2 font-mono text-[11px] min-w-0">
        <span class="text-sky-200 truncate">🕒 {clock.clockStr}·{clock.weather}</span>
        {#if activePlayer}
          <span class="text-rose-300 shrink-0">HP {activePlayer.hp}</span>
          <span class="text-sky-300 shrink-0">MP {activePlayer.mp}</span>
        {/if}
      </div>
    </div>

    <main class="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
      <aside class="sidebar-drawer flex-col overflow-hidden border-r border-slate-800 min-h-0 lg:shrink-0 transition-[width] duration-200 {activeView === 'party' ? 'flex max-lg:flex-1' : 'hidden lg:flex'}" style={`--drawer-width: ${leftCollapsed ? '38px' : '25%'}`}>
        <div class="hidden lg:flex shrink-0 justify-end p-1 border-b border-slate-800">
          <button title={leftCollapsed ? '展开角色侧栏' : '收起角色侧栏'} aria-label={leftCollapsed ? '展开角色侧栏' : '收起角色侧栏'} onclick={() => (leftCollapsed = !leftCollapsed)} class="text-xs p-1.5 rounded hover:bg-slate-800">{leftCollapsed ? '⏵' : '⏴'}</button>
        </div>
        <div class="flex-1 min-h-0 p-3 pb-10 overflow-y-auto {leftCollapsed ? 'lg:hidden' : ''}">
          <PartyPanel onOpenLibrary={() => (modals.library = true)} />
        </div>
      </aside>

      <section class="flex-1 flex-col min-w-0 min-h-0 overflow-hidden {['story', 'combat', 'map'].includes(activeView) ? 'flex' : 'hidden lg:flex'}">
        <div class="hidden lg:flex shrink-0 px-3 pt-2 pb-1.5 border-b border-slate-800 bg-slate-900/40 items-center gap-2">
          <button onclick={() => (activeView = 'story')} class="px-3 py-1 rounded-lg text-xs font-medium {centerView === 'story' ? 'bg-indigo-600/25 text-indigo-200' : 'text-slate-400'}">💬 冒险叙事</button>
          <button onclick={() => (activeView = 'combat')} class="px-3 py-1 rounded-lg text-xs font-medium {centerView === 'combat' ? 'bg-indigo-600/25 text-indigo-200' : 'text-slate-400'}">
            ⚔️ 战场 {#if app.state.combat.active}<span class="ml-1 inline-block w-2 h-2 rounded-full bg-rose-500 animate-ping"></span>{/if}
          </button>
          <button onclick={() => (activeView = 'map')} class="px-3 py-1 rounded-lg text-xs font-medium {centerView === 'map' ? 'bg-indigo-600/25 text-indigo-200' : 'text-slate-400'}">🗺️ 迷雾地图</button>
        </div>

        <div class="flex-1 min-h-0 overflow-hidden">
          {#if centerView === 'story'}
            <StoryPanel onGoCombat={() => (activeView = 'combat')} />
          {:else if centerView === 'combat'}
            <CombatPanel onOpenHistory={() => (modals.history = true)} onGoStory={() => (activeView = 'story')} />
          {:else}
            <MapPanel />
          {/if}
        </div>
      </section>

      <aside class="sidebar-drawer flex-col overflow-hidden border-l border-slate-800 min-h-0 lg:shrink-0 transition-[width] duration-200 {activeView === 'tools' ? 'flex max-lg:flex-1' : 'hidden lg:flex'}" style={`--drawer-width: ${rightCollapsed ? '38px' : '25%'}`}>
        <div class="hidden lg:flex shrink-0 justify-start p-1 border-b border-slate-800">
          <button title={rightCollapsed ? '展开工具侧栏' : '收起工具侧栏'} aria-label={rightCollapsed ? '展开工具侧栏' : '收起工具侧栏'} onclick={() => (rightCollapsed = !rightCollapsed)} class="text-xs p-1.5 rounded hover:bg-slate-800">{rightCollapsed ? '⏴' : '⏵'}</button>
        </div>
        <div class="flex-1 min-h-0 p-3 pb-10 overflow-y-auto {rightCollapsed ? 'lg:hidden' : ''}">
          <RightPanel />
        </div>
      </aside>
    </main>

    <nav class="lg:hidden shrink-0 grid grid-cols-5 border-t border-slate-800 bg-slate-900/95 pb-[env(safe-area-inset-bottom)]">
      {#each [['story', '💬', '叙事'], ['combat', '⚔️', '战场'], ['map', '🗺️', '地图'], ['party', '👥', '小队'], ['tools', '🧰', '工具']] as [id, ic, lb]}
        <button onclick={() => (activeView = id)} class="py-2.5 flex flex-col items-center justify-center gap-0.5 text-[11px] transition {activeView === id ? 'text-indigo-300 font-bold' : 'text-slate-400'}">
          <span class="text-base leading-none">{ic}</span>
          <span>{lb}</span>
        </button>
      {/each}
    </nav>

    {#if app.toastMsg}
      <div class="fixed bottom-16 lg:bottom-5 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-full bg-indigo-600 text-white text-xs font-medium shadow-xl">{app.toastMsg}</div>
    {/if}

    {#if modals.admin}
      <div class="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4" role="dialog">
        <div class="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-xs p-4 space-y-3 text-xs">
          <div class="font-bold text-sm text-amber-300">🔑 认领多端管理员权限</div>
          <p class="text-slate-400">输入服务端启动终端打印的 <code>ADMIN_KEY</code>：</p>
          <input bind:value={adminKeyInput} placeholder="例如：A1B2C3D4" class="inp uppercase font-mono text-center" />
          <div class="flex justify-end gap-2">
            <button onclick={() => (modals.admin = false)} class="px-3 py-1.5 rounded-lg bg-slate-800">取消</button>
            <button onclick={submitAdminClaim} class="px-4 py-1.5 rounded-lg bg-amber-600 text-white font-bold">确认提权</button>
          </div>
        </div>
      </div>
    {/if}

    {#if modals.rules}<RulesGuideModal onClose={() => (modals.rules = false)} />{/if}
    {#if modals.worlds}<WorldManagerModal onClose={() => (modals.worlds = false)} />{/if}
    {#if modals.library}<LibraryModal onClose={() => (modals.library = false)} />{/if}
    {#if modals.ai}<AiSettingsModal onClose={() => (modals.ai = false)} />{/if}
    {#if modals.history}<BattleHistoryModal onClose={() => (modals.history = false)} />{/if}
    {#if modals.theme}<ThemeModal onClose={() => (modals.theme = false)} />{/if}
    {#if modals.update}<UpdateModal open={true} isHost={app.isHost} updateInfo={app.updateInfo} onUpdateInfo={(info) => (app.updateInfo = info)} onClose={() => (modals.update = false)} />{/if}
  </div>
{/if}

<style>
  @media (min-width: 1024px) { .sidebar-drawer { width: var(--drawer-width); } }
</style>
