import * as THREE from 'three';
import { SPIDER_COLOR_HEX } from '@shared/constants';
import type { ItemType, SpiderColor, SpiderHat, SpiderRole } from '@shared/types';

export function disposeObjectTree(root: THREE.Object3D): void {
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh || obj instanceof THREE.Line) {
      obj.geometry.dispose();
      if (Array.isArray(obj.material)) {
        for (const m of obj.material) m.dispose();
      } else if (obj.material) {
        obj.material.dispose();
      }
    }
  });
}

/**
 * Unmistakable, high-silhouette 3D spider hats so every role reads instantly
 * from above, behind, and side views.
 */
export function createSpiderHatMesh(hat: SpiderHat): THREE.Group {
  const g = new THREE.Group();

  if (hat === 'beret') {
    // Painter's tilted wine-red beret + diagonal brush with bright cyan bristles
    const beretMat = new THREE.MeshLambertMaterial({ color: 0xc62828 });
    const bandMat = new THREE.MeshLambertMaterial({ color: 0x7f1d1d });
    const dome = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.19, 0.12, 12), beretMat);
    dome.position.set(0.03, 0.46, 0.14);
    dome.rotation.z = -0.26;
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.185, 0.025, 6, 14), bandMat);
    band.rotation.x = Math.PI / 2;
    band.rotation.z = -0.26;
    band.position.set(0.02, 0.41, 0.14);
    const stem = new THREE.Mesh(new THREE.SphereGeometry(0.04, 8, 8), beretMat);
    stem.position.set(0.055, 0.54, 0.14);
    // Tiny paintbrush tucked diagonally into the beret
    const brushGroup = new THREE.Group();
    brushGroup.position.set(-0.18, 0.52, 0.18);
    brushGroup.rotation.z = 0.65;
    brushGroup.rotation.x = 0.25;
    const handle = new THREE.Mesh(
      new THREE.CylinderGeometry(0.022, 0.016, 0.34, 6),
      new THREE.MeshLambertMaterial({ color: 0xb98048 })
    );
    const ferrule = new THREE.Mesh(
      new THREE.CylinderGeometry(0.026, 0.024, 0.06, 6),
      new THREE.MeshLambertMaterial({ color: 0xcfd8dc })
    );
    ferrule.position.y = 0.17;
    const bristles = new THREE.Mesh(
      new THREE.ConeGeometry(0.042, 0.1, 8),
      new THREE.MeshBasicMaterial({ color: 0x29b6f6 })
    );
    bristles.position.y = 0.24;
    brushGroup.add(handle, ferrule, bristles);
    g.add(dome, band, stem, brushGroup);
  } else if (hat === 'cap') {
    // Wide-brimmed explorer/climber hat with braided hemp rope band
    const hatMat = new THREE.MeshLambertMaterial({ color: 0xc59b6d });
    const ropeMat = new THREE.MeshLambertMaterial({ color: 0xf5e6ca });
    const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.37, 0.04, 14), hatMat);
    brim.position.set(0, 0.41, 0.17);
    const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 0.18, 12), hatMat);
    crown.position.set(0, 0.5, 0.17);
    const ropeBand = new THREE.Mesh(new THREE.TorusGeometry(0.21, 0.032, 6, 16), ropeMat);
    ropeBand.rotation.x = Math.PI / 2;
    ropeBand.position.set(0, 0.44, 0.17);
    g.add(brim, crown, ropeBand);
  } else if (hat === 'hardhat') {
    // Bold safety-yellow construction helmet with glowing front headlamp
    const mat = new THREE.MeshLambertMaterial({ color: 0xffca28 });
    const ridgeMat = new THREE.MeshLambertMaterial({ color: 0xffa000 });
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(0.23, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.56),
      mat
    );
    dome.position.set(0, 0.42, 0.16);
    const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.27, 0.042, 12), ridgeMat);
    brim.position.set(0, 0.42, 0.18);
    const ridge = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.08, 0.34), ridgeMat);
    ridge.position.set(0, 0.62, 0.16);
    // Front headlamp housing + bright glowing lens
    const lampBody = new THREE.Mesh(
      new THREE.BoxGeometry(0.13, 0.1, 0.09),
      new THREE.MeshLambertMaterial({ color: 0x37474f })
    );
    lampBody.position.set(0, 0.52, 0.37);
    const lampLens = new THREE.Mesh(
      new THREE.CylinderGeometry(0.044, 0.044, 0.03, 10),
      new THREE.MeshBasicMaterial({ color: 0xfff9c4 })
    );
    lampLens.rotation.x = Math.PI / 2;
    lampLens.position.set(0, 0.52, 0.415);
    g.add(dome, brim, ridge, lampBody, lampLens);
  } else if (hat === 'goggles') {
    // Brown leather aviator cap with earflaps, gold cyan-lens goggles, & colorful top mini-propeller
    const leatherMat = new THREE.MeshLambertMaterial({ color: 0x6d4c41 });
    const capDome = new THREE.Mesh(
      new THREE.SphereGeometry(0.22, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.58),
      leatherMat
    );
    capDome.position.set(0, 0.41, 0.17);
    for (const sx of [-1, 1]) {
      const flap = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.15, 0.14), leatherMat);
      flap.position.set(sx * 0.21, 0.36, 0.16);
      flap.rotation.z = sx * -0.18;
      g.add(flap);
    }
    const band = new THREE.Mesh(
      new THREE.BoxGeometry(0.42, 0.06, 0.26),
      new THREE.MeshLambertMaterial({ color: 0x4e342e })
    );
    band.position.set(0, 0.45, 0.22);
    const lensMat = new THREE.MeshLambertMaterial({
      color: 0x80deea,
      emissive: 0x00838f,
      emissiveIntensity: 0.35,
    });
    const rimMat = new THREE.MeshLambertMaterial({ color: 0xffb300 });
    for (const sx of [-0.11, 0.11]) {
      const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.095, 0.07, 12), rimMat);
      rim.rotation.x = Math.PI / 2;
      rim.position.set(sx, 0.47, 0.36);
      const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.068, 0.08, 12), lensMat);
      lens.rotation.x = Math.PI / 2;
      lens.position.set(sx, 0.47, 0.365);
      g.add(rim, lens);
    }
    // Colorful top mini-propeller so the balloon aviator is unmistakable from every angle
    const mast = new THREE.Mesh(
      new THREE.CylinderGeometry(0.022, 0.022, 0.1, 6),
      rimMat
    );
    mast.position.set(0, 0.65, 0.17);
    const propBlade = new THREE.Mesh(
      new THREE.BoxGeometry(0.42, 0.025, 0.075),
      new THREE.MeshLambertMaterial({ color: 0xef5350 })
    );
    propBlade.position.set(0, 0.71, 0.17);
    propBlade.rotation.y = 0.45;
    const hub = new THREE.Mesh(new THREE.SphereGeometry(0.048, 8, 8), rimMat);
    hub.position.set(0, 0.715, 0.17);
    g.add(capDome, band, mast, propBlade, hub);
  } else if (hat === 'bow') {
    // Fuller vibrant magenta-pink ribbon bow with trailing tails
    const bowMat = new THREE.MeshLambertMaterial({ color: 0xff4081 });
    const knotMat = new THREE.MeshLambertMaterial({ color: 0xf48fb1 });
    const lLoop = new THREE.Mesh(new THREE.BoxGeometry(0.21, 0.13, 0.09), bowMat);
    lLoop.position.set(-0.13, 0.5, 0.16);
    lLoop.rotation.z = 0.28;
    const rLoop = new THREE.Mesh(new THREE.BoxGeometry(0.21, 0.13, 0.09), bowMat);
    rLoop.position.set(0.13, 0.5, 0.16);
    rLoop.rotation.z = -0.28;
    const knot = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 8), knotMat);
    knot.position.set(0, 0.5, 0.19);
    const lTail = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.17, 0.04), bowMat);
    lTail.position.set(-0.08, 0.4, 0.11);
    lTail.rotation.z = 0.35;
    const rTail = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.17, 0.04), bowMat);
    rTail.position.set(0.08, 0.4, 0.11);
    rTail.rotation.z = -0.35;
    g.add(lLoop, rLoop, knot, lTail, rTail);
  } else if (hat === 'nightcap') {
    // Tall indigo curved sleeping cap with fluffy white cuff & larger pom-pom
    const mat = new THREE.MeshLambertMaterial({ color: 0x5c6bc0 });
    const whiteMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const cuff = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.048, 8, 16), whiteMat);
    cuff.rotation.x = Math.PI / 2;
    cuff.position.set(0, 0.43, 0.15);
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.42, 10), mat);
    cone.position.set(0, 0.6, 0.08);
    cone.rotation.x = -0.48;
    const pom = new THREE.Mesh(new THREE.SphereGeometry(0.085, 8, 8), whiteMat);
    pom.position.set(0, 0.75, -0.1);
    g.add(cuff, cone, pom);
  } else if (hat === 'droplet') {
    // Wide, low stone fountain basin with cyan water pool & 3 arched spraying water jets (distinct from tall nightcap!)
    const basinMat = new THREE.MeshLambertMaterial({ color: 0x90a4ae });
    const waterMat = new THREE.MeshBasicMaterial({ color: 0x29b6f6 });
    const sprayMat = new THREE.MeshBasicMaterial({ color: 0x80deea });
    const foamMat = new THREE.MeshBasicMaterial({ color: 0xe0f7fa });
    const basin = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.19, 0.08, 12), basinMat);
    basin.position.set(0, 0.43, 0.17);
    const pool = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.03, 12), waterMat);
    pool.position.set(0, 0.47, 0.17);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.025, 6, 14), basinMat);
    rim.rotation.x = Math.PI / 2;
    rim.position.set(0, 0.47, 0.17);
    g.add(basin, pool, rim);
    for (let i = 0; i < 3; i++) {
      const a = (i * Math.PI * 2) / 3 + 0.3;
      const jetGroup = new THREE.Group();
      jetGroup.position.set(0, 0.48, 0.17);
      jetGroup.rotation.y = a;
      const arc = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.02, 6, 12, Math.PI), sprayMat);
      arc.position.set(0.11, 0.01, 0);
      const drop = new THREE.Mesh(new THREE.SphereGeometry(0.038, 7, 6), foamMat);
      drop.position.set(0.22, 0.01, 0);
      jetGroup.add(arc, drop);
      g.add(jetGroup);
    }
  } else if (hat === 'glow_halo') {
    // Soft glowing teal firefly halo with golden star
    const haloMat = new THREE.MeshBasicMaterial({ color: 0xa7ffeb, transparent: true, opacity: 0.9 });
    const halo = new THREE.Mesh(new THREE.TorusGeometry(0.21, 0.034, 8, 18), haloMat);
    halo.rotation.x = Math.PI / 2;
    halo.position.set(0, 0.56, 0.12);
    const star = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.08, 0),
      new THREE.MeshBasicMaterial({ color: 0xffee58 })
    );
    star.position.set(0, 0.62, 0.3);
    g.add(halo, star);
  }
  return g;
}

