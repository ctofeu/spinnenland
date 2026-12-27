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

export class ThoughtBubbleFactory {
  private wantedTextures = new Map<SpiderColor, THREE.CanvasTexture>();
  private grumpyTexture: THREE.CanvasTexture | null = null;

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
}
