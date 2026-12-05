// Missing ability parameters recovered from the user-provided native enemy_database.
// Current version and wave overrides keep precedence.
const NATIVE = {
  "enemy_1226_dklord": {
    "bb": {
      "deathrattle.delay": 1.0,
      "aura.atk": 0.15000000596046448,
      "aura.max_valid_stack_cnt": 6.0
    },
    "bbStr": {
      "deathrattle.enemy_key": "enemy_1221_dzomg"
    }
  },
  "enemy_1226_dklord_2": {
    "bb": {
      "deathrattle.delay": 1.0,
      "aura.atk": 0.25,
      "aura.max_valid_stack_cnt": 6.0
    },
    "bbStr": {
      "deathrattle.enemy_key": "enemy_1221_dzomg_2"
    }
  },
  "enemy_1362_dfat": {
    "bbStr": {
      "Attack.enemy_key": "enemy_1221_dzomg"
    },
    "skills": [
      {
        "prefabKey": "StunAttack",
        "priority": 0,
        "cooldown": 0.0,
        "initCooldown": 0.0,
        "spCost": 3,
        "blackboard": [
          {
            "key": "stun",
            "value": 4.0,
            "valueStr": null
          }
        ]
      }
    ]
  },
  "enemy_1362_dfat_2": {
    "bbStr": {
      "Attack.enemy_key": "enemy_1221_dzomg_2"
    },
    "skills": [
      {
        "prefabKey": "StunAttack",
        "priority": 0,
        "cooldown": 0.0,
        "initCooldown": 0.0,
        "spCost": 3,
        "blackboard": [
          {
            "key": "stun",
            "value": 4.0,
            "valueStr": null
          }
        ]
      }
    ]
  },
  "enemy_1409_bdguad_2": {
    "bb": {
      "DmgResist.damage_resistance": 0.4000000059604645
    }
  },
  "enemy_10040_cnvbln": {
    "bb": {
      "heal.hp_ratio": 0.029999999329447746
    }
  },
  "enemy_10163_mnctur_2": {
    "bb": {
      "CollideChar.atk_scale_collide": 2.0
    },
    "skills": [
      {
        "prefabKey": "rush",
        "priority": 0,
        "cooldown": 10.0,
        "initCooldown": 5.0,
        "spCost": 0,
        "blackboard": []
      },
      {
        "prefabKey": "rushEndNormal",
        "priority": 0,
        "cooldown": 1.0,
        "initCooldown": 0.0,
        "spCost": 0,
        "blackboard": []
      },
      {
        "prefabKey": "rushEndAdvance",
        "priority": 0,
        "cooldown": 1.0,
        "initCooldown": 0.0,
        "spCost": 0,
        "blackboard": [
          {
            "key": "stun",
            "value": 15.0,
            "valueStr": null
          },
          {
            "key": "cooldown",
            "value": 5.0,
            "valueStr": null
          },
          {
            "key": "atk_scale_pure",
            "value": 10.0,
            "valueStr": null
          }
        ]
      }
    ]
  }
};

export function completeAbilities(ab) {
  const native = NATIVE[ab.key];
  if (!native) return;
  ab.t = { ...native.bb, ...ab.t };
  ab.tS = { ...native.bbStr, ...ab.tS };
  for (const [index, raw] of (native.skills || []).entries()) {
    if (ab.sk[raw.prefabKey]) continue;
    const bb = {}, bs = {};
    for (const entry of raw.blackboard || []) {
      if (entry.valueStr) bs[entry.key] = entry.valueStr;
      else bb[entry.key] = entry.value;
    }
    ab.sk[raw.prefabKey] = { cd: raw.cooldown || 0, icd: raw.initCooldown || 0,
      sp: raw.spCost || 0, pr: raw.priority || 0, bb, bs, slot: index };
  }
}
