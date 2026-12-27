import * as THREE from 'three';
import { WORLD_WIDTH_X, WORLD_WIDTH_Z, isSolidBlock } from '@shared/constants';
import type { BlockType, CameraMode } from '@shared/types';

export interface RayHitResult {
  kind: 'terrain' | 'entity' | 'none';
  point: THREE.Vector3;
  voxel?: { x: number; y: number; z: number };
  placeVoxel?: { x: number; y: number; z: number };
  waterPoint?: THREE.Vector3;
  waterVoxel?: { x: number; y: number; z: number };
  targetType?: 'world_spider' | 'personal_spider' | 'balloon' | 'silk_ball';
  targetId?: string;
}

export class GameScene {
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly renderer: THREE.WebGLRenderer;

  cameraMode: CameraMode = 'follow';
  private mouseLookActive = false;
  private yaw = Math.PI;
  private pitch = 0.58;
  private distance = 10.5;
  private renderDistance = 10.5;
  private manualOrbitCooldownSec = 0;
  private target = new THREE.Vector3(WORLD_WIDTH_X / 2 + 0.5, 6, WORLD_WIDTH_Z / 2 + 0.5);
  private freeOffset = new THREE.Vector3(0, 0, 0);
  private sun: THREE.DirectionalLight;
  private decorativeClouds: THREE.Group;

  private raycaster = new THREE.Raycaster();
  private ndc = new THREE.Vector2();

  constructor(canvas: HTMLCanvasElement) {
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x9bdaf7);
    this.scene.fog = new THREE.FogExp2(0xc4ecfb, 0.0085);

