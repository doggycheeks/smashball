// ======================= CHARACTER MATERIALS (v2.21, graphics update 2) =======================
// Owner: the players looked plasticky (one smooth, evenly shiny material everywhere). At rig build time (AthleteRig
// constructor, right after each material is cloned) the athlete's materials become MeshPhysicalMaterial with the values
// below, so skin, cloth, hair, eyes and lips read as different things under the same light. Low quality keeps the plain
// materials. Colours / designs / shoe finishes / hide masks are applied later by setLook and keep working.
// The values are plain PBR numbers (roughness, specular, sheen, clearcoat): they carry over to an Unreal material.
// Skin also gets a small shader patch (charSkinPatch): soft light wrap with a warm falloff at the shadow edge (a cheap
// subsurface look: light seems to soak into the skin instead of stopping hard) and fine roughness variation (no single
// plastic hotspot) plus a faint uneven colour (blotchy warmth + fine grain), so it isn't one flat paint.
// Baked ambient occlusion: tools/bake_ao.py stores how closed-in each vertex is (`_ao`: chin, ears, eyes, collars, cuffs,
// under hair, inside shoes) and charMeshAO darkens that vertex's ambient light (and a little of the sun) by it, on every
// athlete mesh that has the attribute (Medium and up). The skin's hide-mask patch and the top / bottom designs chain the
// same shader patch (material.userData.charPatch / the material's onBeforeCompile; cache key charMatKey).
const FABRIC_SHEEN = /^(Shirt|Shorts|Trim|Headwear|Wristband|Socks|Sleeve|Knee|Dress|Polo)/i;
const CHARMAT = [
  [/^Skin$/, {roughness:0.62, specularIntensity:0.42, sheen:0.18, sheenRoughness:0.6, sheenColor:'#ffd6c4', normalScale:0.5, envMapIntensity:0.55, skin:true}],
  [/^Lips$/, {roughness:0.36, specularIntensity:0.55, clearcoat:0.3, clearcoatRoughness:0.3, sheen:0.2, sheenColor:'#ffc8bc'}],
  [/^Hair$/, {roughness:0.42, specularIntensity:0.75, sheen:0.55, sheenRoughness:0.32, sheenColor:'#b49a80', envMapIntensity:0.6}],
  [/^(EyeIris|EyePupil)$/, {roughness:0.35, clearcoat:1, clearcoatRoughness:0.03}],
  [/^EyeWhite$/, {roughness:0.4, clearcoat:0.8, clearcoatRoughness:0.06}],
  // v2.25 suede / knit shoe uppers
  [/^Shoe\w*_(knit|suede)$/, {roughness:1, sheen:0.7, sheenRoughness:0.6, sheenColor:'#9c9c9c', fabric:true}],
  // smooth synthetic fabrics: less fuzz
  [/_(nylon|poly)$/i, {sheen:0.45, sheenRoughness:0.45, sheenColor:'#8c8c8c', normalScaleMul:1.25, fabric:true}],
  // cotton / knit / fleece / terry / mesh / twill: soft fuzzy edge + a deeper weave
  [FABRIC_SHEEN, {sheen:0.85, sheenRoughness:0.55, sheenColor:'#9c9c9c', normalScaleMul:1.4, fabric:true}]];

