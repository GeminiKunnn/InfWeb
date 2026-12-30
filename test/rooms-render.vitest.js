import { beforeEach, describe, expect, it } from 'vitest';
import { createSSRApp } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { backend, characterState, roomState } from '../src/js/room-store.js';
import { mapImages } from '../src/js/map-images.js';
import RoomOverview from '../src/components/RoomOverview.vue';
import RoomBattle from '../src/components/RoomBattle.vue';
import RoomMaps from '../src/components/RoomMaps.vue';
import RoomMonsters from '../src/components/RoomMonsters.vue';
import RoomActors from '../src/components/RoomActors.vue';
import RoomRest from '../src/components/RoomRest.vue';
import RoomRewards from '../src/components/RoomRewards.vue';
import RoomOps from '../src/components/RoomOps.vue';
import RoomSettings from '../src/components/RoomSettings.vue';
import RealmCombat from '../src/pages/RealmCombat.vue';
import RealmRooms from '../src/pages/RealmRooms.vue';
import ResourcesPage from '../src/pages/ResourcesPage.vue';
import ResourceEditorPage from '../src/pages/ResourceEditorPage.vue';

function makeSnapshot() {
  const health = { intact: 6, b: 2, l: 4, a: 1, temp: 3 };
  const room = {
    id: 'room-1', ownerUserId: 1, name: '合成冒险', description: '渲染冒烟', mode: 'combat',
    sceneMapId: 'scene-1', clockMinutes: 125, revision: 8,
    settings: { allowCharacterSync: false },
  };
  const maps = [
    { id: 'scene-1', kind: 'scene', name: '探索图', widthCells: null, heightCells: null, mimeType: 'image/png' },
    { id: 'battle-1', kind: 'battle', name: '战斗图', widthCells: 5, heightCells: 4, mimeType: 'image/png' },
  ];
  const actor = {
    id: 'actor-1', roomId: 'room-1', kind: 'character', isNpc: false,
    characterId: 'char-1', controllerUserId: 2,
    name: '英雄甲', icon: '🧙', color: '#6f8dff', maxHealth: 13, maxWillpower: 8, armor: 2,
    initiativeBonus: 2, movementCells: 5,
    blockOptions: { brawl: 2, weaponry: 4 },
    attacks: [{
      id: 'whiteblade', name: '白刃攻击', kind: 'attack', source: 'base', attackType: 'whiteblade',
      dp: 8, extraSuccess: 1, damageCap: 5, rangeCells: 1, damageType: 'physical', severity: 'L',
      actionCost: 'standard', targetScope: 'any', note: '', features: [],
    }],
    state: { health, willpower: { current: 5, max: 8 }, energyPools: [{ id: 'mana', name: '魔力池', current: 3, max: 6 }], attributeDamage: { strength: 1 } },
    effects: [{ id: 'effect-1', actorId: 'actor-1', buffId: 'burn', name: '燃烧', note: '持续', stacks: 2, maxStacks: 3 }],
    dead: false, unconscious: false,
  };
  const monster = {
    id: 'actor-2', roomId: 'room-1', kind: 'monster', isNpc: false, characterId: null,
    monsterTemplateId: 'monster-1', controllerUserId: 1,
    name: '地精一号', icon: '👹', color: '#4a8', maxHealth: 12, maxWillpower: 0, armor: 0,
    initiativeBonus: 1, movementCells: 3,
    attacks: [{ id: 'claw', name: '短刃', kind: 'monster', dp: 8, extraSuccess: 1, damageCap: 5, rangeCells: 1, damageType: 'physical', severity: 'L' }],
    state: { health: { intact: 12, b: 0, l: 0, a: 0, temp: 0 }, willpower: { current: 0, max: 0 }, energyPools: [], attributeDamage: {} },
    effects: [], dead: false, unconscious: false,
  };
  const activeEncounter = {
    id: 'enc-1', roomId: 'room-1', mapId: 'battle-1', name: '首战', status: 'active', phase: 'active', round: 2,
    currentCombatantId: 'comb-1', currentActorId: 'actor-1',
    reward: { dStory: 1, score: 2, xp: 3, items: [{ itemId: 'potion', qty: 2 }] },
    outcome: null,
    map: maps[1],
    turnOrder: [
      { order: 1, combatantId: 'comb-1', actorId: 'actor-1', name: '英雄甲', team: 'party', initiative: 9, isCurrent: true },
      { order: 2, combatantId: 'comb-2', actorId: 'actor-2', name: '地精一号', team: 'enemy', initiative: 4, isCurrent: false },
    ],
    diceRolls: [
      { id: 'roll-1', result: { mode: 'sum', label: '先攻测试', count: 2, sides: 10, modifier: 1, rolls: [7, 8], total: 16 } },
      { id: 'roll-2', result: { mode: 'ww', label: '骰池测试', count: 3, explodeOn: 10, rolls: [10, 8, 2, 5], successes: 2, explosions: 1 } },
    ],
    markers: [
      { id: 'marker-1', encounterId: 'enc-1', userId: 2, label: '危险区', color: '#ffd166', x: 1, y: 1, createdAt: '2026-01-01T00:00:00Z' },
    ],
    combatants: [
      {
        id: 'comb-1', encounterId: 'enc-1', actorId: 'actor-1', name: '英雄甲', kind: 'character', controllerUserId: 2,
        icon: '🧙', color: '#6f8dff', team: 'party', x: 0, y: 0, initiative: 9, initiativeBonus: 2, movementCells: 5,
        isCurrent: true, actions: { standard: 1, move: 0, swift: 1, reaction: 1 },
        availableActions: { standard: true, move: true, swift: true, reaction: true }, blockArmor: 2,
        dead: false, unconscious: false,
      },
      {
        id: 'comb-2', encounterId: 'enc-1', actorId: 'actor-2', name: '地精一号', kind: 'monster', controllerUserId: 1,
        icon: '👹', color: '#4a8', team: 'enemy', x: 0, y: 0, initiative: 4, initiativeBonus: 1, movementCells: 3,
        isCurrent: false, actions: { standard: 1, move: 1, swift: 1, reaction: 1 },
        availableActions: { standard: true, move: true, swift: true, reaction: true }, blockArmor: 0,
        dead: false, unconscious: false,
      },
    ],
  };
  return {
    room,
    members: [{ userId: 1, username: 'gm', role: 'owner', joinedAt: '2026-01-01T00:00:00Z' }, { userId: 2, username: 'player', role: 'member', joinedAt: '2026-01-01T00:00:00Z' }],
    maps,
    sceneMap: maps[0],
    monsters: [{
      id: 'monster-1', roomId: 'room-1', name: '地精', icon: '👹', color: '#4a8', maxHp: 12,
      armor: 0, initiativeBonus: 1, movementCells: 3,
      attacks: monster.attacks, note: '测试',
    }],
    actors: [actor, monster],
    activeEncounter,
    setupEncounter: null,
    rewards: [
      { id: 'reward-1', roomId: 'room-1', encounterId: 'enc-1', title: '胜利奖励', status: 'pending', rewards: { dStory: 1, score: 2, xp: 3, items: [] }, note: '', createdAt: '2026-01-01T00:00:00Z' },
    ],
    rests: [
      { id: 'rest-1', roomId: 'room-1', kind: 'short', durationMinutes: 120, startedMinute: 0, endedMinute: 120, details: [{ actorId: 'actor-1', choice: 'heal-b', restored: 2 }], createdAt: '2026-01-01T00:00:00Z' },
    ],
  };
}

