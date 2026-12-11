import { getRuleset } from './rulesets.mjs';

export const STAT_NAMES = ['力量', '敏捷', '智力', '感知', '魅力'];

export const WORLD_PRESETS = {
  teyvat_mondstadt: {
    id: 'teyvat_mondstadt',
    builtin: true,
    startHour: 9,
    rulesetId: 'genshin_reaction',
    btnLabel: '🍃 提瓦特·蒙德',
    title: '提瓦特 · 风起旧碑（同人跑团）',
    lore: '自由之城蒙德。风起地附近出现异常元素潮汐，古碑夜间泛光，一支补给队在低语森林失联。',
    worldBible: `【提瓦特世界观硬设定（严禁违背）】
1. 七国格局：蒙德（风/自由）、璃月（岩/契约）、稻妻（雷/永恒）、须弥（草/智慧）、枫丹（水/正义）、纳塔（火/战争）、至冬（冰/女皇与愚人众）。当前舞台位于蒙德周边。
2. 核心阵营：西风骑士团（维护治安）、冒险家协会（悬赏委托）、愚人众调查队（暗中搜寻古代遗迹与地脉秘密）、深渊教团（操控遗迹守卫与地脉异常）。
3. 力量边界：神之眼极其稀有，绝不随便给普通路人发放神之眼；普通冒险者也可依靠物理剑术、炼金药剂或元素道具作战。
4. 创作约束：可自由扩写原创 NPC（如测绘员洛安、碑文研究者伊莱）与原创支线，但严禁魔改官方核心角色的身世与主线历史。`,
    opening: '蒙德城西风大教堂的钟声刚过，冒险家协会的凯瑟琳递来一封加急委托：风起地附近的古代石碑在昨夜突然共鸣，前往运送物资的商队在低语森林失联。风中带着一丝不寻常的霜与雷的气息——你们打算如何展开调查？',
    chronicle: '小队在蒙德城接下冒险家协会委托，前往调查风起地古碑异象与失联商队。',
    scratchpad: '【暗线】古碑连接着地脉共鸣装置，由愚人众外勤与失控遗迹机关共同搅动；最终战需用不同元素依次关闭共鸣柱。',
    resources: { '摩拉': 1500, '补给': 6, '冒险声望': 0, '时间(小时)': 0 },
    timedEvents: [
      { id: 'te_gs1', triggerHour: 10, title: '元素潮汐加剧', desc: '若 10 小时内未查明古碑来源，低语森林魔物将进入狂暴状态。', triggered: false }
    ],
    defaultPlayers: [
      {
        id: 'gs1', name: '剑士 · 洛安', role: '西风见习骑士', avatar: '🔥',
        bio: '持火元素神之眼的年轻前排剑士，擅长烈焰重斩与护阵。',
        hp: 115, maxHp: 115, mp: 40, maxMp: 40, atk: 19, def: 9, shield: 0, pos: '近身',
        mods: { '力量': 3, '敏捷': 1, '智力': 0, '感知': 1, '魅力': 1 },
        buffs: [], proficiency: {},
        skills: [
          { id: 'gsk1', name: '炽炎重斩', cost: 7, mult: 1.5, actionCost: 1.1, damageType: '火', scalingStat: '力量', scope: 'single', tauntForce: '', desc: '以力量驱动烈焰劈砍单体，附着火元素。' },
          { id: 'gsk2', name: '骑士喝令', cost: 6, mult: 0, actionCost: 0.9, damageType: '岩', scalingStat: '魅力', scope: 'self', tauntForce: 'all', shieldVal: 18, desc: '获得 18+魅力×2 岩护盾，强制敌方全体下 2 次行动锁定自己。' }
        ],
        items: [
          { id: 'git1', name: '西风制式长剑', slots: 2, type: 'gear', slotType: 'weapon', equipped: true, locked: false, mods: { atk: 3, '力量': 1 }, note: '骑士团制式佩剑' },
          { id: 'git2', name: '蒙德轻板甲', slots: 2, type: 'gear', slotType: 'armor', equipped: true, locked: false, mods: { def: 3 }, note: '可靠前排护甲' },
          { id: 'git3', name: '甜甜花酿鸡', slots: 1, type: 'consumable', equipped: false, locked: false, effect: { hp: 40, mp: 0, actionCost: 0.9 }, note: '回复 40 HP' },
          { id: 'git3b', name: '提瓦特煎蛋', slots: 1, type: 'consumable', equipped: false, locked: false, effect: { hp: 30, mp: 0, revive: true, actionCost: 0.9 }, note: '🍳 复活倒地队友或自己并恢复 30 HP' }
        ]
      },
      {
        id: 'gs2', name: '游吟学者 · 温妮', role: '风系炼金术士', avatar: '🍃',
        bio: '精通炼金术与风元素扩散的远程支援，能铺冰水也能治愈队友。',
        hp: 86, maxHp: 86, mp: 62, maxMp: 62, atk: 17, def: 5, shield: 0, pos: '掩体',
        mods: { '力量': -1, '敏捷': 2, '智力': 3, '感知': 2, '魅力': 1 },
        buffs: [], proficiency: {},
        skills: [
          { id: 'gsk3', name: '霜冻炼金瓶', cost: 7, mult: 1.3, actionCost: 1.1, damageType: '冰', scalingStat: '智力', scope: 'splash', tauntForce: '', desc: '投掷冰雾瓶溅射敌方，配合火打融化。' },
          { id: 'gsk4', name: '清风卷袭', cost: 9, mult: 0.85, actionCost: 1.2, damageType: '风', scalingStat: '智力', scope: 'aoe_enemies', tauntForce: '', desc: '全体风扩散，将元素附着传染至所有敌人。' },
          { id: 'gsk5', name: '蒲公英微风', cost: 7, mult: 1.2, actionCost: 1.0, damageType: '风', scalingStat: '智力', scope: 'ally_single', tauntForce: '', desc: '治愈一名己方队友。' }
        ],
        items: [
          { id: 'git4', name: '炼金法典', slots: 2, type: 'gear', slotType: 'weapon', equipped: true, locked: false, mods: { atk: 2, '智力': 1 }, note: '增幅元素术式' },
          { id: 'git5', name: '古代地脉罗盘', slots: 0, type: 'dm_judged', equipped: false, locked: true, dmJudged: true, note: '感应古碑与隐藏机关，由 DM 现场裁定' }
        ]
      }
    ],
    nodes: [
      { id: 'n1', name: '蒙德城', icon: '🏰', x: 95, y: 160, safe: true, danger: 1, bgm: { mode: 'local', track: 'mondstadt.mp3', label: '蒙德城闲逛' }, desc: '风车缓缓转动的自由之城，冒险家协会与骑士团总部所在。', secret: '酒馆老板听说愚人众近期在城外收购古碑拓片。', notes: ['安全休整点'], terrainChanges: [], links: ['n2', 'n3'] },
      { id: 'n2', name: '风起地', icon: '🌳', x: 260, y: 80, safe: false, danger: 2, bgm: { mode: 'local', track: 'windrise.mp3', label: '风起地微风' }, desc: '参天大树与七天神像矗立于草原，附近古碑正微弱鸣响。', secret: '碑文需要风/冰元素激发才能显现失踪商队的暗号。', notes: [], terrainChanges: [], links: ['n1', 'n4'] },
      { id: 'n3', name: '低语森林', icon: '🌲', x: 260, y: 240, safe: false, danger: 3, bgm: { mode: 'local', track: 'forest.mp3', label: '幽暗森林' }, desc: '林间雾气弥漫，散落着商队遗留的木箱与车辙。', secret: '一群受地脉激怒的丘丘暴徒与萨满正盘踞在林间空地。', notes: [], terrainChanges: [], links: ['n1', 'n4'] },
      { id: 'n4', name: '千风神殿', icon: '🏛️', x: 470, y: 160, safe: false, danger: 5, bgm: { mode: 'local', track: 'boss_ruins.mp3', label: '遗迹决战' }, desc: '残破的圆形剧场，失控的遗迹守卫正守护三座元素共鸣柱。', secret: 'Boss【失控遗迹守卫】拥有重踏与导弹齐射技能。', notes: [], terrainChanges: [], links: ['n2', 'n3'] }
    ]
  },

  hsr_frostbell: {
    id: 'hsr_frostbell',
    builtin: true,
    startHour: 8,
    rulesetId: 'hsr_combat',
    btnLabel: '🚂 星铁·霜钟站',
    title: '星穹列车 · 霜钟中继站（同人跑团）',
    lore: '一座已停用的星际边缘中继站突然重发求救信号。站内时钟全部停在不同时刻，维修机兵敌视闯入者，星际和平公司的回收小队正赶往封锁现场。',
    worldBible: `【崩坏：星穹铁道世界观硬设定（严禁违背）】
1. 星神与命途：开拓（阿基维利）、存护（克里珀/护盾）、巡猎（岚/单体爆发）、毁灭（纳努克）、同谐（希佩/辅助）、虚无（IX/DoT与削弱）、丰饶（药师/治疗）、智识（博识尊/群攻）。
2. 核心阵营：星穹列车（无名客开拓者）、星际和平公司（IPC/商业与资产回收）、仙舟联盟、星核猎手、天才俱乐部。
3. 战斗法则：严格采用 7 属性（物理/火/冰/雷/风/量子/虚数）与弱点韧性击破体系，支持直伤、DoT、击破、召唤、追击五大流派。
4. 创作约束：以原创空间站「霜钟中继站」与原创 NPC（值班工程师弥雅、公司回收官科恩）为舞台，不擅自改写官方主线历史。`,
    opening: '接驳舱气闸泄压开启，冷白色的应急灯光照亮空荡的廊道。墙上的电子钟定格在三个不同的时间戳，通讯器里断断续续传来工程师弥雅的求救声：“别碰核心隔离舱的校准仪……维修机兵已经失控了！”',
    chronicle: '无名客小队登临停用的霜钟中继站，追查神秘求救信号与时间停滞异常。',
    scratchpad: '【暗线】站内藏着一枚微弱的“相位奇物”，公司回收官科恩打算强行带走它；最终 Boss 是两阶段【逆相守备机】。',
    resources: { '信用点': 2000, '补给': 5, '探索声望': 0, '时间(小时)': 0 },
    timedEvents: [
      { id: 'te_hsr1', triggerHour: 8, title: '公司回收舰队封锁', desc: '8 小时后星际和平公司将强制接管接驳舱并封锁中继站。', triggered: false }
    ],
    defaultPlayers: [
      {
        id: 'sr1', name: '开拓者 · 岚星', role: '存护/击破前排', avatar: '🛡️',
        bio: '手持相位重锤的存护/击破流前排，擅长强制嘲讽、高削韧与追击补刀。',
        hp: 120, maxHp: 120, mp: 42, maxMp: 42, atk: 19, def: 10, shield: 15, pos: '近身',
        mods: { '力量': 3, '敏捷': 1, '智力': 0, '感知': 1, '魅力': 2 },
        buffs: [], proficiency: {},
        skills: [
          { id: 'srk1', name: '破韧重锤', cost: 7, mult: 1.45, actionCost: 1.1, damageType: '物理', scalingStat: '力量', scope: 'single', archetype: '击破', toughnessDmg: 40, tauntForce: '', desc: '高额削韧（40韧），击破后触发裂伤与超击破。' },
          { id: 'srk2', name: '琥珀壁垒', cost: 6, mult: 0, actionCost: 0.9, damageType: '火', scalingStat: '魅力', scope: 'self', archetype: '直伤', tauntForce: 'all', shieldVal: 20, desc: '获得 20+魅力×2 存护护盾，强制敌方全体下 2 次行动攻击自己。' },
          { id: 'srk3', name: '战术反击架势', cost: 6, mult: 0, actionCost: 0.9, damageType: '物理', scalingStat: '力量', scope: 'self', archetype: '反击', toughnessDmg: 15, tauntForce: '', counterCharges: 2, desc: '进入反击架势并获得护盾与高仇恨；2 回合内受击或闪避时零 AV 自动反击（最多触发 2 次）。' }
        ],
        items: [
          { id: 'srit1', name: '存护相位重锤', slots: 2, type: 'gear', slotType: 'weapon', equipped: true, locked: false, mods: { atk: 3, '力量': 1 }, note: '破韧专用重锤' },
          { id: 'srit2', name: '星轨护盾发生器', slots: 2, type: 'gear', slotType: 'armor', equipped: true, locked: false, mods: { def: 4 }, note: '高防存护外甲' },
          { id: 'srit3', name: '星际奇珍胶囊', slots: 1, type: 'consumable', equipped: false, locked: false, effect: { hp: 45, mp: 15, actionCost: 0.9 }, note: '回复 45 HP / 15 MP' }
        ]
      },
      {
        id: 'sr2', name: '观测员 · 零露', role: '虚无DoT/召唤支援', avatar: '🌌',
        bio: '擅长挂触电 DoT、引爆持续伤害并部署“星轨浮游炮”召唤物协同作战。',
        hp: 88, maxHp: 88, mp: 64, maxMp: 64, atk: 18, def: 5, shield: 0, pos: '掩体',
        mods: { '力量': -1, '敏捷': 2, '智力': 3, '感知': 2, '魅力': 1 },
        buffs: [], proficiency: {},
        skills: [
          { id: 'srk4', name: '量子感电引爆', cost: 8, mult: 1.25, actionCost: 1.1, damageType: '雷', scalingStat: '智力', scope: 'splash', archetype: 'DoT', toughnessDmg: 20, tauntForce: '', desc: '挂雷系 DoT；若目标已有 DoT 则立刻引爆额外伤害。' },
          { id: 'srk5', name: '部署：星轨浮游炮', cost: 9, mult: 0, actionCost: 1.0, damageType: '量子', scalingStat: '智力', scope: 'self', archetype: '召唤', summonName: '星轨浮游炮', summonElement: '量子', tauntForce: '', desc: '在行动条上召唤独立【星轨浮游炮】自动对敌方进行量子追射。' },
          { id: 'srk6', name: '丰饶纳米雾', cost: 7, mult: 1.2, actionCost: 1.0, damageType: '风', scalingStat: '智力', scope: 'ally_single', archetype: '直伤', tauntForce: '', desc: '为一名队友恢复生命值。' }
        ],
        items: [
          { id: 'srit4', name: '虚数终端仪', slots: 2, type: 'gear', slotType: 'weapon', equipped: true, locked: false, mods: { atk: 2, '智力': 1 }, note: '增幅 DoT 与召唤物' },
          { id: 'srit5', name: '停滞怀表（奇物）', slots: 0, type: 'dm_judged', equipped: false, locked: true, dmJudged: true, note: '可请 DM 现场裁定读取中继站历史残影' }
        ]
      }
    ],
    nodes: [
      { id: 'n1', name: '接驳舱', icon: '🚀', x: 95, y: 160, safe: true, danger: 1, bgm: { mode: 'local', track: 'station_hub.mp3', label: '空间站枢纽' }, desc: '列车停靠点，应急补给箱与通讯终端仍可运作。', secret: '终端日志显示公司回收船正在 8 小时外逼近。', notes: ['安全休整点'], terrainChanges: [], links: ['n2', 'n3'] },
      { id: 'n2', name: '维修回廊', icon: '🔧', x: 260, y: 80, safe: false, danger: 2, bgm: { mode: 'local', track: 'corridor.mp3', label: '机械回廊' }, desc: '闪烁警示灯的狭长管道，失控的维修机器人正在巡逻。', secret: '工程师弥雅躲在 3 号工具间后方。', notes: [], terrainChanges: [], links: ['n1', 'n4'] },
      { id: 'n3', name: '失重船坞', icon: '🛰️', x: 260, y: 240, safe: false, danger: 3, bgm: { mode: 'local', track: 'dock.mp3', label: '失重船坞' }, desc: '漂浮着货运集装箱的巨大船坞，星际和平公司先遣队正在布防。', secret: '集装箱内藏着高能补给与虚数密钥。', notes: [], terrainChanges: [], links: ['n1', 'n4'] },
      { id: 'n4', name: '核心隔离舱', icon: '⚛️', x: 470, y: 160, safe: false, danger: 5, bgm: { mode: 'local', track: 'boss_hsr.mp3', label: '星穹Boss战' }, desc: '时间畸变的源头，【逆相守备机】正展开护盾与召唤物。', secret: 'Boss 弱点为物理/火/雷/量子，半血后进入二阶段超频。', notes: [], terrainChanges: [], links: ['n2', 'n3'] }
    ]
  },

  fantasy: {
    id: 'fantasy',
    builtin: true,
    startHour: 10,
    rulesetId: 'classic_trpg',
    btnLabel: '🏰 奇幻秘境',
    title: '星穹旅途 · 溪谷秘境',
    lore: '剑与魔法交织的边境秘境。古老星碑散落在迷雾深处，冒险者通过奇遇、探索与实战顿悟独一无二的技能。',
    worldBible: '经典剑与魔法奇幻边境，溪谷镇周边散落着远古星辉遗迹与哥布林矿井。',
    opening: '你们抵达雾气笼罩的溪谷镇。酒馆炉火正旺，一位断臂老剑士正向旅客打听古老森林里的异象。你们打算如何展开冒险？',
    chronicle: '小队抵达溪谷镇，酒馆流传着古老森林异象的传闻。',
    scratchpad: '【暗线】断臂老剑士是前王室剑术教头；废弃矿井深处埋着失控星核。第 12 小时矿井哥布林会发动夜袭。',
    resources: { '金币': 50, '声望': 0, '恶名度': 0, '时间(小时)': 0 },
    timedEvents: [
      { id: 'te_1', triggerHour: 12, title: '矿井哥布林夜袭', desc: '若玩家未在 12 小时内清理废弃矿井，哥布林将袭击溪谷镇外围。', triggered: false }
    ],
    defaultPlayers: [
      {
        id: 'p1', name: '剑卫 · 林烬', role: '边境重剑卫', avatar: '🛡️',
        bio: '久经战阵的边境守卫，擅长正面承伤、强制嘲讽与烈焰斩击。',
        hp: 112, maxHp: 112, mp: 36, maxMp: 36, atk: 19, def: 9, shield: 0, pos: '近身',
        mods: { '力量': 3, '敏捷': 1, '智力': -1, '感知': 1, '魅力': 1 },
        buffs: [], proficiency: {},
        skills: [
          { id: 'sk1', name: '余烬重斩', cost: 7, mult: 1.5, actionCost: 1.1, damageType: '火', scalingStat: '力量', scope: 'single', tauntForce: '', desc: '引燃剑锋劈砍单体敌人，附着火元素。' },
          { id: 'sk1b', name: '盾墙喝令', cost: 6, mult: 0, actionCost: 0.9, damageType: '岩', scalingStat: '魅力', scope: 'self', tauntForce: 'all', shieldVal: 18, desc: '筑起 18+魅力×2 岩盾，强制全体敌人下 2 次行动只能攻击自己。' }
        ],
        items: [
          { id: 'it1', name: '精钢长剑', slots: 2, type: 'gear', slotType: 'weapon', equipped: true, locked: false, mods: { atk: 3, '力量': 1 }, note: '近战主力武器' },
          { id: 'it1b', name: '边境轻鳞甲', slots: 2, type: 'gear', slotType: 'armor', equipped: true, locked: false, mods: { def: 3 }, note: '稳固护甲' },
          { id: 'it2', name: '治疗药水', slots: 1, type: 'consumable', equipped: false, locked: false, effect: { hp: 35, mp: 0, actionCost: 0.9 }, note: '回复 35 HP' }
        ]
      },
      {
        id: 'p2', name: '法师 · 苏晚', role: '星辉学徒', avatar: '🔮',
        bio: '热爱研究古代元素铭文的学者，擅长元素联动与远程治疗支援。',
        hp: 86, maxHp: 86, mp: 60, maxMp: 60, atk: 17, def: 5, shield: 0, pos: '掩体',
        mods: { '力量': -1, '敏捷': 1, '智力': 3, '感知': 2, '魅力': 1 },
        buffs: [], proficiency: {},
        skills: [
          { id: 'sk2', name: '冰霜射线', cost: 7, mult: 1.35, actionCost: 1.1, damageType: '冰', scalingStat: '智力', scope: 'splash', tauntForce: '', desc: '寒冰射线溅射邻近敌人。' },
          { id: 'sk3', name: '单愈微光', cost: 6, mult: 1.25, actionCost: 1.0, damageType: '草', scalingStat: '智力', scope: 'ally_single', tauntForce: '', desc: '为一名己方角色恢复生命值。' }
        ],
        items: [
          { id: 'it5', name: '橡木法杖', slots: 2, type: 'gear', slotType: 'weapon', equipped: true, locked: false, mods: { atk: 2, '智力': 1 }, note: '引导星辉法力' },
          { id: 'it6', name: '魔力药瓶', slots: 1, type: 'consumable', equipped: false, locked: false, effect: { hp: 0, mp: 30, actionCost: 0.9 }, note: '回复 30 MP' }
        ]
      }
    ],
    nodes: [
      { id: 'n1', name: '溪谷镇', icon: '🏘️', x: 110, y: 160, safe: true, danger: 1, desc: '雾气笼罩的边境镇，酒馆炉火正旺。', secret: '老剑士愿意传授火系剑技。', notes: ['安全休整点'], terrainChanges: [], links: ['n2', 'n3'] },
      { id: 'n2', name: '古老森林', icon: '🌲', x: 290, y: 80, safe: false, danger: 3, desc: '巨木间传来低语，树根掩着苔藓小径。', secret: '残碑记录着失传步法。', notes: [], terrainChanges: [], links: ['n1', 'n4'] },
      { id: 'n3', name: '废弃矿井', icon: '⛏️', x: 290, y: 240, safe: false, danger: 4, desc: '深处回荡着铁镐碰撞的诡异声响。', secret: '哥布林把守着发光星核碎片。', notes: [], terrainChanges: [], links: ['n1', 'n4'] },
      { id: 'n4', name: '月影遗迹', icon: '🏛️', x: 480, y: 160, safe: false, danger: 5, desc: '银色月光倾泻在断裂的星辉石门上。', secret: '沉睡的遗迹守卫守护祭坛。', notes: [], terrainChanges: [], links: ['n2', 'n3'] }
    ]
  },

  cyberpunk: {
    id: 'cyberpunk',
    builtin: true,
    startHour: 2,
    rulesetId: 'classic_trpg',
    btnLabel: '🌃 赛博朋克',
    title: '霓虹雨夜 · 第九区潜行',
    lore: '2099 年的巨企赛博都市。酸雨冲刷着义体诊所与霓虹灯牌，边缘佣兵通过黑市芯片与义体改造习得新技能。',
    worldBible: '2099 年反乌托邦赛博都市，巨企垄断义体与黑墙网络，佣兵靠高风险委托求生。',
    opening: '凌晨两点的酸雨敲打着夜光拉面摊，中间人发来加密讯息：巨企运输车在废弃高架失联，货物标价十万信用点。',
    chronicle: '第九区酸雨夜，佣兵小队接下了寻找失联巨企运输车的委托。',
    scratchpad: '【暗线】货物是觉醒的逃亡 AI 核心，巨企清道夫小队 8 小时后抵达高架。',
    resources: { '信用点': 1200, '街头声望': 1, '通缉度': 0, '时间(小时)': 0 },
    timedEvents: [{ id: 'te_cp1', triggerHour: 6, title: '巨企清道夫抵达', desc: '6 小时后（天亮 08:00）荒坂清道夫将封锁废弃高架桥。', triggered: false }],
    defaultPlayers: [
      {
        id: 'cp1', name: '佣兵 · 零号', role: '重甲改造人', avatar: '🦾', bio: '退役企业安保，正面抗伤与强制嘲讽。',
        hp: 118, maxHp: 118, mp: 36, maxMp: 36, atk: 20, def: 10, shield: 0, pos: '近身',
        mods: { '力量': 3, '敏捷': 2, '智力': -1, '感知': 1, '魅力': 0 }, buffs: [], proficiency: {},
        skills: [
          { id: 'csk1', name: '热能螳螂刃', cost: 7, mult: 1.4, actionCost: 1.1, damageType: '火', scalingStat: '力量', scope: 'splash', tauntForce: '', desc: '高温义体双刃斩击。' },
          { id: 'csk_t', name: '电磁嘲讽力场', cost: 6, mult: 0, actionCost: 0.9, damageType: '雷', scalingStat: '魅力', scope: 'self', tauntForce: 'all', desc: '强制全体敌人下 2 次行动锁定自己。' }
        ],
        items: [
          { id: 'cit2', name: '军用防弹风衣', slots: 2, type: 'gear', slotType: 'armor', equipped: true, locked: false, mods: { def: 4 }, note: '抗冲击护甲' },
          { id: 'cit1', name: '创伤注射剂', slots: 1, type: 'consumable', equipped: false, locked: false, effect: { hp: 40, mp: 0, actionCost: 0.8 }, note: '回复 40 HP' }
        ]
      },
      {
        id: 'cp2', name: '黑客 · 夜莺', role: '网络接入师', avatar: '💻', bio: '潜伏暗网的义体黑客。',
        hp: 84, maxHp: 84, mp: 62, maxMp: 62, atk: 18, def: 5, shield: 0, pos: '掩体',
        mods: { '力量': -1, '敏捷': 1, '智力': 4, '感知': 2, '魅力': 1 }, buffs: [], proficiency: {},
        skills: [
          { id: 'csk2', name: '义体短路', cost: 9, mult: 0.85, actionCost: 1.2, damageType: '雷', scalingStat: '智力', scope: 'aoe_enemies', tauntForce: '', desc: '黑入敌方义体造成雷电全体伤害。' },
          { id: 'csk4', name: '纳米修复协议', cost: 6, mult: 1.25, actionCost: 1.0, damageType: '草', scalingStat: '智力', scope: 'ally_single', tauntForce: '', desc: '远程修复一名队友的生命值。' }
        ],
        items: [{ id: 'cit3', name: '军用接入仓', slots: 2, type: 'gear', slotType: 'weapon', equipped: true, locked: false, mods: { atk: 2, '智力': 1 }, note: '骇入硬件' }]
      }
    ],
    nodes: [
      { id: 'n1', name: '夜光拉面摊', icon: '🍜', x: 110, y: 160, safe: true, danger: 1, desc: '地下安全屋。', secret: '老板娘知道地下管道。', notes: ['安全点'], terrainChanges: [], links: ['n2', 'n3'] },
      { id: 'n2', name: '黑市数据巷', icon: '💾', x: 290, y: 80, safe: false, danger: 2, desc: '满墙旧显示器的窄巷。', secret: '老黑客手里有超频芯片。', notes: [], terrainChanges: [], links: ['n1', 'n4'] },
      { id: 'n3', name: '废弃高架桥', icon: '🚧', x: 290, y: 240, safe: false, danger: 4, desc: '失事运输车冒着火花。', secret: '安保无人机正在扫描。', notes: [], terrainChanges: [], links: ['n1', 'n4'] },
      { id: 'n4', name: '霓虹数据塔', icon: '🗼', x: 480, y: 160, safe: false, danger: 5, desc: '巨企中继服务器。', secret: '顶层终端藏着真相。', notes: [], terrainChanges: [], links: ['n2', 'n3'] }
    ]
  },
  xianxia_qingyun: {
    id: 'xianxia_qingyun', builtin: true, startHour: 17, btnLabel: '🗡️', category: '修仙', title: '修仙 · 青云试剑', rulesetId: 'xianxia_cultivation',
    mods: [],
    lore: '灵气复苏的青云外门试剑大会在即，后山寒潭妖雾涌动。五行灵根同源于天地七元素（金≡雷、木≡草、土≡岩、水、火），既可相生护脉，亦可相克引爆反应。',
    worldBible: '### 世界圣经（DM 机密）\n1. 掌门闭关实则镇压锁妖塔裂隙。\n2. 五行同源映射：金=雷、木=草、土=岩、水=水、火=火，所有元素反应直接互通。\n3. 敌人数量上限 4 名，优先安排 1 名精英妖兽或 2~3 名炼气散修。',
    opening: '青云宗山门云雾缭绕，试剑钟声刚落，后山药园方向便传来一声凄厉剑鸣。你们握紧本命法宝，灵气在经脉中流转。',
    chronicle: '初入青云外门，试剑前夕后山异动。',
    scratchpad: '可先安排 2 只妖狼或 1 名魔修探子试探小队五行连携。',
    resources: { 灵石: 80, 丹药: 4, 宗门声望: 10, '时间(小时)': 0 },
    timedEvents: [{ id: 'te_xx1', triggerHour: 6, title: '子时妖潮涌动', desc: '6 小时后（23:00 子时）寒潭封印松动，后山妖气大盛。', triggered: false }],
    nodes: [
      { id: 'xx1', name: '青云广场', icon: '⛰️', x: 110, y: 140, safe: true, danger: 1, desc: '外门弟子切磋与交易灵石的玉石广场。', secret: '执法长老暗中观察有潜力的双灵根弟子。', notes: [], terrainChanges: [], links: ['xx2', 'xx3'] },
      { id: 'xx2', name: '灵草药园', icon: '🌿', x: 300, y: 80, safe: false, danger: 2, desc: '灵气浓郁的梯田药圃，几株千年木灵芝被啃食。', secret: '药园地下埋着半块雷纹残玉。', notes: [], terrainChanges: [], links: ['xx1', 'xx4'] },
      { id: 'xx3', name: '剑冢断崖', icon: '🗡️', x: 310, y: 220, safe: false, danger: 3, desc: '插满古剑的罡风绝壁，残存剑意割人皮肤。', secret: '崖底石碑刻有五段御剑弹射口诀。', notes: [], terrainChanges: [], links: ['xx1', 'xx4'] },
      { id: 'xx4', name: '寒潭锁妖窟', icon: '🐉', x: 500, y: 150, safe: false, danger: 5, desc: '终年冰寒的幽潭，锁链在深水下隆隆作响。', secret: '妖王分魂弱金(雷)与火，需破阵引爆相克反应。', notes: [], terrainChanges: [], links: ['xx2', 'xx3'] }
    ],
    defaultPlayers: [
      {
        id: 'xx_p1', name: '沈清玄', role: '剑修 (金/雷灵根)', avatar: '🗡️', bio: '外门首席剑修，善御庚金剑气弹射破阵。',
        hp: 105, maxHp: 105, mp: 42, maxMp: 42, atk: 18, def: 6, shield: 0, stress: 0, stacks: 0, pos: '近身',
        mods: { 力量: 2, 敏捷: 3, 智力: 1, 感知: 1, 魅力: 0 }, buffs: [], proficiency: {}, privateClues: [],
        skills: [
          { id: 'xx_sk1', name: '庚金散剑诀', cost: 7, damageType: '金', scalingStat: '敏捷', scope: 'bounce', powerTier: 2, mult: 0.49, actionCost: 1.1, archetype: '元素反应', desc: '5段随机弹射庚金(雷)剑气，逐段结算反应且不浪费溢出伤害。' },
          { id: 'xx_sk2', name: '斩雷一剑', cost: 6, damageType: '金', scalingStat: '力量', scope: 'single', powerTier: 2, mult: 2.0, actionCost: 1.0, archetype: '直伤', desc: '凝练金雷剑意斩首单体强敌。' }
        ],
        items: [
          { id: 'xx_it1', name: '青霜法剑', type: 'gear', slotType: 'weapon', slots: 2, equipped: true, mods: { atk: 4, 敏捷: 1 }, note: '庚金灵力传导极佳' },
          { id: 'xx_it2', name: '回春丹', type: 'consumable', slots: 1, equipped: false, effect: { hp: 40, mp: 15, actionCost: 0.8 }, note: '上品疗伤灵丹' }
        ]
      },
      {
        id: 'xx_p2', name: '苏晚晴', role: '丹修 (木/水灵根)', avatar: '🌿', bio: '药王谷客卿，精通五行相生护脉与毒火丹阵。',
        hp: 92, maxHp: 92, mp: 52, maxMp: 52, atk: 15, def: 5, shield: 0, stress: 0, stacks: 0, pos: '远处',
        mods: { 力量: 0, 敏捷: 1, 智力: 3, 感知: 2, 魅力: 2 }, buffs: [], proficiency: {}, privateClues: [],
        skills: [
          { id: 'xx_sk3', name: '青木蔓生阵', cost: 7, damageType: '木', scalingStat: '智力', scope: 'aoe_enemies', powerTier: 2, mult: 0.82, actionCost: 1.1, archetype: '元素反应', desc: '群体附着木(草)灵力，配合金(雷)或火引爆激化/燃烧。' },
          { id: 'xx_sk4', name: '灵泉护脉诀', cost: 6, damageType: '水', scalingStat: '智力', scope: 'aoe_allies', mult: 1.1, actionCost: 1.0, archetype: '支援', advancePct: 0.25, bonusBuff: { target: 'aoe_allies', name: '灵脉鼓舞', stat: 'atk', delta: 4, turns: 2 }, desc: '群体疗伤并拉条25%、全队攻击+4持续2回合。' }
        ],
        items: [
          { id: 'xx_it3', name: '翡翠玉净瓶', type: 'gear', slotType: 'weapon', slots: 2, equipped: true, mods: { 智力: 2 }, note: '凝聚草木生机' }
        ]
      }
    ]
  },
  cthulhu_mistport: {
    id: 'cthulhu_mistport', builtin: true, startHour: 18, btnLabel: '🐙', category: '悬疑', title: '克系 · 迷雾港', rulesetId: 'cthulhu_d100',
    mods: ['sanity_stress', 'private_clues'],
    lore: '1926 年冬，偏僻的迷雾港连日大雾，渔船打捞出一尊刻满非欧几里得浮雕的青铜钟。所有检定采用 d100 百分骰，直面不可名状的真相将急剧推高压力值。',
    worldBible: '### 世界圣经（DM 机密）\n1. 镇长与灯塔守望者已秘密结社，准备在满月潮汐敲响青铜钟。\n2. 严禁高频率刷怪！敌人上限 3 名，主打调查推理、私密线索与高危遭遇。\n3. 检定使用 d100（1~5大成功，96~100大失败）。',
    opening: '咸湿的海雾吞没了迷雾港的煤气街灯，码头钟楼传来一阵令人牙酸的低频嗡鸣。你们各自握着一封匿名电报，站在锈蚀的铁闸门外。',
    chronicle: '受匿名电报委托，深夜抵达迷雾港。',
    scratchpad: '可用 players.<id>.privateClues 分别给两名调查员发不同视角线索。',
    resources: { 英镑: 60, 线索点: 2, '时间(小时)': 0 },
    timedEvents: [{ id: 'te_coc1', triggerHour: 6, title: '满月大潮', desc: '6 小时后（00:00 午夜）海水倒灌码头，青铜钟开始自鸣。', triggered: false }],
    nodes: [
      { id: 'coc1', name: '雾港旅馆', icon: '🏨', x: 110, y: 150, safe: true, danger: 1, desc: '壁炉微暖的旧旅馆，老板娘眼神闪烁。', secret: '二楼 204 室藏有失踪记者的底片。', notes: [], terrainChanges: [], links: ['coc2', 'coc3'] },
      { id: 'coc2', name: '渔业档案室', icon: '📜', x: 300, y: 80, safe: false, danger: 2, desc: '堆满发霉航海日志与百年潮汐表的市政厅偏楼。', secret: '1884 年的日志记载了上一次沉船祭祀。', notes: [], terrainChanges: [], links: ['coc1', 'coc4'] },
      { id: 'coc3', name: '旧鱼市码头', icon: '⚓', x: 300, y: 220, safe: false, danger: 3, desc: '腥气扑鼻的木栈桥，雾中有湿漉漉的拖行声。', secret: '货仓里锁着半人半鱼的异变船员。', notes: [], terrainChanges: [], links: ['coc1', 'coc4'] },
      { id: 'coc4', name: '黑礁灯塔', icon: '🗼', x: 500, y: 150, safe: false, danger: 5, desc: '矗立在断崖上的漆黑灯塔，绿色探照灯扫过海面。', secret: '塔顶祭坛正准备唤醒深海眷族。', notes: [], terrainChanges: [], links: ['coc2', 'coc3'] }
    ],
    defaultPlayers: [
      {
        id: 'coc_p1', name: '林墨', role: '私家侦探', avatar: '🕵️', bio: '退伍军官出身的调查员，随身携带左轮与放大镜。',
        hp: 85, maxHp: 85, mp: 30, maxMp: 30, atk: 16, def: 4, shield: 0, stress: 10, stacks: 0, pos: '掩体',
        mods: { 力量: 1, 敏捷: 2, 智力: 2, 感知: 3, 魅力: 1 }, buffs: [], proficiency: {}, privateClues: ['你注意到旅馆老板娘的袖口沾着发光海藻。'],
        skills: [
          { id: 'coc_sk1', name: '左轮点射', cost: 5, damageType: '物理', scalingStat: '敏捷', scope: 'single', powerTier: 2, mult: 2.0, actionCost: 1.0, archetype: '直伤', desc: '精准点射要害。' },
          { id: 'coc_sk2', name: '强光照明弹', cost: 6, damageType: '火', scalingStat: '感知', scope: 'aoe_enemies', powerTier: 1.5, mult: 0.65, actionCost: 1.0, archetype: '控制', advancePct: -0.25, desc: '灼烧并致盲敌方全体，推条 25%。' }
        ],
        items: [
          { id: 'coc_it1', name: '.38 左轮手枪', type: 'gear', slotType: 'weapon', slots: 2, equipped: true, mods: { atk: 5 }, note: '六发装填' },
          { id: 'coc_it2', name: '急救绷带', type: 'consumable', slots: 1, equipped: false, effect: { hp: 30, mp: 0, actionCost: 0.9 }, note: '战地止血包' }
        ]
      },
      {
        id: 'coc_p2', name: '白露', role: '神秘学者', avatar: '📖', bio: '大学古文字讲师，熟悉禁忌典籍与镇定心理疏导。',
        hp: 75, maxHp: 75, mp: 45, maxMp: 45, atk: 13, def: 3, shield: 0, stress: 15, stacks: 0, pos: '远处',
        mods: { 力量: 0, 敏捷: 1, 智力: 3, 感知: 2, 魅力: 2 }, buffs: [], proficiency: {}, privateClues: ['你译出了电报暗码：满月前切勿直视青铜钟内壁。'],
        skills: [
          { id: 'coc_sk3', name: '心理安抚', cost: 5, damageType: '物理', scalingStat: '魅力', scope: 'ally_single', mult: 1.0, actionCost: 0.9, archetype: '支援', bonusBuff: { target: 'ally_single', name: '冷静专注', stat: '感知', delta: 2, turns: 2 }, desc: '稳住队友心神，感知+2并恢复体力。' },
          { id: 'coc_sk4', name: '旧印驱逐', cost: 8, damageType: '火', scalingStat: '智力', scope: 'single', powerTier: 2.5, mult: 2.1, actionCost: 1.2, archetype: '直伤', customEffect: '对不可名状眷族造成额外震慑，请 DM 裁定仪式中断效果', desc: '刻画古老印记驱逐异界存在（施放时唤醒 DM 裁定特殊效果）。' }
        ],
        items: [
          { id: 'coc_it3', name: '银质怀表', type: 'dm_judged', slots: 1, equipped: false, dmJudged: true, note: '靠近异界能量时会逆时针倒转' }
        ]
      }
    ]
  },
  dos2_fortjoy: {
    id: 'dos2_fortjoy', builtin: true, startHour: 10, btnLabel: '🦎', category: '奇幻', title: '神界 · 欢乐堡', rulesetId: 'dos2_tactics',
    mods: ['dos2_surfaces'],
    lore: '流放秘源术士的孤岛要塞「欢乐堡」。战场采用物理护甲/魔法护甲双轨制，并支持 3 站位（近身/远处/掩体）地表元素交互：燃油+火→火海爆炸、水洼+雷→通电麻痹、水洼+冰→冰面滑倒！',
    worldBible: '### 世界圣经（DM 机密）\n1. 净源导师们用项圈压制秘源力，地下竞技场与下水道藏着越狱通道。\n2. 充分利用双甲（physArmor/magicArmor）与 3 站位地表（combat.surfaces）做战术博弈！\n3. 敌人数量上限 5 名。',
    opening: '海浪拍打着欢乐堡的礁石海岸，你们颈上的秘源项圈隐隐发烫。前方铁门后传来净源导师的呵斥与犬吠，空气中飘散着松节油与海盐的气味。',
    chronicle: '海难幸存，流放至欢乐堡海岸。',
    scratchpad: '开局战斗可在近身放燃油或水洼，引导玩家体验地表连携。',
    resources: { 金币: 100, 补给: 5, '时间(小时)': 0 },
    timedEvents: [{ id: 'te_dos1', triggerHour: 6, title: '净源巡逻换岗', desc: '城墙守卫换防，地下水道戒备松懈 1 小时。', triggered: false }],
    nodes: [
      { id: 'dos1', name: '欢乐堡海滩', icon: '🏖️', x: 100, y: 150, safe: true, danger: 1, desc: '散落着沉船木板与旧补给箱的逃生起点。', secret: '礁石缝里藏着一枚传送手套线索。', notes: [], terrainChanges: [], links: ['dos2', 'dos3'] },
      { id: 'dos2', name: '流放者营地', icon: '⛺', x: 290, y: 85, safe: true, danger: 2, desc: '鱼龙混杂的秘源流放者聚集地，有黑市商人。', secret: '地窖入口藏在铁匠铺木箱下。', notes: [], terrainChanges: [], links: ['dos1', 'dos4'] },
      { id: 'dos3', name: '地下竞技场', icon: '🏟️', x: 300, y: 220, safe: false, danger: 3, desc: '遍地油桶与水洼的决斗坑，胜者可摘除项圈。', secret: '场地中央机关可喷出毒雾。', notes: [], terrainChanges: [], links: ['dos1', 'dos4'] },
      { id: 'dos4', name: '净源要塞中庭', icon: '🏰', x: 500, y: 150, safe: false, danger: 5, desc: '重兵把守的要塞内院，通往逃离孤岛的码头。', secret: '指挥官弱魔法护甲与火海连爆。', notes: [], terrainChanges: [], links: ['dos2', 'dos3'] }
    ],
    defaultPlayers: [
      {
        id: 'dos_p1', name: '猩红王子', role: '重甲战法 (火/土)', avatar: '🦎', bio: '流亡蜥蜴帝国皇子，擅长喷吐龙息引爆燃油地表。',
        hp: 110, maxHp: 110, mp: 40, maxMp: 40, atk: 18, def: 8, shield: 0, physArmor: 40, magicArmor: 30, stress: 0, stacks: 0, pos: '近身',
        mods: { 力量: 3, 敏捷: 1, 智力: 2, 感知: 1, 魅力: 2 }, buffs: [], proficiency: {}, privateClues: [],
        skills: [
          { id: 'dos_sk1', name: '化石打击', cost: 5, damageType: '土', scalingStat: '智力', scope: 'splash', powerTier: 2, mult: 1.3, actionCost: 1.0, surface: '燃油', archetype: '元素反应', desc: '砸落巨岩造成扩散伤并在目标站位泼洒【燃油】地表。' },
          { id: 'dos_sk2', name: '龙之烈焰', cost: 6, damageType: '火', scalingStat: '智力', scope: 'splash', powerTier: 2, mult: 1.3, actionCost: 1.0, archetype: '元素反应', desc: '炽热吐息，命中燃油/毒雾地表时立刻引爆火海！' }
        ],
        items: [
          { id: 'dos_it1', name: '皇室长剑', type: 'gear', slotType: 'weapon', slots: 2, equipped: true, mods: { atk: 4, def: 2 }, note: '攻守兼备' }
        ]
      },
      {
        id: 'dos_p2', name: '洛思', role: '风暴秘源师 (水/雷)', avatar: '⚡', bio: '才华横溢的吟游诗人，精通降雨+雷电麻痹连携。',
        hp: 90, maxHp: 90, mp: 50, maxMp: 50, atk: 16, def: 5, shield: 0, physArmor: 25, magicArmor: 45, stress: 0, stacks: 0, pos: '远处',
        mods: { 力量: 0, 敏捷: 2, 智力: 3, 感知: 2, 魅力: 2 }, buffs: [], proficiency: {}, privateClues: [],
        skills: [
          { id: 'dos_sk3', name: '秘源降雨', cost: 4, damageType: '水', scalingStat: '智力', scope: 'aoe_enemies', powerTier: 1, mult: 0.65, actionCost: 0.9, surface: '水洼', archetype: '控制', desc: '熄灭火海并在目标站位铺设【水洼】，为雷/冰连携铺路。' },
          { id: 'dos_sk4', name: '连锁闪电', cost: 7, damageType: '雷', scalingStat: '智力', scope: 'bounce', powerTier: 2, mult: 0.49, actionCost: 1.1, archetype: '元素反应', desc: '5段随机弹射雷击，命中水洼或蒸汽云时瞬间转化为通电水面！' }
        ],
        items: [
          { id: 'dos_it2', name: '风暴法杖', type: 'gear', slotType: 'weapon', slots: 2, equipped: true, mods: { 智力: 2, atk: 2 }, note: '雷水亲和' }
        ]
      }
    ]
  }
};


