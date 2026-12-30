import { describe, it, expect } from 'vitest';
import {
  actionConversionHint,
  allCombatantsPlaced,
  attackKey,
  buildMonsterPayload,
  canAccessRoomTab,
  canActAsCurrent,
  canSyncPlayerActor,
  chebyshevDistance,
  describeOp,
  diceRollInputSummary,
  diceRollModeLabel,
  diceRollTitle,
  findControlledPlayerActor,
  formatResourcePrice,
  formatResourceRank,
  friendlyError,
  healthSummary,
  isActionCostAvailable,
  isAttackTargetAllowed,
  isCombatantPlaced,
  isPlayerCharacterActor,
  isRevisionConflict,
  normalizeRewardForCompare,
  parseAttackKey,
  RESOURCE_CATEGORY_BUTTONS,
  resolveRoomTab,
  rewardMatchesStaged,
  rewardSummaryText,
  roomClockLabel,
  sumRewardAllocations,
  visibleRoomTabs,
} from '../src/js/room-utils.js';

describe('冒险房间纯逻辑', () => {
  it('Chebyshev 距离：斜向相邻算 1 格，同格算 0', () => {
    expect(chebyshevDistance({ x: 2, y: 3 }, { x: 3, y: 4 })).toBe(1);
    expect(chebyshevDistance({ x: 2, y: 3 }, { x: 2, y: 3 })).toBe(0);
    expect(chebyshevDistance({ x: 0, y: 0 }, { x: 4, y: 1 })).toBe(4);
  });

  it('setup 草稿要求至少一个单位且全部 x/y 已放置（0 也是已放置）', () => {
    expect(isCombatantPlaced({ x: 0, y: 0 })).toBe(true);
    expect(isCombatantPlaced({ x: null, y: 0 })).toBe(false);
    expect(isCombatantPlaced({})).toBe(false);
    expect(allCombatantsPlaced([])).toBe(false);
    expect(allCombatantsPlaced([{ x: 0, y: 0 }])).toBe(true);
    expect(allCombatantsPlaced([{ x: 0, y: 0 }, { x: null, y: null }])).toBe(false);
  });

  it('当前行动者只能由控制者本人或房主操作', () => {
    const current = { actorId: 'a1', controllerUserId: 2 };
    expect(canActAsCurrent(current, 2, false)).toBe(true);
    expect(canActAsCurrent(current, 1, true)).toBe(true);
    expect(canActAsCurrent(current, 3, false)).toBe(false);
    expect(canActAsCurrent(null, 2, true)).toBe(false);
  });

  it('动作转化提示：移动 0 但标准仍有剩余时可用；迅捷优先转化移动再转化标准', () => {
    expect(actionConversionHint({ standard: 1, move: 0 }, 'move')).toBe('将转化标准动作');
    expect(actionConversionHint({ standard: 0, move: 1 }, 'move')).toBe('');
    expect(actionConversionHint({ standard: 0, move: 0 }, 'move')).toBe('');
    expect(actionConversionHint({ standard: 1, move: 1, swift: 0 }, 'swift')).toBe('将转化移动动作');
    expect(actionConversionHint({ standard: 1, move: 0, swift: 0 }, 'swift')).toBe('将转化标准动作');
    expect(actionConversionHint({ standard: 1, move: 0 }, 'reaction')).toBe('');
    expect(actionConversionHint({ standard: 0, move: 0 }, 'free')).toBe('');
    expect(isActionCostAvailable({ standard: false, move: false }, 'free')).toBe(true);
    expect(isActionCostAvailable({ standard: true, move: true, swift: false }, 'fullRound')).toBe(false);
    expect(isActionCostAvailable({ standard: true, move: true, swift: true }, 'fullRound')).toBe(true);
  });

  it('攻击目标阵营限制 targetScope 支持 any / enemy / ally / self', () => {
    const hero = { actorId: 'a1', team: 'party' };
    const ally = { actorId: 'a2', team: 'party' };
    const enemy = { actorId: 'e1', team: 'enemy' };
    expect(isAttackTargetAllowed(hero, enemy, 'any')).toBe(true);
    expect(isAttackTargetAllowed(hero, ally, 'any')).toBe(true);
    expect(isAttackTargetAllowed(hero, hero, 'any')).toBe(false);
    expect(isAttackTargetAllowed(hero, enemy, 'enemy')).toBe(true);
    expect(isAttackTargetAllowed(hero, ally, 'enemy')).toBe(false);
    expect(isAttackTargetAllowed(hero, ally, 'ally')).toBe(true);
    expect(isAttackTargetAllowed(hero, enemy, 'ally')).toBe(false);
    expect(isAttackTargetAllowed(hero, hero, 'self')).toBe(true);
    expect(isAttackTargetAllowed(hero, enemy, 'self')).toBe(false);
  });

  it('共享掷骰统一 { id, result }：摘要区分 ww 与 sum 并只读 result 字段', () => {
    expect(diceRollModeLabel('ww')).toBe('骰池 .ww');
    expect(diceRollModeLabel('sum')).toBe('常规求和');
    expect(diceRollTitle({ mode: 'ww', label: '' })).toBe('骰池 .ww');
    expect(diceRollTitle({ mode: 'sum', label: '伤害' })).toBe('伤害');
    expect(diceRollInputSummary({ mode: 'sum', count: 3, sides: 6, modifier: 1 })).toBe('3d6 + 1');
    expect(diceRollInputSummary({ mode: 'sum', count: 3, sides: 6, modifier: -2 })).toBe('3d6 − 2');
    expect(diceRollInputSummary({ mode: 'ww', count: 10, explodeOn: 10 })).toContain('10 颗 d10');
    expect(diceRollInputSummary({ mode: 'ww', count: 10, explodeOn: 10 })).toContain('加骰阈值 ≥ 10');
  });

  it('攻击 key 支持 monster / attack / spell 的 kind + id', () => {
    for (const kind of ['monster', 'attack', 'spell']) {
      const attack = { kind, id: `${kind}-id` };
      const key = attackKey(attack);
      expect(key).toBe(`${kind}|${kind}-id`);
      expect(parseAttackKey(key)).toEqual({ attackKind: kind, attackId: `${kind}-id` });
    }
    expect(describeOp({
      op: 'grantAttack', attackId: 'fireSlash', name: '火焰斩', actionCost: 'swift',
      rangeCells: 2, damageType: 'fire', severity: 'L', targetScope: 'enemy', features: [{ id: 'f1' }],
    })).toContain('迅捷动作');
  });

  it('奖励规范化合并重复 itemId 并按 itemId 排序', () => {
    const normalized = normalizeRewardForCompare({
      dStory: '2',
      score: 3,
      xp: 4,
      items: [{ itemId: 'b', qty: 1 }, { itemId: 'a', qty: 2 }, { itemId: 'b', qty: 3 }],
    });
    expect(normalized).toEqual({
      dStory: 2,
      cStory: 0,
      bStory: 0,
      aStory: 0,
      sStory: 0,
      score: 3,
      xp: 4,
      items: [{ itemId: 'a', qty: 2 }, { itemId: 'b', qty: 4 }],
    });
  });

  it('奖励分配合计必须逐项等于暂存奖励', () => {
    const staged = { dStory: 2, score: 10, xp: 5, items: [{ itemId: 'potion', qty: 2 }] };
    const valid = [
      { actorId: 'a', dStory: 1, score: 4, xp: 2, items: [{ itemId: 'potion', qty: 1 }] },
      { actorId: 'b', dStory: 1, score: 6, xp: 3, items: [{ itemId: 'potion', qty: 1 }] },
    ];
    expect(rewardMatchesStaged(valid, staged)).toBe(true);
    expect(sumRewardAllocations(valid)).toEqual({
      dStory: 2, cStory: 0, bStory: 0, aStory: 0, sStory: 0, score: 10, xp: 5, items: [{ itemId: 'potion', qty: 2 }],
    });
    expect(rewardMatchesStaged([
      { actorId: 'a', dStory: 2, score: 10, xp: 5, items: [{ itemId: 'potion', qty: 1 }] },
    ], staged)).toBe(false);
    expect(rewardMatchesStaged([
      { actorId: 'a', dStory: 2, score: 10, xp: 5, items: [{ itemId: 'potion', qty: 1 }] },
      { actorId: 'b', dStory: 0, score: 0, xp: 0, items: [{ itemId: 'potion', qty: 1 }] },
    ], staged)).toBe(true);
  });

  it('怪物预设 payload 把表单值转为整数并规范 attack 默认值', () => {
    const payload = buildMonsterPayload({
      name: ' 地精 ',
      icon: '👹',
      color: '#4a8',
      maxHp: '12',
      armor: '2',
      initiativeBonus: '-1',
      movementCells: '3',
      attacks: [
        { id: '', name: '', dp: '8', damageCap: '', extraSuccess: '1', rangeCells: '', damageType: '', severity: 'X' },
        { id: 'claw', name: '爪击', dp: 5, damageCap: '4', extraSuccess: 0, rangeCells: '2', damageType: 'energy', severity: 'A' },
      ],
      note: ' 备注 ',
    });
    expect(payload.name).toBe('地精');
    expect(payload.maxHp).toBe(12);
    expect(payload.armor).toBe(2);
    expect(payload.initiativeBonus).toBe(-1);
    expect(payload.movementCells).toBe(3);
    expect(payload.attacks[0]).toEqual({
      id: 'attack-1',
      name: '攻击1',
      dp: 8,
      damageCap: null,
      extraSuccess: 1,
      rangeCells: 1,
      damageType: 'physical',
      severity: 'L',
      actionCost: 'standard',
      targetScope: 'any',
    });
    expect(payload.attacks[1]).toMatchObject({
      id: 'claw', name: '爪击', damageCap: 4, rangeCells: 2, damageType: 'energy', severity: 'A',
    });
  });

  it('revision 冲突仅识别带 expected/received 的 409', () => {
    expect(isRevisionConflict({ status: 409, details: { expected: 4, received: 3 } })).toBe(true);
    expect(isRevisionConflict({ status: 409, details: null })).toBe(false);
    expect(isRevisionConflict({ status: 400, details: { expected: 4, received: 3 } })).toBe(false);
  });

  it('错误文案翻译并保留状态码和原始信息', () => {
    const text = friendlyError({ status: 403, code: 'FORBIDDEN', message: 'Only the room owner can do this' });
    expect(text).toContain('只有房主可以执行此操作');
    expect(text).toContain('HTTP 403');
    expect(text).toContain('Only the room owner can do this');
  });

  it('房间时间与生命摘要可读', () => {
    expect(roomClockLabel(0)).toBe('第 1 天 00:00');
    expect(roomClockLabel(1500)).toBe('第 2 天 01:00');
    expect(healthSummary({ intact: 6, b: 0, l: 4, a: 0, temp: 3 })).toContain('完好 6');
    expect(healthSummary({ intact: 6, b: 0, l: 4, a: 0, temp: 3 })).toContain('临时 3');
  });

  it('奖励摘要、op 描述与资源价格/评级汇总', () => {
    expect(rewardSummaryText({ dStory: 1, score: 2, xp: 3, items: [{ itemId: 'potion', qty: 2 }] }))
      .toContain('potion×2');
    expect(describeOp({ op: 'addBonus', target: 'attribute.strength.poolBonus.inner', value: 2 }))
      .toContain('attribute.strength.poolBonus.inner');
    expect(describeOp({ op: 'addBuff', buffId: 'burn', value: 2 })).toContain('burn');
    expect(describeOp({ op: 'restoreHealth', b: 2, l: 3 })).toBe('B+2 L+3');

    expect(RESOURCE_CATEGORY_BUTTONS.map((c) => c.value)).toEqual([
      'all', 'bloodline', 'modification', 'cultivation', 'school', 'title', 'skill', 'item', 'buff',
    ]);
    expect(formatResourcePrice({ price: 'D+500' })).toBe('D+500');
    expect(formatResourcePrice({ levels: [{ price: 'D+1000' }, { price: 'C+2000' }] })).toBe('D+1000 ~ C+2000');
    expect(formatResourceRank({ levels: [{ rank: 'D' }, { rank: 'C' }] })).toBe('D ~ C');
  });
});

