/**
 * 独立规则池（Ruleset Pool）+ 可组合规则 Mod（Composable Mods）
 */

export const RULESETS = {
  genshin_reaction: {
    id: 'genshin_reaction',
    dmSkillExamples: '[{"name":"风涡弹射","damageType":"风","scope":"bounce","powerTier":2,"desc":"5段风弹射扩散元素(弱消耗0.5)"},{"name":"战地鼓舞","damageType":"水","scope":"aoe_allies","powerTier":2,"advancePct":0.25,"bonusBuff":{"target":"aoe_allies","name":"激流","stat":"atk","delta":4,"turns":2}}]',
    name: '提瓦特 · 七元素反应',
    elements: ['物理', '火', '水', '冰', '雷', '风', '草', '岩'],
    defaultResources: { '摩拉': 1500, '补给': 6, '冒险声望': 0, '时间(小时)': 0 },
    hasToughness: false,
    maxEnemies: 5,
    encounterHint: '同屏最多 5 只，推荐 1 精英 + 2~3 小怪（近身/远处/掩体混编），Boss 战配 2 精英或 2~3 小怪。',
    archetypes: ['直伤', '元素反应', '护盾支援'],
    dmSkillConstraint: '【创建技能约束】你在提瓦特规则池中通过 patch_state 赐予/顿悟技能时，必须指定 damageType（物理/火/水/冰/雷/风/草/岩）与合理的 scalingStat（力量/敏捷/智力/感知/魅力，物理或近战火剑可用力量）。',
    dmRulesPrompt: `### 当前规则池：提瓦特 · 七元素反应（genshin_reaction）
- **七元素反应体系**：火+冰=融化(1.5×)、火+水=蒸发(1.3×)、冰+水=冻结(推条，最多半个基础行动周期)、雷+水=感电(2回合电弧DoT+最多推条2AV，保留潮湿)、火+雷=超载(爆炸溅射+破防)、冰+雷=超导(仅降低物理防御2回合)、风+火/水/冰/雷=扩散(32%溅射+传染附着)、草+火=燃烧(2回合DoT)、草+雷=激化(雷草易伤+30%)、草+水=绽放(草原核，火/雷引爆)、岩+火/水/冰/雷=结晶(护盾)。`
  },

  hsr_combat: {
    id: 'hsr_combat',
    dmSkillExamples: '[{"name":"流星弹幕","damageType":"火","scope":"bounce","powerTier":2,"toughnessDmg":20,"desc":"5段高总削韧弹射(1.75×总削韧)"},{"name":"战术拉条","damageType":"虚数","scope":"ally_single","powerTier":1.5,"advancePct":0.35,"bonusBuff":{"target":"ally_single","name":"聚焦","stat":"atk","delta":5,"turns":2}}]',
    name: '星穹铁道 · 弱点击破与八大体系',
    elements: ['物理', '火', '冰', '雷', '风', '量子', '虚数'],
    defaultResources: { '信用点': 2000, '补给': 5, '探索声望': 0, '时间(小时)': 0 },
    hasToughness: true,
    maxEnemies: 5,
    encounterHint: '同屏最多 5 只，推荐 2 精英 + 2~3 小怪或 3 精英，注意分配不同弱点。',
    archetypes: ['直伤', 'DoT', '击破', '召唤', '追击', '拉条', '反击', '叠层'],
    dmSkillConstraint: '【创建技能约束】你在星穹铁道规则池中通过 patch_state 赐予/顿悟技能时，必须明确指定 damageType（物理/火/冰/雷/风/量子/虚数）与 archetype（直伤/DoT/击破/召唤/追击/拉条/反击/叠层）及对应参数（如 toughnessDmg、summonName）。',
    dmRulesPrompt: `### 当前规则池：星穹铁道 · 弱点击破与八大体系（hsr_combat）
- **7 种命途属性**：物理、火、冰、雷、风、量子、虚数。命中弱点削韧，韧性归零触发弱点击破（破韧伤 + 推条 + 专属控制/DoT）。
- **八大流派体系**：
  1. **直伤**：高倍率暴击爆发。
  2. **DoT**：挂持续伤或提前引爆场上 DoT。
  3. **击破**：高削韧（35~40）并在目标破韧后触发超击破。
  4. **召唤**：在行动条上部署独立召唤物自动协同攻击。
  5. **追击**：攻击后触发不消耗主回合的追加打击。
  6. **拉条**：提前一名其他队友的行动，最多半个基础行动周期。
  7. **反击**：进入反击/烧血姿态，受击时零 AV 自动反击敌人。
  8. **叠层**：队友行动为其积累层数，满 3 层释放终结爆发技免耗蓝且伤害 +35%。`
  },

  classic_trpg: {
    id: 'classic_trpg',
    dmSkillExamples: '[{"name":"战区火球","damageType":"火","scope":"splash","powerTier":2,"desc":"引爆主目标及同站位全部敌人"},{"name":"诡计斩","damageType":"物理","scope":"single","powerTier":2,"customEffect":"尝试缴械目标武器，由DM裁定"}]',
    name: '经典奇幻/科幻 · 通用元素跑团',
    elements: ['物理', '火', '水', '冰', '雷', '风', '草', '岩'],
    defaultResources: { '金币': 50, '声望': 0, '恶名度': 0, '时间(小时)': 0 },
    hasToughness: false,
    maxEnemies: 5,
    encounterHint: '同屏最多 5 只，推荐 1 精英 + 2~3 杂兵。',
    archetypes: ['直伤', '控制', '支援'],
    dmSkillConstraint: '【创建技能约束】通过 patch_state 赐予/顿悟技能时，请显式填写 damageType、scalingStat、scope 与合理耗蓝/倍率。',
    dmRulesPrompt: `### 当前规则池：经典通用跑团（classic_trpg）
- 支持物理与 7 元素基础反应、双轨嘲讽、援护挡刀与自由合击。`
  },

  xianxia_cultivation: {
    id: 'xianxia_cultivation',
    dmSkillExamples: '[{"name":"庚金散剑","damageType":"金","scope":"bounce","powerTier":2,"desc":"5段金(雷)剑气弹射，遇木(草)触发激化"},{"name":"青木灵阵","damageType":"木","scope":"splash","powerTier":2,"bonusBuff":{"target":"self","name":"护体木罡","stat":"def","delta":3,"turns":2}}]',
    name: '修仙 · 五行生克与境界',
    elements: ['物理', '金', '木', '水', '火', '土', '冰', '风'],
    defaultResources: { '灵石': 300, '丹药': 5, '宗门声望': 0, '时间(小时)': 0 },
    hasToughness: false,
    hasReactions: true,
    maxEnemies: 4,
    encounterHint: '同屏最多 4 只，偏精锐编组：推荐 1 主修(精英/Boss) + 1~2 护法或阵眼。',
    archetypes: ['直伤', '五行反应', '剑气弹射', '护盾灵阵'],
    dmSkillConstraint: '【创建技能约束】修仙五行与七元素同源（金≡雷、木≡草、土≡岩、水≡水、火≡火，冰/风为异灵根），可用 powerTier(1~4) 自动换算倍率或手动指定 mult/cost。',
    dmRulesPrompt: `### 当前规则池：修仙 · 五行生克（xianxia_cultivation）
- **五行同源映射**：金≡雷（庚金雷法）、木≡草、土≡岩、水≡水、火≡火，与提瓦特反应表完全互通（火克金=超载炸甲、金克木=激化锐伤、水+金=感电、木生火=炽燃、水克火=蒸发、土+元素=结晶护盾）。
- **境界与渡劫**：可结合危机时钟演绎灵气突破、心魔与雷劫。`
  },

  cthulhu_d100: {
    id: 'cthulhu_d100',
    dmSkillExamples: '[{"name":"霰弹清场","damageType":"物理","scope":"splash","powerTier":2,"desc":"重创近身同站位全部目标"},{"name":"旧印诵咒","damageType":"火","scope":"single","powerTier":2,"customEffect":"对异界生物造成仪式打断，由DM裁定"}]',
    name: '克系调查 · d100 检定',
    elements: ['物理', '火', '水', '冰', '雷'],
    defaultResources: { '资金': 120, '线索点': 0, '警戒度': 0, '时间(小时)': 0 },
    hasToughness: false,
    hasReactions: false,
    checkMode: 'd100',
    maxEnemies: 3,
    encounterHint: '同屏最多 3 只，以 1 不可名状高危实体或 2~3 邪教徒为主，鼓励搜证、逃生与阻断仪式。',
    archetypes: ['调查', '枪械直伤', '禁忌仪式'],
    dmSkillConstraint: '【创建技能约束】克系调查以检定、枪械/近战与高代价禁忌术式为主，慎用高频法术。',
    dmRulesPrompt: `### 当前规则池：克系调查（cthulhu_d100）
- **d100 检定**：检定采用 d100（1~5 大成功，96~100 大失败，投出 ≤ 目标成功率即成功）。
- **调查优先**：鼓励理智/压力、私密线索与危机时钟，战斗偏向高致命与逃生。`
  },

  dos2_tactics: {
    id: 'dos2_tactics',
    dmSkillExamples: '[{"name":"焦油爆弹","damageType":"土","scope":"splash","powerTier":2,"surface":"燃油","desc":"轰炸同站位全员并铺设燃油地表"},{"name":"雷暴连锁","damageType":"雷","scope":"bounce","powerTier":2,"desc":"5段雷击弹射，遇水洼即转化为通电水面"}]',
    name: '神界原罪 2 · 双甲与三区地表',
    elements: ['物理', '火', '水', '冰', '雷', '毒', '油', '风'],
    defaultResources: { '金币': 200, '源力点': 2, '补给': 5, '时间(小时)': 0 },
    hasToughness: false,
    hasReactions: true,
    hasDualArmor: true,
    hasSurfaces: true,
    maxEnemies: 5,
    encounterHint: '同屏最多 5 只，分近身/远处/掩体三区布阵，善用地表元素连锁与双甲破防。',
    archetypes: ['物理破甲', '元素地表', '召唤', '支援'],
    dmSkillConstraint: '【创建技能约束】支持物理/火/水/冰/雷/毒/油/风；元素技能可改写目标所在站位区（近身/远处/掩体）的地表。',
    dmRulesPrompt: `### 当前规则池：神界原罪 2（dos2_tactics）
- **双甲机制**：单位拥有物理护甲与魔法护甲，未破对应护甲前免疫对应控制与元素异常。
- **三区地表元素**：近身 / 远处 / 掩体三个站位区可附着地表（水洼+雷=通电水面、燃油/毒雾+火=爆炸+火海、火海+水=蒸汽云掩体、水洼+冰=冰面）。`
  }
};

