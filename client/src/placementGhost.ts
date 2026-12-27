import * as THREE from 'three';
import type { BlockRotation } from '@shared/types';

export type GhostShape = 'cube' | 'stairs' | 'door' | 'window' | 'ladder' | 'trampoline';

/** Manages the directional 3D placement ghost wireframe/fill preview. */
export class PlacementGhost {
  private group: THREE.Group;
  private fillMat: THREE.MeshBasicMaterial;
  private edgeMat: THREE.LineBasicMaterial;
  private cubeShape: THREE.Group;
  private stairsShape: THREE.Group;
  private doorShape: THREE.Group;
  private windowShape: THREE.Group;
  private ladderShape: THREE.Group;
  private trampolineShape: THREE.Group;

  constructor(scene: THREE.Scene) {
    this.group = new THREE.Group();
    this.fillMat = new THREE.MeshBasicMaterial({
      color: 0x4caf50,
      transparent: true,
      opacity: 0.35,
      depthWrite: false,
    });
    this.edgeMat = new THREE.LineBasicMaterial({ color: 0x2e7d32 });

    const makeBoxGhost = (w: number, h: number, d: number, px: number, py: number, pz: number) => {
      const grp = new THREE.Group();
      const g = new THREE.BoxGeometry(w, h, d);
      const fill = new THREE.Mesh(g, this.fillMat);
      const edge = new THREE.LineSegments(new THREE.EdgesGeometry(g), this.edgeMat);
      grp.add(fill, edge);
      grp.position.set(px, py, pz);
      return grp;
    };

    this.cubeShape = new THREE.Group();
    this.cubeShape.add(makeBoxGhost(1.01, 1.01, 1.01, 0, 0, 0));

    // Stairs preview: high step sits on +Z for rotation 0
    this.stairsShape = new THREE.Group();
    this.stairsShape.add(makeBoxGhost(1.0, 0.5, 1.0, 0, -0.25, 0));
    this.stairsShape.add(makeBoxGhost(1.0, 0.5, 0.5, 0, 0.25, 0.25));
    this.stairsShape.visible = false;

    // 2-block-tall arched door preview (1.6 leaf + 0.4 rounded arch lintel frame)
    this.doorShape = new THREE.Group();
    this.doorShape.add(makeBoxGhost(0.78, 1.6, 0.14, 0, 0.3, 0));
    this.doorShape.add(makeBoxGhost(0.11, 2.0, 0.24, -0.445, 0.5, 0));
    this.doorShape.add(makeBoxGhost(0.11, 2.0, 0.24, 0.445, 0.5, 0));
    this.doorShape.add(makeBoxGhost(0.78, 0.4, 0.24, 0, 1.3, 0));
    this.doorShape.visible = false;

    // Window pane preview (matches 3D window frame thickness)
    this.windowShape = new THREE.Group();
    this.windowShape.add(makeBoxGhost(1.0, 1.0, 0.32, 0, 0, 0));
    this.windowShape.visible = false;

    // Ladder preview flush on -Z for rotation 0
    this.ladderShape = new THREE.Group();
    this.ladderShape.add(makeBoxGhost(0.9, 1.0, 0.08, 0, 0, -0.42));
    this.ladderShape.visible = false;

    // 2×2 trampoline preview spanning (x..x+2, z..z+2)
    this.trampolineShape = new THREE.Group();
    this.trampolineShape.add(makeBoxGhost(2.0, 0.26, 2.0, 0.5, -0.32, 0.5));
    this.trampolineShape.visible = false;

    this.group.add(
      this.cubeShape,
      this.stairsShape,
      this.doorShape,
      this.windowShape,
      this.ladderShape,
      this.trampolineShape
    );
    this.group.visible = false;
    scene.add(this.group);
  }

  setGhost(
    pos: { x: number; y: number; z: number } | null,
    valid: boolean,
    timeSec: number,
    shape: GhostShape = 'cube',
    rotation: BlockRotation = 0,
    tintHex?: string
  ): void {
    if (!pos) {
      this.group.visible = false;
      return;
    }
    this.group.visible = true;
    this.group.position.set(Math.floor(pos.x) + 0.5, Math.floor(pos.y) + 0.5, Math.floor(pos.z) + 0.5);
    this.group.rotation.y =
      shape === 'stairs'
        ? rotation * (Math.PI / 2)
        : shape === 'ladder'
        ? -rotation * (Math.PI / 2)
        : shape === 'trampoline'
        ? 0
        : (rotation % 2) * (Math.PI / 2);
    this.cubeShape.visible = shape === 'cube';
    this.stairsShape.visible = shape === 'stairs';
    this.doorShape.visible = shape === 'door';
    this.windowShape.visible = shape === 'window';
    this.ladderShape.visible = shape === 'ladder';
    this.trampolineShape.visible = shape === 'trampoline';
    const pulse = 0.28 + Math.sin(timeSec * (valid ? 4 : 10)) * 0.12;
    if (tintHex) {
      this.fillMat.color.set(tintHex);
      this.fillMat.opacity = pulse + 0.08;
      this.edgeMat.color.set(tintHex);
    } else {
      this.fillMat.color.setHex(valid ? 0x4caf50 : 0xe53935);
      this.fillMat.opacity = valid ? pulse : pulse + 0.15;
      this.edgeMat.color.setHex(valid ? 0x2e7d32 : 0xb71c1c);
    }
  }
}
