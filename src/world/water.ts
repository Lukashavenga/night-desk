import {
  HalfFloatType, Matrix4, Mesh, PerspectiveCamera, PlaneGeometry, ShaderMaterial, Vector3, Vector4, WebGLRenderTarget,
  type Camera, type Scene, type WebGLRenderer,
} from 'three';
import { REFLECT_LAYER, WATER_Y } from './city';
import { SKY_GLSL, skyUniforms } from './skyShader';

/**
 * River with a real planar reflection of the city and sky (rendered from a mirrored camera
 * into a low-res target), rippled by animated noise, plus sun glitter.
 */
export class Water {
  readonly mesh: Mesh<PlaneGeometry, ShaderMaterial>;
  private readonly target: WebGLRenderTarget;
  private readonly mirrorCam = new PerspectiveCamera();
  private readonly textureMatrix = new Matrix4();
  private frame = 0;
  private lightSync = 0;

  constructor(resolution: { width: number; height: number }, private readonly everyNFrames = 1) {
    this.target = new WebGLRenderTarget(resolution.width, resolution.height, { type: HalfFloatType, depthBuffer: true });
    const geo = new PlaneGeometry(1400, 420, 1, 1);
    geo.rotateX(-Math.PI / 2);
    geo.translate(-60, 0, -220);
    this.mesh = new Mesh(
      geo,
      new ShaderMaterial({
        uniforms: {
          ...skyUniforms,
          uReflection: { value: this.target.texture },
          uTexMatrix: { value: this.textureMatrix },
          uCityLights: { value: 0 },
        },
        vertexShader: /* glsl */ `
          uniform mat4 uTexMatrix;
          varying vec4 vProj;
          varying vec3 vWorld;
          void main() {
            vec4 w = modelMatrix * vec4(position, 1.0);
            vWorld = w.xyz;
            vProj = uTexMatrix * w;
            gl_Position = projectionMatrix * viewMatrix * w;
          }
        `,
        fragmentShader: /* glsl */ `
          ${SKY_GLSL}
          uniform sampler2D uReflection;
          uniform float uCityLights;
          varying vec4 vProj;
          varying vec3 vWorld;
          vec2 ripple(vec2 p, float t) {
            float a = skyNoise(p * 0.35 + vec2(t * 0.25, t * 0.1));
            float b = skyNoise(p * 0.9 - vec2(t * 0.15, -t * 0.32));
            float c = skyNoise(p * 2.3 + vec2(t * 0.5, t * 0.2));
            return vec2(a - 0.5, b - 0.5) * 0.7 + vec2(c - 0.5) * 0.3;
          }
          void main() {
            vec3 V = normalize(vWorld - cameraPosition);
            float dist = length(vWorld - cameraPosition);
            vec2 rp = ripple(vWorld.xz, uSkyTime) * (1.0 + uRain * 0.8);
            // Ripples shrink with distance; stretch reflections vertically like real water.
            vec2 distort = vec2(rp.x * 0.012, rp.y * 0.03) * (60.0 / (dist + 20.0));
            vec2 uv = vProj.xy / vProj.w + distort;
            vec3 refl = texture2D(uReflection, uv).rgb;
            vec3 N = normalize(vec3(rp.x * 0.12, 1.0, rp.y * 0.12));
            float fres = 0.04 + 0.96 * pow(1.0 - max(dot(-V, N), 0.0), 5.0);
            vec3 deep = mix(vec3(0.01, 0.02, 0.025), uHorizon * 0.08, 0.5);
            vec3 col = mix(deep, refl, clamp(fres * 1.15 + 0.25, 0.0, 1.0));
            // Sun glitter path
            vec3 H = normalize(uSunDir - V);
            float spec = pow(max(dot(N, H), 0.0), 900.0) * smoothstep(-0.02, 0.05, uSunDir.y);
            // Only glitter where the mirror actually sees open sky: houses hide the low sun.
            vec3 skyR = skyGradient(reflect(V, vec3(0.0, 1.0, 0.0)));
            float open = clamp(dot(refl, vec3(0.3, 0.59, 0.11)) / max(dot(skyR, vec3(0.3, 0.59, 0.11)), 1e-3), 0.0, 1.0);
            spec *= smoothstep(0.55, 0.9, open);
            col += uSunColor * spec * 40.0;
            // Moon path: a rippled column of glints under the moon plus a soft sheen.
            vec2 rp2 = ripple(vWorld.xz * 2.7 + 13.0, uSkyTime * 1.4);
            vec3 Nm = normalize(vec3(rp.x * 0.32 + rp2.x * 0.2, 1.0, rp.y * 0.32 + rp2.y * 0.2));
            vec3 Hm = normalize(uMoonDir - V);
            float mh = max(dot(Nm, Hm), 0.0);
            float moonK = uMoonLit * uMoonShow * mix(1.0, smoothstep(0.35, 0.8, open), 0.7);
            col += vec3(0.85, 0.88, 1.0) * (pow(mh, 900.0) * 2.2 + pow(mh, 120.0) * 0.012) * moonK;
            // Rain roughens and dulls the surface.
            col = mix(col, deep + refl * 0.35, uRain * 0.25 * (1.0 - fres));
            // Haze, canal mist and lamp glow above the water.
            vec4 at = atmos(vWorld);
            col = mix(col, at.rgb, 1.0 - at.a);
            gl_FragColor = vec4(col, 1.0);
            #include <colorspace_fragment>
          }
        `,
      }),
    );
    this.mesh.position.y = WATER_Y;
    this.mesh.name = 'river';
    this.mesh.frustumCulled = false;
  }

