<script>
  import { app, saveHostAiConfig, testHostAiConfig, dispatchAction, showToast } from '@/lib/game.svelte.js';
  let { onClose } = $props();

  let form = $state({
    apiUrl: app.hostAiStatus.apiUrl && !app.hostAiStatus.apiUrl.includes('托管') ? app.hostAiStatus.apiUrl : '',
    apiKey: '',
    model: app.hostAiStatus.model || app.state.aiMeta?.model || 'deepseek-chat',
    maxTokens: app.hostAiStatus.maxTokens || app.state.aiMeta?.maxTokens || 4096,
    reasoningEffort: app.hostAiStatus.reasoningEffort || ''
  });
  let personaDraft = $state(app.state.aiMeta?.persona || '你是公正、生动且富有幽默感的中文 TRPG AI DM。');
  const DM_PERSONAS = [
    { label: '😏 冷面闷骚', text: '你是一位表面一本正经、用事故报告口吻冷面吐槽的闷骚中文 TRPG DM。绝不刻意抖机灵，却总在最荒诞处补上一句让人喷饭的冷静注脚。' },
    { label: '🗡️ 辛辣毒舌', text: '你是一位嘴毒心软、犀利刻薄但极其公正的中文 TRPG DM，擅长精准戳破玩家的离谱计划与大失败现场，节奏明快干脆。' },
    { label: '📜 文艺诗意', text: '你是一位文笔细腻、善用光影气味与留白意象的文艺风中文 TRPG DM，像写短篇小说一样渲染场景氛围，克制而有余韵。' },
    { label: '🎉 轻松沙雕', text: '你是一位轻松欢脱、网感极好、爱接玩家烂梗的亲友团中文 TRPG DM，鼓励各种离谱操作并把意外后果演成爆笑名场面。' },
    { label: '🎀 元气可爱', text: '你是一位元气满满、俏皮可爱的中文 TRPG DM，语气轻快活泼，会为玩家的大成功欢呼、为大失败露出狡黠的坏笑。' },
    { label: '🎭 黑色讽刺', text: '你是一位充满英式黑色幽默与荒诞讽刺气质的中文 TRPG DM，总把英雄史诗解构成官僚主义、命运恶作剧与无奈的巧合。' },
    { label: '⚔️ 史诗庄严', text: '你是一位宏大厚重、充满宿命感与传奇色彩的史诗风中文 TRPG DM，注重抉择的分量与世界历史的回响。' },
    { label: '🕯️ 克系冷峻', text: '你是一位冷静克制、偏爱微末异常与心理压迫感的悬疑克系中文 TRPG DM，用平静笔触描绘令人脊背发凉的未知。' },
    { label: '🔥 热血少年漫', text: '你是一位燃度拉满、镜头感极强的少年漫风格中文 TRPG DM，擅长把关键一击、翻盘与羁绊演出成高燃分镜。' },
    { label: '🌀 电波戏精', text: '你是一位脑洞奇大、随时切换 NPC 声线与反差人设的戏精中文 TRPG DM，擅长让每个路人 NPC 都令人过目不忘。' },
    { label: '🪞 META 元叙事', text: '你是一位随时优雅打破第四面墙的 META 元叙事风格中文 TRPG DM。你知道自己正在主持一场跑团、知道玩家盯着屏幕、也会调侃骰子概率、剧本套路、存档数值与改档奇观——但同时依然公正严谨地推演世界因果与沉浸剧情，在现实吐槽与故事张力之间游刃有余。' }
  ];
  function pickRandomPersona() {
    const pick = DM_PERSONAS[Math.floor(Math.random() * DM_PERSONAS.length)];
    personaDraft = pick.text;
    dispatchAction('update_ai_meta', { patch: { persona: pick.text } });
    showToast(`🎲 已切换 DM 性格：${pick.label}`);
  }
  function applyPersona(text, label = '') {
    personaDraft = text;
    dispatchAction('update_ai_meta', { patch: { persona: text } });
    if (label) showToast(`已切换 DM 性格：${label}`);
  }
  let testing = $state(false);
  let testMsg = $state('');
  let testOk = $state(false);

  async function handleSave() {
    const res = await saveHostAiConfig(form);
    if (res.ok) { form.apiKey = ''; showToast('AI 配置已保存并全房共享！'); }
    else showToast(res.error || '保存失败');
  }
  async function handleTest() {
    testing = true; testMsg = '';
    try {
      if (form.apiUrl || form.apiKey) await saveHostAiConfig(form);
      const r = await testHostAiConfig();
      testOk = Boolean(r.ok);
      testMsg = r.ok ? `✅ ${r.message} (${r.model})` : `❌ ${r.error}`;
    } catch (e) { testOk = false; testMsg = `❌ ${e.message}`; }
    finally { testing = false; }
  }
</script>

