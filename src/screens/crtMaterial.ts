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
  /** 0 = crisp info tube, 1 = heavy broadcast scanlines + rolling hum bar. */
  uScanStrength: { value: number };
  /** On-screen height of the tube in pixels (set per frame), sizes the heavy scanlines. */
  uScanPx: { value: number };
}

/**
 * CRT tube shader:
 * - barrel-curved sampling inside a rounded tube mask
 * - Gaussian electron-beam scanlines whose width grows with brightness
 * - aperture-grille RGB mask (fades out when sub-pixel to avoid moiré)
 * - halation/bloom from blurred mips, slight R/B convergence error
 * - black-level glow, grain, flicker, rolling refresh band, power-on collapse
 * - optional heavy "old TV" scanlines (uScanStrength) sized to the tube's on-screen height so
 *   they stay visible from across the room, with a slow rolling hum bar
 * - soft highlight shoulder so bright pages glow instead of blowing out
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
    uScanStrength: { value: 0 },
    uScanPx: { value: 400 },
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
      uniform float uArtMix, uGlitch, uScanStrength, uScanPx;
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
      // One coarse broadcast scanline profile: bright beam, near-black gap, wider when brighter.
      float coarseLine(float y, float lum) {
        float f = fract(y) - 0.5;
        float w = mix(0.17, 0.3, clamp(lum * 1.4, 0.0, 1.0));
        float b = exp(-f * f / (2.0 * w * w));
        float aa = 1.0 - smoothstep(0.3, 0.55, fwidth(y));
        return mix(1.0, mix(0.06, 1.0, b) * 1.55, aa);
      }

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

        // Heavy scanlines: ~4.6px per line at the current view, snapped to octaves of 48 lines and
        // crossfaded, so the lines stay locked to the picture while the camera zooms.
        if (uScanStrength > 0.0) {
          float target = max(uScanPx / 4.6, 40.0); // ~4.6px lines: coarse enough not to crawl/moire under camera drift
          float oct = log2(target / 48.0);
          float o0 = floor(oct);
          float n0 = 48.0 * exp2(o0);
          float cb = mix(coarseLine(suv.y * n0, lum), coarseLine(suv.y * n0 * 2.0, lum), smoothstep(0.25, 0.85, oct - o0));
          beam = mix(beam, cb, uScanStrength);
        }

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
        // Slow, gentle mains breathing (a 59 Hz term aliased against 60 fps into visible pulsing).
        float flicker = 0.988 + 0.012 * sin(t * 1.3 + uSeed * 9.0);
        float grain = (hash(vUv * uTexSize + fract(t * 7.0) * 91.0) - 0.5) * 0.05;

        // Rolling hum bar: a broad soft dark band crawling up the picture (heavy-scan tubes only).
        float hum = sin((suv.y * 0.9 + t * 0.11 + uSeed) * 6.2832);
        float humBar = 1.0 - uScanStrength * 0.22 * smoothstep(0.2, 1.0, hum);

        vec3 col = sig * beam * grille * humBar;
        col += halo * 0.32;
        col += uTint * (0.028 + 0.11 * pulse);             // lit phosphor black level
        col *= flicker * (1.0 + (0.06 + 0.12 * uScanStrength) * rollBand) * uBrightness * (1.0 + 0.6 * pulse);
        // Phosphors are saturated: push colour away from grey (reds stay red, not maroon).
        float cl = dot(col, vec3(0.299, 0.587, 0.114));
        col = max(mix(vec3(cl), col, 1.3), 0.0);
        // Soft shoulder: highlights roll off so white text glows rather than clipping.
        col = col / (1.0 + col * 0.3);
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
