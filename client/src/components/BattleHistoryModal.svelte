<script>
  import { app } from '@/lib/game.svelte.js';
  let { onClose } = $props();
  let expanded = $state({});
</script>

<div class="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4" role="dialog">
  <div class="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-2xl max-h-[82dvh] flex flex-col overflow-hidden shadow-2xl">
    <div class="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between">
      <h3 class="font-bold text-base text-slate-100">📜 历史战役档案</h3>
      <button onclick={onClose} class="text-slate-400 hover:text-white text-sm">✕</button>
    </div>
    <div class="p-4 overflow-y-auto space-y-3 text-xs">
      {#if !app.state.battleHistory?.length}<div class="text-center py-8 text-slate-400">暂无已归档战役。</div>{/if}
      {#each (app.state.battleHistory || []) as bh (bh.id)}
        <div class="rounded-xl bg-slate-950/80 border border-slate-800 p-3 space-y-2">
          <button type="button" onclick={() => (expanded[bh.id] = !expanded[bh.id])} class="w-full flex items-center justify-between text-left">
            <div>
              <div class="font-bold text-sm text-slate-100">{bh.title}</div>
              <div class="text-[11px] text-slate-400">{bh.result} · {bh.turns} 动 · {bh.time}</div>
            </div>
            <span class="text-indigo-400">{expanded[bh.id] ? '收起 ▲' : '展开 ▼'}</span>
          </button>
          {#if expanded[bh.id]}
            <div class="pt-2 border-t border-slate-800 space-y-1 max-h-60 overflow-y-auto text-[11px] text-slate-300">
              <div class="text-indigo-200">详细过程已并入主聊天记录；本处保存索引与结算审计，不再维护重复日志。</div>
              {#if bh.auditLog?.length}<div class="font-bold text-amber-300">战时数值修改记录：</div>{#each bh.auditLog as audit}<div>🕵️ {audit.by}：{audit.change}</div>{/each}{/if}
              <div>战报结算：{bh.dmSettled ? '✅ 已处理' : '待 DM 处理'}</div>
            </div>
          {/if}
        </div>
      {/each}
    </div>
  </div>
</div>
