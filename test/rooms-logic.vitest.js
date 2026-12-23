import { describe, it, expect } from 'vitest';
import {
  attackKey,
  buildMonsterPayload,
  canAccessRoomTab,
  canSyncPlayerActor,
  chebyshevDistance,
  describeOp,
  findControlledPlayerActor,
  friendlyError,
  healthSummary,
  isPlayerCharacterActor,
  isRevisionConflict,
  normalizeRewardForCompare,
  parseAttackKey,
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

  it('攻击 key 支持 monster / base / specialAttack / spell 的 kind + id', () => {
    for (const kind of ['monster', 'base', 'specialAttack', 'spell']) {
      const attack = { kind, id: `${kind}-id` };
      const key = attackKey(attack);
      expect(key).toBe(`${kind}|${kind}-id`);
      expect(parseAttackKey(key)).toEqual({ attackKind: kind, attackId: `${kind}-id` });
    }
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
      dStory: 2, score: 10, xp: 5, items: [{ itemId: 'potion', qty: 2 }],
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

  it('奖励摘要与 op 描述', () => {
    expect(rewardSummaryText({ dStory: 1, score: 2, xp: 3, items: [{ itemId: 'potion', qty: 2 }] }))
      .toContain('potion×2');
    expect(describeOp({ op: 'addBonus', target: 'attribute.strength.poolBonus.inner', value: 2 }))
      .toContain('attribute.strength.poolBonus.inner');
    expect(describeOp({ op: 'addBuff', buffId: 'burn', value: 2 })).toContain('burn');
    expect(describeOp({ op: 'restoreHealth', b: 2, l: 3 })).toBe('B+2 L+3');
  });
});

describe('房间权限与角色卡同步逻辑', () => {
  it('普通成员看不到房主专属 tab，当前 tab 不可见时回退到探索总览', () => {
    const memberTabs = visibleRoomTabs({
      activeEncounter: null, maps: [], monsters: [], rewards: [], actors: [], rests: [],
    }, false);
    expect(memberTabs.map((tab) => tab.id)).toEqual(['overview', 'battle', 'actors', 'rest', 'settings']);
    for (const tabId of ['maps', 'monsters', 'rewards', 'ops']) {
      expect(canAccessRoomTab(tabId, false)).toBe(false);
      expect(resolveRoomTab(tabId, false)).toBe('overview');
    }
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
      'overview', 'battle', 'maps', 'monsters', 'actors', 'rest', 'rewards', 'ops', 'settings',
    ]);
    expect(ownerTabs.find((tab) => tab.id === 'battle').badge).toBe('进行中');
    expect(ownerTabs.find((tab) => tab.id === 'actors').badge).toBe(2);
    expect(ownerTabs.find((tab) => tab.id === 'rewards').badge).toBe(1);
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
