import { Color, Group, type Mesh } from 'three';
import type { Project } from '../data';
import { screenStateOf } from '../data';
import { createCrtMaterial } from '../screens/crtMaterial';
import { ScreenCanvas, phosphorColor } from '../screens/ScreenCanvas';
import { buildCrt, plateTexture } from './crt';
import { placeProjects, type Slot } from './layout';

interface Monitor {
  project: Project;
  slot: Slot;
  root: Group;
  screen: Mesh;
  sticky: Mesh;
  plate: ReturnType<typeof buildCrt>['plate'];
  plateName?: string;
  canvas: ScreenCanvas;
  material: ReturnType<typeof createCrtMaterial>;
}

/** Per-state look on top of the canvas content. */
const STATE_LOOK = {
  active: { brightness: 1.0, emissive: 2.2, pulse: 0 },
  you: { brightness: 1.0, emissive: 3.4, pulse: 1 },
  waiting: { brightness: 0.95, emissive: 2.6, pulse: 0 },
  idle: { brightness: 0.38, emissive: 2.0, pulse: 0 },
  archived: { brightness: 0, emissive: 0, pulse: 0 },
} as const;

export class Monitors {
  readonly group = new Group();
  private monitors = new Map<string, Monitor>();
  private layoutKey = '';

  constructor(private readonly opts: { screenRes: number }) {
    this.group.name = 'monitors';
  }

  /** Screen meshes for raycasting (click-to-zoom, milestone 5). */
  get screens(): Mesh[] {
    return [...this.monitors.values()].map((m) => m.screen);
  }

  getScreen(id: string): Mesh | undefined {
    return this.monitors.get(id)?.screen;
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

  update(t: number): void {
    for (const m of this.monitors.values()) {
      m.canvas.update(t);
      m.material.uniforms.uTime.value = t;
    }
  }

  private rebuild(placements: ReturnType<typeof placeProjects>): void {
    for (const m of this.monitors.values()) {
      m.canvas.dispose();
      m.material.dispose();
      m.plate.material.map?.dispose();
      m.plate.material.dispose();
      this.group.remove(m.root);
    }
    this.monitors.clear();

    placements.forEach(({ project, slot }, i) => {
      const build = buildCrt(project.id, slot.screenW, slot.variant);
      const res = slot.kind === 'hero' ? this.opts.screenRes : Math.round(this.opts.screenRes / 2);
      const canvas = new ScreenCanvas(res);
      const material = createCrtMaterial(canvas.texture, (i * 0.137) % 1);
      build.screen.material = material;

      build.group.position.set(slot.x, slot.y, slot.z);
      build.group.rotation.y = slot.rotY;
      this.group.add(build.group);
      this.monitors.set(project.id, { project, slot, root: build.group, screen: build.screen, sticky: build.sticky, plate: build.plate, canvas, material });
    });
  }

  private applyProject(m: Monitor, p: Project): void {
    m.project = p;
    m.canvas.setProject(p);
    const state = screenStateOf(p);
    const look = STATE_LOOK[state];
    const u = m.material.uniforms;
    u.uBrightness.value = look.brightness;
    u.uEmissive.value = look.emissive;
    u.uPulse.value = look.pulse;
    u.uOn.value = state === 'archived' ? 0 : 1;
    u.uTint.value = new Color(state === 'archived' ? '#000000' : phosphorColor(p));
    m.sticky.visible = state === 'you';
    if (m.plateName !== p.name) {
      m.plate.material.map?.dispose();
      m.plate.material.map = plateTexture(p.name);
      m.plate.material.needsUpdate = true;
      m.plateName = p.name;
    }
  }
}
