import {
  Box3, BoxGeometry, CanvasTexture, CylinderGeometry, DoubleSide, Group, LatheGeometry, Mesh, MeshPhysicalMaterial,
  MeshStandardMaterial, PlaneGeometry, SRGBColorSpace, SphereGeometry, Vector2, Vector3, type Object3D,
} from 'three';

/**
 * Sticky notes stuck on the CRT bezels. Click a note to edit or peel it off; click the pad of
 * notes on the desk to write a new one. Notes persist in localStorage.
 */
export interface StickyNote {
  id: string;
  text: string;
  monitor: string;
  slot: number;
  color: string;
}

const KEY = 'nd.stickies.v1';
const COLORS = ['#ffe066', '#ff9fb2', '#9fe3a8', '#8fd3ff', '#ffb36b'];
const DEFAULTS: StickyNote[] = [{ id: 'n1', text: 'raid\nfri!', monitor: 'quests', slot: 0, color: '#ffe066' }];
const SIZE = 0.074;

function load(): StickyNote[] {
  try {
    if (new URLSearchParams(location.search).has('fresh')) return DEFAULTS.map((n) => ({ ...n }));
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const v = JSON.parse(raw) as StickyNote[];
      if (Array.isArray(v)) return v.filter((n) => typeof n.text === 'string' && typeof n.monitor === 'string');
    }
  } catch { /* storage blocked: defaults */ }
  return DEFAULTS.map((n) => ({ ...n }));
}

function save(notes: StickyNote[]): void {
  try { localStorage.setItem(KEY, JSON.stringify(notes)); } catch { /* ignore */ }
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0) / 4294967296;
}

