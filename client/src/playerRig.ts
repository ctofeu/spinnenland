import * as THREE from 'three';
import type { FaceStyle, HatStyle, PlayerState } from '@shared/types';
import { createMiniFlowerMesh } from './itemMeshes';
import type { DemoIdeaKind } from './thoughtBubbles';

export interface PlayerRig {
  group: THREE.Group;
  bodyPivot: THREE.Group;
  upperBody: THREE.Group;
  bodyMat: THREE.MeshLambertMaterial;
  accentMat: THREE.MeshLambertMaterial;
  skinMat: THREE.MeshLambertMaterial;
  eyeMat: THREE.MeshBasicMaterial;
  leftLeg: THREE.Mesh;
  rightLeg: THREE.Mesh;
  leftArm: THREE.Mesh;
  rightArm: THREE.Mesh;
  silkFan: THREE.Group;
  lureFlower: THREE.Group;
  lureFlowerPetalMat: THREE.MeshBasicMaterial;
  lureFlowerCenterMat: THREE.MeshBasicMaterial;
  heldLamp: THREE.Group;
  heldMushroom: THREE.Group;
  sleepMotes?: THREE.Group;
  frozenHalo: THREE.Mesh;
  hatStyle: HatStyle;
  faceStyle: FaceStyle;
  currentOpacity: number;
  kneelBlend: number;
  waveUntilSec?: number;
  mineSwingUntilSec?: number;
  baseX?: number;
  baseY?: number;
  baseZ?: number;
  flightVelX?: number;
  flightVelZ?: number;
  flightTiltX?: number;
  flightTiltZ?: number;
  lastTrickSeq?: number;
  trickStartSec?: number;
  lastLureStage?: string;
  ideaBubble?: THREE.Sprite;
  ideaKind?: DemoIdeaKind | null;
  ideaShownAtSec?: number;
}

