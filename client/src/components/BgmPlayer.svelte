<script>
  import { app, showToast } from '@/lib/game.svelte.js';

  const moods = [
    { id: 'town', label: '🏘️ 城镇' }, { id: 'explore', label: '🌿 探索' },
    { id: 'dungeon', label: '🕯️ 地牢' }, { id: 'cyber', label: '💻 赛博' },
    { id: 'space', label: '🚀 太空' }, { id: 'battle', label: '⚔️ 战斗' }, { id: 'boss', label: '👑 Boss' }
  ];
  const somafmStations = [
    { id: 'groovesalad', name: 'Groove Salad', mood: 'town', desc: '轻松 / 城镇' },
    { id: 'lush', name: 'Lush', mood: 'town', desc: '休憩 / 对话' },
    { id: 'dronezone', name: 'Drone Zone', mood: 'dungeon', desc: '遗迹 / 神秘' },
    { id: 'deepspaceone', name: 'Deep Space One', mood: 'space', desc: '星际 / 探险' },
    { id: 'spacestation', name: 'Space Station Soma', mood: 'space', desc: '空间站 / 探索' },
    { id: 'thedarkzone', name: 'The Dark Zone', mood: 'boss', desc: '恐怖 / 首领' },
    { id: 'defcon', name: 'DEF CON Radio', mood: 'cyber', desc: '赛博 / 潜行' },
    { id: 'thetrip', name: 'The Trip', mood: 'battle', desc: '高速 / 战斗' },
    { id: 'thistle', name: 'ThistleRadio', mood: 'explore', desc: '森林 / 探索' },
    { id: 'bootliquor', name: 'Boot Liquor', mood: 'town', desc: '酒馆 / 轻松' }
  ];

  let open = $state(false);
  let mode = $state('auto');
  let sourceTab = $state('local');
  let isPlaying = $state(false);
  let activeSource = $state('');
  let volume = $state(0.45);
  let audioEl = $state(null);
  let currentLabel = $state('');
  let lastScene = '';
  let manualMood = $state('town');
  let biliInput = $state('');
  let biliEmbedUrl = $state('');
  let neteaseInput = $state('');
  let neteaseType = $state('2');
  let neteaseEmbedUrl = $state('');
  let failure = $state('');

  let currentNode = $derived(app.state.nodes?.find(n => n.id === app.state.location));
  let sceneMood = $derived.by(() => {
    if (app.state.combat?.active) {
      return app.state.combat.units?.some(u => u.tier === 'boss' && u.hp > 0) ? 'boss' : 'battle';
    }
    const explicit = currentNode?.bgm?.mood;
    if (moods.some(m => m.id === explicit)) return explicit;
    const desc = `${app.state.world?.title || ''} ${currentNode?.name || ''} ${currentNode?.desc || ''}`;
    if (/赛博|科技|义体|黑客/.test(desc)) return 'cyber';
    if (/星|空间站|飞船|太空/.test(desc)) return 'space';
    if (/地下|迷宫|遗迹|洞窟/.test(desc)) return 'dungeon';
    if (/城|酒馆|营地|广场/.test(desc)) return 'town';
    return 'explore';
  });

  function stopAll() {
    if (audioEl) { audioEl.pause(); audioEl.removeAttribute('src'); audioEl.load(); }
    biliEmbedUrl = '';
    neteaseEmbedUrl = '';
    activeSource = '';
    isPlaying = false;
    currentLabel = '';
  }
  function failPlay(err) {
    failure = err?.message || '音源不可播放（浏览器自动播放限制、网络或版权地域限制）';
    isPlaying = false;
    showToast(`音频播放失败：${failure}`);
  }
  async function playAudio(url, label, loop, source) {
    if (!audioEl) return;
    if (activeSource === source && currentLabel === label && isPlaying) return;
    stopAll();
    failure = '';
    activeSource = source;
    audioEl.src = url;
    audioEl.loop = loop;
    audioEl.volume = Number(volume);
    try { await audioEl.play(); isPlaying = true; currentLabel = label; }
    catch (err) { failPlay(err); }
  }
  function playLocalFile(fn, manual = true) {
    if (manual) mode = 'manual';
    return playAudio(`/bgm/${encodeURIComponent(fn)}`, fn, true, 'local');
  }
  function playSoma(st, manual = true) {
    if (manual) mode = 'manual';
    return playAudio(`https://ice2.somafm.com/${st.id}-128-mp3`, st.name, false, 'somafm');
  }
  function playMood(mood) {
    const file = (app.localBgmTracks || []).find(t => t.moods?.includes(mood) && app.localBgmFiles.includes(t.file))?.file;
    if (file) return playLocalFile(file, false);
    const station = somafmStations.find(s => s.mood === mood) || somafmStations[0];
    return playSoma(station, false);
  }
  function startAuto() {
    mode = 'auto';
    lastScene = sceneMood;
    return playMood(sceneMood);
  }
  $effect(() => {
    const mood = sceneMood;
    if (mode === 'auto' && isPlaying && lastScene !== mood) {
      lastScene = mood;
      playMood(mood);
    }
  });
  function selectSourceTab(tab) {
    if ((activeSource === 'bilibili' || activeSource === 'netease') && sourceTab !== tab) stopAll();
    sourceTab = tab;
  }
  function loadBilibili() {
    const m = String(biliInput || '').match(/(BV[a-zA-Z0-9]+)/i);
    if (!m) return showToast('请输入正确的 B 站 BV 号');
    stopAll(); failure = ''; mode = 'manual';
    biliEmbedUrl = `https://player.bilibili.com/player.html?bvid=${m[1]}&page=1&high_quality=1&autoplay=1`;
    activeSource = 'bilibili'; isPlaying = true; currentLabel = `B站 ${m[1]}`;
  }
  function loadNetease() {
    const m = String(neteaseInput || '').match(/(\d{5,})/);
    if (!m) return showToast('请输入正确的网易云音频 ID');
    stopAll(); failure = ''; mode = 'manual';
    neteaseEmbedUrl = `https://music.163.com/outchain/player?type=${neteaseType}&id=${m[1]}&auto=1&height=66`;
    activeSource = 'netease'; isPlaying = true; currentLabel = `网易云 #${m[1]}`;
  }