const charMatOn = () => typeof S === 'undefined' || S.quality !== 'low';
function charMatSpec(name) { for (const [re, v] of CHARMAT) if (re.test(name)) return v; return null; }
// a cloned glTF material -> its upgraded version (or the same material: Low quality / not in the table)
function charMatUpgrade(m) {
  const v = m && m.isMeshStandardMaterial && !m.isMeshPhysicalMaterial && charMatOn() && charMatSpec(m.name);
  if (!v) return m;
  const p = new THREE.MeshPhysicalMaterial();
  THREE.MeshStandardMaterial.prototype.copy.call(p, m);
  p.defines = {STANDARD:'', PHYSICAL:''};   // (Standard's copy() resets the defines: without PHYSICAL no sheen / clearcoat)
  p.name = m.name; p.userData = Object.assign({}, m.userData);
  for (const k of ['roughness', 'specularIntensity', 'sheen', 'sheenRoughness', 'clearcoat', 'clearcoatRoughness', 'envMapIntensity']) if (v[k] != null) p[k] = v[k];
  if (v.sheenColor) p.sheenColor.set(v.sheenColor);
  if (v.normalScale != null && p.normalMap) p.normalScale.setScalar(v.normalScale);
  if (v.normalScaleMul && p.normalMap) p.normalScale.multiplyScalar(v.normalScaleMul);
  if (v.skin) { p.userData.charSkin = true; charHook(p); }
  return p;
}
// how strongly the baked occlusion darkens each kind of material (the eyes sit deep in their sockets: only a little)
const CHAR_AO = {amount:0.85, direct:0.35, by:[[/^Eye/, 0.35], [/^(Skin|Lips)$/, 0.8], [/^Hair$/, 0.9]]};
// a rig mesh -> its material darkens by the mesh's baked `_ao` (no attribute / Low quality: nothing changes)
function charMeshAO(o) {
  const m = o && o.material;
  if (!m || !m.isMeshStandardMaterial || !o.geometry.attributes._ao || !charMatOn() || m.userData.charAO != null) return;
  const hit = CHAR_AO.by.find(([re]) => re.test(m.name));
  m.userData.charAO = hit ? hit[1] : CHAR_AO.amount;
  charHook(m);
}
// once per material: its onBeforeCompile (and userData.charPatch, which the skin's hide patch calls) adds the skin / AO
// patches the material asked for
function charHook(m) {
  if (m.userData.charHooked) return;
  m.userData.charHooked = true;
  const f = sh => { if (m.userData.charSkin) charSkinPatch(sh); if (m.userData.charAO != null) charAOPatch(sh, m.userData.charAO); };
  m.userData.charPatch = f; m.onBeforeCompile = f; m.customProgramCacheKey = () => charMatKey(m); m.needsUpdate = true;
}
const charMatKey = m => 'char' + (m.userData.charSkin ? 's' : '') + (m.userData.charAO != null ? 'a' : '');
function charAOPatch(sh, amount) {
  sh.uniforms.uCharAO = {value:amount};
  sh.vertexShader = 'attribute float _ao; varying float vCharAO;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vCharAO = _ao;');
  sh.fragmentShader = 'varying float vCharAO; uniform float uCharAO;\n' + sh.fragmentShader.replace('#include <aomap_fragment>', `#include <aomap_fragment>
 { float charAo = 1.0 - clamp(vCharAO, 0.0, 1.0) * uCharAO, charAoD = mix(1.0, charAo, ${CHAR_AO.direct.toFixed(2)});
   reflectedLight.indirectDiffuse *= charAo; reflectedLight.indirectSpecular *= charAo;
   reflectedLight.directDiffuse *= charAoD; reflectedLight.directSpecular *= charAoD; }`);
}
const CHAR_SSS = {wrap:0.5, color:[0.95, 0.42, 0.3], amount:0.55};
function charSkinPatch(sh) {
  sh.uniforms.uSssWrap = {value:CHAR_SSS.wrap}; sh.uniforms.uSssCol = {value:new THREE.Vector3(...CHAR_SSS.color).multiplyScalar(CHAR_SSS.amount)};
  sh.vertexShader = 'varying vec3 vCharP;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vCharP = position;');
  sh.fragmentShader = 'varying vec3 vCharP; uniform float uSssWrap; uniform vec3 uSssCol;\n' +
    'float charHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }\n' +
    'float charNoise(vec3 x) { vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);\n' +
    '  return mix(mix(mix(charHash(i), charHash(i + vec3(1,0,0)), f.x), mix(charHash(i + vec3(0,1,0)), charHash(i + vec3(1,1,0)), f.x), f.y),\n' +
    '             mix(mix(charHash(i + vec3(0,0,1)), charHash(i + vec3(1,0,1)), f.x), mix(charHash(i + vec3(0,1,1)), charHash(i + vec3(1,1,1)), f.x), f.y), f.z); }\n' +
    sh.fragmentShader
      // uneven colour: soft warm blotches (~7 cm) and a fine grain (~2 cm), multiplied so every skin tone keeps its hue
      .replace('#include <color_fragment>', '#include <color_fragment>\n { float cb = smoothstep(0.3, 0.8, charNoise(vCharP * 14.0)), cg = charNoise(vCharP * 47.0 + 7.0);\n' +
        '   diffuseColor.rgb *= mix(vec3(1.0), vec3(1.05, 0.95, 0.93), cb) * (0.95 + 0.08 * cg); }')
      // fine roughness variation (pores / oil): two octaves on the rest-pose position, so it sticks to the skin
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor = clamp(roughnessFactor * (0.8 + 0.28 * charNoise(vCharP * 90.0) + 0.14 * charNoise(vCharP * 23.0)), 0.25, 1.0);')
      // soft wrap of the sun's light round the shadow edge, tinted warm (blood under the skin)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
 #if NUM_DIR_LIGHTS > 0
 { float ndl = dot(normal, directionalLights[0].direction);
   float wrapL = max(0.0, (ndl + uSssWrap) / (1.0 + uSssWrap)) - max(0.0, ndl);
   reflectedLight.directDiffuse += wrapL * directionalLights[0].color * material.diffuseColor * uSssCol; }
 #endif`);
}
