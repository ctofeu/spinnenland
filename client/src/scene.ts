import * as THREE from 'three';
import { WORLD_WIDTH_X, WORLD_WIDTH_Z } from '@shared/constants';
import type { BlockType, CameraMode } from '@shared/types';
import { DEFAULT_CLIENT_CONFIG, type ClientConfig } from './config/clientConfig';
import {
  computeOccludingVoxelsCore,
  computeSpringArmDistance,
  findClearDemoYaw,
} from './cameraMath';

export interface RayHitResult {
  kind: 'terrain' | 'entity' | 'none';
  point: THREE.Vector3;
  voxel?: { x: number; y: number; z: number };
  placeVoxel?: { x: number; y: number; z: number };
  waterPoint?: THREE.Vector3;
  waterVoxel?: { x: number; y: number; z: number };
  targetType?: 'world_spider' | 'personal_spider' | 'balloon';
  targetId?: string;
}

export class GameScene {
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly renderer: THREE.WebGLRenderer;

  cameraMode: CameraMode = 'smart';
  private cameraBehavior: 'smart' | 'relative' | 'first_person' = 'smart';
  private relativeYawOffset = Math.PI;
  private lastFirstPersonPlayerYaw: number | null = null;
  private yaw = Math.PI;
  private pitch = 0.44;
  private static readonly MIN_PITCH = -Math.PI / 2 + 0.04;
  private static readonly MAX_PITCH = Math.PI / 2 - 0.04;
  private distance = DEFAULT_CLIENT_CONFIG.camDefaultDist;
  private renderDistance = DEFAULT_CLIENT_CONFIG.camDefaultDist;
  private springDistance = DEFAULT_CLIENT_CONFIG.camDefaultDist;
  private camCfg: ClientConfig = DEFAULT_CLIENT_CONFIG;
  private demoAvoidYaw: number | null = null;
  private demoAvoidCooldown = 0;
  private demoYawVel = 0;
  private demoPitchVel = 0;
  private demoDistVel = 0;
  private manualOrbitCooldownSec = 0;
  private target = new THREE.Vector3(WORLD_WIDTH_X / 2 + 0.5, 6, WORLD_WIDTH_Z / 2 + 0.5);
  private freeOffset = new THREE.Vector3(0, 0, 0);
  private sun: THREE.DirectionalLight;
  private hemi: THREE.HemisphereLight;
  private decorativeClouds: THREE.Group;
  private skyDome: THREE.Mesh;
  private skyUniforms: {
    uZenithColor: { value: THREE.Color };
    uHorizonColor: { value: THREE.Color };
    uGroundColor: { value: THREE.Color };
    uSunDir: { value: THREE.Vector3 };
    uSunGlowColor: { value: THREE.Color };
    uSunGlowStrength: { value: number };
  };
  private sunMesh: THREE.Group;
  private sunDiskMat: THREE.MeshBasicMaterial;
  private sunGlowSprite: THREE.Sprite;
  private moonMesh: THREE.Group;
  private moonGlowSprite: THREE.Sprite;
  private starPoints: THREE.Points;
  private activeLightDir = new THREE.Vector3(0.45, 0.8, 0.35).normalize();
  private playerLight: THREE.PointLight;
  private lampLights: THREE.PointLight[] = [];
  private tmpDayZenith = new THREE.Color(0x4ea8e8);
  private tmpDayHorizon = new THREE.Color(0xbce8ff);
  private tmpSunriseZenith = new THREE.Color(0x6e85c9);
  private tmpSunriseHorizon = new THREE.Color(0xffbd80);
  private tmpSunsetZenith = new THREE.Color(0x4f4c8f);
  private tmpSunsetHorizon = new THREE.Color(0xff9066);
  private tmpNightZenith = new THREE.Color(0x0c1936);
  private tmpNightHorizon = new THREE.Color(0x233b66);
  private tmpDayGround = new THREE.Color(0x8ec47e);
  private tmpNightGround = new THREE.Color(0x162642);
  private tmpZenithWork = new THREE.Color();
  private tmpHorizonWork = new THREE.Color();
  private tmpGroundWork = new THREE.Color();
  private tmpGlowWork = new THREE.Color();
  private tmpSunDir = new THREE.Vector3(0.4, 0.45, -0.7).normalize();
  private tmpMoonDir = new THREE.Vector3(-0.4, 0.45, -0.7).normalize();
  private contextLost = false;
  private onContextRestoredCb: (() => void) | null = null;
  private boundCanvas: HTMLCanvasElement;

  private raycaster = new THREE.Raycaster();
  private ndc = new THREE.Vector2();

  constructor(canvas: HTMLCanvasElement) {
    this.boundCanvas = canvas;
    canvas.addEventListener('webglcontextlost', this.handleContextLost, false);
    canvas.addEventListener('webglcontextrestored', this.handleContextRestored, false);
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x9bdaf7);
    this.scene.fog = new THREE.Fog(0x9bdaf7, 60, 145);

