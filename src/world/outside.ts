import { BackSide, Mesh, ShaderMaterial, SphereGeometry, type Camera, type Scene, type WebGLRenderer } from 'three';
import type { SkyState } from '../time/skyState';
import { buildCity, REFLECT_LAYER } from './city';
import { SKY_GLSL, skyUniforms, updateSkyUniforms } from './skyShader';
import { Water } from './water';

/** Everything outside the window: sky dome, Amsterdam skyline, river with reflections. */
export function buildOutside(scene: Scene, opts: { reflectionSize: { width: number; height: number }; reflectEvery: number }) {
  const dome = new Mesh(
    new SphereGeometry(900, 48, 24),
    new ShaderMaterial({
      uniforms: skyUniforms,
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize((modelMatrix * vec4(position, 1.0)).xyz - cameraPosition);
          gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        ${SKY_GLSL}
        varying vec3 vDir;
        void main() {
          gl_FragColor = vec4(skyColor(normalize(vDir), true), 1.0);
          #include <colorspace_fragment>
        }
      `,
      side: BackSide,
      depthWrite: false,
    }),
  );
  dome.name = 'sky';
  dome.renderOrder = -10;
  dome.frustumCulled = false;
  dome.layers.enable(REFLECT_LAYER);
  // Keep the dome centred on whichever camera renders it (main or mirror).
  dome.onBeforeRender = (_r, _s, cam) => {
    dome.position.setFromMatrixPosition(cam.matrixWorld);
    dome.updateMatrixWorld();
  };
  scene.add(dome);

  const city = buildCity();
  scene.add(city.group);

  const water = new Water(opts.reflectionSize, opts.reflectEvery);
  scene.add(water.mesh);

  return {
    update(t: number, sky: SkyState, renderer: WebGLRenderer, camera: Camera) {
      updateSkyUniforms(sky, t);
      const sunI = sky.sunIntensity * (1 - sky.cloud * 0.7);
      city.update(t, sky.cityLights, sunI, sky.ambient);
      water.mesh.material.uniforms.uCityLights.value = sky.cityLights;
      water.update(renderer, scene, camera);
    },
  };
}