</script>

<div class="relative flex items-center">
  <button onclick={() => (open = !open)} class="px-2 sm:px-2.5 py-1.5 rounded-lg text-xs font-medium border flex items-center gap-1 max-w-[110px] sm:max-w-[160px] {isPlaying ? 'bg-emerald-500/20 border-emerald-500/50 text-emerald-300' : 'bg-slate-800 border-slate-700 text-slate-300'}">
    <span class="truncate">{isPlaying ? `🎵 ${currentLabel || '播放中'}` : '🎧'}</span>
    <span class="hidden sm:inline">{isPlaying ? '' : 'BGM'}</span>
  </button>
  {#if open}
    <div class="fixed inset-x-3 top-14 sm:inset-x-auto sm:right-3 sm:top-14 sm:w-[340px] z-50 max-h-[80dvh] overflow-y-auto bg-slate-900 border border-slate-700 rounded-xl shadow-2xl p-3 space-y-2.5 text-xs">
      <div class="flex items-center justify-between"><strong>🎧 场景氛围音乐</strong><button aria-label="关闭音乐面板" onclick={() => (open = false)}>✕</button></div>
      <div class="text-[11px] text-slate-400">当前：{moods.find(m => m.id === sceneMood)?.label || sceneMood} · 音乐只由本设备播放</div>
      <div class="grid grid-cols-3 gap-1 text-[11px]">
        <button onclick={startAuto} class="py-1.5 rounded {mode === 'auto' ? 'bg-indigo-600' : 'bg-slate-800'}">▶ 场景自动</button>
        <button onclick={() => (mode = 'manual')} class="py-1.5 rounded {mode === 'manual' ? 'bg-indigo-600' : 'bg-slate-800'}">手动锁定</button>
        <button onclick={() => { mode = 'off'; stopAll(); }} class="py-1.5 rounded {mode === 'off' ? 'bg-rose-700' : 'bg-slate-800'}">⏹ 关闭</button>
      </div>
      <div class="grid grid-cols-4 gap-1 text-[11px]">
        <button onclick={() => selectSourceTab('local')} class="py-1.5 rounded border {sourceTab === 'local' ? 'border-indigo-400' : 'border-slate-700'}">本地库</button>
        <button onclick={() => selectSourceTab('somafm')} class="py-1.5 rounded border {sourceTab === 'somafm' ? 'border-indigo-400' : 'border-slate-700'}">SomaFM</button>
        <button onclick={() => selectSourceTab('bilibili')} class="py-1.5 rounded border {sourceTab === 'bilibili' ? 'border-indigo-400' : 'border-slate-700'}">B站</button>
        <button onclick={() => selectSourceTab('netease')} class="py-1.5 rounded border {sourceTab === 'netease' ? 'border-indigo-400' : 'border-slate-700'}">网易云</button>
      </div>
      {#if sourceTab === 'local'}
        <p class="text-[11px] text-slate-400">将音频放在 <code>data/bgm/</code>，并在 <code>tracks.json</code> 配置 moods 标签，可按场景自动切换。</p>
        <div class="max-h-40 overflow-y-auto space-y-1">
          {#each app.localBgmFiles as fn}
            <button onclick={() => playLocalFile(fn)} class="block w-full p-1.5 text-left rounded bg-slate-800 hover:bg-indigo-600/30 truncate">🎵 {fn}</button>
          {:else}
            <p class="p-2 bg-slate-950 text-slate-500">暂无本地曲目</p>
          {/each}
        </div>
      {:else if sourceTab === 'somafm'}
        <div class="grid grid-cols-2 gap-1.5 max-h-48 overflow-y-auto">
          {#each somafmStations as st}
            <button onclick={() => playSoma(st)} class="rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 p-1.5 text-left"><strong class="block truncate">{st.name}</strong><span class="text-[10px] text-slate-400">{st.desc}</span></button>
          {/each}
        </div>
        <p class="text-[10px] text-amber-300">第三方电台的应用内嵌播放须取得音源方授权；正式发布前请核实许可。</p>
      {:else if sourceTab === 'bilibili'}
        <div class="flex gap-1"><input class="inp text-xs py-1" bind:value={biliInput} placeholder="BV 号" /><button onclick={loadBilibili} class="px-2 rounded bg-pink-600">加载</button></div>
        {#if biliEmbedUrl}<iframe title="Bilibili 音频" src={biliEmbedUrl} class="w-full aspect-video" allowfullscreen></iframe>{/if}
      {:else}
        <div class="flex gap-1"><select bind:value={neteaseType} class="bg-slate-800 rounded px-1"><option value="2">单曲</option><option value="0">歌单</option></select><input class="inp text-xs py-1" bind:value={neteaseInput} placeholder="音乐 ID" /><button onclick={loadNetease} class="px-2 rounded bg-rose-600">加载</button></div>
        {#if neteaseEmbedUrl}<iframe title="网易云音乐" src={neteaseEmbedUrl} class="w-full h-24" ></iframe>{/if}
      {/if}
      <div class="flex items-center gap-2 pt-1 border-t border-slate-800">
        {#if isPlaying}<button onclick={stopAll} class="rounded px-2 py-1 bg-rose-500/20 text-rose-300">⏹ 停播</button>{/if}
        <label for="bgm-volume" class="text-[11px]">音量</label>
        <input id="bgm-volume" type="range" min="0" max="1" step="0.05" bind:value={volume} oninput={() => { if (audioEl) audioEl.volume = volume; }} class="flex-1 accent-indigo-500" />
        <span class="w-7 text-right text-slate-400">{Math.round(volume * 100)}%</span>
      </div>
      {#if failure}<p class="text-rose-300 text-[11px]" role="alert">{failure}</p>{/if}
    </div>
  {/if}
  <audio bind:this={audioEl} onerror={() => { if (activeSource === 'local' || activeSource === 'somafm') failPlay(new Error('音源无法载入')); }} class="hidden"></audio>
</div>
