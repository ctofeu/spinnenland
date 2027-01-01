/** Minimalist icon-only analog Day/Night clock dial with 4 dynamic phase sectors and rotating hand. */
export class DayNightDialWidget {
  readonly element: HTMLDivElement;
  private handEl: SVGLineElement;
  private phaseSig = '';

  constructor() {
    this.element = document.createElement('div');
    this.element.className = 'hud-group day-night-dial hidden';
    this.handEl = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    this.setPhases(0.625, 0.6875, 0.9375);
  }

  setPhases(duskStart: number, nightStart: number, dawnStart: number): void {
    const sig = `${duskStart.toFixed(3)}|${nightStart.toFixed(3)}|${dawnStart.toFixed(3)}`;
    if (sig === this.phaseSig) return;
    this.phaseSig = sig;

    const sectorPath = (startFrac: number, endFrac: number): string => {
      const r = 18;
      const cx = 22;
      const cy = 22;
      const a0 = startFrac * Math.PI * 2 - Math.PI / 2;
      const a1 = endFrac * Math.PI * 2 - Math.PI / 2;
      const x0 = cx + Math.cos(a0) * r;
      const y0 = cy + Math.sin(a0) * r;
      const x1 = cx + Math.cos(a1) * r;
      const y1 = cy + Math.sin(a1) * r;
      const large = endFrac - startFrac > 0.5 ? 1 : 0;
      return `M ${cx} ${cy} L ${x0.toFixed(2)} ${y0.toFixed(2)} A ${r} ${r} 0 ${large} 1 ${x1.toFixed(2)} ${y1.toFixed(2)} Z`;
    };

    const sunPtA = (duskStart * 0.5) * Math.PI * 2 - Math.PI / 2;
    const moonPtA = ((nightStart + dawnStart) * 0.5) * Math.PI * 2 - Math.PI / 2;
    this.element.innerHTML = `<svg viewBox="0 0 44 44" aria-hidden="true">
      <path d="${sectorPath(0, duskStart)}" fill="#64b5f6"/>
      <path d="${sectorPath(duskStart, nightStart)}" fill="#ff8a65"/>
      <path d="${sectorPath(nightStart, dawnStart)}" fill="#3949ab"/>
      <path d="${sectorPath(dawnStart, 1)}" fill="#ffb74d"/>
      <circle cx="${(22 + Math.cos(sunPtA) * 11.5).toFixed(2)}" cy="${(22 + Math.sin(sunPtA) * 11.5).toFixed(2)}" r="3.1" fill="#ffeb3b"/>
      <circle cx="${(22 + Math.cos(moonPtA) * 11.5).toFixed(2)}" cy="${(22 + Math.sin(moonPtA) * 11.5).toFixed(2)}" r="2.6" fill="#fff59d"/>
      <circle cx="22" cy="22" r="18" fill="none" stroke="#3a2d22" stroke-opacity="0.3" stroke-width="2"/>
      <line class="day-night-hand" x1="22" y1="22" x2="22" y2="6" stroke="#2a2018" stroke-width="2.6" stroke-linecap="round"/>
      <circle cx="22" cy="22" r="2.8" fill="#2a2018" stroke="#fff" stroke-width="1"/>
    </svg>`;
    this.handEl = this.element.querySelector('.day-night-hand') as SVGLineElement;
  }

  setDayTime(dayTime: number): void {
    const wrapped = ((dayTime % 1) + 1) % 1;
    this.handEl.setAttribute('transform', `rotate(${(wrapped * 360).toFixed(1)} 22 22)`);
  }

  setVisible(visible: boolean): void {
    this.element.classList.toggle('hidden', !visible);
  }
}
