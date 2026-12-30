/**
 * 纯前端展示模式（display 分支）的轻量后端路由模拟。
 * 覆盖 Auth、Characters、Resources/Schema/Template/Sample/Author、Maps、Rooms、
 * Monsters、Actors、Effects、Admin Console、Encounters/Combat、Rests 与 Rewards。
 */
import { ApiError } from '../js/backend-api.js';
import {
  buildMapImageBlob,
  bumpResourceVersion,
  getMockState,
  newId,
  nowIso,
  persistMockState,
  randomInt,
} from './store.js';

function err(status, code, message, details = null) {
  return new ApiError(message, { status, code, details });
}

function deepClone(v) {
  return JSON.parse(JSON.stringify(v));
}

function parseTokenUser(headers) {
  const s = getMockState();
  const auth = headers?.Authorization || headers?.authorization || '';
  const match = /^Bearer\s+(.+)$/i.exec(auth);
  if (!match) {
    // 演示模式下未带 token 时回退到默认演示用户 infweb_local
    return s.users[0] || { id: 2, username: 'infweb_local' };
  }
  const token = match[1].trim();
  const demoMatch = /^demo-token:(\d+)$/.exec(token);
  if (demoMatch) {
    const id = Number(demoMatch[1]);
    const found = s.users.find((u) => u.id === id);
    if (found) return found;
  }
  return s.users[0] || { id: 2, username: 'infweb_local' };
}

function requireRoom(roomId) {
  const s = getMockState();
  const room = s.rooms.find((r) => r.room.id === roomId);
  if (!room) throw err(404, 'NOT_FOUND', 'Room not found');
  return room;
}

function requireMember(roomSnap, userId) {
  const isMember = roomSnap.members.some((m) => m.userId === userId);
  if (!isMember) throw err(403, 'FORBIDDEN', 'Not a member of this room');
}

function requireOwner(roomSnap, userId) {
  if (roomSnap.room.ownerUserId !== userId) {
    throw err(403, 'FORBIDDEN', 'Only the room owner can perform this action');
  }
}

function checkRevision(roomSnap, revision) {
  if (revision == null) return;
  if (Number(revision) !== Number(roomSnap.room.revision)) {
    throw err(409, 'CONFLICT', 'Room revision conflict', {
      expected: roomSnap.room.revision,
      received: Number(revision),
    });
  }
}

function bumpRoom(roomSnap) {
  roomSnap.room.revision = (Number(roomSnap.room.revision) || 1) + 1;
  roomSnap.room.updatedAt = nowIso();
  persistMockState();
}

function snapshotForUser(roomSnap, userId, result = undefined) {
  const isOwner = roomSnap.room.ownerUserId === userId;
  const snap = deepClone(roomSnap);
  delete snap.encounterHistory;
  if (!isOwner) {
    snap.setupEncounter = null;
    snap.maps = [];
    snap.monsters = [];
    snap.rewards = [];
  }
  if (result !== undefined) return { ...snap, result };
  return snap;
}

function defaultActions() {
  return { standard: 1, move: 1, swift: 1, reaction: 1 };
}

function computeAvailableActions(actions) {
  const a = actions || defaultActions();
  return {
    standard: a.standard > 0,
    move: a.move > 0 || a.standard > 0,
    swift: a.swift > 0 || a.move > 0 || a.standard > 0,
    reaction: a.reaction > 0,
  };
}

function consumeAction(actions, cost) {
  if (!cost || cost === 'free') return { ok: true, convertedFrom: null };
  if (cost === 'standard') {
    if (actions.standard > 0) { actions.standard -= 1; return { ok: true, convertedFrom: null }; }
    return { ok: false };
  }
  if (cost === 'move') {
    if (actions.move > 0) { actions.move -= 1; return { ok: true, convertedFrom: null }; }
    if (actions.standard > 0) { actions.standard -= 1; return { ok: true, convertedFrom: 'standard' }; }
    return { ok: false };
  }
  if (cost === 'swift') {
    if (actions.swift > 0) { actions.swift -= 1; return { ok: true, convertedFrom: null }; }
    if (actions.move > 0) { actions.move -= 1; return { ok: true, convertedFrom: 'move' }; }
    if (actions.standard > 0) { actions.standard -= 1; return { ok: true, convertedFrom: 'standard' }; }
    return { ok: false };
  }
  if (cost === 'reaction') {
    if (actions.reaction > 0) { actions.reaction -= 1; return { ok: true, convertedFrom: null }; }
    return { ok: false };
  }
  return { ok: true, convertedFrom: null };
}

function normalizeHealth(h, maxFallback = 10) {
  const max = Math.max(1, Number(h?.max ?? maxFallback) || maxFallback);
  const b = Math.max(0, Number(h?.b ?? 0) || 0);
  const l = Math.max(0, Number(h?.l ?? 0) || 0);
  const a = Math.max(0, Number(h?.a ?? 0) || 0);
  const temp = Math.max(0, Number(h?.temp ?? 0) || 0);
  const used = Math.min(max, b + l + a);
  const intact = Math.max(0, max - used);
  const dead = a >= max;
  return { max, intact, b, l, a, temp, dead };
}

function applyDamageToHealth(health, amount, severity = 'L') {
  const h = normalizeHealth(health);
  let remaining = Math.max(0, Math.trunc(Number(amount) || 0));
  const absorbedByTemp = Math.min(h.temp, remaining);
  h.temp -= absorbedByTemp;
  remaining -= absorbedByTemp;
  const sev = String(severity || 'L').toUpperCase();
  let overflowUnits = 0;

  for (let i = 0; i < remaining; i += 1) {
    if (h.intact > 0) {
      h.intact -= 1;
      if (sev === 'B') h.b += 1;
      else if (sev === 'A') h.a += 1;
      else h.l += 1;
    } else if (sev === 'B' && h.b > 0) {
      h.b -= 1;
      h.l += 1;
    } else if ((sev === 'B' || sev === 'L') && h.b > 0) {
      h.b -= 1;
      h.l += 1;
    } else if (h.l > 0) {
      h.l -= 1;
      h.a += 1;
    } else {
      overflowUnits += 1;
    }
  }
  return { after: normalizeHealth(h, h.max), absorbedByTemp, overflowUnits };
}

function findEncounter(encounterId) {
  const s = getMockState();
  for (const roomSnap of s.rooms) {
    if (roomSnap.setupEncounter?.id === encounterId) {
      return { roomSnap, encounter: roomSnap.setupEncounter, kind: 'setup' };
    }
    if (roomSnap.activeEncounter?.id === encounterId) {
      return { roomSnap, encounter: roomSnap.activeEncounter, kind: 'active' };
    }
    const hist = (roomSnap.encounterHistory || []).find((e) => e.id === encounterId);
    if (hist) return { roomSnap, encounter: hist, kind: 'history' };
  }
  throw err(404, 'NOT_FOUND', 'Encounter not found');
}

function findActorAcrossRooms(actorId) {
  const s = getMockState();
  for (const roomSnap of s.rooms) {
    const idx = roomSnap.actors.findIndex((a) => a.id === actorId);
    if (idx !== -1) return { roomSnap, actor: roomSnap.actors[idx], idx };
  }
  throw err(404, 'NOT_FOUND', 'Actor not found');
}

function findMapAcrossRooms(mapId) {
  const s = getMockState();
  for (const roomSnap of s.rooms) {
    const idx = roomSnap.maps.findIndex((m) => m.id === mapId);
    if (idx !== -1) return { roomSnap, map: roomSnap.maps[idx], idx };
  }
  throw err(404, 'NOT_FOUND', 'Map not found');
}

function findMonsterAcrossRooms(monsterId) {
  const s = getMockState();
  for (const roomSnap of s.rooms) {
    const idx = roomSnap.monsters.findIndex((m) => m.id === monsterId);
    if (idx !== -1) return { roomSnap, monster: roomSnap.monsters[idx], idx };
  }
  throw err(404, 'NOT_FOUND', 'Monster not found');
}

function rollD10Pool(dp, explodeOn = 10) {
  const dice = [];
  let successes = 0;
  let explosions = 0;
  let queue = Math.max(0, Math.trunc(dp));
  let guard = 0;
  while (queue > 0 && guard < 200) {
    queue -= 1;
    guard += 1;
    const roll = randomInt(1, 11);
    dice.push(roll);
    if (roll >= 8) successes += 1;
    if (roll >= explodeOn) {
      explosions += 1;
      queue += 1;
    }
  }
  return { dice, successes, explosions };
}

function buildLiveSchema() {
  const s = getMockState();
  const existingResources = [];
  for (const r of s.resources) {
    const rel = String(r._relativePath || '').replace(/\\/g, '/');
    if (rel.startsWith('sample/')) continue;
    existingResources.push({ id: r.id, name: r.name, type: r.type, relativePath: rel });
  }
  for (const b of s.buffs) {
    const rel = String(b._relativePath || '').replace(/\\/g, '/');
    if (rel.startsWith('sample/')) continue;
    existingResources.push({ id: b.id, name: b.name, type: 'buff', relativePath: rel });
  }
  for (const t of (s.skillTrees || [])) {
    const rel = String(t._relativePath || '').replace(/\\/g, '/');
    if (rel.startsWith('sample/')) continue;
    existingResources.push({ id: t.id, name: t.name, type: 'skillTree', relativePath: rel });
  }
  const commonFeatures = [];
  for (const cf of (s.commonFeatures || [])) {
    const rel = String(cf._relativePath || '').replace(/\\/g, '/');
    if (rel.startsWith('sample/')) continue;
    existingResources.push({ id: cf.id, name: cf.name, type: 'commonFeature', relativePath: rel });
    commonFeatures.push({
      id: cf.id,
      name: cf.name,
      summary: cf.summary || '',
      description: cf.description || '',
      params: deepClone(cf.params || []),
      ...(cf.trigger ? { trigger: deepClone(cf.trigger) } : {}),
      ops: deepClone(cf.ops || []),
    });
  }
  const sampleTemplates = s.samples
    .map((sp) => ({
      id: sp.template.id,
      name: sp.template.name,
      type: sp.type,
      filename: sp.filename,
      relativePath: sp.relativePath,
    }))
    .sort((a, b) => a.filename.localeCompare(b.filename));

  return {
    ...s.baseSchema,
    version: s.resourceVersion,
    buffs: s.buffs.map((b) => ({
      id: b.id,
      name: b.name,
      persistence: b.persistence,
      maxStacks: b.maxStacks ?? null,
    })),
    skillTrees: (s.skillTrees || []).map((t) => ({
      id: t.id,
      name: t.name,
      summary: t.summary || '',
      nodes: deepClone(t.nodes || []),
    })),
    commonFeatures,
    existingResources,
    sampleTemplates,
  };
}

