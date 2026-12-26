import * as THREE from 'three';
import type { CameraMode } from '@shared/types';

export interface RayHitResult {
  kind: 'terrain' | 'entity' | 'none';
  point: THREE.Vector3;
  voxel?: { x: number; y: number; z: number };
  placeVoxel?: { x: number; y: number; z: number };
  targetType?: 'world_spider' | 'personal_spider' | 'balloon' | 'silk_ball';
  targetId?: string;
}

export class GameScene {
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly renderer: THREE.WebGLRenderer;

  cameraMode: CameraMode = 'follow';
  private yaw = Math.PI * 0.25;
  private pitch = 0.62;
  private distance = 12.5;
  private target = new THREE.Vector3(24.5, 6, 24.5);
  private freeOffset = new THREE.Vector3(0, 0, 0);

  private raycaster = new THREE.Raycaster();
  private ndc = new THREE.Vector2();

  constructor(canvas: HTMLCanvasElement) {
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x9bdaf7);
    this.scene.fog = new THREE.FogExp2(0xc4ecfb, 0.012);

    this.camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.2, 180);

    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    // Bright cheerful kid-friendly daylight
    const hemi = new THREE.HemisphereLight(0xf6fbff, 0x86b865, 0.95);
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight(0xfff5d6, 1.15);
    sun.position.set(36, 48, 30);
    sun.castShadow = true;
    sun.shadow.mapSize.width = 1024;
    sun.shadow.mapSize.height = 1024;
    sun.shadow.camera.near = 5;
    sun.shadow.camera.far = 110;
    const d = 32;
    sun.shadow.camera.left = -d;
    sun.shadow.camera.right = d;
    sun.shadow.camera.top = d;
    sun.shadow.camera.bottom = -d;
    sun.target.position.set(24, 5, 24);
    this.scene.add(sun);
    this.scene.add(sun.target);

    // Decorative soft clouds
    const cloudMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85 });
    for (let i = 0; i < 6; i++) {
      const grp = new THREE.Group();
      const main = new THREE.Mesh(new THREE.BoxGeometry(5, 1.1, 3), cloudMat);
      const bump = new THREE.Mesh(new THREE.BoxGeometry(3, 1.0, 2.2), cloudMat);
      bump.position.set(0.6, 0.7, 0);
      grp.add(main, bump);
      grp.position.set(8 + i * 7, 19 + (i % 2) * 2, 10 + ((i * 11) % 30));
      this.scene.add(grp);
    }

    window.addEventListener('resize', this.handleResize);
  }

  private handleResize = (): void => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  };

  resetCamera(): void {
    this.yaw = Math.PI * 0.25;
    this.pitch = 0.62;
    this.distance = 12.5;
    this.freeOffset.set(0, 0, 0);
  }

  orbit(deltaX: number, deltaY: number): void {
    this.yaw -= deltaX * 0.008;
    this.pitch = Math.max(0.25, Math.min(1.32, this.pitch + deltaY * 0.007));
  }

  zoom(delta: number): void {
    this.distance = Math.max(6, Math.min(28, this.distance + delta * 0.015));
  }

  updateCamera(focusPos: { x: number; y: number; z: number }, dtSec: number): void {
    const desired = new THREE.Vector3(focusPos.x, focusPos.y + 0.8, focusPos.z);
    if (this.cameraMode === 'follow') {
      this.freeOffset.lerp(new THREE.Vector3(0, 0, 0), Math.min(1, dtSec * 4));
    }
    desired.add(this.freeOffset);
    this.target.lerp(desired, Math.min(1, dtSec * 6));

    const horiz = Math.cos(this.pitch) * this.distance;
    const camX = this.target.x + Math.sin(this.yaw) * horiz;
    const camY = this.target.y + Math.sin(this.pitch) * this.distance;
    const camZ = this.target.z + Math.cos(this.yaw) * horiz;

    this.camera.position.set(camX, camY, camZ);
    this.camera.lookAt(this.target);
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
    entityMeshes: THREE.Object3D[]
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
        };
      }
    }

    return { kind: 'none', point: new THREE.Vector3() };
  }

  render(): void {
    this.renderer.render(this.scene, this.camera);
  }

  dispose(): void {
    window.removeEventListener('resize', this.handleResize);
    this.renderer.dispose();
  }
}
