import { Box3, CanvasTexture, ClampToEdgeWrapping, NoColorSpace, ShaderChunk, Vector2, type Material, type Mesh, type MeshStandardMaterial, type Object3D } from 'three';
import { DAMASK_H, DAMASK_W, damaskMaps } from './damaskTex';

export interface WallBounds {
  wallZ: number;
  leftX: number;
  rightX: number;
  height: number;
}

/**
 * Hung Victorian flocked damask (see damaskTex). The tile is mapped in world metres on each wall plane, so the
 * pattern keeps its real scale whatever the box UVs are, and every 53 cm there is a paper seam. Aging is all
 * world-space so it never repeats with the tile:
 * - each drop came off a slightly different roll: its tone shifts a little and its print sits a few mm off;
 * - butt seams: a fine dirt line, a hairline gap on drops that shrank, and here and there a seam lifting and
 *   curling off the wall (normal tilt, pale edge, a shadow beneath);
 * - patchy fading and yellowing toward the top, flock rubbed thin in places;
 * - soot above the CRT stack, the desk lamp and the picture light; darker corners and ceiling line;
 *   an old tide-marked water stain high up.
 * - contact occlusion: everything standing on or near the back wall (rails, pilasters, panel mouldings, frames,
 *   the CRT stack and shelves) is projected into a soft, depth-scaled occlusion map once the scene is built,
 *   which darkens ambient light (and some direct) on the paper around it, a little heavier below.
 * Flock gets a velvet grazing-angle lift. One material, one fixed program key.
 */
