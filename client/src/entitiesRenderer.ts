import * as THREE from 'three';
import { PLAYER_HEIGHT, SPIDER_COLOR_HEX } from '@shared/constants';
import type {
  Balloon,
  BlockRotation,
  BoomerangProjectile,
  FaceStyle,
  Firefly,
  GlowCocoonState,
  HatStyle,
  ItemType,
  NightBalloonState,
  PersonalSpider,
  PlayerState,
  SpiderColor,
  SpiderHat,
  SpiderRole,
  WorldSpider,
} from '@shared/types';
import {
  animateWorkStageProp,
  createBouquetBundleMesh,
  createMiniFlowerMesh,
  createMiniItemMesh,
  createSpiderHatMesh,
  createWoodStackMesh,
  createWorkStageProp,
  disposeObjectTree,
} from './itemMeshes';
import type { VoxelMaterialSet } from './textures';

interface PlayerRig {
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
  lastTrickSeq?: number;
  trickStartSec?: number;
  lastLureStage?: string;
}

interface InteractionCue {
  obj: THREE.Object3D;
  isOwnedTree?: boolean;
  isItemArc?: boolean;
  kind: 'arc' | 'float_up' | 'orbit' | 'hover';
  startPos: THREE.Vector3;
  endPos: THREE.Vector3;
  startSec: number;
  durationSec: number;
  angle: number;
}

interface SpiderRig {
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
  threadMesh?: THREE.Mesh;
  tetherProgress: number;
}

interface FountainRig {
  group: THREE.Group;
  jet: THREE.Mesh;
  strength: 1 | 2 | 3;
  droplets: { mesh: THREE.Mesh; angle: number; radius: number; phaseOffset: number }[];
}

export class EntitiesRenderer {
  private scene: THREE.Scene;
  private players = new Map<string, PlayerRig>();
  private spiders = new Map<string, SpiderRig>();
  private balloons = new Map<string, THREE.Group>();
  private boomerangs = new Map<string, THREE.Group>();
  private fountains = new Map<string, FountainRig>();
  private wantedBubbleTextures = new Map<SpiderColor, THREE.CanvasTexture>();
  private wantedFlowerTimers = new Map<string, { color: SpiderColor; startSec: number; untilSec: number }>();
  private grumpyBubbleTexture: THREE.CanvasTexture | null = null;
  private grumpyTimers = new Map<string, { startSec: number; untilSec: number }>();
  private nightBalloonGroup: THREE.Group | null = null;
  private nightBalloonTether: THREE.Mesh | null = null;
  private nightBalloonPeg: THREE.Mesh | null = null;
  private glowCocoonGroup: THREE.Group | null = null;
  private fireflyMeshes = new Map<string, THREE.Group>();
  private fireflyCoreGeo = new THREE.SphereGeometry(0.07, 8, 6);
  private fireflyHaloGeo = new THREE.SphereGeometry(0.18, 8, 6);
  private glowCocoonWasOnGround = false;
  private glowCocoonLandedAtSec = -10;
  private glowCocoonInit = false;
  private activeCues: InteractionCue[] = [];
  private cueHeartGeo = new THREE.OctahedronGeometry(0.11, 0);
  private lastTimeSec = 0;