/** Recognizable 5-petal mini flower with green stem & two leaves. */
export function createMiniFlowerMesh(
  color: SpiderColor
): { group: THREE.Group; petalMat: THREE.MeshBasicMaterial; centerMat: THREE.MeshBasicMaterial } {
  const group = new THREE.Group();
  const hex = SPIDER_COLOR_HEX[color];
  const stemMat = new THREE.MeshLambertMaterial({ color: 0x43a047 });
  const leafMat = new THREE.MeshLambertMaterial({ color: 0x66bb6a });
  const petalMat = new THREE.MeshBasicMaterial({ color: hex });
  const centerMat = new THREE.MeshBasicMaterial({
    color: color === 'yellow' ? 0xff8f00 : 0xffeb3b,
  });

  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.022, 0.28, 6), stemMat);
  stem.position.y = 0.14;
  group.add(stem);

  for (const sx of [-1, 1]) {
    const leaf = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.025, 0.05), leafMat);
    leaf.position.set(sx * 0.055, 0.11, 0);
    leaf.rotation.z = sx * 0.55;
    group.add(leaf);
  }

  const head = new THREE.Group();
  head.position.set(0, 0.29, 0);
  head.rotation.x = 0.45;
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const petal = new THREE.Mesh(new THREE.SphereGeometry(0.058, 7, 6), petalMat);
    petal.scale.set(1, 0.55, 1.35);
    petal.position.set(Math.sin(a) * 0.082, 0, Math.cos(a) * 0.082);
    petal.rotation.y = a;
    head.add(petal);
  }
  const center = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), centerMat);
  center.position.y = 0.022;
  head.add(center);
  group.add(head);

  return { group, petalMat, centerMat };
}

