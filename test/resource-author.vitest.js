import { describe, expect, it } from 'vitest';
import {
  buildAddBonusTarget,
  buildCanonicalFilename,
  buildFrontMatterObject,
  compileResourceMarkdown,
  createEmptyCommonParam,
  createEmptyDraft,
  createEmptyFeature,
  createEmptyFeatureRef,
  createEmptyOp,
  draftFromResourceDefinition,
  normalizeTriggerList,
} from '../src/js/resource-author.js';

describe('资源编写器纯逻辑 (resource-author.js)', () => {
  it('能拼装包含多等级、多特性、addBonus/grantAttack/内嵌特性与 Markdown 正文的 YAML+MD', () => {
    const draft = createEmptyDraft('bloodline');
    draft.id = 'bloodline-ember';
    draft.name = '余烬血统';
    draft.essence = '魔幻';
    draft.rank = 'D';
    draft.price = 'D+1000';
    draft.prerequisite = '无';
    draft.summary = '测试血统简介';
    draft.tagsText = '火焰, 近战';
    draft.prose = '# 余烬血统\n\n正文说明。';

    const lvl1 = draft.levels[0];
    lvl1.name = '初燃';
    lvl1.rank = 'D';
    lvl1.price = 'D+1000';

    const f1 = lvl1.features[0];
    f1.id = 'ember-body';
    f1.name = '火躯';
    f1.description = '体表常驻微弱余烬，力量与体格得到增强。';
    const opBonus = createEmptyOp('addBonus');
    opBonus.target = buildAddBonusTarget({ group: 'attrPool', attrId: 'strength', slot: 'inner' });
    opBonus.value = 2;
    f1.ops.push(opBonus);

    const f2 = createEmptyFeature(2, 'lv1-f');
    f2.id = 'ember-slash';
    f2.name = '余烬斩';
    const opAtk = createEmptyOp('grantAttack');
    opAtk.attackId = 'ember-slash-atk';
    opAtk.name = '余烬斩';
    opAtk.damageType = 'fire';
    opAtk.targetScope = 'enemy';
    const nf = createEmptyFeature(1, 'hit');
    nf.hasTrigger = true;
    nf.triggerCondition = 'onHit';
    const opBuff = createEmptyOp('addBuff');
    opBuff.buffId = 'sampleBuff';
    opBuff.stacks = 2;
    opBuff.onTrigger = true;
    nf.ops.push(opBuff);
    opAtk.features.push(nf);
    f2.ops.push(opAtk);
    lvl1.features.push(f2);

    const obj = buildFrontMatterObject(draft);
    expect(obj.id).toBe('bloodline-ember');
    expect(obj.tags).toEqual(['火焰', '近战']);
    expect(obj.levels[0].features).toHaveLength(2);
    expect(obj.levels[0].features[0].description).toBe('体表常驻微弱余烬，力量与体格得到增强。');
    expect(obj.levels[0].features[0].ops[0]).toEqual({
      op: 'addBonus',
      target: 'attribute.strength.poolBonus.inner',
      value: 2,
    });
    expect(obj.levels[0].features[1].ops[0].features[0].ops[0].onTrigger).toBe(true);

    const reparsed = draftFromResourceDefinition(obj);
    expect(reparsed.levels[0].features[0].description).toBe('体表常驻微弱余烬，力量与体格得到增强。');

    const md = compileResourceMarkdown(draft);
    expect(md).toContain('---\nid: bloodline-ember');
    expect(md).toContain('price: D+1000');
    expect(md).toContain('tags: [火焰, 近战]');
    expect(md).toContain('op: grantAttack');
    expect(md).toContain('buffId: sampleBuff');
    expect(md).toContain('# 余烬血统\n\n正文说明。');
  });

  it('能将已有资源定义反解析回可编辑草稿并支持 Buff 类型', () => {
    const buffDraft = draftFromResourceDefinition({
      id: 'sampleSemiPermanentBuff',
      name: '样例半永久状态',
      type: 'buff',
      persistence: 'semi_permanent',
      stackable: true,
      maxStacks: 3,
      note: '测试说明',
      features: [],
      prose: '# 标题',
    });
    expect(buffDraft.type).toBe('buff');
    expect(buffDraft.persistence).toBe('semi_permanent');
    expect(buffDraft.maxStacks).toBe(3);
    const md = compileResourceMarkdown(buffDraft);
    expect(md).toContain('type: buff');
    expect(md).toContain('persistence: semi_permanent');
    expect(md).toContain('features: []');
  });

  it('对纯数字价格等特殊字符串自动加引号以保证 YAML 解析为字符串', () => {
    const draft = createEmptyDraft('item');
    draft.id = 'item-potion';
    draft.name = '药水';
    draft.itemKind = 'consumable';
    draft.price = '500';
    const md = compileResourceMarkdown(draft);
    expect(md).toContain('price: "500"');
  });

  it('严格按 ResourceType-resourceid.md 生成规范文件名并解析后端 triggerList', () => {
    expect(buildCanonicalFilename('bloodline', 'samplebloodline')).toBe('bloodline-samplebloodline.md');
    expect(buildCanonicalFilename('bloodline', 'bloodline-foo')).toBe('bloodline-bloodline-foo.md');
    expect(buildCanonicalFilename('skill', '')).toBe('skill-<id>.md');

    const normalized = normalizeTriggerList({
      triggerList: [{ id: 'onHit', label: '攻击命中时 (onHit)', description: '命中后触发', scopes: ['attack'] }],
    });
    expect(normalized).toHaveLength(1);
    expect(normalized[0].id).toBe('onHit');

    const fallback = normalizeTriggerList({ triggers: ['onAttack', 'onTurnStart'] });
    expect(fallback.map((t) => t.id)).toEqual(['onAttack', 'onTurnStart']);
  });

  it('支持编写 commonFeature 定义及在普通资源中引用通用特性 (ref + params)', () => {
    const cfDraft = createEmptyDraft('commonFeature');
    cfDraft.id = 'grant-spellcasting-level';
    cfDraft.name = '获得施法等级';
    cfDraft.description = '获得 {{rank}} 级施法等级。';
    const p = createEmptyCommonParam(1);
    p.key = 'rank';
    p.label = '施法等级';
    p.kind = 'select';
    p.required = true;
    p.defaultValue = 'D';
    p.optionsText = 'D, C, B, A, S';
    cfDraft.params.push(p);

    const cfObj = buildFrontMatterObject(cfDraft);
    expect(cfObj.type).toBe('commonFeature');
    expect(cfObj.params[0]).toEqual({
      key: 'rank',
      label: '施法等级',
      kind: 'select',
      required: true,
      default: 'D',
      options: ['D', 'C', 'B', 'A', 'S'],
    });

    const bloodline = createEmptyDraft('bloodline');
    bloodline.id = 'test-mage';
    bloodline.name = '测试法师';
    const refFeat = createEmptyFeatureRef(cfObj);
    refFeat.params.rank = 'C';
    bloodline.levels[0].features = [refFeat];

    const blObj = buildFrontMatterObject(bloodline);
    expect(blObj.levels[0].features[0]).toEqual({
      ref: 'grant-spellcasting-level',
      params: { rank: 'C' },
    });

    const reparsed = draftFromResourceDefinition(blObj);
    expect(reparsed.levels[0].features[0].isRef).toBe(true);
    expect(reparsed.levels[0].features[0].ref).toBe('grant-spellcasting-level');
    expect(reparsed.levels[0].features[0].params.rank).toBe('C');
  });
});