export function createPlayerRig(scene: THREE.Scene, p: PlayerState): PlayerRig {
  const group = new THREE.Group();
  const hatStyle: HatStyle = p.look.hatStyle ?? 'cap';
  const faceStyle: FaceStyle = p.look.faceStyle ?? 'smile';
  const skinColor = p.look.skinColor ?? '#ffdcb8';

  const bodyMat = new THREE.MeshLambertMaterial({ color: p.look.bodyColor, transparent: true, opacity: 1 });
  const accentMat = new THREE.MeshLambertMaterial({ color: p.look.accentColor, transparent: true, opacity: 1 });
  const skinMat = new THREE.MeshLambertMaterial({ color: skinColor, transparent: true, opacity: 1 });
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0x2a2018, transparent: true, opacity: 1 });

  // Center-of-mass pivot (y = 0.6) so frontflips & spins rotate around the body center, not the feet!
  const bodyPivot = new THREE.Group();
  bodyPivot.position.y = 0.6;
  const bodyOffset = new THREE.Group();
  bodyOffset.position.y = -0.6;
  bodyPivot.add(bodyOffset);
  group.add(bodyPivot);

  // Upper body pivot at hip (y = 0.34) for graceful kneeling without sinking into the ground!
  const upperBody = new THREE.Group();
  upperBody.position.y = 0.34;
  const upperOffset = new THREE.Group();
  upperOffset.position.y = -0.34;
  upperBody.add(upperOffset);
  bodyOffset.add(upperBody);

  // Total height = PLAYER_HEIGHT = 1.2 blocks
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.44, 0.28), bodyMat);
  torso.position.y = 0.56;
  torso.castShadow = true;
  upperOffset.add(torso);

  const head = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.4, 0.4), skinMat);
  head.position.y = 0.98;
  head.castShadow = true;
  upperOffset.add(head);

  if (hatStyle === 'cap') {
    const hat = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.12, 0.44), accentMat);
    hat.position.y = 1.16;
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.05, 0.18), accentMat);
    visor.position.set(0, 1.13, 0.24);
    upperOffset.add(hat, visor);
  } else if (hatStyle === 'crown') {
    const goldMat = new THREE.MeshLambertMaterial({ color: 0xffd54f, emissive: 0x5c3c00, emissiveIntensity: 0.25 });
    const band = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.1, 0.42), goldMat);
    band.position.y = 1.17;
    upperOffset.add(band);
    for (const sx of [-0.14, 0, 0.14]) {
      const tip = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.14, 4), goldMat);
      tip.position.set(sx, 1.27, 0.14);
      upperOffset.add(tip);
    }
  } else if (hatStyle === 'beanie') {
    const dome = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.2, 0.44), accentMat);
    dome.position.y = 1.2;
    const pom = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 8), bodyMat);
    pom.position.y = 1.34;
    upperOffset.add(dome, pom);
  } else if (hatStyle === 'ears') {
    const hat = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.1, 0.42), accentMat);
    hat.position.y = 1.16;
    const lEar = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.2, 0.09), accentMat);
    lEar.position.set(-0.15, 1.28, 0);
    lEar.rotation.z = 0.18;
    const rEar = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.2, 0.09), accentMat);
    rEar.position.set(0.15, 1.28, 0);
    rEar.rotation.z = -0.18;
    upperOffset.add(hat, lEar, rEar);
  }

  // Eyes on +Z front face
  const eyeGeo = new THREE.BoxGeometry(0.07, 0.08, 0.04);
  const lEye = new THREE.Mesh(eyeGeo, eyeMat);
  lEye.position.set(-0.09, 1.0, 0.2);
  const rEye = new THREE.Mesh(eyeGeo, eyeMat);
  rEye.position.set(0.09, 1.0, 0.2);
  upperOffset.add(lEye, rEye);

  if (faceStyle === 'glasses') {
    const gMat = new THREE.MeshBasicMaterial({ color: 0x37474f });
    const lFrame = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.11, 0.03), gMat);
    lFrame.position.set(-0.095, 1.0, 0.215);
    const rFrame = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.11, 0.03), gMat);
    rFrame.position.set(0.095, 1.0, 0.215);
    const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.03, 0.03), gMat);
    bridge.position.set(0, 1.01, 0.215);
    upperOffset.add(lFrame, rFrame, bridge);
  } else if (faceStyle === 'blush') {
    const blushMat = new THREE.MeshBasicMaterial({ color: 0xff8a80, transparent: true, opacity: 0.75 });
    const lb = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.045, 0.03), blushMat);
    lb.position.set(-0.14, 0.91, 0.2);
    const rb = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.045, 0.03), blushMat);
    rb.position.set(0.14, 0.91, 0.2);
    upperOffset.add(lb, rb);
  } else if (faceStyle === 'star') {
    const starMat = new THREE.MeshBasicMaterial({ color: 0xffca28 });
    const st = new THREE.Mesh(new THREE.OctahedronGeometry(0.055, 0), starMat);
    st.position.set(0.13, 0.91, 0.21);
    upperOffset.add(st);
  }

  const smile = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.03, 0.03), eyeMat);
  smile.position.set(0, 0.89, 0.2);
  upperOffset.add(smile);

  const legGeo = new THREE.BoxGeometry(0.16, 0.34, 0.18);
  const leftLeg = new THREE.Mesh(legGeo, accentMat);
  leftLeg.position.set(-0.11, 0.17, 0);
  leftLeg.castShadow = true;
  const rightLeg = new THREE.Mesh(legGeo, accentMat);
  rightLeg.position.set(0.11, 0.17, 0);
  rightLeg.castShadow = true;
  bodyOffset.add(leftLeg, rightLeg);

  const armGeo = new THREE.BoxGeometry(0.13, 0.36, 0.16);
  const leftArm = new THREE.Mesh(armGeo, bodyMat);
  leftArm.position.set(-0.31, 0.58, 0);
  const rightArm = new THREE.Mesh(armGeo, bodyMat);
  rightArm.position.set(0.31, 0.58, 0);

  // Cute 3D pleated Silk Fan held in right hand while flying
  const silkFan = new THREE.Group();
  const handleMat = new THREE.MeshLambertMaterial({ color: 0x8d6e63 });
  const fanHandle = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.22, 0.03), handleMat);
  fanHandle.position.set(0, 0.08, 0);
  silkFan.add(fanHandle);
  const fanBladeMat = new THREE.MeshLambertMaterial({
    color: 0xf3e5f5,
    emissive: 0x7e57c2,
    emissiveIntensity: 0.2,
    side: THREE.DoubleSide,
  });
  const bladeAngles = [-0.55, -0.28, 0, 0.28, 0.55];
  for (let i = 0; i < bladeAngles.length; i++) {
    const blade = new THREE.Mesh(
      new THREE.BoxGeometry(0.075, 0.28, i % 2 === 0 ? 0.018 : 0.012),
      fanBladeMat
    );
    const a = bladeAngles[i];
    blade.position.set(Math.sin(a) * 0.14, 0.18 + Math.cos(a) * 0.08, (i - 2) * 0.008);
    blade.rotation.z = -a;
    silkFan.add(blade);
  }
  silkFan.position.set(0, -0.18, 0.12);
  silkFan.rotation.x = 0.5;
  silkFan.visible = false;
  rightArm.add(silkFan);

  // Held 5-petal mini flower presented during kneeling spider luring animation
  const lureBuilt = createMiniFlowerMesh('red');
  const lureFlower = lureBuilt.group;
  const lureFlowerPetalMat = lureBuilt.petalMat;
  const lureFlowerCenterMat = lureBuilt.centerMat;
  lureFlower.position.set(0, -0.18, 0.14);
  lureFlower.rotation.x = Math.PI * 0.42;
  lureFlower.visible = false;
  rightArm.add(lureFlower);

  // Held permanent Firefly Lamp in hand
  const heldLamp = new THREE.Group();
  const lampFrameMat = new THREE.MeshLambertMaterial({ color: 0x5d4037 });
  const lampGlassMat = new THREE.MeshBasicMaterial({ color: 0xfff59d });
  const lampCore = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.22, 0.18), lampGlassMat);
  const lampCap = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.05, 0.24), lampFrameMat);
  lampCap.position.y = 0.12;
  const lampBase = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.05, 0.22), lampFrameMat);
  lampBase.position.y = -0.12;
  heldLamp.add(lampCore, lampCap, lampBase);
  heldLamp.position.set(0, -0.22, 0.14);
  heldLamp.visible = false;
  rightArm.add(heldLamp);

  // Held temporary glowing mushroom flashlight (25s)
  const heldMushroom = new THREE.Group();
  const mStem = new THREE.Mesh(
    new THREE.CylinderGeometry(0.04, 0.05, 0.18, 6),
    new THREE.MeshBasicMaterial({ color: 0xe0f2f1 })
  );
  const mCap = new THREE.Mesh(
    new THREE.SphereGeometry(0.12, 8, 6, 0, Math.PI * 2, 0, Math.PI * 0.55),
    new THREE.MeshBasicMaterial({ color: 0x64ffda })
  );
  mCap.position.y = 0.06;
  heldMushroom.add(mStem, mCap);
  heldMushroom.position.set(0, -0.18, 0.14);
  heldMushroom.visible = false;
  rightArm.add(heldMushroom);

  upperOffset.add(leftArm, rightArm);

  // Ice halo ring shown only when disconnected & frozen
  const haloGeo = new THREE.TorusGeometry(0.46, 0.04, 8, 24);
  haloGeo.rotateX(Math.PI / 2);
  const haloMat = new THREE.MeshBasicMaterial({ color: 0x80deea, transparent: true, opacity: 0.85 });
  const frozenHalo = new THREE.Mesh(haloGeo, haloMat);
  frozenHalo.position.y = 0.08;
  frozenHalo.visible = false;
  group.add(frozenHalo);

  scene.add(group);
  return {
    group,
    bodyPivot,
    upperBody,
    bodyMat,
    accentMat,
    skinMat,
    eyeMat,
    leftLeg,
    rightLeg,
    leftArm,
    rightArm,
    silkFan,
    lureFlower,
    lureFlowerPetalMat,
    lureFlowerCenterMat,
    heldLamp,
    heldMushroom,
    frozenHalo,
    hatStyle,
    faceStyle,
    currentOpacity: 1,
    kneelBlend: 0,
  };
}
