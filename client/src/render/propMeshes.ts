import * as THREE from 'three';
import type { Balloon, SpiderColor, SpiderHat, SpiderRole } from '@shared/types';
import { createSpiderHatMesh } from '../itemMeshes';

export interface SpiderRig {
  group: THREE.Group;
  legs: THREE.Mesh[];
  bodyMat: THREE.MeshLambertMaterial;
  hatStyle: SpiderHat;
  wantedBubble?: THREE.Sprite;
  wantedBubbleColor?: SpiderColor;
  grumpyBubble?: THREE.Sprite;
  carriedGroup?: THREE.Group;
  carriedKey?: string;
  workPropGroup?: THREE.Group;
  workPropRole?: SpiderRole;
  cocoonShell?: THREE.Mesh;
  escapeSwirl?: THREE.Mesh;
  threadMesh?: THREE.Mesh;
  tetherProgress: number;
}

export function createBoomerangMesh(): THREE.Group {
  const group = new THREE.Group();
  const woodMat = new THREE.MeshLambertMaterial({ color: 0xc68e53 });
  const tipMat = new THREE.MeshLambertMaterial({ color: 0xff7043 });
  const armA = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.08, 0.14), woodMat);
  armA.position.set(0.24, 0, 0.09);
  armA.rotation.y = -0.45;
  const armB = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.08, 0.14), woodMat);
  armB.position.set(-0.24, 0, 0.09);
  armB.rotation.y = 0.45;
  const tipA = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.09, 0.15), tipMat);
  tipA.position.set(0.49, 0, 0.2);
  tipA.rotation.y = -0.45;
  const tipB = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.09, 0.15), tipMat);
  tipB.position.set(-0.49, 0, 0.2);
  tipB.rotation.y = 0.45;
  group.add(armA, armB, tipA, tipB);
  return group;
}

export function createSpiderMesh(color: string, hat: SpiderHat = 'none'): SpiderRig {
  const group = new THREE.Group();
  // Apply yaw BEFORE pitch so climbing tilts head straight UP and belly flat against ANY wall face!
  group.rotation.order = 'YXZ';
  const bodyMat = new THREE.MeshLambertMaterial({ color });
  const legMat = new THREE.MeshLambertMaterial({ color: 0x3b2f42 });
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const pupilMat = new THREE.MeshBasicMaterial({ color: 0x1a1a1a });

  const body = new THREE.Mesh(new THREE.SphereGeometry(0.28, 12, 10), bodyMat);
  body.scale.set(1.1, 0.8, 1.25);
  body.position.y = 0.25;
  body.castShadow = true;
  group.add(body);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.2, 10, 8), bodyMat);
  head.position.set(0, 0.27, 0.28);
  group.add(head);

  for (const side of [-1, 1]) {
    const e = new THREE.Mesh(new THREE.SphereGeometry(0.065, 8, 8), eyeMat);
    e.position.set(side * 0.09, 0.32, 0.44);
    const p = new THREE.Mesh(new THREE.SphereGeometry(0.032, 6, 6), pupilMat);
    p.position.set(side * 0.09, 0.32, 0.495);
    group.add(e, p);
  }

  const legs: THREE.Mesh[] = [];
  for (let i = 0; i < 4; i++) {
    for (const side of [-1, 1]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.05, 0.05), legMat);
      const zOff = (i - 1.5) * 0.14;
      leg.position.set(side * 0.34, 0.17, zOff + 0.05);
      leg.rotation.z = side * -0.45;
      group.add(leg);
      legs.push(leg);
    }
  }

  if (hat !== 'none') {
    group.add(createSpiderHatMesh(hat));
  }

  return { group, legs, bodyMat, hatStyle: hat, tetherProgress: 0 };
}

export function createBalloonMesh(b: Balloon): THREE.Group {
  const group = new THREE.Group();
  const isSilk = b.kind === 'silk';
  const radius = isSilk ? 0.52 : 0.42;

  const orbMat = new THREE.MeshLambertMaterial({
    color: b.color,
    emissive: isSilk ? new THREE.Color(0x311b92) : new THREE.Color(0x000000),
    emissiveIntensity: isSilk ? 0.18 : 0,
  });
  const orb = new THREE.Mesh(new THREE.SphereGeometry(radius, 18, 16), orbMat);
  orb.scale.set(1, 1.15, 1);
  orb.castShadow = true;
  group.add(orb);

  const trimColor = b.accentColor ?? b.color;
  const trimMat = new THREE.MeshLambertMaterial({ color: trimColor });
  const band = new THREE.Mesh(new THREE.TorusGeometry(radius * 0.96, 0.032, 6, 20), trimMat);
  band.rotation.x = Math.PI / 2;
  group.add(band);

  const knot = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.12, 8), trimMat);
  knot.position.y = -radius * 1.15;
  group.add(knot);

  // Clean vertical rope down to a wooden handlebar grip (Seil-Griffstange, no brown basket!)
  const ropeLen = 0.62;
  const ropeTopY = -radius * 1.15 - 0.04;
  const stringGeo = new THREE.CylinderGeometry(0.018, 0.018, ropeLen, 6);
  const stringMat = new THREE.MeshBasicMaterial({ color: 0xf5f5f5 });
  const string = new THREE.Mesh(stringGeo, stringMat);
  string.position.y = ropeTopY - ropeLen * 0.5;
  group.add(string);

  const gripY = ropeTopY - ropeLen - 0.02;
  // Two short diagonal V-ropes spreading out to the handlebar ends
  const vGeo = new THREE.CylinderGeometry(0.013, 0.013, 0.34, 6);
  for (const side of [-1, 1]) {
    const vRope = new THREE.Mesh(vGeo, stringMat);
    vRope.position.set(side * 0.12, gripY + 0.12, 0);
    vRope.rotation.z = side * 0.72;
    group.add(vRope);
  }

  const grip = new THREE.Mesh(
    new THREE.CylinderGeometry(0.032, 0.032, 0.66, 8),
    new THREE.MeshLambertMaterial({ color: 0xc69766 })
  );
  grip.rotation.z = Math.PI / 2;
  grip.position.y = gripY;
  group.add(grip);

  return group;
}