export function damaskWall(mat: MeshStandardMaterial, anisotropy: number, room: WallBounds): void {
  const maps = damaskMaps(anisotropy);
  mat.map = maps.map;
  mat.normalMap = maps.normalMap;
  mat.normalScale = new Vector2(1, 1);
  mat.roughnessMap = maps.roughnessMap;
  mat.roughness = 1;
  mat.metalness = 0;
  const { leftX, rightX, height, wallZ } = room;
  const f = (v: number) => v.toFixed(3);
  const ao = contactOcclusion(room, mat);
  mat.onBeforeRender = (_r, scene) => ao.update(scene);
  mat.userData.contactAo = ao.texture;
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.dmAoMap = { value: ao.texture };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vDmPos;\nvarying vec3 vDmN;')
      .replace('#include <project_vertex>', `#include <project_vertex>
vDmPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
vDmN = normalize(mat3(modelMatrix) * objectNormal);`);
    // Includes are still unresolved here: expand the chunks we patch inside so the line replacements can land.
    for (const k of ['map_fragment', 'roughnessmap_fragment', 'normal_fragment_maps'] as const) {
      sh.fragmentShader = sh.fragmentShader.replace(`#include <${k}>`, ShaderChunk[k]);
    }
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vDmPos;
varying vec3 vDmN;
uniform sampler2D dmAoMap;
#define DM_W ${f(DAMASK_W)}
#define DM_H ${f(DAMASK_H)}
float dmHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float dmNoise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(dmHash(i), dmHash(i + vec2(1, 0)), f.x), mix(dmHash(i + vec2(0, 1)), dmHash(i + vec2(1, 1)), f.x), f.y);
}
// Set while shading the albedo, read by the roughness, metalness, normal and lighting steps.
vec2 dmUv = vec2(0.0);
vec2 dmDx = vec2(0.0);
vec2 dmDy = vec2(0.0);
float dmFlock = 0.0;
float dmRough = 1.0;
float dmLift = 0.0;
float dmGroove = 0.0;
float dmAo = 1.0;
vec4 dmTex(sampler2D t) { return textureGrad(t, dmUv, dmDx, dmDy); }`)
      .replace('vec4 sampledDiffuseColor = texture2D( map, vMapUv );', `vec4 sampledDiffuseColor;
{
  vec3 n = normalize(vDmN);
  // Wall-plane coords in metres, oriented like the box UVs on each face so the normal map's tangent frame agrees.
  vec2 q;
  if (abs(n.y) > 0.5) q = vec2(vDmPos.x, -vDmPos.z * sign(n.y));
  else if (abs(n.z) > 0.5) q = vec2((vDmPos.x - (${f(leftX)})) * sign(n.z), vDmPos.y);
  else q = vec2(-(vDmPos.z - (${f(wallZ)})) * sign(n.x), vDmPos.y);
  float back = step(0.5, abs(n.z));
  // Paper drops: index, position across the drop, signed distance to the nearest seam.
  float drop = floor(q.x / DM_W);
  float fx = q.x / DM_W - drop;
  float dS = (fx < 0.5 ? fx : fx - 1.0) * DM_W;
  float seamDrop = fx < 0.5 ? drop : drop + 1.0; // the drop whose left edge forms this seam
  float hd = dmHash(vec2(drop, 7.31));
  // Each drop hung a few mm off the pattern match.
  vec2 uvq = q / vec2(DM_W, DM_H);
  dmDx = dFdx(uvq);
  dmDy = dFdy(uvq);
  dmUv = uvq + vec2(0.0, (hd - 0.5) * 0.006 / DM_H);
  sampledDiffuseColor = dmTex(map);
  vec4 pk = dmTex(roughnessMap);
  dmFlock = pk.r;
  dmRough = pk.g;

  float y = vDmPos.y;
  // Drop-to-drop batch shade.
  sampledDiffuseColor.rgb *= (0.95 + 0.08 * hd) * mix(vec3(1.0), vec3(1.03, 1.0, 0.95), dmHash(vec2(drop, 2.9)));
  // Flock rubbed thin: velvet wears down to the satin ground.
  float wear = smoothstep(0.6, 0.85, dmNoise(q * 7.0 + 11.0) * 0.55 + dmNoise(q * 23.0 + 5.0) * 0.45);
  float wy = (y - 1.45) / 0.35;
  wear *= 0.45 + 0.55 * exp(-wy * wy);
  sampledDiffuseColor.rgb = mix(sampledDiffuseColor.rgb, sampledDiffuseColor.rgb * vec3(0.5, 0.58, 0.55), dmFlock * wear * 0.5);
  // Fading: patchy, stronger high up; greens drift grey and the paper yellows.
  vec3 c = sampledDiffuseColor.rgb;
  float fade = smoothstep(0.35, 0.85, dmNoise(q * 0.6 + 4.0) * 0.6 + dmNoise(q * 1.9 + 1.0) * 0.4) * 0.6 + 0.35 * smoothstep(1.5, 2.9, y);
  float lum = dot(c, vec3(0.299, 0.587, 0.114));
  c = mix(c, mix(vec3(lum), c, 0.55) * vec3(1.22, 1.16, 1.0), fade * 0.55);
  // Seams: grime in the butt joint and a paste stain either side; some drops shrank and show a hairline of backing.
  float ad = abs(dS);
  dmGroove = -sign(dS) * exp(-pow(ad / 0.0018, 2.0)); // paper edges round down into the butt joint
  c *= 1.0 - 0.5 * exp(-pow(ad / 0.0011, 2.0));
  c *= 1.0 - 0.1 * exp(-ad / 0.015);
  float gap = step(0.4, dmHash(vec2(seamDrop, 1.7))) * (0.6 + 0.4 * dmNoise(vec2(q.y * 6.0, seamDrop)));
  c = mix(c, vec3(0.16, 0.13, 0.085), gap * (1.0 - smoothstep(0.0003, 0.0008, ad)));
  // A few seams lifting and curling off the wall over part of their length.
  float hl = dmHash(vec2(seamDrop, 3.13));
  float yc = 1.25 + 1.4 * dmHash(vec2(seamDrop, 5.7));
  float hLen = 0.1 + 0.22 * dmHash(vec2(seamDrop, 8.2));
  // Two of them are where you can see them: above the big frame, and in the right-hand bay over the shelves.
  float f4 = 1.0 - step(0.5, abs(seamDrop - 4.0));
  float f6 = 1.0 - step(0.5, abs(seamDrop - 6.0));
  hl = max(hl, (f4 + f6) * back);
  yc = mix(mix(yc, 2.42, f4), 2.28, f6);
  hLen = mix(hLen, 0.11, f4 + f6);
  float lw = step(0.5, hl) * smoothstep(0.0, 0.1, hLen - abs(y - yc)) * (0.6 + 0.4 * dmNoise(vec2(y * 9.0, seamDrop)));
  float w = 0.006 + 0.008 * dmHash(vec2(seamDrop, 9.9));
  float p = dS > 0.0 ? max(1.0 - dS / w, 0.0) : 0.0;
  dmLift = lw * p;
  c *= 1.0 + 0.5 * lw * pow(p, 6.0); // the curled edge catches the light, paler where it is clean
  c *= 1.0 - 0.5 * lw * (dS < 0.0 ? exp(dS / 0.0025) : 0.0); // shadow cast under the lifted edge
  // Corners, ceiling line: dust and less light reaching in.
  float dEdge = mix(vDmPos.z - (${f(wallZ)}), min(vDmPos.x - (${f(leftX)}), ${f(rightX)} - vDmPos.x), back);
  float ao = 1.0 - 0.42 * exp(-max(dEdge, 0.0) / 0.22);
  ao *= 1.0 - 0.3 * exp(-max(${f(height)} - y, 0.0) / 0.35);
  // Soot: a warm plume above the CRT stack, the desk lamp, and a scorch over the picture light.
  float sn = 0.75 + 0.5 * dmNoise(q * 2.2 + 4.0);
  vec2 pl = (vDmPos.xy - vec2(0.08, 1.95)) / vec2(0.95, 0.5);
  vec2 ll = (vDmPos.xy - vec2(-1.2, 1.35)) / vec2(0.4, 0.5);
  vec2 pc = (vDmPos.xy - vec2(0.66, 2.36)) / vec2(0.12, 0.09);
  float soot = (exp(-dot(pl, pl)) + 0.8 * exp(-dot(ll, ll)) + 0.7 * exp(-dot(pc, pc))) * back * sn;
  soot += 0.25 * smoothstep(1.7, 3.0, y) * (0.7 + 0.3 * dmNoise(q * 1.3));
  c *= ao * (1.0 - 0.22 * min(soot, 1.5));
  // Contact occlusion from joinery, frames and the CRT stack (back wall only).
  vec2 aoUv = vec2((vDmPos.x - (${f(leftX)})) / ${f(rightX - leftX)}, vDmPos.y / ${f(height)});
  dmAo = mix(1.0, 0.3 + 0.7 * texture2D(dmAoMap, aoUv).r, back);
  c = mix(c, c * vec3(1.08, 0.97, 0.8), min(soot, 1.0) * 0.6);
  // Old water stain under the crown on the right: tide-marked ring, browner inside.
  vec2 ws = (vDmPos.xy - vec2(1.42, 2.82)) / vec2(0.3, 0.24);
  float wr = length(ws) + 0.12 * (dmNoise(q * 9.0) - 0.5) + 0.08 * (dmNoise(q * 3.0 + 7.0) - 0.5);
  float tide = smoothstep(0.82, 0.97, wr) * (1.0 - smoothstep(0.97, 1.03, wr));
  float inner = 1.0 - smoothstep(0.6, 1.0, wr);
  c = mix(c, c * vec3(1.1, 0.92, 0.66), back * (0.35 * inner + 0.6 * tide));
  c *= 1.0 - back * 0.25 * tide;
  sampledDiffuseColor.rgb = c;
}`)
      .replace('vec4 texelRoughness = texture2D( roughnessMap, vRoughnessMapUv );', 'vec4 texelRoughness = vec4(1.0, dmRough, 1.0, 1.0);')
      .replace('vec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;', `vec3 mapN = dmTex( normalMap ).xyz * 2.0 - 1.0;
