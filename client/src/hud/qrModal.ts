import { ICONS } from '../hudIcons';
import { t } from '../i18n';

export interface HudDomHelpers {
  makeBtn: (svg: string, onClick: () => void, extraClass?: string) => HTMLButtonElement;
  bindTooltip: (el: HTMLElement, getText: () => string) => void;
  bindText: (el: HTMLElement, getText: () => string) => void;
}

/** Self-contained QR invite modal (used for both LAN host and Browser-P2P rooms). */
export class QrModalController {
  readonly element: HTMLDivElement;
  private qrFrame: HTMLDivElement;
  private roomCodePill: HTMLDivElement;
  private qrLink: HTMLAnchorElement;

  constructor(root: HTMLElement, h: HudDomHelpers) {
    this.element = document.createElement('div');
    this.element.className = 'modal-backdrop hidden';
    this.element.addEventListener('click', () => this.close());

    const card = document.createElement('div');
    card.className = 'modal-card';
    card.addEventListener('click', (e) => e.stopPropagation());

    this.qrFrame = document.createElement('div');
    this.qrFrame.className = 'qr-frame';

    this.roomCodePill = document.createElement('div');
    this.roomCodePill.className = 'room-code-pill';

    this.qrLink = document.createElement('a');
    this.qrLink.target = '_blank';
    this.qrLink.rel = 'noopener';
    this.qrLink.style.color = '#1e88e5';
    this.qrLink.style.fontWeight = '700';
    this.qrLink.style.fontSize = '14px';

    const qrPrivacyLink = document.createElement('a');
    qrPrivacyLink.href = './datenschutz.html';
    qrPrivacyLink.target = '_blank';
    qrPrivacyLink.rel = 'noopener nofollow';
    qrPrivacyLink.className = 'qr-privacy-link';
    h.bindText(qrPrivacyLink, () => t('privacyP2pLink'));

    const closeBtn = h.makeBtn(ICONS.close, () => this.close(), '');
    h.bindTooltip(closeBtn, () => t('close'));

    card.append(this.qrFrame, this.roomCodePill, this.qrLink, qrPrivacyLink, closeBtn);
    this.element.appendChild(card);
    root.appendChild(this.element);
  }

  open(): void {
    this.element.classList.remove('hidden');
  }

  close(): void {
    this.element.classList.add('hidden');
  }

  update(qrSvg: string, roomCode: string, joinUrl: string): void {
    this.qrFrame.innerHTML = qrSvg;
    this.roomCodePill.textContent = roomCode;
    this.qrLink.textContent = joinUrl;
    this.qrLink.href = joinUrl;
  }
}