  private fountainJetGeo = new THREE.BoxGeometry(0.22, 0.7, 0.22);
  private fountainJetMat = new THREE.MeshBasicMaterial({ color: 0x80deea, transparent: true, opacity: 0.85 });
  private fountainDropGeo = new THREE.BoxGeometry(0.11, 0.11, 0.11);
  private fountainDropMatWhite = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.92 });
  private fountainDropMatAqua = new THREE.MeshBasicMaterial({ color: 0x80deea, transparent: true, opacity: 0.88 });

  private silkThreadGeo = new THREE.CylinderGeometry(0.018, 0.018, 1, 6);
  private silkThreadMat = new THREE.MeshBasicMaterial({ color: 0xf3e5f5, transparent: true, opacity: 0.9 });
  private tmpThreadStart = new THREE.Vector3();
  private tmpThreadEnd = new THREE.Vector3();
  private tmpThreadDelta = new THREE.Vector3();
  private readonly upVec = new THREE.Vector3(0, 1, 0);

  private ghostMesh: THREE.Group;
  private ghostFillMat: THREE.MeshBasicMaterial;
  private ghostEdgeMat: THREE.LineBasicMaterial;
  private ghostCubeShape: THREE.Group;
  private ghostStairsShape: THREE.Group;
  private ghostDoorShape: THREE.Group;
  private ghostWindowShape: THREE.Group;
  private ghostLadderShape: THREE.Group;
  private ghostTrampolineShape: THREE.Group;
  private moveMarker: THREE.Mesh;

  private raycaster = new THREE.Raycaster();
  private tmpCam = new THREE.Vector3();
  private tmpTarget = new THREE.Vector3();
  private tmpDir = new THREE.Vector3();

  constructor(scene: THREE.Scene, _materials: VoxelMaterialSet) {
    this.scene = scene;

    // Placement Ghost (green = valid, red = rejected/occupied) with directional 3D previews!
    this.ghostMesh = new THREE.Group();
    this.ghostFillMat = new THREE.MeshBasicMaterial({
      color: 0x4caf50,
      transparent: true,
      opacity: 0.35,
      depthWrite: false,
    });
    this.ghostEdgeMat = new THREE.LineBasicMaterial({ color: 0x2e7d32 });

    const makeBoxGhost = (w: number, h: number, d: number, px: number, py: number, pz: number) => {
      const grp = new THREE.Group();
      const g = new THREE.BoxGeometry(w, h, d);
      const fill = new THREE.Mesh(g, this.ghostFillMat);
      const edge = new THREE.LineSegments(new THREE.EdgesGeometry(g), this.ghostEdgeMat);
      grp.add(fill, edge);
      grp.position.set(px, py, pz);
      return grp;
    };

    this.ghostCubeShape = new THREE.Group();
    this.ghostCubeShape.add(makeBoxGhost(1.01, 1.01, 1.01, 0, 0, 0));

    // Stairs preview: high step sits on +Z for rotation 0
    this.ghostStairsShape = new THREE.Group();
    this.ghostStairsShape.add(makeBoxGhost(1.0, 0.5, 1.0, 0, -0.25, 0));
    this.ghostStairsShape.add(makeBoxGhost(1.0, 0.5, 0.5, 0, 0.25, 0.25));
    this.ghostStairsShape.visible = false;

    // 2-block-tall arched door preview (1.6 leaf + 0.4 rounded arch lintel frame)
    this.ghostDoorShape = new THREE.Group();
    this.ghostDoorShape.add(makeBoxGhost(0.78, 1.6, 0.14, 0, 0.3, 0));
    this.ghostDoorShape.add(makeBoxGhost(0.11, 2.0, 0.24, -0.445, 0.5, 0));
    this.ghostDoorShape.add(makeBoxGhost(0.11, 2.0, 0.24, 0.445, 0.5, 0));
    this.ghostDoorShape.add(makeBoxGhost(0.78, 0.4, 0.24, 0, 1.3, 0));
    this.ghostDoorShape.visible = false;

    // Window pane preview (matches 3D window frame thickness)
    this.ghostWindowShape = new THREE.Group();
    this.ghostWindowShape.add(makeBoxGhost(1.0, 1.0, 0.32, 0, 0, 0));
    this.ghostWindowShape.visible = false;

    // Ladder preview flush on -Z for rotation 0
    this.ghostLadderShape = new THREE.Group();
    this.ghostLadderShape.add(makeBoxGhost(0.9, 1.0, 0.08, 0, 0, -0.42));
    this.ghostLadderShape.visible = false;

    // 2×2 trampoline preview spanning (x..x+2, z..z+2)
    this.ghostTrampolineShape = new THREE.Group();
    this.ghostTrampolineShape.add(makeBoxGhost(2.0, 0.26, 2.0, 0.5, -0.32, 0.5));
    this.ghostTrampolineShape.visible = false;

    this.ghostMesh.add(
      this.ghostCubeShape,
      this.ghostStairsShape,
      this.ghostDoorShape,
      this.ghostWindowShape,
      this.ghostLadderShape,
      this.ghostTrampolineShape
    );
    this.ghostMesh.visible = false;
    this.scene.add(this.ghostMesh);

    // Click-to-move destination ring
    const ringGeo = new THREE.RingGeometry(0.24, 0.38, 24);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xffeb3b,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.moveMarker = new THREE.Mesh(ringGeo, ringMat);
    this.moveMarker.visible = false;
    this.scene.add(this.moveMarker);
  }

  getSmoothedPlayerPos(playerId: string): { x: number; y: number; z: number } | null {
    const rig = this.players.get(playerId);
    if (!rig) return null;
    return { x: rig.group.position.x, y: rig.group.position.y, z: rig.group.position.z };
  }

  getSmoothedSpiderPos(spiderId: string): { x: number; y: number; z: number } | null {
    const rig = this.spiders.get(spiderId);
    if (!rig) return null;
    return { x: rig.group.position.x, y: rig.group.position.y, z: rig.group.position.z };
  }

  setFountains(positions: { x: number; y: number; z: number; strength?: 1 | 2 | 3 }[]): void {
    const seen = new Set<string>();
    for (const pos of positions) {
      const key = `${pos.x},${pos.y},${pos.z}`;
      const strength: 1 | 2 | 3 = pos.strength ?? 2;
      seen.add(key);
      const existing = this.fountains.get(key);
      if (existing) {
        existing.strength = strength;
        continue;
      }

      const group = new THREE.Group();
      group.position.set(pos.x + 0.5, pos.y + 0.86, pos.z + 0.5);

      const jet = new THREE.Mesh(this.fountainJetGeo, this.fountainJetMat);
      jet.position.y = 0.3;
      group.add(jet);

      const droplets: FountainRig['droplets'] = [];
      for (let i = 0; i < 8; i++) {
        const angle = (i / 8) * Math.PI * 2;
        const radius = i % 2 === 0 ? 0.62 : 0.82;
        const phaseOffset = (i * 0.125) % 1;
        const mat = i % 2 === 0 ? this.fountainDropMatWhite : this.fountainDropMatAqua;
        const mesh = new THREE.Mesh(this.fountainDropGeo, mat);
        group.add(mesh);
        droplets.push({ mesh, angle, radius, phaseOffset });
      }

      this.scene.add(group);
      this.fountains.set(key, { group, jet, strength, droplets });
    }

    for (const [key, rig] of this.fountains.entries()) {
      if (!seen.has(key)) {
        this.scene.remove(rig.group);
        this.fountains.delete(key);
      }
    }
  }

  getInteractableObjects(): THREE.Object3D[] {
    const out: THREE.Object3D[] = [];
    for (const rig of this.spiders.values()) out.push(rig.group);
    for (const grp of this.balloons.values()) out.push(grp);
    return out;
  }

  setGhost(
    pos: { x: number; y: number; z: number } | null,
    valid: boolean,
    timeSec: number,
    shape: 'cube' | 'stairs' | 'door' | 'window' | 'ladder' | 'trampoline' = 'cube',
    rotation: BlockRotation = 0,
    tintHex?: string
  ): void {
    if (!pos) {
      this.ghostMesh.visible = false;
      return;
    }
    this.ghostMesh.visible = true;
    this.ghostMesh.position.set(Math.floor(pos.x) + 0.5, Math.floor(pos.y) + 0.5, Math.floor(pos.z) + 0.5);
    this.ghostMesh.rotation.y =
      shape === 'stairs'
        ? rotation * (Math.PI / 2)
        : shape === 'ladder'
        ? -rotation * (Math.PI / 2)
        : shape === 'trampoline'
        ? 0
        : (rotation % 2) * (Math.PI / 2);
    this.ghostCubeShape.visible = shape === 'cube';
    this.ghostStairsShape.visible = shape === 'stairs';
    this.ghostDoorShape.visible = shape === 'door';
    this.ghostWindowShape.visible = shape === 'window';
    this.ghostLadderShape.visible = shape === 'ladder';
    this.ghostTrampolineShape.visible = shape === 'trampoline';
    const pulse = 0.28 + Math.sin(timeSec * (valid ? 4 : 10)) * 0.12;
    if (tintHex) {
      this.ghostFillMat.color.set(tintHex);
      this.ghostFillMat.opacity = pulse + 0.08;
      this.ghostEdgeMat.color.set(tintHex);
    } else {
      this.ghostFillMat.color.setHex(valid ? 0x4caf50 : 0xe53935);
      this.ghostFillMat.opacity = valid ? pulse : pulse + 0.15;
      this.ghostEdgeMat.color.setHex(valid ? 0x2e7d32 : 0xb71c1c);
    }
  }

  private createPlayerRig(p: PlayerState): PlayerRig {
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

    // Hat styles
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

    // Face accessories / styles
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

    this.scene.add(group);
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

  private getWantedFlowerTexture(color: SpiderColor): THREE.CanvasTexture {
    const cached = this.wantedBubbleTextures.get(color);
    if (cached) return cached;

    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, 256, 256);

    const cloudPuffs: [number, number, number][] = [
      [128, 94, 58],
      [74, 102, 36],
      [90, 62, 36],
      [130, 50, 38],
      [168, 62, 36],
      [182, 102, 36],
      [162, 134, 34],
      [98, 134, 34],
    ];
    const dots: [number, number, number][] = [
      [116, 178, 14],
      [106, 206, 9.5],
      [100, 227, 6],
    ];

    const tracePuffs = (ox = 0, oy = 0, grow = 0): void => {
      for (const [cx, cy, r] of cloudPuffs) {
        ctx.beginPath();
        ctx.arc(cx + ox, cy + oy, r + grow, 0, Math.PI * 2);
        ctx.fill();
      }
    };

    // Subtle soft drop shadow
    ctx.fillStyle = 'rgba(35, 50, 70, 0.22)';
    tracePuffs(3, 5, 4);
    for (const [dx, dy, dr] of dots) {
      ctx.beginPath();
      ctx.arc(dx + 2, dy + 4, dr + 2.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // Outer crisp border pass (no interior seam lines)
    ctx.fillStyle = '#546e7a';
    tracePuffs(0, 0, 5.5);

    // Clean bright white thought-cloud fill
    ctx.fillStyle = '#ffffff';
    tracePuffs(0, 0, 0);

    // 3 descending trailing thought dots pointing toward spider head
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#546e7a';
    ctx.lineWidth = 4.5;
    for (const [dx, dy, dr] of dots) {
      ctx.beginPath();
      ctx.arc(dx, dy, dr, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // If nocturnal glow spider wants a glow mushroom, draw a glowing mint mushroom instead of flower petals!
    if (color === 'glow') {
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
      // Curved green stem
      ctx.strokeStyle = '#43a047';
      ctx.lineWidth = 8;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(128, 92);
      ctx.quadraticCurveTo(132, 116, 125, 138);
      ctx.stroke();

      // Two cute flanking green leaves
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

      // 5 plump rounded flower petals in the spider's wanted color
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
        const px = 128 + Math.cos(a) * 20;
        const py = 86 + Math.sin(a) * 20;
        ctx.beginPath();
        ctx.arc(px, py, 16.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      // Inner petal fill pass to keep petal center crisp without crossing strokes
      ctx.fillStyle = SPIDER_COLOR_HEX[color];
      for (let i = 0; i < 5; i++) {
        const a = -Math.PI / 2 + (i * Math.PI * 2) / 5;
        const px = 128 + Math.cos(a) * 20;
        const py = 86 + Math.sin(a) * 20;
        ctx.beginPath();
        ctx.arc(px, py, 14.5, 0, Math.PI * 2);
        ctx.fill();
      }

      // Sunny flower center with warm outline & tiny white shine dot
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
    this.wantedBubbleTextures.set(color, tex);
    return tex;
  }

  private createWantedFlowerBubble(color: SpiderColor): THREE.Sprite {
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

  showSpiderWantedFlower(spiderId: string, color: SpiderColor): void {
    this.wantedFlowerTimers.set(spiderId, {
      color,
      startSec: this.lastTimeSec,
      untilSec: this.lastTimeSec + 3.8,
    });
  }

  private getGrumpyBubbleTexture(): THREE.CanvasTexture {
    if (this.grumpyBubbleTexture) return this.grumpyBubbleTexture;
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, 256, 256);

    const cloudPuffs: [number, number, number][] = [
      [128, 94, 58],
      [74, 102, 36],
      [90, 62, 36],
      [130, 50, 38],
      [168, 62, 36],
      [182, 102, 36],
      [162, 134, 34],
      [98, 134, 34],
    ];
    const dots: [number, number, number][] = [
      [116, 178, 14],
      [106, 206, 9.5],
      [100, 227, 6],
    ];
    const tracePuffs = (ox = 0, oy = 0, grow = 0): void => {
      for (const [cx, cy, r] of cloudPuffs) {
        ctx.beginPath();
        ctx.arc(cx + ox, cy + oy, r + grow, 0, Math.PI * 2);
        ctx.fill();
      }
    };
    ctx.fillStyle = 'rgba(35, 50, 70, 0.22)';
    tracePuffs(3, 5, 4);
    ctx.fillStyle = '#546e7a';
    tracePuffs(0, 0, 5.5);
    ctx.fillStyle = '#fff3e0';
    tracePuffs(0, 0, 0);
    ctx.fillStyle = '#fff3e0';
    ctx.strokeStyle = '#546e7a';
    ctx.lineWidth = 4.5;
    for (const [dx, dy, dr] of dots) {
      ctx.beginPath();
      ctx.arc(dx, dy, dr, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Sleepy / grumpy face inside thought bubble (no text!)
    ctx.strokeStyle = '#4e342e';
    ctx.lineWidth = 6.5;
    ctx.lineCap = 'round';
    // Furrowed brows / closed tired eyes
    ctx.beginPath();
    ctx.moveTo(92, 82);
    ctx.lineTo(114, 92);
    ctx.moveTo(164, 82);
    ctx.lineTo(142, 92);
    ctx.stroke();
    // Grumpy frown
    ctx.beginPath();
    ctx.arc(128, 128, 20, Math.PI * 1.18, Math.PI * 1.82);
    ctx.stroke();
    // Tiny sleepy moon/zzz accent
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
    this.grumpyBubbleTexture = tex;
    return tex;
  }

  showSpiderGrumpy(spiderId: string): void {
    this.wantedFlowerTimers.delete(spiderId);
    this.grumpyTimers.set(spiderId, {
      startSec: this.lastTimeSec,
      untilSec: this.lastTimeSec + 3.6,
    });
  }

  private ensureNightBalloonMesh(): THREE.Group {
    if (this.nightBalloonGroup) return this.nightBalloonGroup;
    const grp = new THREE.Group();
    const orb = new THREE.Mesh(
      new THREE.SphereGeometry(1.55, 22, 18),
      new THREE.MeshLambertMaterial({
        color: 0x9b8cff,
        emissive: 0x4527a0,
        emissiveIntensity: 0.35,
      })
    );
    orb.scale.set(1, 1.12, 1);
    const knot = new THREE.Mesh(
      new THREE.ConeGeometry(0.24, 0.32, 10),
      new THREE.MeshLambertMaterial({ color: 0x7e57c2 })
    );
    knot.position.y = -1.78;

    // Knitted silk band ribbons wrapping the big night balloon (real spiders hang in their own cocoons below!)
    const bandMat = new THREE.MeshBasicMaterial({ color: 0xf3e5f5, transparent: true, opacity: 0.72 });
    for (const rotY of [0, Math.PI / 3, (Math.PI * 2) / 3]) {
      const band = new THREE.Mesh(new THREE.TorusGeometry(1.58, 0.045, 6, 28), bandMat);
      band.rotation.y = rotY;
      band.scale.set(1, 1.12, 1);
      grp.add(band);
    }

    grp.add(orb, knot);
    this.scene.add(grp);
    this.nightBalloonGroup = grp;

    // Ground mooring rope & wooden stake so the night balloon stays tied down steadily
    const tether = new THREE.Mesh(
      new THREE.CylinderGeometry(0.032, 0.032, 1, 6),
      new THREE.MeshBasicMaterial({ color: 0xe8dcf5 })
    );
    this.scene.add(tether);
    this.nightBalloonTether = tether;

    const peg = new THREE.Mesh(
      new THREE.CylinderGeometry(0.09, 0.12, 0.42, 8),
      new THREE.MeshLambertMaterial({ color: 0x8d5b32 })
    );
    this.scene.add(peg);
    this.nightBalloonPeg = peg;
    return grp;
  }

  private ensureGlowCocoonMesh(): THREE.Group {
    if (this.glowCocoonGroup) return this.glowCocoonGroup;
    const grp = new THREE.Group();
    const pod = new THREE.Mesh(
      new THREE.SphereGeometry(0.32, 12, 10),
      new THREE.MeshLambertMaterial({
        color: 0xa7ffeb,
        emissive: 0x26a69a,
        emissiveIntensity: 0.55,
      })
    );
    pod.scale.set(0.85, 1.35, 0.85);
    const thread = new THREE.Mesh(
      new THREE.CylinderGeometry(0.022, 0.022, 0.65, 6),
      new THREE.MeshBasicMaterial({ color: 0xe0f2f1 })
    );
    thread.position.y = 0.52;
    grp.add(pod, thread);
    this.scene.add(grp);
    this.glowCocoonGroup = grp;
    return grp;
  }

  /** Plays a sweet, loving 3D interaction animation between player and spider with real 3D handed-off items. */
  triggerSpiderInteraction(
    kind: 'feed' | 'order' | 'deliver' | 'release' | 'joy',
    playerId: string,
    spiderId: string,
    hexColor = '#ff80ab',
    item?: ItemType
  ): void {
    const pRig = this.players.get(playerId);
    const sRig = this.spiders.get(spiderId);
    if (!pRig && !sRig) return;

    const pPos = pRig
      ? pRig.group.position.clone().add(new THREE.Vector3(0, 0.72, 0))
      : sRig!.group.position.clone().add(new THREE.Vector3(0, 0.7, 0));
    const sPos = sRig
      ? sRig.group.position.clone().add(new THREE.Vector3(0, 0.48, 0))
      : pPos.clone();
    const mid = pPos.clone().lerp(sPos, 0.5);

    if (pRig) {
      pRig.waveUntilSec = this.lastTimeSec + 0.95;
    }

    const spawnMesh = (
      geo: THREE.BufferGeometry,
      color: string,
      cueKind: InteractionCue['kind'],
      startPos: THREE.Vector3,
      endPos: THREE.Vector3,
      delaySec: number,
      durationSec: number,
      angle = 0
    ) => {
      const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.95 });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.copy(startPos);
      mesh.visible = delaySec <= 0;
      this.scene.add(mesh);
      this.activeCues.push({
        obj: mesh,
        isOwnedTree: false,
        kind: cueKind,
        startPos,
        endPos,
        startSec: this.lastTimeSec + delaySec,
        durationSec,
        angle,
      });
    };

    const spawnItem = (
      it: ItemType,
      cueKind: 'arc' | 'hover',
      startPos: THREE.Vector3,
      endPos: THREE.Vector3,
      durationSec: number
    ) => {
      const obj = createMiniItemMesh(it);
      obj.position.copy(startPos);
      this.scene.add(obj);
      this.activeCues.push({
        obj,
        isOwnedTree: true,
        isItemArc: true,
        kind: cueKind,
        startPos,
        endPos,
        startSec: this.lastTimeSec,
        durationSec,
        angle: 0,
      });
    };

    if (kind === 'feed') {
      spawnItem(item ?? 'flower_red', 'arc', pPos.clone(), sPos.clone(), 0.72);
      for (let i = 0; i < 3; i++) {
        spawnMesh(
          this.cueHeartGeo,
          i === 1 ? '#ff4081' : '#ff80ab',
          'float_up',
          sPos.clone().add(new THREE.Vector3((i - 1) * 0.22, 0.15, 0)),
          sPos.clone().add(new THREE.Vector3((i - 1) * 0.35, 1.35, 0)),
          0.35 + i * 0.14,
          0.95
        );
      }
    } else if (kind === 'order') {
      if (item) {
        spawnItem(item, 'hover', mid.clone().add(new THREE.Vector3(0, 0.22, 0)), mid.clone().add(new THREE.Vector3(0, 0.65, 0)), 0.98);
      }
      for (let i = 0; i < 3; i++) {
        spawnMesh(
          this.cueHeartGeo,
          i % 2 === 0 ? '#ce93d8' : '#ffe082',
          'orbit',
          mid.clone().add(new THREE.Vector3(0, 0.2, 0)),
          mid.clone().add(new THREE.Vector3(0, 0.7, 0)),
          0,
          0.95,
          (i / 3) * Math.PI * 2
        );
      }
    } else if (kind === 'deliver') {
      spawnItem(item ?? 'wood', 'arc', sPos.clone(), pPos.clone(), 0.78);
      for (let i = 0; i < 3; i++) {
        spawnMesh(
          this.cueHeartGeo,
          i === 1 ? '#ffca28' : '#ff80ab',
          'float_up',
          pPos.clone().add(new THREE.Vector3((i - 1) * 0.24, 0.15, 0)),
          pPos.clone().add(new THREE.Vector3((i - 1) * 0.36, 1.3, 0)),
          0.35 + i * 0.14,
          0.95
        );
      }
    } else if (kind === 'joy' || kind === 'release') {
      for (let i = 0; i < 3; i++) {
        spawnMesh(
          this.cueHeartGeo,
          i === 1 ? (kind === 'joy' ? hexColor : '#f48fb1') : '#ffe082',
          'float_up',
          (kind === 'joy' ? sPos : mid).clone().add(new THREE.Vector3((i - 1) * 0.26, 0.05, 0)),
          (kind === 'joy' ? sPos : mid).clone().add(new THREE.Vector3((i - 1) * 0.4, 1.4, 0)),
          i * 0.16,
          1.1
        );
      }
    }
  }

  triggerSaplingPlanted(x: number, y: number, z: number): void {
    const center = new THREE.Vector3(x + 0.5, y + 0.35, z + 0.5);
    const colors = ['#66bb6a', '#a5d6a7', '#ffeb3b', '#81c784'];
    for (let i = 0; i < 6; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: colors[i % colors.length],
        transparent: true,
        opacity: 1,
      });
      const mesh = new THREE.Mesh(this.cueHeartGeo, mat);
      mesh.position.copy(center);
      this.scene.add(mesh);
      const a = (i / 6) * Math.PI * 2;
      this.activeCues.push({
        obj: mesh,
        isOwnedTree: false,
        kind: 'float_up',
        startPos: center.clone(),
        endPos: center.clone().add(new THREE.Vector3(Math.cos(a) * 0.65, 1.0, Math.sin(a) * 0.65)),
        startSec: this.lastTimeSec,
        durationSec: 0.9,
        angle: a,
      });
    }
  }

  triggerBalloonPop(x: number, y: number, z: number, color: string): void {
    const center = new THREE.Vector3(x, y, z);
    const confettiColors = [color, '#ffeb3b', '#ff80ab', '#80deea', '#ffffff'];
    for (let i = 0; i < 10; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: confettiColors[i % confettiColors.length],
        transparent: true,
        opacity: 1,
      });
      const mesh = new THREE.Mesh(this.cueHeartGeo, mat);
      mesh.position.copy(center);
      this.scene.add(mesh);
      const a = (i / 10) * Math.PI * 2;
      const up = 0.25 + (i % 3) * 0.45;
      const spread = 1.05 + (i % 2) * 0.55;
      this.activeCues.push({
        obj: mesh,
        isOwnedTree: false,
        kind: 'float_up',
        startPos: center.clone(),
        endPos: center.clone().add(new THREE.Vector3(Math.cos(a) * spread, up, Math.sin(a) * spread)),
        startSec: this.lastTimeSec,
        durationSec: 0.72,
        angle: a,
      });
    }
  }

  private createBoomerangMesh(): THREE.Group {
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

  private createSpiderMesh(color: string, hat: SpiderHat = 'none'): SpiderRig {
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

    // Cute big friendly eyes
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

  private createBalloonMesh(b: Balloon): THREE.Group {
    const group = new THREE.Group();
    const isSilk = b.kind === 'silk';
    const radius = isSilk ? 0.52 : 0.42;

    const orbMat = new THREE.MeshLambertMaterial({
      color: b.color,
      emissive: isSilk ? new THREE.Color(0x311b92) : new THREE.Color(0x000000),
      emissiveIntensity: isSilk ? 0.25 : 0,
    });
    const orb = new THREE.Mesh(new THREE.SphereGeometry(radius, 18, 16), orbMat);
    orb.scale.set(1, 1.15, 1);
    orb.castShadow = true;
    group.add(orb);

    const knot = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.12, 8), orbMat);
    knot.position.y = -radius * 1.15;
    group.add(knot);

    const stringGeo = new THREE.CylinderGeometry(0.015, 0.015, 1.2, 6);
    const stringMat = new THREE.MeshBasicMaterial({ color: 0xf5f5f5 });
    const string = new THREE.Mesh(stringGeo, stringMat);
    string.position.y = -radius * 1.15 - 0.6;
    group.add(string);

    // Small basket seat underneath
    const basket = new THREE.Mesh(
      new THREE.CylinderGeometry(0.28, 0.22, 0.16, 10),
      new THREE.MeshLambertMaterial({ color: 0xb97a45 })
    );
    basket.position.y = -radius * 1.15 - 1.25;
    group.add(basket);

    return group;
  }

  update(
    players: PlayerState[],
    localPlayerId: string,
    personalSpiders: PersonalSpider[],
    worldSpiders: WorldSpider[],
    balloons: Balloon[],
    camera: THREE.Camera,
    terrainMeshes: THREE.Object3D[],
    timeSec: number,
    dtSec: number,
    boomerangs: BoomerangProjectile[] = [],
    nightBalloon: NightBalloonState | null = null,
    glowCocoon: GlowCocoonState | null = null,
    fireflies: Firefly[] = []
  ): void {
    this.lastTimeSec = timeSec;
    // 1. Sync players + LOS semi-transparent fade when blocked
    const seenPlayers = new Set<string>();
    for (const p of players) {
      seenPlayers.add(p.id);
      let rig = this.players.get(p.id);
      const desiredHat: HatStyle = p.look.hatStyle ?? 'cap';
      const desiredFace: FaceStyle = p.look.faceStyle ?? 'smile';
      if (!rig || rig.hatStyle !== desiredHat || rig.faceStyle !== desiredFace) {
        if (rig) this.scene.remove(rig.group);
        rig = this.createPlayerRig(p);
        rig.group.position.set(p.x, p.y, p.z);
        this.players.set(p.id, rig);
      } else {
        const distJump = Math.hypot(p.x - rig.group.position.x, p.y - rig.group.position.y, p.z - rig.group.position.z);
        if (distJump > 4) {
          rig.group.position.set(p.x, p.y, p.z);
        } else {
          const alpha = Math.min(1, dtSec * 16);
          rig.group.position.x += (p.x - rig.group.position.x) * alpha;
          rig.group.position.y += (p.y - rig.group.position.y) * alpha;
          rig.group.position.z += (p.z - rig.group.position.z) * alpha;
        }
      }
      let yawDelta = p.yaw - rig.group.rotation.y;
      while (yawDelta > Math.PI) yawDelta -= Math.PI * 2;
      while (yawDelta < -Math.PI) yawDelta += Math.PI * 2;
      rig.group.rotation.y += yawDelta * Math.min(1, dtSec * 16);

      // Trampoline air trick animation (supports combining 2 different tricks!) with sparkle burst!
      const hasFlip = p.airTrick === 'frontflip' || p.airTrick2 === 'frontflip';
      const hasSpin = p.airTrick === 'spin' || p.airTrick2 === 'spin';
      const hasStar = p.airTrick === 'star' || p.airTrick2 === 'star';
      const isCombo = Boolean(p.airTrick && p.airTrick2 && p.airTrick !== p.airTrick2);
      if (p.airTrick && p.airTrickSeq && p.airTrickSeq !== rig.lastTrickSeq) {
        rig.lastTrickSeq = p.airTrickSeq;
        rig.trickStartSec = timeSec;
        const center = rig.group.position.clone().add(new THREE.Vector3(0, 0.7, 0));
        const trickColors = ['#ffeb3b', '#ff80ab', '#80deea', '#ce93d8', '#a5d6a7', '#ffcc80'];
        const sparkCount = isCombo ? 6 : 4;
        for (let i = 0; i < sparkCount; i++) {
          const mat = new THREE.MeshBasicMaterial({ color: trickColors[i], transparent: true, opacity: 1 });
          const mesh = new THREE.Mesh(this.cueHeartGeo, mat);
          mesh.position.copy(center);
          this.scene.add(mesh);
          const a = (i / sparkCount) * Math.PI * 2;
          this.activeCues.push({
            obj: mesh,
            isOwnedTree: false,
            kind: 'float_up',
            startPos: center.clone(),
            endPos: center.clone().add(new THREE.Vector3(Math.cos(a) * 0.95, 0.95, Math.sin(a) * 0.95)),
            startSec: timeSec,
            durationSec: 0.72,
            angle: a,
          });
        }
      }
      const trickT =
        p.airTrick && rig.trickStartSec !== undefined
          ? Math.min(1, (timeSec - rig.trickStartSec) / 0.78)
          : -1;
      if (trickT >= 0 && trickT < 1) {
        rig.group.rotation.x = p.sleeping ? -Math.PI / 2 : 0;
        rig.bodyPivot.rotation.set(
          hasFlip ? trickT * Math.PI * 2 : 0,
          hasSpin ? trickT * Math.PI * 2 : 0,
          0
        );
      } else {
        rig.bodyPivot.rotation.set(0, 0, 0);
        rig.group.rotation.x = p.sleeping ? -Math.PI / 2 : 0;
      }
      if (p.sleeping) {
        rig.group.position.y += Math.sin(timeSec * 2.2) * 0.002;
        if (!rig.sleepMotes) {
          rig.sleepMotes = new THREE.Group();
          const moteMat = new THREE.MeshBasicMaterial({ color: 0xffe082 });
          for (let i = 0; i < 3; i++) {
            const m = new THREE.Mesh(new THREE.OctahedronGeometry(0.065, 0), moteMat);
            rig.sleepMotes.add(m);
          }
          rig.group.add(rig.sleepMotes);
        }
        rig.sleepMotes.visible = true;
        for (let i = 0; i < rig.sleepMotes.children.length; i++) {
          const m = rig.sleepMotes.children[i];
          const t = (timeSec * 0.7 + i * 0.33) % 1;
          m.position.set(-0.15 + i * 0.15, 0.3 + t * 0.4, 0.8 + t * 0.65);
          m.scale.setScalar(1 - t * 0.5);
        }
      } else if (rig.sleepMotes) {
        rig.sleepMotes.visible = false;
      }
      rig.bodyMat.color.set(p.look.bodyColor);
      rig.accentMat.color.set(p.look.accentColor);
      rig.skinMat.color.set(p.look.skinColor ?? '#ffdcb8');
      rig.frozenHalo.visible = p.frozen;

      // Smooth articulated kneeling kinematics (feet/shin stay flush ON y=0 with zero ground sinking!)
      const kneelTarget = p.lure && !p.sleeping && !p.ridingBalloonId ? 1 : 0;
      rig.kneelBlend += (kneelTarget - rig.kneelBlend) * Math.min(1, dtSec * 8);
      if (rig.kneelBlend < 0.005) rig.kneelBlend = 0;
      const k = rig.kneelBlend;
      rig.upperBody.position.y = 0.34 - 0.1 * k;
      rig.upperBody.rotation.x = 0.24 * k;
      rig.leftLeg.position.set(-0.11, 0.17 - 0.02 * k, 0.15 * k);
      rig.leftLeg.scale.y = 1 - 0.15 * k;
      rig.rightLeg.position.set(0.11, 0.17 - 0.08 * k, -0.14 * k);
      rig.rightLeg.scale.y = 1;

      if (p.ridingBalloonId) {
        // Calm legs during balloon flight; fan air briskly with arms holding Silk Fan!
        rig.leftLeg.rotation.x = 0.14;
        rig.rightLeg.rotation.x = 0.14;
        const hasFan = (p.inventory.silk_fan ?? 0) >= 1;
        rig.silkFan.visible = hasFan;
        rig.heldLamp.visible = false;
        rig.heldMushroom.visible = false;
        if (p.moving) {
          rig.rightArm.rotation.x = -0.95 + Math.sin(timeSec * 16) * 0.55;
          rig.rightArm.rotation.z = -0.3 + Math.cos(timeSec * 16) * 0.25;
          rig.leftArm.rotation.x = -0.45 + Math.sin(timeSec * 10) * 0.22;
          rig.leftArm.rotation.z = 0.22;
        } else {
          rig.rightArm.rotation.x = -0.35 + Math.sin(timeSec * 2.4) * 0.08;
          rig.rightArm.rotation.z = -0.08;
          rig.leftArm.rotation.x = -0.25 - Math.sin(timeSec * 2.4) * 0.08;
          rig.leftArm.rotation.z = 0.08;
        }
      } else if (trickT >= 0 && trickT < 1 && hasStar) {
        rig.leftArm.rotation.x = 0;
        rig.rightArm.rotation.x = 0;
        rig.leftArm.rotation.z = -1.15;
        rig.rightArm.rotation.z = 1.15;
        rig.leftLeg.rotation.z = -0.35;
        rig.rightLeg.rotation.z = 0.35;
        rig.silkFan.visible = false;
        rig.lureFlower.visible = false;
        rig.heldLamp.visible = false;
        rig.heldMushroom.visible = false;
      } else if (p.lure) {
        // Kneeling gently & presenting flower above the ground (no sinking!)
        rig.leftLeg.rotation.x = -0.35 * k;
        rig.rightLeg.rotation.x = Math.PI * 0.48 * k;
        rig.leftLeg.rotation.z = 0;
        rig.rightLeg.rotation.z = 0;
        rig.leftArm.rotation.x = -0.55;
        rig.leftArm.rotation.z = 0.14;
        rig.rightArm.rotation.x = -1.15 + Math.sin(timeSec * 4) * 0.04;
        rig.rightArm.rotation.z = -0.06;
        const isGlowLure = p.lure.flower === 'glow_mushroom';
        const showLure = p.lure.stage === 'approach' || p.lure.stage === 'sniff';
        rig.silkFan.visible = false;
        rig.heldLamp.visible = false;
        rig.heldMushroom.visible = showLure && isGlowLure;
        rig.lureFlowerPetalMat.color.set(SPIDER_COLOR_HEX[p.lure.flowerColor]);
        rig.lureFlowerCenterMat.color.set(p.lure.flowerColor === 'yellow' ? 0xff8f00 : 0xffeb3b);
        rig.lureFlower.visible = showLure && !isGlowLure;
        if (p.lure.stage !== rig.lastLureStage) {
          rig.lastLureStage = p.lure.stage;
          if (p.lure.stage === 'eat') {
            this.triggerSpiderInteraction(
              'feed',
              p.id,
              p.lure.spiderId,
              SPIDER_COLOR_HEX[p.lure.flowerColor],
              p.lure.flower
            );
          } else if (p.lure.stage === 'joy') {
            this.triggerSpiderInteraction('joy', p.id, p.lure.spiderId, '#ff4081');
          }
        }
      } else {
        rig.lastLureStage = undefined;
        rig.lureFlower.visible = false;
        const swing = p.moving && !p.frozen ? Math.sin(timeSec * 12) * 0.5 : 0;
        rig.leftLeg.rotation.x = k > 0 ? -0.35 * k : swing;
        rig.rightLeg.rotation.x = k > 0 ? Math.PI * 0.48 * k : -swing;
        rig.leftLeg.rotation.z = 0;
        rig.rightLeg.rotation.z = 0;
        rig.leftArm.rotation.x = -swing * 0.7;
        rig.leftArm.rotation.z = 0;
        if (rig.waveUntilSec && timeSec < rig.waveUntilSec) {
          // Warm friendly wave toward spider during feed/order/deliver/release!
          rig.rightArm.rotation.x = -1.6 + Math.sin(timeSec * 14) * 0.25;
          rig.rightArm.rotation.z = -0.35 + Math.cos(timeSec * 14) * 0.2;
        } else {
          rig.rightArm.rotation.x = swing * 0.7;
          rig.rightArm.rotation.z = 0;
        }
        rig.silkFan.visible = false;
        const carryLamp =
          !p.sleeping && Boolean(p.hasGlowLight) && (p.inventory.firefly_lamp ?? 0) >= 1;
        const carryMushroom = !p.sleeping && !carryLamp && Boolean(p.hasGlowLight);
        rig.heldLamp.visible = carryLamp;
        rig.heldMushroom.visible = carryMushroom;
        if (carryLamp || carryMushroom) {
          rig.rightArm.rotation.x = -0.65 + Math.sin(timeSec * 3) * 0.04;
        }
      }

      // Line-of-sight opacity fade when camera sightline to player is obstructed
      let targetOpacity = p.frozen ? 0.65 : 1.0;
      if (terrainMeshes.length > 0 && p.id === localPlayerId) {
        camera.getWorldPosition(this.tmpCam);
        this.tmpTarget.set(p.x, p.y + PLAYER_HEIGHT * 0.65, p.z);
        this.tmpDir.copy(this.tmpTarget).sub(this.tmpCam);
        const dist = this.tmpDir.length();
        if (dist > 0.5) {
          this.tmpDir.normalize();
          this.raycaster.set(this.tmpCam, this.tmpDir);
          this.raycaster.near = 0.2;
          this.raycaster.far = dist - 0.35;
          const hits = this.raycaster.intersectObjects(terrainMeshes, false);
          if (hits.length > 0) {
            targetOpacity = 0.32;
          }
        }
      }
      rig.currentOpacity += (targetOpacity - rig.currentOpacity) * Math.min(1, dtSec * 10);
      rig.bodyMat.opacity = rig.currentOpacity;
      rig.accentMat.opacity = rig.currentOpacity;
      rig.skinMat.opacity = rig.currentOpacity;
      rig.eyeMat.opacity = rig.currentOpacity;

      if (p.id === localPlayerId) {
        if (p.moveTarget) {
          this.moveMarker.visible = true;
          this.moveMarker.position.set(p.moveTarget.x, p.moveTarget.y + 0.06, p.moveTarget.z);
          const s = 0.9 + Math.sin(timeSec * 6) * 0.14;
          this.moveMarker.scale.set(s, s, s);
        } else {
          this.moveMarker.visible = false;
        }
      }
    }
    for (const [id, rig] of this.players.entries()) {
      if (!seenPlayers.has(id)) {
        this.scene.remove(rig.group);
        this.players.delete(id);
      }
    }

    // 2. Unified spider sync (both personal pets & free-roaming world spiders share one rig map!)
    const seenSpiders = new Set<string>();
    const allSpiders: { sp: PersonalSpider | WorldSpider; isPersonal: boolean }[] = [
      ...personalSpiders.map((sp) => ({ sp, isPersonal: true })),
      ...worldSpiders.map((sp) => ({ sp, isPersonal: false })),
    ];

    for (const { sp, isPersonal } of allSpiders) {
      seenSpiders.add(sp.id);
      const desiredHat: SpiderHat = sp.hat ?? 'none';
      const hex = sp.spiderColor ? SPIDER_COLOR_HEX[sp.spiderColor] : (sp.color ?? '#ab47bc');
      let rig = this.spiders.get(sp.id);
      if (!rig || rig.hatStyle !== desiredHat) {
        if (rig) {
          if (rig.carriedGroup) {
            disposeObjectTree(rig.carriedGroup);
            rig.carriedGroup = undefined;
          }
          if (rig.workPropGroup) {
            disposeObjectTree(rig.workPropGroup);
            rig.workPropGroup = undefined;
          }
          this.scene.remove(rig.group);
          if (rig.threadMesh) this.scene.remove(rig.threadMesh);
          if (rig.wantedBubble) {
            this.scene.remove(rig.wantedBubble);
            rig.wantedBubble.material.dispose();
          }
          if (rig.grumpyBubble) {
            this.scene.remove(rig.grumpyBubble);
            rig.grumpyBubble.material.dispose();
          }
        }
        rig = this.createSpiderMesh(hex, desiredHat);
        rig.group.position.set(sp.x, sp.y, sp.z);
        const threadMesh = new THREE.Mesh(this.silkThreadGeo, this.silkThreadMat);
        threadMesh.visible = false;
        this.scene.add(threadMesh);
        rig.threadMesh = threadMesh;
        this.scene.add(rig.group);
        this.spiders.set(sp.id, rig);
      }
      rig.group.userData = {
        targetType: isPersonal ? 'personal_spider' : 'world_spider',
        targetId: sp.id,
      };

      const ps = isPersonal ? (sp as PersonalSpider) : null;
      const ownerRig = ps ? this.players.get(ps.ownerId) : undefined;
      const isTethered = Boolean(ps?.tethered && ownerRig);
      const isClimbingUp = sp.locomotion === 'climb_up';
      const isRappelling = sp.locomotion === 'rappel_down' && Boolean(sp.rappelAnchor);
      const isHappy = Boolean(ps && ps.happyTimerMs > 0);
      const distSp = Math.hypot(sp.x - rig.group.position.x, sp.z - rig.group.position.z);

      if (isTethered || isRappelling) {
        rig.tetherProgress = Math.min(1, rig.tetherProgress + dtSec * 4.0);
      } else {
        rig.tetherProgress = Math.max(0, rig.tetherProgress - dtSec * 5.0);
      }
      const swayX = isTethered || isRappelling ? Math.sin(timeSec * 3.1) * 0.1 * rig.tetherProgress : 0;
      const swayZ = isTethered || isRappelling ? Math.cos(timeSec * 2.6) * 0.08 * rig.tetherProgress : 0;

      const climbLiftY = isClimbingUp ? 0.12 : 0;
      if (distSp > 4) {
        rig.group.position.set(sp.x + swayX, sp.y + climbLiftY, sp.z + swayZ);
      } else {
        const alpha = Math.min(1, dtSec * 14);
        rig.group.position.x += (sp.x + swayX - rig.group.position.x) * alpha;
        rig.group.position.z += (sp.z + swayZ - rig.group.position.z) * alpha;
        rig.group.position.y += (sp.y + climbLiftY - rig.group.position.y) * Math.min(1, dtSec * 18);
      }

      // Expressive poses: vertical wall climb UP (head straight up, underside flat against wall), silk rappel DOWN, happy wiggle, woodcutter planting
      const isNightCocoon = Boolean(
        !isPersonal &&
        nightBalloon &&
        nightBalloon.phase === 'floating' &&
        nightBalloon.spiderIds.includes(sp.id)
      );
      const isSerenading = Boolean(
        !isPersonal &&
        nightBalloon &&
        nightBalloon.phase === 'serenade' &&
        nightBalloon.spiderIds.includes(sp.id)
      );
      const serenadeIdx =
        isSerenading && nightBalloon ? Math.max(0, nightBalloon.spiderIds.indexOf(sp.id)) : 0;
      const plantingPhase = ps?.plantingPhase ?? null;
      rig.group.rotation.y = sp.yaw ?? 0;
      if (isClimbingUp) {
        rig.group.rotation.x = -Math.PI * 0.5;
        rig.group.rotation.z = Math.sin(timeSec * 16) * 0.06;
      } else if (isTethered || isRappelling || isNightCocoon) {
        rig.group.rotation.x = -swayZ * 1.1;
        rig.group.rotation.z = swayX * 1.4;
      } else if (isSerenading) {
        rig.group.position.y += Math.abs(Math.sin(timeSec * 5.6 + serenadeIdx)) * 0.08;
        rig.group.rotation.x = 0;
        rig.group.rotation.z = Math.sin(timeSec * 5.6 + serenadeIdx) * 0.12;
      } else if (plantingPhase === 'plant') {
        rig.group.rotation.x = 0.22 + Math.sin(timeSec * 12) * 0.14;
        rig.group.rotation.z = 0;
      } else if (plantingPhase === 'pause') {
        rig.group.rotation.x = Math.sin(timeSec * 2.4) * 0.04;
        rig.group.rotation.z = 0;
      } else if (isHappy) {
        rig.group.rotation.x = 0;
        rig.group.rotation.z = Math.sin(timeSec * 14) * 0.18;
      } else {
        rig.group.rotation.x = 0;
        rig.group.rotation.z = 0;
      }

      // Wrap sleeping spiders completely INSIDE a closed, opaque silk cocoon with very gentle sway!
      const nIdx =
        isNightCocoon && nightBalloon ? Math.max(0, nightBalloon.spiderIds.indexOf(sp.id)) : 0;
      const cocoonSwayX = isNightCocoon ? Math.sin(timeSec * 1.15 + nIdx * 1.7) * 0.045 : 0;
      const cocoonSwayZ = isNightCocoon ? Math.cos(timeSec * 0.95 + nIdx * 2.3) * 0.035 : 0;
      if (isNightCocoon && nightBalloon) {
        if (!rig.cocoonShell) {
          rig.cocoonShell = new THREE.Mesh(
            new THREE.SphereGeometry(0.42, 14, 12),
            new THREE.MeshLambertMaterial({
              color: 0xf4edf9,
              emissive: 0x7e57c2,
              emissiveIntensity: 0.12,
              transparent: false,
              opacity: 1,
              depthWrite: true,
            })
          );
          rig.cocoonShell.scale.set(0.92, 1.38, 0.92);
          rig.cocoonShell.position.set(0, 0.25, 0);
          rig.group.add(rig.cocoonShell);
        }
        rig.group.position.x += cocoonSwayX;
        rig.group.position.z += cocoonSwayZ;
        rig.group.rotation.x = -cocoonSwayZ * 0.9;
        rig.group.rotation.z = cocoonSwayX * 0.9;
        for (const child of rig.group.children) {
          child.visible =
            child === rig.cocoonShell ||
            child === rig.grumpyBubble;
        }
        rig.cocoonShell.visible = true;
      } else if (rig.cocoonShell) {
        for (const child of rig.group.children) {
          if (
            child !== rig.cocoonShell &&
            child !== rig.wantedBubble &&
            child !== rig.grumpyBubble &&
            child !== rig.carriedGroup &&
            child !== rig.workPropGroup &&
            child !== rig.threadMesh
          ) {
            child.visible = true;
          }
        }
        rig.cocoonShell.visible = false;
      }

      if (rig.threadMesh) {
        if (isNightCocoon && nightBalloon) {
          const nCount = Math.max(1, nightBalloon.spiderIds.length);
          const nAngle = (nIdx / nCount) * Math.PI * 2;
          this.tmpThreadStart.set(rig.group.position.x, rig.group.position.y + 0.72, rig.group.position.z);
          this.tmpThreadEnd.set(
            nightBalloon.x + Math.cos(nAngle) * 0.55,
            nightBalloon.y - 1.55,
            nightBalloon.z + Math.sin(nAngle) * 0.55
          );
          this.tmpThreadDelta.subVectors(this.tmpThreadEnd, this.tmpThreadStart);
          const len = this.tmpThreadDelta.length();
          if (len > 0.06) {
            rig.threadMesh.visible = true;
            rig.threadMesh.position.addVectors(this.tmpThreadStart, this.tmpThreadEnd).multiplyScalar(0.5);
            rig.threadMesh.scale.set(1, len, 1);
            this.tmpThreadDelta.divideScalar(len);
            rig.threadMesh.quaternion.setFromUnitVectors(this.upVec, this.tmpThreadDelta);
          } else {
            rig.threadMesh.visible = false;
          }
        } else if (isRappelling && sp.rappelAnchor) {
          this.tmpThreadStart.set(rig.group.position.x, rig.group.position.y + 0.3, rig.group.position.z);
          this.tmpThreadEnd.set(sp.rappelAnchor.x, sp.rappelAnchor.y, sp.rappelAnchor.z);
          this.tmpThreadDelta.subVectors(this.tmpThreadEnd, this.tmpThreadStart);
          const len = this.tmpThreadDelta.length();
          if (len > 0.06) {
            rig.threadMesh.visible = true;
            rig.threadMesh.position.addVectors(this.tmpThreadStart, this.tmpThreadEnd).multiplyScalar(0.5);
            rig.threadMesh.scale.set(1, len, 1);
            this.tmpThreadDelta.divideScalar(len);
            rig.threadMesh.quaternion.setFromUnitVectors(this.upVec, this.tmpThreadDelta);
          } else {
            rig.threadMesh.visible = false;
          }
        } else if (rig.tetherProgress > 0.01 && ownerRig && isTethered) {
          this.tmpThreadStart.set(rig.group.position.x, rig.group.position.y + 0.3, rig.group.position.z);
          this.tmpThreadEnd.set(
            ownerRig.group.position.x,
            ownerRig.group.position.y + 0.48,
            ownerRig.group.position.z
          );
          this.tmpThreadEnd.lerpVectors(this.tmpThreadStart, this.tmpThreadEnd, rig.tetherProgress);
          this.tmpThreadDelta.subVectors(this.tmpThreadEnd, this.tmpThreadStart);
          const len = this.tmpThreadDelta.length();
          if (len > 0.08) {
            rig.threadMesh.visible = true;
            rig.threadMesh.position.addVectors(this.tmpThreadStart, this.tmpThreadEnd).multiplyScalar(0.5);
            rig.threadMesh.scale.set(1, len, 1);
            this.tmpThreadDelta.divideScalar(len);
            rig.threadMesh.quaternion.setFromUnitVectors(this.upVec, this.tmpThreadDelta);
          } else {
            rig.threadMesh.visible = false;
          }
        } else {
          rig.threadMesh.visible = false;
        }
      }

      const legSpeed = isClimbingUp ? 20 : plantingPhase === 'pause' || isNightCocoon ? 1.5 : distSp > 0.04 ? 12 : isHappy ? 15 : 3;
      const legAmp = isClimbingUp ? 0.3 : isRappelling || isNightCocoon || plantingPhase === 'pause' ? 0.04 : distSp > 0.04 ? 0.18 : isHappy ? 0.24 : 0.05;
      for (let i = 0; i < rig.legs.length; i++) {
        const side = i % 2 === 0 ? -1 : 1;
        rig.legs[i].rotation.z = side * (-0.45 + Math.sin(timeSec * legSpeed + i) * legAmp);
      }

      const isWorking = ps?.workState === 'working';
      const isDelivering = ps?.workState === 'delivering' || (ps?.workState === 'bouquet_gathering' && ps?.bouquetStage === 'deliver');
      const isGathering = ps?.workState === 'bouquet_gathering';
      const isGlowSpider = sp.spiderColor === 'glow';
      const role: SpiderRole = sp.role ?? 'trampoline';
      rig.bodyMat.color.set(hex);
      if (isGlowSpider) {
        rig.bodyMat.emissive.set('#4db6ac');
        rig.bodyMat.emissiveIntensity = isWorking ? 0.65 : 0.45 + Math.sin(timeSec * 2.5) * 0.08;
      } else {
        rig.bodyMat.emissive.set(
          isWorking || isGathering || (ps && ps.happyTimerMs > 0) ? hex : '#000000'
        );
        rig.bodyMat.emissiveIntensity = isWorking ? 0.35 : isGathering ? 0.22 : ps && ps.happyTimerMs > 0 ? 0.25 : 0;
      }

      // Expressive role-specific body & front-leg motions while actively working
      if (isWorking && !isNightCocoon) {
        if (role === 'woodcutter' && plantingPhase !== 'pause' && plantingPhase !== 'plant') {
          rig.group.rotation.x = 0.2 + Math.abs(Math.sin(timeSec * 14)) * 0.2;
          rig.legs[6].rotation.z = -0.3 + Math.sin(timeSec * 22) * 0.45;
          rig.legs[7].rotation.z = 0.3 - Math.cos(timeSec * 22) * 0.45;
        } else if (role === 'paint_base') {
          rig.group.rotation.x = 0.14 + Math.sin(timeSec * 5.5) * 0.06;
          rig.group.rotation.z = Math.cos(timeSec * 5.5) * 0.1;
          rig.legs[6].rotation.z = -0.35 + Math.sin(timeSec * 11) * 0.38;
          rig.legs[7].rotation.z = 0.35 + Math.cos(timeSec * 11) * 0.38;
        } else if (role === 'balloon') {
          const puff = 1 + Math.sin(timeSec * 7.5) * 0.06;
          rig.group.position.y += Math.max(0, Math.sin(timeSec * 7.5)) * 0.06;
          rig.group.rotation.x = -0.1 + (puff - 1) * 1.4;
        } else if (role === 'firefly_lamp') {
          rig.group.rotation.x = -0.18 + Math.sin(timeSec * 4) * 0.08;
        } else if (role === 'fountain') {
          rig.group.rotation.x = 0.12;
          rig.legs[6].rotation.z = -0.3 + Math.abs(Math.sin(timeSec * 16)) * 0.36;
          rig.legs[7].rotation.z = 0.3 - Math.abs(Math.cos(timeSec * 16)) * 0.36;
        } else {
          // Weaving roles: fan, trampoline, rope, sleeping_bag
          rig.group.rotation.z = Math.sin(timeSec * 6.5) * 0.09;
          rig.group.position.y += Math.abs(Math.sin(timeSec * 6.5)) * 0.035;
          rig.legs[6].rotation.z = -0.3 + Math.sin(timeSec * 16) * 0.42;
          rig.legs[7].rotation.z = 0.3 + Math.sin(timeSec * 16 + Math.PI) * 0.42;
        }
      }

      // Extra cautious sniffing / eating / joyful bounce when being lured!
      const activeLure = players.find((pl) => pl.lure?.spiderId === sp.id)?.lure;
      if (activeLure) {
        if (activeLure.stage === 'sniff') {
          rig.group.rotation.x = Math.sin(timeSec * 18) * 0.14;
        } else if (activeLure.stage === 'eat') {
          rig.group.rotation.x = 0.16 + Math.sin(timeSec * 24) * 0.12;
        } else if (activeLure.stage === 'joy') {
          rig.group.position.y += Math.abs(Math.sin(timeSec * 16)) * 0.22;
          rig.group.rotation.z = Math.sin(timeSec * 18) * 0.22;
        }
      }

      // Recognizable 3D item carried proudly on the spider's back (wood stack, growing bouquet, crafted gift!)
      let desiredCarriedKey = '';
      if (!isNightCocoon && ps) {
        if (ps.workState === 'delivering' && ps.carryingItem) {
          desiredCarriedKey = `item:${ps.carryingItem}`;
        } else if (ps.workState === 'bouquet_gathering') {
          if (ps.bouquetStage === 'deliver') {
            desiredCarriedKey = 'item:flower_vase';
          } else {
            const countMap: Record<string, number> = {
              flower_red: 0,
              flower_yellow: 1,
              flower_blue: 2,
              flower_purple: 3,
              vase: 4,
            };
            const cnt = countMap[ps.bouquetStage ?? 'flower_red'] ?? 0;
            if (cnt > 0) desiredCarriedKey = `bouquet:${cnt}`;
          }
        } else if (ps.workState === 'working' && role === 'woodcutter' && ps.chopBase) {
          const collected = Math.max(
            0,
            Math.min(4, (ps.chopBase.initialCount ?? 3) - ps.chopBase.remaining)
          );
          if (collected > 0) desiredCarriedKey = `wood:${collected}`;
        }
      }

      if (desiredCarriedKey) {
        if (!rig.carriedGroup || rig.carriedKey !== desiredCarriedKey) {
          if (rig.carriedGroup) {
            rig.group.remove(rig.carriedGroup);
            disposeObjectTree(rig.carriedGroup);
          }
          let built: THREE.Group;
          if (desiredCarriedKey.startsWith('wood:')) {
            built = createWoodStackMesh(Number(desiredCarriedKey.slice(5)));
          } else if (desiredCarriedKey.startsWith('bouquet:')) {
            built = createBouquetBundleMesh(Number(desiredCarriedKey.slice(8)));
          } else {
            built = createMiniItemMesh(desiredCarriedKey.slice(5) as ItemType);
          }
          built.scale.setScalar(1.18);
          built.position.set(0, 0.62, -0.04);
          rig.group.add(built);
          rig.carriedGroup = built;
          rig.carriedKey = desiredCarriedKey;
        }
        rig.carriedGroup.visible = true;
        rig.carriedGroup.position.y = 0.62 + (distSp > 0.04 ? Math.abs(Math.sin(timeSec * 12)) * 0.06 : Math.sin(timeSec * 4) * 0.03);
        rig.carriedGroup.rotation.y = isDelivering ? Math.sin(timeSec * 3) * 0.35 : 0;
      } else if (rig.carriedGroup) {
        rig.group.remove(rig.carriedGroup);
        disposeObjectTree(rig.carriedGroup);
        rig.carriedGroup = undefined;
        rig.carriedKey = undefined;
      }

      // Role-specific progressive 3D crafting station right in front of the working spider
      if (isWorking && !isNightCocoon) {
        if (!rig.workPropGroup || rig.workPropRole !== role) {
          if (rig.workPropGroup) {
            rig.group.remove(rig.workPropGroup);
            disposeObjectTree(rig.workPropGroup);
          }
          rig.workPropGroup = createWorkStageProp(role);
          rig.workPropRole = role;
          rig.workPropGroup.position.set(0, 0, 0.64);
          rig.group.add(rig.workPropGroup);
        }
        rig.workPropGroup.visible = true;
        animateWorkStageProp(
          rig.workPropGroup,
          role,
          ps?.workProgress ?? 0,
          timeSec,
          ps?.plantingPhase ?? null
        );
      } else if (rig.workPropGroup) {
        rig.group.remove(rig.workPropGroup);
        disposeObjectTree(rig.workPropGroup);
        rig.workPropGroup = undefined;
        rig.workPropRole = undefined;
      }

      // Floating comic thought bubble showing the spider's wanted flower upright in world space
      const wanted = !isPersonal ? this.wantedFlowerTimers.get(sp.id) : undefined;
      if (wanted && wanted.untilSec > timeSec) {
        if (!rig.wantedBubble || rig.wantedBubbleColor !== wanted.color) {
          if (rig.wantedBubble) {
            this.scene.remove(rig.wantedBubble);
            rig.wantedBubble.material.dispose();
          }
          rig.wantedBubble = this.createWantedFlowerBubble(wanted.color);
          rig.wantedBubbleColor = wanted.color;
          this.scene.add(rig.wantedBubble);
        }
        const age = Math.max(0, timeSec - wanted.startSec);
        const remaining = Math.max(0, wanted.untilSec - timeSec);
        let scale = 1.28;
        if (age < 0.14) {
          const t = age / 0.14;
          scale = t * 1.12;
        } else if (age < 0.25) {
          const t = (age - 0.14) / 0.11;
          scale = 1.12 + (1.28 - 1.12) * t;
        }
        rig.wantedBubble.scale.set(scale, scale, 1);
        rig.wantedBubble.material.opacity = remaining < 0.45 ? remaining / 0.45 : 1;
        rig.wantedBubble.position.set(
          rig.group.position.x,
          rig.group.position.y + 0.85 + Math.sin(timeSec * 4.5) * 0.07,
          rig.group.position.z
        );
      } else if (rig.wantedBubble) {
        this.scene.remove(rig.wantedBubble);
        rig.wantedBubble.material.dispose();
        rig.wantedBubble = undefined;
        rig.wantedBubbleColor = undefined;
        this.wantedFlowerTimers.delete(sp.id);
      }

      // Floating grumpy/sleepy thought bubble after night balloon was popped
      const grumpy = !isPersonal ? this.grumpyTimers.get(sp.id) : undefined;
      if (grumpy && grumpy.untilSec > timeSec) {
        if (!rig.grumpyBubble) {
          const mat = new THREE.SpriteMaterial({
            map: this.getGrumpyBubbleTexture(),
            transparent: true,
            depthWrite: false,
          });
          rig.grumpyBubble = new THREE.Sprite(mat);
          rig.grumpyBubble.renderOrder = 26;
          rig.grumpyBubble.center.set(0.5, 0.05);
          this.scene.add(rig.grumpyBubble);
        }
        const remaining = Math.max(0, grumpy.untilSec - timeSec);
        rig.grumpyBubble.scale.set(1.25, 1.25, 1);
        rig.grumpyBubble.material.opacity = remaining < 0.45 ? remaining / 0.45 : 1;
        rig.grumpyBubble.position.set(
          rig.group.position.x,
          rig.group.position.y + 0.88 + Math.sin(timeSec * 5) * 0.06,
          rig.group.position.z
        );
      } else if (rig.grumpyBubble) {
        this.scene.remove(rig.grumpyBubble);
        rig.grumpyBubble.material.dispose();
        rig.grumpyBubble = undefined;
        this.grumpyTimers.delete(sp.id);
      }
    }

    for (const [id, rig] of this.spiders.entries()) {
      if (!seenSpiders.has(id)) {
        if (rig.carriedGroup) disposeObjectTree(rig.carriedGroup);
        if (rig.workPropGroup) disposeObjectTree(rig.workPropGroup);
        this.scene.remove(rig.group);
        if (rig.threadMesh) this.scene.remove(rig.threadMesh);
        if (rig.wantedBubble) {
          this.scene.remove(rig.wantedBubble);
          rig.wantedBubble.material.dispose();
        }
        if (rig.grumpyBubble) {
          this.scene.remove(rig.grumpyBubble);
          rig.grumpyBubble.material.dispose();
        }
        this.spiders.delete(id);
      }
    }

    // 3. Sync balloons
    const seenBalloons = new Set<string>();
    for (const b of balloons) {
      seenBalloons.add(b.id);
      let grp = this.balloons.get(b.id);
      if (!grp) {
        grp = this.createBalloonMesh(b);
        grp.position.set(b.x, b.y, b.z);
        grp.userData = { targetType: 'balloon', targetId: b.id };
        this.scene.add(grp);
        this.balloons.set(b.id, grp);
      } else {
        // Keep painted balloon color live-synced
        const orb = grp.children[0] as THREE.Mesh | undefined;
        const knot = grp.children[1] as THREE.Mesh | undefined;
        if (orb && orb.material instanceof THREE.MeshLambertMaterial) {
          orb.material.color.set(b.color);
        }
        if (knot && knot.material instanceof THREE.MeshLambertMaterial) {
          knot.material.color.set(b.color);
        }
      }
      const bobY = b.y + Math.sin(timeSec * 2 + b.anchorX) * 0.08;
      const distB = Math.hypot(b.x - grp.position.x, b.z - grp.position.z);
      if (distB > 4) {
        grp.position.set(b.x, bobY, b.z);
      } else {
        const alpha = Math.min(1, dtSec * 16);
        grp.position.x += (b.x - grp.position.x) * alpha;
        grp.position.y += (bobY - grp.position.y) * alpha;
        grp.position.z += (b.z - grp.position.z) * alpha;
      }
    }
    for (const [id, grp] of this.balloons.entries()) {
      if (!seenBalloons.has(id)) {
        this.scene.remove(grp);
        this.balloons.delete(id);
      }
    }

    // 3b. Sync flying spinning boomerangs
    const seenBoomerangs = new Set<string>();
    for (const bm of boomerangs) {
      seenBoomerangs.add(bm.id);
      let grp = this.boomerangs.get(bm.id);
      if (!grp) {
        grp = this.createBoomerangMesh();
        grp.position.set(bm.x, bm.y, bm.z);
        this.scene.add(grp);
        this.boomerangs.set(bm.id, grp);
      } else {
        const alpha = Math.min(1, dtSec * 24);
        grp.position.x += (bm.x - grp.position.x) * alpha;
        grp.position.y += (bm.y - grp.position.y) * alpha;
        grp.position.z += (bm.z - grp.position.z) * alpha;
      }
      grp.rotation.y = bm.spin;
      grp.rotation.x = Math.sin(bm.spin * 0.3) * 0.14;
    }
    for (const [id, grp] of this.boomerangs.entries()) {
      if (!seenBoomerangs.has(id)) {
        this.scene.remove(grp);
        this.boomerangs.delete(id);
      }
    }

    // 6. Animate fountain-spring jets & arcing droplets scaled by strength (1..3)
    for (const rig of this.fountains.values()) {
      const sFactor = rig.strength === 1 ? 0.55 : rig.strength === 2 ? 1.0 : 1.45;
      const pulse = (0.82 + Math.sin(timeSec * (7.5 + rig.strength * 1.5) + rig.group.position.x) * 0.18) * sFactor;
      rig.jet.scale.set(0.85 + rig.strength * 0.12, pulse, 0.85 + rig.strength * 0.12);
      rig.jet.position.y = 0.35 * pulse;

      for (let i = 0; i < rig.droplets.length; i++) {
        const d = rig.droplets[i];
        const t = (timeSec * (1.2 + rig.strength * 0.25) + d.phaseOffset) % 1;
        const r = d.radius * sFactor * t;
        const y = -0.1 + 4 * t * (1 - t) * (0.95 * sFactor) - 0.1 * t;
        d.mesh.position.set(Math.cos(d.angle) * r, y, Math.sin(d.angle) * r);
        const s = (1.0 - t * 0.35) * (0.75 + rig.strength * 0.14);
        d.mesh.scale.set(s, s, s);
      }
    }

    // 7. Animate loving spider-player interaction cues (real 3D handed-off items, hearts, orbit stars)
    for (let i = this.activeCues.length - 1; i >= 0; i--) {
      const c = this.activeCues[i];
      if (timeSec < c.startSec) {
        c.obj.visible = false;
        continue;
      }
      const t = (timeSec - c.startSec) / c.durationSec;
      if (t >= 1) {
        this.scene.remove(c.obj);
        if (c.isOwnedTree) {
          disposeObjectTree(c.obj);
        } else {
          c.obj.traverse((child) => {
            if (child instanceof THREE.Mesh && child.material instanceof THREE.Material) {
              child.material.dispose();
            }
          });
        }
        this.activeCues.splice(i, 1);
        continue;
      }
      c.obj.visible = true;
      if (c.kind === 'arc') {
        c.obj.position.lerpVectors(c.startPos, c.endPos, t);
        c.obj.position.y += 4 * t * (1 - t) * (c.isItemArc ? 0.85 : 0.65);
        if (c.isItemArc) {
          const s = t < 0.15 ? 0.2 + (t / 0.15) * 0.95 : t > 0.84 ? 1.15 - ((t - 0.84) / 0.16) * 0.9 : 1.15;
          c.obj.scale.setScalar(s);
          c.obj.rotation.y = t * Math.PI * 2.2;
        } else {
          c.obj.scale.setScalar(1.1 - t * 0.35);
          if (c.obj instanceof THREE.Mesh && c.obj.material instanceof THREE.MeshBasicMaterial) {
            c.obj.material.opacity = 1 - Math.max(0, t - 0.7) / 0.3;
          }
        }
      } else if (c.kind === 'hover') {
        c.obj.position.lerpVectors(c.startPos, c.endPos, Math.min(1, t * 1.4));
        c.obj.position.y += Math.sin(t * Math.PI * 3) * 0.06;
        c.obj.rotation.y = timeSec * 3.0;
        const s = t < 0.16 ? 0.2 + (t / 0.16) * 1.0 : t > 0.82 ? 1.2 - ((t - 0.82) / 0.18) * 1.0 : 1.2;
        c.obj.scale.setScalar(s);
      } else if (c.kind === 'float_up') {
        c.obj.position.lerpVectors(c.startPos, c.endPos, t);
        c.obj.rotation.y = timeSec * 4;
        c.obj.scale.setScalar(0.8 + Math.sin(t * Math.PI) * 0.45);
        if (c.obj instanceof THREE.Mesh && c.obj.material instanceof THREE.MeshBasicMaterial) {
          c.obj.material.opacity = 1 - t * t;
        }
      } else {
        const a = c.angle + t * Math.PI * 2.5;
        const r = 0.46 + Math.sin(t * Math.PI) * 0.14;
        c.obj.position.set(
          c.startPos.x + Math.cos(a) * r,
          c.startPos.y + t * 0.45,
          c.startPos.z + Math.sin(a) * r
        );
        c.obj.rotation.y = timeSec * 6;
        if (c.obj instanceof THREE.Mesh && c.obj.material instanceof THREE.MeshBasicMaterial) {
          c.obj.material.opacity = 1 - t * t;
        }
      }
    }

    // 8. Night Mode knitted giant balloon tied steadily to the ground (no bobbing!)
    if (nightBalloon && nightBalloon.phase !== 'popped') {
      const grp = this.ensureNightBalloonMesh();
      grp.visible = true;
      const scale =
        nightBalloon.phase === 'knitting' ? Math.max(0.2, nightBalloon.progress) : 1.0;
      grp.scale.setScalar(scale);
      grp.position.set(nightBalloon.x, nightBalloon.y, nightBalloon.z);
      grp.rotation.y = nightBalloon.phase === 'knitting' ? timeSec * 0.45 : 0;

      const tied =
        nightBalloon.phase === 'knitting' ||
        nightBalloon.phase === 'serenade' ||
        nightBalloon.phase === 'floating';
      const anchorY = nightBalloon.anchorY ?? nightBalloon.y - 5.6;
      const knotY = nightBalloon.y - 1.78 * scale;
      if (this.nightBalloonTether) {
        this.nightBalloonTether.visible = tied && knotY > anchorY + 0.08;
        if (this.nightBalloonTether.visible) {
          const len = knotY - anchorY;
          this.nightBalloonTether.position.set(nightBalloon.x, anchorY + len * 0.5, nightBalloon.z);
          this.nightBalloonTether.scale.set(1, len, 1);
        }
      }
      if (this.nightBalloonPeg) {
        this.nightBalloonPeg.visible = tied;
        this.nightBalloonPeg.position.set(nightBalloon.x, anchorY + 0.14, nightBalloon.z);
      }
    } else {
      if (this.nightBalloonGroup) this.nightBalloonGroup.visible = false;
      if (this.nightBalloonTether) this.nightBalloonTether.visible = false;
      if (this.nightBalloonPeg) this.nightBalloonPeg.visible = false;
    }

    // 9. Nocturnal Glow Spider daytime tree/ground cocoon (smooth gravity fall + soft bounce settle!)
    if (glowCocoon && glowCocoon.active) {
      const grp = this.ensureGlowCocoonMesh();
      grp.visible = true;
      const targetY = glowCocoon.y + (glowCocoon.onGround ? 0.28 : 0.1);
      const horizJump = Math.hypot(glowCocoon.x - grp.position.x, glowCocoon.z - grp.position.z);
      if (!this.glowCocoonInit || horizJump > 2) {
        grp.position.set(glowCocoon.x, targetY, glowCocoon.z);
        this.glowCocoonInit = true;
        this.glowCocoonWasOnGround = glowCocoon.onGround;
      } else {
        const alpha = Math.min(1, dtSec * 18);
        grp.position.x += (glowCocoon.x - grp.position.x) * alpha;
        grp.position.y += (targetY - grp.position.y) * alpha;
        grp.position.z += (glowCocoon.z - grp.position.z) * alpha;
      }

      if (glowCocoon.onGround && !this.glowCocoonWasOnGround) {
        this.glowCocoonLandedAtSec = timeSec;
      }
      this.glowCocoonWasOnGround = glowCocoon.onGround;

      if (glowCocoon.falling) {
        const targetRot = 0.9 + Math.sin(timeSec * 12) * 0.25;
        grp.rotation.z += (targetRot - grp.rotation.z) * Math.min(1, dtSec * 8);
        grp.scale.set(1, 1, 1);
      } else if (glowCocoon.onGround) {
        const targetRot = Math.PI * 0.48;
        grp.rotation.z += (targetRot - grp.rotation.z) * Math.min(1, dtSec * 10);
        const sinceLand = timeSec - this.glowCocoonLandedAtSec;
        if (sinceLand >= 0 && sinceLand < 0.35) {
          const p = sinceLand / 0.35;
          const squash = Math.sin(p * Math.PI * 2) * (1 - p) * 0.18;
          grp.scale.set(1 + squash, 1 - squash, 1 + squash);
          grp.position.y += Math.max(0, Math.sin(p * Math.PI) * (1 - p) * 0.14);
        } else {
          grp.scale.set(1, 1, 1);
        }
      } else {
        grp.rotation.z = Math.sin(timeSec * 1.15) * 0.035;
        grp.scale.set(1, 1, 1);
      }

      const thread = grp.children[1];
      if (thread) thread.visible = !glowCocoon.onGround && !glowCocoon.falling;
    } else if (this.glowCocoonGroup) {
      this.glowCocoonGroup.visible = false;
      this.glowCocoonInit = false;
    }

    // 10. Real world fireflies drifting around fixed meadow spots (or caught by the glow spider!)
    const seenFireflies = new Set<string>();
    for (const ff of fireflies) {
      seenFireflies.add(ff.id);
      let grp = this.fireflyMeshes.get(ff.id);
      if (!grp) {
        grp = new THREE.Group();
        const core = new THREE.Mesh(
          this.fireflyCoreGeo,
          new THREE.MeshBasicMaterial({ color: 0xfff59d })
        );
        const halo = new THREE.Mesh(
          this.fireflyHaloGeo,
          new THREE.MeshBasicMaterial({
            color: 0xffee58,
            transparent: true,
            opacity: 0.35,
            depthWrite: false,
          })
        );
        grp.add(core, halo);
        grp.position.set(ff.x, ff.y, ff.z);
        this.scene.add(grp);
        this.fireflyMeshes.set(ff.id, grp);
      } else {
        const alpha = Math.min(1, dtSec * 14);
        grp.position.x += (ff.x - grp.position.x) * alpha;
        grp.position.y += (ff.y - grp.position.y) * alpha;
        grp.position.z += (ff.z - grp.position.z) * alpha;
      }
      const pulse = 0.72 + Math.sin(timeSec * 5.2 + ff.homeX) * 0.28;
      const halo = grp.children[1] as THREE.Mesh;
      halo.scale.setScalar(pulse * (ff.caughtBySpiderId ? 1.35 : 1.0));
      (halo.material as THREE.MeshBasicMaterial).opacity =
        (ff.caughtBySpiderId ? 0.55 : 0.32) * pulse;
    }
    for (const [id, grp] of this.fireflyMeshes.entries()) {
      if (!seenFireflies.has(id)) {
        this.scene.remove(grp);
        grp.traverse((obj) => {
          if (obj instanceof THREE.Mesh && obj.material instanceof THREE.Material) {
            obj.material.dispose();
          }
        });
        this.fireflyMeshes.delete(id);
      }
    }
  }
}
