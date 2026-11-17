import { Color, Group, type Mesh, type MeshPhysicalMaterial, type Object3D } from 'three';
import type { Project, ScreenState } from '../data';
import { screenStateOf } from '../data';
import { createCrtMaterial } from '../screens/crtMaterial';
import { ScreenCanvas, phosphorColor } from '../screens/ScreenCanvas';
import { buildCrt, plateTexture, type CrtBuild } from './crt';
import { placeProjects, type Slot } from './layout';

interface Monitor {
  project: Project;
  state?: ScreenState;
  slot: Slot;
  build: CrtBuild;
  plateName?: string;
  canvas: ScreenCanvas;
  material: ReturnType<typeof createCrtMaterial>;
  /** Scene time at which the tube was (re)powered, for the power-on animation. */
  poweredAt: number;
  hddUntil: number;
}

/** Per-state look on top of the canvas content. */
const STATE_LOOK = {
  active: { brightness: 1.0, emissive: 2.0, pulse: 0 },
  you: { brightness: 1.0, emissive: 3.0, pulse: 1 },
  waiting: { brightness: 0.95, emissive: 2.3, pulse: 0 },
  idle: { brightness: 0.68, emissive: 1.8, pulse: 0 },
  archived: { brightness: 0, emissive: 0, pulse: 0 },
} as const;

/** How busy the HDD LED is per state (chance per second of a blink burst). */
const HDD_RATE: Record<ScreenState, number> = { active: 1.6, you: 0.4, waiting: 0.3, idle: 0.05, archived: 0 };

export class Monitors {
  readonly group = new Group();
  private monitors = new Map<string, Monitor>();
  private layoutKey = '';
  private now = 0;
  private hoveredId?: string;
  private focusedId?: string;

  /** Optional hook to add props to a CRT (by hero slot index) whenever the wall is rebuilt. */
  dress?: (build: CrtBuild, slot: Slot, index: number) => void;

  constructor(private readonly opts: { screenRes: number }) {
    this.group.name = 'monitors';
  }

  /** Screen meshes for raycasting. */
  get screens(): Mesh[] {
    return [...this.monitors.values()].map((m) => m.build.screen);
  }

  getScreen(id: string): Mesh | undefined {
    return this.monitors.get(id)?.build.screen;
  }

  /** Which project a hit object belongs to (walks up to the crt_<id> group). */
  projectIdOf(obj: Object3D | null): string | undefined {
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

  getProject(id: string): Project | undefined {
    return this.monitors.get(id)?.project;
  }

  setProjects(projects: Project[]): void {
    const placements = placeProjects(projects);
    const key = placements.map((p) => `${p.project.id}:${p.slot.kind}`).join('|');
    if (key !== this.layoutKey) {
      this.rebuild(placements);
      this.layoutKey = key;
    }
    for (const { project } of placements) this.applyProject(this.monitors.get(project.id)!, project);
  }

  update(t: number, dt: number): void {
    this.now = t;
    for (const m of this.monitors.values()) {
      m.canvas.update(t);
      const u = m.material.uniforms;
      u.uTime.value = t;
      u.uPowerT.value = t - m.poweredAt;
      const glassMat = m.build.glass.material as MeshPhysicalMaterial;
      const glassTarget = this.focusedId === m.project.id ? 0 : 1;
      glassMat.opacity += (glassTarget - glassMat.opacity) * Math.min(1, dt * 4);
      m.build.glass.visible = glassMat.opacity > 0.01;
      const hv = this.hoveredId === m.project.id && !this.focusedId ? 1 : 0;
      u.uHover.value += (hv - u.uHover.value) * Math.min(1, dt * 10);
      const state = m.state ?? 'active';
      if (t > m.hddUntil && Math.random() < HDD_RATE[state] * dt) m.hddUntil = t + 0.08 + Math.random() * 0.35;
      const busy = t < m.hddUntil && Math.sin(t * 60) > -0.2;
      m.build.hddLed.material.color.setRGB(1, 0.55, 0.1).multiplyScalar(busy ? 3 : 0.05);
    }
  }

  private rebuild(placements: ReturnType<typeof placeProjects>): void {
    for (const m of this.monitors.values()) {
      m.canvas.dispose();
      m.material.dispose();
      m.build.plate.material.map?.dispose();
      m.build.plate.material.dispose();
      this.group.remove(m.build.group);
    }
    this.monitors.clear();

    placements.forEach(({ project, slot }, i) => {
      const build = buildCrt(project.id, slot.screenW, slot.variant);
      const res = slot.kind === 'hero' ? this.opts.screenRes : Math.round(this.opts.screenRes / 2);
      const canvas = new ScreenCanvas(res);
      const material = createCrtMaterial(canvas.texture, (i * 0.137) % 1, canvas.size);
      build.screen.material = material;
      build.group.position.set(slot.x, slot.y, slot.z);
      build.group.rotation.y = slot.rotY;
      this.group.add(build.group);
      if (slot.kind === 'hero') this.dress?.(build, slot, i);
      // Stagger the power-on so the wall flickers to life one tube at a time.
      this.monitors.set(project.id, { project, slot, build, canvas, material, poweredAt: this.now + 0.25 + i * 0.18, hddUntil: 0 });
    });
  }

  private applyProject(m: Monitor, p: Project): void {
    const state = screenStateOf(p);
    const changed = m.state !== undefined && m.state !== state;
    m.project = p;
    m.state = state;
    m.canvas.setProject(p);
    const look = STATE_LOOK[state];
    const u = m.material.uniforms;
    u.uBrightness.value = look.brightness;
    u.uEmissive.value = look.emissive;
    u.uPulse.value = look.pulse;
    u.uOn.value = state === 'archived' ? 0 : 1;
    u.uTint.value = new Color(state === 'archived' ? '#000000' : phosphorColor(p));
    if (changed) m.poweredAt = this.now;
    m.build.sticky.visible = state === 'you';
    m.build.powerLed.material.color.set(state === 'archived' ? '#000000' : '#40ff70').multiplyScalar(state === 'archived' ? 1 : 2.2);
    if (m.plateName !== p.name) {
      m.build.plate.material.map?.dispose();
      m.build.plate.material.map = plateTexture(p.name);
      m.build.plate.material.needsUpdate = true;
      m.plateName = p.name;
    }
  }
}
