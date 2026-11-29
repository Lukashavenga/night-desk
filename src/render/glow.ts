import { AddEquation, CustomBlending, DstColorFactor, OneFactor, ShaderMaterial, SrcAlphaFactor, ZeroFactor, type Color, type Material, type MeshPhysicalMaterial } from 'three';

/**
 * Additive blending that leaves the target's alpha alone. The ambient-occlusion pass draws every
 * transparent mesh into an alpha mask and drops the occlusion wherever that mask is opaque, so a
 * plainly additive haze sheet or beam (alpha 1) wiped the shadows under its whole outline and left
 * its hard edge printed on the wall. Light should only ever add colour.
 */
export function glowBlend<T extends Material>(m: T): T {
  m.transparent = true;
  m.depthWrite = false;
  m.blending = CustomBlending;
  m.blendEquation = AddEquation;
  m.blendSrc = SrcAlphaFactor;
  m.blendDst = OneFactor;
  m.blendSrcAlpha = ZeroFactor;
  m.blendDstAlpha = OneFactor;
  return m;
}

/**
 * Painted light: brightens what is already drawn (dst x (1 + src)) instead of laying a flat tint over
 * it, so wallpaper, grain and gilding keep their texture. Colours well above 1 are expected.
 */
export function lightBlend<T extends Material>(m: T): T {
  glowBlend(m);
  m.premultipliedAlpha = true; // the shader multiplies colour by alpha, as the factor has no slot left for it
  m.blendSrc = DstColorFactor;
  return m;
}

export type GlowShell = ShaderMaterial & { color: Color };

/**
 * A soft gas halo for a closed shell (tube sleeve, sphere): bright where the surface faces the
 * viewer, gone at the silhouette, so the glow has no outline. Animate it through `.color`.
 */
export function glowShell(color: Color, strength: number, power = 2.4): GlowShell {
  const uniforms = { uColor: { value: color }, uStrength: { value: strength }, uPower: { value: power } };
  const m = glowBlend(new ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */ `
      varying vec3 vN; varying vec3 vV;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vN = normalize(normalMatrix * normal);
        vV = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor; uniform float uStrength; uniform float uPower;
      varying vec3 vN; varying vec3 vV;
      void main() {
        float f = pow(max(0.0, dot(normalize(vN), normalize(vV))), uPower);
        gl_FragColor = vec4(uColor, f * uStrength);
      }
    `,
    toneMapped: false,
  }));
  return Object.assign(m, { color });
}

/**
 * Glazing that mirrors the room (image-based light) but not the bare bulbs: a flat sheet of glass
 * turns every point and directional light into a hard white dot hanging on the picture.
 */
export function noGlint<T extends MeshPhysicalMaterial>(m: T): T {
  m.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader
      .replace('vec3 totalSpecular = reflectedLight.directSpecular + reflectedLight.indirectSpecular;', 'vec3 totalSpecular = reflectedLight.indirectSpecular;')
      .replace('( clearcoatSpecularDirect + clearcoatSpecularIndirect ) * material.clearcoat', 'clearcoatSpecularIndirect * material.clearcoat');
  };
  m.customProgramCacheKey = () => 'no-glint';
  return m;
}