function computeMockCharacterBundle(data) {
  const s = getMockState();
  const byId = new Map((s.resources || []).map((r) => [r.id, r]));
  const ownedList = Array.isArray(data?.ownedResources) ? data.ownedResources : [];
  const equipmentList = Array.isArray(data?.equipment) ? data.equipment : [];

  const features = [];
  const grantedAttacks = [];
  const grantedSpells = [];
  const grantedEnergyPools = [];

  for (const owned of ownedList) {
    const def = byId.get(owned?.resourceId);
    if (!def) continue;
    const isConsumable = def.type === 'item' && def.itemKind === 'consumable';
    const isEquipment = def.type === 'item' && def.itemKind === 'equipment';
    if (isEquipment) {
      const equipped = equipmentList.some(
        (eq) => (owned.instanceId && eq.instanceId === owned.instanceId) || eq.resourceId === owned.resourceId,
      );
      if (!equipped) continue;
    }
    const maxLvl = Number.isInteger(owned.level) && owned.level > 0 ? owned.level : 1;
    for (const lvlDef of def.levels || []) {
      if (lvlDef.level > maxLvl) continue;
      for (const feat of lvlDef.features || []) {
        const desc = typeof feat.description === 'string' ? feat.description.trim() : '';
        if (!isConsumable && def.type !== 'skill') {
          features.push({
            resourceId: def.id,
            resourceName: def.name || def.id,
            resourceType: def.type,
            level: lvlDef.level,
            levelName: lvlDef.name || '',
            featureId: feat.id,
            name: feat.name || feat.id,
            description: desc,
            trigger: feat.trigger ? { condition: feat.trigger.condition } : null,
            opsSummary: [],
            isEquipment,
          });
        }
        for (const op of feat.ops || []) {
          if (op.op === 'grantAttack') {
            const nestedNotes = (op.features || []).map((nf) => {
              const trig = nf.trigger?.condition ? ` · ${nf.trigger.condition}` : '';
              return `【${nf.name || nf.id}${trig}】${nf.description || ''}`;
            });
            const note = [op.note, desc, ...nestedNotes].filter(Boolean).join('\n');
            grantedAttacks.push({
              id: `${def.id}.${feat.id}.${op.attackId}`,
              name: op.name || op.attackId,
              label: op.name || op.attackId,
              source: 'granted',
              resourceId: def.id,
              resourceName: def.name || def.id,
              attackType: op.attackType || 'custom',
              attr: op.attr || 'strength',
              skill: op.skill || 'weaponry',
              dp: 6,
              damageCap: typeof op.maxDamage === 'number' ? op.maxDamage : 6,
              extraSuccess: 0,
              rangeCells: op.rangeCells || 1,
              ...(op.aoeRadius ? { aoeRadius: op.aoeRadius } : {}),
              damageType: op.damageType || 'physical',
              severity: op.severity || 'L',
              actionCost: op.actionCost || 'standard',
              targetScope: op.targetScope || 'enemy',
              note,
              features: deepClone(op.features || []),
            });
          } else if (op.op === 'grantSpell') {
            const note = [op.note, desc].filter(Boolean).join('\n');
            grantedSpells.push({
              id: `${def.id}.${feat.id}.${op.spellId}`,
              name: op.name || op.spellId,
              source: 'granted',
              resourceId: def.id,
              resourceName: def.name || def.id,
              spellType: op.spellType || '',
              dp: 6 + (Number(op.potency) || 0),
              damageCap: typeof op.maxDamage === 'number' ? op.maxDamage : 6,
              extraSuccess: 0,
              potency: Number(op.potency) || 0,
              cost: Number(op.cost) || 0,
              energyPoolId: op.energyPoolId || 'magic',
              rangeCells: op.rangeCells || 1,
              ...(op.aoeRadius ? { aoeRadius: op.aoeRadius } : {}),
              damageType: op.damageType || 'energy',
              severity: op.severity || 'L',
              actionCost: op.actionCost || 'standard',
              targetScope: op.targetScope || 'enemy',
              note,
              features: deepClone(op.features || []),
            });
          } else if (op.op === 'grantEnergyPool') {
            grantedEnergyPools.push({
              id: `${def.id}.${feat.id}.${op.energyPoolId}`,
              name: op.energyPool?.name || op.energyPoolId,
              source: 'granted',
              resourceId: def.id,
              resourceName: def.name || def.id,
              attr1: op.energyPool?.attr1 || 'intelligence',
              attr2: op.energyPool?.attr2 || '',
              recovery: op.energyPool?.recovery || '',
              total: 4,
            });
          }
        }
      }
    }
  }

  return {
    computed: {
      attacks: grantedAttacks,
      spells: grantedSpells,
      energyPools: grantedEnergyPools,
    },
    features,
  };
}

function parsePriceSpec(rawPrice) {
  const text = String(rawPrice || '').trim();
  const out = { rank: null, branchCount: 0, score: 0 };
  if (!text || text === '无' || text === '免费') return out;
  const branchMatch = /([SDCBA])(?:级)?\s*(?:×|\*|x)?\s*(\d+)?/i.exec(text);
  if (branchMatch) {
    out.rank = branchMatch[1].toUpperCase();
    out.branchCount = branchMatch[2] ? Math.max(1, Number(branchMatch[2])) : 1;
  }
  const scoreMatch = /(?:\+\s*|^)(\d{2,})/.exec(text);
  if (scoreMatch) out.score = Number(scoreMatch[1]) || 0;
  return out;
}

function stripPublicResource(r) {
  const { prose: _p, _relativePath: _rp, ...rest } = r;
  return rest;
}

function stripInternalPath(r) {
  const { _relativePath: _rp, ...rest } = r;
  return rest;
}

function makeActorFromCharacter(charEntry, roomId, userId, isNpc) {
  const name = charEntry.meta?.name || charEntry.data?.concepts?.name || '新角色';
  const hpMax = 10;
  return {
    id: newId(),
    roomId,
    kind: 'character',
    name,
    isNpc: Boolean(isNpc),
    characterId: charEntry.meta.characterId,
    controllerUserId: userId,
    armor: 1,
    movementCells: 6,
    initiativeBonus: 2,
    health: normalizeHealth({ max: hpMax, intact: hpMax, b: 0, l: 0, a: 0, temp: 0 }, hpMax),
    willpower: { current: 5, max: 5 },
    energyPools: [{ id: 'magic', name: '魔力', current: 6, max: 6 }],
    blockOptions: { brawl: 2, weaponry: 2 },
    attacks: [
      {
        id: 'whiteblade',
        kind: 'attack',
        name: '白刃攻击',
        attackType: 'whiteblade',
        dp: 8,
        extraSuccess: 1,
        damageCap: 6,
        rangeCells: 1,
        damageType: 'physical',
        severity: 'L',
        actionCost: 'standard',
        targetScope: 'any',
      },
      {
        id: 'brawl',
        kind: 'attack',
        name: '肉搏攻击',
        attackType: 'brawl',
        dp: 7,
        extraSuccess: 0,
        damageCap: 5,
        rangeCells: 1,
        damageType: 'physical',
        severity: 'B',
        actionCost: 'standard',
        targetScope: 'any',
      },
    ],
    effects: [],
    passiveFeatures: [],
    createdAt: nowIso(),
    updatedAt: nowIso(),
  };
}

function buildCombatantFromActor(actor, team = 'ally') {
  return {
    id: newId(),
    actorId: actor.id,
    name: actor.name,
    kind: actor.kind,
    team,
    controllerUserId: actor.controllerUserId ?? null,
    x: null,
    y: null,
    z: 0,
    footprint: Array.isArray(actor.footprint) ? deepClone(actor.footprint) : [],
    initiative: 0,
    blockArmor: 0,
    actions: defaultActions(),
    availableActions: computeAvailableActions(defaultActions()),
    isCurrent: false,
  };
}

function syncActorToCombatants(roomSnap, actor) {
  for (const enc of [roomSnap.setupEncounter, roomSnap.activeEncounter]) {
    if (!enc || !Array.isArray(enc.combatants)) continue;
    for (const c of enc.combatants) {
      if (c.actorId === actor.id) {
        c.name = actor.name;
      }
    }
  }
}