function makeMemberSnapshot({ allowCharacterSync = false } = {}) {
  const snapshot = makeSnapshot();
  snapshot.room.settings = { allowCharacterSync };
  snapshot.sceneMap = { ...snapshot.sceneMap, name: '成员可见场景' };
  snapshot.activeEncounter.map = { ...snapshot.activeEncounter.map, name: '成员可见战斗图' };
  snapshot.maps = [];
  snapshot.monsters = [];
  snapshot.rewards = [];
  delete snapshot.activeEncounter.reward;
  return snapshot;
}

async function render(component) {
  const app = createSSRApp(component);
  return renderToString(app);
}

describe('Vue SSR 渲染冒烟', () => {
  it('房间各函数面板可渲染', async () => {
    const snapshot = makeSnapshot();
    backend.token = 'test-token';
    backend.user = { id: 1, username: 'gm' };
    roomState.current = snapshot;
    roomState.selectedId = 'room-1';
    roomState.lastResult = {
      hit: true, attackerId: 'actor-1', targetId: 'actor-2', attack: { ...snapshot.actors[0].attacks[0] },
      distanceCells: 0, rangeCells: 1, attackDp: 8, targetArmor: 0, finalDp: 8, dice: [10, 8, 4],
      rolledSuccesses: 2, explosions: 1, extraSuccessApplied: 1, totalSuccesses: 3, damageCap: 5,
      rawDamage: 3, absorbedByTemp: 0, overflowUnits: 0,
      targetBefore: { intact: 12, b: 0, l: 0, a: 0, temp: 0 },
      targetAfter: { intact: 9, b: 0, l: 0, a: 0, temp: 0 },
      targetDead: false, targetUnconscious: false,
      actionCost: 'standard',
      convertedFrom: null,
      triggeredEffects: [
        { featureId: 'burn', featureName: '灼烧', op: 'addBuff', target: 'entity.target', applied: true, effect: { buffId: 'burn', name: '燃烧', stacks: 2 } },
      ],
    };
    roomState.lastResultLabel = '自动攻击结算';
    mapImages.urls['scene-1'] = 'data:image/png;base64,';
    mapImages.urls['battle-1'] = 'data:image/png;base64,';

    const overview = await render(RoomOverview);
    expect(overview).toContain('探索场景');
    expect(overview).toContain('基本冒险流程');
    expect(overview).toContain('遭遇历史');
    const battle = await render(RoomBattle);
    expect(battle).not.toContain('遭遇历史');
    expect(battle).toContain('英雄甲');
    expect(battle).toContain('测距');
    expect(battle).toContain('共享掷骰');
    expect(battle).toContain('地图标记');
    expect(battle).toContain('当前行动者');
    expect(battle).toContain('结束回合');
    expect(battle).not.toContain('投先攻');
    expect(battle).not.toContain('点击坐标放置');
    const maps = await render(RoomMaps);
    expect(maps).toContain('上传地图');
    const monsters = await render(RoomMonsters);
    expect(monsters).toContain('怪物预设');
    const actors = await render(RoomActors);
    expect(actors).toContain('动态对象');
    expect(actors).toContain('魔力池');
    expect(actors).toContain('adv-pool-seg');
    expect(actors).toContain('width:50%');
    const rest = await render(RoomRest);
    expect(rest).toContain('短休 / 长休');
    const rewards = await render(RoomRewards);
    expect(rewards).toContain('奖励账目');
    const ops = await render(RoomOps);
    expect(ops).toContain('控制台');
    expect(ops).toContain('血量 / 意志 / 能量池修改');
    expect(ops).toContain('角色卡进度（支线 / 分数 / XP）');
    expect(ops).toContain('角色卡背包物品给予 / 删除');
    const settings = await render(RoomSettings);
    expect(settings).toContain('离开 / 删除房间');
    const workbench = await render(RealmCombat);
    expect(workbench).toContain('结算记录');
    expect(workbench).toContain('攻击触发特性效果');
    expect(workbench).toContain('燃烧');
    const rooms = await render(RealmRooms);
    expect(rooms).toContain('冒险房间');
    const resources = await render(ResourcesPage);
    expect(resources).toContain('资源列表');
    expect(resources).toContain('血统');
    expect(resources).toContain('改造');
    expect(resources).toContain('修炼');
    expect(resources).toContain('流派');
    expect(resources).toContain('称号');
    expect(resources).toContain('技能');
    expect(resources).toContain('物品');
    expect(resources).toContain('状态 Buff');

    const editor = await render(ResourceEditorPage);
    expect(editor).toContain('编写资源');
    expect(editor).toContain('+ 新建资源');
    expect(editor).toContain('1. 选择资源大类');
    expect(editor).toContain('2. 选择该大类下的资源');
    expect(editor).toContain('模板资源 (sample');
    expect(editor).toContain('Level → Feature → Effect → Op');
    expect(editor).toContain('后端 triggerList');
    // 顶部保存按钮已删除，全页仅保留底部一个「发送到后端保存」按钮
    expect((editor.match(/发送到后端保存/g) || []).length).toBe(1);
  });
});

