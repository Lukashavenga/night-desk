import {
  BoxGeometry, CanvasTexture, CatmullRomCurve3, CylinderGeometry, ExtrudeGeometry, Group, Mesh, MeshBasicMaterial, MeshPhysicalMaterial,
  MeshStandardMaterial, PlaneGeometry, SRGBColorSpace, Shape, TubeGeometry, Vector3,
} from 'three';
import { oiledWood, woodify } from '../render/woodTex';
import { blob } from './contactShadows';
import { amsterdamClock } from '../time/sceneTime';

// Seven-segment layout: a b c d e f g
const DIGITS: Record<string, string> = {
  '0': 'abcdef', '1': 'bc', '2': 'abged', '3': 'abgcd', '4': 'fgbc', '5': 'afgcd', '6': 'afgedc', '7': 'abc', '8': 'abcdefg', '9': 'abcdfg',
};

/** Walnut wedge desk clock: orange seven-segment digits behind smoked acrylic, showing Amsterdam time. */
export class LedClock {
  readonly group = new Group();
  private readonly canvas = document.createElement('canvas');
  private readonly ctx: CanvasRenderingContext2D;
  private readonly tex: CanvasTexture;
  private last = '';

  constructor() {
    this.canvas.width = 640;
    this.canvas.height = 256;
    this.ctx = this.canvas.getContext('2d')!;
    this.tex = new CanvasTexture(this.canvas);
    this.tex.colorSpace = SRGBColorSpace;
    // Walnut wedge (190 x 78 x 60 mm): the front leans back 9 degrees, every arris eased. Built as a side
    // profile extruded across the width, then turned so the profile lies in the y-z plane.
    const W = 0.19, H = 0.078, Dp = 0.06;
    const lean = 0.157;
    const fTop = Dp / 2 - H * Math.tan(lean);
    const bev = 0.003;
    const side = new Shape();
    // Profile in (u = -z, v = y), inset by the bevel so the extrusion's bevel brings it back to size.
    side.moveTo(-Dp / 2 + bev, bev).lineTo(Dp / 2 - bev, bev).lineTo(Dp / 2 - bev, H - bev).lineTo(-fTop + bev * 0.6, H - bev).closePath();
    const bodyGeo = new ExtrudeGeometry(side, { depth: W - 2 * bev, bevelEnabled: true, bevelThickness: bev, bevelSize: bev, bevelSegments: 3, curveSegments: 1 });
    bodyGeo.translate(0, 0, -(W - 2 * bev) / 2);
    bodyGeo.rotateY(Math.PI / 2); // extrusion runs along x; profile u maps to -z, so the slant (negative u) faces front
    // Mid walnut (not near-black) with grain scaled to the size of the piece.
    const body = new Mesh(woodify(bodyGeo, '#c09a80', [2.6, 2.6]), oiledWood({ roughness: 0.78, bevel: 0.0015, wear: 0.002 }));
    body.castShadow = true;
    body.receiveShadow = true;
    // Smoked acrylic window set into the slanted front; the digits sit just behind it.
    const front = new Group();
    front.position.set(0, H / 2, (Dp / 2 + fTop) / 2 + 0.0008); // proud of the bevelled wood face
    front.rotation.x = -lean;
    const face = new Mesh(new PlaneGeometry(0.158, 0.056), new MeshBasicMaterial({ map: this.tex, toneMapped: false, color: '#ffffff' }));
    face.material.color.setScalar(2.4);
    face.position.z = 0.0004;
    const acrylic = new Mesh(
      new PlaneGeometry(0.166, 0.062),
      new MeshPhysicalMaterial({ color: '#000000', roughness: 0.05, clearcoat: 1, clearcoatRoughness: 0.04, transparent: true, opacity: 0.32 }),
    );
    acrylic.position.z = 0.0011;
    // Thin dark bezel frame where the acrylic meets the wood.
    const bezel = new Mesh(new PlaneGeometry(0.17, 0.066), new MeshStandardMaterial({ color: '#0d0a08', roughness: 0.6 }));
    bezel.position.z = 0.0001;
    bezel.receiveShadow = acrylic.receiveShadow = true;
    front.add(bezel, face, acrylic);
    // Two set buttons on top and rubber feet underneath.
    const metal = new MeshStandardMaterial({ color: '#b9b2a6', metalness: 1, roughness: 0.32 });
    for (const x of [0.055, 0.072]) {
      const btn = new Mesh(new CylinderGeometry(0.0035, 0.0038, 0.0022, 16), metal);
      btn.position.set(x, H + 0.0009, -0.012);
      btn.castShadow = btn.receiveShadow = true;
      this.group.add(btn);
    }
    const rubber = new MeshStandardMaterial({ color: '#111', roughness: 0.9 });
    for (const [x, z] of [[-0.08, 0.02], [0.08, 0.02], [-0.08, -0.02], [0.08, -0.02]]) {
      const foot = new Mesh(new CylinderGeometry(0.0045, 0.0045, 0.0016, 12), rubber);
      foot.position.set(x, 0.0008, z);
      foot.receiveShadow = true;
      this.group.add(foot);
    }
    body.position.y = 0.0016;
    front.position.y += 0.0016;
    // USB lead out of the back, lying slack on the desk and running off behind the monitors.
    const lead = new CatmullRomCurve3([
      new Vector3(0.06, 0.012, -Dp / 2 + 0.001), new Vector3(0.062, 0.006, -Dp / 2 - 0.012), new Vector3(0.07, 0.0022, -Dp / 2 - 0.04),
      new Vector3(0.1, 0.0022, -0.13), new Vector3(0.09, 0.0022, -0.22), new Vector3(0.05, 0.0022, -0.32), new Vector3(0.03, 0.0022, -0.42),
    ]);
    const cable = new Mesh(new TubeGeometry(lead, 60, 0.0018, 6, false), new MeshStandardMaterial({ color: '#16130f', roughness: 0.55 }));
    cable.castShadow = cable.receiveShadow = true;
    const plug = new Mesh(new BoxGeometry(0.008, 0.005, 0.012), new MeshStandardMaterial({ color: '#1b1814', roughness: 0.5 }));
    plug.position.set(0.06, 0.012, -Dp / 2 - 0.004);
    this.group.add(body, front, cable, plug);
    const shadow = blob(W * 1.25, Dp * 1.6, 0.5);
    shadow.position.y = 0.0015;
    this.group.add(shadow);
    this.group.name = 'led_clock';
  }