export const handlers = {
  // ---------------- Auth ----------------
  authLogin(body) {
    const s = getMockState();
    const username = String(body?.username || '').trim();
    if (!username) throw err(400, 'VALIDATION_ERROR', 'username is required');
    let user = s.users.find((u) => u.username === username);
    if (!user) {
      // 允许演示模式直接登录任意用户名
      const nextId = s.users.reduce((m, u) => Math.max(m, u.id), 1) + 1;
      user = { id: nextId, username, createdAt: nowIso() };
      s.users.push(user);
      persistMockState();
    }
    return { token: `demo-token:${user.id}`, user: { id: user.id, username: user.username } };
  },

  authRegister(body) {
    const s = getMockState();
    const username = String(body?.username || '').trim();
    if (!username) throw err(400, 'VALIDATION_ERROR', 'username is required');
    if (s.users.some((u) => u.username === username)) {
      throw err(409, 'CONFLICT', 'Username already exists', { username });
    }
    const nextId = s.users.reduce((m, u) => Math.max(m, u.id), 1) + 1;
    const user = { id: nextId, username, createdAt: nowIso() };
    s.users.push(user);
    persistMockState();
    return { token: `demo-token:${user.id}`, user: { id: user.id, username: user.username } };
  },

  // ---------------- Characters ----------------
  listCharacters(user) {
    const s = getMockState();
    return {
      characters: s.characters.filter((c) => c.userId === user.id).map((c) => deepClone(c.meta)),
    };
  },

  createCharacter(user, body) {
    const s = getMockState();
    const id = newId();
    const name = body?.concepts?.name || body?.name || '新建角色';
    const ts = nowIso();
    const entry = {
      userId: user.id,
      meta: { characterId: id, name, schemaVersion: 1, revision: 1, createdAt: ts, updatedAt: ts },
      data: deepClone({
        concepts: { name, ...(body?.concepts || {}) },
        progression: { branchPoints: { D: 0, C: 0, B: 0, A: 0, S: 0 }, score: 0, xp: 0 },
        equipment: [],
        inventory: [],
        ...(body || {}),
      }),
    };
    s.characters.unshift(entry);
    persistMockState();
    return {
      characterId: id,
      revision: 1,
      data: deepClone(entry.data),
      characters: s.characters.filter((c) => c.userId === user.id).map((c) => deepClone(c.meta)),
    };
  },

  getCharacter(user, characterId) {
    const s = getMockState();
    const found = s.characters.find((c) => c.meta.characterId === characterId && c.userId === user.id);
    if (!found) throw err(404, 'NOT_FOUND', 'Character not found');
    const bundle = computeMockCharacterBundle(found.data);
    return { ...deepClone(found.meta), data: deepClone(found.data), ...bundle };
  },

  putCharacter(user, characterId, body) {
    const s = getMockState();
    const found = s.characters.find((c) => c.meta.characterId === characterId && c.userId === user.id);
    if (!found) throw err(404, 'NOT_FOUND', 'Character not found');
    if (body?.revision != null && Number(body.revision) !== Number(found.meta.revision)) {
      throw err(409, 'CONFLICT', 'Revision conflict', { expected: found.meta.revision, received: body.revision });
    }
    const nextData = deepClone(body?.data && typeof body.data === 'object' ? body.data : body || {});
    found.data = nextData;
    found.meta.revision = (Number(found.meta.revision) || 1) + 1;
    found.meta.name = nextData?.concepts?.name || found.meta.name;
    found.meta.updatedAt = nowIso();
    persistMockState();
    const bundle = computeMockCharacterBundle(found.data);
    return { ...deepClone(found.meta), data: deepClone(found.data), ...bundle };
  },

  patchCharacter(user, characterId, body) {
    const s = getMockState();
    const found = s.characters.find((c) => c.meta.characterId === characterId && c.userId === user.id);
    if (!found) throw err(404, 'NOT_FOUND', 'Character not found');
    if (body?.revision != null && Number(body.revision) !== Number(found.meta.revision)) {
      throw err(409, 'CONFLICT', 'Revision conflict', { expected: found.meta.revision, received: body.revision });
    }
    found.data = { ...found.data, ...deepClone(body?.patch || {}) };
    found.meta.revision = (Number(found.meta.revision) || 1) + 1;
    found.meta.name = found.data?.concepts?.name || found.meta.name;
    found.meta.updatedAt = nowIso();
    persistMockState();
    const bundle = computeMockCharacterBundle(found.data);
    return { ...deepClone(found.meta), data: deepClone(found.data), ...bundle };
  },

  purchaseResource(user, characterId, body) {
    const s = getMockState();
    const found = s.characters.find((c) => c.meta.characterId === characterId && c.userId === user.id);
    if (!found) throw err(404, 'NOT_FOUND', 'Character not found');
    if (body?.revision != null && Number(body.revision) !== Number(found.meta.revision)) {
      throw err(409, 'CONFLICT', 'Revision conflict', { expected: found.meta.revision, received: body.revision });
    }
    const resourceId = String(body?.resourceId || '').trim();
    const def = s.resources.find((r) => r.id === resourceId);
    if (!def) throw err(404, 'NOT_FOUND', `Resource not found: ${resourceId}`);

    const data = deepClone(found.data);
    if (!Array.isArray(data.ownedResources)) data.ownedResources = [];
    if (!Array.isArray(data.inventory)) data.inventory = [];
    if (!data.progress || typeof data.progress !== 'object') {
      data.progress = { dStory: 0, cStory: 0, bStory: 0, aStory: 0, sStory: 0, score: 0, xp: 0 };
    }
    const targetLevel = Math.max(1, Number(body?.level) || 1);
    const lvlDef = (def.levels || []).find((l) => l.level === targetLevel) || (def.levels || [])[0];
    const price = parsePriceSpec(lvlDef?.price || def.price || '');
    const qty = Math.max(1, Number(body?.qty) || 1);
    const totalScore = price.score * qty;
    if ((Number(data.progress.score) || 0) < totalScore) {
      throw err(400, 'INSUFFICIENT_FUNDS', `分数不足（需要 ${totalScore}）`);
    }
    if (price.rank) {
      const rankKey = { D: 'dStory', C: 'cStory', B: 'bStory', A: 'aStory', S: 'sStory' }[price.rank];
      const need = price.branchCount * qty;
      const have = Number(data.progress[rankKey]) || 0;
      if (have < need) {
        if (!body?.allowDowngrade) {
          throw err(409, 'DOWNGRADE_CONFIRM_REQUIRED', `${price.rank} 级支线不足，是否使用高阶支线向下兑换？`, {
            downgradePlan: [{ from: price.rank, to: price.rank, need }],
          });
        }
        data.progress[rankKey] = Math.max(0, have - need);
      } else {
        data.progress[rankKey] = have - need;
      }
    }
    data.progress.score = Math.max(0, (Number(data.progress.score) || 0) - totalScore);

    if (def.type === 'item' && def.itemKind === 'consumable') {
      const inv = data.inventory.find((i) => i.id === def.id);
      if (inv) inv.qty = (Number(inv.qty) || 0) + qty;
      else data.inventory.push({ id: def.id, qty });
    } else {
      const existing = data.ownedResources.find((r) => r.resourceId === def.id);
      if (existing) {
        existing.level = Math.max(Number(existing.level) || 1, targetLevel);
        existing.qty = (Number(existing.qty) || 1) + (def.type === 'item' ? qty : 0);
      } else {
        data.ownedResources.push({
          resourceId: def.id,
          level: targetLevel,
          qty,
          ...(def.type === 'item' ? { instanceId: newId() } : {}),
        });
      }
    }

    found.data = data;
    found.meta.revision = (Number(found.meta.revision) || 1) + 1;
    found.meta.updatedAt = nowIso();
    persistMockState();
    const bundle = computeMockCharacterBundle(found.data);
    return {
      ...deepClone(found.meta),
      data: deepClone(found.data),
      ...bundle,
      purchase: { resourceId: def.id, name: def.name, level: targetLevel, qty },
    };
  },

  deleteCharacter(user, characterId) {
    const s = getMockState();
    const idx = s.characters.findIndex((c) => c.meta.characterId === characterId && c.userId === user.id);
    if (idx === -1) throw err(404, 'NOT_FOUND', 'Character not found');
    s.characters.splice(idx, 1);
    persistMockState();
    return null;
  },

  // ---------------- Resources ----------------
  getResourceSchema() {
    return buildLiveSchema();
  },

  getResourceTemplate(type) {
    const s = getMockState();
    const expected = `sample${String(type || '').trim()}.md`.toLowerCase();
    const found = s.samples.find((sp) => sp.filename.toLowerCase() === expected);
    if (!found) throw err(404, 'NOT_FOUND', `Template file for ${type} not found in resources/sample`);
    return deepClone(found);
  },

  getSampleByFilename(filename) {
    const s = getMockState();
    const clean = String(filename || '').endsWith('.md') ? filename : `${filename}.md`;
    const found = s.samples.find((sp) => sp.filename.toLowerCase() === clean.toLowerCase());
    if (!found) throw err(404, 'NOT_FOUND', `Template file ${clean} not found in resources/sample`);
    return deepClone(found);
  },

  authorResource(body) {
    const s = getMockState();
    const def = body?.definition;
    if (!def || typeof def !== 'object' || !def.id || !def.name || !def.type) {
      throw err(400, 'VALIDATION_ERROR', 'definition with id, name and type is required');
    }
    const prose = String(body.prose || '').trim();
    const saveToSample = body.targetDir === 'sample';
    const overwrite = body.overwrite === true;

    if (saveToSample) {
      const filename = String(body.filename || `sample${def.type[0].toUpperCase()}${def.type.slice(1)}.md`);
      const relativePath = `sample/${filename}`;
      const existingIdx = s.samples.findIndex((sp) => sp.filename.toLowerCase() === filename.toLowerCase());
      if (existingIdx !== -1 && !overwrite) {
        throw err(409, 'CONFLICT', `Resource file already exists: ${relativePath}`, { exists: true, relativePath });
      }
      const record = {
        type: def.type,
        filename,
        relativePath,
        template: deepClone({ ...def, prose }),
      };
      if (existingIdx !== -1) s.samples[existingIdx] = record;
      else s.samples.push(record);
      const version = bumpResourceVersion();
      persistMockState();
      return { saved: true, id: def.id, type: def.type, filename, relativePath, version, definition: deepClone(def) };
    }

    const filename = def.type === 'skillTree'
      ? `skilltree-${def.id}.md`
      : `${def.type}-${def.id}.md`;
    const treeSubdir = def.type === 'skillTree'
      ? `skill/${def.id}`
      : (def.type === 'skill' && typeof def.skillTree === 'string' && def.skillTree.trim()
        ? `skill/${def.skillTree.trim()}`
        : def.type);
    const relativePath = `${treeSubdir}/${filename}`;
    let list = s.resources;
    if (def.type === 'buff') list = s.buffs;
    else if (def.type === 'skillTree') list = s.skillTrees;
    else if (def.type === 'commonFeature') {
      if (!Array.isArray(s.commonFeatures)) s.commonFeatures = [];
      list = s.commonFeatures;
    }
    const existingIdx = list.findIndex(
      (item) => item.id === def.id && !String(item._relativePath || '').startsWith('sample/'),
    );
    if (existingIdx !== -1 && !overwrite) {
      throw err(409, 'CONFLICT', `Resource file already exists: ${relativePath}`, { exists: true, relativePath });
    }
    const record = deepClone({ ...def, prose, _relativePath: relativePath });
    if (existingIdx !== -1) list[existingIdx] = record;
    else list.push(record);
    const version = bumpResourceVersion();
    persistMockState();
    return { saved: true, id: def.id, type: def.type, filename, relativePath, version, definition: deepClone(def) };
  },

  listResources() {
    const s = getMockState();
    return { version: s.resourceVersion, resources: s.resources.map(stripPublicResource) };
  },

  getResource(id) {
    const s = getMockState();
    const found = s.resources.find((r) => r.id === id);
    if (!found) throw err(404, 'NOT_FOUND', 'Resource not found');
    return { version: s.resourceVersion, resource: stripInternalPath(deepClone(found)) };
  },

  listBuffs() {
    const s = getMockState();
    return { version: s.resourceVersion, buffs: s.buffs.map(stripPublicResource) };
  },

  getBuff(id) {
    const s = getMockState();
    const found = s.buffs.find((b) => b.id === id);
    if (!found) throw err(404, 'NOT_FOUND', 'Buff not found');
    return { version: s.resourceVersion, buff: stripInternalPath(deepClone(found)) };
  },

  listSkillTrees() {
    const s = getMockState();
    return {
      version: s.resourceVersion,
      skillTrees: (s.skillTrees || []).map(stripPublicResource),
    };
  },

  getSkillTree(id) {
    const s = getMockState();
    const found = (s.skillTrees || []).find((t) => t.id === id);
    if (!found) throw err(404, 'NOT_FOUND', 'SkillTree not found');
    const skills = (found.nodes || [])
      .map((node) => {
        const skill = s.resources.find((r) => r.id === node.skillId);
        return skill ? { ...stripPublicResource(deepClone(skill)), treeNode: deepClone(node) } : null;
      })
      .filter(Boolean);
    return {
      version: s.resourceVersion,
      skillTree: stripInternalPath(deepClone(found)),
      skills,
    };
  },

  listCommonFeatures() {
    const s = getMockState();
    return {
      version: s.resourceVersion,
      commonFeatures: (s.commonFeatures || []).map(stripPublicResource),
    };
  },

  getCommonFeature(id) {
    const s = getMockState();
    const found = (s.commonFeatures || []).find((cf) => cf.id === id);
    if (!found) throw err(404, 'NOT_FOUND', 'CommonFeature not found');
    return {
      version: s.resourceVersion,
      commonFeature: stripInternalPath(deepClone(found)),
    };
  },

  // ---------------- Rooms & Exploration ----------------
  listRooms(user) {
    const s = getMockState();
    const mine = s.rooms
      .filter((r) => r.members.some((m) => m.userId === user.id))
      .map((r) => ({
        ...deepClone(r.room),
        role: r.room.ownerUserId === user.id ? 'owner' : 'member',
        memberCount: r.members.length,
      }));
    return { rooms: mine };
  },

  createRoom(user, body) {
    const s = getMockState();
    const name = String(body?.name || '').trim();
    if (!name) throw err(400, 'VALIDATION_ERROR', 'name is required');
    const id = newId();
    const ts = nowIso();
    const snap = {
      room: {
        id,
        name,
        description: String(body?.description || ''),
        ownerUserId: user.id,
        mode: 'exploration',
        clockMinutes: 480,
        sceneMapId: null,
        revision: 1,
        settings: { allowCharacterSync: true },
        createdAt: ts,
        updatedAt: ts,
      },
      members: [{ userId: user.id, username: user.username, role: 'owner', joinedAt: ts }],
      maps: [],
      sceneMap: null,
      monsters: [],
      actors: [],
      activeEncounter: null,
      setupEncounter: null,
      rewards: [],
      rests: [],
      encounterHistory: [],
    };
    s.rooms.unshift(snap);
    persistMockState();
    return snapshotForUser(snap, user.id);
  },

  getRoom(user, roomId) {
    const roomSnap = requireRoom(roomId);
    requireMember(roomSnap, user.id);
    return snapshotForUser(roomSnap, user.id);
  },

  updateRoom(user, roomId, body) {
    const roomSnap = requireRoom(roomId);
    requireOwner(roomSnap, user.id);
    checkRevision(roomSnap, body?.revision);
    if (typeof body?.name === 'string' && body.name.trim()) roomSnap.room.name = body.name.trim();
    if (typeof body?.description === 'string') roomSnap.room.description = body.description;
    bumpRoom(roomSnap);
    return snapshotForUser(roomSnap, user.id);
  },

  deleteRoom(user, roomId, body) {
    const s = getMockState();
    const idx = s.rooms.findIndex((r) => r.room.id === roomId);
    if (idx === -1) throw err(404, 'NOT_FOUND', 'Room not found');
    requireOwner(s.rooms[idx], user.id);
    checkRevision(s.rooms[idx], body?.revision);
    s.rooms.splice(idx, 1);
    persistMockState();
    return null;
  },

  joinRoom(user, roomId) {
    const roomSnap = requireRoom(roomId);
    if (!roomSnap.members.some((m) => m.userId === user.id)) {
      roomSnap.members.push({ userId: user.id, username: user.username, role: 'member', joinedAt: nowIso() });
      bumpRoom(roomSnap);
    }
    return snapshotForUser(roomSnap, user.id);
  },

  leaveRoom(user, roomId, body) {
    const roomSnap = requireRoom(roomId);
    requireMember(roomSnap, user.id);
    if (roomSnap.room.ownerUserId === user.id) {
      throw err(400, 'VALIDATION_ERROR', 'Owner cannot leave room; delete it instead');
    }
    checkRevision(roomSnap, body?.revision);
    roomSnap.members = roomSnap.members.filter((m) => m.userId !== user.id);
    bumpRoom(roomSnap);
    return { left: true };
  },

  setScene(user, roomId, body) {
    const roomSnap = requireRoom(roomId);
    requireOwner(roomSnap, user.id);
    checkRevision(roomSnap, body?.revision);
    const mapId = body?.mapId || null;
    if (mapId) {
      const map = roomSnap.maps.find((m) => m.id === mapId);
      if (!map) throw err(404, 'NOT_FOUND', 'Map not found');
      roomSnap.room.sceneMapId = map.id;
      roomSnap.sceneMap = deepClone(map);
    } else {
      roomSnap.room.sceneMapId = null;
      roomSnap.sceneMap = null;
    }
    bumpRoom(roomSnap);
    return snapshotForUser(roomSnap, user.id);
  },

  advanceTime(user, roomId, body) {
    const roomSnap = requireRoom(roomId);
    requireOwner(roomSnap, user.id);
    checkRevision(roomSnap, body?.revision);
    const mins = Math.max(1, Math.trunc(Number(body?.minutes) || 0));
    roomSnap.room.clockMinutes = (Number(roomSnap.room.clockMinutes) || 0) + mins;
    bumpRoom(roomSnap);
    return snapshotForUser(roomSnap, user.id, { advancedMinutes: mins, clockMinutes: roomSnap.room.clockMinutes });
  },

  getSettings(user, roomId) {
    const roomSnap = requireRoom(roomId);
    requireMember(roomSnap, user.id);
    return { revision: roomSnap.room.revision, settings: deepClone(roomSnap.room.settings || { allowCharacterSync: true }) };
  },

  updateSettings(user, roomId, body) {
    const roomSnap = requireRoom(roomId);
    requireOwner(roomSnap, user.id);
    checkRevision(roomSnap, body?.revision);
    roomSnap.room.settings = {
      ...(roomSnap.room.settings || {}),
      allowCharacterSync: Boolean(body?.allowCharacterSync),
    };
    bumpRoom(roomSnap);
    return snapshotForUser(roomSnap, user.id, { settings: deepClone(roomSnap.room.settings) });
  },

  // ---------------- Maps ----------------
  getMapImage(user, mapId) {
    const { roomSnap, map } = findMapAcrossRooms(mapId);
    requireMember(roomSnap, user.id);
    return buildMapImageBlob(map);
  },

  uploadMap(user, roomId, body) {
    const s = getMockState();
    const roomSnap = requireRoom(roomId);
    requireOwner(roomSnap, user.id);
    checkRevision(roomSnap, body?.revision);
    const id = newId();
    const kind = body?.kind === 'battle' ? 'battle' : 'scene';
    const map = {
      id,
      roomId,
      name: String(body?.name || '新建地图').trim(),
      kind,
      widthCells: kind === 'battle' ? Math.max(1, Number(body?.widthCells) || 12) : null,
      heightCells: kind === 'battle' ? Math.max(1, Number(body?.heightCells) || 8) : null,
      gridScale: kind === 'battle' ? Math.max(1, Math.trunc(Number(body?.gridScale) || 1)) : 1,
      elevation: kind === 'battle' && body?.elevation && typeof body.elevation === 'object' ? deepClone(body.elevation) : {},
      mimeType: body?.mimeType || 'image/png',
      createdAt: nowIso(),
      updatedAt: nowIso(),
    };
    if (body?.imageBase64) {
      s.mapDataUrls[id] = { mimeType: map.mimeType, base64: body.imageBase64 };
    }
    roomSnap.maps.push(map);
    bumpRoom(roomSnap);
    return snapshotForUser(roomSnap, user.id, { map: deepClone(map) });
  },

  updateMap(user, mapId, body) {
    const { roomSnap, map } = findMapAcrossRooms(mapId);
    requireOwner(roomSnap, user.id);
    checkRevision(roomSnap, body?.revision);
    if (typeof body?.name === 'string' && body.name.trim()) map.name = body.name.trim();
    if (map.kind === 'battle') {
      if (body?.widthCells != null) map.widthCells = Math.max(1, Number(body.widthCells) || map.widthCells);
      if (body?.heightCells != null) map.heightCells = Math.max(1, Number(body.heightCells) || map.heightCells);
      if (body?.gridScale != null) map.gridScale = Math.max(1, Math.trunc(Number(body.gridScale) || 1));
      if (body?.elevation && typeof body.elevation === 'object') map.elevation = deepClone(body.elevation);
      for (const enc of [roomSnap.setupEncounter, roomSnap.activeEncounter]) {
        if (enc?.map?.id === map.id) enc.map = deepClone(map);
      }
    }
    map.updatedAt = nowIso();
    if (roomSnap.sceneMap?.id === map.id) roomSnap.sceneMap = deepClone(map);
    bumpRoom(roomSnap);
    return snapshotForUser(roomSnap, user.id);
  },

  deleteMap(user, mapId, body) {
    const { roomSnap, idx, map } = findMapAcrossRooms(mapId);
    requireOwner(roomSnap, user.id);
    checkRevision(roomSnap, body?.revision);
    roomSnap.maps.splice(idx, 1);
    if (roomSnap.sceneMap?.id === map.id) {
      roomSnap.sceneMap = null;
      roomSnap.room.sceneMapId = null;
    }
    bumpRoom(roomSnap);
    return snapshotForUser(roomSnap, user.id);
  },

  // ---------------- Monsters ----------------
  createMonster(user, roomId, body) {
    const roomSnap = requireRoom(roomId);
    requireOwner(roomSnap, user.id);
    checkRevision(roomSnap, body?.revision);
    const monster = {
      id: newId(),
      roomId,
      name: String(body?.name || '新怪物').trim(),
      maxHealth: Math.max(1, Number(body?.maxHealth) || 10),
      armor: Math.max(0, Number(body?.armor) || 1),
      movementCells: Math.max(1, Number(body?.movementCells) || 6),
      initiativeBonus: Number(body?.initiativeBonus) || 1,
      attacks: Array.isArray(body?.attacks) && body.attacks.length ? deepClone(body.attacks) : [
        { id: 'claw', name: '爪击', dp: 7, extraSuccess: 1, damageCap: 5, rangeCells: 1, severity: 'L', actionCost: 'standard', targetScope: 'any' },
      ],
      footprint: Array.isArray(body?.footprint) ? deepClone(body.footprint) : [],
      note: String(body?.note || ''),
      createdAt: nowIso(),
      updatedAt: nowIso(),
    };
    roomSnap.monsters.push(monster);
    bumpRoom(roomSnap);
    return snapshotForUser(roomSnap, user.id, { monster: deepClone(monster) });
  },

  updateMonster(user, monsterId, body) {
    const { roomSnap, monster } = findMonsterAcrossRooms(monsterId);
    requireOwner(roomSnap, user.id);
    checkRevision(roomSnap, body?.revision);
    for (const key of ['name', 'maxHealth', 'armor', 'movementCells', 'initiativeBonus', 'attacks', 'footprint', 'note']) {
      if (body?.[key] !== undefined) monster[key] = deepClone(body[key]);
    }
    monster.updatedAt = nowIso();
    bumpRoom(roomSnap);
    return snapshotForUser(roomSnap, user.id);
  },

  deleteMonster(user, monsterId, body) {
    const { roomSnap, idx } = findMonsterAcrossRooms(monsterId);
    requireOwner(roomSnap, user.id);
    checkRevision(roomSnap, body?.revision);
    roomSnap.monsters.splice(idx, 1);
    bumpRoom(roomSnap);
    return snapshotForUser(roomSnap, user.id);
  },

  // ---------------- Actors, Effects, Ops & Admin Console ----------------
  addCharacterActor(user, roomId, body) {
    const s = getMockState();
    const roomSnap = requireRoom(roomId);
    requireMember(roomSnap, user.id);
    checkRevision(roomSnap, body?.revision);
    const isOwner = roomSnap.room.ownerUserId === user.id;
    const isNpc = isOwner && body?.isNpc !== false;
    const charEntry = s.characters.find((c) => c.meta.characterId === body?.characterId)
      || s.characters.find((c) => c.userId === user.id);
    if (!charEntry) throw err(404, 'NOT_FOUND', 'Character not found');
    const actor = makeActorFromCharacter(charEntry, roomId, user.id, isNpc);
    if (typeof body?.name === 'string' && body.name.trim()) actor.name = body.name.trim();
    roomSnap.actors.push(actor);
    bumpRoom(roomSnap);
    return snapshotForUser(roomSnap, user.id, { actor: deepClone(actor) });
  },

  updateActor(user, actorId, body) {
    const { roomSnap, actor } = findActorAcrossRooms(actorId);
    requireOwner(roomSnap, user.id);
    checkRevision(roomSnap, body?.revision);
    if (typeof body?.name === 'string' && body.name.trim()) actor.name = body.name.trim();
    if (body?.armor != null) actor.armor = Number(body.armor) || 0;
    if (body?.movementCells != null) actor.movementCells = Math.max(1, Number(body.movementCells) || 1);
    actor.updatedAt = nowIso();
    syncActorToCombatants(roomSnap, actor);
    bumpRoom(roomSnap);
    return snapshotForUser(roomSnap, user.id);
  },

  patchActorState(user, actorId, body) {
    const { roomSnap, actor } = findActorAcrossRooms(actorId);
    requireMember(roomSnap, user.id);
    checkRevision(roomSnap, body?.revision);
    if (body?.health) actor.health = normalizeHealth({ ...actor.health, ...body.health }, actor.health?.max);
    if (body?.willpower) actor.willpower = { ...actor.willpower, ...body.willpower };
    if (Array.isArray(body?.energyPools)) actor.energyPools = deepClone(body.energyPools);
    actor.updatedAt = nowIso();
    bumpRoom(roomSnap);
    return snapshotForUser(roomSnap, user.id);
  },

  syncActor(user, actorId, body) {
    const { roomSnap, actor } = findActorAcrossRooms(actorId);
    requireMember(roomSnap, user.id);
    checkRevision(roomSnap, body?.revision);
    actor.updatedAt = nowIso();
    bumpRoom(roomSnap);
    return snapshotForUser(roomSnap, user.id, { synced: true, actorId: actor.id });
  },

  deleteActor(user, actorId, body) {
    const { roomSnap, idx } = findActorAcrossRooms(actorId);
    requireOwner(roomSnap, user.id);
    checkRevision(roomSnap, body?.revision);
    roomSnap.actors.splice(idx, 1);
    bumpRoom(roomSnap);
    return snapshotForUser(roomSnap, user.id);
  },

  addEffect(user, roomId, body) {
    const roomSnap = requireRoom(roomId);
    requireMember(roomSnap, user.id);
    checkRevision(roomSnap, body?.revision);
    const actor = roomSnap.actors.find((a) => a.id === body?.actorId);
    if (!actor) throw err(404, 'NOT_FOUND', 'Actor not found');
    const effect = {
      id: newId(),
      actorId: actor.id,
      buffId: String(body?.buffId || body?.name || 'customBuff'),
      name: String(body?.name || body?.buffId || '自定义状态'),
      stacks: Math.max(1, Number(body?.stacks) || 1),
      maxStacks: body?.maxStacks ? Number(body.maxStacks) : null,
      note: String(body?.note || ''),
      createdAt: nowIso(),
    };
    if (!Array.isArray(actor.effects)) actor.effects = [];
    actor.effects.push(effect);
    bumpRoom(roomSnap);
    return snapshotForUser(roomSnap, user.id, { effect });
  },

  deleteEffect(user, roomId, effectId, body) {
    const roomSnap = requireRoom(roomId);
    requireMember(roomSnap, user.id);
    checkRevision(roomSnap, body?.revision);
    for (const actor of roomSnap.actors) {
      if (!Array.isArray(actor.effects)) continue;
      const idx = actor.effects.findIndex((e) => e.id === effectId);
      if (idx !== -1) {
        actor.effects.splice(idx, 1);
        bumpRoom(roomSnap);
        return snapshotForUser(roomSnap, user.id, { removed: effectId });
      }
    }
    throw err(404, 'NOT_FOUND', 'Effect not found');
  },

  executeOp(user, roomId, body) {
    const roomSnap = requireRoom(roomId);
    requireMember(roomSnap, user.id);
    checkRevision(roomSnap, body?.revision);
    const targetIds = Array.isArray(body?.targetActorIds) ? body.targetActorIds : [body?.targetActorId].filter(Boolean);
    const op = body?.op || {};
    const outcomes = [];
    for (const aid of targetIds) {
      const actor = roomSnap.actors.find((a) => a.id === aid);
      if (!actor) continue;
      if (op.op === 'addBuff') {
        if (!Array.isArray(actor.effects)) actor.effects = [];
        const existing = actor.effects.find((e) => e.buffId === op.buffId);
        const addStacks = Math.max(1, Number(op.value ?? op.stacks ?? 1) || 1);
        if (existing) {
          existing.stacks = op.maxStacks ? Math.min(Number(op.maxStacks), existing.stacks + addStacks) : existing.stacks + addStacks;
          outcomes.push({ actorId: aid, op: 'addBuff', effect: deepClone(existing) });
        } else {
          const eff = { id: newId(), actorId: aid, buffId: op.buffId || 'buff', name: op.name || op.buffId || '状态', stacks: addStacks, maxStacks: op.maxStacks || null };
          actor.effects.push(eff);
          outcomes.push({ actorId: aid, op: 'addBuff', effect: deepClone(eff) });
        }
      } else if (op.op === 'removeBuff') {
        actor.effects = (actor.effects || []).filter((e) => e.buffId !== op.buffId);
        outcomes.push({ actorId: aid, op: 'removeBuff', removed: true });
      } else if (op.op === 'restoreHealth') {
        const h = normalizeHealth(actor.health);
        const rb = Math.min(h.b, Math.max(0, Number(op.b) || 0));
        const rl = Math.min(h.l, Math.max(0, Number(op.l) || 0));
        const ra = Math.min(h.a, Math.max(0, Number(op.a) || 0));
        h.b -= rb; h.l -= rl; h.a -= ra;
        actor.health = normalizeHealth(h, h.max);
        outcomes.push({ actorId: aid, op: 'restoreHealth', restored: { b: rb, l: rl, a: ra }, health: deepClone(actor.health) });
      } else if (op.op === 'grantTempHealth') {
        const before = actor.health?.temp || 0;
        const val = Math.max(0, Number(op.value) || 0);
        actor.health = normalizeHealth({ ...actor.health, temp: Math.max(before, val) }, actor.health?.max);
        outcomes.push({ actorId: aid, op: 'grantTempHealth', before, after: actor.health.temp });
      } else if (op.op === 'dealDamage') {
        const dmg = applyDamageToHealth(actor.health, op.amount, op.severity || 'L');
        actor.health = dmg.after;
        outcomes.push({ actorId: aid, op: 'dealDamage', amount: Number(op.amount) || 0, severity: op.severity || 'L', health: deepClone(actor.health) });
      }
    }
    bumpRoom(roomSnap);
    return snapshotForUser(roomSnap, user.id, { op: op.op, outcomes });
  },

  queryRange(user, roomId, actorId, cells) {
    const roomSnap = requireRoom(roomId);
    requireMember(roomSnap, user.id);
    const enc = roomSnap.activeEncounter || roomSnap.setupEncounter;
    const maxCells = Math.max(0, Number(cells) || 0);
    if (!enc) return { actorId, cells: maxCells, targets: [] };
    const src = (enc.combatants || []).find((c) => c.actorId === actorId);
    if (!src || src.x == null || src.y == null) return { actorId, cells: maxCells, targets: [] };
    const targets = (enc.combatants || [])
      .filter((c) => c.actorId !== actorId && c.x != null && c.y != null)
      .map((c) => ({ actorId: c.actorId, name: c.name, distanceCells: Math.max(Math.abs(c.x - src.x), Math.abs(c.y - src.y)) }))
      .filter((t) => t.distanceCells <= maxCells);
    return { actorId, cells: maxCells, targets };
  },

  // Admin console endpoints
  adminGetActorSheet(user, roomId, actorId) {
    const s = getMockState();
    const roomSnap = requireRoom(roomId);
    requireMember(roomSnap, user.id);
    const actor = roomSnap.actors.find((a) => a.id === actorId);
    if (!actor) throw err(404, 'NOT_FOUND', 'Actor not found');
    const charEntry = s.characters.find((c) => c.meta.characterId === actor.characterId);
    const data = charEntry?.data || {};
    return {
      actorId: actor.id,
      characterId: actor.characterId || null,
      name: actor.name,
      progression: deepClone(data.progression || { branchPoints: { D: 0, C: 0, B: 0, A: 0, S: 0 }, score: 0, xp: 0 }),
      inventory: deepClone(data.inventory || []),
      equipment: deepClone(data.equipment || []),
    };
  },

  adminSetActorState(user, roomId, body) {
    const roomSnap = requireRoom(roomId);
    requireMember(roomSnap, user.id);
    checkRevision(roomSnap, body?.revision);
    const actor = roomSnap.actors.find((a) => a.id === body?.actorId);
    if (!actor) throw err(404, 'NOT_FOUND', 'Actor not found');
    if (body?.health) actor.health = normalizeHealth({ ...actor.health, ...body.health }, actor.health?.max);
    if (body?.willpower) actor.willpower = { ...actor.willpower, ...body.willpower };
    if (body?.energyPoolId && body?.energyPoolCurrent != null) {
      const pool = (actor.energyPools || []).find((p) => p.id === body.energyPoolId);
      if (pool) pool.current = Math.max(0, Number(body.energyPoolCurrent) || 0);
    }
    bumpRoom(roomSnap);
    return snapshotForUser(roomSnap, user.id, { actorId: actor.id, health: actor.health, willpower: actor.willpower });
  },

  adminUpdateCharacterProgress(user, roomId, body) {
    const s = getMockState();
    const roomSnap = requireRoom(roomId);
    requireMember(roomSnap, user.id);
    checkRevision(roomSnap, body?.revision);
    const actor = roomSnap.actors.find((a) => a.id === body?.actorId);
    if (!actor) throw err(404, 'NOT_FOUND', 'Actor not found');
    const charEntry = s.characters.find((c) => c.meta.characterId === actor.characterId);
    if (charEntry) {
      const prog = charEntry.data.progression || { branchPoints: { D: 0, C: 0, B: 0, A: 0, S: 0 }, score: 0, xp: 0 };
      if (body?.mode === 'set') {
        if (body.score != null) prog.score = Number(body.score) || 0;
        if (body.xp != null) prog.xp = Number(body.xp) || 0;
        if (body.branchPoints) prog.branchPoints = { ...prog.branchPoints, ...body.branchPoints };
      } else {
        if (body.score != null) prog.score = (prog.score || 0) + (Number(body.score) || 0);
        if (body.xp != null) prog.xp = (prog.xp || 0) + (Number(body.xp) || 0);
        if (body.branchPoints) {
          for (const k of ['D', 'C', 'B', 'A', 'S']) {
            if (body.branchPoints[k] != null) {
              prog.branchPoints[k] = (prog.branchPoints[k] || 0) + (Number(body.branchPoints[k]) || 0);
            }
          }
        }
      }
      charEntry.data.progression = prog;
    }
    bumpRoom(roomSnap);
    return snapshotForUser(roomSnap, user.id, { updated: true, actorId: actor.id });
  },

  adminUpdateCharacterItems(user, roomId, body) {
    const s = getMockState();
    const roomSnap = requireRoom(roomId);
    requireMember(roomSnap, user.id);
    checkRevision(roomSnap, body?.revision);
    const actor = roomSnap.actors.find((a) => a.id === body?.actorId);
    if (!actor) throw err(404, 'NOT_FOUND', 'Actor not found');
    const charEntry = s.characters.find((c) => c.meta.characterId === actor.characterId);
    if (charEntry) {
      if (!Array.isArray(charEntry.data.inventory)) charEntry.data.inventory = [];
      if (body?.action === 'remove') {
        charEntry.data.inventory = charEntry.data.inventory.filter(
          (it) => it.id !== body.itemId && it.name !== body.name,
        );
      } else {
        charEntry.data.inventory.push({
          id: body?.itemId || newId(),
          name: body?.name || body?.itemId || '新物品',
          quantity: Math.max(1, Number(body?.quantity) || 1),
          note: String(body?.note || ''),
        });
      }
    }
    bumpRoom(roomSnap);
    return snapshotForUser(roomSnap, user.id, { updated: true, actorId: actor.id });
  },

  // ---------------- Encounters & Combat ----------------
  createEncounter(user, roomId, body) {
    const roomSnap = requireRoom(roomId);
    requireOwner(roomSnap, user.id);
    checkRevision(roomSnap, body?.revision);
    if (roomSnap.activeEncounter || roomSnap.setupEncounter) {
      throw err(409, 'CONFLICT', 'An encounter already exists');
    }
    const map = roomSnap.maps.find((m) => m.id === body?.mapId && m.kind === 'battle');
    if (!map) throw err(400, 'VALIDATION_ERROR', 'A valid battle mapId is required');
    const encounter = {
      id: newId(),
      roomId,
      name: String(body?.name || '新遭遇').trim(),
      phase: 'setup',
      status: 'setup',
      round: 0,
      mapId: map.id,
      map: deepClone(map),
      reward: deepClone(body?.reward || { xp: 0, score: 0, branchPoints: { D: 0, C: 0, B: 0, A: 0, S: 0 }, items: [] }),
      combatants: [],
      turnOrder: [],
      currentCombatantId: null,
      markers: [],
      diceRolls: [],
      createdAt: nowIso(),
      updatedAt: nowIso(),
    };
    roomSnap.setupEncounter = encounter;
    bumpRoom(roomSnap);
    return snapshotForUser(roomSnap, user.id, { encounter: deepClone(encounter) });
  },

  listEncounters(user, roomId) {
    const roomSnap = requireRoom(roomId);
    requireMember(roomSnap, user.id);
    const isOwner = roomSnap.room.ownerUserId === user.id;
    const list = [];
    if (roomSnap.activeEncounter) list.push(deepClone(roomSnap.activeEncounter));
    for (const h of (roomSnap.encounterHistory || [])) list.push(deepClone(h));
    if (!isOwner) {
      for (const e of list) delete e.reward;
    }
    return { encounters: list };
  },

  getEncounter(user, encounterId) {
    const { roomSnap, encounter } = findEncounter(encounterId);
    requireMember(roomSnap, user.id);
    return { encounter: deepClone(encounter) };
  },

  updateEncounter(user, encounterId, body) {
    const { roomSnap, encounter } = findEncounter(encounterId);
    requireOwner(roomSnap, user.id);
    checkRevision(roomSnap, body?.revision);
    if (typeof body?.name === 'string' && body.name.trim()) encounter.name = body.name.trim();
    if (body?.reward) encounter.reward = deepClone(body.reward);
    encounter.updatedAt = nowIso();
    bumpRoom(roomSnap);
    return snapshotForUser(roomSnap, user.id);
  },

  cancelEncounter(user, encounterId, body) {
    const { roomSnap, kind } = findEncounter(encounterId);
    requireOwner(roomSnap, user.id);
    checkRevision(roomSnap, body?.revision);
    if (kind !== 'setup') throw err(400, 'VALIDATION_ERROR', 'Only setup encounter can be cancelled');
    // 清理初始化期间创建的临时怪物 actor
    const tempActorIds = new Set(
      (roomSnap.setupEncounter.combatants || []).filter((c) => c.kind === 'monster').map((c) => c.actorId),
    );
    roomSnap.actors = roomSnap.actors.filter((a) => !tempActorIds.has(a.id));
    roomSnap.setupEncounter = null;
    bumpRoom(roomSnap);
    return snapshotForUser(roomSnap, user.id, { cancelled: true });
  },

  addCombatant(user, encounterId, body) {
    const { roomSnap, encounter } = findEncounter(encounterId);
    requireOwner(roomSnap, user.id);
    checkRevision(roomSnap, body?.revision);
    const actor = roomSnap.actors.find((a) => a.id === body?.actorId);
    if (!actor) throw err(404, 'NOT_FOUND', 'Actor not found');
    if (encounter.combatants.some((c) => c.actorId === actor.id)) {
      throw err(409, 'CONFLICT', 'Actor already in encounter');
    }
    encounter.combatants.push(buildCombatantFromActor(actor, body?.team || 'ally'));
    bumpRoom(roomSnap);
    return snapshotForUser(roomSnap, user.id);
  },

  removeCombatant(user, encounterId, actorId, body) {
    const { roomSnap, encounter } = findEncounter(encounterId);
    requireOwner(roomSnap, user.id);
    checkRevision(roomSnap, body?.revision);
    const removed = encounter.combatants.find((c) => c.actorId === actorId);
    encounter.combatants = encounter.combatants.filter((c) => c.actorId !== actorId);
    if (removed?.kind === 'monster') {
      roomSnap.actors = roomSnap.actors.filter((a) => a.id !== actorId);
    }
    bumpRoom(roomSnap);
    return snapshotForUser(roomSnap, user.id);
  },

  addMonsterToEncounter(user, encounterId, body) {
    const { roomSnap, encounter } = findEncounter(encounterId);
    requireOwner(roomSnap, user.id);
    checkRevision(roomSnap, body?.revision);
    const tpl = roomSnap.monsters.find((m) => m.id === body?.templateId);
    if (!tpl) throw err(404, 'NOT_FOUND', 'Monster preset not found');
    const hpMax = Math.max(1, Number(tpl.maxHealth) || 10);
    const actor = {
      id: newId(),
      roomId: roomSnap.room.id,
      kind: 'monster',
      name: String(body?.name || tpl.name).trim(),
      isNpc: true,
      monsterTemplateId: tpl.id,
      controllerUserId: roomSnap.room.ownerUserId,
      armor: Number(tpl.armor) || 0,
      movementCells: Math.max(1, Number(tpl.movementCells) || 6),
      initiativeBonus: Number(tpl.initiativeBonus) || 0,
      footprint: Array.isArray(tpl.footprint) ? deepClone(tpl.footprint) : [],
      health: normalizeHealth({ max: hpMax, intact: hpMax, b: 0, l: 0, a: 0, temp: 0 }, hpMax),
      willpower: { current: 3, max: 3 },
      energyPools: [],
      blockOptions: { brawl: 1, weaponry: 1 },
      attacks: deepClone(tpl.attacks || []).map((atk) => ({
        kind: 'attack',
        attackType: atk.attackType || 'custom',
        rangeCells: atk.rangeCells || 1,
        damageType: atk.damageType || 'physical',
        severity: atk.severity || 'L',
        actionCost: atk.actionCost || 'standard',
        targetScope: atk.targetScope || 'any',
        ...atk,
      })),
      effects: [],
      passiveFeatures: [],
      createdAt: nowIso(),
      updatedAt: nowIso(),
    };
    roomSnap.actors.push(actor);
    encounter.combatants.push(buildCombatantFromActor(actor, body?.team || 'enemy'));
    bumpRoom(roomSnap);
    return snapshotForUser(roomSnap, user.id, { actor: deepClone(actor) });
  },

  placeCombatant(user, encounterId, actorId, body) {
    const { roomSnap, encounter } = findEncounter(encounterId);
    requireOwner(roomSnap, user.id);
    checkRevision(roomSnap, body?.revision);
    const comb = encounter.combatants.find((c) => c.actorId === actorId);
    if (!comb) throw err(404, 'NOT_FOUND', 'Combatant not found');
    comb.x = Math.max(0, Math.trunc(Number(body?.x) || 0));
    comb.y = Math.max(0, Math.trunc(Number(body?.y) || 0));
    if (body?.z != null && Number.isFinite(Number(body.z))) comb.z = Math.trunc(Number(body.z));
    bumpRoom(roomSnap);
    return snapshotForUser(roomSnap, user.id);
  },

  setCombatantElevation(user, encounterId, actorId, body) {
    const { roomSnap, encounter } = findEncounter(encounterId);
    requireMember(roomSnap, user.id);
    checkRevision(roomSnap, body?.revision);
    const comb = encounter.combatants.find((c) => c.actorId === actorId);
    if (!comb) throw err(404, 'NOT_FOUND', 'Combatant not found');
    const z = Math.trunc(Number(body?.z) || 0);
    comb.z = z;
    bumpRoom(roomSnap);
    return snapshotForUser(roomSnap, user.id, { actorId, z });
  },

  startCombat(user, encounterId, body) {
    const { roomSnap, encounter, kind } = findEncounter(encounterId);
    requireOwner(roomSnap, user.id);
    checkRevision(roomSnap, body?.revision);
    if (kind !== 'setup') throw err(400, 'VALIDATION_ERROR', 'Encounter is not in setup phase');
    if (!encounter.combatants.length) throw err(400, 'VALIDATION_ERROR', 'At least one combatant is required');
    if (encounter.combatants.some((c) => c.x == null || c.y == null)) {
      throw err(400, 'VALIDATION_ERROR', 'All combatants must be placed before starting combat');
    }

    const rolls = [];
    for (const c of encounter.combatants) {
      const actor = roomSnap.actors.find((a) => a.id === c.actorId);
      const bonus = Number(actor?.initiativeBonus) || 0;
      const d10 = randomInt(1, 11);
      c.initiative = d10 + bonus;
      c.actions = defaultActions();
      c.availableActions = computeAvailableActions(c.actions);
      c.blockArmor = 0;
      rolls.push({ combatantId: c.id, actorId: c.actorId, name: c.name, roll: d10, bonus, total: c.initiative });
    }
    encounter.combatants.sort((a, b) => b.initiative - a.initiative);
    encounter.turnOrder = encounter.combatants.map((c, idx) => ({
      combatantId: c.id,
      actorId: c.actorId,
      name: c.name,
      team: c.team,
      initiative: c.initiative,
      order: idx + 1,
    }));
    encounter.round = 1;
    encounter.phase = 'active';
    encounter.status = 'active';
    encounter.currentCombatantId = encounter.combatants[0].id;
    encounter.combatants.forEach((c, i) => { c.isCurrent = i === 0; });

    roomSnap.activeEncounter = encounter;
    roomSnap.setupEncounter = null;
    roomSnap.room.mode = 'combat';
    bumpRoom(roomSnap);
    return snapshotForUser(roomSnap, user.id, { round: 1, rolls, order: deepClone(encounter.turnOrder) });
  },

  moveCombatant(user, encounterId, actorId, body) {
    const { roomSnap, encounter } = findEncounter(encounterId);
    requireMember(roomSnap, user.id);
    checkRevision(roomSnap, body?.revision);
    const comb = encounter.combatants.find((c) => c.actorId === actorId);
    if (!comb) throw err(404, 'NOT_FOUND', 'Combatant not found');
    const nx = Math.max(0, Math.trunc(Number(body?.x) || 0));
    const ny = Math.max(0, Math.trunc(Number(body?.y) || 0));
    const gridScale = Math.max(1, Number(encounter.map?.gridScale) || 1);
    const dist = Math.max(Math.abs(nx - (comb.x ?? 0)), Math.abs(ny - (comb.y ?? 0)));
    const actor = roomSnap.actors.find((a) => a.id === actorId);
    const maxMove = Math.max(1, Number(actor?.movementCells) || 6) * gridScale;
    if (dist > maxMove) throw err(400, 'VALIDATION_ERROR', `Move exceeds movementCells (${maxMove})`);
    const consumed = consumeAction(comb.actions, 'move');
    if (!consumed.ok) throw err(400, 'VALIDATION_ERROR', 'No move action available');
    comb.x = nx;
    comb.y = ny;
    comb.availableActions = computeAvailableActions(comb.actions);
    bumpRoom(roomSnap);
    return snapshotForUser(roomSnap, user.id, {
      actorId,
      to: { x: nx, y: ny },
      distanceCells: dist,
      convertedFrom: consumed.convertedFrom,
    });
  },

  blockCombatant(user, encounterId, actorId, body) {
    const { roomSnap, encounter } = findEncounter(encounterId);
    requireMember(roomSnap, user.id);
    checkRevision(roomSnap, body?.revision);
    const comb = encounter.combatants.find((c) => c.actorId === actorId);
    if (!comb) throw err(404, 'NOT_FOUND', 'Combatant not found');
    const actor = roomSnap.actors.find((a) => a.id === actorId);
    const mode = body?.mode === 'weaponry' ? 'weaponry' : 'brawl';
    const level = Number(actor?.blockOptions?.[mode]) || 1;
    const consumed = consumeAction(comb.actions, 'standard');
    if (!consumed.ok) throw err(400, 'VALIDATION_ERROR', 'No standard action available for block');
    comb.blockArmor = Math.max(comb.blockArmor || 0, level);
    comb.availableActions = computeAvailableActions(comb.actions);
    bumpRoom(roomSnap);
    return snapshotForUser(roomSnap, user.id, {
      actorId,
      mode,
      blockArmor: comb.blockArmor,
      convertedFrom: consumed.convertedFrom,
    });
  },

  nextTurn(user, encounterId, body) {
    const { roomSnap, encounter } = findEncounter(encounterId);
    requireMember(roomSnap, user.id);
    checkRevision(roomSnap, body?.revision);
    const list = encounter.combatants || [];
    if (!list.length) throw err(400, 'VALIDATION_ERROR', 'No combatants');
    const curIdx = list.findIndex((c) => c.id === encounter.currentCombatantId);
    const nextIdx = (curIdx + 1) % list.length;
    if (nextIdx === 0) encounter.round = (encounter.round || 1) + 1;
    const nextComb = list[nextIdx];
    nextComb.actions = defaultActions();
    nextComb.availableActions = computeAvailableActions(nextComb.actions);
    nextComb.blockArmor = 0;
    encounter.currentCombatantId = nextComb.id;
    list.forEach((c, i) => { c.isCurrent = i === nextIdx; });
    bumpRoom(roomSnap);
    return snapshotForUser(roomSnap, user.id, {
      round: encounter.round,
      currentCombatantId: nextComb.id,
      currentActorName: nextComb.name,
    });
  },

  attack(user, encounterId, body) {
    const { roomSnap, encounter } = findEncounter(encounterId);
    requireMember(roomSnap, user.id);
    checkRevision(roomSnap, body?.revision);
    const attackerComb = encounter.combatants.find((c) => c.actorId === body?.actorId);
    const targetComb = encounter.combatants.find((c) => c.actorId === body?.targetActorId);
    const attacker = roomSnap.actors.find((a) => a.id === body?.actorId);
    const defender = roomSnap.actors.find((a) => a.id === body?.targetActorId);
    if (!attackerComb || !targetComb || !attacker || !defender) {
      throw err(404, 'NOT_FOUND', 'Attacker or target not found');
    }
    const atk = (attacker.attacks || []).find((a) => a.id === body?.attackId) || (attacker.attacks || [])[0];
    if (!atk) throw err(400, 'VALIDATION_ERROR', 'Attack profile not found');

    const consumed = consumeAction(attackerComb.actions, atk.actionCost || 'standard');
    if (!consumed.ok) throw err(400, 'VALIDATION_ERROR', 'Action slot unavailable');
    attackerComb.availableActions = computeAvailableActions(attackerComb.actions);

    const dist = Math.max(
      Math.abs((attackerComb.x ?? 0) - (targetComb.x ?? 0)),
      Math.abs((attackerComb.y ?? 0) - (targetComb.y ?? 0)),
    );
    const rangeCells = Math.max(1, Number(atk.rangeCells) || 1);
    const attackDp = Math.max(1, Number(atk.dp) || 6);
    const targetArmor = (Number(defender.armor) || 0) + (Number(targetComb.blockArmor) || 0);
    const finalDp = Math.max(0, attackDp - targetArmor);
    const pool = rollD10Pool(finalDp, 10);
    const hit = pool.successes > 0;
    const extraSuccessApplied = hit ? (Number(atk.extraSuccess) || 0) : 0;
    const totalSuccesses = pool.successes + extraSuccessApplied;
    const damageCap = atk.damageCap == null ? totalSuccesses : Math.max(0, Number(atk.damageCap) || totalSuccesses);
    const rawDamage = hit ? Math.min(totalSuccesses, damageCap) : 0;

    const beforeHealth = normalizeHealth(defender.health);
    const dmgRes = rawDamage > 0
      ? applyDamageToHealth(beforeHealth, rawDamage, atk.severity || 'L')
      : { after: beforeHealth, absorbedByTemp: 0, overflowUnits: 0 };
    defender.health = dmgRes.after;

    bumpRoom(roomSnap);
    return snapshotForUser(roomSnap, user.id, {
      attack: { id: atk.id, name: atk.name, kind: atk.kind || 'attack', severity: atk.severity || 'L' },
      attackerId: attacker.id,
      targetActorId: defender.id,
      hit,
      dice: pool.dice,
      attackDp,
      targetArmor,
      finalDp,
      rolledSuccesses: pool.successes,
      extraSuccessApplied,
      totalSuccesses,
      damageCap,
      rawDamage,
      absorbedByTemp: dmgRes.absorbedByTemp,
      overflowUnits: dmgRes.overflowUnits,
      distanceCells: dist,
      rangeCells,
      beforeHealth,
      afterHealth: dmgRes.after,
      triggeredEffects: [],
      convertedFrom: consumed.convertedFrom,
    });
  },

  endEncounter(user, encounterId, body) {
    const { roomSnap, encounter, kind } = findEncounter(encounterId);
    requireOwner(roomSnap, user.id);
    checkRevision(roomSnap, body?.revision);
    if (kind !== 'active') throw err(400, 'VALIDATION_ERROR', 'Encounter is not active');
    const outcome = body?.outcome || 'victory';
    encounter.phase = 'ended';
    encounter.status = 'ended';
    encounter.outcome = outcome;
    encounter.endedAt = nowIso();

    if (!Array.isArray(roomSnap.encounterHistory)) roomSnap.encounterHistory = [];
    roomSnap.encounterHistory.unshift(deepClone(encounter));

    if (outcome === 'victory' && encounter.reward) {
      roomSnap.rewards.unshift({
        id: newId(),
        roomId: roomSnap.room.id,
        encounterId: encounter.id,
        title: `${encounter.name} · 胜利奖励`,
        status: 'pending',
        reward: deepClone(encounter.reward),
        createdAt: nowIso(),
        updatedAt: nowIso(),
      });
    }

    const tempMonsterIds = new Set(
      (encounter.combatants || []).filter((c) => c.kind === 'monster').map((c) => c.actorId),
    );
    roomSnap.actors = roomSnap.actors.filter((a) => !tempMonsterIds.has(a.id));
    roomSnap.activeEncounter = null;
    roomSnap.room.mode = 'exploration';
    bumpRoom(roomSnap);
    return snapshotForUser(roomSnap, user.id, { outcome, encounterId: encounter.id });
  },

  measureEncounter(user, encounterId, query) {
    const { roomSnap } = findEncounter(encounterId);
    requireMember(roomSnap, user.id);
    const fromX = Number(query.get('fromX')) || 0;
    const fromY = Number(query.get('fromY')) || 0;
    const toX = Number(query.get('toX')) || 0;
    const toY = Number(query.get('toY')) || 0;
    return {
      distanceCells: Math.max(Math.abs(toX - fromX), Math.abs(toY - fromY)),
      metric: 'chebyshev',
      from: { x: fromX, y: fromY },
      to: { x: toX, y: toY },
    };
  },

  rollEncounterDice(user, encounterId, body) {
    const { roomSnap, encounter } = findEncounter(encounterId);
    requireMember(roomSnap, user.id);
    checkRevision(roomSnap, body?.revision);
    const mode = body?.mode === 'ww' ? 'ww' : 'sum';
    const label = String(body?.label || '').trim();
    const count = Math.min(100, Math.max(1, Math.trunc(Number(body?.count) || 1)));
    let result;
    if (mode === 'ww') {
      const explodeOn = Math.min(10, Math.max(5, Math.trunc(Number(body?.explodeOn) || 10)));
      const pool = rollD10Pool(count, explodeOn);
      result = { mode: 'ww', label, count, explodeOn, rolls: pool.dice, successes: pool.successes, explosions: pool.explosions };
    } else {
      const sides = Math.min(1000, Math.max(2, Math.trunc(Number(body?.sides) || 10)));
      const modifier = Math.trunc(Number(body?.modifier) || 0);
      const rolls = Array.from({ length: count }, () => randomInt(1, sides + 1));
      const total = rolls.reduce((a, b) => a + b, 0) + modifier;
      result = { mode: 'sum', label, count, sides, modifier, rolls, total };
    }
    const entry = { id: newId(), result };
    if (!Array.isArray(encounter.diceRolls)) encounter.diceRolls = [];
    encounter.diceRolls.unshift(entry);
    encounter.diceRolls = encounter.diceRolls.slice(0, 50);
    bumpRoom(roomSnap);
    return snapshotForUser(roomSnap, user.id, { roll: entry });
  },

  addEncounterMarker(user, encounterId, body) {
    const { roomSnap, encounter } = findEncounter(encounterId);
    requireMember(roomSnap, user.id);
    checkRevision(roomSnap, body?.revision);
    const marker = {
      id: newId(),
      userId: user.id,
      x: Math.max(0, Math.trunc(Number(body?.x) || 0)),
      y: Math.max(0, Math.trunc(Number(body?.y) || 0)),
      label: String(body?.label || '').trim(),
      color: String(body?.color || '#38bdf8'),
      createdAt: nowIso(),
    };
    if (!Array.isArray(encounter.markers)) encounter.markers = [];
    encounter.markers.push(marker);
    bumpRoom(roomSnap);
    return snapshotForUser(roomSnap, user.id, { marker });
  },

  deleteEncounterMarker(user, encounterId, markerId, body) {
    const { roomSnap, encounter } = findEncounter(encounterId);
    requireMember(roomSnap, user.id);
    checkRevision(roomSnap, body?.revision);
    encounter.markers = (encounter.markers || []).filter((m) => m.id !== markerId);
    bumpRoom(roomSnap);
    return snapshotForUser(roomSnap, user.id, { removed: markerId });
  },

  // ---------------- Rest & Rewards ----------------
  restRoom(user, roomId, body) {
    const roomSnap = requireRoom(roomId);
    requireOwner(roomSnap, user.id);
    checkRevision(roomSnap, body?.revision);
    const kind = body?.kind === 'long' ? 'long' : 'short';
    const minutes = kind === 'long' ? 480 : 60;
    roomSnap.room.clockMinutes = (Number(roomSnap.room.clockMinutes) || 0) + minutes;
    const targetIds = Array.isArray(body?.actorIds) && body.actorIds.length
      ? new Set(body.actorIds)
      : new Set(roomSnap.actors.map((a) => a.id));
    for (const actor of roomSnap.actors) {
      if (!targetIds.has(actor.id)) continue;
      if (kind === 'long') {
        const max = actor.health?.max || 10;
        actor.health = normalizeHealth({ max, intact: max, b: 0, l: 0, a: 0, temp: 0 }, max);
        if (actor.willpower) actor.willpower.current = actor.willpower.max;
        for (const p of (actor.energyPools || [])) p.current = p.max;
      } else {
        const h = normalizeHealth(actor.health);
        h.b = Math.max(0, h.b - 2);
        actor.health = normalizeHealth(h, h.max);
      }
    }
    const restRecord = { id: newId(), kind, minutes, actorIds: [...targetIds], createdAt: nowIso() };
    roomSnap.rests.unshift(restRecord);
    bumpRoom(roomSnap);
    return snapshotForUser(roomSnap, user.id, { rest: restRecord });
  },

  createReward(user, roomId, body) {
    const roomSnap = requireRoom(roomId);
    requireOwner(roomSnap, user.id);
    checkRevision(roomSnap, body?.revision);
    const batch = {
      id: newId(),
      roomId,
      title: String(body?.title || '手动奖励').trim(),
      status: 'pending',
      reward: deepClone(body?.reward || { xp: 0, score: 0, branchPoints: { D: 0, C: 0, B: 0, A: 0, S: 0 }, items: [] }),
      createdAt: nowIso(),
      updatedAt: nowIso(),
    };
    roomSnap.rewards.unshift(batch);
    bumpRoom(roomSnap);
    return snapshotForUser(roomSnap, user.id, { reward: deepClone(batch) });
  },

  updateReward(user, roomId, rewardId, body) {
    const roomSnap = requireRoom(roomId);
    requireOwner(roomSnap, user.id);
    checkRevision(roomSnap, body?.revision);
    const batch = roomSnap.rewards.find((r) => r.id === rewardId);
    if (!batch) throw err(404, 'NOT_FOUND', 'Reward batch not found');
    if (body?.title) batch.title = String(body.title);
    if (body?.reward) batch.reward = deepClone(body.reward);
    batch.updatedAt = nowIso();
    bumpRoom(roomSnap);
    return snapshotForUser(roomSnap, user.id);
  },

  discardReward(user, roomId, rewardId, body) {
    const roomSnap = requireRoom(roomId);
    requireOwner(roomSnap, user.id);
    checkRevision(roomSnap, body?.revision);
    const batch = roomSnap.rewards.find((r) => r.id === rewardId);
    if (!batch) throw err(404, 'NOT_FOUND', 'Reward batch not found');
    batch.status = 'discarded';
    batch.updatedAt = nowIso();
    bumpRoom(roomSnap);
    return snapshotForUser(roomSnap, user.id, { discarded: rewardId });
  },

  settleReward(user, roomId, rewardId, body) {
    const roomSnap = requireRoom(roomId);
    requireOwner(roomSnap, user.id);
    checkRevision(roomSnap, body?.revision);
    const batch = roomSnap.rewards.find((r) => r.id === rewardId);
    if (!batch) throw err(404, 'NOT_FOUND', 'Reward batch not found');
    batch.status = 'settled';
    batch.settledAt = nowIso();
    batch.updatedAt = nowIso();
    bumpRoom(roomSnap);
    return snapshotForUser(roomSnap, user.id, { settled: rewardId, allocations: body?.allocations || [] });
  },
};

export { parseTokenUser };
