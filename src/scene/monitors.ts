import { Color, Group, Vector2, Vector3, type Camera, type Mesh, type MeshPhysicalMaterial, type Object3D, type PerspectiveCamera, type PlaneGeometry, type WebGLRenderer } from 'three';
import type { Channel } from '../screens/channels';
import { createCrtMaterial } from '../screens/crtMaterial';
import type { ScreenSource } from '../screens/screens';
import { InfoScreen, type DeskInfo } from '../screens/infoScreens';
import { VibeScreen } from '../screens/screens';
import { Mesh as ThreeMesh } from 'three';
import { oiledWood, woodBoard } from '../render/woodTex';
import { buildCrt, type CrtBuild } from './crt';
import { PLANK, heroSlot, type Slot } from './layout';

interface Monitor {
  channel: Channel;
  slot: Slot;
  build: CrtBuild;
  source: ScreenSource;
  material: ReturnType<typeof createCrtMaterial>;
  /** Scene time at which the tube was powered, for the power-on animation. */
  poweredAt: number;
  hddUntil: number;
  /** Resting glow; the focused tube is lifted above it so it reads up close. */
  emissive: number;
}

/**
 * Per-channel picture settings. The wall sits in a dim warm room, so tubes glow at well under
 * full drive; 'scan' gives a tube heavy broadcast scanlines and a rolling hum bar.
 */
const PICTURE: Record<string, { emissive: number; scan: number }> = {
  vibe: { emissive: 0.95, scan: 1 },
  sky: { emissive: 1.0, scan: 0.6 },
};
const DEFAULT_PICTURE = { emissive: 1.05, scan: 0 };
/** Glow multiplier for the zoomed-in tube. */
const FOCUS_LIFT = 1.4;

const _p = new Vector3();
const _size = new Vector2();

/** Keeps uScanPx = the tube's on-screen height in pixels, so heavy scanlines stay resolvable. */
function trackScreenPx(screen: Mesh, u: ReturnType<typeof createCrtMaterial>['uniforms']): void {
  const h = (screen.geometry as PlaneGeometry).parameters.height;
  screen.onBeforeRender = (renderer: WebGLRenderer, _s, camera: Camera) => {
    const cam = camera as PerspectiveCamera;
    if (!cam.isPerspectiveCamera) return;
    const target = renderer.getRenderTarget();
    const viewH = target ? target.height : renderer.getDrawingBufferSize(_size).y;
    screen.getWorldPosition(_p);
    const dist = Math.max(0.05, _p.distanceTo(cam.position));
    u.uScanPx.value = (h / (2 * dist * Math.tan((cam.fov * Math.PI) / 360))) * viewH * cam.zoom;
  };
}

/** The CRT wall: one tube per channel. */
export class Monitors {
  readonly group = new Group();
  private monitors = new Map<string, Monitor>();
  private now = 0;
  private hoveredId?: string;
  private focusedId?: string;
  private infoScreens: InfoScreen[] = [];

  /** Optional hook to add props to a CRT (by wall index). */
  dress?: (build: CrtBuild, slot: Slot, index: number) => void;

  constructor(private readonly opts: { screenRes: number }) {
    this.group.name = 'monitors';
    // The worn walnut plank that carries the top row: matte oil, eased and rubbed edges, end grain at the cut ends.
    const board = woodBoard(PLANK.width, PLANK.thickness, PLANK.depth, { grain: 'x', tint: '#fff4ea', seed: 3 });
    const plank = new Group();
    plank.name = 'crt_plank';
    plank.position.set(0, PLANK.y + PLANK.thickness / 2, PLANK.z);
    for (const [geo, mat] of [
      [board.sides, oiledWood({ color: '#fff0e6', roughness: 1.0, bevel: 0.004, wear: 0.008, specularIntensity: 0.5 })],
      [board.ends, oiledWood({ endGrain: true, roughness: 1.05, bevel: 0.0025, wear: 0.002, specularIntensity: 0.35 })],
    ] as const) {
      const m = new ThreeMesh(geo, mat);
      m.castShadow = true;
      m.receiveShadow = true;
      plank.add(m);
    }
    this.group.add(plank);
  }

  getScreen(id: string): Mesh | undefined {
    return this.monitors.get(id)?.build.screen;
  }

  has(id: string): boolean {
    return this.monitors.has(id);
  }