  private segment(x: number, y: number, w: number, h: number, seg: string): Path2D {
    const t = 16; // thickness
    const p = new Path2D();
    const hx = (x0: number, y0: number, len: number) => {
      p.moveTo(x0 + t / 2, y0); p.lineTo(x0 + t, y0 - t / 2); p.lineTo(x0 + len - t, y0 - t / 2);
      p.lineTo(x0 + len - t / 2, y0); p.lineTo(x0 + len - t, y0 + t / 2); p.lineTo(x0 + t, y0 + t / 2); p.closePath();
    };
    const vy = (x0: number, y0: number, len: number) => {
      p.moveTo(x0, y0 + t / 2); p.lineTo(x0 + t / 2, y0 + t); p.lineTo(x0 + t / 2, y0 + len - t);
      p.lineTo(x0, y0 + len - t / 2); p.lineTo(x0 - t / 2, y0 + len - t); p.lineTo(x0 - t / 2, y0 + t); p.closePath();
    };
    const half = h / 2;
    switch (seg) {
      case 'a': hx(x, y, w); break;
      case 'g': hx(x, y + half, w); break;
      case 'd': hx(x, y + h, w); break;
      case 'f': vy(x, y, half); break;
      case 'e': vy(x, y + half, half); break;
      case 'b': vy(x + w, y, half); break;
      case 'c': vy(x + w, y + half, half); break;
    }
    return p;
  }

  update(date: Date): void {
    const { h, m, s } = amsterdamClock(date);
    const text = `${String(h).padStart(2, '0')}${String(m).padStart(2, '0')}${s % 2}`;
    if (text === this.last) return;
    this.last = text;
    const ctx = this.ctx;
    ctx.fillStyle = '#0a0302';
    ctx.fillRect(0, 0, 640, 256);
    const digits = text.slice(0, 4);
    const xs = [70, 195, 370, 495];
    ctx.save();
    ctx.transform(1, 0, -0.08, 1, 10, 0); // slight italic like real LED clocks
    digits.split('').forEach((d, i) => {
      for (const seg of 'abcdefg') {
        const on = DIGITS[d].includes(seg);
        ctx.fillStyle = on ? '#ff7a1c' : 'rgba(255,90,20,0.06)';
        ctx.shadowColor = '#ff5a10';
        ctx.shadowBlur = on ? 22 : 0;
        ctx.fill(this.segment(xs[i], 40, 86, 176, seg));
      }
    });
    if (s % 2 === 0) {
      ctx.fillStyle = '#ff7a1c';
      ctx.shadowBlur = 20;
      for (const cy of [96, 168]) {
        ctx.beginPath();
        ctx.arc(320, cy, 10, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
    this.tex.needsUpdate = true;
  }
}