/** Paper square with handwritten text; wraps and shrinks to fit. */
function noteTexture(text: string, color: string): CanvasTexture {
  const S = 256;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, S, S);
  // Adhesive strip, paper fibres and a soft curl shadow at the bottom.
  ctx.fillStyle = 'rgba(0,0,0,0.06)';
  ctx.fillRect(0, 0, S, 42);
  for (let i = 0; i < 500; i++) {
    ctx.fillStyle = `rgba(${Math.random() > 0.5 ? '255,255,255' : '0,0,0'},${Math.random() * 0.04})`;
    ctx.fillRect(Math.random() * S, Math.random() * S, 1 + Math.random() * 3, 1);
  }
  const g = ctx.createLinearGradient(0, S * 0.75, 0, S);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(1, 'rgba(0,0,0,0.12)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);
  // Wrap words into lines, then pick the largest size that fits.
  const words = text.trim().split(/\s+|(?=\n)/);
  const fit = (px: number): string[] => {
    ctx.font = `bold ${px}px "Segoe Print", "Comic Sans MS", "Marker Felt", cursive`;
    const lines: string[] = [];
    for (const para of text.trim().split('\n')) {
      let line = '';
      for (const w of para.split(/\s+/)) {
        const t = line ? line + ' ' + w : w;
        if (ctx.measureText(t).width > S * 0.84 && line) {
          lines.push(line);
          line = w;
        } else line = t;
      }
      lines.push(line);
    }
    return lines;
  };
  let px = 72;
  let lines = fit(px);
  while (px > 18 && (lines.length * px * 1.05 > S * 0.78 || lines.some((l) => ctx.measureText(l).width > S * 0.88))) {
    px -= 4;
    lines = fit(px);
  }
  void words;
  ctx.fillStyle = '#23205a';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.save();
  ctx.translate(S / 2, S * 0.56);
  ctx.rotate(-0.06);
  const lh = px * 1.02;
  lines.forEach((l, i) => ctx.fillText(l, (i % 2) * 4, (i - (lines.length - 1) / 2) * lh));
  ctx.restore();
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** Side of the note block: hairline sheet edges, a few off-colour sheets, a pale glue band if `glue`. */
function padEdgeTexture(color: string, glue = false): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, 64, 256);
  let s = glue ? 91 : 17;
  const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let y = 0; y < 256; y += 1.4) {
    ctx.fillStyle = `rgba(${r() > 0.5 ? '255,250,220' : '120,90,10'},${0.05 + r() * 0.12})`;
    ctx.fillRect(0, y, 64, 0.7);
  }
  // Darker grime toward the bottom (handled edge) and one slightly offset sheet.
  const g = ctx.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(1, 'rgba(60,40,0,0.18)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 256);
  if (glue) {
    ctx.fillStyle = 'rgba(255,255,235,0.22)';
    ctx.fillRect(0, 0, 64, 256);
    for (let y = 0; y < 256; y += 3) {
      ctx.fillStyle = `rgba(90,70,0,${0.06 + r() * 0.06})`;
      ctx.fillRect(0, y, 64, 1);
    }
  }
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** A clicky ballpoint, ~14 cm, built along +x and resting on the desk at y = 0. */
function ballpoint(): Group {
  const g = new Group();
  const R = 0.0047;
  const blue = new MeshPhysicalMaterial({ color: '#1f2b66', roughness: 0.42, clearcoat: 0.35, clearcoatRoughness: 0.5 });
  const chrome = new MeshPhysicalMaterial({ color: '#c9c6c0', metalness: 1, roughness: 0.28 });
  const grip = new MeshStandardMaterial({ color: '#1a1a20', roughness: 0.75 });
  const v = (r: number, y: number) => new Vector2(r, y);
  // Profile from the tip (y=0) to the plunger, then laid along +x.
  const barrel = new LatheGeometry([
    v(0, 0), v(0.0006, 0.0004), v(0.0013, 0.004), v(0.0026, 0.012), v(R * 0.93, 0.02), v(R, 0.024),
    v(R, 0.122), v(R * 0.96, 0.126), v(R * 0.9, 0.127), v(0, 0.127),
  ], 20);
  barrel.rotateZ(-Math.PI / 2);
  const body = new Mesh(barrel, blue);
  body.castShadow = true;
  g.add(body);
  const tip = new Mesh(new LatheGeometry([v(0, 0), v(0.0006, 0.0004), v(0.0013, 0.004), v(0.00135, 0.0042), v(0, 0.0042)], 12).rotateZ(-Math.PI / 2), chrome);
  tip.position.x = -0.0001;
  const gripSleeve = new Mesh(new CylinderGeometry(R * 1.04, R * 1.0, 0.03, 20, 1, true).rotateZ(Math.PI / 2), grip);
  gripSleeve.position.x = 0.04;
  const ring = new Mesh(new CylinderGeometry(R * 1.02, R * 1.02, 0.003, 20).rotateZ(Math.PI / 2), chrome);
  ring.position.x = 0.1;
  const plunger = new Mesh(new CylinderGeometry(R * 0.55, R * 0.6, 0.009, 14).rotateZ(Math.PI / 2), chrome);
  plunger.position.x = 0.131;
  // Wire clip: a flat strip along the top, standing off the barrel, with a little ball at the end.
  const clip = new Mesh(new BoxGeometry(0.034, 0.0008, 0.0024), chrome);
  clip.position.set(0.106, R + 0.0006, 0);
  const clipBall = new Mesh(new SphereGeometry(0.0013, 10, 8), chrome);
  clipBall.position.set(0.0895, R + 0.0006, 0);
  for (const m of [tip, gripSleeve, ring, plunger, clip, clipBall]) m.castShadow = m.receiveShadow = true;
  body.receiveShadow = true;
  g.add(tip, gripSleeve, ring, plunger, clip, clipBall);
  // The clip makes the pen roll onto its side a little.
  g.rotation.x = 0.35;
  g.position.y = R;
  const holder = new Group();
  holder.add(g);
  holder.name = 'pen';
  return holder;
}

/** A square of paper whose bottom edge curls away from the bezel. */
function noteGeometry(): PlaneGeometry {
  const geo = new PlaneGeometry(SIZE, SIZE, 8, 8);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const v = 0.5 - p.getY(i) / SIZE; // 0 at the glued top, 1 at the bottom
    const u = p.getX(i) / SIZE + 0.5;
    p.setZ(i, Math.pow(Math.max(0, v - 0.35), 2) * 0.03 + Math.pow(Math.max(0, u - 0.7), 2) * v * 0.02);
  }
  geo.computeVertexNormals();
  return geo;
}

export interface StickyHost {
  /** The screen mesh of a monitor, or undefined. */
  getScreen(id: string): Mesh | undefined;
  /** All monitor ids that can carry notes. */
  ids(): string[];
  /** Display name for a monitor. */
  label?(id: string): string;
}

export class Stickies {
  readonly pad = new Group();
  /** Live list for the pointer: note meshes are pushed and spliced in place. */
  readonly objects: Object3D[] = [];
  private notes = load();
  private meshes = new Map<string, Mesh<PlaneGeometry, MeshStandardMaterial>>();
  private geo = noteGeometry();
  private editor?: HTMLElement;

