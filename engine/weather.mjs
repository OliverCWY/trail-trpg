import { getCombatRules } from './rulesets.mjs';
import { isOutdoorNode } from './rules.mjs';
import { normalizeAura } from './balance.mjs';
import { resolveDamage } from './damage.mjs';

export function applyWeatherPulse(state) {
  const rs = getCombatRules(state);
  const weather = state.weather || '晴朗';
  const outdoor = isOutdoorNode(state);
  if (!rs.hasReactions || !outdoor) {
    return { applied: false, text: `🕒【环境脉动】战场时间流逝（${outdoor ? `天气：${weather}` : '室内环境'}）` };
  }
  const units = (state.combat?.units || []).filter(u => u.hp > 0 && !u.isFate && !u.isSummon && !u.isEnv);
  if (weather === '细雨' || weather === '雷暴') {
    let count = 0;
    for (const u of units) { if (!u.aura) { u.aura = '潮湿'; count++; } }
    return { applied: count > 0, text: `🌧️【天气脉动·${weather}】雨水浸湿露天战场${count > 0 ? `，${count} 名单位获得【潮湿】附着` : '（场上单位均已有附着）'}！` };
  }
  if (weather === '降雪' || weather === '暴雪') {
    let count = 0;
    for (const u of units) { if (!u.aura) { u.aura = '冰'; count++; } }
    return { applied: count > 0, text: `❄️【天气脉动·${weather}】寒雪飘落露天战场${count > 0 ? `，${count} 名单位获得【冰】附着` : '（场上单位均已有附着）'}！` };
  }
  if (weather === '大风' && (rs.elements || []).includes('风')) {
    const swirled = [];
    for (const u of units) {
      if (u.aura && ['火', '潮湿', '冰', '雷'].includes(normalizeAura(u.aura))) {
        const dmg = Math.max(2, Math.round((u.maxHp || 40) * 0.04));
        const hit = resolveDamage({ state, target: u, rawAmount: dmg, ignoreDef: true, damageType: '风' });
        swirled.push(`${u.name}(${u.aura}扩散 盾-${hit.shieldAbsorbed}/HP-${hit.hpLost})`);
      }
    }
    return { applied: swirled.length > 0, text: swirled.length ? `💨【天气脉动·大风】狂风卷动场上元素：${swirled.join('、')}！` : `💨【天气脉动·大风】狂风掠过战场（无残留元素，未触发扩散）。` };
  }
  return { applied: false, text: `🌤️【环境脉动】露天天气：${weather}，战局继续推进。` };
}

