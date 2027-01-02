import { ICONS } from '../hudIcons';
import { t } from '../i18n';

export interface HudDomHelpers {
  makeBtn: (svg: string, onClick: () => void, extraClass?: string) => HTMLButtonElement;
  bindTooltip: (el: HTMLElement, getText: () => string) => void;
  bindText: (el: HTMLElement, getText: () => string) => void;
}

export interface QrModalCallbacks {
  onStartDemo(): void;
  onExitDemo(): void;
  onOpenDemoSettings?(): void;
}

/** Self-contained QR invite modal (used for both LAN host and Browser-P2P rooms) + compact corner badge for Demo Mode. */
export class QrModalController {
  readonly element: HTMLDivElement;
  readonly cornerBadge: HTMLDivElement;
  private qrFrame: HTMLDivElement;
  private roomCodePill: HTMLDivElement;
  private clientCounterPill: HTMLDivElement;
  private clientCountSpan: HTMLSpanElement;
  private hostStatusPill: HTMLDivElement;
  private qrLink: HTMLAnchorElement;
  private demoBtn: HTMLButtonElement;
  private cornerQrFrame: HTMLDivElement;
  private cornerCodePill: HTMLDivElement;

  constructor(root: HTMLElement, h: HudDomHelpers, cb?: QrModalCallbacks) {
    this.element = document.createElement('div');
    this.element.className = 'modal-backdrop hidden';
    this.element.addEventListener('click', () => this.close());

    const card = document.createElement('div');
    card.className = 'modal-card';
    card.addEventListener('click', (e) => e.stopPropagation());

    this.qrFrame = document.createElement('div');
    this.qrFrame.className = 'qr-frame';

    const roomMetaRow = document.createElement('div');
    roomMetaRow.className = 'qr-meta-row';

    this.roomCodePill = document.createElement('div');
    this.roomCodePill.className = 'room-code-pill';

    this.clientCounterPill = document.createElement('div');
    this.clientCounterPill.className = 'qr-client-pill';
    const clientDot = document.createElement('span');
    clientDot.className = 'qr-client-dot';
    const clientIcon = document.createElement('span');
    clientIcon.className = 'qr-client-icon';
    clientIcon.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="8.5" r="3.2" fill="currentColor"/><path d="M3.5 18.5c0-3 2.5-5 5.5-5s5.5 2 5.5 5" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"/><circle cx="16.5" cy="9.5" r="2.6" fill="currentColor" opacity="0.8"/><path d="M14.5 18.5c.3-2.2 1.8-3.8 4-3.8 1.5 0 2.6.7 3 2" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" opacity="0.8"/></svg>`;
    this.clientCountSpan = document.createElement('span');
    this.clientCountSpan.className = 'qr-client-count';
    this.clientCountSpan.textContent = '0';
    this.clientCounterPill.append(clientDot, clientIcon, this.clientCountSpan);

    roomMetaRow.append(this.roomCodePill, this.clientCounterPill);

    this.hostStatusPill = document.createElement('div');
    this.hostStatusPill.className = 'qr-host-status hidden';

    this.qrLink = document.createElement('a');
    this.qrLink.target = '_blank';
    this.qrLink.rel = 'noopener';
    this.qrLink.style.color = '#1e88e5';
    this.qrLink.style.fontWeight = '700';
    this.qrLink.style.fontSize = '14px';

    const demoBtn = document.createElement('button');
    this.demoBtn = demoBtn;
    demoBtn.type = 'button';
    demoBtn.className = 'world-create-btn demo-start-btn';
    const demoIcon = document.createElement('span');
    demoIcon.className = 'world-inline-icon';
    demoIcon.innerHTML = `<svg viewBox="0 0 24 24"><path d="M7 5l12 7-12 7z" fill="currentColor"/></svg>`;
    const demoLabel = document.createElement('span');
    h.bindText(demoLabel, () => t('demoModeStart'));
    demoBtn.append(demoIcon, demoLabel);
    h.bindTooltip(demoBtn, () => t('demoModeStart'));
    demoBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.close();
      cb?.onStartDemo();
    });

    const demoActionRow = document.createElement('div');
    demoActionRow.className = 'demo-action-row';
    const demoSettingsBtn = h.makeBtn(
      `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3.4" fill="none" stroke="currentColor" stroke-width="2.1"/><path d="M19.4 13.5a7.5 7.5 0 0 0 0-3l2-1.5-2-3.4-2.4 1a7.4 7.4 0 0 0-2.6-1.5L14 2.5h-4l-.4 2.6a7.4 7.4 0 0 0-2.6 1.5l-2.4-1-2 3.4 2 1.5a7.5 7.5 0 0 0 0 3l-2 1.5 2 3.4 2.4-1a7.4 7.4 0 0 0 2.6 1.5l.4 2.6h4l.4-2.6a7.4 7.4 0 0 0 2.6-1.5l2.4 1 2-3.4z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>`,
      () => {
        this.close();
        cb?.onOpenDemoSettings?.();
      },
      'demo-settings-btn'
    );
    h.bindTooltip(demoSettingsBtn, () => t('settingsCatDemo'));
    demoActionRow.append(demoBtn, demoSettingsBtn);

    const qrPrivacyLink = document.createElement('a');
    qrPrivacyLink.href = './datenschutz.html';
    qrPrivacyLink.target = '_blank';
    qrPrivacyLink.rel = 'noopener nofollow';
    qrPrivacyLink.className = 'qr-privacy-link';
    h.bindText(qrPrivacyLink, () => t('privacyP2pLink'));

    const closeBtn = h.makeBtn(ICONS.close, () => this.close(), '');
    h.bindTooltip(closeBtn, () => t('close'));

    card.append(
      this.qrFrame,
      roomMetaRow,
      this.hostStatusPill,
      this.qrLink,
      demoActionRow,
      qrPrivacyLink,
      closeBtn
    );
    this.element.appendChild(card);
    root.appendChild(this.element);

    // Compact scannable corner QR badge displayed in top-right during Demo Mode
    this.cornerBadge = document.createElement('div');
    this.cornerBadge.className = 'demo-qr-corner hidden';
    h.bindTooltip(this.cornerBadge, () => t('demoModeExit'));
    this.cornerQrFrame = document.createElement('div');
    this.cornerQrFrame.className = 'demo-qr-frame';
    this.cornerCodePill = document.createElement('div');
    this.cornerCodePill.className = 'demo-qr-code';
    this.cornerBadge.append(this.cornerQrFrame, this.cornerCodePill);
    this.cornerBadge.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.cornerBadge.addEventListener('click', (e) => {
      e.stopPropagation();
      cb?.onExitDemo();
    });
    root.appendChild(this.cornerBadge);
  }

  open(): void {
    this.element.classList.remove('hidden');
  }

  close(): void {
    this.element.classList.add('hidden');
  }

  setDemoCornerVisible(visible: boolean): void {
    this.cornerBadge.classList.toggle('hidden', !visible);
  }

  setDemoAllowed(allowed: boolean): void {
    this.demoBtn.classList.toggle('hidden', !allowed);
  }

  update(
    qrSvg: string,
    roomCode: string,
    joinUrl: string,
    hostStatus?: string,
    connectedClients = 0
  ): void {
    this.qrFrame.innerHTML = qrSvg;
    this.roomCodePill.textContent = roomCode;
    this.clientCountSpan.textContent = `${Math.max(0, connectedClients)}`;
    this.clientCounterPill.classList.toggle('has-clients', connectedClients > 0);
    if (hostStatus) {
      this.hostStatusPill.textContent = hostStatus;
      this.hostStatusPill.classList.remove('hidden');
    } else {
      this.hostStatusPill.textContent = '';
      this.hostStatusPill.classList.add('hidden');
    }
    this.qrLink.textContent = joinUrl;
    this.qrLink.href = joinUrl;
    this.cornerQrFrame.innerHTML = qrSvg;
    this.cornerCodePill.textContent = roomCode;
  }
}