  constructor(private readonly host: StickyHost, private readonly onChange?: () => void) {
    this.buildPad();
    this.objects.push(this.pad);
  }

  /** Places all notes; call after the monitors are built. */
  mount(): void {
    for (const n of this.notes) this.place(n);
  }

  private slotPose(monitor: string, slot: number): { parent: Object3D; pos: Vector3; rot: number } | undefined {
    const screen = this.host.getScreen(monitor);
    if (!screen?.parent) return undefined;
    screen.geometry.computeBoundingBox();
    const b = new Box3().copy(screen.geometry.boundingBox!);
    b.min.multiply(screen.scale).add(screen.position);
    b.max.multiply(screen.scale).add(screen.position);
    const r = hash(monitor + slot);
    const z = screen.position.z + 0.014;
    // Bezel corners, overlapping the glass a little like a real note.
    const spots: [number, number][] = [
      [b.max.x + SIZE * 0.05, b.max.y + SIZE * 0.05],
      [b.min.x - SIZE * 0.02, b.max.y + SIZE * 0.08],
      [b.max.x + SIZE * 0.08, b.min.y + SIZE * 0.25],
      [b.min.x + SIZE * 0.1, b.min.y - SIZE * 0.05],
      [(b.min.x + b.max.x) / 2, b.max.y + SIZE * 0.12],
    ];
    const [x, y] = spots[slot % spots.length];
    return { parent: screen.parent, pos: new Vector3(x, y, z + (slot % 3) * 0.0006), rot: (r - 0.5) * 0.3 };
  }

  private place(n: StickyNote): void {
    this.meshes.get(n.id)?.removeFromParent();
    const pose = this.slotPose(n.monitor, n.slot);
    if (!pose) return;
    let m = this.meshes.get(n.id);
    if (!m) {
      m = new Mesh(this.geo, new MeshStandardMaterial({ roughness: 0.85 }));
      m.castShadow = true;
      m.name = 'sticky_note';
      m.userData.noteId = n.id;
      this.meshes.set(n.id, m);
      this.objects.push(m);
    }
    m.material.map?.dispose();
    m.material.map = noteTexture(n.text, n.color);
    m.material.needsUpdate = true;
    m.position.copy(pose.pos);
    m.rotation.set(0, 0, pose.rot);
    pose.parent.add(m);
  }

  private remove(id: string): void {
    const m = this.meshes.get(id);
    if (m) {
      m.removeFromParent();
      m.material.map?.dispose();
      m.material.dispose();
      this.objects.splice(this.objects.indexOf(m), 1);
      this.meshes.delete(id);
    }
    this.notes = this.notes.filter((n) => n.id !== id);
    save(this.notes);
    this.onChange?.();
  }

  /** Pad of notes on the desk. */
  private buildPad(): void {
    // A used 76 mm cube of notes, ~180 sheets (16 mm): striped sheet edges, the glue band on the back,
    // a few sheets left fanned up at the front, and a ballpoint lying beside it.
    const S = 0.076;
    const H = 0.016;
    const edgeTex = padEdgeTexture(COLORS[0]);
    const edge = new MeshStandardMaterial({ map: edgeTex, roughness: 0.95 });
    const glued = new MeshStandardMaterial({ map: padEdgeTexture(COLORS[0], true), roughness: 0.8 });
    const under = new MeshStandardMaterial({ color: '#d9bb45', roughness: 0.95 });
    const block = new Mesh(new BoxGeometry(S, H, S), [edge, edge, under, under, edge, glued]);
    block.position.y = H / 2;
    block.castShadow = true;
    block.receiveShadow = true;
    this.pad.add(block);
    // Loose top sheets: glued along the back edge, the free front edge fanned up a little each.
    const topMat = new MeshStandardMaterial({ map: noteTexture('+', COLORS[0]), roughness: 0.88, side: DoubleSide });
    const sheetMat = new MeshStandardMaterial({ color: COLORS[0], roughness: 0.9, side: DoubleSide });
    for (let i = 0; i < 3; i++) {
      const lift = [0.0016, 0.0032, 0.0058][i];
      const geo = new PlaneGeometry(S, S, 1, 10);
      geo.rotateX(-Math.PI / 2);
      const p = geo.attributes.position;
      for (let k = 0; k < p.count; k++) {
        const v = p.getZ(k) / S + 0.5; // 0 at the glued back edge, 1 at the front
        const u = p.getX(k) / S + 0.5;
        p.setY(k, Math.pow(Math.max(0, v - 0.45) / 0.55, 2.2) * lift * (0.75 + u * 0.5));
      }
      geo.computeVertexNormals();
      const sheet = new Mesh(geo, i === 2 ? topMat : sheetMat);
      sheet.position.y = H + 0.0002 + i * 0.00012;
      sheet.rotation.y = (i - 1) * 0.006;
      sheet.receiveShadow = true;
      sheet.castShadow = i === 2;
      this.pad.add(sheet);
    }
    const pen = ballpoint();
    pen.position.set(0.047, 0, -0.03);
    pen.rotation.y = -0.5;
    this.pad.add(pen);
    this.pad.name = 'sticky_pad';
  }

