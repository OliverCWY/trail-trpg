<script>
  import { app, getRuleset, getCombatRules, RULE_MODS } from '@/lib/game.svelte.js';
  let { onClose } = $props();
  let rs = $derived(getCombatRules(app.state));
</script>

<div class="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4" role="dialog">
  <div class="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-3xl max-h-[85dvh] flex flex-col overflow-hidden shadow-2xl">
    <div class="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between">
      <h3 class="font-bold text-base text-slate-100">📖 机制简介 · 当前规则池：{rs.name}</h3>
      <button onclick={onClose} class="text-slate-400 hover:text-white text-sm">✕</button>
    </div>

    <div class="p-5 overflow-y-auto space-y-4 text-xs text-slate-300 leading-relaxed">
      {#if rs.id === 'hsr_combat'}
        <section class="space-y-1.5">
          <h4 class="text-sm font-bold text-amber-300">1. 星穹铁道规则池：弱点击破与八大核心体系</h4>
          <ul class="list-disc pl-5 space-y-1">
            <li><strong>7 种属性</strong>：物理、火、冰、雷、风、量子、虚数。命中敌人弱点可削减韧性条；韧性归零触发<strong>弱点击破</strong>（破韧伤 + 推条 + 专属状态）。</li>
            <li><strong>八大体系</strong>：直伤、DoT（可引爆）、击破/超击破、独立召唤物、零 AV 追击、百分比拉条、零 AV 反击架势、3 层叠层爆发（免蓝 +35%）。</li>
          </ul>
        </section>
      {:else if rs.checkMode === 'd100'}
        <section class="space-y-1.5">
          <h4 class="text-sm font-bold text-amber-300">1. 克系调查规则池：d100 百分骰与精神压力</h4>
          <ul class="list-disc pl-5 space-y-1">
            <li><strong>d100 检定</strong>：掷出 <code>≤ 成功率</code> 即成功；<code>1~5</code> 大成功，<code>96~100</code> 大失败。</li>
            <li><strong>无元素反应</strong>：主打线索推理、私密线索（仅对应调查员可见）与压力值（满 100 触发美德或精神折磨）。</li>
          </ul>
        </section>
      {:else if rs.hasReactions}
        <section class="space-y-1.5">
          <h4 class="text-sm font-bold text-amber-300">1. {rs.name}：七元素反应表{rs.id === 'xianxia_cultivation' ? '（五行同源：金≡雷、木≡草、土≡岩）' : ''}</h4>
          <p class="text-[11px] text-slate-400">仅开启元素反应模块的世界生效（提瓦特、修仙、神界或自定义混搭；纯克系/星铁默认关闭）。风扩散与岩结晶固定消耗 0.5 元素量，其余反应消耗 1.0。</p>
          <div class="overflow-x-auto">
            <table class="w-full border-collapse text-left">
              <thead>
                <tr class="bg-slate-950 text-slate-200"><th class="border border-slate-700 px-2 py-1">组合</th><th class="border border-slate-700 px-2 py-1">反应</th><th class="border border-slate-700 px-2 py-1">实战效果</th></tr>
              </thead>
              <tbody>
                <tr><td class="border border-slate-800 px-2 py-1">火+冰 / 火+水</td><td class="border border-slate-800 px-2 py-1 font-bold text-rose-300">融化 / 蒸发</td><td class="border border-slate-800 px-2 py-1">1.5× / 1.3× 单体爆发</td></tr>
                <tr><td class="border border-slate-800 px-2 py-1">冰+水</td><td class="border border-slate-800 px-2 py-1 font-bold text-sky-300">冻结</td><td class="border border-slate-800 px-2 py-1">推条（受 1.5× 周期上限约束）</td></tr>
                <tr><td class="border border-slate-800 px-2 py-1">雷+水</td><td class="border border-slate-800 px-2 py-1 font-bold text-violet-300">感电</td><td class="border border-slate-800 px-2 py-1">2回合电弧DoT + 推条（保留潮湿）</td></tr>
                <tr><td class="border border-slate-800 px-2 py-1">火+雷 / 冰+雷</td><td class="border border-slate-800 px-2 py-1 font-bold text-orange-300">超载 / 超导</td><td class="border border-slate-800 px-2 py-1">爆炸溅射+破防 / <strong>仅降低物理防御</strong></td></tr>
                <tr><td class="border border-slate-800 px-2 py-1">风+火水冰雷</td><td class="border border-slate-800 px-2 py-1 font-bold text-emerald-300">扩散</td><td class="border border-slate-800 px-2 py-1">0.5弱消耗 + 溅射并传染弱附着（异色触发二次反应）</td></tr>
                <tr><td class="border border-slate-800 px-2 py-1">草+火/雷/水</td><td class="border border-slate-800 px-2 py-1 font-bold text-lime-300">燃烧 / 激化 / 绽放</td><td class="border border-slate-800 px-2 py-1">灼烧DoT / 雷草+30% / 草原核（火雷引爆）</td></tr>
                <tr><td class="border border-slate-800 px-2 py-1">岩+火水冰雷</td><td class="border border-slate-800 px-2 py-1 font-bold text-amber-300">结晶</td><td class="border border-slate-800 px-2 py-1">0.5弱消耗 + 生成护盾</td></tr>
              </tbody>
            </table>
          </div>
        </section>
      {:else}
        <section class="space-y-1.5">
          <h4 class="text-sm font-bold text-amber-300">1. {rs.name}：经典五维 d20 检定与直伤战斗</h4>
          <p>当前世界未启用元素反应与韧性条，专注五维检定、站位博弈、装备与自由发挥裁定。</p>
        </section>
      {/if}

      <section class="space-y-1.5">
        <h4 class="text-sm font-bold text-indigo-300">2. v12 核心战斗公式（5类伤害 + 双护甲/地表 + 装备驱动）</h4>
        <ul class="list-disc pl-5 space-y-1">
          <li><strong>5 类伤害定位</strong>：单体 <code>2.0×</code> 斩首；战区扩散主 <code>1.45×</code> + 同站位全部副目标 <code>0.80×</code>；群攻 <code>0.82×</code> 全体无衰减；弹射 5 段随机（零溢出、重复衰减 <code>0.76</code>、高总削韧 <code>1.75×</code>）；DoT 首击 <code>0.65×</code> + 2 回合无视防御 <code>0.85×</code>（重复施加 <code>1.15×</code> 引爆）。</li>
          <li><strong>双轨嘲讽与换装</strong>：口头嘲讽加仇恨；强制嘲讽按敌方行动次数锁定；战中换装消耗 <code>0.8×AV</code>。</li>
          <li><strong>平衡边界</strong>：速度无硬上限（最低 40）；常规护盾上限 50% 最大 HP；推条累计上限 1.5× 行动周期；10 格标准 / 13 格超重上限（<code>≤5格</code>轻装 +10%速、-10%耗蓝）。</li>
        </ul>
      </section>
      <section class="space-y-2 border-t border-slate-700 pt-3">
        <h4 class="font-bold text-indigo-300">3. 已开启 Mod：详细机制说明</h4>
        {#if !app.state.mods?.length}<p>未启用可选 Mod。</p>{/if}
        {#each app.state.mods || [] as id}
          {#if RULE_MODS[id]}<div class="p-2 rounded-lg bg-slate-950"><strong>{RULE_MODS[id].name}</strong><p class="mt-1 text-slate-400">{RULE_MODS[id].desc}</p><p class="mt-1 text-indigo-200/80">{RULE_MODS[id].dmHint}</p></div>{/if}
        {/each}
        <p>One More 只在实际击破或元素反应时触发，每主行动最多一次；追击、反击与其共享最多 2 次免费连动。再动不重复结算持续效果。AV 是底层调度器。</p>
      </section>
    </div>
  </div>
</div>