describe('成员可见性与角色卡同步渲染', () => {
  beforeEach(() => {
    backend.token = 'test-token';
    characterState.loaded = true;
    characterState.loading = false;
    characterState.error = '';
    characterState.list = [];
  });

  it('成员在库存为空时仍从 sceneMap 与 activeEncounter.map 展示当前地图，且不渲染房主战斗操作', async () => {
    backend.user = { id: 2, username: 'player' };
    roomState.current = makeMemberSnapshot();
    roomState.selectedId = 'room-1';
    mapImages.urls['battle-1'] = 'data:image/png;base64,';

    const overview = await render(RoomOverview);
    expect(overview).toContain('成员可见场景');
    expect(overview).toContain('场景地图');
    expect(overview).not.toContain('怪物预设 / 地图');
    expect(overview).not.toContain('奖励账目');
    expect(overview).not.toContain('前往地图管理');

    const battle = await render(RoomBattle);
    expect(battle).toContain('成员可见战斗图（5 × 4 格）');
    expect(battle).toContain('测距');
    expect(battle).toContain('共享掷骰');
    expect(battle).toContain('地图标记');
    expect(battle).toContain('英雄甲');
    expect(battle).not.toContain('开始遭遇并进入战斗模式');
    expect(battle).not.toContain('添加怪物到遭遇');
    expect(battle).not.toContain('投先攻（D10');
    expect(battle).not.toContain('保存遭遇修改');
    expect(battle).not.toContain('奖励配置');
  });

  it('成员工作台隐藏地图、怪物预设、奖励标签，但可访问控制台', async () => {
    backend.user = { id: 2, username: 'player' };
    roomState.current = makeMemberSnapshot();
    const html = await render(RealmCombat);
    expect(html).toContain('探索总览');
    expect(html).toContain('战斗');
    expect(html).toContain('角色动态');
    expect(html).toContain('时间与休息');
    expect(html).toContain('控制台');
    expect(html).toContain('房间设置');
    expect(html).not.toContain('能力 OP');
    expect(html).not.toContain('怪物预设');
    expect(html).not.toContain('上传地图');
  });

  it('成员已有玩家角色时隐藏加入入口，并按房主开关禁用或启用同步', async () => {
    backend.user = { id: 2, username: 'player' };
    roomState.current = makeMemberSnapshot({ allowCharacterSync: false });
    let html = await render(RoomActors);
    expect(html).toContain('我的玩家角色');
    expect(html).toContain('当前玩家角色');
    expect(html).toContain('英雄甲');
    expect(html).toContain('玩家角色');
    expect(html).toContain('同步角色卡');
    expect(html).toContain('房主尚未开启角色卡同步');
    expect(html).not.toContain('选择我的角色卡');
    expect(html).not.toContain('以该角色加入房间');
    const disabledButton = html.match(/<button[^>]*>同步角色卡<\/button>/);
    expect(disabledButton).toBeTruthy();
    expect(disabledButton[0]).toContain('disabled');

    roomState.current = makeMemberSnapshot({ allowCharacterSync: true });
    html = await render(RoomActors);
    const enabledButton = html.match(/<button[^>]*>同步角色卡<\/button>/);
    expect(enabledButton).toBeTruthy();
    expect(enabledButton[0]).not.toContain('disabled');
    expect(html).not.toContain('房主尚未开启角色卡同步');
  });

  it('成员没有玩家角色时可正常加入一张，其他成员或 NPC 的角色不占用名额', async () => {
    backend.user = { id: 2, username: 'player' };
    const snapshot = makeMemberSnapshot();
    const hostNpc = {
      ...snapshot.actors[0], id: 'actor-npc', isNpc: true, controllerUserId: 1,
      characterId: 'char-npc', name: '主持人 NPC',
    };
    snapshot.actors = [hostNpc, snapshot.actors[1]];
    characterState.list = [{
      characterId: 'char-new', name: '新玩家卡', revision: 1,
    }];
    roomState.current = snapshot;

    const html = await render(RoomActors);
    expect(html).toContain('选择我的角色卡');
    expect(html).toContain('新玩家卡');
    expect(html).toContain('以该角色加入房间');
    expect(html).toContain('NPC 角色');
    expect(html).toContain('主持人 NPC');
    expect(html).not.toContain('同步角色卡');
    expect(html).not.toContain('当前玩家角色');
  });

  it('房主加入角色卡时显示 NPC 文案，可继续添加且不出现玩家同步按钮', async () => {
    backend.user = { id: 1, username: 'gm' };
    const snapshot = makeSnapshot();
    const hostNpc = {
      ...snapshot.actors[0], id: 'actor-npc', isNpc: true, controllerUserId: 1,
      characterId: 'char-npc', name: '地下城主 NPC',
    };
    snapshot.actors = [hostNpc, snapshot.actors[1]];
    roomState.current = snapshot;

    const html = await render(RoomActors);
    expect(html).toContain('加入 NPC 角色卡');
    expect(html).toContain('选择要加入的 NPC 角色卡');
    expect(html).toContain('NPC 角色');
    expect(html).toContain('地下城主 NPC');
    expect(html).not.toContain('同步角色卡');
    expect(html).not.toContain('当前玩家角色');
  });

  it('房间设置页向所有成员展示同步开关状态，仅房主可切换', async () => {
    backend.user = { id: 2, username: 'player' };
    roomState.current = makeMemberSnapshot({ allowCharacterSync: false });
    let html = await render(RoomSettings);
    expect(html).toContain('世界设置 / 角色卡同步');
    expect(html).toContain('允许玩家同步角色卡');
    expect(html).toContain('房主尚未开启角色卡同步');
    expect(html).toContain('普通成员只读 · 仅房主可修改');
    expect(html).toContain('退出当前房间');
    expect(html).not.toContain('删除整个房间');
    expect(html).not.toContain('role="switch"');

    backend.user = { id: 1, username: 'gm' };
    roomState.current = makeSnapshot();
    html = await render(RoomSettings);
    expect(html).toContain('role="switch"');
    expect(html).toContain('aria-checked="false"');
    expect(html).not.toContain('普通成员只读 · 仅房主可修改');

    const enabled = makeSnapshot();
    enabled.room.settings = { allowCharacterSync: true };
    roomState.current = enabled;
    html = await render(RoomSettings);
    expect(html).toContain('role="switch"');
    expect(html).toContain('aria-checked="true"');
    expect(html).toContain('已开启');
  });
});