  /** Pointer click on a note or the pad. */
  click(obj: Object3D | null): void {
    let o: Object3D | null = obj;
    while (o && !o.userData.noteId && o !== this.pad) o = o.parent;
    if (!o) return;
    if (o === this.pad) this.add();
    else this.edit(o.userData.noteId as string);
  }

  /** Writes a new note on the monitor with the fewest notes. */
  add(): void {
    const ids = this.host.ids();
    const count = (id: string) => this.notes.filter((n) => n.monitor === id).length;
    const monitor = ids.slice().sort((a, b) => count(a) - count(b))[0];
    if (!monitor) return;
    const used = new Set(this.notes.filter((n) => n.monitor === monitor).map((n) => n.slot));
    let slot = 0;
    while (used.has(slot)) slot++;
    const n: StickyNote = { id: 'n' + Date.now().toString(36), text: '', monitor, slot, color: COLORS[this.notes.length % COLORS.length] };
    this.notes.push(n);
    this.place(n);
    this.edit(n.id, true);
  }

  private edit(id: string, isNew = false): void {
    const n = this.notes.find((x) => x.id === id);
    if (!n) return;
    this.editor?.remove();
    const el = document.createElement('div');
    el.className = 'sticky-editor';
    el.innerHTML = `
      <div class="sticky-card" style="background:${n.color}">
        <textarea maxlength="80" placeholder="write a note…" aria-label="Note text"></textarea>
        <div class="sticky-row">
          <div class="sticky-colors">${COLORS.map((c) => `<button class="sw" data-c="${c}" style="background:${c}" aria-label="Note colour"></button>`).join('')}</div>
          <select class="sticky-where" aria-label="Stick on monitor">${this.host.ids().map((m) => `<option value="${m}" ${m === n.monitor ? 'selected' : ''}>${this.host.label?.(m) ?? m}</option>`).join('')}</select>
        </div>
        <div class="sticky-row">
          <button class="peel">peel off</button>
          <button class="done">stick it</button>
        </div>
      </div>`;
    document.body.appendChild(el);
    this.editor = el;
    const ta = el.querySelector('textarea')!;
    ta.value = n.text;
    ta.focus();
    const card = el.querySelector<HTMLElement>('.sticky-card')!;
    const commit = () => {
      n.text = ta.value.slice(0, 80);
      if (!n.text.trim()) {
        close();
        this.remove(n.id);
        return;
      }
      save(this.notes);
      this.place(n);
      this.onChange?.();
      close();
    };
    const close = () => {
      el.remove();
      if (this.editor === el) this.editor = undefined;
    };
    el.querySelectorAll<HTMLButtonElement>('.sw').forEach((b) => b.addEventListener('click', () => {
      n.color = b.dataset.c!;
      card.style.background = n.color;
    }));
    el.querySelector<HTMLSelectElement>('.sticky-where')!.addEventListener('change', (e) => {
      const m = (e.target as HTMLSelectElement).value;
      const used = new Set(this.notes.filter((x) => x.monitor === m && x.id !== n.id).map((x) => x.slot));
      let slot = 0;
      while (used.has(slot)) slot++;
      n.monitor = m;
      n.slot = slot;
    });
    el.querySelector('.done')!.addEventListener('click', commit);
    el.querySelector('.peel')!.addEventListener('click', () => {
      close();
      this.remove(n.id);
    });
    el.addEventListener('pointerdown', (e) => {
      if (e.target === el) (isNew && !ta.value.trim() ? (close(), this.remove(n.id)) : commit());
    });
    ta.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) commit();
      if (e.key === 'Escape') (isNew && !ta.value.trim() ? (close(), this.remove(n.id)) : close());
    });
  }

  get isEditing(): boolean {
    return !!this.editor;
  }
}