  /** Render the mirrored view of layer REFLECT_LAYER into the reflection target. */
  update(renderer: WebGLRenderer, scene: Scene, camera: Camera): void {
    // Every light must be in the reflection layer too. Otherwise this pass collects a different light
    // set than the main pass, three's light-state hash flips twice a frame, and every material in the
    // room re-validates its shader program on every main render (the single biggest CPU cost on phones).
    // Distance-limited room lights don't reach the city; the rest already light it in the main view.
    if (this.lightSync-- <= 0) {
      this.lightSync = 120;
      scene.traverse((o) => { if ((o as { isLight?: boolean }).isLight) o.layers.enable(REFLECT_LAYER); });
    }
    if (this.frame++ % this.everyNFrames !== 0) return;
    const cam = camera as PerspectiveCamera;
    const mc = this.mirrorCam;
    mc.copy(cam, false);
    const pos = new Vector3().setFromMatrixPosition(cam.matrixWorld);
    const dir = new Vector3(0, 0, -1).transformDirection(cam.matrixWorld);
    const target = pos.clone().add(dir);
    const up = new Vector3(0, 1, 0).transformDirection(cam.matrixWorld);
    const mirror = (v: Vector3) => v.set(v.x, 2 * WATER_Y - v.y, v.z);
    mirror(pos);
    mirror(target);
    up.y = -up.y;
    mc.position.copy(pos);
    mc.up.copy(up);
    mc.lookAt(target);
    mc.far = cam.far;
    mc.updateMatrixWorld();
    mc.updateProjectionMatrix();
    // Oblique near plane at the water surface so nothing below it leaks into the reflection.
    const plane = new Vector4(0, 1, 0, -WATER_Y).applyMatrix4(new Matrix4().copy(mc.matrixWorldInverse).invert().transpose());
    const q = new Vector4(
      (Math.sign(plane.x) + mc.projectionMatrix.elements[8]) / mc.projectionMatrix.elements[0],
      (Math.sign(plane.y) + mc.projectionMatrix.elements[9]) / mc.projectionMatrix.elements[5],
      -1,
      (1 + mc.projectionMatrix.elements[10]) / mc.projectionMatrix.elements[14],
    );
    plane.multiplyScalar(2 / plane.dot(q));
    const pe = mc.projectionMatrix.elements;
    pe[2] = plane.x; pe[6] = plane.y; pe[10] = plane.z + 1; pe[14] = plane.w;
    mc.projectionMatrixInverse.copy(mc.projectionMatrix).invert();
    mc.layers.set(REFLECT_LAYER);

    this.textureMatrix.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
      .multiply(mc.projectionMatrix).multiply(mc.matrixWorldInverse);

    const prevTarget = renderer.getRenderTarget();
    const prevShadow = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false;
    this.mesh.visible = false;
    renderer.setRenderTarget(this.target);
    renderer.clear();
    renderer.render(scene, mc);
    renderer.setRenderTarget(prevTarget);
    this.mesh.visible = true;
    renderer.shadowMap.autoUpdate = prevShadow;
  }
}