function makeSetupSnapshot() {
  const snapshot = makeSnapshot();
  snapshot.activeEncounter = null;
  snapshot.room.mode = 'exploration';
  snapshot.actors.push({
    ...snapshot.actors[0], id: 'actor-npc', isNpc: true, controllerUserId: 1,
    characterId: 'char-npc', name: '主持人 NPC',
  });
  snapshot.setupEncounter = {
    id: 'setup-1', roomId: 'room-1', mapId: 'battle-1', name: '布置测试', status: 'setup', phase: 'setup', round: 0,
    currentCombatantId: null,
    reward: { dStory: 1, score: 2, xp: 3, items: [] },
    outcome: null,
    map: snapshot.maps[1],
    combatants: [
      {
        id: 'sc-1', encounterId: 'setup-1', actorId: 'actor-1', name: '英雄甲', kind: 'character', controllerUserId: 2,
        icon: '🧙', color: '#6f8dff', team: 'party', x: 0, y: 0, initiative: null, initiativeBonus: 2, movementCells: 5,
        isCurrent: false, actions: { standard: 1, move: 1, swift: 1, reaction: 1 },
        availableActions: { standard: true, move: true, swift: true, reaction: true }, blockArmor: 0,
        dead: false, unconscious: false,
      },
      {
        id: 'sc-2', encounterId: 'setup-1', actorId: 'actor-2', name: '地精一号', kind: 'monster', controllerUserId: 1,
        icon: '👹', color: '#4a8', team: 'enemy', x: null, y: null, initiative: null, initiativeBonus: 1, movementCells: 3,
        isCurrent: false, actions: { standard: 1, move: 1, swift: 1, reaction: 1 },
        availableActions: { standard: true, move: true, swift: true, reaction: true }, blockArmor: 0,
        dead: false, unconscious: false,
      },
    ],
  };
  return snapshot;
}

