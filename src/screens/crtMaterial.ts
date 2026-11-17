import { Color, ShaderMaterial, type Texture } from 'three';

export interface CrtUniforms {
  map: { value: Texture };
  uTime: { value: number };
  uTint: { value: Color };
  uBrightness: { value: number };
  uEmissive: { value: number };
  uPulse: { value: number };
  uOn: { value: number };
  uCurvature: { value: number };
  uLines: { value: number };
  uSeed: { value: number };
}

/**
 * CRT tube shader: barrel-curved sampling, rounded tube mask, scanlines, aperture
 * grille, rolling refresh band, flicker, red pulse and HDR output so bloom picks it up.
 */
export function createCrtMaterial(map: Texture, seed: number): ShaderMaterial & { uniforms: CrtUniforms } {
  const uniforms: CrtUniforms = {
    map: { value: map },
    uTime: { value: 0 },
    uTint: { value: new Color('#43ff8e') },
    uBrightness: { value: 1 },
    uEmissive: { value: 2.2 },
    uPulse: { value: 0 },
    uOn: { value: 1 },
    uCurvature: { value: 0.09 },
    uLines: { value: 240 },
    uSeed: { value: seed },
  };
  return new ShaderMaterial({
    uniforms: uniforms as unknown as ShaderMaterial['uniforms'],
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vViewNormal;
      varying vec3 vViewPos;
      void main() {
        vUv = uv;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vViewPos = mv.xyz;
        vViewNormal = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D map;
      uniform float uTime, uBrightness, uEmissive, uPulse, uOn, uCurvature, uLines, uSeed;
      uniform vec3 uTint;
      varying vec2 vUv;
      varying vec3 vViewNormal;
      varying vec3 vViewPos;

      vec2 barrel(vec2 uv, float k) {
        vec2 c = uv * 2.0 - 1.0;
        c *= 1.0 + k * dot(c, c);
        return c * 0.5 + 0.5;
      }
      // Rounded-rectangle SDF for the visible tube area (uv space, -1..1).
      float roundedMask(vec2 uv) {
        const float r = 0.14;
        vec2 q = abs(uv - 0.5) * 2.0 - (1.0 - r);
        float sd = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
        return 1.0 - smoothstep(-0.03, 0.0, sd);
      }

      void main() {
        vec2 uv = barrel(vUv, uCurvature);
        float mask = roundedMask(uv);

        // Fresnel-ish glass sheen so even dark tubes read as glass.
        vec3 V = normalize(-vViewPos);
        float fres = pow(1.0 - clamp(dot(normalize(vViewNormal), V), 0.0, 1.0), 3.0);
        vec3 glass = vec3(0.010, 0.012, 0.011) + vec3(0.09, 0.06, 0.05) * fres;
        float sheen = smoothstep(0.55, 0.0, distance(vUv, vec2(0.25, 0.82))) * 0.025;
        glass += vec3(1.0, 0.75, 0.55) * sheen;

        vec3 sig = texture2D(map, clamp(uv, 0.0, 1.0)).rgb;

        float t = uTime;
        float pulse = uPulse * (0.5 + 0.5 * sin(t * 4.2));
        // Fade scanlines/grille out as they approach the pixel size, so distant screens don't moiré.
        float lineFw = fwidth(uv.y * uLines);
        float scanAmp = 0.28 * (1.0 - smoothstep(0.25, 0.5, lineFw));
        float scan = 1.0 - scanAmp + scanAmp * sin(uv.y * uLines * 6.28318);
        float grilleFw = fwidth(uv.x * 320.0);
        float grilleAmp = 0.1 * (1.0 - smoothstep(0.25, 0.5, grilleFw));
        float grille = 1.0 - grilleAmp + grilleAmp * sin(uv.x * 320.0 * 6.28318);
        float roll = smoothstep(0.0, 0.06, fract(uv.y * 0.6 - t * 0.11 + uSeed)) * smoothstep(0.12, 0.06, fract(uv.y * 0.6 - t * 0.11 + uSeed));
        float flicker = 0.97 + 0.03 * sin(t * 61.0 + uSeed * 10.0);

        vec3 col = sig;
        col += uTint * (0.035 + 0.22 * pulse);          // phosphor bloom on the dark background
        col *= scan * grille * flicker * (1.0 + 0.08 * roll);
        col *= uBrightness * (1.0 + 0.7 * pulse);
        vec2 c = uv - 0.5;
        col *= 1.0 - dot(c, c) * 1.1;                    // tube edge falloff

        vec3 outCol = glass + col * uEmissive * uOn * mask;
        gl_FragColor = vec4(outCol, 1.0);
        #include <colorspace_fragment>
      }
    `,
    toneMapped: false,
  }) as ShaderMaterial & { uniforms: CrtUniforms };
}
