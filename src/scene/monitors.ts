import { Color, Group, PointLight, Vector2, Vector3, type Camera, type Mesh, type MeshPhysicalMaterial, type Object3D, type PerspectiveCamera, type PlaneGeometry, type WebGLRenderer } from 'three';
import type { Channel } from '../screens/channels';
import { createCrtMaterial } from '../screens/crtMaterial';
import type { ScreenSource } from '../screens/screens';
import { InfoScreen, type DeskInfo } from '../screens/infoScreens';
import { VibeScreen } from '../screens/screens';
import { buildCrt, plateTexture, type CrtBuild } from './crt';
import { heroSlot, type Slot } from './layout';
import { batchStatic } from '../render/staticBatch';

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
  /** Coloured light the picture throws onto the bezel, the set below, the desk and the wall. */
  spill?: PointLight;
}

/**
 * Per-channel picture settings. The wall sits in a dim warm room, so tubes glow at well under
 * full drive; 'scan' gives a tube heavy broadcast scanlines and a rolling hum bar.
 */
const PICTURE: Record<string, { emissive: number; scan: number }> = {
  vibe: { emissive: 1.5, scan: 1 },
  sky: { emissive: 1.6, scan: 0.6 },
};
// The tubes are the brightest, most saturated things in the room: highlights cross the bloom
// threshold and the picture lights its surroundings.
const DEFAULT_PICTURE = { emissive: 1.75, scan: 0 };
/** Power LED colour per channel: red on the raids tube, amber on the one waiting for PRESS START. */
const LED: Record<string, string> = { quests: '#ff2414', game: '#ffa018' };
/** Spill strength per unit of picture glow (candela-ish; the room's own lamps run ~0.5-2). */
const SPILL = 0.12;
/** Saturated red carries little luminance, so the raids tube needs more to visibly redden the wall and note. */
const SPILL_GAIN: Record<string, number> = { quests: 2.4 };
/** Phones get no spill lights: each one costs every lit pixel a little. */
const SPILL_ON = !(typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches);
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
      m.spill?.dispose();
      this.group.remove(m.build.group);
    }
    this.monitors.clear();
    this.infoScreens = [];
    channels.forEach((ch, i) => {
      const slot = heroSlot(i);
      const build = buildCrt(ch.id, slot.screenW, slot.variant, slot.model, slot.stickers, i, { stickerSide: slot.x < 0 ? 1 : -1, antenna: slot.antenna });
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
      // Notes are user-editable now (src/ui/stickies.ts); the chin carries an engraved name plate.
      build.sticky.visible = false;
      build.plate.material.map = plateTexture(ch.name);
      build.plate.material.needsUpdate = true;
      build.powerLed.material.color.set(LED[ch.id] ?? '#40ff70').multiplyScalar(3.4);
      let spill: PointLight | undefined;
      if (SPILL_ON) {
        // Just in front of the tube face: lights the bezel lip, the chin and plate, the set below,
        // the desk in front and (no shadows) the wall around the case, in the picture's colour.
        spill = new PointLight(ch.tint, 0, 1.15, 2);
        spill.name = `spill_${ch.id}`;
        spill.position.set(build.screen.position.x, build.screen.position.y - 0.02, 0.15);
        build.group.add(spill);
      }
      build.group.position.set(slot.x, slot.y, slot.z);
      build.group.rotation.y = slot.rotY;
      this.group.add(build.group);
      this.dress?.(build, slot, i);
      // ~40 small meshes per set (case, knobs, greebles, screws, stickers) collapse to one per material.
      batchStatic(build.group);
      // Stagger the power-on so the wall flickers to life one tube at a time.
      this.monitors.set(ch.id, { channel: ch, slot, build, source, material, poweredAt: this.now + 0.25 + i * 0.18, hddUntil: 0, emissive: pic.emissive, spill });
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
      m.build.update?.(t);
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
      if (m.spill) {
        const on = u.uOn.value * Math.min(1, Math.max(0, (t - m.poweredAt) / 0.6));
        m.spill.intensity = SPILL * (SPILL_GAIN[m.channel.id] ?? 1) * u.uEmissive.value * u.uBrightness.value * on * (1 - 0.5 * m.source.glitch);
      }
    }
  }
}