describe('战斗初始化 / 动作栏 / 行动次序渲染', () => {
  beforeEach(() => {
    backend.token = 'test-token';
    backend.user = { id: 1, username: 'gm' };
    mapImages.urls['battle-1'] = 'data:image/png;base64,';
  });

  it('房主创建后先显示 setup 草稿、未放置高亮与开始/取消入口', async () => {
    roomState.current = makeSetupSnapshot();
    const html = await render(RoomBattle);
    expect(html).toContain('战斗初始化草稿');
    expect(html).toContain('初始化中');
    expect(html).toContain('开始战斗');
    expect(html).toContain('取消初始化');
    expect(html).toContain('待放置（拖到地图上）');
    expect(html).toContain('未放置');
    expect(html).toContain('adv-combatant-unplaced');
    expect(html).toContain('主持人 NPC');
    expect(html).toContain('加入战斗');
    expect(html).toContain('加入怪物');
    expect(html).not.toContain('当前进行中的遭遇');
    expect(html).not.toContain('投先攻');
    expect(html).toMatch(/<button[^>]*disabled[^>]*>开始战斗<\/button>/);
  });

  it('成员快照 setupEncounter 为 null 时不显示任何初始化草稿界面', async () => {
    backend.user = { id: 2, username: 'player' };
    const snapshot = makeSetupSnapshot();
    snapshot.setupEncounter = null;
    roomState.current = snapshot;
    const html = await render(RoomBattle);
    expect(html).toContain('当前没有进行中的遭遇');
    expect(html).not.toContain('战斗初始化草稿');
    expect(html).not.toContain('初始化中');
    expect(html).not.toContain('取消初始化');
    expect(html).not.toContain('待放置');
    expect(html).not.toContain('开始战斗</button>');
  });

  it('正式战斗显示 turnOrder 行动次序、动作剩余与格挡技能等级', async () => {
    backend.user = { id: 2, username: 'player' };
    roomState.current = makeMemberSnapshot();
    const html = await render(RoomBattle);
    expect(html).toContain('当前行动者');
    expect(html).toContain('将转化标准动作');
    expect(html).toContain('肉搏格挡（技能 2）');

    // 行动次序已固定在右侧栏战斗历史记录上方
    const workbenchHtml = await render(RealmCombat);
    expect(workbenchHtml).toContain('行动次序');
    expect(workbenchHtml).toContain('先攻 9');
    expect(workbenchHtml).toContain('战斗历史记录');
    expect(workbenchHtml.indexOf('行动次序')).toBeLessThan(workbenchHtml.indexOf('战斗历史记录'));
    expect(html).toContain('白刃格挡（技能 4）');
    expect(html).toContain('格挡 2');
    expect(html).toContain('通用攻击选项');
    expect(html).toContain('adv-attack-card');
    expect(html).toContain('已选目标');
    expect(html).toContain('规则书其他战斗动作');
    expect(html).toContain('全力格挡');
    expect(html).toContain('专注移动');
    expect(html).not.toContain('留手（待接入）');
    expect(html).toContain('点击选为攻击目标');
    expect(html).not.toContain('坐标放置 / 移动');
    expect(html).not.toContain('投先攻');
  });

  it('非当前行动者的成员看到等待提示且行动按钮禁用', async () => {
    backend.user = { id: 2, username: 'player' };
    const snapshot = makeMemberSnapshot();
    snapshot.activeEncounter.currentCombatantId = 'comb-2';
    snapshot.activeEncounter.currentActorId = 'actor-2';
    snapshot.activeEncounter.combatants[0].isCurrent = false;
    snapshot.activeEncounter.combatants[1].isCurrent = true;
    snapshot.activeEncounter.turnOrder[0].isCurrent = false;
    snapshot.activeEncounter.turnOrder[1].isCurrent = true;
    roomState.current = snapshot;
    const html = await render(RoomBattle);
    expect(html).toContain('等待 地精一号 的行动');
    expect(html).toContain('<fieldset class="adv-action-commands" disabled>');
  });
});
