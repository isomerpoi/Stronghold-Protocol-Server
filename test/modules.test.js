import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const data = new URL('../data/', import.meta.url);
const read = name => JSON.parse(readFileSync(new URL(name + '.json', data)));
const versions = readdirSync(new URL('versions/', data), { withFileTypes: true })
  .filter(d => d.isDirectory()).map(d => 'versions/' + d.name + '/');

for (const dir of ['', ...versions]) test('module selection ' + (dir || 'second season, later half'), async () => {
  const engine = dir.includes('act3autochess') ? '../guicheng-engine/' : '../';
  const { checkLoadout, loadoutOptions } = await import(engine + 'shared/protocol.js');
  const { resolveRecordLoadout, loadoutRecord } = await import(engine + 'shared/loadoutRecord.js');
  const { atPotential } = await import(engine + 'shared/potential.js');
  const { composeUnitRecord } = await import(engine + 'shared/standIn.js');
  const chess = read(dir + 'chess'), backups = read(dir + 'backups');
  const found = new Set();
  for (const gold of Object.values(chess)) {
    if (!gold.isGolden || !gold.modules?.length) continue;
    const base = chess[gold.baseId];
    const choices = loadoutOptions(base, gold);
    assert.equal(new Set(choices.modules).size, choices.modules.length);
    for (const m of gold.modules) {
      const moduleId = m.uniEquipId;
      found.add(moduleId);
      if (!['uniequip_003_thorn2', 'uniequip_003_lemuen', 'uniequip_002_svash2',
            'uniequip_004_mlyss', 'uniequip_003_skadi2', 'uniequip_003_halo2'].includes(moduleId)) continue;
      const result = checkLoadout({ [gold.baseId]: { module: moduleId } }, k => chess[k]);
      assert.ok(result.ok, moduleId + ' ' + result.detail);
      assert.equal(result.loadout[gold.baseId]?.module ?? choices.defaultModule, moduleId);
      for (let potential = 1; potential <= 6; potential++) {
        const selected = loadoutRecord(gold, resolveRecordLoadout(gold, { moduleId, potential }));
        assert.equal(selected.module.id, moduleId);
        assert.equal(selected.module.level, gold.status.equipLevel);
        assert.ok(Number.isFinite(selected.stats.atk));
      }
    }
  }
  if (dir.includes('act3autochess') || !dir || dir.includes('act2autochess')) {
    assert.ok(found.has('uniequip_003_lemuen'));
    assert.ok(found.has('uniequip_003_thorn2'));
  }
  for (const unit of Object.values(backups.units)) {
    for (const form of Object.values(unit.forms)) {
      for (const m of form.modules || []) {
        if (!['uniequip_002_dminon', 'uniequip_003_thorn2', 'uniequip_003_lemuen'].includes(m.uniEquipId)) continue;
        for (let potential = 1; potential <= 6; potential++) {
          const rec = composeUnitRecord({ isGolden: true, status: form.status }, unit, atPotential(form, potential),
            { skillIndex: form.skills[0].index, moduleId: m.uniEquipId });
          assert.equal(rec.module.name, m.name);
          assert.equal(rec.module.active, true);
          assert.equal(rec.module.level, form.status.equipLevel);
        }
      }
    }
  }
});