/** Stacked wooden logs with pale end-grain caps tied neatly with a white silk strap. */
export function createWoodStackMesh(logCount: number): THREE.Group {
  const g = new THREE.Group();
  const n = Math.max(0, Math.min(4, Math.floor(logCount)));
  if (n === 0) return g;

  const barkMat = new THREE.MeshLambertMaterial({ color: 0xb98048 });
  const endMat = new THREE.MeshLambertMaterial({ color: 0xe6c294 });
  const slots: [number, number][] = [
    [-0.085, 0.06],
    [0.085, 0.06],
    [-0.085, 0.175],
    [0.085, 0.175],
  ];
  for (let i = 0; i < n; i++) {
    const [lx, ly] = slots[i];
    const log = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.062, 0.34, 8), barkMat);
    log.rotation.x = Math.PI / 2;
    log.position.set(lx, ly, 0);
    g.add(log);
    for (const sz of [-0.172, 0.172]) {
      const cap = new THREE.Mesh(new THREE.CircleGeometry(0.058, 8), endMat);
      cap.position.set(lx, ly, sz);
      if (sz < 0) cap.rotation.y = Math.PI;
      g.add(cap);
    }
  }
  if (n >= 2) {
    const cord = new THREE.Mesh(
      new THREE.TorusGeometry(n >= 3 ? 0.165 : 0.13, 0.016, 6, 16),
      new THREE.MeshBasicMaterial({ color: 0xf5f5f5 })
    );
    cord.scale.set(1.08, n >= 3 ? 0.92 : 0.55, 1);
    cord.position.set(0, n >= 3 ? 0.118 : 0.06, 0);
    g.add(cord);
  }
  return g;
}

/** Bouquet bundle growing visibly from 1 to 4 distinct colored flowers. */
export function createBouquetBundleMesh(collectedCount: number): THREE.Group {
  const g = new THREE.Group();
  const colors: SpiderColor[] = ['red', 'yellow', 'blue', 'purple'];
  const n = Math.max(0, Math.min(4, Math.floor(collectedCount)));
  const offsets: [number, number, number][] = [
    [-0.08, 0, -0.28],
    [0.08, 0.03, 0.26],
    [-0.03, -0.08, 0.14],
    [0.04, -0.06, -0.18],
  ];
  for (let i = 0; i < n; i++) {
    const f = createMiniFlowerMesh(colors[i]);
    const [ox, oz, tilt] = offsets[i];
    f.group.position.set(ox, 0, oz);
    f.group.rotation.z = tilt;
    f.group.scale.setScalar(1.05);
    g.add(f.group);
  }
  if (n >= 2) {
    const tie = new THREE.Mesh(
      new THREE.TorusGeometry(0.065, 0.016, 6, 12),
      new THREE.MeshBasicMaterial({ color: 0xf48fb1 })
    );
    tie.rotation.x = Math.PI / 2;
    tie.position.y = 0.09;
    g.add(tie);
  }
  return g;
}

