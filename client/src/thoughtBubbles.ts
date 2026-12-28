import * as THREE from 'three';
import { SPIDER_COLOR_HEX } from '@shared/constants';
import type { SpiderColor } from '@shared/types';

const CLOUD_PUFFS: [number, number, number][] = [
  [128, 94, 58],
  [74, 102, 36],
  [90, 62, 36],
  [130, 50, 38],
  [168, 62, 36],
  [182, 102, 36],
  [162, 134, 34],
  [98, 134, 34],
];

const THOUGHT_DOTS: [number, number, number][] = [
  [116, 178, 14],
  [106, 206, 9.5],
  [100, 227, 6],
];

function drawThoughtCloudBase(ctx: CanvasRenderingContext2D, fillHex: string): void {
  const tracePuffs = (ox = 0, oy = 0, grow = 0): void => {
    for (const [cx, cy, r] of CLOUD_PUFFS) {
      ctx.beginPath();
      ctx.arc(cx + ox, cy + oy, r + grow, 0, Math.PI * 2);
      ctx.fill();
    }
  };

  // Subtle soft drop shadow
  ctx.fillStyle = 'rgba(35, 50, 70, 0.22)';
  tracePuffs(3, 5, 4);
  for (const [dx, dy, dr] of THOUGHT_DOTS) {
    ctx.beginPath();
    ctx.arc(dx + 2, dy + 4, dr + 2.5, 0, Math.PI * 2);
    ctx.fill();
  }

  // Outer crisp border pass (no interior seam lines)
  ctx.fillStyle = '#546e7a';
  tracePuffs(0, 0, 5.5);

  // Clean thought-cloud fill
  ctx.fillStyle = fillHex;
  tracePuffs(0, 0, 0);

  // 3 descending trailing thought dots pointing toward spider head
  ctx.fillStyle = fillHex;
  ctx.strokeStyle = '#546e7a';
  ctx.lineWidth = 4.5;
  for (const [dx, dy, dr] of THOUGHT_DOTS) {
    ctx.beginPath();
    ctx.arc(dx, dy, dr, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
}

export type DemoIdeaKind =
  | 'thinking'
  | 'flower'
  | 'spider'
  | 'pet'
  | 'bouquet'
  | 'wood'
  | 'house'
  | 'paint'
  | 'fountain'
  | 'trampoline'
  | 'balloon'
  | 'night'
  | 'cleanup'
  | 'walk'
  | 'sunrise'
  | 'moon'
  | 'fireflies'
  | 'lamp'
  | 'tunnel'
  | 'grumpy';

export class ThoughtBubbleFactory {
  private wantedTextures = new Map<SpiderColor, THREE.CanvasTexture>();
  private grumpyTexture: THREE.CanvasTexture | null = null;
  private ideaTextures = new Map<DemoIdeaKind, THREE.CanvasTexture>();

  getWantedFlowerTexture(color: SpiderColor): THREE.CanvasTexture {
    const cached = this.wantedTextures.get(color);
    if (cached) return cached;

    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, 256, 256);

    drawThoughtCloudBase(ctx, '#ffffff');

    if (color === 'glow') {
      // Glowing mint mushroom for nocturnal glow spider
      ctx.fillStyle = '#e0f2f1';
      ctx.strokeStyle = '#00897b';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.roundRect(114, 96, 28, 42, 8);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#64ffda';
      ctx.strokeStyle = '#00796b';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(128, 96, 36, Math.PI, 0, false);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#e0fff9';
      ctx.beginPath();
      ctx.arc(114, 80, 6, 0, Math.PI * 2);
      ctx.arc(138, 76, 5, 0, Math.PI * 2);
      ctx.arc(126, 88, 4, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.strokeStyle = '#43a047';
      ctx.lineWidth = 8;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(128, 92);
      ctx.quadraticCurveTo(132, 116, 125, 138);
      ctx.stroke();

      ctx.fillStyle = '#66bb6a';
      ctx.strokeStyle = '#2e7d32';
      ctx.lineWidth = 3;
      ctx.save();
      ctx.translate(110, 124);
      ctx.rotate(-0.55);
      ctx.beginPath();
      ctx.ellipse(0, 0, 14, 7.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      ctx.save();
      ctx.translate(143, 120);
      ctx.rotate(0.5);
      ctx.beginPath();
      ctx.ellipse(0, 0, 13, 7, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      const strokeByColor: Record<SpiderColor, string> = {
        red: '#b71c1c',
        yellow: '#d89000',
        blue: '#1565c0',
        purple: '#6a1b9a',
        glow: '#00897b',
      };
      ctx.fillStyle = SPIDER_COLOR_HEX[color];
      ctx.strokeStyle = strokeByColor[color];
      ctx.lineWidth = 3.5;
      for (let i = 0; i < 5; i++) {
        const a = -Math.PI / 2 + (i * Math.PI * 2) / 5;
        ctx.beginPath();
        ctx.arc(128 + Math.cos(a) * 20, 86 + Math.sin(a) * 20, 16.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      ctx.fillStyle = SPIDER_COLOR_HEX[color];
      for (let i = 0; i < 5; i++) {
        const a = -Math.PI / 2 + (i * Math.PI * 2) / 5;
        ctx.beginPath();
        ctx.arc(128 + Math.cos(a) * 20, 86 + Math.sin(a) * 20, 14.5, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.fillStyle = color === 'yellow' ? '#ff8f00' : '#ffeb3b';
      ctx.strokeStyle = color === 'yellow' ? '#e65100' : '#f9a825';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(128, 86, 12, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = 'rgba(255, 255, 255, 0.78)';
      ctx.beginPath();
      ctx.arc(124, 82, 3.6, 0, Math.PI * 2);
      ctx.fill();
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    this.wantedTextures.set(color, tex);
    return tex;
  }

  getGrumpyBubbleTexture(): THREE.CanvasTexture {
    if (this.grumpyTexture) return this.grumpyTexture;
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, 256, 256);

    drawThoughtCloudBase(ctx, '#fff3e0');

    // Sleepy / grumpy face inside thought bubble (no text!)
    ctx.strokeStyle = '#4e342e';
    ctx.lineWidth = 6.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(92, 82);
    ctx.lineTo(114, 92);
    ctx.moveTo(164, 82);
    ctx.lineTo(142, 92);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(128, 128, 20, Math.PI * 1.18, Math.PI * 1.82);
    ctx.stroke();
    ctx.fillStyle = '#ff7043';
    ctx.beginPath();
    ctx.arc(162, 58, 9, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fff3e0';
    ctx.beginPath();
    ctx.arc(166, 55, 7.5, 0, Math.PI * 2);
    ctx.fill();

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    this.grumpyTexture = tex;
    return tex;
  }

  createWantedFlowerBubble(color: SpiderColor): THREE.Sprite {
    const mat = new THREE.SpriteMaterial({
      map: this.getWantedFlowerTexture(color),
      transparent: true,
      depthWrite: false,
    });
    const sprite = new THREE.Sprite(mat);
    sprite.renderOrder = 25;
    sprite.center.set(0.5, 0.05);
    return sprite;
  }

  createGrumpyBubble(): THREE.Sprite {
    const mat = new THREE.SpriteMaterial({
      map: this.getGrumpyBubbleTexture(),
      transparent: true,
      depthWrite: false,
    });
    const sprite = new THREE.Sprite(mat);
    sprite.renderOrder = 26;
    sprite.center.set(0.5, 0.05);
    return sprite;
  }

  getIdeaBubbleTexture(idea: DemoIdeaKind): THREE.CanvasTexture {
    if (idea === 'grumpy') return this.getGrumpyBubbleTexture();
    const cached = this.ideaTextures.get(idea);
    if (cached) return cached;

    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, 256, 256);

    drawThoughtCloudBase(ctx, '#ffffff');
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    switch (idea) {
      case 'thinking': {
        ctx.fillStyle = '#7e57c2';
        for (const ox of [94, 128, 162]) {
          ctx.beginPath();
          ctx.arc(ox, 96, 12, 0, Math.PI * 2);
          ctx.fill();
        }
        break;
      }
      case 'flower': {
        ctx.strokeStyle = '#43a047';
        ctx.lineWidth = 8;
        ctx.beginPath();
        ctx.moveTo(128, 92);
        ctx.lineTo(128, 138);
        ctx.stroke();
        ctx.fillStyle = '#ef5350';
        for (let i = 0; i < 5; i++) {
          const a = -Math.PI / 2 + (i * Math.PI * 2) / 5;
          ctx.beginPath();
          ctx.arc(128 + Math.cos(a) * 19, 84 + Math.sin(a) * 19, 15, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillStyle = '#ffeb3b';
        ctx.beginPath();
        ctx.arc(128, 84, 11, 0, Math.PI * 2);
        ctx.fill();
        break;
      }
      case 'spider': {
        ctx.strokeStyle = '#3b2f42';
        ctx.lineWidth = 7;
        for (const side of [-1, 1]) {
          for (const dy of [-10, 4, 18]) {
            ctx.beginPath();
            ctx.moveTo(128 + side * 20, 96 + dy * 0.4);
            ctx.lineTo(128 + side * 48, 88 + dy);
            ctx.stroke();
          }
        }
        ctx.fillStyle = '#ab47bc';
        ctx.beginPath();
        ctx.ellipse(128, 98, 28, 22, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#fff';
        ctx.beginPath();
        ctx.arc(118, 92, 6, 0, Math.PI * 2);
        ctx.arc(138, 92, 6, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#1a1a1a';
        ctx.beginPath();
        ctx.arc(118, 92, 3, 0, Math.PI * 2);
        ctx.arc(138, 92, 3, 0, Math.PI * 2);
        ctx.fill();
        break;
      }
      case 'pet': {
        ctx.fillStyle = '#ec407a';
        ctx.beginPath();
        ctx.moveTo(128, 128);
        ctx.bezierCurveTo(80, 96, 86, 56, 128, 76);
        ctx.bezierCurveTo(170, 56, 176, 96, 128, 128);
        ctx.fill();
        break;
      }
      case 'bouquet': {
        ctx.fillStyle = '#4fc3f7';
        ctx.strokeStyle = '#0288d1';
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.roundRect(108, 96, 40, 44, 10);
        ctx.fill();
        ctx.stroke();
        const cols = ['#ef5350', '#ffca28', '#42a5f5', '#ab47bc'];
        const pts: [number, number][] = [
          [104, 78],
          [122, 64],
          [142, 68],
          [154, 84],
        ];
        cols.forEach((c, i) => {
          ctx.fillStyle = c;
          ctx.beginPath();
          ctx.arc(pts[i][0], pts[i][1], 13, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#fff59d';
          ctx.beginPath();
          ctx.arc(pts[i][0], pts[i][1], 4.5, 0, Math.PI * 2);
          ctx.fill();
        });
        break;
      }
      case 'wood': {
        ctx.fillStyle = '#8d5b32';
        ctx.strokeStyle = '#5d3a1a';
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.roundRect(86, 94, 84, 24, 10);
        ctx.fill();
        ctx.stroke();
        ctx.beginPath();
        ctx.roundRect(94, 70, 72, 24, 10);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#66bb6a';
        ctx.beginPath();
        ctx.arc(106, 66, 12, 0, Math.PI * 2);
        ctx.fill();
        break;
      }
      case 'house': {
        ctx.fillStyle = '#d4a373';
        ctx.strokeStyle = '#6d4c41';
        ctx.lineWidth = 5;
        ctx.fillRect(96, 92, 64, 46);
        ctx.strokeRect(96, 92, 64, 46);
        ctx.fillStyle = '#ef5350';
        ctx.beginPath();
        ctx.moveTo(82, 94);
        ctx.lineTo(128, 52);
        ctx.lineTo(174, 94);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#5d4037';
        ctx.fillRect(118, 110, 20, 28);
        ctx.fillStyle = '#80deea';
        ctx.fillRect(102, 102, 12, 12);
        break;
      }
      case 'paint': {
        ctx.fillStyle = '#ffb300';
        ctx.strokeStyle = '#5d4037';
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.roundRect(98, 76, 60, 56, 10);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#ec407a';
        ctx.beginPath();
        ctx.ellipse(128, 76, 30, 11, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        break;
      }
      case 'fountain': {
        ctx.fillStyle = '#4fc3f7';
        ctx.strokeStyle = '#0288d1';
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.ellipse(128, 126, 44, 14, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(128, 122);
        ctx.quadraticCurveTo(100, 62, 86, 96);
        ctx.moveTo(128, 122);
        ctx.quadraticCurveTo(156, 62, 170, 96);
        ctx.moveTo(128, 122);
        ctx.lineTo(128, 58);
        ctx.stroke();
        break;
      }
      case 'trampoline': {
        ctx.strokeStyle = '#3a2d22';
        ctx.lineWidth = 7;
        ctx.beginPath();
        ctx.moveTo(92, 106);
        ctx.lineTo(92, 134);
        ctx.moveTo(164, 106);
        ctx.lineTo(164, 134);
        ctx.stroke();
        ctx.fillStyle = '#ce93d8';
        ctx.strokeStyle = '#7e57c2';
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.ellipse(128, 104, 42, 13, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.strokeStyle = '#ff7043';
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.moveTo(128, 86);
        ctx.lineTo(128, 52);
        ctx.moveTo(116, 64);
        ctx.lineTo(128, 52);
        ctx.lineTo(140, 64);
        ctx.stroke();
        break;
      }
      case 'balloon': {
        ctx.strokeStyle = '#5d4037';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(128, 112);
        ctx.lineTo(128, 134);
        ctx.stroke();
        ctx.fillStyle = '#9b8cff';
        ctx.strokeStyle = '#5e35b1';
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.ellipse(128, 80, 26, 32, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#b97a45';
        ctx.fillRect(118, 130, 20, 10);
        break;
      }
      case 'night': {
        ctx.fillStyle = '#5c6bc0';
        ctx.beginPath();
        ctx.arc(124, 96, 30, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(138, 88, 24, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ffca28';
        ctx.beginPath();
        ctx.arc(154, 70, 7, 0, Math.PI * 2);
        ctx.arc(166, 92, 5, 0, Math.PI * 2);
        ctx.fill();
        break;
      }
      case 'cleanup': {
        // Cozy broom + green leaf sparkle
        ctx.strokeStyle = '#8d6e63';
        ctx.lineWidth = 9;
        ctx.beginPath();
        ctx.moveTo(156, 56);
        ctx.lineTo(116, 108);
        ctx.stroke();
        ctx.fillStyle = '#ffca28';
        ctx.strokeStyle = '#f57f17';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(108, 100);
        ctx.lineTo(128, 114);
        ctx.lineTo(110, 138);
        ctx.lineTo(84, 122);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#66bb6a';
        ctx.beginPath();
        ctx.arc(156, 114, 12, 0, Math.PI * 2);
        ctx.fill();
        break;
      }
      case 'walk': {
        // Winding tan meadow path + tiny cozy footprints
        ctx.strokeStyle = '#66bb6a';
        ctx.lineWidth = 34;
        ctx.beginPath();
        ctx.moveTo(86, 126);
        ctx.bezierCurveTo(112, 102, 142, 92, 166, 62);
        ctx.stroke();
        ctx.strokeStyle = '#e0c097';
        ctx.lineWidth = 18;
        ctx.beginPath();
        ctx.moveTo(86, 126);
        ctx.bezierCurveTo(112, 102, 142, 92, 166, 62);
        ctx.stroke();
        ctx.fillStyle = '#6d4c41';
        for (const [fx, fy] of [[98, 118], [116, 104], [136, 92], [154, 74]]) {
          ctx.beginPath();
          ctx.ellipse(fx, fy, 4.5, 6.5, 0.55, 0, Math.PI * 2);
          ctx.fill();
        }
        break;
      }
      case 'sunrise': {
        // Warm golden rising/setting sun with soft rays over green horizon hills
        ctx.strokeStyle = '#ffb300';
        ctx.lineWidth = 6;
        for (let i = 0; i < 7; i++) {
          const a = Math.PI + (i / 6) * Math.PI;
          ctx.beginPath();
          ctx.moveTo(128 + Math.cos(a) * 34, 104 + Math.sin(a) * 34);
          ctx.lineTo(128 + Math.cos(a) * 48, 104 + Math.sin(a) * 48);
          ctx.stroke();
        }
        ctx.fillStyle = '#ff9800';
        ctx.beginPath();
        ctx.arc(128, 104, 28, Math.PI, 0, false);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#ffeb3b';
        ctx.beginPath();
        ctx.arc(128, 104, 20, Math.PI, 0, false);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#66bb6a';
        ctx.beginPath();
        ctx.moveTo(76, 104);
        ctx.quadraticCurveTo(106, 94, 128, 106);
        ctx.quadraticCurveTo(154, 92, 180, 104);
        ctx.lineTo(180, 126);
        ctx.quadraticCurveTo(128, 140, 76, 126);
        ctx.closePath();
        ctx.fill();
        break;
      }
      case 'moon': {
        // Ivory crescent moon with twinkling stars inside a soft indigo night circle
        ctx.fillStyle = '#283593';
        ctx.beginPath();
        ctx.arc(128, 96, 44, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#fff59d';
        ctx.beginPath();
        ctx.arc(122, 96, 26, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#283593';
        ctx.beginPath();
        ctx.arc(134, 88, 22, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ffe082';
        for (const [sx, sy, sr] of [[152, 74, 5.5], [148, 112, 4], [102, 72, 3.5]]) {
          ctx.beginPath();
          ctx.arc(sx, sy, sr, 0, Math.PI * 2);
          ctx.fill();
        }
        break;
      }
      case 'fireflies': {
        // 4 glowing fireflies hovering over dark twilight grass
        ctx.fillStyle = '#1f3358';
        ctx.beginPath();
        ctx.arc(128, 96, 44, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#2e7d32';
        ctx.beginPath();
        ctx.ellipse(128, 128, 36, 12, 0, 0, Math.PI * 2);
        ctx.fill();
        for (const [fx, fy, fr] of [[104, 82, 8], [134, 68, 9], [154, 98, 7.5], [116, 108, 6.5]]) {
          ctx.fillStyle = 'rgba(255, 238, 88, 0.35)';
          ctx.beginPath();
          ctx.arc(fx, fy, fr * 1.9, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#fff59d';
          ctx.beginPath();
          ctx.arc(fx, fy, fr * 0.65, 0, Math.PI * 2);
          ctx.fill();
        }
        break;
      }
      case 'lamp': {
        // Warm glowing firefly lantern jar over cozy night-blue sky circle
        ctx.fillStyle = '#1f3358';
        ctx.beginPath();
        ctx.arc(128, 96, 46, 0, Math.PI * 2);
        ctx.fill();
        // Soft radial glow halo
        ctx.fillStyle = 'rgba(255, 238, 88, 0.32)';
        ctx.beginPath();
        ctx.arc(128, 102, 34, 0, Math.PI * 2);
        ctx.fill();
        // Wire handle
        ctx.strokeStyle = '#90a4ae';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(128, 72, 16, Math.PI, 0);
        ctx.stroke();
        // Glass jar body
        ctx.fillStyle = '#fff59d';
        ctx.strokeStyle = '#546e7a';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.roundRect(106, 78, 44, 52, 12);
        ctx.fill();
        ctx.stroke();
        // Lid & base cap
        ctx.fillStyle = '#5d4037';
        ctx.fillRect(102, 70, 52, 10);
        ctx.fillRect(104, 126, 48, 8);
        // Tiny firefly core dots inside
        ctx.fillStyle = '#ffca28';
        ctx.beginPath();
        ctx.arc(124, 104, 7, 0, Math.PI * 2);
        ctx.arc(136, 94, 4.5, 0, Math.PI * 2);
        ctx.fill();
        break;
      }
      case 'tunnel': {
        // Dark grey stone tunnel arch with warm lamp inside & wooden ladder on the side
        ctx.fillStyle = '#78909c';
        ctx.beginPath();
        ctx.roundRect(76, 56, 104, 82, 22);
        ctx.fill();
        // Dark cave opening
        ctx.fillStyle = '#263238';
        ctx.beginPath();
        ctx.arc(132, 98, 30, Math.PI, 0);
        ctx.lineTo(162, 138);
        ctx.lineTo(102, 138);
        ctx.closePath();
        ctx.fill();
        // Warm lantern glow deep inside tunnel
        ctx.fillStyle = 'rgba(255, 224, 130, 0.45)';
        ctx.beginPath();
        ctx.arc(138, 108, 22, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#fff59d';
        ctx.beginPath();
        ctx.roundRect(130, 98, 16, 20, 4);
        ctx.fill();
        // Wooden ladder rails on the left side
        ctx.strokeStyle = '#8d6e63';
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.moveTo(92, 66);
        ctx.lineTo(92, 138);
        ctx.moveTo(108, 66);
        ctx.lineTo(108, 138);
        ctx.stroke();
        ctx.lineWidth = 4;
        for (const ry of [78, 94, 110, 126]) {
          ctx.beginPath();
          ctx.moveTo(90, ry);
          ctx.lineTo(110, ry);
          ctx.stroke();
        }
        break;
      }
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    this.ideaTextures.set(idea, tex);
    return tex;
  }

  createPlayerIdeaBubble(idea: DemoIdeaKind): THREE.Sprite {
    const mat = new THREE.SpriteMaterial({
      map: this.getIdeaBubbleTexture(idea),
      transparent: true,
      depthWrite: false,
    });
    const sprite = new THREE.Sprite(mat);
    sprite.renderOrder = 27;
    sprite.center.set(0.5, 0.05);
    return sprite;
  }
}
