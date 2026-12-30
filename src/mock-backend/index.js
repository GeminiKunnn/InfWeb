/**
 * 纯前端展示模式请求路由分发器：注入到 backend-api.js 的 transport 钩子，
 * 在不发起任何真实网络请求的前提下响应全部 /api/* 调用。
 */
import { ApiError } from '../js/backend-api.js';
import { handlers, parseTokenUser } from './handlers.js';
import { resetMockState } from './store.js';

function dec(seg) {
  return decodeURIComponent(seg || '');
}

function parsePathAndQuery(rawPath) {
  let clean = String(rawPath || '');
  // 剥离可能的 origin 前缀（如 http://127.0.0.1:3000/api/...）
  clean = clean.replace(/^https?:\/\/[^/]+/i, '');
  const qIdx = clean.indexOf('?');
  const pathname = qIdx === -1 ? clean : clean.slice(0, qIdx);
  const query = new URLSearchParams(qIdx === -1 ? '' : clean.slice(qIdx + 1));
  return { pathname, query };
}

export async function mockApiTransport(rawPath, options = {}) {
  const method = String(options.method || 'GET').toUpperCase();
  const body = options.body;
  const headers = options.headers || {};
  const { pathname, query } = parsePathAndQuery(rawPath);
  const user = parseTokenUser(headers);

  let m;

  // Health
  if (method === 'GET' && pathname === '/health') {
    return { ok: true, service: 'infweb-display-mock', version: '0.1.1' };
  }

  // Auth
  if (method === 'POST' && pathname === '/api/auth/login') return handlers.authLogin(body);
  if (method === 'POST' && pathname === '/api/auth/register') return handlers.authRegister(body);

  // Characters
  if (method === 'GET' && pathname === '/api/characters') return handlers.listCharacters(user);
  if (method === 'POST' && pathname === '/api/characters') return handlers.createCharacter(user, body);
  if (method === 'POST' && (m = /^\/api\/characters\/([^/]+)\/purchase$/.exec(pathname))) {
    return handlers.purchaseResource(user, dec(m[1]), body);
  }
  if ((m = /^\/api\/characters\/([^/]+)$/.exec(pathname))) {
    if (method === 'GET') return handlers.getCharacter(user, dec(m[1]));
    if (method === 'PUT') return handlers.putCharacter(user, dec(m[1]), body);
    if (method === 'PATCH') return handlers.patchCharacter(user, dec(m[1]), body);
    if (method === 'DELETE') return handlers.deleteCharacter(user, dec(m[1]));
  }

  // Resources (devTool + public)
  if (method === 'GET' && pathname === '/api/resources/schema') return handlers.getResourceSchema();
  if (method === 'POST' && pathname === '/api/resources/author') return handlers.authorResource(body);
  if (method === 'GET' && (m = /^\/api\/resources\/template\/([^/]+)$/.exec(pathname))) {
    return handlers.getResourceTemplate(dec(m[1]));
  }
  if (method === 'GET' && (m = /^\/api\/resources\/sample\/([^/]+)$/.exec(pathname))) {
    return handlers.getSampleByFilename(dec(m[1]));
  }
  if (method === 'GET' && pathname === '/api/resources/skill-trees') return handlers.listSkillTrees();
  if (method === 'GET' && (m = /^\/api\/resources\/skill-trees\/([^/]+)$/.exec(pathname))) {
    return handlers.getSkillTree(dec(m[1]));
  }
  if (method === 'GET' && pathname === '/api/resources/buffs') return handlers.listBuffs();
  if (method === 'GET' && (m = /^\/api\/resources\/buffs\/([^/]+)$/.exec(pathname))) {
    return handlers.getBuff(dec(m[1]));
  }
  if (method === 'GET' && pathname === '/api/resources/common-features') return handlers.listCommonFeatures();
  if (method === 'GET' && (m = /^\/api\/resources\/common-features\/([^/]+)$/.exec(pathname))) {
    return handlers.getCommonFeature(dec(m[1]));
  }
  if (method === 'GET' && pathname === '/api/resources') return handlers.listResources();
  if (method === 'GET' && (m = /^\/api\/resources\/([^/]+)$/.exec(pathname))) {
    return handlers.getResource(dec(m[1]));
  }

  // Maps
  if (method === 'GET' && (m = /^\/api\/maps\/([^/]+)\/image$/.exec(pathname))) {
    return handlers.getMapImage(user, dec(m[1]));
  }
  if ((m = /^\/api\/maps\/([^/]+)$/.exec(pathname))) {
    if (method === 'PATCH') return handlers.updateMap(user, dec(m[1]), body);
    if (method === 'DELETE') return handlers.deleteMap(user, dec(m[1]), body);
  }

  // Monsters
  if ((m = /^\/api\/monsters\/([^/]+)$/.exec(pathname))) {
    if (method === 'PATCH') return handlers.updateMonster(user, dec(m[1]), body);
    if (method === 'DELETE') return handlers.deleteMonster(user, dec(m[1]), body);
  }

  // Actors
  if (method === 'POST' && (m = /^\/api\/actors\/([^/]+)\/sync$/.exec(pathname))) {
    return handlers.syncActor(user, dec(m[1]), body);
  }
  if (method === 'PATCH' && (m = /^\/api\/actors\/([^/]+)\/state$/.exec(pathname))) {
    return handlers.patchActorState(user, dec(m[1]), body);
  }
  if ((m = /^\/api\/actors\/([^/]+)$/.exec(pathname))) {
    if (method === 'PATCH') return handlers.updateActor(user, dec(m[1]), body);
    if (method === 'DELETE') return handlers.deleteActor(user, dec(m[1]), body);
  }

  // Encounters
  if (method === 'POST' && (m = /^\/api\/encounters\/([^/]+)\/start$/.exec(pathname))) {
    return handlers.startCombat(user, dec(m[1]), body);
  }
  if (method === 'POST' && (m = /^\/api\/encounters\/([^/]+)\/next-turn$/.exec(pathname))) {
    return handlers.nextTurn(user, dec(m[1]), body);
  }
  if (method === 'POST' && (m = /^\/api\/encounters\/([^/]+)\/attacks$/.exec(pathname))) {
    return handlers.attack(user, dec(m[1]), body);
  }
  if (method === 'POST' && (m = /^\/api\/encounters\/([^/]+)\/end$/.exec(pathname))) {
    return handlers.endEncounter(user, dec(m[1]), body);
  }
  if (method === 'POST' && (m = /^\/api\/encounters\/([^/]+)\/monsters$/.exec(pathname))) {
    return handlers.addMonsterToEncounter(user, dec(m[1]), body);
  }
  if (method === 'POST' && (m = /^\/api\/encounters\/([^/]+)\/combatants$/.exec(pathname))) {
    return handlers.addCombatant(user, dec(m[1]), body);
  }
  if (method === 'PUT' && (m = /^\/api\/encounters\/([^/]+)\/combatants\/([^/]+)\/position$/.exec(pathname))) {
    return handlers.placeCombatant(user, dec(m[1]), dec(m[2]), body);
  }
  if (method === 'PATCH' && (m = /^\/api\/encounters\/([^/]+)\/combatants\/([^/]+)\/elevation$/.exec(pathname))) {
    return handlers.setCombatantElevation(user, dec(m[1]), dec(m[2]), body);
  }
  if (method === 'POST' && (m = /^\/api\/encounters\/([^/]+)\/combatants\/([^/]+)\/move$/.exec(pathname))) {
    return handlers.moveCombatant(user, dec(m[1]), dec(m[2]), body);
  }
  if (method === 'POST' && (m = /^\/api\/encounters\/([^/]+)\/combatants\/([^/]+)\/block$/.exec(pathname))) {
    return handlers.blockCombatant(user, dec(m[1]), dec(m[2]), body);
  }
  if (method === 'DELETE' && (m = /^\/api\/encounters\/([^/]+)\/combatants\/([^/]+)$/.exec(pathname))) {
    return handlers.removeCombatant(user, dec(m[1]), dec(m[2]), body);
  }
  if (method === 'GET' && (m = /^\/api\/encounters\/([^/]+)\/tools\/measure$/.exec(pathname))) {
    return handlers.measureEncounter(user, dec(m[1]), query);
  }
  if (method === 'POST' && (m = /^\/api\/encounters\/([^/]+)\/tools\/roll$/.exec(pathname))) {
    return handlers.rollEncounterDice(user, dec(m[1]), body);
  }
  if (method === 'POST' && (m = /^\/api\/encounters\/([^/]+)\/tools\/markers$/.exec(pathname))) {
    return handlers.addEncounterMarker(user, dec(m[1]), body);
  }
  if (method === 'DELETE' && (m = /^\/api\/encounters\/([^/]+)\/tools\/markers\/([^/]+)$/.exec(pathname))) {
    return handlers.deleteEncounterMarker(user, dec(m[1]), dec(m[2]), body);
  }
  if ((m = /^\/api\/encounters\/([^/]+)$/.exec(pathname))) {
    if (method === 'GET') return handlers.getEncounter(user, dec(m[1]));
    if (method === 'PATCH') return handlers.updateEncounter(user, dec(m[1]), body);
    if (method === 'DELETE') return handlers.cancelEncounter(user, dec(m[1]), body);
  }

  // Rooms
  if (method === 'GET' && pathname === '/api/rooms') return handlers.listRooms(user);
  if (method === 'POST' && pathname === '/api/rooms') return handlers.createRoom(user, body);
  if (method === 'POST' && (m = /^\/api\/rooms\/([^/]+)\/join$/.exec(pathname))) {
    return handlers.joinRoom(user, dec(m[1]));
  }
  if (method === 'POST' && (m = /^\/api\/rooms\/([^/]+)\/leave$/.exec(pathname))) {
    return handlers.leaveRoom(user, dec(m[1]), body);
  }
  if (method === 'POST' && (m = /^\/api\/rooms\/([^/]+)\/scene$/.exec(pathname))) {
    return handlers.setScene(user, dec(m[1]), body);
  }
  if (method === 'POST' && (m = /^\/api\/rooms\/([^/]+)\/time\/advance$/.exec(pathname))) {
    return handlers.advanceTime(user, dec(m[1]), body);
  }
  if ((m = /^\/api\/rooms\/([^/]+)\/settings$/.exec(pathname))) {
    if (method === 'GET') return handlers.getSettings(user, dec(m[1]));
    if (method === 'PATCH') return handlers.updateSettings(user, dec(m[1]), body);
  }
  if (method === 'POST' && (m = /^\/api\/rooms\/([^/]+)\/maps$/.exec(pathname))) {
    return handlers.uploadMap(user, dec(m[1]), body);
  }
  if (method === 'POST' && (m = /^\/api\/rooms\/([^/]+)\/monsters$/.exec(pathname))) {
    return handlers.createMonster(user, dec(m[1]), body);
  }
  if (method === 'POST' && (m = /^\/api\/rooms\/([^/]+)\/actors$/.exec(pathname))) {
    return handlers.addCharacterActor(user, dec(m[1]), body);
  }
  if (method === 'GET' && (m = /^\/api\/rooms\/([^/]+)\/actors\/([^/]+)\/range$/.exec(pathname))) {
    return handlers.queryRange(user, dec(m[1]), dec(m[2]), query.get('cells'));
  }
  if (method === 'POST' && (m = /^\/api\/rooms\/([^/]+)\/effects$/.exec(pathname))) {
    return handlers.addEffect(user, dec(m[1]), body);
  }
  if (method === 'DELETE' && (m = /^\/api\/rooms\/([^/]+)\/effects\/([^/]+)$/.exec(pathname))) {
    return handlers.deleteEffect(user, dec(m[1]), dec(m[2]), body);
  }
  if (method === 'POST' && (m = /^\/api\/rooms\/([^/]+)\/ops$/.exec(pathname))) {
    return handlers.executeOp(user, dec(m[1]), body);
  }
  if (method === 'GET' && (m = /^\/api\/rooms\/([^/]+)\/admin\/actors\/([^/]+)\/sheet$/.exec(pathname))) {
    return handlers.adminGetActorSheet(user, dec(m[1]), dec(m[2]));
  }
  if (method === 'POST' && (m = /^\/api\/rooms\/([^/]+)\/admin\/actor-state$/.exec(pathname))) {
    return handlers.adminSetActorState(user, dec(m[1]), body);
  }
  if (method === 'POST' && (m = /^\/api\/rooms\/([^/]+)\/admin\/character-progress$/.exec(pathname))) {
    return handlers.adminUpdateCharacterProgress(user, dec(m[1]), body);
  }
  if (method === 'POST' && (m = /^\/api\/rooms\/([^/]+)\/admin\/character-items$/.exec(pathname))) {
    return handlers.adminUpdateCharacterItems(user, dec(m[1]), body);
  }
  if (method === 'POST' && (m = /^\/api\/rooms\/([^/]+)\/admin\/ops$/.exec(pathname))) {
    return handlers.executeOp(user, dec(m[1]), body);
  }
  if ((m = /^\/api\/rooms\/([^/]+)\/encounters$/.exec(pathname))) {
    if (method === 'POST') return handlers.createEncounter(user, dec(m[1]), body);
    if (method === 'GET') return handlers.listEncounters(user, dec(m[1]));
  }
  if (method === 'POST' && (m = /^\/api\/rooms\/([^/]+)\/rests$/.exec(pathname))) {
    return handlers.restRoom(user, dec(m[1]), body);
  }
  if (method === 'POST' && (m = /^\/api\/rooms\/([^/]+)\/rewards$/.exec(pathname))) {
    return handlers.createReward(user, dec(m[1]), body);
  }
  if (method === 'PATCH' && (m = /^\/api\/rooms\/([^/]+)\/rewards\/([^/]+)$/.exec(pathname))) {
    return handlers.updateReward(user, dec(m[1]), dec(m[2]), body);
  }
  if (method === 'POST' && (m = /^\/api\/rooms\/([^/]+)\/rewards\/([^/]+)\/discard$/.exec(pathname))) {
    return handlers.discardReward(user, dec(m[1]), dec(m[2]), body);
  }
  if (method === 'POST' && (m = /^\/api\/rooms\/([^/]+)\/rewards\/([^/]+)\/settle$/.exec(pathname))) {
    return handlers.settleReward(user, dec(m[1]), dec(m[2]), body);
  }
  if ((m = /^\/api\/rooms\/([^/]+)$/.exec(pathname))) {
    if (method === 'GET') return handlers.getRoom(user, dec(m[1]));
    if (method === 'PATCH') return handlers.updateRoom(user, dec(m[1]), body);
    if (method === 'DELETE') return handlers.deleteRoom(user, dec(m[1]), body);
  }

  throw new ApiError(`Route ${method} ${pathname} not found`, { status: 404, code: 'NOT_FOUND' });
}

export { resetMockState };