    this.camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.2, 320);

    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.02;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    // Crisp, vivid kid-friendly daylight with clean light/shadow contrast
    const hemi = new THREE.HemisphereLight(0xf6fbff, 0x7cb342, 0.56);
    this.hemi = hemi;
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight(0xfff6dc, 1.38);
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

    // Gradient Sky Dome (sunrise/sunset horizon colors, deep night sky, fog-free)
    this.skyUniforms = {
      uZenithColor: { value: this.tmpDayZenith.clone() },
      uHorizonColor: { value: this.tmpDayHorizon.clone() },
      uGroundColor: { value: this.tmpDayGround.clone() },
      uSunDir: { value: this.tmpSunDir.clone() },
      uSunGlowColor: { value: new THREE.Color(0xffd27a) },
      uSunGlowStrength: { value: 0.45 },
    };
    this.skyDome = new THREE.Mesh(
      new THREE.SphereGeometry(190, 24, 16),
      new THREE.ShaderMaterial({
        uniforms: this.skyUniforms,
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
        vertexShader: `
          varying vec3 vWorldDir;
          void main() {
            vWorldDir = position;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          uniform vec3 uZenithColor;
          uniform vec3 uHorizonColor;
          uniform vec3 uGroundColor;
          uniform vec3 uSunDir;
          uniform vec3 uSunGlowColor;
          uniform float uSunGlowStrength;
          varying vec3 vWorldDir;
          void main() {
            vec3 dir = normalize(vWorldDir);
            vec3 col;
            if (dir.y >= 0.0) {
              float t = pow(clamp(dir.y, 0.0, 1.0), 0.55);
              col = mix(uHorizonColor, uZenithColor, t);
            } else {
              float t = clamp(-dir.y * 4.5, 0.0, 1.0);
              col = mix(uHorizonColor, uGroundColor, t);
            }
            float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);
            float horizonBand = 1.0 - smoothstep(0.0, 0.5, max(dir.y, 0.0));
            float glow = pow(sunDot, 6.0) * horizonBand * uSunGlowStrength;
            col = mix(col, uSunGlowColor, clamp(glow, 0.0, 0.92));
            gl_FragColor = vec4(col, 1.0);
          }
        `,
      })
    );
    this.skyDome.renderOrder = -10;
    this.scene.add(this.skyDome);

    // Visible 3D Sun disk + warm additive glow halo (fog-free)
    this.sunMesh = new THREE.Group();
    this.sunDiskMat = new THREE.MeshBasicMaterial({
      color: 0xfff59d,
      fog: false,
      depthWrite: false,
    });
    const sunDisk = new THREE.Mesh(new THREE.SphereGeometry(5.6, 20, 16), this.sunDiskMat);
    sunDisk.renderOrder = -4;
    this.sunGlowSprite = this.createGlowSprite('#fff3b0', 'rgba(255, 190, 90, 0)');
    this.sunGlowSprite.scale.set(28, 28, 1);
    this.sunGlowSprite.renderOrder = -5;
    this.sunMesh.add(this.sunGlowSprite, sunDisk);
    this.scene.add(this.sunMesh);

    // Visible 3D Moon + soft pale-blue glow halo (fog-free)
    this.moonMesh = new THREE.Group();
    const moonDisk = new THREE.Mesh(
      new THREE.SphereGeometry(4.6, 18, 16),
      new THREE.MeshBasicMaterial({ color: 0xfff8dc, fog: false, depthWrite: false })
    );
    moonDisk.renderOrder = -4;
    this.moonGlowSprite = this.createGlowSprite('#e8f2ff', 'rgba(130, 177, 255, 0)');
    this.moonGlowSprite.scale.set(20, 20, 1);
    this.moonGlowSprite.renderOrder = -5;
    this.moonMesh.add(this.moonGlowSprite, moonDisk);
    this.moonMesh.visible = false;
    this.scene.add(this.moonMesh);

    // Crisp fog-free starfield wrapping around the camera
    const starCount = 340;
    const starPos = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const a = Math.random() * Math.PI * 2;
      const elev = 0.06 + Math.random() * 1.29;
      const r = 165;
      starPos[i * 3] = Math.cos(elev) * Math.cos(a) * r;
      starPos[i * 3 + 1] = Math.sin(elev) * r;
      starPos[i * 3 + 2] = Math.cos(elev) * Math.sin(a) * r;
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
    this.starPoints = new THREE.Points(
      starGeo,
      new THREE.PointsMaterial({
        color: 0xfffde7,
        size: 2.3,
        transparent: true,
        opacity: 0,
        fog: false,
        depthWrite: false,
      })
    );
    this.starPoints.renderOrder = -6;
    this.starPoints.visible = false;
    this.scene.add(this.starPoints);

    // Dynamic warm flashlight / lantern PointLight for local player
    this.playerLight = new THREE.PointLight(0xffe082, 0, 12, 1.4);
    this.scene.add(this.playerLight);
    for (let i = 0; i < 4; i++) {
      const pl = new THREE.PointLight(0xffd54f, 0, 10, 1.6);
      this.scene.add(pl);
      this.lampLights.push(pl);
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

  private createGlowSprite(innerHex: string, outerRgba: string): THREE.Sprite {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext('2d')!;
    const grad = ctx.createRadialGradient(64, 64, 6, 64, 64, 62);
    grad.addColorStop(0, innerHex);
    grad.addColorStop(0.35, innerHex);
    grad.addColorStop(1, outerRgba);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.SpriteMaterial({
      map: tex,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
    });
    return new THREE.Sprite(mat);
  }

  setCameraConfig(cfg: ClientConfig): void {
    const defaultDistChanged = Math.abs(cfg.camDefaultDist - this.camCfg.camDefaultDist) > 0.01;
    this.camCfg = cfg;
    if (defaultDistChanged) {
      this.distance = cfg.camDefaultDist;
    }
    this.distance = Math.max(cfg.camMinDist, Math.min(cfg.camMaxDist, this.distance));
  }

  private static normalizeAngle(a: number): number {
    let r = a;
    while (r > Math.PI) r -= Math.PI * 2;
    while (r < -Math.PI) r += Math.PI * 2;
    return r;
  }

  getCameraBehavior(): 'smart' | 'relative' | 'first_person' {
    return this.cameraBehavior;
  }

  setCameraBehavior(mode: 'smart' | 'relative' | 'first_person', playerYaw?: number): void {
    this.cameraBehavior = mode;
    this.cameraMode = mode;
    if (mode === 'smart') {
      this.relativeYawOffset = Math.PI;
      this.manualOrbitCooldownSec = 0;
      this.lastFirstPersonPlayerYaw = null;
    } else if (mode === 'relative') {
      if (playerYaw !== undefined) {
        this.relativeYawOffset = GameScene.normalizeAngle(this.yaw - playerYaw);
      }
      this.lastFirstPersonPlayerYaw = null;
    } else if (mode === 'first_person') {
      if (playerYaw !== undefined) {
        this.yaw = playerYaw + Math.PI;
        this.lastFirstPersonPlayerYaw = playerYaw;
      } else {
        this.lastFirstPersonPlayerYaw = null;
      }
      this.pitch = Math.max(-1.25, Math.min(1.25, 0.08));
      this.manualOrbitCooldownSec = 0;
    }
  }

  resetCamera(playerYaw?: number): void {
    const def = this.camCfg.camDefaultDist;
    this.yaw = (playerYaw ?? 0) + Math.PI;
    this.pitch = 0.44;
    this.distance = def;
    this.renderDistance = def;
    this.springDistance = def;
    this.cameraBehavior = 'smart';
    this.cameraMode = 'smart';
    this.relativeYawOffset = Math.PI;
    this.lastFirstPersonPlayerYaw = null;
    this.demoAvoidYaw = null;
    this.demoAvoidCooldown = 0;
    this.manualOrbitCooldownSec = 0;
    this.freeOffset.set(0, 0, 0);
  }

  setMouseLookActive(active: boolean): void {
    if (active) this.manualOrbitCooldownSec = 0;
  }

  getCameraYaw(): number {
    return this.yaw;
  }

  applyMouseLook(deltaX: number, deltaY: number): void {
    this.yaw -= deltaX * 0.0038;
    this.pitch = Math.max(
      GameScene.MIN_PITCH,
      Math.min(GameScene.MAX_PITCH, this.pitch + deltaY * 0.0035)
    );
  }

  orbit(deltaX: number, deltaY: number, playerYaw?: number): void {
    this.yaw -= deltaX * 0.008;
    this.pitch = Math.max(
      GameScene.MIN_PITCH,
      Math.min(GameScene.MAX_PITCH, this.pitch + deltaY * 0.007)
    );
    if (this.cameraBehavior !== 'first_person') {
      this.cameraBehavior = 'relative';
      this.cameraMode = 'relative';
      if (playerYaw !== undefined) {
        this.relativeYawOffset = GameScene.normalizeAngle(this.yaw - playerYaw);
      }
      this.manualOrbitCooldownSec = 2.5;
    }
  }

  getSunDirection(): { x: number; y: number; z: number } {
    return { x: this.tmpSunDir.x, y: this.tmpSunDir.y, z: this.tmpSunDir.z };
  }

  getMoonDirection(): { x: number; y: number; z: number } {
    return { x: this.tmpMoonDir.x, y: this.tmpMoonDir.y, z: this.tmpMoonDir.z };
  }

  setDemoCamera(opts: {
    pitch: number;
    distance: number;
    yawDelta?: number;
    targetYaw?: number;
    dtSec: number;
    getBlock?: (x: number, y: number, z: number) => BlockType;
  }): void {
    const dt = Math.max(0.001, Math.min(0.1, opts.dtSec));
    const maxYawSpeed = 0.34;
    const maxPitchSpeed = 0.12;
    const maxDistSpeed = 1.4;
    const velEase = Math.min(1, dt * 2.2);

    const clampedPitch = Math.max(-0.48, Math.min(1.3, opts.pitch));
    const clampedDist = Math.max(6, Math.min(28, opts.distance));
    const desiredPitchVel = Math.max(-maxPitchSpeed, Math.min(maxPitchSpeed, (clampedPitch - this.pitch) * 0.9));
    const desiredDistVel = Math.max(-maxDistSpeed, Math.min(maxDistSpeed, (clampedDist - this.distance) * 0.9));

    const nominalYaw =
      opts.targetYaw !== undefined
        ? opts.targetYaw
        : this.yaw + (opts.yawDelta ?? 0);

    let effectiveYaw = nominalYaw;
    if (opts.getBlock) {
      this.demoAvoidCooldown = Math.max(0, this.demoAvoidCooldown - dt);
      if (this.demoAvoidCooldown <= 0 || this.demoAvoidYaw === null) {
        const res = findClearDemoYaw(
          this.target,
          nominalYaw,
          this.yaw,
          clampedPitch,
          clampedDist,
          opts.getBlock
        );
        this.demoAvoidYaw = res.cleared ? null : res.yaw;
        this.demoAvoidCooldown = 0.35;
      }
      effectiveYaw = this.demoAvoidYaw ?? nominalYaw;
    } else {
      this.demoAvoidYaw = null;
    }

    let desiredYawVel = 0;
    if (opts.targetYaw !== undefined || this.demoAvoidYaw !== null) {
      let delta = effectiveYaw - this.yaw;
      while (delta > Math.PI) delta -= Math.PI * 2;
      while (delta < -Math.PI) delta += Math.PI * 2;
      desiredYawVel = Math.max(-maxYawSpeed, Math.min(maxYawSpeed, delta * 0.95));
    } else if (opts.yawDelta) {
      desiredYawVel = Math.max(-maxYawSpeed, Math.min(maxYawSpeed, opts.yawDelta / dt));
    }

    this.demoYawVel += (desiredYawVel - this.demoYawVel) * velEase;
    this.demoPitchVel += (desiredPitchVel - this.demoPitchVel) * velEase;
    this.demoDistVel += (desiredDistVel - this.demoDistVel) * velEase;

    this.yaw += this.demoYawVel * dt;
    this.pitch = Math.max(-0.48, Math.min(1.3, this.pitch + this.demoPitchVel * dt));
    this.distance = Math.max(6, Math.min(28, this.distance + this.demoDistVel * dt));
    this.manualOrbitCooldownSec = 1.0;
  }

  setDecorativeCloudsVisible(visible: boolean): void {
    this.decorativeClouds.visible = visible;
  }

  zoom(delta: number, playerYaw?: number): void {
    this.distance = Math.max(
      this.camCfg.camMinDist,
      Math.min(this.camCfg.camMaxDist, this.distance + delta * 0.015)
    );
    if (this.cameraBehavior === 'smart') {
      this.cameraBehavior = 'relative';
      this.cameraMode = 'relative';
      if (playerYaw !== undefined) {
        this.relativeYawOffset = GameScene.normalizeAngle(this.yaw - playerYaw);
      }
    }
  }

  private findSolidFloorUnder(
    x: number,
    refY: number,
    z: number,
    getBlock?: (x: number, y: number, z: number) => BlockType
  ): number {
    if (!getBlock) return 0;
    const ix = Math.floor(x);
    const iz = Math.floor(z);
    const startY = Math.max(0, Math.min(23, Math.floor(refY)));
    for (let y = startY; y >= 0; y--) {
      const b = getBlock(ix, y, iz);
      if (
        b !== 'air' &&
        b !== 'water' &&
        b !== 'water_flow' &&
        b !== 'leaves' &&
        b !== 'rope' &&
        b !== 'ladder' &&
        b !== 'sapling' &&
        !b.startsWith('flower_') &&
        b !== 'glow_mushroom' &&
        b !== 'firefly_lamp'
      ) {
        return y + 1;
      }
    }
    return 0;
  }

  raycastObject(clientX: number, clientY: number, obj: THREE.Object3D | null): boolean {
    if (!obj || !obj.visible) return false;
    this.ndc.x = (clientX / window.innerWidth) * 2 - 1;
    this.ndc.y = -(clientY / window.innerHeight) * 2 + 1;
    this.raycaster.setFromCamera(this.ndc, this.camera);
    return this.raycaster.intersectObject(obj, true).length > 0;
  }

  updateCamera(
    focusPos: { x: number; y: number; z: number; yaw?: number; moving?: boolean },
    dtSec: number,
    allowAutoYaw = true,
    trampolineMode?: { active: boolean; anchorY: number },
    demoMode = false,
    getBlock?: (x: number, y: number, z: number) => BlockType
  ): void {
    if (!demoMode) {
      this.demoYawVel = 0;
      this.demoPitchVel = 0;
      this.demoDistVel = 0;
      this.demoAvoidYaw = null;
      this.demoAvoidCooldown = 0;
    }
    if (this.manualOrbitCooldownSec > 0) {
      this.manualOrbitCooldownSec = Math.max(0, this.manualOrbitCooldownSec - dtSec);
    }

    // Mode 3: First-Person (eye-level view, A/D and mouse/touch share yaw seamlessly)
    if (!demoMode && this.cameraBehavior === 'first_person') {
      if (focusPos.yaw !== undefined && this.lastFirstPersonPlayerYaw !== null) {
        const pyDelta = GameScene.normalizeAngle(focusPos.yaw - this.lastFirstPersonPlayerYaw);
        if (Math.abs(pyDelta) > 0.0001) {
          this.yaw += pyDelta;
        }
      }
      this.lastFirstPersonPlayerYaw = focusPos.yaw ?? this.lastFirstPersonPlayerYaw;
      const eyeX = focusPos.x;
      const eyeY = focusPos.y + 1.04;
      const eyeZ = focusPos.z;
      this.target.set(eyeX, eyeY, eyeZ);
      this.camera.position.set(eyeX, eyeY, eyeZ);
      const cp = Math.cos(this.pitch);
      const lookX = eyeX - Math.sin(this.yaw) * cp * 4;
      const lookY = eyeY - Math.sin(this.pitch) * 4;
      const lookZ = eyeZ - Math.cos(this.yaw) * cp * 4;
      this.camera.lookAt(lookX, lookY, lookZ);
      this.skyDome.position.copy(this.camera.position);
      this.sun.target.position.set(this.target.x, 5, this.target.z);
      this.sun.position.set(
        this.target.x + this.activeLightDir.x * 62,
        Math.max(10, 5 + this.activeLightDir.y * 62),
        this.target.z + this.activeLightDir.z * 62
      );
      return;
    }

    const onTrampoline = Boolean(trampolineMode?.active);

    if (!demoMode && !onTrampoline) {
      if (this.cameraBehavior === 'smart') {
        // Mode 1: Smart Follow — smoothly glides behind player & eases pitch/distance toward ideal view
        if (allowAutoYaw && focusPos.yaw !== undefined && this.manualOrbitCooldownSec <= 0) {
          const targetYaw = focusPos.yaw + Math.PI;
          const delta = GameScene.normalizeAngle(targetYaw - this.yaw);
          this.yaw += delta * Math.min(1, dtSec * 3.4);
        }
        const idealPitch = 0.42;
        this.pitch += (idealPitch - this.pitch) * Math.min(1, dtSec * 2.2);
        this.distance += (this.camCfg.camDefaultDist - this.distance) * Math.min(1, dtSec * 1.8);
      } else if (this.cameraBehavior === 'relative' && focusPos.yaw !== undefined) {
        // Mode 2: Keep manual angle & distance relative to player's face/look direction!
        const targetYaw = focusPos.yaw + this.relativeYawOffset;
        const delta = GameScene.normalizeAngle(targetYaw - this.yaw);
        this.yaw += delta * Math.min(1, dtSec * 10.0);
      }
    }

    // Calm zoom-out camera during trampoline jumps so the full bounce arc stays in view without bobbing!
    const desiredY = onTrampoline && trampolineMode ? trampolineMode.anchorY + 2.5 : focusPos.y + 0.8;
    const desiredDist = onTrampoline
      ? Math.max(this.distance, this.camCfg.camTrampolineDist)
      : this.distance;
    this.renderDistance += (desiredDist - this.renderDistance) * Math.min(1, dtSec * (demoMode ? 1.6 : 4.5));

    const desired = new THREE.Vector3(focusPos.x, desiredY, focusPos.z);
    if (this.cameraMode === 'follow' || this.cameraBehavior === 'smart' || this.cameraBehavior === 'relative') {
      this.freeOffset.lerp(new THREE.Vector3(0, 0, 0), Math.min(1, dtSec * 4));
    }
    desired.add(this.freeOffset);
    if (demoMode) {
      // Extra-smooth steadycam tracking: Y glides very gently so 1-block steps never jolt the view
      const alphaXZ = Math.min(1, dtSec * 2.0);
      const alphaY = Math.min(1, dtSec * 1.25);
      this.target.x += (desired.x - this.target.x) * alphaXZ;
      this.target.z += (desired.z - this.target.z) * alphaXZ;
      this.target.y += (desired.y - this.target.y) * alphaY;
    } else {
      this.target.lerp(desired, Math.min(1, dtSec * (onTrampoline ? 3.2 : this.camCfg.camFollowSmooth)));
    }

    // Option B: Full ±90° pitch with smooth floor auto-zoom (never pierces solid ground;
    // flying/diving/cliff edges keep full distance strictly from underneath!).
    const idealHoriz = Math.cos(this.pitch) * this.renderDistance;
    const idealCamX = this.target.x + Math.sin(this.yaw) * idealHoriz;
    const idealRawY = this.target.y + Math.sin(this.pitch) * this.renderDistance;
    const idealCamZ = this.target.z + Math.cos(this.yaw) * idealHoriz;
    const floorUnderCam = this.findSolidFloorUnder(idealCamX, this.target.y + 0.5, idealCamZ, getBlock);
    const minCamY = floorUnderCam + 0.32;

    let targetSpringDist = this.renderDistance;
    if (idealRawY < minCamY && Math.sin(this.pitch) < -0.04) {
      const floorSafeDist = Math.max(0.55, (minCamY - this.target.y) / Math.sin(this.pitch));
      targetSpringDist = Math.min(targetSpringDist, floorSafeDist);
    }

    if (getBlock) {
      const probeHoriz = Math.cos(this.pitch) * targetSpringDist;
      const probeX = this.target.x + Math.sin(this.yaw) * probeHoriz;
      const probeY = Math.max(minCamY, this.target.y + Math.sin(this.pitch) * targetSpringDist);
      const probeZ = this.target.z + Math.cos(this.yaw) * probeHoriz;
      const wallDist = computeSpringArmDistance(
        { x: this.target.x, y: this.target.y + 0.25, z: this.target.z },
        { x: probeX, y: probeY, z: probeZ },
        targetSpringDist,
        getBlock,
        this.cameraBehavior === 'relative' ? 0.65 : this.camCfg.camSpringArmMinDist,
        this.camCfg.camSpringArmBackoff
      );
      targetSpringDist = Math.min(targetSpringDist, wallDist);
    }
    const springSpeed = targetSpringDist < this.springDistance ? 14 : 4.2;
    this.springDistance += (targetSpringDist - this.springDistance) * Math.min(1, dtSec * springSpeed);

    const horiz = Math.cos(this.pitch) * this.springDistance;
    const camX = this.target.x + Math.sin(this.yaw) * horiz;
    const rawCamY = this.target.y + Math.sin(this.pitch) * this.springDistance;
    const camY = Math.max(minCamY, rawCamY);
    const camZ = this.target.z + Math.cos(this.yaw) * horiz;

    this.camera.position.set(camX, camY, camZ);
    this.camera.lookAt(this.target.x, this.target.y, this.target.z);

    // Keep sky dome centered on camera so horizon never shifts as the player walks
    this.skyDome.position.copy(this.camera.position);

    // Keep directional sun/moon shadow frustum following the celestial light angle around the player
    this.sun.target.position.set(this.target.x, 5, this.target.z);
    this.sun.position.set(
      this.target.x + this.activeLightDir.x * 62,
      Math.max(10, 5 + this.activeLightDir.y * 62),
      this.target.z + this.activeLightDir.z * 62
    );
  }

  /**
   * Finds solid voxels strictly between the camera and the player (including cave roofs)
   * so they can be rendered semi-transparently without hiding the floor under the player's feet.
   */
  computeOccludingVoxels(
    playerPos: { x: number; y: number; z: number },
    getBlock: (x: number, y: number, z: number) => BlockType
  ): Set<string> {
    return computeOccludingVoxelsCore(playerPos, this.camera.position, this.yaw, getBlock, {
      frontMargin: this.camCfg.camOccludeFrontMargin,
      springArmMinDist: this.camCfg.camSpringArmMinDist,
      springArmBackoff: this.camCfg.camSpringArmBackoff,
      backClearance: this.camCfg.camOccludeBackClearance,
      topMaxDy: this.camCfg.camOccludeTopMaxDy,
      caveWallThreshold: this.camCfg.camCaveWallThreshold,
      foliageRadius: this.camCfg.camOccludeFoliageRadius,
      leftOffset: this.camCfg.camOccludeLeftOffset,
      rightOffset: this.camCfg.camOccludeRightOffset,
      bottomMargin: this.camCfg.camOccludeBottomMargin,
    });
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

  updateAtmosphere(
    nightMode: boolean,
    dayTime: number,
    playerPos: { x: number; y: number; z: number } | null,
    playerHasGlowLight: boolean,
    lampPositions: { x: number; y: number; z: number }[],
    timeSec: number,
    phases?: { duskStart: number; nightStart: number; dawnStart: number }
  ): void {
    const duskStart = phases?.duskStart ?? 0.625;
    const nightStart = phases?.nightStart ?? 0.6875;
    const dawnStart = phases?.dawnStart ?? 0.9375;
    const duskSpan = Math.max(0.01, nightStart - duskStart);
    const dawnSpan = Math.max(0.01, 1 - dawnStart);

    // 0 = bright day, 1 = moonlit cozy deep blue night; separate sunrise vs sunset factors
    let nightFactor = 0;
    let duskFactor = 0;
    let dawnFactor = 0;
    if (nightMode) {
      if (dayTime >= duskStart && dayTime < nightStart) {
        const t = (dayTime - duskStart) / duskSpan;
        nightFactor = t;
        duskFactor = Math.sin(t * Math.PI);
      } else if (dayTime >= nightStart && dayTime < dawnStart) {
        nightFactor = 1;
      } else if (dayTime >= dawnStart) {
        const t = (dayTime - dawnStart) / dawnSpan;
        nightFactor = 1 - t;
        dawnFactor = Math.sin(t * Math.PI);
      }
    }
    const twilightFactor = Math.max(duskFactor, dawnFactor);

    // Celestial Sun arc (continuous cycle aligned to Dawn and Dusk)
    if (nightMode) {
      if (dayTime >= dawnStart || dayTime <= nightStart) {
        const wrapped = dayTime >= dawnStart ? dayTime - 1 : dayTime;
        const sunSpan = Math.max(0.1, nightStart + dawnSpan);
        const sunPhase = (wrapped + dawnSpan) / sunSpan; // 0..1
        const az = Math.PI * 0.14 + sunPhase * Math.PI * 0.72; // East -> South -> West
        const elev = Math.sin(sunPhase * Math.PI) * 0.62 - 0.05;
        this.tmpSunDir.set(
          Math.cos(elev) * Math.cos(az),
          Math.sin(elev),
          -Math.cos(elev) * Math.sin(az)
        ).normalize();
      } else {
        const nightSpan = Math.max(0.05, dawnStart - nightStart);
        const nightU = (dayTime - nightStart) / nightSpan;
        const az = Math.PI * 0.86 + nightU * Math.PI * 1.28;
        const elev = -0.05 - Math.sin(nightU * Math.PI) * 0.45;
        this.tmpSunDir.set(
          Math.cos(elev) * Math.cos(az),
          Math.sin(elev),
          -Math.cos(elev) * Math.sin(az)
        ).normalize();
      }
    } else {
      // Pleasant mid-morning sun clearly visible above horizon
      const elev = 0.38;
      const az = 0.65;
      this.tmpSunDir.set(
        Math.cos(elev) * Math.cos(az),
        Math.sin(elev),
        -Math.cos(elev) * Math.sin(az)
      ).normalize();
    }

    // Moon arc (rises smoothly during dusk and sets smoothly at dawn)
    const moonSpanStart = duskStart + 0.005;
    const moonSpanLen = Math.max(0.1, 0.995 - moonSpanStart);
    const moonPhase = Math.max(0, Math.min(1, (dayTime - moonSpanStart) / moonSpanLen));
    const moonAz = Math.PI * 0.16 + moonPhase * Math.PI * 0.68;
    const moonElev = Math.sin(moonPhase * Math.PI) * 0.56 - 0.04;
    this.tmpMoonDir.set(
      Math.cos(moonElev) * Math.cos(moonAz),
      Math.sin(moonElev),
      -Math.cos(moonElev) * Math.sin(moonAz)
    ).normalize();

    // Rich Sky Dome palette blending Day -> Sunset/Sunrise -> Cozy Starlit Night
    this.tmpZenithWork.copy(this.tmpDayZenith).lerp(this.tmpNightZenith, nightFactor);
    this.tmpHorizonWork.copy(this.tmpDayHorizon).lerp(this.tmpNightHorizon, nightFactor);
    this.tmpGroundWork.copy(this.tmpDayGround).lerp(this.tmpNightGround, nightFactor);

    if (dawnFactor > 0.01) {
      this.tmpZenithWork.lerp(this.tmpSunriseZenith, dawnFactor * 0.72);
      this.tmpHorizonWork.lerp(this.tmpSunriseHorizon, dawnFactor * 0.85);
      this.tmpGlowWork.setHex(0xffd27a);
    } else if (duskFactor > 0.01) {
      this.tmpZenithWork.lerp(this.tmpSunsetZenith, duskFactor * 0.78);
      this.tmpHorizonWork.lerp(this.tmpSunsetHorizon, duskFactor * 0.9);
      this.tmpGlowWork.setHex(0xff8e53);
    } else {
      this.tmpGlowWork.setHex(0xffe082);
    }

    this.skyUniforms.uZenithColor.value.copy(this.tmpZenithWork);
    this.skyUniforms.uHorizonColor.value.copy(this.tmpHorizonWork);
    this.skyUniforms.uGroundColor.value.copy(this.tmpGroundWork);
    this.skyUniforms.uSunDir.value.copy(this.tmpSunDir);
    this.skyUniforms.uSunGlowColor.value.copy(this.tmpGlowWork);
    this.skyUniforms.uSunGlowStrength.value =
      nightFactor >= 0.95 ? 0 : 0.35 + twilightFactor * 0.65;

    // Sync scene background & fog to horizon so distant terrain melts into golden/blue skies
    (this.scene.background as THREE.Color).copy(this.tmpHorizonWork);
    if (this.scene.fog instanceof THREE.Fog) {
      this.scene.fog.color.copy(this.tmpHorizonWork);
      this.scene.fog.near = 60 - nightFactor * 14;
      this.scene.fog.far = 145 - nightFactor * 22;
    }

    // Update visible Sun & Moon positions anchored to camera sky sphere
    const camPos = this.camera.position;
    this.skyDome.position.copy(camPos);

    const showSun = this.tmpSunDir.y > -0.045;
    this.sunMesh.visible = showSun;
    if (showSun) {
      this.sunMesh.position.set(
        camPos.x + this.tmpSunDir.x * 155,
        camPos.y + this.tmpSunDir.y * 155,
        camPos.z + this.tmpSunDir.z * 155
      );
      const sunWarm = Math.max(twilightFactor, Math.max(0, 1 - this.tmpSunDir.y * 3.0));
      const sunHorizonFade = Math.max(0, Math.min(1, (this.tmpSunDir.y + 0.045) / 0.14));
      this.sunDiskMat.color.setHex(0xfff59d).lerp(
        this.tmpGlowWork.setHex(duskFactor >= dawnFactor ? 0xff8a50 : 0xffb74d),
        sunWarm * 0.72
      );
      (this.sunGlowSprite.material as THREE.SpriteMaterial).opacity =
        sunHorizonFade * Math.max(0.15, 0.85 * (1 - nightFactor * 0.75));
    }

    // Active directional light blends smoothly between Sun and Moon across twilight
    const lightBlend = Math.max(0, Math.min(1, (nightFactor - 0.45) / 0.30));
    this.activeLightDir.copy(this.tmpSunDir).lerp(this.tmpMoonDir, lightBlend);
    this.activeLightDir.y = Math.max(0.24, this.activeLightDir.y);
    this.activeLightDir.normalize();

    // Moonlit cozy blue outdoors (never pitch black/scary!)
    this.hemi.intensity = 0.56 - nightFactor * 0.28;
    this.sun.intensity = 1.38 - nightFactor * 1.04;
    this.sun.color.setHex(
      nightFactor > 0.5
        ? 0xb3d4ff
        : duskFactor > 0.2
        ? 0xffa870
        : dawnFactor > 0.2
        ? 0xffcf99
        : 0xfff6dc
    );

    const showMoon = nightMode && nightFactor > 0.08 && this.tmpMoonDir.y > -0.035;
    const showStars = nightMode && nightFactor > 0.12;
    this.moonMesh.visible = showMoon;
    this.starPoints.visible = showStars;
    if (showMoon) {
      this.moonMesh.position.set(
        camPos.x + this.tmpMoonDir.x * 150,
        camPos.y + this.tmpMoonDir.y * 150,
        camPos.z + this.tmpMoonDir.z * 150
      );
      const moonHorizonFade = Math.max(0, Math.min(1, (this.tmpMoonDir.y + 0.035) / 0.12));
      (this.moonGlowSprite.material as THREE.SpriteMaterial).opacity =
        moonHorizonFade * Math.min(0.85, nightFactor * 0.9);
    }
    if (showStars) {
      this.starPoints.position.copy(camPos);
      (this.starPoints.material as THREE.PointsMaterial).opacity = Math.min(0.96, nightFactor);
    }

    if (playerPos && playerHasGlowLight) {
      this.playerLight.position.set(playerPos.x, playerPos.y + 1.1, playerPos.z);
      this.playerLight.intensity = 2.6 + Math.sin(timeSec * 5) * 0.15;
    } else {
      this.playerLight.intensity = 0;
    }

    for (let i = 0; i < this.lampLights.length; i++) {
      const lp = lampPositions[i];
      if (lp) {
        this.lampLights[i].position.set(lp.x + 0.5, lp.y + 0.6, lp.z + 0.5);
        this.lampLights[i].intensity = 2.2;
      } else {
        this.lampLights[i].intensity = 0;
      }
    }
  }

  onContextRestored(cb: () => void): void {
    this.onContextRestoredCb = cb;
  }

  private handleContextLost = (e: Event): void => {
    e.preventDefault();
    this.contextLost = true;
  };

  private handleContextRestored = (): void => {
    this.contextLost = false;
    this.handleResize();
    this.onContextRestoredCb?.();
  };

  render(): void {
    if (this.contextLost) return;
    this.renderer.render(this.scene, this.camera);
  }

  dispose(): void {
    this.boundCanvas.removeEventListener('webglcontextlost', this.handleContextLost);
    this.boundCanvas.removeEventListener('webglcontextrestored', this.handleContextRestored);
    window.removeEventListener('resize', this.handleResize);
    this.renderer.dispose();
  }
}
