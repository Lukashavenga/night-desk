import { Color, DataTexture, ShaderMaterial, Vector2, Vector4, type Texture } from 'three';

const BLACK = new DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
BLACK.needsUpdate = true;

export interface CrtUniforms {
  map: { value: Texture };
  uTexSize: { value: Vector2 };
  uTime: { value: number };
  uTint: { value: Color };
  uBrightness: { value: number };
  uEmissive: { value: number };
  uPulse: { value: number };
  uOn: { value: number };
  uPowerT: { value: number };
  uCurvature: { value: number };
  uSeed: { value: number };
  uHover: { value: number };
  uArt: { value: Texture };
  uArtMix: { value: number };
  uArtXform: { value: Vector4 };
  uGlitch: { value: number };
}

/**
 * CRT tube shader:
 * - barrel-curved sampling inside a rounded tube mask
 * - Gaussian electron-beam scanlines whose width grows with brightness
 * - aperture-grille RGB mask (fades out when sub-pixel to avoid moiré)
 * - halation/bloom from blurred mips, slight R/B convergence error
 * - black-level glow, grain, flicker, rolling refresh band, power-on collapse
 * Output is HDR so the post bloom picks it up.
 */
export function createCrtMaterial(map: Texture, seed: number, texSize: Vector2, art?: Texture, artXform?: Vector4): ShaderMaterial & { uniforms: CrtUniforms } {
  const uniforms: CrtUniforms = {
    map: { value: map },
    uTexSize: { value: texSize },
    uTime: { value: 0 },
    uTint: { value: new Color('#43ff8e') },
    uBrightness: { value: 1 },
    uEmissive: { value: 2.2 },
    uPulse: { value: 0 },
    uOn: { value: 1 },
    uPowerT: { value: 10 },
    uCurvature: { value: 0.045 },
    uSeed: { value: seed },
    uHover: { value: 0 },
    uArt: { value: art ?? BLACK },
    uArtMix: { value: art ? 1 : 0 },
    uArtXform: { value: artXform ?? new Vector4(1, 1, 0, 0) },
    uGlitch: { value: 0 },
  };
  return new ShaderMaterial({
    uniforms: uniforms as unknown as ShaderMaterial['uniforms'],
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D map;
      uniform sampler2D uArt;
      uniform float uArtMix, uGlitch;
      uniform vec4 uArtXform;
      uniform vec2 uTexSize;
      uniform float uTime, uBrightness, uEmissive, uPulse, uOn, uPowerT, uCurvature, uSeed, uHover;
      uniform vec3 uTint;
      varying vec2 vUv;

      vec2 barrel(vec2 uv, float k) {
        vec2 c = uv * 2.0 - 1.0;
        // Normalised so the middle of each edge maps to the picture edge; only the corners crop.
        c *= (1.0 + k * dot(c, c)) / (1.0 + k);
        return c * 0.5 + 0.5;
      }
      float roundedMask(vec2 uv) {
        const float r = 0.1;
        vec2 q = abs(uv - 0.5) * 2.0 - (1.0 - r);
        float sd = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
        float aa = fwidth(sd) * 1.5 + 0.004;
        return 1.0 - smoothstep(-aa, aa, sd);
      }
      float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }

      void main() {
        vec2 uv = barrel(vUv, uCurvature);

        // Power-on: the picture expands from a bright horizontal line.
        float p = clamp(uPowerT / 0.55, 0.0, 1.0);
        float squeeze = mix(0.004, 1.0, 1.0 - pow(1.0 - p, 3.0));
        vec2 puv = vec2(0.5 + (uv.x - 0.5) / mix(0.35, 1.0, smoothstep(0.0, 0.25, p)), 0.5 + (uv.y - 0.5) / squeeze);
        float powerFlash = (1.0 - p) * 3.0;
        float inPic = step(0.0, puv.y) * step(puv.y, 1.0) * step(0.0, puv.x) * step(puv.x, 1.0);

        float mask = roundedMask(uv);
        vec2 px = 1.0 / uTexSize;

        // Tiny horizontal jitter, rare and subtle.
        float jitter = step(0.997, hash(vec2(floor(uTime * 20.0), uSeed))) * (hash(vec2(uTime, puv.y)) - 0.5) * px.x * 6.0;
        vec2 suv = clamp(puv + vec2(jitter, 0.0), 0.0, 1.0);

        // VHS tracking tears: random horizontal bands shift sideways while glitching.
        float gband = floor(suv.y * 30.0);
        float gseed = floor(uTime * 24.0);
        float tear = step(0.5, hash(vec2(gband, gseed))) * (hash(vec2(gband + 3.1, gseed)) - 0.5) * 0.1 * uGlitch;
        suv.x = clamp(suv.x + tear, 0.0, 1.0);

        // Convergence error: red and blue guns slightly misaligned toward the edges.
        float conv = 0.6 + 1.2 * length(uv - 0.5);
        float split = conv + uGlitch * 7.0;
        vec3 sig;
        sig.r = texture2D(map, suv + vec2(px.x * split, 0.0)).r;
        sig.g = texture2D(map, suv).g;
        sig.b = texture2D(map, suv - vec2(px.x * split, px.y * 0.3)).b;

        // Halation: light scattering in the glass, from blurred mips.
        vec3 halo = texture2D(map, suv, 3.0).rgb * 0.55 + texture2D(map, suv, 5.5).rgb * 0.65;

        // Artwork channel: panned/zoomed by the CPU, sampled with colour fringing; the canvas
        // (on-screen display) is added on top.
        if (uArtMix > 0.0) {
          vec2 auv = suv * uArtXform.xy + uArtXform.zw;
          float apx = 0.0012 * split;
          vec3 art;
          art.r = texture2D(uArt, auv + vec2(apx, 0.0)).r;
          art.g = texture2D(uArt, auv).g;
          art.b = texture2D(uArt, auv - vec2(apx, 0.0)).b;
          // Old broadcast look: a touch desaturated, lifted blacks, rolled-off highlights.
          float al = dot(art, vec3(0.3, 0.59, 0.11));
          art = mix(art, vec3(al), 0.12);
          art = art * 0.92 + 0.012;
          sig = art + sig;
          halo += texture2D(uArt, auv, 4.0).rgb * 0.5;
          // Channel-flip static
          float stat = hash(floor(vUv * uTexSize * 0.5) + floor(uTime * 30.0));
          sig = mix(sig, vec3(stat), smoothstep(0.6, 1.0, uGlitch) * 0.85);
        }

        // Electron beam scanlines: one beam per 2 texel rows, wider where brighter.
        float lines = uTexSize.y * 0.5;
        float ly = suv.y * lines;
        float f = fract(ly) - 0.5;
        float lum = dot(sig, vec3(0.3, 0.59, 0.11));
        float w = mix(0.22, 0.42, clamp(lum * 1.6, 0.0, 1.0));
        float beam = exp(-f * f / (2.0 * w * w)) * 1.35;
        float lineAA = 1.0 - smoothstep(0.3, 0.6, fwidth(ly));
        beam = mix(1.0, beam, lineAA * 0.9);

        // Aperture grille: RGB phosphor stripes, one triad per texel column.
        float gx = suv.x * uTexSize.x * 3.0;
        float stripe = mod(floor(gx), 3.0);
        vec3 grille = vec3(stripe == 0.0, stripe == 1.0, stripe == 2.0) * 1.6 + 0.45;
        float grilleAA = 1.0 - smoothstep(0.35, 0.7, fwidth(gx));
        grille = mix(vec3(1.0), grille, grilleAA * 0.55);

        float t = uTime;
        float pulse = uPulse * (0.5 + 0.5 * sin(t * 4.2));
        float roll = fract(suv.y * 0.5 - t * 0.09 + uSeed);
        float rollBand = smoothstep(0.0, 0.04, roll) * smoothstep(0.1, 0.04, roll);
        float flicker = 0.975 + 0.025 * sin(t * 59.0 + uSeed * 9.0);
        float grain = (hash(vUv * uTexSize + fract(t * 7.0) * 91.0) - 0.5) * 0.05;

        vec3 col = sig * beam * grille;
        col += halo * 0.32;
        col += uTint * (0.028 + 0.11 * pulse);             // lit phosphor black level
        col *= flicker * (1.0 + 0.06 * rollBand) * uBrightness * (1.0 + 0.6 * pulse);
        col += grain * uTint * 0.6;
        vec2 c = uv - 0.5;
        col *= 1.0 - dot(c, c) * 1.25;                    // tube edge falloff
        col = col * inPic + vec3(0.9, 0.95, 1.0) * powerFlash * (1.0 - smoothstep(0.0, 0.02, abs(uv.y - 0.5))) * (1.0 - p);

        // Unlit glass: very dark grey-green, slightly lighter at the curved rim.
        vec3 glass = vec3(0.008, 0.010, 0.009) * (1.0 + dot(c, c) * 2.0);
        col *= 1.0 + 0.3 * uHover;
        vec3 outCol = glass + col * uEmissive * uOn * mask;
        gl_FragColor = vec4(outCol, 1.0);
        #include <colorspace_fragment>
      }
    `,
    toneMapped: false,
  }) as ShaderMaterial & { uniforms: CrtUniforms };
}
