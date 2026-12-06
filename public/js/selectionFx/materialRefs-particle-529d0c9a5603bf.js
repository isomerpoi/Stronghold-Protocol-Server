const missing = {"amoris_skill_02_buff_01":[[3,"vvana_s2_flow05","_MainTex","flow_03-2934f4b6"]],"dolris_skill_02_buff_02":[[3,"ring02","_MainTex","flow_02_ab_02_sale_10-023c3350"]],"makoto_skill_01_hit_01":[[8,"amiya2_sale#16_ray_02","_DissolveTex","mask_28-23ef0aa8"]],"makoto_skill_02_hit_01":[[13,"amiya2_sale#16_ray_02","_DissolveTex","mask_28-23ef0aa8"]],"makoto_skill_02_hit_01_finish":[[13,"amiya2_sale#16_ray_02","_DissolveTex","mask_28-23ef0aa8"]],"makoto_skill_03_p1_buff_01_l":[[7,"star_02_add_ZT","_MainTex","star_02-f8287a1c"]],"makoto_skill_03_p1_buff_01_l_p3r#1":[[10,"star_02_add_ZT","_MainTex","star_02-f8287a1c"]],"makoto_skill_03_p1_buff_01_r":[[7,"star_02_add_ZT","_MainTex","star_02-f8287a1c"]],"makoto_skill_03_p1_buff_01_r_p3r#1":[[11,"star_02_add_ZT","_MainTex","star_02-f8287a1c"]],"makoto_skill_03_p1_hit_01":[[14,"amiya2_sale#16_ray_02","_DissolveTex","mask_28-23ef0aa8"]],"makoto_skill_03_p1_hit_02":[[14,"amiya2_sale#16_ray_02","_DissolveTex","mask_28-23ef0aa8"],[12,"chen_sale#10_trail_03_add","_DissolveTex","sleach_03_sale_10-722813dc"],[12,"chen_sale#10_trail_03_add","_MainTex","chen_sale_10_jiantou_01-6eb4700f"]]};
let textureRequest;
async function optionalTextures() {
  try {
    const response = await fetch('/data/local-recovered-textures.json');
    return response.ok ? (await response.json()).images || {} : {};
  } catch {
    return {};
  }
}
export const recoveredTextureInfo = {"chen_sale_10_jiantou_01-6eb4700f":{"wrapU":"repeat","wrapV":"repeat","filter":"bilinear","aniso":0,"mips":1,"srgb":true},"flow_02_ab_02_sale_10-023c3350":{"wrapU":"repeat","wrapV":"repeat","filter":"bilinear","aniso":0,"mips":1,"srgb":true},"sleach_03_sale_10-722813dc":{"wrapU":"repeat","wrapV":"repeat","filter":"bilinear","aniso":0,"mips":1,"srgb":true}};
export async function registerRecoveredTextures(lib) {
  const images = await (textureRequest ??= optionalTextures());
  if (!Object.keys(images).length) return;
  lib.groups ??= {};
  lib.groups['fx/tex'] ??= {};
  // The packed-image decoder uses the embedded bytes, with a real image URL for its fallback.
  lib.selectedPreview ||= {};
  Object.assign(lib.selectedPreview, images);
  const group = lib.groups['fx/tex'];
  for (const [key, data] of Object.entries(images)) {
    group[key] = {
      path: 'data:image/webp;base64,' + data.full,
      half: data.half ? 'data:image/webp;base64,' + data.half : null,
    };
  }
}

export function repairMaterialReferences(key, desc) {
  const rows = missing[key];
  if (!desc || !rows) return desc;
  const textures = new Set(desc.textures);
  for (const [index, name, property, texture] of rows) {
    const source = desc.materials[index];
    const slot = source?.textures?.[property];
    if (source?.name !== name || !slot || slot.tex) continue;
    slot.tex = texture;
    textures.add(texture);
    delete slot.default;
  }
  desc.textures = [...textures];
  return desc;
}
