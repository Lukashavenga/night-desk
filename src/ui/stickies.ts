import {
  Box3, BoxGeometry, CanvasTexture, Group, Mesh, MeshStandardMaterial, PlaneGeometry, SRGBColorSpace, Vector3, type Object3D,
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
    const paper = new MeshStandardMaterial({ color: COLORS[0], roughness: 0.9 });
    const edge = new MeshStandardMaterial({ color: '#e8c94c', roughness: 0.95 });
    const block = new Mesh(new BoxGeometry(0.076, 0.022, 0.076), [edge, edge, paper, edge, edge, edge]);
    block.position.y = 0.011;
    block.castShadow = true;
    block.receiveShadow = true;
    const top = new Mesh(new PlaneGeometry(0.076, 0.076), new MeshStandardMaterial({ map: noteTexture('+', COLORS[0]), roughness: 0.9 }));
    top.rotation.x = -Math.PI / 2;
    top.position.y = 0.0225;
    // A pen lying across the pad.
    const pen = new Mesh(new BoxGeometry(0.11, 0.008, 0.008), new MeshStandardMaterial({ color: '#1d2a6a', roughness: 0.35 }));
    pen.position.set(0.01, 0.027, 0.02);
    pen.rotation.y = 0.5;
    this.pad.add(block, top, pen);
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