export const RULE_MODS = {
  fate_track: {
    id: 'fate_track',
    name: '🌀 命运/环境轨',
    desc: '行动条常驻命运单位，逐次产生环境余波，交替威胁敌我双方，伤害随时间增长但有上限。',
    dmHint: '已启用【命运/环境轨】：行动条存在周期性命运事件单位，请配合其触发的环境变化进行叙事。'
  },
  p5_one_more: {
    id: 'p5_one_more',
    name: '⚡ P5 弱点 One More',
    desc: '实际击破或触发元素反应时获得一次再动，每主行动最多一次；与追击/反击共享 2 次免费连锁预算。',
    dmHint: '已启用【P5 One More】：实际击破或元素反应才奖励一次额外行动，鼓励连携配合。'
  },
  sanity_stress: {
    id: 'sanity_stress',
    name: '🧠 压力与崩溃/美德',
    desc: '受强力攻击或队友濒死时增加压力值，满 100 时掷检定（25% 觉醒美德强化 / 75% 陷入折磨）。',
    dmHint: '已启用【压力值】：恐怖事件或重创会通过 patch_state 增加资源/角色压力，满 100 触发美德或折磨演出。'
  },
  private_clues: {
    id: 'private_clues',
    name: '🕵️ 独立私密线索',
    desc: 'DM 可向指定角色单独发放仅其可见的私密线索，鼓励真人队友互相口头拼图。',
    dmHint: '已启用【独立私密线索】：可通过 patch_state push 到 players.<pid>.privateClues 下发仅该角色可见的线索。严禁把私密线索内容直接剧透在公开正文中！公开正文只能描写该角色神色微动或有所察觉，具体密文只放进 privateClues 补丁。'
  },
  quantum_bag: {
    id: 'quantum_bag',
    name: '🎒 量子行囊与闪回',
    desc: '每位角色每场景可声明一次危机闪回准备，由 DM 裁定结果，服务端阻止重复使用。',
    dmHint: '已启用【量子行囊与闪回】：玩家可声明从预留行囊掏出合理道具或发动 1 次危机闪回，由 DM 配合检定裁定。'
  },
  dos2_surfaces: {
    id: 'dos2_surfaces',
    name: '🌋 神界三区地表元素',
    desc: '近身/远处/掩体三区可附着水洼、燃油、毒雾、火海、冰面、通电水面与蒸汽云并连锁引爆。',
    dmHint: '已启用【神界三区地表元素】：战场 combat.surfaces 记录近身/远处/掩体三区地表，元素技能会自动改写或引爆地表。'
  }
};

export function getRuleset(id) {
  return RULESETS[id] || RULESETS.classic_trpg;
}

/** Lightweight composable combat modules; AV always remains the underlying scheduling primitive. */
export function getCombatRules(state) {
  const base = getRuleset(state.rulesetId);
  const config = state.ruleModules || {};
  const elementBase = RULESETS[config.elements] || base;
  return {
    ...base, elements: elementBase.elements,
    hasToughness: config.toughness ? config.toughness === 'hsr_break' : Boolean(base.hasToughness),
    hasReactions: config.reaction ? config.reaction === 'genshin_reaction' : (base.hasReactions !== undefined ? base.hasReactions : !base.hasToughness),
    hasDualArmor: Boolean(base.hasDualArmor),
    hasSurfaces: Boolean(base.hasSurfaces) || (state.mods || []).includes('dos2_surfaces'),
    checkMode: base.checkMode || 'd20',
    turnMode: config.turnMode === 'round_robin' ? 'round_robin' : 'av'
  };
}