/** Builds a charming, immediately recognizable 3D miniature for every handed-off or carried item. */
export function createMiniItemMesh(item: ItemType): THREE.Group {
  const g = new THREE.Group();

  switch (item) {
    case 'flower_red':
    case 'flower_yellow':
    case 'flower_blue':
    case 'flower_purple': {
      const c = item.slice(7) as SpiderColor;
      const fl = createMiniFlowerMesh(c);
      fl.group.scale.setScalar(1.32);
      g.add(fl.group);
      return g;
    }

    case 'glow_mushroom': {
      const stem = new THREE.Mesh(
        new THREE.CylinderGeometry(0.045, 0.055, 0.2, 8),
        new THREE.MeshBasicMaterial({ color: 0xe0f2f1 })
      );
      stem.position.y = 0.1;
      const cap = new THREE.Mesh(
        new THREE.SphereGeometry(0.14, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.56),
        new THREE.MeshBasicMaterial({ color: 0x64ffda })
      );
      cap.position.y = 0.17;
      g.add(stem, cap);
      const spotMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
      for (const [sx, sy, sz] of [
        [-0.06, 0.25, 0.07],
        [0.07, 0.23, 0.06],
        [0, 0.29, -0.04],
      ]) {
        const sp = new THREE.Mesh(new THREE.SphereGeometry(0.026, 6, 6), spotMat);
        sp.position.set(sx, sy, sz);
        g.add(sp);
      }
      return g;
    }

    case 'wood':
      return createWoodStackMesh(4);

    case 'web_trampoline': {
      const frameMat = new THREE.MeshLambertMaterial({ color: 0x8d5b32 });
      const webMat = new THREE.MeshBasicMaterial({ color: 0xf5f5f5 });
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.028, 6, 16), frameMat);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = 0.1;
      g.add(ring);
      for (let i = 0; i < 4; i++) {
        const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.015, 0.02), webMat);
        spoke.position.y = 0.1;
        spoke.rotation.y = (i * Math.PI) / 4;
        g.add(spoke);
      }
      const inner = new THREE.Mesh(new THREE.TorusGeometry(0.095, 0.012, 6, 12), webMat);
      inner.rotation.x = Math.PI / 2;
      inner.position.y = 0.1;
      g.add(inner);
      return g;
    }

    case 'paint_base':
    case 'paint_red':
    case 'paint_yellow':
    case 'paint_blue':
    case 'paint_purple': {
      const paintHex =
        item === 'paint_base'
          ? 0xfaf6ee
          : item === 'paint_red'
          ? 0xef5350
          : item === 'paint_yellow'
          ? 0xffca28
          : item === 'paint_blue'
          ? 0x42a5f5
          : 0xab47bc;
      const bucket = new THREE.Mesh(
        new THREE.CylinderGeometry(0.13, 0.11, 0.22, 12),
        new THREE.MeshLambertMaterial({ color: 0xcfd8dc })
      );
      bucket.position.y = 0.11;
      const surface = new THREE.Mesh(
        new THREE.CylinderGeometry(0.115, 0.115, 0.03, 12),
        new THREE.MeshBasicMaterial({ color: paintHex })
      );
      surface.position.y = 0.21;
      const rim = new THREE.Mesh(
        new THREE.TorusGeometry(0.13, 0.018, 6, 14),
        new THREE.MeshLambertMaterial({ color: 0x90a4ae })
      );
      rim.rotation.x = Math.PI / 2;
      rim.position.y = 0.22;
      const handle = new THREE.Mesh(
        new THREE.TorusGeometry(0.135, 0.012, 6, 14, Math.PI),
        new THREE.MeshLambertMaterial({ color: 0x607d8b })
      );
      handle.position.y = 0.21;
      const stick = new THREE.Mesh(
        new THREE.BoxGeometry(0.03, 0.26, 0.018),
        new THREE.MeshLambertMaterial({ color: 0xc68e53 })
      );
      stick.position.set(0.04, 0.27, 0);
      stick.rotation.z = -0.35;
      g.add(bucket, surface, rim, handle, stick);
      return g;
    }

    case 'rope': {
      const ropeMat = new THREE.MeshLambertMaterial({ color: 0xd7b377 });
      for (let i = 0; i < 3; i++) {
        const coil = new THREE.Mesh(new THREE.TorusGeometry(0.12 - i * 0.015, 0.032, 6, 14), ropeMat);
        coil.rotation.x = Math.PI / 2;
        coil.position.y = 0.05 + i * 0.055;
        g.add(coil);
      }
      const tail = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.2, 6), ropeMat);
      tail.position.set(0.13, 0.09, 0.05);
      tail.rotation.z = -0.5;
      g.add(tail);
      return g;
    }

    case 'silk_fan': {
      const handle = new THREE.Mesh(
        new THREE.CylinderGeometry(0.024, 0.03, 0.14, 6),
        new THREE.MeshLambertMaterial({ color: 0x8d5b32 })
      );
      handle.position.y = 0.07;
      g.add(handle);
      const bladeMat = new THREE.MeshBasicMaterial({ color: 0xfff8e1, side: THREE.DoubleSide });
      const angles = [-0.72, -0.36, 0, 0.36, 0.72];
      for (let i = 0; i < angles.length; i++) {
        const a = angles[i];
        const blade = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.26, 0.016), bladeMat);
        blade.position.set(Math.sin(a) * 0.13, 0.2 + Math.cos(a) * 0.06, (i - 2) * 0.008);
        blade.rotation.z = -a;
        g.add(blade);
      }
      return g;
    }

    case 'sleeping_bag': {
      const body = new THREE.Mesh(
        new THREE.CylinderGeometry(0.11, 0.11, 0.34, 12),
        new THREE.MeshLambertMaterial({ color: 0x5c6bc0 })
      );
      body.rotation.z = Math.PI / 2;
      body.position.y = 0.11;
      const cuff = new THREE.Mesh(
        new THREE.CylinderGeometry(0.114, 0.114, 0.09, 12),
        new THREE.MeshLambertMaterial({ color: 0xf5f5f5 })
      );
      cuff.rotation.z = Math.PI / 2;
      cuff.position.set(0.11, 0.11, 0);
      const strapMat = new THREE.MeshLambertMaterial({ color: 0xffd54f });
      for (const sx of [-0.08, 0.05]) {
        const strap = new THREE.Mesh(new THREE.TorusGeometry(0.116, 0.015, 6, 14), strapMat);
        strap.rotation.y = Math.PI / 2;
        strap.position.set(sx, 0.11, 0);
        g.add(strap);
      }
      g.add(body, cuff);
      return g;
    }

    case 'silk_balloon': {
      const orbMat = new THREE.MeshLambertMaterial({
        color: 0xba68c8,
        emissive: 0x4a148c,
        emissiveIntensity: 0.2,
      });
      const orb = new THREE.Mesh(new THREE.SphereGeometry(0.15, 12, 10), orbMat);
      orb.scale.set(1, 1.15, 1);
      orb.position.y = 0.27;
      const knot = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.05, 6), orbMat);
      knot.position.y = 0.1;
      const string = new THREE.Mesh(
        new THREE.CylinderGeometry(0.009, 0.009, 0.1, 6),
        new THREE.MeshBasicMaterial({ color: 0xf5f5f5 })
      );
      string.position.y = 0.045;
      const basket = new THREE.Mesh(
        new THREE.CylinderGeometry(0.06, 0.045, 0.06, 8),
        new THREE.MeshLambertMaterial({ color: 0xb97a45 })
      );
      basket.position.y = 0;
      g.add(orb, knot, string, basket);
      return g;
    }

    case 'water': {
      const bowl = new THREE.Mesh(
        new THREE.CylinderGeometry(0.17, 0.13, 0.12, 12),
        new THREE.MeshLambertMaterial({ color: 0x90a4ae })
      );
      bowl.position.y = 0.06;
      const pool = new THREE.Mesh(
        new THREE.CylinderGeometry(0.14, 0.14, 0.03, 12),
        new THREE.MeshBasicMaterial({ color: 0x4fc3f7 })
      );
      pool.position.y = 0.115;
      const jet = new THREE.Mesh(
        new THREE.CylinderGeometry(0.03, 0.05, 0.22, 8),
        new THREE.MeshBasicMaterial({ color: 0x80deea })
      );
      jet.position.y = 0.21;
      g.add(bowl, pool, jet);
      return g;
    }

    case 'firefly_lamp': {
      const frameMat = new THREE.MeshLambertMaterial({ color: 0x5d4037 });
      const core = new THREE.Mesh(
        new THREE.BoxGeometry(0.16, 0.2, 0.16),
        new THREE.MeshBasicMaterial({ color: 0xfff59d })
      );
      core.position.y = 0.14;
      const cap = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.045, 0.22), frameMat);
      cap.position.y = 0.26;
      const base = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.045, 0.2), frameMat);
      base.position.y = 0.025;
      const dotMat = new THREE.MeshBasicMaterial({ color: 0xffd54f });
      const d1 = new THREE.Mesh(new THREE.SphereGeometry(0.025, 6, 6), dotMat);
      d1.position.set(0.03, 0.16, 0.09);
      const d2 = new THREE.Mesh(new THREE.SphereGeometry(0.022, 6, 6), dotMat);
      d2.position.set(-0.04, 0.11, -0.09);
      g.add(core, cap, base, d1, d2);
      return g;
    }

    case 'flower_vase': {
      const vase = new THREE.Mesh(
        new THREE.CylinderGeometry(0.09, 0.11, 0.2, 10),
        new THREE.MeshLambertMaterial({ color: 0x90caf9 })
      );
      vase.position.y = 0.1;
      const rim = new THREE.Mesh(
        new THREE.TorusGeometry(0.088, 0.018, 6, 12),
        new THREE.MeshBasicMaterial({ color: 0xe3f2fd })
      );
      rim.rotation.x = Math.PI / 2;
      rim.position.y = 0.2;
      const bouquet = createBouquetBundleMesh(4);
      bouquet.position.y = 0.1;
      bouquet.scale.setScalar(0.95);
      g.add(vase, rim, bouquet);
      return g;
    }

    case 'sapling': {
      const trunk = new THREE.Mesh(
        new THREE.CylinderGeometry(0.028, 0.035, 0.18, 6),
        new THREE.MeshLambertMaterial({ color: 0x8d5b32 })
      );
      trunk.position.y = 0.09;
      const tuft = new THREE.Mesh(
        new THREE.SphereGeometry(0.11, 8, 6),
        new THREE.MeshLambertMaterial({ color: 0x66bb6a })
      );
      tuft.position.y = 0.22;
      g.add(trunk, tuft);
      return g;
    }

    default: {
      // Neat wrapped parcel fallback
      const box = new THREE.Mesh(
        new THREE.BoxGeometry(0.22, 0.22, 0.22),
        new THREE.MeshLambertMaterial({ color: 0xffd54f })
      );
      box.position.y = 0.11;
      const ribMat = new THREE.MeshBasicMaterial({ color: 0xff80ab });
      const r1 = new THREE.Mesh(new THREE.BoxGeometry(0.235, 0.04, 0.235), ribMat);
      r1.position.y = 0.11;
      const r2 = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.235, 0.235), ribMat);
      r2.position.y = 0.11;
      g.add(box, r1, r2);
      return g;
    }
  }
}

