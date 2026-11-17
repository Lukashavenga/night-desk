import { Color, Group, type Mesh, type MeshPhysicalMaterial, type Object3D } from 'three';
import type { Channel } from '../screens/channels';
import { createCrtMaterial } from '../screens/crtMaterial';
import type { ScreenSource } from '../screens/screens';
import { InfoScreen, type DeskInfo } from '../screens/infoScreens';
import { VibeScreen } from '../screens/screens';
import { BoxGeometry, Mesh as ThreeMesh, MeshPhysicalMaterial as WoodMat } from 'three';
import { buildCrt, plateTexture, type CrtBuild } from './crt';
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
    // The worn wooden plank that carries the top row.
    const plank = new ThreeMesh(new BoxGeometry(PLANK.width, PLANK.thickness, PLANK.depth), new WoodMat({ color: '#5a3622', roughness: 0.62, clearcoat: 0.2 }));
    plank.position.set(0, PLANK.y + PLANK.thickness / 2, PLANK.z);
    plank.castShadow = true;
    plank.receiveShadow = true;
    plank.name = 'crt_plank';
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
      u.uEmissive.value = ch.screen === 'vibe' ? 1.5 : 2.0;
      build.screen.material = material;
      build.sticky.visible = !!ch.sticky;
      build.plate.material.map = plateTexture(ch.name);
      build.plate.material.needsUpdate = true;
      build.powerLed.material.color.set('#40ff70').multiplyScalar(2.2);
      build.group.position.set(slot.x, slot.y, slot.z);
      build.group.rotation.y = slot.rotY;
      this.group.add(build.group);
      this.dress?.(build, slot, i);
      // Stagger the power-on so the wall flickers to life one tube at a time.
      this.monitors.set(ch.id, { channel: ch, slot, build, source, material, poweredAt: this.now + 0.25 + i * 0.18, hddUntil: 0 });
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
      const glassTarget = this.focusedId === m.channel.id ? 0 : 1;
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