mapN.x += 0.7 * dmLift + 0.35 * dmGroove; // curl of a lifting seam, rounded edges at the joint`)
      // Velvet: flock pile scatters light back at grazing angles, so the motif gets a soft rim under the lamp.
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
{
  float nv = saturate(dot(normal, geometryViewDir));
  float fuzz = pow(1.0 - nv, 2.5);
  reflectedLight.directDiffuse *= 1.0 + (0.25 + 0.6 * dmFlock) * fuzz;
  reflectedLight.indirectDiffuse *= 1.0 + (0.1 + 0.25 * dmFlock) * fuzz;
  reflectedLight.indirectDiffuse *= dmAo;
  reflectedLight.indirectSpecular *= dmAo;
  reflectedLight.directDiffuse *= mix(1.0, dmAo, 0.55);
}`);
    for (const mark of ['vec4 sampledDiffuseColor;', 'vec4(1.0, dmRough, 1.0, 1.0)', 'dmTex( normalMap )', 'reflectedLight.indirectDiffuse *= dmAo']) {
      if (!sh.fragmentShader.includes(mark)) console.warn(`damaskWall: shader patch missed (${mark})`);
    }
  };
  mat.customProgramCacheKey = () => 'damaskWall';
}

/** Pixels per metre of the contact-occlusion map (2.5 mm). */
const AO_RES = 400;

/**
 * Soft contact occlusion on the back wall, baked from the scene: every opaque mesh standing on or within 12 cm of
 * the wall is drawn as its silhouette box, blurred in proportion to how far it stands out (and how far it hangs
 * off the wall), slightly lower than the object as light mostly comes from above. Rescanned a couple of times
 * after start-up to pick up props that load late.
 */
function contactOcclusion(room: WallBounds, wallMat: Material) {
  const { leftX, rightX, height, wallZ } = room;
  const W = Math.ceil((rightX - leftX) * AO_RES);
  const H = Math.ceil(height * AO_RES);
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, W, H);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = NoColorSpace;
  texture.wrapS = texture.wrapT = ClampToEdgeWrapping;
  const layer = document.createElement('canvas');
  layer.width = W;
  layer.height = H;
  const lctx = layer.getContext('2d')!;
  const box = new Box3();
  const sigmas = [1.5, 3, 6, 12, 24, 48];
  let scans = 0;
  let next = 0;

  const scan = (scene: Object3D) => {
    const buckets: { x: number; y: number; w: number; h: number; a: number }[][] = sigmas.map(() => []);
    scene.traverseVisible((o) => {
      const m = o as Mesh;
      if (!m.isMesh || (m as { isInstancedMesh?: boolean }).isInstancedMesh) return;
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      if (mats.includes(wallMat)) return;
      const mt = mats[0] as MeshStandardMaterial;
      if (!mt || !mt.isMeshStandardMaterial || mt.transparent || mt.alphaTest > 0 || mt.alphaMap || !mt.depthWrite) return;
      if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
      box.copy(m.geometry.boundingBox!).applyMatrix4(m.matrixWorld);
      const gap = box.min.z - wallZ;
      const out = box.max.z - wallZ;
      if (gap > 0.12 || gap < -0.06 || out < 0.003) return;
      const x0 = Math.max(box.min.x, leftX);
      const x1 = Math.min(box.max.x, rightX);
      const y0 = Math.max(box.min.y, 0);
      const y1 = Math.min(box.max.y, height);
      if (x1 - x0 < 0.004 || y1 - y0 < 0.004) return;
      const g = Math.max(gap, 0);
      const extent = out - g;
      // Bulky, irregular things (curtains, plants) make poor box silhouettes: leave those to the AO pass.
      if ((x1 - x0) * (y1 - y0) > 0.6 && extent > 0.06) return;
      const spread = 0.004 + 0.4 * Math.min(extent, 0.15) + 0.8 * g;
      const sigma = spread * AO_RES * 0.6;
      let k = 0;
      for (let i = 1; i < sigmas.length; i++) if (Math.abs(Math.log(sigma / sigmas[i])) < Math.abs(Math.log(sigma / sigmas[k]))) k = i;
      const drop = spread * 0.3;
      buckets[k].push({
        x: (x0 - leftX) * AO_RES,
        y: (height - y1 + drop) * AO_RES,
        w: (x1 - x0) * AO_RES,
        h: (y1 - y0) * AO_RES,
        a: 0.62 * Math.exp(-g / 0.05) * (extent > 0.08 ? 0.55 : 1),
      });
    });
    ctx.filter = 'none';
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, W, H);
    buckets.forEach((items, k) => {
      if (!items.length) return;
      lctx.clearRect(0, 0, W, H);
      for (const it of items) {
        lctx.fillStyle = `rgba(0,0,0,${it.a.toFixed(3)})`;
        lctx.fillRect(it.x, it.y, it.w, it.h);
      }
      ctx.filter = `blur(${sigmas[k]}px)`;
      ctx.drawImage(layer, 0, 0);
    });
    ctx.filter = 'none';
    texture.needsUpdate = true;
  };

  return {
    texture,
    update(scene: Object3D) {
      if (scans >= 3) return;
      const now = performance.now();
      if (now < next) return;
      scan(scene);
      scans++;
      next = now + (scans === 1 ? 3000 : 9000);
    },
  };
}