/**
 * Progressive role-specific 3D crafting station placed right in front of the working spider
 * so children immediately see WHAT each spider is building.
 */
export function createWorkStageProp(role: SpiderRole): THREE.Group {
  const g = new THREE.Group();

  if (role === 'woodcutter') {
    // Wood chips + planting sapling
    const chipMat = new THREE.MeshLambertMaterial({ color: 0xd7a86e });
    const chips = new THREE.Group();
    chips.name = 'chips';
    for (let i = 0; i < 4; i++) {
      const chip = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.045, 0.055), chipMat);
      chips.add(chip);
    }
    const sapling = createMiniItemMesh('sapling');
    sapling.name = 'sapling';
    sapling.visible = false;
    g.add(chips, sapling);
  } else if (role === 'trampoline') {
    const frame = new THREE.Mesh(
      new THREE.TorusGeometry(0.28, 0.032, 6, 16),
      new THREE.MeshLambertMaterial({ color: 0x8d5b32 })
    );
    frame.rotation.x = Math.PI / 2;
    frame.position.y = 0.1;
    g.add(frame);
    const webMat = new THREE.MeshBasicMaterial({ color: 0xf5f5f5 });
    for (let i = 0; i < 4; i++) {
      const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.018, 0.022), webMat);
      spoke.name = `strand_${i}`;
      spoke.position.y = 0.1;
      spoke.rotation.y = (i * Math.PI) / 4;
      spoke.visible = false;
      g.add(spoke);
    }
    const shuttle = new THREE.Mesh(
      new THREE.SphereGeometry(0.045, 8, 8),
      new THREE.MeshBasicMaterial({ color: 0xce93d8 })
    );
    shuttle.name = 'shuttle';
    shuttle.position.set(0.2, 0.18, 0);
    g.add(shuttle);
  } else if (role === 'rope') {
    const ropeMat = new THREE.MeshLambertMaterial({ color: 0xd7b377 });
    for (let i = 0; i < 3; i++) {
      const coil = new THREE.Mesh(new THREE.TorusGeometry(0.16 - i * 0.02, 0.038, 6, 14), ropeMat);
      coil.name = `coil_${i}`;
      coil.rotation.x = Math.PI / 2;
      coil.position.y = 0.05 + i * 0.075;
      coil.visible = false;
      g.add(coil);
    }
    const strand = new THREE.Mesh(
      new THREE.CylinderGeometry(0.018, 0.018, 0.28, 6),
      new THREE.MeshBasicMaterial({ color: 0xf5e6ca })
    );
    strand.name = 'strand';
    strand.position.y = 0.28;
    g.add(strand);
  } else if (role === 'fan') {
    const handle = new THREE.Mesh(
      new THREE.CylinderGeometry(0.028, 0.035, 0.16, 6),
      new THREE.MeshLambertMaterial({ color: 0x8d5b32 })
    );
    handle.position.y = 0.09;
    g.add(handle);
    const bladeMat = new THREE.MeshBasicMaterial({ color: 0xfff8e1 });
    const angles = [-0.72, -0.36, 0, 0.36, 0.72];
    for (let i = 0; i < angles.length; i++) {
      const a = angles[i];
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.32, 0.018), bladeMat);
      blade.name = `blade_${i}`;
      blade.position.set(Math.sin(a) * 0.15, 0.25 + Math.cos(a) * 0.07, (i - 2) * 0.01);
      blade.rotation.z = -a;
      blade.visible = false;
      g.add(blade);
    }
  } else if (role === 'sleeping_bag') {
    const roll = new THREE.Group();
    roll.name = 'roll';
    const body = new THREE.Mesh(
      new THREE.CylinderGeometry(0.14, 0.14, 0.42, 12),
      new THREE.MeshLambertMaterial({ color: 0x5c6bc0 })
    );
    body.rotation.z = Math.PI / 2;
    body.position.y = 0.14;
    const cuff = new THREE.Mesh(
      new THREE.CylinderGeometry(0.146, 0.146, 0.11, 12),
      new THREE.MeshLambertMaterial({ color: 0xf5f5f5 })
    );
    cuff.name = 'cuff';
    cuff.rotation.z = Math.PI / 2;
    cuff.position.set(0.13, 0.14, 0);
    cuff.visible = false;
    roll.add(body, cuff);
    g.add(roll);
  } else if (role === 'balloon') {
    const orbMat = new THREE.MeshLambertMaterial({
      color: 0xba68c8,
      emissive: 0x4a148c,
      emissiveIntensity: 0.2,
    });
    const orb = new THREE.Mesh(new THREE.SphereGeometry(0.24, 14, 12), orbMat);
    orb.name = 'orb';
    orb.position.y = 0.34;
    const basket = new THREE.Mesh(
      new THREE.CylinderGeometry(0.085, 0.065, 0.08, 8),
      new THREE.MeshLambertMaterial({ color: 0xb97a45 })
    );
    basket.name = 'basket';
    basket.position.y = 0.05;
    basket.visible = false;
    g.add(orb, basket);
  } else if (role === 'paint_base') {
    const bucket = new THREE.Mesh(
      new THREE.CylinderGeometry(0.18, 0.15, 0.25, 12),
      new THREE.MeshLambertMaterial({ color: 0xcfd8dc })
    );
    bucket.position.y = 0.125;
    const liquid = new THREE.Mesh(
      new THREE.CylinderGeometry(0.16, 0.16, 0.03, 12),
      new THREE.MeshBasicMaterial({ color: 0xfaf6ee })
    );
    liquid.position.y = 0.245;
    const stick = new THREE.Mesh(
      new THREE.BoxGeometry(0.038, 0.34, 0.022),
      new THREE.MeshLambertMaterial({ color: 0xc68e53 })
    );
    stick.name = 'stick';
    stick.position.set(0.06, 0.3, 0);
    stick.rotation.z = -0.22;
    const bubbles = new THREE.Group();
    bubbles.name = 'bubbles';
    const bMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.88 });
    for (let i = 0; i < 3; i++) {
      const b = new THREE.Mesh(new THREE.SphereGeometry(0.036, 7, 6), bMat);
      bubbles.add(b);
    }
    g.add(bucket, liquid, stick, bubbles);
  } else if (role === 'fountain') {
    const bowl = new THREE.Mesh(
      new THREE.CylinderGeometry(0.22, 0.17, 0.14, 12),
      new THREE.MeshLambertMaterial({ color: 0x90a4ae })
    );
    bowl.position.y = 0.07;
    const pool = new THREE.Mesh(
      new THREE.CylinderGeometry(0.185, 0.185, 0.03, 12),
      new THREE.MeshBasicMaterial({ color: 0x4fc3f7 })
    );
    pool.position.y = 0.135;
    const drops = new THREE.Group();
    drops.name = 'drops';
    const dMat = new THREE.MeshBasicMaterial({ color: 0x80deea });
    for (let i = 0; i < 4; i++) {
      const d = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.055, 0.055), dMat);
      drops.add(d);
    }
    g.add(bowl, pool, drops);
  } else if (role === 'firefly_lamp') {
    const frameMat = new THREE.MeshLambertMaterial({ color: 0x5d4037 });
    const glassMat = new THREE.MeshBasicMaterial({
      color: 0xfff59d,
      transparent: true,
      opacity: 0.25,
    });
    const glass = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.24, 0.2), glassMat);
    glass.name = 'glass';
    glass.position.y = 0.16;
    const cap = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.05, 0.26), frameMat);
    cap.position.y = 0.3;
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.05, 0.24), frameMat);
    base.position.y = 0.025;
    const firefly = new THREE.Mesh(
      new THREE.SphereGeometry(0.055, 8, 6),
      new THREE.MeshBasicMaterial({ color: 0xffee58 })
    );
    firefly.name = 'firefly';
    firefly.position.set(0.25, 0.35, 0);
    g.add(glass, cap, base, firefly);
  }

  return g;
}

