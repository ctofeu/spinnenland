export interface VirtualJoystickValue {
  x: number;
  y: number;
}

export interface VirtualJoystickOptions {
  onLockedAttempt?(): void;
}

/**
 * Pointer-capture analog 2D virtual thumbstick for touch flight, diving,
 * and keyboard-less touch walking/swimming.
 */
export class VirtualJoystick {
  readonly element: HTMLDivElement;
  private readonly knob: HTMLDivElement;
  private readonly opts: VirtualJoystickOptions;
  private activePointerId: number | null = null;
  private value: VirtualJoystickValue = { x: 0, y: 0 };
  private locked = false;
  private visible = false;
  private readonly maxRadius = 34;
  private readonly deadzone = 0.12;

  constructor(root: HTMLElement, opts: VirtualJoystickOptions = {}) {
    this.opts = opts;
    this.element = document.createElement('div');
    this.element.className = 'vjoy-base hidden';
    this.element.setAttribute('aria-hidden', 'true');

    this.knob = document.createElement('div');
    this.knob.className = 'vjoy-knob';
    this.element.appendChild(this.knob);

    this.element.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      e.preventDefault();
      if (this.locked) {
        this.opts.onLockedAttempt?.();
        return;
      }
      if (this.activePointerId !== null) return;
      this.activePointerId = e.pointerId;
      this.element.setPointerCapture?.(e.pointerId);
      this.updateFromPointer(e.clientX, e.clientY);
    });

    this.element.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.activePointerId) return;
      e.stopPropagation();
      e.preventDefault();
      this.updateFromPointer(e.clientX, e.clientY);
    });

    const release = (e: PointerEvent) => {
      if (e.pointerId !== this.activePointerId) return;
      e.stopPropagation();
      this.reset();
    };
    this.element.addEventListener('pointerup', release);
    this.element.addEventListener('pointercancel', release);

    root.appendChild(this.element);
  }

  private updateFromPointer(clientX: number, clientY: number): void {
    const rect = this.element.getBoundingClientRect();
    const cx = rect.left + rect.width * 0.5;
    const cy = rect.top + rect.height * 0.5;
    const dx = clientX - cx;
    const dy = clientY - cy;
    const dist = Math.hypot(dx, dy);
    const clampedDist = Math.min(this.maxRadius, dist);
    const scale = dist > 0.001 ? clampedDist / dist : 0;
    const kx = dx * scale;
    const ky = dy * scale;

    this.knob.style.transform = `translate(${kx}px, ${ky}px)`;

    const nx = clampedDist / this.maxRadius;
    if (nx < this.deadzone) {
      this.value = { x: 0, y: 0 };
      return;
    }
    const mag = (nx - this.deadzone) / (1 - this.deadzone);
    this.value = {
      x: (dx / (dist || 1)) * mag,
      y: -(dy / (dist || 1)) * mag,
    };
  }

  setVisible(visible: boolean): void {
    if (this.visible === visible) return;
    this.visible = visible;
    this.element.classList.toggle('hidden', !visible);
    if (!visible) this.reset();
  }

  setLocked(locked: boolean): void {
    if (this.locked === locked) return;
    this.locked = locked;
    this.element.classList.toggle('vjoy-locked', locked);
    if (locked) this.reset();
  }

  getValue(): VirtualJoystickValue {
    return this.value;
  }

  isActive(): boolean {
    return this.activePointerId !== null || Math.abs(this.value.x) > 0.01 || Math.abs(this.value.y) > 0.01;
  }

  reset(): void {
    this.activePointerId = null;
    this.value = { x: 0, y: 0 };
    this.knob.style.transform = 'translate(0px, 0px)';
  }
}