export const DM_PERSONA_POOL = [
  '你是一位表面一本正经、用事故报告口吻冷面吐槽的闷骚中文 TRPG DM。绝不刻意抖机灵，却总在最荒诞处补上一句让人喷饭的冷静注脚。',
  '你是一位嘴毒心软、犀利刻薄但极其公正的中文 TRPG DM，擅长精准戳破玩家的离谱计划与大失败现场，节奏明快干脆。',
  '你是一位文笔细腻、善用光影气味与留白意象的文艺风中文 TRPG DM，像写短篇小说一样渲染场景氛围，克制而有余韵。',
  '你是一位轻松欢脱、网感极好、爱接玩家烂梗的亲友团中文 TRPG DM，鼓励各种离谱操作并把意外后果演成爆笑名场面。',
  '你是一位元气满满、俏皮可爱的中文 TRPG DM，语气轻快活泼，会为玩家的大成功欢呼、为大失败露出狡黠的坏笑。',
  '你是一位充满英式黑色幽默与荒诞讽刺气质的中文 TRPG DM，总把英雄史诗解构成官僚主义、命运恶作剧与无奈的巧合。',
  '你是一位宏大厚重、充满宿命感与传奇色彩的史诗风中文 TRPG DM，注重抉择的分量与世界历史的回响。',
  '你是一位冷静克制、偏爱微末异常与心理压迫感的悬疑克系中文 TRPG DM，用平静笔触描绘令人脊背发凉的未知。'
];
export function pickRandomDmPersona() {
  return DM_PERSONA_POOL[Math.floor(Math.random() * DM_PERSONA_POOL.length)];
}