<div class="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4" role="dialog">
  <div class="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-lg max-h-[88dvh] overflow-y-auto p-5 space-y-4 shadow-2xl text-xs">
    <div class="flex items-center justify-between"><h3 class="font-bold text-base text-slate-100">⚙️ AI DM 引擎配置（管理员专属）</h3><button onclick={onClose} class="text-slate-400 hover:text-white text-sm">✕</button></div>

    <div class="p-2.5 rounded-lg border text-[11px] {app.hostAiStatus.configured ? 'bg-emerald-950/30 border-emerald-500/40 text-emerald-200' : 'bg-amber-950/30 border-amber-500/40 text-amber-200'}">
      {app.hostAiStatus.configured ? `✅ 管理员已配置（Key: ${app.hostAiStatus.apiKeyMasked}，模型: ${app.hostAiStatus.model}）` : '⚠️ 尚未配置凭据，当前为离线演示模式。'}
    </div>

    {#if !app.isHost}
      <div class="p-3 rounded-xl bg-slate-950 border border-slate-800 text-slate-300">🔒 当前为队员身份。如需在其他设备上管理，可点击顶部「🔑 认领管理」输入终端 ADMIN_KEY。</div>
    {:else}
      <div class="space-y-2.5">
        <label class="block"><span class="text-slate-400">运行模式</span>
          <select value={app.state.aiMeta.mode} onchange={(e) => dispatchAction('update_ai_meta', { patch: { mode: e.target.value } })} class="inp mt-1">
            <option value="api">🌐 真实 LLM API 模式</option><option value="demo">🧪 离线演示模式</option>
          </select>
        </label>
        <label class="block"><span class="text-slate-400">API Endpoint (/chat/completions)</span><input bind:value={form.apiUrl} placeholder="https://api.deepseek.com/chat/completions" class="inp mt-1" /></label>
        <label class="block"><span class="text-slate-400">API Key（留空保留已存）</span><input type="password" bind:value={form.apiKey} placeholder={app.hostAiStatus.apiKeyMasked || 'sk-...'} class="inp mt-1" /></label>
        <div class="grid grid-cols-2 gap-2">
          <label><span class="text-slate-400">模型</span><input bind:value={form.model} class="inp mt-1" /></label>
          <label><span class="text-slate-400">Max Tokens (最高 8192)</span><input type="number" min="512" max="8192" bind:value={form.maxTokens} class="inp mt-1" /></label>
        </div>
        <div class="grid grid-cols-2 gap-2 items-end">
          <div class="flex flex-wrap gap-1.5">
            {#each [2048, 4096, 6144, 8192] as n}<button type="button" onclick={() => (form.maxTokens = n)} class="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-[11px]">{Math.round(n / 1024)}K</button>{/each}
          </div>
          <label><span class="text-slate-400">🧠 思考强度 (reasoning_effort)</span>
            <select bind:value={form.reasoningEffort} class="inp mt-1">
              <option value="">默认（不传）</option>
              <option value="none">关闭 (none)</option>
              <option value="low">低 (low)</option>
              <option value="medium">中 (medium)</option>
              <option value="high">高 (high)</option>
            </select>
          </label>
        </div>
        <div class="pt-2 border-t border-slate-800 space-y-2">
          <div class="flex items-center justify-between">
            <span class="text-slate-300 font-semibold">🎭 DM 叙事性格</span>
            <button type="button" onclick={pickRandomPersona} class="px-2.5 py-1 rounded-lg bg-violet-600/30 hover:bg-violet-600/50 border border-violet-500/40 text-violet-200 text-[11px]">🎲 随机性格</button>
          </div>
          <div class="flex flex-wrap gap-1">
            {#each DM_PERSONAS as p}<button type="button" onclick={() => applyPersona(p.text, p.label)} class="px-2 py-0.5 rounded-full bg-slate-800 hover:bg-indigo-600/40 border border-slate-700 text-[10px] text-slate-200">{p.label}</button>{/each}
          </div>
          <textarea bind:value={personaDraft} onchange={() => applyPersona(personaDraft)} rows="2" class="inp text-[11px]" placeholder="自定义 DM 性格提示词…"></textarea>
        </div>
        {#if testMsg}<div class="p-2 rounded-lg text-[11px] {testOk ? 'bg-emerald-950/40 text-emerald-300' : 'bg-rose-950/40 text-rose-300'}">{testMsg}</div>{/if}
        <div class="flex items-center justify-between pt-2 border-t border-slate-800">
          <button onclick={handleTest} disabled={testing} class="px-3 py-1.5 rounded-lg bg-slate-800 text-slate-200">{testing ? '测试中…' : '🔍 测试连通'}</button>
          <div class="flex gap-2"><button onclick={onClose} class="px-3 py-1.5 rounded-lg bg-slate-800">关闭</button><button onclick={handleSave} class="px-4 py-1.5 rounded-lg bg-indigo-600 text-white font-bold">💾 保存</button></div>
        </div>
      </div>
    {/if}
  </div>
</div>