describe('房间权限与角色卡同步逻辑', () => {
  it('普通成员看不到房主专属 tab（控制台对全员开放），不可见 tab 回退到探索总览', () => {
    const memberTabs = visibleRoomTabs({
      activeEncounter: null, maps: [], monsters: [], rewards: [], actors: [], rests: [],
    }, false);
    expect(memberTabs.map((tab) => tab.id)).toEqual(['overview', 'battle', 'actors', 'rest', 'console', 'settings']);
    for (const tabId of ['maps', 'monsters', 'rewards']) {
      expect(canAccessRoomTab(tabId, false)).toBe(false);
      expect(resolveRoomTab(tabId, false)).toBe('overview');
    }
    expect(canAccessRoomTab('console', false)).toBe(true);
    expect(resolveRoomTab('console', false)).toBe('console');
    expect(resolveRoomTab('battle', false)).toBe('battle');
    expect(resolveRoomTab('settings', false)).toBe('settings');

    const ownerTabs = visibleRoomTabs({
      activeEncounter: {},
      maps: [{ id: 'scene-1' }],
      monsters: [{ id: 'monster-1' }],
      actors: [{ id: 'actor-1' }, { id: 'actor-2' }],
      rests: [{ id: 'rest-1' }],
      rewards: [{ status: 'pending' }, { status: 'settled' }],
    }, true);
    expect(ownerTabs.map((tab) => tab.id)).toEqual([
      'overview', 'battle', 'maps', 'monsters', 'actors', 'rest', 'rewards', 'console', 'settings',
    ]);
    expect(ownerTabs.find((tab) => tab.id === 'battle').badge).toBe('进行中');
    expect(ownerTabs.find((tab) => tab.id === 'actors').badge).toBe(2);
    expect(ownerTabs.find((tab) => tab.id === 'rewards').badge).toBe(1);

    const setupTabs = visibleRoomTabs({
      activeEncounter: null, setupEncounter: { id: 'setup-1' },
      maps: [], monsters: [], actors: [], rests: [], rewards: [],
    }, true);
    expect(setupTabs.find((tab) => tab.id === 'battle').badge).toBe('初始化中');
    const memberSetupTabs = visibleRoomTabs({ setupEncounter: { id: 'setup-1' } }, false);
    expect(memberSetupTabs.find((tab) => tab.id === 'battle').badge).toBe('');
  });

  it('只把当前用户控制的非 NPC 角色卡识别为我的玩家角色', () => {
    const player = {
      id: 'actor-player', kind: 'character', isNpc: false, controllerUserId: 7, characterId: 'char-1',
    };
    const npc = {
      id: 'actor-npc', kind: 'character', isNpc: true, controllerUserId: 7, characterId: 'char-2',
    };
    const otherPlayer = {
      id: 'actor-other', kind: 'character', isNpc: false, controllerUserId: 8, characterId: 'char-3',
    };
    const monster = {
      id: 'actor-monster', kind: 'monster', isNpc: false, controllerUserId: 7, characterId: null,
    };
    expect(isPlayerCharacterActor(player)).toBe(true);
    expect(isPlayerCharacterActor(npc)).toBe(false);
    expect(isPlayerCharacterActor({ ...player, isNpc: undefined })).toBe(false);
    expect(findControlledPlayerActor([npc, monster, otherPlayer, player], 7)).toBe(player);
    expect(findControlledPlayerActor([npc, otherPlayer, monster], 7)).toBeNull();
    expect(findControlledPlayerActor([player], null)).toBeNull();
  });

  it('只有房主开启同步且调用者是玩家角色控制者时才允许同步', () => {
    const player = {
      id: 'actor-player', kind: 'character', isNpc: false, controllerUserId: 7, characterId: 'char-1',
    };
    expect(canSyncPlayerActor(player, 7, true)).toBe(true);
    expect(canSyncPlayerActor(player, 7, false)).toBe(false);
    expect(canSyncPlayerActor(player, 7, undefined)).toBe(false);
    expect(canSyncPlayerActor({ ...player, isNpc: true }, 7, true)).toBe(false);
    expect(canSyncPlayerActor({ ...player, controllerUserId: 8 }, 7, true)).toBe(false);
    expect(canSyncPlayerActor({ ...player, characterId: '' }, 7, true)).toBe(false);
    expect(canSyncPlayerActor({ ...player, kind: 'monster' }, 7, true)).toBe(false);
    expect(friendlyError({
      status: 403,
      code: 'FORBIDDEN',
      message: 'Character synchronization is disabled by the room host',
    })).toContain('房主尚未开启角色卡同步');
  });
});
