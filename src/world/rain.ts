import { AdditiveBlending, BufferAttribute, Mesh, PlaneGeometry, ShaderMaterial, type BufferGeometry } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { SKY_GLSL, skyUniforms } from './skyShader';

/**
 * Falling rain outside the window: a few depth-sorted vertical sheets of animated streaks,
 * finer with distance, lit by the sky, the street lamps and the windows. Invisible (and skipped)
 * when it is dry.
 */
export function buildRain(): { mesh: Mesh; update(rain: number): void } {
  const layers = [
    { z: -5, density: 7 },
    { z: -10, density: 4.2 },
    { z: -18, density: 2.6 },
    { z: -30, density: 1.6 },
    { z: -48, density: 1.0 },
  ];
  const parts: BufferGeometry[] = layers.map((l, i) => {
    const g = new PlaneGeometry(70 + -l.z * 1.6, 34, 1, 1);
    g.translate(-18, 9, l.z);
    const n = g.attributes.position.count;
    g.setAttribute('aLayer', new BufferAttribute(new Float32Array(n * 2).map((_, k) => (k % 2 ? l.density : i)), 2));
    return g;
  });
  const geo = mergeGeometries(parts, false)!;
  parts.forEach((p) => p.dispose());
  const mat = new ShaderMaterial({
    uniforms: { ...skyUniforms },
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    vertexShader: /* glsl */ `
      attribute vec2 aLayer;
      varying vec3 vWorld;
      varying vec2 vLayer;
      void main() {
        vLayer = aLayer;
        vec4 w = modelMatrix * vec4(position, 1.0);
        vWorld = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }
    `,
    fragmentShader: /* glsl */ `
      ${SKY_GLSL}
      varying vec3 vWorld;
      varying vec2 vLayer;
      void main() {
        float dens = vLayer.y;
        // slanted by the wind, falling fast
        float x = (vWorld.x + vWorld.y * 0.12) * dens;
        float col = floor(x);
        float r = sh(vec2(col, vLayer.x * 7.0));
        float y = vWorld.y * 0.22 * (0.8 + r * 0.4) + uSkyTime * (2.3 + r * 0.6) + r * 17.0;
        float seg = fract(y);
        float streak = smoothstep(0.0, 0.05, seg) * smoothstep(0.32, 0.06, seg);
        float thin = smoothstep(0.16, 0.0, abs(fract(x) - 0.5));
        float a = streak * thin * step(1.0 - 0.55 * uRain, r);
        vec3 lightC = hazeColor(normalize(vWorld - cameraPosition)) * 0.9 + vec3(1.0, 0.6, 0.3) * uCity * 0.25;
        float fadeLow = smoothstep(uWaterY, uWaterY + 2.0, vWorld.y);
        gl_FragColor = vec4(lightC * a * uRain * fadeLow * 0.32, 1.0);
        #include <colorspace_fragment>
      }
    `,
  });
  const mesh = new Mesh(geo, mat);
  mesh.name = 'rain';
  mesh.frustumCulled = false;
  mesh.renderOrder = 5;
  mesh.visible = false;
  return {
    mesh,
    update(rain) {
      mesh.visible = rain > 0.01;
    },
  };
}