/** Animates the progressive 3D crafting station in front of the working spider every frame. */
export function animateWorkStageProp(
  group: THREE.Group,
  role: SpiderRole,
  progress: number,
  timeSec: number,
  plantingPhase: 'pause' | 'plant' | null
): void {
  const p = Math.max(0, Math.min(1, progress));

  if (role === 'woodcutter') {
    const chips = group.getObjectByName('chips');
    const sapling = group.getObjectByName('sapling');
    if (plantingPhase === 'plant') {
      if (chips) chips.visible = false;
      if (sapling) {
        sapling.visible = true;
        const t = Math.max(0, Math.min(1, (p - 0.82) / 0.18));
        sapling.scale.setScalar(0.35 + t * 0.9);
        sapling.position.y = Math.abs(Math.sin(timeSec * 12)) * 0.04;
      }
    } else if (plantingPhase === 'pause') {
      if (chips) chips.visible = false;
      if (sapling) sapling.visible = false;
    } else {
      if (sapling) sapling.visible = false;
      if (chips) {
        chips.visible = true;
        for (let i = 0; i < chips.children.length; i++) {
          const c = chips.children[i];
          const t = (timeSec * 2.8 + i * 0.25) % 1;
          const a = i * 1.55 + Math.sin(timeSec * 3) * 0.3;
          c.position.set(
            Math.cos(a) * t * 0.28,
            0.12 + 4 * t * (1 - t) * 0.24,
            Math.sin(a) * t * 0.22
          );
          c.rotation.set(t * 5, t * 4, 0);
          c.scale.setScalar(1 - t * 0.45);
        }
      }
    }
  } else if (role === 'trampoline') {
    for (let i = 0; i < 4; i++) {
      const strand = group.getObjectByName(`strand_${i}`);
      if (strand) strand.visible = p >= (i + 1) * 0.22;
    }
    const shuttle = group.getObjectByName('shuttle');
    if (shuttle) {
      const a = timeSec * 5.2;
      shuttle.position.set(Math.cos(a) * 0.22, 0.16 + Math.abs(Math.sin(a * 2)) * 0.08, Math.sin(a) * 0.22);
    }
  } else if (role === 'rope') {
    for (let i = 0; i < 3; i++) {
      const coil = group.getObjectByName(`coil_${i}`);
      if (coil) coil.visible = p >= i * 0.32;
    }
    const strand = group.getObjectByName('strand');
    if (strand) {
      strand.rotation.y = timeSec * 6;
      strand.position.y = 0.24 + Math.sin(timeSec * 8) * 0.04;
    }
  } else if (role === 'fan') {
    for (let i = 0; i < 5; i++) {
      const blade = group.getObjectByName(`blade_${i}`);
      if (blade) blade.visible = p >= i * 0.18;
    }
    group.rotation.z = Math.sin(timeSec * 5.5) * 0.14;
  } else if (role === 'sleeping_bag') {
    const roll = group.getObjectByName('roll');
    const cuff = group.getObjectByName('cuff');
    if (roll) {
      const s = 0.55 + p * 0.52;
      roll.scale.set(s, s, s);
      roll.rotation.x = Math.sin(timeSec * 3.5) * 0.08;
    }
    if (cuff) cuff.visible = p >= 0.45;
  } else if (role === 'balloon') {
    const orb = group.getObjectByName('orb');
    const basket = group.getObjectByName('basket');
    if (orb) {
      const puff = 1 + Math.sin(timeSec * 7.5) * 0.07;
      const s = (0.25 + p * 0.8) * puff;
      orb.scale.set(s, s * 1.14, s);
      orb.position.y = 0.18 + s * 0.24;
    }
    if (basket) basket.visible = p >= 0.55;
  } else if (role === 'paint_base') {
    const stick = group.getObjectByName('stick');
    const bubbles = group.getObjectByName('bubbles');
    if (stick) {
      const a = timeSec * 5.5;
      stick.position.set(Math.cos(a) * 0.065, 0.3, Math.sin(a) * 0.065);
      stick.rotation.z = Math.sin(a) * 0.25;
      stick.rotation.x = Math.cos(a) * 0.2;
    }
    if (bubbles) {
      for (let i = 0; i < bubbles.children.length; i++) {
        const b = bubbles.children[i];
        const t = (timeSec * 1.8 + i * 0.33) % 1;
        b.position.set(Math.cos(i * 2.1) * 0.08, 0.25 + t * 0.24, Math.sin(i * 2.1) * 0.08);
        b.scale.setScalar((1 - t * 0.5) * (0.6 + p * 0.5));
      }
    }
  } else if (role === 'fountain') {
    const drops = group.getObjectByName('drops');
    if (drops) {
      const height = 0.14 + p * 0.32;
      for (let i = 0; i < drops.children.length; i++) {
        const d = drops.children[i];
        const t = (timeSec * (1.8 + p * 1.6) + i * 0.25) % 1;
        const a = (i / drops.children.length) * Math.PI * 2;
        d.position.set(
          Math.cos(a) * t * 0.18,
          0.14 + 4 * t * (1 - t) * height,
          Math.sin(a) * t * 0.18
        );
        d.scale.setScalar(0.85 - t * 0.3);
      }
    }
  } else if (role === 'firefly_lamp') {
    const glass = group.getObjectByName('glass') as THREE.Mesh | undefined;
    const firefly = group.getObjectByName('firefly');
    if (glass && glass.material instanceof THREE.MeshBasicMaterial) {
      glass.material.opacity = 0.22 + p * 0.72;
    }
    if (firefly) {
      const a = timeSec * 5.0;
      const r = Math.max(0, (1 - p) * 0.34);
      firefly.position.set(Math.cos(a) * r, 0.16 + Math.sin(a * 1.5) * 0.08 + (1 - p) * 0.16, Math.sin(a) * r);
    }
  }
}
