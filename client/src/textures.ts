import * as THREE from 'three';

function makeCanvas(size = 32): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

function toTexture(canvas: HTMLCanvasElement): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  return tex;
}

function addNoise(ctx: CanvasRenderingContext2D, size: number, amount: number, seed: number): void {
  let s = seed >>> 0;
  const rand = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  for (let y = 0; y < size; y += 2) {
    for (let x = 0; x < size; x += 2) {
      const v = Math.floor((rand() - 0.5) * amount);
      ctx.fillStyle = v > 0 ? `rgba(255,255,255,${v / 255})` : `rgba(0,0,0,${-v / 255})`;
      ctx.fillRect(x, y, 2, 2);
    }
  }
}

export interface VoxelMaterialSet {
  grassTop: THREE.MeshLambertMaterial;
  grassSide: THREE.MeshLambertMaterial;
  dirt: THREE.MeshLambertMaterial;
  sand: THREE.MeshLambertMaterial;
  stone: THREE.MeshLambertMaterial;
  cloud: THREE.MeshLambertMaterial;
  fountainTop: THREE.MeshLambertMaterial;
  fountainSide: THREE.MeshLambertMaterial;
  water: THREE.MeshLambertMaterial;
  waterFlow: THREE.MeshLambertMaterial;
  woodTop: THREE.MeshLambertMaterial;
  woodSide: THREE.MeshLambertMaterial;
  woodBlock: THREE.MeshLambertMaterial;
  woodPainted: THREE.MeshLambertMaterial;
  woodWall: THREE.MeshLambertMaterial;
  woodWallPainted: THREE.MeshLambertMaterial;
  woodWindow: THREE.MeshLambertMaterial;
  woodWindowPainted: THREE.MeshLambertMaterial;
  woodDoor: THREE.MeshLambertMaterial;
  woodDoorLower: THREE.MeshLambertMaterial;
  woodDoorLowerRight: THREE.MeshLambertMaterial;
  woodDoorUpper: THREE.MeshLambertMaterial;
  woodDoorLowerPainted: THREE.MeshLambertMaterial;
  woodDoorLowerRightPainted: THREE.MeshLambertMaterial;
  woodDoorUpperPainted: THREE.MeshLambertMaterial;
  windowGlass: THREE.MeshLambertMaterial;
  woodStairs: THREE.MeshLambertMaterial;
  woodStairsPainted: THREE.MeshLambertMaterial;
  woodFrame: THREE.MeshLambertMaterial;
  woodFramePainted: THREE.MeshLambertMaterial;
  leaves: THREE.MeshLambertMaterial;
  sapling: THREE.MeshLambertMaterial;
  ladder: THREE.MeshLambertMaterial;
  flowerRed: THREE.MeshLambertMaterial;
  flowerYellow: THREE.MeshLambertMaterial;
  flowerBlue: THREE.MeshLambertMaterial;
  flowerPurple: THREE.MeshLambertMaterial;
  rope: THREE.MeshLambertMaterial;
  sleepingBagTop: THREE.MeshLambertMaterial;
  sleepingBagSide: THREE.MeshLambertMaterial;
  web: THREE.MeshBasicMaterial;
  cutaway: THREE.MeshLambertMaterial;
  glowMushroom: THREE.MeshBasicMaterial;
  fireflyLampGlass: THREE.MeshBasicMaterial;
}