  /** Which channel a hit object belongs to (walks up to the crt_<id> group). */
  channelIdOf(obj: Object3D | null): string | undefined {
    for (let o = obj; o; o = o.parent) if (o.name.startsWith('crt_')) return o.name.slice(4);
    return undefined;
  }

  setHover(id: string | undefined): void {
    this.hoveredId = id;
  }

  /** The zoomed-in tube loses its glass reflections so the picture reads cleanly. */
  setFocused(id: string | undefined): void {
    this.focusedId = id;
  }

  setChannels(channels: Channel[]): void {
    for (const m of this.monitors.values()) {
      m.source.dispose();
      m.material.dispose();
      m.build.plate.material.map?.dispose();
      m.build.plate.material.dispose();
      this.group.remove(m.build.group);
    }
    this.monitors.clear();
    this.infoScreens = [];
    channels.forEach((ch, i) => {
      const slot = heroSlot(i);
      const build = buildCrt(ch.id, slot.screenW, slot.variant, slot.model, slot.stickers, i);
      let source: ScreenSource;
      if (ch.screen === 'vibe') {
        source = new VibeScreen({ name: ch.name, arts: ch.arts ?? [] }, i, Math.round(this.opts.screenRes * 0.67));
      } else {
        const info = new InfoScreen(ch.screen, ch.tint, i === 0 ? this.opts.screenRes : Math.round(this.opts.screenRes * 0.84), i / channels.length);
        this.infoScreens.push(info);
        source = info;
      }
      const material = createCrtMaterial(source.texture, (i * 0.137) % 1, source.size, source.art, source.artXform);
      const u = material.uniforms;
      u.uTint.value = new Color(ch.tint);
      u.uBrightness.value = 1;
      const pic = PICTURE[ch.id] ?? DEFAULT_PICTURE;
      u.uEmissive.value = pic.emissive;
      u.uScanStrength.value = pic.scan;
      trackScreenPx(build.screen, u);
      build.screen.material = material;
      // Notes are user-editable now (src/ui/stickies.ts); chin name plates are gone.
      build.sticky.visible = false;
      build.plate.visible = false;
      build.powerLed.material.color.set('#40ff70').multiplyScalar(2.2);
      build.group.position.set(slot.x, slot.y, slot.z);
      build.group.rotation.y = slot.rotY;
      this.group.add(build.group);
      this.dress?.(build, slot, i);
      // Stagger the power-on so the wall flickers to life one tube at a time.
      this.monitors.set(ch.id, { channel: ch, slot, build, source, material, poweredAt: this.now + 0.25 + i * 0.18, hddUntil: 0, emissive: pic.emissive });
    });
  }

  /** Feed board + weather to every info screen. */
  setInfo(info: DeskInfo): void {
    for (const s of this.infoScreens) s.setInfo(info);
  }

  getChannel(id: string): Channel | undefined {
    return this.monitors.get(id)?.channel;
  }

  update(t: number, dt: number): void {
    this.now = t;
    for (const m of this.monitors.values()) {
      m.source.update(t, dt);
      const u = m.material.uniforms;
      u.uTime.value = t;
      u.uPowerT.value = t - m.poweredAt;
      u.uGlitch.value = m.source.glitch;
      const glassMat = m.build.glass.material as MeshPhysicalMaterial;
      const focused = this.focusedId === m.channel.id;
      const glowTarget = m.emissive * (focused ? FOCUS_LIFT : 1);
      u.uEmissive.value += (glowTarget - u.uEmissive.value) * Math.min(1, dt * 3);
      const glassTarget = focused ? 0 : 1;
      glassMat.opacity += (glassTarget - glassMat.opacity) * Math.min(1, dt * 4);
      m.build.glass.visible = glassMat.opacity > 0.01;
      const hv = this.hoveredId === m.channel.id && !this.focusedId ? 1 : 0;
      u.uHover.value += (hv - u.uHover.value) * Math.min(1, dt * 10);
      if (t > m.hddUntil && Math.random() < 0.7 * dt) m.hddUntil = t + 0.08 + Math.random() * 0.35;
      const busy = t < m.hddUntil && Math.sin(t * 60) > -0.2;
      m.build.hddLed.material.color.setRGB(1, 0.55, 0.1).multiplyScalar(busy ? 3 : 0.05);
    }
  }
}