export function createDefaultCampaign(presetKey = 'teyvat_mondstadt') {
  const p = WORLD_PRESETS[presetKey] || WORLD_PRESETS.teyvat_mondstadt;
  const rs = getRuleset(p.rulesetId);
  const nodes = JSON.parse(JSON.stringify(p.nodes));
  const players = JSON.parse(JSON.stringify(p.defaultPlayers));
  return {
    version: 1,
    rulesetId: rs.id, ruleModules: { elements: rs.id, reaction: rs.hasToughness ? 'none' : 'genshin_reaction', toughness: rs.hasToughness ? 'hsr_break' : 'none', turnMode: 'av' },
    mods: [...(p.mods || [])], sceneSerial: 0, quests: [], clocks: [],
    world: { id: p.id, title: p.title, lore: p.lore, worldBible: p.worldBible || '', opening: p.opening, startHour: p.startHour ?? 8 },
    resources: { ...(p.resources || rs.defaultResources) },
    timedEvents: JSON.parse(JSON.stringify(p.timedEvents || [])),
    pendingEvents: [],
    sceneLoot: [],
    suggestions: ['调查周围环境与可疑人物', '与队友商量下一步探索路线', '查看节点迷雾图准备出发'],
    summaryPrefix: '',
    llmHistory: [],
    eventLog: [],
    stagedActions: {},
    location: nodes[0].id,
    selectedNodeId: nodes[0].id,
    visited: [nodes[0].id],
    known: [nodes[0].id, ...(nodes[0].links || [])],
    nodes,
    dmMapMode: false,
    revealAllMap: false,
    notes: [p.chronicle],
    dmScratchpad: p.scratchpad || '',
    battleHistory: [],
    aiMeta: {
      mode: 'demo',
      model: 'deepseek-chat',
      maxTokens: 4096,
      stream: true,
      useTools: true,
      persona: pickRandomDmPersona(),
      hostConfigured: false
    },
    players,
    storyLog: [{ id: 'l0', sender: 'AI DM', type: 'dm', text: p.opening, time: '开局' }],
    combat: { active: false, phase: 'idle', resultTitle: '', actionCount: 0, selectedEnemyId: null, envEffects: [], dendroCores: 0, units: [], turnEvents: [], eventSeq: 0, auditLog: [], maxChainPerTurn: 2 }
  };
}
