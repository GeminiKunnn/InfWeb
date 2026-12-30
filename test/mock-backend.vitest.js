import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { api, setApiTransport, setAuthToken } from '../src/js/backend-api.js';
import { mockApiTransport, resetMockState } from '../src/mock-backend/index.js';

describe('display 分支纯前端模拟后端 (mock-backend)', () => {
  beforeEach(() => {
    resetMockState();
    setApiTransport(mockApiTransport);
    setAuthToken('');
  });

  afterEach(() => {
    setApiTransport(null);
    setAuthToken('');
  });

  it('支持登录、资源目录、schema、模板读取与编写器保存', async () => {
    const login = await api.auth.login('infweb_local', 'infweb_local_dev');
    expect(login.user.username).toBe('infweb_local');
    setAuthToken(login.token);

    const list = await api.resources.list();
    expect(list.resources.length).toBeGreaterThanOrEqual(10);

    const schema = await api.resources.schema();
    expect(schema.ops.length).toBeGreaterThanOrEqual(9);
    expect(schema.triggerList.length).toBeGreaterThanOrEqual(5);
    expect(schema.sampleTemplates.length).toBeGreaterThanOrEqual(8);
    expect(schema.existingResources.every((r) => !String(r.relativePath || '').startsWith('sample/'))).toBe(true);

    const tpl = await api.resources.template('bloodline');
    expect(tpl.relativePath).toBe('sample/sampleBloodline.md');

    const saved = await api.resources.author({
      definition: {
        id: 'demo-skill',
        name: '演示技能',
        type: 'skill',
        levelMax: 1,
        levels: [{ level: 1, name: '掌握', features: [] }],
      },
      prose: '# 演示技能',
    });
    expect(saved.relativePath).toBe('skill/skill-demo-skill.md');

    const detail = await api.resources.get('demo-skill');
    expect(detail.resource.name).toBe('演示技能');

    const trees = await api.resources.skillTrees();
    expect(trees.skillTrees.some((t) => t.id === 'sapphire-star')).toBe(true);
    const treeDetail = await api.resources.getSkillTree('sapphire-star');
    expect(treeDetail.skillTree.name).toBe('苍蓝星技能树');
    expect(treeDetail.skills.map((s) => s.id)).toEqual(['material-gathering', 'guts']);

    // 通用特性 commonFeatures + 新接口
    expect(schema.commonFeatures.some((cf) => cf.id === 'attribute-boost')).toBe(true);
    expect(schema.commonFeatures.some((cf) => cf.id === 'grant-spellcasting-level')).toBe(true);
    const cfList = await api.resources.commonFeatures();
    expect(cfList.commonFeatures.some((cf) => cf.id === 'attribute-boost')).toBe(true);
    const cfDetail = await api.resources.getCommonFeature('grant-spellcasting-level');
    expect(cfDetail.commonFeature.name).toBe('获得施法等级');
    const cfTpl = await api.resources.template('commonFeature');
    expect(cfTpl.relativePath).toBe('sample/sampleCommonFeature.md');

    // 角色卡 PUT / PATCH / purchase 与派生特性/攻击/法术/能量池解析
    const createdChar = await api.characters.create({
      concepts: { name: '演示角色' },
      progress: { dStory: 3, cStory: 1, bStory: 0, aStory: 0, sStory: 0, score: 5000, xp: 0 },
      ownedResources: [],
    });
    const purchased = await api.characters.purchase(createdChar.characterId, {
      revision: createdChar.revision,
      resourceId: 'origin-magician',
      level: 1,
    });
    expect(purchased.revision).toBe(createdChar.revision + 1);
    expect(purchased.features.some((f) => f.resourceId === 'origin-magician')).toBe(true);
    expect(purchased.computed.energyPools.some((p) => p.resourceId === 'origin-magician')).toBe(true);

    const boughtSkill = await api.characters.purchase(createdChar.characterId, {
      revision: purchased.revision,
      resourceId: 'skill-flame-slash',
      level: 1,
    });
    expect(boughtSkill.features.some((f) => f.resourceType === 'skill')).toBe(false);
    expect(boughtSkill.computed.attacks.some((a) => a.resourceId === 'skill-flame-slash')).toBe(true);

    const savedChar = await api.characters.put(createdChar.characterId, {
      revision: boughtSkill.revision,
      data: boughtSkill.data,
    });
    expect(savedChar.revision).toBe(boughtSkill.revision + 1);
  });

  it('支持房间列表、地图 Blob、遭遇初始化、战斗结算、共享掷骰与控制台', async () => {
    const login = await api.auth.login('infweb_local', 'infweb_local_dev');
    setAuthToken(login.token);

    const roomsRes = await api.rooms.list();
    expect(roomsRes.rooms.length).toBe(2);
    const hostRoom = roomsRes.rooms.find((r) => r.role === 'owner');
    expect(hostRoom).toBeTruthy();

    let snap = await api.rooms.get(hostRoom.id);
    expect(snap.maps.length).toBeGreaterThan(0);
    expect(snap.actors.length).toBeGreaterThan(0);
    expect(snap.monsters.length).toBeGreaterThan(0);

    const blob = await api.maps.imageBlob(snap.maps[0].id);
    expect(blob).toBeInstanceOf(Blob);
    expect(blob.size).toBeGreaterThan(50);

    // 创建遭遇 -> 加入角色与怪物 -> 放置 -> 开始战斗
    const battleMap = snap.maps.find((m) => m.kind === 'battle');
    snap = await api.rooms.createEncounter(hostRoom.id, {
      revision: snap.room.revision,
      name: '演示遭遇战',
      mapId: battleMap.id,
      reward: { xp: 100, score: 500, branchPoints: { D: 1, C: 0, B: 0, A: 0, S: 0 }, items: [] },
    });
    const encId = snap.setupEncounter.id;

    const actor = snap.actors[0];
    snap = await api.rooms.addCombatant(encId, { revision: snap.room.revision, actorId: actor.id, team: 'ally' });
    snap = await api.rooms.addMonsterToEncounter(encId, { revision: snap.room.revision, templateId: snap.monsters[0].id, team: 'enemy' });
    const monsterCombatant = snap.setupEncounter.combatants.find((c) => c.kind === 'monster');

    snap = await api.rooms.placeCombatant(encId, actor.id, { revision: snap.room.revision, x: 1, y: 1 });
    snap = await api.rooms.placeCombatant(encId, monsterCombatant.actorId, { revision: snap.room.revision, x: 2, y: 1 });
    snap = await api.rooms.setCombatantElevation(encId, actor.id, { revision: snap.room.revision, z: 3 });
    expect(snap.setupEncounter.combatants.find((c) => c.actorId === actor.id).z).toBe(3);

    snap = await api.rooms.startCombat(encId, snap.room.revision);
    expect(snap.activeEncounter.phase).toBe('active');
    expect(snap.room.mode).toBe('combat');

    // 共享掷骰 (.ww)
    const rollSnap = await api.rooms.rollEncounterDice(encId, {
      revision: snap.room.revision,
      mode: 'ww',
      count: 6,
      explodeOn: 10,
      label: '演示检定',
    });
    expect(rollSnap.result.roll.result.mode).toBe('ww');
    snap = rollSnap;

    // 发起攻击
    const cur = snap.activeEncounter.combatants.find((c) => c.isCurrent);
    const target = snap.activeEncounter.combatants.find((c) => c.actorId !== cur.actorId);
    const atkSnap = await api.rooms.attack(encId, {
      revision: snap.room.revision,
      actorId: cur.actorId,
      targetActorId: target.actorId,
      attackKind: 'attack',
    });
    expect(Array.isArray(atkSnap.result.dice)).toBe(true);
    snap = atkSnap;

    // 结束战斗 -> 产生胜利奖励
    snap = await api.rooms.endEncounter(encId, { revision: snap.room.revision, outcome: 'victory' });
    expect(snap.activeEncounter).toBeNull();
    expect(snap.room.mode).toBe('exploration');
    expect(snap.rewards.length).toBeGreaterThan(0);

    // 控制台状态修改
    const adminSnap = await api.rooms.admin.setActorState(hostRoom.id, {
      revision: snap.room.revision,
      actorId: actor.id,
      health: { max: 10, b: 1, l: 0, a: 0, temp: 2 },
    });
    const updatedActor = adminSnap.actors.find((a) => a.id === actor.id);
    expect(updatedActor.health.temp).toBe(2);
  });
});