    this.camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.2, 240);

    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    // Bright cheerful kid-friendly daylight
    const hemi = new THREE.HemisphereLight(0xf6fbff, 0x86b865, 0.95);
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight(0xfff5d6, 1.15);
    sun.position.set(WORLD_WIDTH_X * 0.65, 58, WORLD_WIDTH_Z * 0.6);
    sun.castShadow = true;
    sun.shadow.mapSize.width = 1024;
    sun.shadow.mapSize.height = 1024;
    sun.shadow.camera.near = 5;
    sun.shadow.camera.far = 160;
    const d = 48;
    sun.shadow.camera.left = -d;
    sun.shadow.camera.right = d;
    sun.shadow.camera.top = d;
    sun.shadow.camera.bottom = -d;
    sun.target.position.set(WORLD_WIDTH_X / 2, 5, WORLD_WIDTH_Z / 2);
    this.sun = sun;
    this.scene.add(sun);
    this.scene.add(sun.target);

    // High decorative soft clouds (hidden automatically when walkable cloud islands exist)
    this.decorativeClouds = new THREE.Group();
    const cloudMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.78 });
    for (let i = 0; i < 10; i++) {
      const grp = new THREE.Group();
      const main = new THREE.Mesh(new THREE.BoxGeometry(6, 1.2, 3.4), cloudMat);
      const bump = new THREE.Mesh(new THREE.BoxGeometry(3.4, 1.0, 2.5), cloudMat);
      bump.position.set(0.6, 0.7, 0);
      grp.add(main, bump);
      grp.position.set(12 + i * 9, 25 + (i % 2) * 2.2, 12 + ((i * 23) % 88));
      this.decorativeClouds.add(grp);
    }
    this.scene.add(this.decorativeClouds);

    window.addEventListener('resize', this.handleResize);
  }

  private handleResize = (): void => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  };

  resetCamera(playerYaw?: number): void {
    this.yaw = (playerYaw ?? 0) + Math.PI;
    this.pitch = 0.58;
    this.distance = 10.5;
    this.manualOrbitCooldownSec = 0;
    this.freeOffset.set(0, 0, 0);
  }

  setMouseLookActive(active: boolean): void {
    this.mouseLookActive = active;
    if (active) this.manualOrbitCooldownSec = 0;
  }

  getCameraYaw(): number {
    return this.yaw;
  }

  applyMouseLook(deltaX: number, deltaY: number): void {
    this.yaw -= deltaX * 0.0038;
    this.pitch = Math.max(0.18, Math.min(1.28, this.pitch + deltaY * 0.0035));
  }

  orbit(deltaX: number, deltaY: number): void {
    this.yaw -= deltaX * 0.008;
    this.pitch = Math.max(0.25, Math.min(1.32, this.pitch + deltaY * 0.007));
    this.manualOrbitCooldownSec = 2.5;
  }

  setDecorativeCloudsVisible(visible: boolean): void {
    this.decorativeClouds.visible = visible;
  }

  zoom(delta: number): void {
    this.distance = Math.max(6, Math.min(28, this.distance + delta * 0.015));
  }

  updateCamera(
    focusPos: { x: number; y: number; z: number; yaw?: number; moving?: boolean },
    dtSec: number,
    allowAutoYaw = true,
    trampolineMode?: { active: boolean; anchorY: number }
  ): void {
    if (this.manualOrbitCooldownSec > 0) {
      this.manualOrbitCooldownSec = Math.max(0, this.manualOrbitCooldownSec - dtSec);
    }

    const onTrampoline = Boolean(trampolineMode?.active);

    // In default follow mode (not mouse-look, not backpedaling/strafing, not bouncing), smoothly glide behind player
    if (
      !onTrampoline &&
      allowAutoYaw &&
      this.cameraMode === 'follow' &&
      !this.mouseLookActive &&
      focusPos.moving &&
      focusPos.yaw !== undefined &&
      this.manualOrbitCooldownSec <= 0
    ) {
      const targetYaw = focusPos.yaw + Math.PI;
      let delta = targetYaw - this.yaw;
      while (delta > Math.PI) delta -= Math.PI * 2;
      while (delta < -Math.PI) delta += Math.PI * 2;
      this.yaw += delta * Math.min(1, dtSec * 3.0);
    }

    // Calm zoom-out camera during trampoline jumps so the full bounce arc stays in view without bobbing!
    const desiredY = onTrampoline && trampolineMode ? trampolineMode.anchorY + 2.5 : focusPos.y + 0.8;
    const desiredDist = onTrampoline ? Math.max(this.distance, 15.5) : this.distance;
    this.renderDistance += (desiredDist - this.renderDistance) * Math.min(1, dtSec * 4.5);

    const desired = new THREE.Vector3(focusPos.x, desiredY, focusPos.z);
    if (this.cameraMode === 'follow') {
      this.freeOffset.lerp(new THREE.Vector3(0, 0, 0), Math.min(1, dtSec * 4));
    }
    desired.add(this.freeOffset);
    this.target.lerp(desired, Math.min(1, dtSec * (onTrampoline ? 3.2 : 6)));

    const horiz = Math.cos(this.pitch) * this.renderDistance;
    const camX = this.target.x + Math.sin(this.yaw) * horiz;
    const camY = this.target.y + Math.sin(this.pitch) * this.renderDistance;
    const camZ = this.target.z + Math.cos(this.yaw) * horiz;

    this.camera.position.set(camX, camY, camZ);
    this.camera.lookAt(this.target);

    // Keep directional sun shadow frustum centered around the player for crisp shadows on large worlds
    this.sun.target.position.set(this.target.x, 5, this.target.z);
    this.sun.position.set(this.target.x + 26, 54, this.target.z + 20);
  }

  /**
   * Finds solid voxels strictly between the camera and the player (including cave roofs)
   * so they can be rendered semi-transparently without hiding the floor under the player's feet.
   */
  computeOccludingVoxels(
    playerPos: { x: number; y: number; z: number },
    getBlock: (x: number, y: number, z: number) => BlockType
  ): Set<string> {
    const out = new Set<string>();
    const minY = Math.floor(playerPos.y);
    const px = Math.floor(playerPos.x);
    const pz = Math.floor(playerPos.z);

    // Detect if player is inside a cave / under a solid roof
    let inCave = false;
    for (let dy = 1; dy <= 4; dy++) {
      if (isSolidBlock(getBlock(px, minY + dy, pz))) {
        inCave = true;
        break;
      }
    }

    const sampleTargets = [
      new THREE.Vector3(playerPos.x, playerPos.y + 0.85, playerPos.z),
      new THREE.Vector3(playerPos.x + 0.35, playerPos.y + 0.9, playerPos.z),
      new THREE.Vector3(playerPos.x - 0.35, playerPos.y + 0.9, playerPos.z),
    ];

    const camPos = this.camera.position;
    const step = 0.35;
    for (const tgt of sampleTargets) {
      const dir = tgt.clone().sub(camPos);
      const len = dir.length();
      if (len < 0.8) continue;
      dir.divideScalar(len);
      for (let d = 0.3; d < len - 0.45; d += step) {
        const sx = Math.floor(camPos.x + dir.x * d);
        const sy = Math.floor(camPos.y + dir.y * d);
        const sz = Math.floor(camPos.z + dir.z * d);
        if (sy < minY) continue;
        if (isSolidBlock(getBlock(sx, sy, sz))) {
          out.add(`${sx},${sy},${sz}`);
          if (inCave && sy >= minY + 1) {
            for (let dx = -1; dx <= 1; dx++) {
              for (let dz = -1; dz <= 1; dz++) {
                if (isSolidBlock(getBlock(sx + dx, sy, sz + dz))) {
                  out.add(`${sx + dx},${sy},${sz + dz}`);
                }
              }
            }
          }
        }
      }
    }

    // If inside a cave, also fade the immediate overhead ceiling directly above the player
    if (inCave) {
      for (let dy = 2; dy <= 4; dy++) {
        const cy = minY + dy;
        for (let dx = -1; dx <= 1; dx++) {
          for (let dz = -1; dz <= 1; dz++) {
            if (isSolidBlock(getBlock(px + dx, cy, pz + dz))) {
              out.add(`${px + dx},${cy},${pz + dz}`);
            }
          }
        }
      }
    }

    return out;
  }

  getCameraForwardFlat(): { x: number; z: number } {
    const dir = new THREE.Vector3();
    this.camera.getWorldDirection(dir);
    dir.y = 0;
    if (dir.lengthSq() < 0.001) return { x: 0, z: -1 };
    dir.normalize();
    return { x: dir.x, z: dir.z };
  }

  intersectHorizontalPlane(
    clientX: number,
    clientY: number,
    planeY: number
  ): THREE.Vector3 | null {
    this.ndc.x = (clientX / window.innerWidth) * 2 - 1;
    this.ndc.y = -(clientY / window.innerHeight) * 2 + 1;
    this.raycaster.setFromCamera(this.ndc, this.camera);
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -planeY);
    const target = new THREE.Vector3();
    return this.raycaster.ray.intersectPlane(plane, target);
  }

  projectToScreen(pos: { x: number; y: number; z: number }): { x: number; y: number; visible: boolean } {
    const v = new THREE.Vector3(pos.x, pos.y, pos.z).project(this.camera);
    return {
      x: (v.x * 0.5 + 0.5) * window.innerWidth,
      y: (-v.y * 0.5 + 0.5) * window.innerHeight,
      visible: v.z >= -1 && v.z <= 1,
    };
  }

  raycast(
    clientX: number,
    clientY: number,
    terrainMeshes: THREE.Object3D[],
    entityMeshes: THREE.Object3D[],
    waterMeshes: THREE.Object3D[] = []
  ): RayHitResult {
    this.ndc.x = (clientX / window.innerWidth) * 2 - 1;
    this.ndc.y = -(clientY / window.innerHeight) * 2 + 1;
    this.raycaster.setFromCamera(this.ndc, this.camera);

    // Check interactable entities first
    if (entityMeshes.length > 0) {
      const entityHits = this.raycaster.intersectObjects(entityMeshes, true);
      if (entityHits.length > 0) {
        let obj: THREE.Object3D | null = entityHits[0].object;
        while (obj && !obj.userData?.targetType) {
          obj = obj.parent;
        }
        if (obj && obj.userData?.targetType) {
          return {
            kind: 'entity',
            point: entityHits[0].point.clone(),
            targetType: obj.userData.targetType,
            targetId: obj.userData.targetId,
          };
        }
      }
    }

    let waterPoint: THREE.Vector3 | undefined;
    let waterVoxel: { x: number; y: number; z: number } | undefined;
    let waterDist = Infinity;
    if (waterMeshes.length > 0) {
      const whits = this.raycaster.intersectObjects(waterMeshes, false);
      if (whits.length > 0) {
        const wh = whits[0];
        waterDist = wh.distance;
        waterPoint = wh.point.clone();
        const wnormal = wh.face?.normal ?? new THREE.Vector3(0, 1, 0);
        const winside = wh.point.clone().addScaledVector(wnormal, -0.05);
        waterVoxel = {
          x: Math.floor(winside.x),
          y: Math.floor(winside.y),
          z: Math.floor(winside.z),
        };
      }
    }

    if (terrainMeshes.length > 0) {
      const hits = this.raycaster.intersectObjects(terrainMeshes, false);
      if (hits.length > 0) {
        const hit = hits[0];
        const normal = hit.face?.normal ?? new THREE.Vector3(0, 1, 0);
        const inside = hit.point.clone().addScaledVector(normal, -0.05);
        const outside = hit.point.clone().addScaledVector(normal, 0.05);
        return {
          kind: 'terrain',
          point: hit.point.clone(),
          voxel: {
            x: Math.floor(inside.x),
            y: Math.floor(inside.y),
            z: Math.floor(inside.z),
          },
          placeVoxel: {
            x: Math.floor(outside.x),
            y: Math.floor(outside.y),
            z: Math.floor(outside.z),
          },
          waterPoint: waterDist < hit.distance ? waterPoint : undefined,
          waterVoxel: waterDist < hit.distance ? waterVoxel : undefined,
        };
      }
    }

    return { kind: 'none', point: new THREE.Vector3(), waterPoint, waterVoxel };
  }

  render(): void {
    this.renderer.render(this.scene, this.camera);
  }

  dispose(): void {
    window.removeEventListener('resize', this.handleResize);
    this.renderer.dispose();
  }
}