export function createVoxelMaterials(): VoxelMaterialSet {
  // Grass top
  const [gt, gtc] = makeCanvas();
  gtc.fillStyle = '#6ec04f';
  gtc.fillRect(0, 0, 32, 32);
  addNoise(gtc, 32, 36, 11);
  // Tiny bright flower specks
  gtc.fillStyle = '#a8e070';
  gtc.fillRect(4, 6, 4, 4);
  gtc.fillRect(20, 18, 4, 4);
  gtc.fillRect(10, 24, 3, 3);

  // Grass side
  const [gs, gsc] = makeCanvas();
  gsc.fillStyle = '#9c6b43';
  gsc.fillRect(0, 0, 32, 32);
  addNoise(gsc, 32, 32, 22);
  gsc.fillStyle = '#6ec04f';
  gsc.fillRect(0, 0, 32, 8);
  for (let x = 0; x < 32; x += 4) {
    gsc.fillRect(x, 8, 2, (x % 8 === 0 ? 4 : 2));
  }

  // Dirt
  const [dc, dctx] = makeCanvas();
  dctx.fillStyle = '#9c6b43';
  dctx.fillRect(0, 0, 32, 32);
  addNoise(dctx, 32, 42, 33);

  // Sand
  const [sc, sctx] = makeCanvas();
  sctx.fillStyle = '#efd28d';
  sctx.fillRect(0, 0, 32, 32);
  addNoise(sctx, 32, 28, 44);

  // Stone
  const [stc, stctx] = makeCanvas();
  stctx.fillStyle = '#8d969c';
  stctx.fillRect(0, 0, 32, 32);
  addNoise(stctx, 32, 40, 55);
  stctx.strokeStyle = 'rgba(50,60,70,0.22)';
  stctx.lineWidth = 2;
  stctx.strokeRect(2, 2, 14, 14);
  stctx.strokeRect(16, 16, 14, 14);

  // Puffy walkable sky cloud block (soft white + subtle sky-blue underside shade)
  const [clc, clctx] = makeCanvas(32);
  clctx.fillStyle = '#f8fbff';
  clctx.fillRect(0, 0, 32, 32);
  addNoise(clctx, 32, 16, 77);
  clctx.fillStyle = '#e3f2fd';
  clctx.fillRect(2, 22, 28, 10);
  clctx.fillStyle = '#ffffff';
  clctx.fillRect(4, 4, 14, 10);
  clctx.fillRect(16, 8, 12, 8);

  // Sprudelquelle (Fountain spring: stone rim + bright bubbling aqua center)
  const [ftc, ftctx] = makeCanvas();
  ftctx.fillStyle = '#78909c';
  ftctx.fillRect(0, 0, 32, 32);
  addNoise(ftctx, 32, 24, 61);
  ftctx.strokeStyle = '#b0bec5';
  ftctx.lineWidth = 2;
  ftctx.strokeRect(2, 2, 28, 28);
  ftctx.fillStyle = '#29b6f6';
  ftctx.fillRect(4, 4, 24, 24);
  ftctx.fillStyle = '#81d4fa';
  ftctx.fillRect(7, 7, 18, 18);
  ftctx.fillStyle = '#e0f7fa';
  ftctx.fillRect(10, 10, 12, 12);
  ftctx.fillStyle = '#ffffff';
  ftctx.fillRect(13, 13, 6, 6);

  // Fountain side (carved stone well block with water spilling over the top rim)
  const [fsc, fsctx] = makeCanvas();
  fsctx.fillStyle = '#8d9aa2';
  fsctx.fillRect(0, 0, 32, 32);
  addNoise(fsctx, 32, 28, 62);
  fsctx.strokeStyle = 'rgba(40,52,60,0.28)';
  fsctx.lineWidth = 2;
  fsctx.strokeRect(1, 1, 30, 30);
  fsctx.fillStyle = '#4fc3f7';
  fsctx.fillRect(0, 0, 32, 6);
  fsctx.fillRect(6, 6, 5, 10);
  fsctx.fillRect(20, 6, 6, 14);
  fsctx.fillStyle = '#e0f7fa';
  fsctx.fillRect(7, 2, 6, 2);
  fsctx.fillRect(21, 3, 5, 2);

  // Canal/pond water (bright clear aqua with gentle white streaks)
  const [wfc, wfctx] = makeCanvas();
  wfctx.fillStyle = '#4fc3f7';
  wfctx.fillRect(0, 0, 32, 32);
  wfctx.fillStyle = 'rgba(255,255,255,0.40)';
  wfctx.fillRect(4, 5, 13, 3);
  wfctx.fillRect(15, 16, 13, 3);
  wfctx.fillRect(3, 25, 11, 2);

  // Regular wood tree (lighter warm natural tone)
  const [ws, wsctx] = makeCanvas();
  wsctx.fillStyle = '#c29263';
  wsctx.fillRect(0, 0, 32, 32);
  wsctx.fillStyle = '#9c6d42';
  for (let x = 0; x < 32; x += 6) wsctx.fillRect(x, 0, 2, 32);
  addNoise(wsctx, 32, 20, 88);

  const [wt, wtctx] = makeCanvas();
  wtctx.fillStyle = '#cca072';
  wtctx.fillRect(0, 0, 32, 32);
  wtctx.strokeStyle = '#9c6d42';
  wtctx.lineWidth = 2;
  wtctx.strokeRect(4, 4, 24, 24);
  wtctx.strokeRect(10, 10, 12, 12);

  // Hewn/planed wood block (distinct squared timber cube, clearly different from living tree bark)
  const [wbc, wbctx] = makeCanvas();
  wbctx.fillStyle = '#e5be8a';
  wbctx.fillRect(0, 0, 32, 32);
  addNoise(wbctx, 32, 16, 91);
  wbctx.fillStyle = '#c8965d';
  wbctx.fillRect(0, 10, 32, 2);
  wbctx.fillRect(0, 21, 32, 2);
  wbctx.strokeStyle = '#b17e47';
  wbctx.lineWidth = 2;
  wbctx.strokeRect(1, 1, 30, 30);
  wbctx.fillStyle = 'rgba(255,245,220,0.35)';
  wbctx.fillRect(3, 3, 26, 2);
  wbctx.fillRect(3, 13, 26, 2);
  wbctx.fillRect(3, 24, 26, 2);

  // Neutral bright-grain painted wood base (vivid tinting while keeping subtle wood grain!)
  const [wpc, wpctx] = makeCanvas();
  wpctx.fillStyle = '#f4f4f4';
  wpctx.fillRect(0, 0, 32, 32);
  wpctx.fillStyle = '#d8d8d8';
  for (let x = 0; x < 32; x += 6) wpctx.fillRect(x, 0, 2, 32);
  addNoise(wpctx, 32, 16, 89);

  // Wood wall (lighter warm horizontal planks)
  const [wwc, wwctx] = makeCanvas();
  wwctx.fillStyle = '#dfba8c';
  wwctx.fillRect(0, 0, 32, 32);
  addNoise(wwctx, 32, 18, 105);
  wwctx.fillStyle = '#b98f5f';
  for (let y = 7; y < 32; y += 8) wwctx.fillRect(0, y, 32, 2);

  // Painted wood wall (crisp white grain so vertex colors stay rich & unmistakable)
  const [wwpc, wwpctx] = makeCanvas();
  wwpctx.fillStyle = '#f5f5f5';
  wwpctx.fillRect(0, 0, 32, 32);
  addNoise(wwpctx, 32, 14, 106);
  wwpctx.fillStyle = '#d4d4d4';
  for (let y = 7; y < 32; y += 8) wwpctx.fillRect(0, y, 32, 2);

  // Wood frame (for cohesive door jambs & arched lintel)
  const [wfc2, wfctx2] = makeCanvas();
  wfctx2.fillStyle = '#c89b6e';
  wfctx2.fillRect(0, 0, 32, 32);
  addNoise(wfctx2, 32, 16, 111);

  const [wfpc, wfpctx] = makeCanvas();
  wfpctx.fillStyle = '#efefef';
  wfpctx.fillRect(0, 0, 32, 32);
  addNoise(wfpctx, 32, 14, 112);

  // Wood window (lighter wooden frame + translucent sky-blue glass pane + muntin cross)
  const drawWindow = (ctx: CanvasRenderingContext2D, frameHex: string, glassHex: string) => {
    ctx.fillStyle = glassHex;
    ctx.fillRect(0, 0, 32, 32);
    ctx.fillStyle = frameHex;
    ctx.fillRect(0, 0, 32, 5);
    ctx.fillRect(0, 27, 32, 5);
    ctx.fillRect(0, 0, 5, 32);
    ctx.fillRect(27, 0, 5, 32);
    ctx.fillRect(14, 5, 4, 22);
    ctx.fillRect(5, 14, 22, 4);
  };
  const [winc, winctx] = makeCanvas();
  drawWindow(winctx, '#cf9f6e', 'rgba(179,229,252,0.58)');
  const [winpc, winpctx] = makeCanvas();
  drawWindow(winpctx, '#f2f2f2', 'rgba(215,240,255,0.62)');

  // Seamless clear window glass pane (for merged 3D rectangular multi-block windows!)
  const [glc, glctx] = makeCanvas();
  glctx.clearRect(0, 0, 32, 32);
  glctx.fillStyle = 'rgba(179,229,252,0.52)';
  glctx.fillRect(0, 0, 32, 32);
  glctx.fillStyle = 'rgba(255,255,255,0.34)';
  for (let i = 0; i < 10; i++) {
    glctx.fillRect(4 + i, 14 - i, 3, 2);
  }
  for (let i = 0; i < 7; i++) {
    glctx.fillRect(16 + i, 24 - i, 2, 2);
  }

  // Unified single-leaf 1.6-block door split seamlessly into Lower (1.0) & Upper (0.6) textures!
  const drawDoorLower = (
    ctx: CanvasRenderingContext2D,
    base: string,
    trim: string,
    knob: string,
    handleLeft = false
  ) => {
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, 32, 32);
    addNoise(ctx, 32, 14, 121);
    ctx.fillStyle = trim;
    ctx.fillRect(0, 0, 3, 32);
    ctx.fillRect(29, 0, 3, 32);
    ctx.fillRect(0, 29, 32, 3);
    // Subtle vertical plank lines
    ctx.fillRect(10, 0, 1, 29);
    ctx.fillRect(21, 0, 1, 29);
    // Recessed lower panel
    ctx.strokeStyle = trim;
    ctx.lineWidth = 2;
    ctx.strokeRect(5, 10, 22, 16);
    // Single golden door handle near waist height (left or right side for double doors!)
    const kx = handleLeft ? 5 : 22;
    ctx.fillStyle = knob;
    ctx.fillRect(kx, 4, 5, 4);
    ctx.fillStyle = 'rgba(0,0,0,0.18)';
    ctx.fillRect(handleLeft ? kx : kx + 1, 7, 4, 1);
  };
  const drawDoorUpper = (ctx: CanvasRenderingContext2D, base: string, trim: string) => {
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, 32, 32);
    addNoise(ctx, 32, 14, 122);
    ctx.fillStyle = trim;
    ctx.fillRect(0, 0, 32, 3);
    ctx.fillRect(0, 0, 3, 32);
    ctx.fillRect(29, 0, 3, 32);
    ctx.fillRect(10, 3, 1, 29);
    ctx.fillRect(21, 3, 1, 29);
    // Upper recessed arched-feel panel (NO second handle!)
    ctx.strokeStyle = trim;
    ctx.lineWidth = 2;
    ctx.strokeRect(5, 6, 22, 20);
  };
  const [drlc, drlctx] = makeCanvas();
  drawDoorLower(drlctx, '#c99764', '#976c41', '#ffd54f', false);
  const [drlrc, drlrctx] = makeCanvas();
  drawDoorLower(drlrctx, '#c99764', '#976c41', '#ffd54f', true);
  const [druc, dructx] = makeCanvas();
  drawDoorUpper(dructx, '#c99764', '#976c41');
  const [drlpc, drlpctx] = makeCanvas();
  drawDoorLower(drlpctx, '#f4f4f4', '#cfcfcf', '#ffd54f', false);
  const [drlrpc, drlrpctx] = makeCanvas();
  drawDoorLower(drlrpctx, '#f4f4f4', '#cfcfcf', '#ffd54f', true);
  const [drupc, drupctx] = makeCanvas();
  drawDoorUpper(drupctx, '#f4f4f4', '#cfcfcf');

  // Wood stairs (lighter warm plank steps + painted neutral-grain variant)
  const [stwc, stwctx] = makeCanvas();
  stwctx.fillStyle = '#dbb382';
  stwctx.fillRect(0, 0, 32, 32);
  addNoise(stwctx, 32, 16, 108);
  stwctx.fillStyle = '#b48957';
  stwctx.fillRect(0, 15, 32, 2);

  const [stwpc, stwpctx] = makeCanvas();
  stwpctx.fillStyle = '#f4f4f4';
  stwpctx.fillRect(0, 0, 32, 32);
  addNoise(stwpctx, 32, 14, 109);
  stwpctx.fillStyle = '#d4d4d4';
  stwpctx.fillRect(0, 15, 32, 2);

  // Airy translucent leaves canopy (dappled green pixel pattern with sky gaps)
  const [lvc, lvctx] = makeCanvas(32);
  lvctx.clearRect(0, 0, 32, 32);
  const leafPalette = ['#4caf50', '#66bb6a', '#81c784', '#43a047'];
  let ls = 12345;
  for (let y = 0; y < 32; y += 4) {
    for (let x = 0; x < 32; x += 4) {
      ls = (Math.imul(ls, 1664525) + 1013904223) >>> 0;
      const r = ls / 4294967296;
      if (r > 0.3) {
        lvctx.fillStyle = leafPalette[Math.floor((r * 13) % leafPalette.length)];
        lvctx.fillRect(x, y, 4, 4);
      }
    }
  }

  // Cute mini-tree sapling sprout
  const [spc, spctx] = makeCanvas(32);
  spctx.clearRect(0, 0, 32, 32);
  spctx.fillStyle = '#8d5b32';
  spctx.fillRect(14, 15, 4, 17);
  spctx.fillStyle = '#4caf50';
  spctx.fillRect(8, 8, 16, 9);
  spctx.fillRect(11, 4, 10, 6);
  spctx.fillStyle = '#81c784';
  spctx.fillRect(10, 10, 6, 4);
  spctx.fillRect(16, 6, 4, 4);

  // Ladder (transparent background with crisp wooden rungs)
  const [lc, lctx] = makeCanvas();
  lctx.clearRect(0, 0, 32, 32);
  lctx.fillStyle = '#b97a45';
  lctx.fillRect(5, 0, 5, 32);
  lctx.fillRect(22, 0, 5, 32);
  lctx.fillStyle = '#d49a62';
  for (let y = 3; y < 32; y += 8) {
    lctx.fillRect(5, y, 22, 4);
  }

  const makeFlowerMat = (petalHex: string, centerHex: string): THREE.MeshLambertMaterial => {
    const [fc, fctx] = makeCanvas(32);
    fctx.clearRect(0, 0, 32, 32);
    // Green stem & cute leaves
    fctx.fillStyle = '#43a047';
    fctx.fillRect(14, 14, 4, 18);
    fctx.fillRect(9, 22, 5, 4);
    fctx.fillRect(18, 20, 5, 4);
    // Cheerful blossom petals
    fctx.fillStyle = petalHex;
    fctx.fillRect(11, 4, 10, 10);
    fctx.fillRect(7, 8, 18, 6);
    fctx.fillRect(12, 2, 8, 14);
    // Bright flower center
    fctx.fillStyle = centerHex;
    fctx.fillRect(13, 8, 6, 6);
    return new THREE.MeshLambertMaterial({
      map: toTexture(fc),
      transparent: true,
      alphaTest: 0.3,
      side: THREE.DoubleSide,
    });
  };

  // Braided climbing rope (transparent background, warm golden fiber)
  const [rc, rctx] = makeCanvas(32);
  rctx.clearRect(0, 0, 32, 32);
  rctx.fillStyle = '#c89d54';
  rctx.fillRect(12, 0, 8, 32);
  rctx.fillStyle = '#8d6e3f';
  for (let y = 0; y < 32; y += 6) {
    rctx.fillRect(12, y, 4, 3);
    rctx.fillRect(16, y + 3, 4, 3);
  }

  // Cozy quilted sleeping bag (top with soft cream pillow + indigo blanket)
  const [sbt, sbtctx] = makeCanvas(32);
  sbtctx.fillStyle = '#5c6bc0';
  sbtctx.fillRect(0, 0, 32, 32);
  sbtctx.fillStyle = '#7986cb';
  for (let y = 12; y < 30; y += 6) {
    sbtctx.fillRect(2, y, 28, 3);
  }
  sbtctx.fillStyle = '#fff9c4';
  sbtctx.fillRect(4, 2, 24, 9);
  sbtctx.strokeStyle = '#3f51b5';
  sbtctx.lineWidth = 2;
  sbtctx.strokeRect(1, 1, 30, 30);

  const [sbs, sbsctx] = makeCanvas(32);
  sbsctx.fillStyle = '#3f51b5';
  sbsctx.fillRect(0, 0, 32, 32);
  sbsctx.fillStyle = '#c5cae9';
  sbsctx.fillRect(0, 0, 32, 8);

  // Cobweb
  const [webc, webctx] = makeCanvas(64);
  webctx.clearRect(0, 0, 64, 64);
  webctx.strokeStyle = 'rgba(255,255,255,0.85)';
  webctx.lineWidth = 1.5;
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    webctx.beginPath();
    webctx.moveTo(32, 32);
    webctx.lineTo(32 + Math.cos(a) * 30, 32 + Math.sin(a) * 30);
    webctx.stroke();
  }
  for (const r of [10, 19, 28]) {
    webctx.beginPath();
    for (let i = 0; i <= 8; i++) {
      const a = (i * Math.PI) / 4;
      const px = 32 + Math.cos(a) * r;
      const py = 32 + Math.sin(a) * r;
      if (i === 0) webctx.moveTo(px, py);
      else webctx.lineTo(px, py);
    }
    webctx.stroke();
  }

  const fountainTop = new THREE.MeshLambertMaterial({ map: toTexture(ftc), vertexColors: true });
  const fountainSide = new THREE.MeshLambertMaterial({ map: toTexture(fsc), vertexColors: true });

  return {
    grassTop: new THREE.MeshLambertMaterial({ map: toTexture(gt), vertexColors: true }),
    grassSide: new THREE.MeshLambertMaterial({ map: toTexture(gs), vertexColors: true }),
    dirt: new THREE.MeshLambertMaterial({ map: toTexture(dc), vertexColors: true }),
    sand: new THREE.MeshLambertMaterial({ map: toTexture(sc), vertexColors: true }),
    stone: new THREE.MeshLambertMaterial({ map: toTexture(stc), vertexColors: true }),
    cloud: new THREE.MeshLambertMaterial({
      map: toTexture(clc),
      emissive: 0x222630,
      emissiveIntensity: 0.12,
      vertexColors: true,
    }),
    fountainTop,
    fountainSide,
    water: fountainTop,
    waterFlow: new THREE.MeshLambertMaterial({
      map: toTexture(wfc),
      transparent: true,
      opacity: 0.68,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
    woodTop: new THREE.MeshLambertMaterial({ map: toTexture(wt), vertexColors: true }),
    woodSide: new THREE.MeshLambertMaterial({ map: toTexture(ws), vertexColors: true }),
    woodBlock: new THREE.MeshLambertMaterial({ map: toTexture(wbc), vertexColors: true }),
    woodPainted: new THREE.MeshLambertMaterial({ map: toTexture(wpc), vertexColors: true }),
    woodWall: new THREE.MeshLambertMaterial({ map: toTexture(wwc), vertexColors: true }),
    woodWallPainted: new THREE.MeshLambertMaterial({ map: toTexture(wwpc), vertexColors: true }),
    woodWindow: new THREE.MeshLambertMaterial({
      map: toTexture(winc),
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
      vertexColors: true,
    }),
    woodWindowPainted: new THREE.MeshLambertMaterial({
      map: toTexture(winpc),
      transparent: true,
      opacity: 0.92,
      side: THREE.DoubleSide,
      vertexColors: true,
    }),
    woodDoor: new THREE.MeshLambertMaterial({
      map: toTexture(drlc),
      side: THREE.DoubleSide,
      vertexColors: true,
    }),
    woodDoorLower: new THREE.MeshLambertMaterial({
      map: toTexture(drlc),
      side: THREE.DoubleSide,
      vertexColors: true,
    }),
    woodDoorLowerRight: new THREE.MeshLambertMaterial({
      map: toTexture(drlrc),
      side: THREE.DoubleSide,
      vertexColors: true,
    }),
    woodDoorUpper: new THREE.MeshLambertMaterial({
      map: toTexture(druc),
      side: THREE.DoubleSide,
      vertexColors: true,
    }),
    woodDoorLowerPainted: new THREE.MeshLambertMaterial({
      map: toTexture(drlpc),
      side: THREE.DoubleSide,
      vertexColors: true,
    }),
    woodDoorLowerRightPainted: new THREE.MeshLambertMaterial({
      map: toTexture(drlrpc),
      side: THREE.DoubleSide,
      vertexColors: true,
    }),
    woodDoorUpperPainted: new THREE.MeshLambertMaterial({
      map: toTexture(drupc),
      side: THREE.DoubleSide,
      vertexColors: true,
    }),
    windowGlass: new THREE.MeshLambertMaterial({
      map: toTexture(glc),
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
      side: THREE.DoubleSide,
      vertexColors: true,
    }),
    woodStairs: new THREE.MeshLambertMaterial({ map: toTexture(stwc), vertexColors: true }),
    woodStairsPainted: new THREE.MeshLambertMaterial({ map: toTexture(stwpc), vertexColors: true }),
    woodFrame: new THREE.MeshLambertMaterial({ map: toTexture(wfc2), vertexColors: true }),
    woodFramePainted: new THREE.MeshLambertMaterial({ map: toTexture(wfpc), vertexColors: true }),
    leaves: new THREE.MeshLambertMaterial({
      map: toTexture(lvc),
      transparent: false,
      alphaTest: 0.4,
      side: THREE.DoubleSide,
      vertexColors: true,
    }),
    sapling: new THREE.MeshLambertMaterial({
      map: toTexture(spc),
      transparent: false,
      alphaTest: 0.3,
      side: THREE.DoubleSide,
    }),
    ladder: new THREE.MeshLambertMaterial({
      map: toTexture(lc),
      transparent: true,
      alphaTest: 0.25,
      side: THREE.DoubleSide,
      vertexColors: true,
    }),
    flowerRed: makeFlowerMat('#ef5350', '#ffeb3b'),
    flowerYellow: makeFlowerMat('#ffca28', '#ff8f00'),
    flowerBlue: makeFlowerMat('#42a5f5', '#e1f5fe'),
    flowerPurple: makeFlowerMat('#ab47bc', '#ffe082'),
    rope: new THREE.MeshLambertMaterial({
      map: toTexture(rc),
      transparent: true,
      alphaTest: 0.25,
      side: THREE.DoubleSide,
      vertexColors: true,
    }),
    sleepingBagTop: new THREE.MeshLambertMaterial({ map: toTexture(sbt), vertexColors: true }),
    sleepingBagSide: new THREE.MeshLambertMaterial({ map: toTexture(sbs), vertexColors: true }),
    web: new THREE.MeshBasicMaterial({
      map: toTexture(webc),
      transparent: true,
      opacity: 0.8,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
    cutaway: new THREE.MeshLambertMaterial({
      color: 0xb0bec5,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
    }),
    glowMushroom: new THREE.MeshBasicMaterial({
      color: 0xa7ffeb,
    }),
    fireflyLampGlass: new THREE.MeshBasicMaterial({
      color: 0xffe082,
    }),
  };
}
