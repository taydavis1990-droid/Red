import type { Creature } from '../creatures/Creature';
import { isGraphicsQuality, type GraphicsQuality } from '../core/GraphicsConfig';
import {
  RACE_ATTRIBUTES,
  type CharacterClass,
  type CharacterData,
  type GameLocation,
  type Race,
  type TowerProgression,
} from '../core/types';
import {
  CHARACTER_CLASSES,
  getBusterDamageBonusPercent,
  getDefaultWeapon,
  getPlayableWeapons,
  getWeaponAssetConfig,
  type WeaponAssetConfig,
} from '../player/WeaponConfig';
import { WeaponPreview } from './WeaponPreview';

export interface UIActions {
  start: (race: Race, name: string, characterClass: CharacterClass, weapon: string) => void;
  preview: (race: Race, characterClass: CharacterClass, weapon: string) => void;
  continue: () => void;
  attack: () => void;
  heavyAttack: () => void;
  jump: () => void;
  interact: () => void;
  spirit: () => void;
  cast: () => void;
  dodge: () => void;
  eruption: () => void;
  camera: () => void;
  toggleInventory: () => void;
  toggleTyrannosaurusTest: () => void;
  equipItem: (item: string) => void;
  setGraphicsQuality: (quality: GraphicsQuality) => void;
  setBlocking: (blocked: boolean) => void;
  setSprinting: (sprinting: boolean) => void;
}

type GamePanelName = 'inventory' | 'equipment' | 'character' | 'companion' | 'quests' | 'map' | 'settings';

interface LandmarkStatus {
  name: string;
  x: number;
  z: number;
  discovered: boolean;
}

interface GameUIState {
  character: CharacterData;
  health: number;
  stamina: number;
  mana: number;
  camera: string;
  prompt: string;
  companion: Creature | null;
  spiritActive: boolean;
  spiritCooldown: number;
  graphicsQuality: GraphicsQuality;
  landmarks: LandmarkStatus[];
  location: GameLocation;
  tower: TowerProgression;
  tyrannosaurusTestActive: boolean;
  eruptionCharge: number;
  eruptionCooldownRemaining: number;
  attackCooldown: number;
  dodgeCooldownRemaining: number;
  arcaneCooldownRemaining: number;
  supportsHeavyAttack: boolean;
  canCastArcane: boolean;
  boss?: {
    id: string;
    name: string;
    health: number;
    maxHealth: number;
    phase: number;
    visualStatus: string;
  };
}

interface MobileControlSettings {
  scale: number;
  joystickSize: number;
  buttonSize: number;
  opacity: number;
  leftHanded: boolean;
  labels: boolean;
}

interface MobileAction {
  action: 'attack' | 'heavy-attack' | 'block' | 'dodge' | 'cast' | 'interact' | 'eruption';
  icon: string;
  label: string;
  primary?: boolean;
}

const MOBILE_CONTROLS_STORAGE_KEY = 'red-mobile-controls-v1';
const DEFAULT_MOBILE_CONTROLS: MobileControlSettings = {
  scale: 1,
  joystickSize: 120,
  buttonSize: 56,
  opacity: 0.88,
  leftHanded: false,
  labels: true,
};

function loadMobileControlSettings(): MobileControlSettings {
  try {
    const stored = localStorage.getItem(MOBILE_CONTROLS_STORAGE_KEY);
    if (!stored) return { ...DEFAULT_MOBILE_CONTROLS };
    const value = JSON.parse(stored) as Partial<MobileControlSettings>;
    return {
      scale: typeof value.scale === 'number' ? Math.min(1.3, Math.max(0.75, value.scale)) : DEFAULT_MOBILE_CONTROLS.scale,
      joystickSize: typeof value.joystickSize === 'number' ? Math.min(152, Math.max(84, value.joystickSize)) : DEFAULT_MOBILE_CONTROLS.joystickSize,
      buttonSize: typeof value.buttonSize === 'number' ? Math.min(76, Math.max(44, value.buttonSize)) : DEFAULT_MOBILE_CONTROLS.buttonSize,
      opacity: typeof value.opacity === 'number' ? Math.min(1, Math.max(0.35, value.opacity)) : DEFAULT_MOBILE_CONTROLS.opacity,
      leftHanded: value.leftHanded === true,
      labels: value.labels !== false,
    };
  } catch {
    return { ...DEFAULT_MOBILE_CONTROLS };
  }
}

const GAME_PANELS: Array<{ id: GamePanelName; label: string; icon: string }> = [
  { id: 'inventory', label: 'Pack', icon: '▤' },
  { id: 'equipment', label: 'Gear', icon: '⚒' },
  { id: 'character', label: 'Attributes', icon: '♙' },
  { id: 'companion', label: 'Companion', icon: '◈' },
  { id: 'quests', label: 'Quests', icon: '◇' },
  { id: 'map', label: 'Map', icon: '⌖' },
  { id: 'settings', label: 'Settings', icon: '⚙' },
];

export class UI {
  private readonly menu: HTMLDivElement;
  private readonly hud: HTMLDivElement;
  private readonly toast: HTMLDivElement;
  private readonly gamePanel: HTMLDivElement;
  private readonly portalTransition: HTMLDivElement;
  private toastTimeout = 0;
  private panelCloseTimeout = 0;
  private selectedRace: Race = 'Human';
  private selectedClass: CharacterClass = 'knight';
  private selectedWeapon = 'Broadsword';
  private currentCharacter: CharacterData | null = null;
  private latestUpdate: GameUIState | null = null;
  private activePanel: GamePanelName | null = null;
  private panelTrigger: HTMLElement | null = null;
  private panelSnapshot = '';
  private menuTransitionTimeout = 0;
  private weaponPreview: WeaponPreview | null = null;
  private previewWeaponName: string | null = null;
  private mobileControlsKey = '';
  private graphicsQuality: GraphicsQuality = 'high';
  private mobileControlSettings = loadMobileControlSettings();
  private readonly heldPointers = new Map<number, 'block' | 'sprint'>();
  private readonly activeButtonPointers = new Map<number, HTMLButtonElement>();
  private readonly buttons = new Map<string, HTMLButtonElement[]>();
  private suppressedTouchActionClick: { button: HTMLButtonElement; expiresAt: number } | null = null;
  private readonly onRootClick = (event: MouseEvent): void => this.handleClick(event);
  private readonly onRootChange = (event: Event): void => this.handleChange(event);
  private readonly onRootInput = (event: Event): void => this.handleChange(event);
  private readonly onRootPointerDown = (event: PointerEvent): void => this.handlePointerDown(event);
  private readonly onGlobalPointerEnd = (event: PointerEvent): void => this.releaseHeldPointer(
    event.pointerId,
    event.type === 'pointerup' ? event : undefined,
  );
  private readonly onGlobalBlur = (): void => this.releaseHeldControls();
  private readonly onOrientationChange = (): void => {
    this.releaseHeldControls();
    this.applyMobileControlSettings();
  };
  private readonly onVisibilityChange = (): void => {
    if (document.visibilityState !== 'visible') this.releaseHeldControls();
  };
  private readonly onGlobalKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape' && this.activePanel) {
      event.preventDefault();
      this.closePanel();
    } else if (event.key === 'Tab' && this.activePanel) {
      const focusable = [...this.gamePanel.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')];
      const first = focusable[0];
      const last = focusable.at(-1);
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    }
  };

  constructor(private readonly root: HTMLElement, private readonly actions: UIActions) {
    this.menu = document.createElement('div');
    this.menu.className = 'screen menu-screen';
    this.hud = document.createElement('div');
    this.hud.className = 'hud hidden';
    this.toast = document.createElement('div');
    this.toast.className = 'toast';
    this.gamePanel = document.createElement('div');
    this.gamePanel.className = 'game-panel-overlay hidden';
    this.portalTransition = document.createElement('div');
    this.portalTransition.className = 'portal-transition';
    this.portalTransition.setAttribute('aria-hidden', 'true');
    this.portalTransition.textContent = 'CROSSING THE VEIL';
    root.append(this.menu, this.hud, this.toast, this.gamePanel, this.portalTransition);
    this.renderMenu(null);
    this.menu.classList.add('hidden');
    this.root.addEventListener('click', this.onRootClick);
    this.root.addEventListener('change', this.onRootChange);
    this.root.addEventListener('input', this.onRootInput);
    this.root.addEventListener('pointerdown', this.onRootPointerDown);
    window.addEventListener('pointerup', this.onGlobalPointerEnd);
    window.addEventListener('pointercancel', this.onGlobalPointerEnd);
    window.addEventListener('blur', this.onGlobalBlur);
    document.addEventListener('visibilitychange', this.onVisibilityChange);
    window.addEventListener('resize', this.applyMobileControlSettings);
    window.addEventListener('orientationchange', this.onOrientationChange);
    window.visualViewport?.addEventListener('resize', this.applyMobileControlSettings);
    window.addEventListener('keydown', this.onGlobalKeyDown);
  }

  get isPanelOpen(): boolean {
    return this.activePanel !== null;
  }

  dispose(): void {
    window.clearTimeout(this.toastTimeout);
    window.clearTimeout(this.panelCloseTimeout);
    window.clearTimeout(this.menuTransitionTimeout);
    this.weaponPreview?.dispose();
    this.weaponPreview = null;
    this.previewWeaponName = null;
    this.root.removeEventListener('click', this.onRootClick);
    this.root.removeEventListener('change', this.onRootChange);
    this.root.removeEventListener('input', this.onRootInput);
    this.root.removeEventListener('pointerdown', this.onRootPointerDown);
    window.removeEventListener('pointerup', this.onGlobalPointerEnd);
    window.removeEventListener('pointercancel', this.onGlobalPointerEnd);
    window.removeEventListener('blur', this.onGlobalBlur);
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    window.removeEventListener('resize', this.applyMobileControlSettings);
    window.removeEventListener('orientationchange', this.onOrientationChange);
    window.visualViewport?.removeEventListener('resize', this.applyMobileControlSettings);
    window.removeEventListener('keydown', this.onGlobalKeyDown);
    this.releaseHeldControls();
    this.menu.remove();
    this.hud.remove();
    this.toast.remove();
    this.gamePanel.remove();
    this.portalTransition.remove();
    this.buttons.clear();
  }

  async playPortalTransition(transition: () => void): Promise<void> {
    this.portalTransition.classList.add('visible');
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    await new Promise<void>((resolve) => window.setTimeout(resolve, 180));
    try {
      transition();
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    } finally {
      this.portalTransition.classList.remove('visible');
    }
    await new Promise<void>((resolve) => window.setTimeout(resolve, 220));
  }

  private renderMenu(save: CharacterData | null): void {
    this.weaponPreview?.dispose();
    this.weaponPreview = null;
    this.previewWeaponName = null;
    this.menu.innerHTML = `
      <div class="menu-layout">
        <header class="menu-brand" aria-label="R.E.D. Realm of Eternal Dragons">
          <span class="brand-mark">R.E.D.</span><span class="brand-divider"></span>
          <span class="brand-name">REALM OF<br>ETERNAL DRAGONS</span>
        </header>
        <main class="menu-panel">
          <div class="eyebrow">A REALM ON THE EDGE OF MEMORY</div>
          <h1>THE FORGOTTEN<br><span>VALLEY</span></h1>
          <p class="menu-copy">Beyond the old frontier, an ancient power stirs beneath the mist.</p>
          ${save ? `<button class="continue-button" data-action="continue"><span class="continue-icon">↗</span><span><small>CONTINUE YOUR JOURNEY</small><strong>${this.escape(save.name)} <i>·</i> ${this.escape(save.race)}</strong></span><span class="continue-arrow">→</span></button>` : ''}
          <div class="section-heading"><span>01</span><span>CHOOSE YOUR CLASS</span><i></i></div>
          <div class="class-grid" role="group" aria-label="Choose a playable class">
            ${CHARACTER_CLASSES.map((characterClass) => `
              <button type="button" class="class-card ${characterClass.id === this.selectedClass ? 'selected' : ''}" data-class="${characterClass.id}" aria-pressed="${characterClass.id === this.selectedClass}" ${characterClass.available ? '' : `disabled title="${this.escape(characterClass.unavailableReason ?? 'Unavailable')}"`}>
                <strong>${this.escape(characterClass.name)}</strong>
                <small>${this.escape(characterClass.subtitle)}</small>
                ${characterClass.available ? '' : '<em>INCOMPLETE</em>'}
              </button>`).join('')}
          </div>
          <div class="section-heading"><span>02</span><span>CHOOSE YOUR HERITAGE</span><i></i></div>
          <div class="race-grid" role="group" aria-label="Choose a character race">
            ${(['Human', 'Elf', 'Dwarf'] as Race[]).map((race) => `
              <button type="button" class="race-card ${race === this.selectedRace ? 'selected' : ''}" data-race="${race}" aria-pressed="${race === this.selectedRace}">
                <span class="race-sigil" aria-hidden="true">${this.raceIcon(race)}</span><strong>${race}</strong>
                <small>${this.raceSummary(race)}</small>
              </button>`).join('')}
          </div>
          <section class="race-details" id="race-details" aria-live="polite"></section>
          <div class="section-heading"><span>03</span><span>CHOOSE YOUR WEAPON</span><i></i></div>
          <div class="weapon-gallery" id="weapon-gallery" role="group" aria-label="Weapons available to this class"></div>
          <div class="weapon-locked-list" id="weapon-locked-list" aria-live="polite"></div>
          <section class="weapon-details" id="weapon-details" aria-live="polite"></section>
          <div class="creation-row">
            <label class="name-field" for="character-name"><span>04</span> NAME YOUR WAYFARER
              <input id="character-name" maxlength="20" value="Wayfarer" autocomplete="off" placeholder="Enter a name">
            </label>
            <button class="primary-button" data-action="start">Begin journey <span>→</span></button>
          </div>
          <div class="menu-footer"><span>THE FORGOTTEN VALLEY</span><span>LOCAL SAVE · SINGLE PLAYER</span></div>
        </main>
        <aside class="preview-caption" aria-live="polite">
          <span class="preview-kicker"><i></i> CHARACTER PREVIEW</span>
          <strong id="preview-race">HUMAN</strong>
          <small id="preview-selection">KNIGHT · BROADSWORD</small>
        </aside>
      </div>
    `;
    window.clearTimeout(this.menuTransitionTimeout);
    this.menu.classList.remove('hidden', 'is-leaving');
    this.renderRaceDetails();
    this.renderWeaponGallery();
    this.hud.classList.add('hidden');
  }

  private raceIcon(race: Race): string {
    return ({ Human: '✦', Elf: '⌁', Dwarf: '⬡' })[race];
  }

  private raceSummary(race: Race): string {
    return ({
      Human: 'Versatile',
      Elf: 'Arcane',
      Dwarf: 'Resolute',
    })[race];
  }

  private renderRaceDetails(): void {
    const details = this.menu.querySelector<HTMLElement>('#race-details');
    const previewRace = this.menu.querySelector<HTMLElement>('#preview-race');
    if (!details || !previewRace) return;
    const attributes = RACE_ATTRIBUTES[this.selectedRace];
    const detailsByRace: Record<Race, { advantage: string; description: string }> = {
      Human: { advantage: 'Balanced · adaptable', description: 'A resourceful people, equally at home with blade, spell, or unfamiliar paths.' },
      Elf: { advantage: 'Agility · arcane insight', description: 'Keen senses and an old bond with magic lend grace to every encounter.' },
      Dwarf: { advantage: 'Health · strength · defense', description: 'Mountain-forged and steadfast, dwarves endure where others falter.' },
    };
    const selected = detailsByRace[this.selectedRace];
    const stats: Array<[string, number]> = [
      ['VITALITY', attributes.health],
      ['STAMINA', attributes.stamina],
      ['MANA', attributes.mana],
      ['STRENGTH', attributes.strength],
      ['AGILITY', attributes.agility],
      ['DEFENSE', attributes.defense],
    ];
    details.innerHTML = `
      <div class="race-description"><span>RACIAL ADVANTAGE</span><strong>${selected.advantage}</strong><p>${selected.description}</p></div>
      <div class="race-stats">${stats.map(([label, value]) => `
        <div class="race-stat"><span>${label}</span><div><i style="--stat:${Math.round((value / 150) * 100)}%"></i></div><b>${value}</b></div>`).join('')}
      </div>
    `;
    previewRace.textContent = this.selectedRace.toUpperCase();
  }

  private renderWeaponGallery(): void {
    const gallery = this.menu.querySelector<HTMLElement>('#weapon-gallery');
    const details = this.menu.querySelector<HTMLElement>('#weapon-details');
    const lockedList = this.menu.querySelector<HTMLElement>('#weapon-locked-list');
    const selection = this.menu.querySelector<HTMLElement>('#preview-selection');
    if (!gallery || !details || !lockedList || !selection) return;
    const weapons = getPlayableWeapons(this.selectedClass, this.selectedRace);
    if (!weapons.some((weapon) => weapon.displayName === this.selectedWeapon)) {
      this.selectedWeapon = weapons[0]?.displayName ?? getDefaultWeapon(this.selectedClass, this.selectedRace);
    }
    gallery.innerHTML = weapons.length
      ? weapons.map((weapon) => `
        <button type="button" class="weapon-card ${weapon.displayName === this.selectedWeapon ? 'selected' : ''}" data-weapon="${this.escape(weapon.displayName)}" aria-pressed="${weapon.displayName === this.selectedWeapon}">
          <span class="weapon-card-mark" aria-hidden="true">${weapon.handedness === 'two-handed' ? 'Ⅱ' : 'Ⅰ'}</span>
          <span><strong>${this.escape(weapon.displayName)}</strong><small>${this.escape(weapon.rarity.toUpperCase())} · ${this.escape(weapon.category.toUpperCase())}</small></span>
        </button>`).join('')
      : '<p class="weapon-empty">No weapons are available for this class and heritage.</p>';
    const selected = weapons.find((weapon) => weapon.displayName === this.selectedWeapon);
    const selectedName = selected?.displayName ?? null;
    if (selectedName !== this.previewWeaponName) {
      this.weaponPreview?.dispose();
      this.weaponPreview = null;
      details.innerHTML = selected ? this.weaponDescription(selected) : '';
      this.previewWeaponName = selectedName;
      if (selected) {
        const previewCanvas = details.querySelector<HTMLCanvasElement>('#weapon-preview-canvas');
        const previewStatus = details.querySelector<HTMLElement>('#weapon-model-status');
        if (!previewCanvas || !previewStatus) throw new Error('Weapon selection is missing its 3D preview elements.');
        this.weaponPreview = new WeaponPreview(previewCanvas, previewStatus);
      }
    }
    lockedList.innerHTML = '';
    this.weaponPreview?.setWeapon(
      selected ? this.assetUrl(selected.path) : null,
      selected?.displayName,
      selected?.meshNamePrefix,
    );
    selection.textContent = `${this.selectedClass.toUpperCase()} · ${this.selectedWeapon.toUpperCase()}`;
  }

  private weaponDescription(weapon: WeaponAssetConfig): string {
    return `
      <figure class="weapon-preview-frame">
        <canvas id="weapon-preview-canvas" aria-label="Interactive 3D preview of ${this.escape(weapon.displayName)}"></canvas>
        <figcaption id="weapon-model-status">Loading 3D preview…</figcaption>
      </figure>
      <div class="weapon-description">
        <span>${this.escape(weapon.rarity.toUpperCase())} · ${this.escape(weapon.category.toUpperCase())} · ${weapon.handedness.toUpperCase()}</span>
        <strong>${this.escape(weapon.displayName)}</strong>
        <p>${this.escape(weapon.description)}${weapon.handedness === 'two-handed'
          ? weapon.twoHandGripSupported
            ? ' Both hands stay on the grip during movement and attacks.'
            : ' Shared one-hand animations; second-hand grip is not rigged.'
          : ''}</p>
        <div class="weapon-stats">
          <span>DAMAGE <b>×${weapon.damageMultiplier.toFixed(2)}</b></span>
          <span>ATTACK SPEED <b>${weapon.attackSpeed.toFixed(2)}×</b></span>
          <span>REACH <b>${weapon.reach.toFixed(2)}</b></span>
          ${weapon.specialAbility ? '<span>SPECIAL <b>ERUPTION</b></span>' : ''}
        </div>
      </div>
    `;
  }

  private assetUrl(path: string): string {
    return `${import.meta.env.BASE_URL}${path.replace(/^\/+/, '')}`;
  }

  private handleClick(event: Event): void {
    const target = event.target as HTMLElement;
    const mobileButton = target.closest<HTMLButtonElement>('#touch-action-cluster button');
    const suppressedClick = this.suppressedTouchActionClick;
    if (suppressedClick && performance.now() >= suppressedClick.expiresAt) {
      this.suppressedTouchActionClick = null;
    } else if (
      mobileButton
      && suppressedClick?.button === mobileButton
      && event.isTrusted
      && ((event instanceof PointerEvent && event.pointerType === 'touch')
        || (event instanceof MouseEvent && event.detail > 0))
    ) {
      event.preventDefault();
      return;
    }
    const panelTab = target.closest<HTMLButtonElement>('[data-panel-select]');
    if (panelTab) {
      this.openPanel(panelTab.dataset.panelSelect as GamePanelName);
      return;
    }

    const panelTrigger = target.closest<HTMLButtonElement>('[data-open-panel]');
    if (panelTrigger) {
      this.openPanel(panelTrigger.dataset.openPanel as GamePanelName, panelTrigger);
      return;
    }
    if (target.closest('[data-action="close-panel"]')) {
      this.closePanel();
      return;
    }
    if (event.target === this.gamePanel) {
      this.closePanel();
      return;
    }
    const raceButton = target.closest<HTMLButtonElement>('[data-race]');
    if (raceButton) {
      this.selectedRace = raceButton.dataset.race as Race;
      if (this.selectedClass === 'mage' && this.selectedRace !== 'Elf') this.selectedClass = 'knight';
      this.menu.querySelectorAll<HTMLButtonElement>('.race-card').forEach((card) => {
        const selected = card === raceButton;
        card.classList.toggle('selected', selected);
        card.setAttribute('aria-pressed', String(selected));
      });
      this.renderClassSelection();
      this.renderRaceDetails();
      this.renderWeaponGallery();
      this.actions.preview(this.selectedRace, this.selectedClass, this.selectedWeapon);
      return;
    }
    const classButton = target.closest<HTMLButtonElement>('[data-class]');
    if (classButton && !classButton.disabled) {
      this.selectedClass = classButton.dataset.class as CharacterClass;
      if (this.selectedClass === 'mage') this.selectedRace = 'Elf';
      this.menu.querySelectorAll<HTMLButtonElement>('.race-card').forEach((card) => {
        const selected = card.dataset.race === this.selectedRace;
        card.classList.toggle('selected', selected);
        card.setAttribute('aria-pressed', String(selected));
      });
      this.renderClassSelection();
      this.renderRaceDetails();
      this.renderWeaponGallery();
      this.actions.preview(this.selectedRace, this.selectedClass, this.selectedWeapon);
      return;
    }
    const weaponButton = target.closest<HTMLButtonElement>('[data-weapon]');
    if (weaponButton) {
      this.selectedWeapon = weaponButton.dataset.weapon ?? this.selectedWeapon;
      this.renderWeaponGallery();
      this.actions.preview(this.selectedRace, this.selectedClass, this.selectedWeapon);
      return;
    }
    const action = target.closest<HTMLButtonElement>('[data-action]')?.dataset.action;
    switch (action) {
      case 'start': {
        const name = this.menu.querySelector<HTMLInputElement>('#character-name')?.value.trim() || 'Wayfarer';
        this.actions.start(this.selectedRace, name, this.selectedClass, this.selectedWeapon);
        break;
      }

      case 'continue':
        this.actions.continue();
        break;
      case 'attack':
        this.actions.attack();
        break;
      case 'heavy-attack':
        this.actions.heavyAttack();
        break;
      case 'jump':
        this.actions.jump();
        break;
      case 'interact':
        this.actions.interact();
        break;
      case 'spirit':
        this.actions.spirit();
        break;
      case 'cast':
        this.actions.cast();
        break;
      case 'dodge':
        this.actions.dodge();
        break;
      case 'eruption':
        this.actions.eruption();
        break;
      case 'camera':
        this.actions.camera();
        break;
      case 'toggle-tyrannosaurus':
        this.actions.toggleTyrannosaurusTest();
        break;
      case 'inventory':
        this.toggleInventory();
        break;
      case 'equip-weapon': {
        const item = target.closest<HTMLButtonElement>('[data-item]')?.dataset.item;
        if (item) this.actions.equipItem(item);
        break;
      }
      case 'close-inventory':
      case 'close-panel':
        this.closePanel();
        break;
    }
  }

  private renderClassSelection(): void {
    this.menu.querySelectorAll<HTMLButtonElement>('.class-card').forEach((card) => {
      const selected = card.dataset.class === this.selectedClass;
      card.classList.toggle('selected', selected);
      card.setAttribute('aria-pressed', String(selected));
    });
  }

  private handleChange(event: Event): void {
    const target = event.target;
    if (target instanceof HTMLInputElement && target.dataset.mobileSetting) {
      const setting = target.dataset.mobileSetting as keyof MobileControlSettings;
      if (setting === 'leftHanded' || setting === 'labels') {
        this.mobileControlSettings[setting] = target.checked;
      } else {
        const value = Number(target.value);
        if (!Number.isFinite(value)) return;
        if (setting === 'scale') this.mobileControlSettings.scale = value / 100;
        else if (setting === 'joystickSize') this.mobileControlSettings.joystickSize = value;
        else if (setting === 'buttonSize') this.mobileControlSettings.buttonSize = value;
        else if (setting === 'opacity') this.mobileControlSettings.opacity = value / 100;
      }
      this.persistMobileControlSettings();
      this.applyMobileControlSettings();
      return;
    }
    if (!(target instanceof HTMLSelectElement) || target.id !== 'graphics-quality') return;
    if (!isGraphicsQuality(target.value)) {
      target.value = this.graphicsQuality;
      return;
    }
    this.actions.setGraphicsQuality(target.value);
  }

  private handlePointerDown(event: PointerEvent): void {
    const target = event.target as HTMLElement;
    const button = target.closest<HTMLButtonElement>('#touch-action-cluster button');
    if (button) {
      if (this.suppressedTouchActionClick?.button === button) this.suppressedTouchActionClick = null;
      button.classList.add('is-pressed');
      try {
        button.setPointerCapture(event.pointerId);
      } catch {
        // Global pointer listeners still release the action if capture is unavailable.
      }
      this.activeButtonPointers.set(event.pointerId, button);
    }
    if (target.closest('[data-action="block"]')) {
      event.preventDefault();
      this.heldPointers.set(event.pointerId, 'block');
      this.actions.setBlocking(true);
    }
    if (target.closest('[data-action="sprint"]')) {
      event.preventDefault();
      this.heldPointers.set(event.pointerId, 'sprint');
      this.actions.setSprinting(true);
    }
  }

  private releaseHeldPointer(pointerId: number, event?: PointerEvent): void {
    const button = this.activeButtonPointers.get(pointerId);
    if (button) {
      this.activeButtonPointers.delete(pointerId);
      if (![...this.activeButtonPointers.values()].includes(button)) button.classList.remove('is-pressed');
      const bounds = button.getBoundingClientRect();
      const releasedInside = event
        && event.clientX >= bounds.left
        && event.clientX <= bounds.right
        && event.clientY >= bounds.top
        && event.clientY <= bounds.bottom;
      if (
        event?.pointerType === 'touch'
        && releasedInside
        && button.isConnected
        && !button.disabled
        && button.dataset.action !== 'block'
        && button.dataset.action !== 'sprint'
      ) {
        this.suppressedTouchActionClick = { button, expiresAt: performance.now() + 1000 };
        button.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
      }
    }
    const action = this.heldPointers.get(pointerId);
    if (!action) return;
    this.heldPointers.delete(pointerId);
    if (action === 'block' && ![...this.heldPointers.values()].includes('block')) this.actions.setBlocking(false);
    if (action === 'sprint' && ![...this.heldPointers.values()].includes('sprint')) this.actions.setSprinting(false);
  }

  private releaseHeldControls(): void {
    if ([...this.heldPointers.values()].includes('block')) this.actions.setBlocking(false);
    if ([...this.heldPointers.values()].includes('sprint')) this.actions.setSprinting(false);
    this.heldPointers.clear();
    for (const button of this.activeButtonPointers.values()) button.classList.remove('is-pressed');
    this.activeButtonPointers.clear();
  }

  private persistMobileControlSettings(): void {
    try {
      localStorage.setItem(MOBILE_CONTROLS_STORAGE_KEY, JSON.stringify(this.mobileControlSettings));
    } catch {
      // Controls remain usable for the current session when storage is unavailable.
    }
  }

  private readonly applyMobileControlSettings = (): void => {
    const controls = this.hud.querySelector<HTMLElement>('#touch-controls');
    if (controls) {
      controls.classList.toggle('left-handed', this.mobileControlSettings.leftHanded);
      controls.classList.toggle('hide-labels', !this.mobileControlSettings.labels);
    }
    this.hud.style.setProperty('--mobile-hud-scale', String(this.mobileControlSettings.scale));
    this.hud.style.setProperty('--mobile-joystick-size', `${this.mobileControlSettings.joystickSize}px`);
    this.hud.style.setProperty('--mobile-button-size', `${this.mobileControlSettings.buttonSize}px`);
    this.hud.style.setProperty('--mobile-control-opacity', String(this.mobileControlSettings.opacity));
    const values: Array<[string, string]> = [
      ['#mobile-hud-scale-value', `${Math.round(this.mobileControlSettings.scale * 100)}%`],
      ['#mobile-joystick-size-value', `${this.mobileControlSettings.joystickSize}px`],
      ['#mobile-button-size-value', `${this.mobileControlSettings.buttonSize}px`],
      ['#mobile-control-opacity-value', `${Math.round(this.mobileControlSettings.opacity * 100)}%`],
    ];
    for (const [selector, value] of values) {
      const output = this.gamePanel.querySelector<HTMLOutputElement>(selector);
      if (output) output.value = value;
    }
  };

  setSprintingReleased(): void {
    this.actions.setSprinting(false);
  }

  startGame(character: CharacterData): void {
    this.currentCharacter = character;
    this.weaponPreview?.dispose();
    this.weaponPreview = null;
    this.previewWeaponName = null;
    this.menu.classList.add('is-leaving');
    window.clearTimeout(this.menuTransitionTimeout);
    this.menuTransitionTimeout = window.setTimeout(() => this.menu.classList.add('hidden'), 420);
    this.hud.classList.remove('hidden');
    this.renderHud();
    this.applyMobileControlSettings();
  }

  showSavedCharacter(character: CharacterData | null): void {
    if (character) {
      this.selectedRace = character.race;
      this.selectedClass = character.characterClass;
      this.selectedWeapon = character.equipment.find((item) => getWeaponAssetConfig(item))
        ?? getDefaultWeapon(character.characterClass, character.race);
    }
    this.renderMenu(character);
    this.actions.preview(this.selectedRace, this.selectedClass, this.selectedWeapon);
  }

  private renderHud(): void {
    this.hud.innerHTML = `
      <header class="hud-header">
        <section class="player-status" aria-label="Player status">
          <div class="player-identity">
            <span class="identity-mark" aria-hidden="true">R</span>
            <span class="identity-copy"><b id="hud-name"></b><small><span id="hud-level"></span><i>·</i><span id="hud-race"></span><i>·</i><span id="hud-class"></span></small></span>
          </div>
          <div class="status-list">
            <div class="status-row"><span class="status-icon health-icon" aria-hidden="true">♥</span><span class="status-label">HEALTH</span><div class="bar"><i id="health-bar" class="health-fill"></i></div><b id="health-value"></b></div>
            <div class="status-row"><span class="status-icon stamina-icon" aria-hidden="true">↯</span><span class="status-label">STAMINA</span><div class="bar"><i id="stamina-bar" class="stamina-fill"></i></div><b id="stamina-value"></b></div>
            <div class="status-row"><span class="status-icon mana-icon" aria-hidden="true">✧</span><span class="status-label">MANA</span><div class="bar"><i id="mana-bar" class="mana-fill"></i></div><b id="mana-value"></b></div>
          </div>
          <div class="xp-row"><span class="xp-label">XP</span><div class="bar"><i id="xp-bar" class="xp-fill"></i></div><b id="xp-value"></b></div>
          <div class="buster-status hidden" id="buster-status" aria-live="polite">
            <span id="buster-kills"></span><span id="buster-bonus"></span>
            <div class="bar"><i id="eruption-charge-bar"></i></div>
            <b id="eruption-charge-value"></b><small id="eruption-cooldown"></small>
          </div>
        </section>
        <div class="hud-header-actions">
          <div class="companion-chip" id="companion-status"><span aria-hidden="true">◈</span><span>COMPANION <b id="companion-value">NONE</b></span></div>
          <div class="companion-chip tower-location"><span aria-hidden="true">⌂</span><span id="tower-location-value">THE ETERNAL SANCTUARY</span></div>
          <button type="button" class="hud-icon-button camera-button" data-action="camera" aria-label="Switch camera">
            <span class="hud-button-icon" aria-hidden="true">◉</span><span class="camera-label">THIRD PERSON</span>
          </button>
          <button type="button" class="hud-icon-button mobile-menu-button" data-open-panel="inventory" aria-label="Open game menu">
            <span class="hud-button-icon" aria-hidden="true">☰</span><span>MENU</span>
          </button>
        </div>
      </header>
      <nav class="hud-quickbar" aria-label="Game panels">
        <button type="button" data-open-panel="inventory"><span aria-hidden="true">▤</span><small>PACK</small></button>
        <button type="button" data-open-panel="equipment"><span aria-hidden="true">⚒</span><small>GEAR</small></button>
        <button type="button" data-open-panel="character"><span aria-hidden="true">♙</span><small>ATTRIBUTES</small></button>
        <button type="button" data-open-panel="companion"><span aria-hidden="true">◈</span><small>COMPANION</small></button>
        <button type="button" data-open-panel="quests"><span aria-hidden="true">◇</span><small>JOURNAL</small></button>
        <button type="button" data-open-panel="map"><span aria-hidden="true">⌖</span><small>MAP</small></button>
        <button type="button" data-open-panel="settings"><span aria-hidden="true">⚙</span><small>SETTINGS</small></button>
        <button type="button" data-action="eruption"><span aria-hidden="true">✹</span><small>ERUPTION · T</small></button>
      </nav>
      <section id="boss-status" class="boss-status hidden" aria-live="polite">
        <div><span id="boss-name"></span><b id="boss-phase"></b></div>
        <div class="boss-health-track"><i id="boss-health-bar"></i></div>
        <small id="boss-model-status" class="boss-model-status"></small>
        <small id="boss-health-value"></small>
      </section>
      <div class="interaction-prompt" id="interaction-prompt" role="status" aria-live="polite"></div>
      <div class="desktop-hints"><span>WASD MOVE</span><span>SHIFT SPRINT</span><span>SPACE JUMP</span><span>CLICK ATTACK</span><span>F / RIGHT CLICK HEAVY</span><span>E USE</span><span>Q SPIRIT</span><span>C DODGE</span><span>R SPELL</span><span>T ERUPTION</span></div>
      <div class="touch-controls" id="touch-controls" aria-label="Touch gameplay controls">
        <button type="button" class="joystick" aria-label="Move"><span class="joystick-rune" aria-hidden="true">✦</span><span class="joystick-thumb"></span></button>
        <div class="touch-action-cluster" id="touch-action-cluster" role="group" aria-label="Combat actions"></div>
      </div>
      <div class="portrait-rotate-hint" aria-live="polite"><span aria-hidden="true">⤾</span> ROTATE FOR LANDSCAPE COMBAT</div>
    `;
    this.buttons.clear();
    this.mobileControlsKey = '';
    this.hud.querySelectorAll<HTMLButtonElement>('[data-action]').forEach((button) => {
      if (!button.dataset.action) return;
      const buttons = this.buttons.get(button.dataset.action) ?? [];
      buttons.push(button);
      this.buttons.set(button.dataset.action, buttons);
    });
    this.renderMobileActions();
  }

  private renderMobileActions(): void {
    const cluster = this.hud.querySelector<HTMLElement>('#touch-action-cluster');
    const controls = this.hud.querySelector<HTMLElement>('#touch-controls');
    const character = this.currentCharacter;
    if (!cluster || !controls || !character) return;
    const controlsKey = `${character.characterClass}:${character.race}:${character.equipment.join('|')}`;
    if (controlsKey === this.mobileControlsKey) return;
    this.mobileControlsKey = controlsKey;

    const wieldedWeapon = character.equipment
      .map(getWeaponAssetConfig)
      .find((weapon) => weapon?.category === 'axe');
    const dwarfAxe = character.race === 'Dwarf' && wieldedWeapon !== undefined;
    const actions: MobileAction[] = character.characterClass === 'mage'
      ? [
        { action: 'attack', icon: 'ᛟ', label: 'STAFF', primary: true },
        { action: 'cast', icon: '✧', label: 'SPELL' },
        { action: 'dodge', icon: '⌁', label: 'DODGE' },
        { action: 'interact', icon: '◇', label: 'USE' },
      ]
      : [
        { action: 'attack', icon: dwarfAxe ? '⟊' : '⚔', label: dwarfAxe ? 'AXE' : 'ATTACK', primary: true },
        { action: 'heavy-attack', icon: '⟊', label: dwarfAxe ? 'OVERHEAD' : 'HEAVY' },
        { action: 'block', icon: '⬡', label: 'BLOCK' },
        { action: 'dodge', icon: '⌁', label: 'DODGE' },
        { action: 'interact', icon: '◇', label: 'USE' },
        ...(character.characterClass === 'knight'
          && character.equipment.map(getWeaponAssetConfig).some((weapon) => weapon?.specialAbility === 'eruption')
          ? [{ action: 'eruption' as const, icon: '✹', label: 'ERUPTION' }]
          : []),
      ];

    controls.dataset.characterClass = character.characterClass;
    cluster.innerHTML = actions.map(({ action, icon, label, primary }) => `
      <button type="button" class="mobile-action-button${primary ? ' attack-button' : ''}"
        data-action="${action}" aria-label="${label}" aria-describedby="touch-action-cluster">
        <span aria-hidden="true">${icon}</span><small>${label}</small>
      </button>
    `).join('');
    this.buttons.clear();
    this.hud.querySelectorAll<HTMLButtonElement>('[data-action]').forEach((button) => {
      if (!button.dataset.action) return;
      const buttons = this.buttons.get(button.dataset.action) ?? [];
      buttons.push(button);
      this.buttons.set(button.dataset.action, buttons);
    });
  }

  update(data: GameUIState): void {
    this.currentCharacter = data.character;
    this.latestUpdate = data;
    this.graphicsQuality = data.graphicsQuality;
    this.renderMobileActions();
    const setText = (selector: string, value: string): void => {
      const element = this.hud.querySelector<HTMLElement>(selector);
      if (element) element.textContent = value;
    };
    const setBar = (selector: string, value: number, max: number): void => {
      const element = this.hud.querySelector<HTMLElement>(selector);
      if (element) element.style.width = `${Math.max(0, Math.min(100, (value / max) * 100))}%`;
    };
    setText('#hud-name', data.character.name);
    setText('#hud-level', `LEVEL ${data.character.level}`);
    setText('#hud-race', data.character.race.toUpperCase());
    setText('#hud-class', data.character.characterClass.toUpperCase());
    setText('#health-value', `${Math.ceil(data.health)} / ${data.character.attributes.health}`);
    setText('#stamina-value', `${Math.ceil(data.stamina)} / ${data.character.attributes.stamina}`);
    setText('#mana-value', `${Math.ceil(data.mana)} / ${data.character.attributes.mana}`);
    const xpRequired = 100 + (data.character.level - 1) * 75;
    setText('#xp-value', `${data.character.xp} / ${xpRequired}`);
    setBar('#health-bar', data.health, data.character.attributes.health);
    setBar('#stamina-bar', data.stamina, data.character.attributes.stamina);
    setBar('#mana-bar', data.mana, data.character.attributes.mana);
    setBar('#xp-bar', data.character.xp, xpRequired);
    const buster = data.character.equipment
      .map(getWeaponAssetConfig)
      .find((weapon) => weapon?.specialAbility === 'eruption');
    const busterStatus = this.hud.querySelector<HTMLElement>('#buster-status');
    busterStatus?.classList.toggle('hidden', !buster);
    if (buster) {
      const bonus = getBusterDamageBonusPercent(data.character.busterKills);
      setText('#buster-kills', `BUSTER · ${data.character.busterKills}/10 KILLS`);
      setText('#buster-bonus', `+${bonus}% DAMAGE`);
      setBar('#eruption-charge-bar', data.eruptionCharge, 100);
      setText('#eruption-charge-value', `ERUPTION ${Math.floor(data.eruptionCharge)}%`);
      setText('#eruption-cooldown', data.eruptionCooldownRemaining > 0
        ? `RECOVERY ${Math.ceil(data.eruptionCooldownRemaining)}s`
        : data.eruptionCharge >= 100 ? 'READY · T' : '');
    }
    setText('#interaction-prompt', data.prompt);
    setText('#companion-value', data.companion
      ? `DIREWOLF · ${Math.ceil(data.companion.health)} HP · ${data.companion.companionState.toUpperCase()}`
      : 'NONE');
    const locationLabels: Record<GameLocation, string> = {
      hub: 'THE ETERNAL SANCTUARY',
      floor1: 'FLOOR 1 · FORSAKEN WILDS',
      floor2: 'FLOOR 2 · ASHEN SANCTUARY',
      floor3: 'FLOOR 3 · FROSTFALL THRONE',
      floor4: 'FLOOR 4 · CINDER CROWN',
    };
    setText('#tower-location-value', locationLabels[data.location]);
    const bossStatus = this.hud.querySelector<HTMLElement>('#boss-status');
    bossStatus?.classList.toggle('hidden', !data.boss);
    if (data.boss) {
      setText('#boss-name', data.boss.name);
      setText('#boss-phase', `PHASE ${data.boss.phase}`);
      setText('#boss-model-status', data.boss.visualStatus);
      setText('#boss-health-value', `${Math.ceil(data.boss.health)} / ${data.boss.maxHealth}`);
      setBar('#boss-health-bar', data.boss.health, data.boss.maxHealth);
    }
    for (const cameraButton of this.buttons.get('camera') ?? []) {
      cameraButton.title = data.camera === 'first-person' ? 'First person · V' : 'Third person · V';
      const label = cameraButton.querySelector<HTMLElement>('.camera-label');
      if (label) label.textContent = `V · ${data.camera === 'first-person' ? 'FIRST PERSON' : 'THIRD PERSON'}`;
    }
    for (const spiritButton of this.buttons.get('spirit') ?? []) {
      const spiritLabel = spiritButton.querySelector<HTMLElement>('small');
      if (spiritLabel) spiritLabel.textContent = data.spiritActive ? 'DISMISS' : data.spiritCooldown > 0 ? `${Math.ceil(data.spiritCooldown)}s` : 'SPIRIT';
    }
    const eruptionButton = this.hud.querySelector<HTMLButtonElement>(
      '#touch-action-cluster [data-action="eruption"]',
    );
    if (eruptionButton) {
      const cooldown = data.eruptionCooldownRemaining;
      const ready = cooldown <= 0 && data.eruptionCharge >= 100;
      eruptionButton.classList.toggle('is-cooldown', cooldown > 0 || !ready);
      eruptionButton.classList.toggle('is-ready', ready);
      eruptionButton.title = cooldown > 0
        ? `Eruption recovering · ${Math.ceil(cooldown)}s`
        : ready ? 'Eruption ready' : `Eruption · ${Math.floor(data.eruptionCharge)}% charged`;
      const label = eruptionButton.querySelector('small');
      if (label) label.textContent = cooldown > 0
        ? `${Math.ceil(cooldown)}s`
        : ready ? 'READY' : 'ERUPTION';
    }
    const castButton = this.hud.querySelector<HTMLButtonElement>(
      '#touch-action-cluster [data-action="cast"]',
    );
    const castCooling = data.arcaneCooldownRemaining > 0 || data.mana < 22;
    if (castButton) {
      castButton.disabled = !data.canCastArcane;
      castButton.setAttribute('aria-disabled', String(!data.canCastArcane));
      castButton.classList.toggle('is-unavailable', !data.canCastArcane);
    }
    castButton?.classList.toggle('is-cooldown', castCooling);
    if (castButton) {
      const label = castButton.querySelector('small');
      castButton.title = data.arcaneCooldownRemaining > 0
        ? `Arcane focus recovering · ${data.arcaneCooldownRemaining.toFixed(1)}s`
        : !data.canCastArcane ? 'Equip and ready the Crystal Staff to cast'
          : data.mana < 22 ? 'Arcane bolt · 22 mana required' : 'Cast arcane bolt · 22 mana';
      if (label && data.arcaneCooldownRemaining > 0) label.textContent = `${data.arcaneCooldownRemaining.toFixed(1)}s`;
      else if (label) label.textContent = 'SPELL';
    }
    const dwarfAxe = data.character.race === 'Dwarf'
      && data.character.equipment.some((item) => getWeaponAssetConfig(item)?.category === 'axe');
    for (const action of ['attack', 'heavy-attack']) {
      const button = this.hud.querySelector<HTMLButtonElement>(`#touch-action-cluster [data-action="${action}"]`);
      if (action === 'heavy-attack' && button) {
        button.disabled = !data.supportsHeavyAttack;
        button.setAttribute('aria-disabled', String(!data.supportsHeavyAttack));
        button.classList.toggle('is-unavailable', !data.supportsHeavyAttack);
      }
      button?.classList.toggle('is-cooldown', data.attackCooldown > 0);
      if (button && action === 'heavy-attack' && !data.supportsHeavyAttack) {
        button.title = 'Heavy attacks require the Knight animation set';
        const label = button.querySelector('small');
        if (label) label.textContent = dwarfAxe ? 'OVERHEAD' : 'HEAVY';
      } else if (button && data.attackCooldown > 0) {
        const label = button.querySelector('small');
        button.title = `Recovering · ${data.attackCooldown.toFixed(1)}s`;
        if (label) label.textContent = `${data.attackCooldown.toFixed(1)}s`;
      } else if (button) {
        const label = button.querySelector('small');
        button.title = action === 'attack' ? 'Light attack' : 'Heavy attack';
        if (label) label.textContent = action === 'attack'
          ? (data.character.characterClass === 'mage' ? 'STAFF' : 'ATTACK')
          : dwarfAxe ? 'OVERHEAD' : 'HEAVY';
        if (action === 'attack' && label && dwarfAxe) label.textContent = 'AXE';
      }
    }
    const dodgeButton = this.hud.querySelector<HTMLButtonElement>(
      '#touch-action-cluster [data-action="dodge"]',
    );
    dodgeButton?.classList.toggle('is-cooldown', data.dodgeCooldownRemaining > 0);
    if (dodgeButton && data.dodgeCooldownRemaining > 0) {
      const label = dodgeButton.querySelector('small');
      dodgeButton.title = `Dodge recovering · ${data.dodgeCooldownRemaining.toFixed(1)}s`;
      if (label) label.textContent = `${data.dodgeCooldownRemaining.toFixed(1)}s`;
    } else if (dodgeButton) {
      dodgeButton.title = 'Dodge';
      const label = dodgeButton.querySelector('small');
      if (label) label.textContent = 'DODGE';
    }
    if (this.activePanel) this.refreshPanelIfChanged();
  }

  toggleInventory(): void {
    if (!this.currentCharacter) return;
    if (this.activePanel === 'inventory') this.closePanel();
    else this.openPanel('inventory');
  }

  private openPanel(name: GamePanelName, trigger: HTMLElement | null = null): void {
    if (this.activePanel === name && !this.gamePanel.classList.contains('hidden')) {
      this.closePanel();
      return;
    }
    window.clearTimeout(this.panelCloseTimeout);
    const opening = this.gamePanel.classList.contains('hidden');
    if (opening) {
      this.panelTrigger = trigger ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
      this.gamePanel.innerHTML = `
        <section class="game-panel" role="dialog" aria-modal="true" aria-labelledby="game-panel-title">
          <header class="game-panel-header">
            <div><span>WAYFARER'S JOURNAL</span><h2 id="game-panel-title"></h2></div>
            <button type="button" class="close-button" data-action="close-panel" aria-label="Close panel">×</button>
          </header>
          <nav class="game-panel-tabs" role="tablist" aria-label="Game panels">
            ${GAME_PANELS.map((panel) => `
                <button type="button" role="tab" id="panel-tab-${panel.id}" class="game-panel-tab" data-panel-select="${panel.id}" aria-controls="game-panel-body" aria-selected="false">
                <span aria-hidden="true">${panel.icon}</span><small>${panel.label}</small>
              </button>`).join('')}
          </nav>
            <div class="game-panel-body" id="game-panel-body" role="tabpanel"></div>
        </section>
      `;
      this.gamePanel.classList.remove('hidden', 'is-closing');
    } else if (!this.activePanel) {
      this.panelTrigger = trigger;
      this.gamePanel.classList.remove('is-closing');
    }
    this.activePanel = name;
    const definition = GAME_PANELS.find((panel) => panel.id === name);
    this.gamePanel.querySelector<HTMLElement>('#game-panel-title')!.textContent = definition?.label ?? 'Journal';
    this.gamePanel.querySelectorAll<HTMLButtonElement>('.game-panel-tab').forEach((tab) => {
      const selected = tab.dataset.panelSelect === name;
      tab.classList.toggle('selected', selected);
      tab.setAttribute('aria-selected', String(selected));
    });
    this.gamePanel.querySelector<HTMLElement>('#game-panel-body')?.setAttribute('aria-labelledby', `panel-tab-${name}`);
    this.panelSnapshot = '';
    this.renderPanelContent();
    if (opening) this.gamePanel.querySelector<HTMLButtonElement>('[data-action="close-panel"]')?.focus();
  }

  private closePanel(): void {
    if (!this.activePanel) return;
    this.activePanel = null;
    this.gamePanel.classList.add('is-closing');
    window.clearTimeout(this.panelCloseTimeout);
    this.panelCloseTimeout = window.setTimeout(() => {
      this.gamePanel.classList.add('hidden');
      this.gamePanel.classList.remove('is-closing');
    }, 220);
    this.panelTrigger?.focus();
    this.panelTrigger = null;
  }

  private refreshPanelIfChanged(): void {
    const character = this.currentCharacter;
    if (!character) return;
    const update = this.latestUpdate;
    const panelState = this.activePanel === 'character'
      ? update ? [Math.ceil(update.health), Math.ceil(update.stamina), Math.ceil(update.mana)] : []
      : this.activePanel === 'quests'
        ? [update?.prompt, update?.landmarks.map(({ name, discovered }) => [name, discovered]), update?.tower]
        : this.activePanel === 'map'
          ? [update?.landmarks.map(({ name, discovered }) => [name, discovered])]
          : this.activePanel === 'companion'
            ? [update?.companion ? [update.companion.kind, update.companion.health] : null]
            : this.activePanel === 'settings'
              ? [update?.graphicsQuality, update?.tyrannosaurusTestActive]
              : [];
    const snapshot = JSON.stringify([
      character.level,
      character.xp,
      character.characterClass,
      character.attributes,
      character.inventory,
      character.equipment,
      character.busterKills,
      character.eruptionCharge,
      character.eruptionCooldownUntil,
      character.companions,
      character.discoveredLocations,
      panelState,
    ]);
    if (snapshot === this.panelSnapshot) return;
    this.panelSnapshot = snapshot;
    this.renderPanelContent();
  }

  private renderPanelContent(): void {
    const body = this.gamePanel.querySelector<HTMLElement>('#game-panel-body');
    const character = this.currentCharacter;
    if (!body || !character || !this.activePanel) return;
    const update = this.latestUpdate;
    const itemList = (items: string[], emptyText: string, equipped: string[] = [], rowLabel = 'ITEM'): string => items.length
      ? `<div class="panel-list">${items.map((item) => `<div class="panel-list-row"><span class="panel-item-icon" aria-hidden="true">◇</span><span>${this.escape(item)}</span><small>${equipped.includes(item) ? 'EQUIPPED' : rowLabel}</small></div>`).join('')}</div>`
      : `<p class="panel-empty">${emptyText}</p>`;
    const compatibleWeapons = getPlayableWeapons(character.characterClass, character.race);
    const weaponItems = character.inventory.filter((item) =>
      compatibleWeapons.some((weapon) => weapon.displayName === item)
      || (character.characterClass === 'knight' && item === 'Worn sword'),
    );
    const content: Record<GamePanelName, string> = {
      inventory: `
        <div class="panel-intro"><span>THE WAYFARER'S PACK</span><p>Items gathered on your journey through the valley.</p></div>
        ${itemList(character.inventory, 'Your pack is empty.', character.equipment)}
      `,
      equipment: `
        <div class="panel-intro"><span>WORN AND READY</span><p>Choose the weapon ${this.escape(character.name)} carries into combat.</p></div>
        ${weaponItems.length ? `<div class="panel-list">${weaponItems.map((item) => `
          <div class="panel-list-row">
            <span class="panel-item-icon" aria-hidden="true">⚔</span>
            <span>${this.escape(item)}</span>
            ${character.equipment.includes(item)
              ? '<small>EQUIPPED</small>'
              : `<button type="button" class="panel-equip-button" data-action="equip-weapon" data-item="${this.escape(item)}">EQUIP</button>`}
          </div>`).join('')}</div>` : '<p class="panel-empty">No weapons are available to equip.</p>'}
        <p class="panel-note">Weapon choice changes the visible hand-held model and melee damage. The current combat animation is shared.</p>
      `,
      character: `
        <div class="panel-intro"><span>LEVEL ${character.level} · ${this.escape(character.characterClass.toUpperCase())} · ${this.escape(character.race.toUpperCase())}</span><p>${this.escape(character.name)}'s attributes and current condition.</p></div>
        <div class="attribute-grid">
          ${([
            ['HEALTH', update?.health ?? character.attributes.health, character.attributes.health],
            ['STAMINA', update?.stamina ?? character.attributes.stamina, character.attributes.stamina],
            ['MANA', update?.mana ?? character.attributes.mana, character.attributes.mana],
            ['STRENGTH', character.attributes.strength, 20],
            ['AGILITY', character.attributes.agility, 20],
            ['INTELLIGENCE', character.attributes.intelligence, 20],
            ['DEFENSE', character.attributes.defense, 20],
          ] as Array<[string, number, number]>).map(([label, value, max]) => `
            <div class="attribute-card"><span>${label}</span><strong>${Math.ceil(value)}<small>${label === 'HEALTH' || label === 'STAMINA' || label === 'MANA' ? ` / ${max}` : ''}</small></strong>
              <div class="attribute-meter"><i style="--meter:${Math.max(0, Math.min(100, (value / max) * 100))}%"></i></div>
            </div>`).join('')}
        </div>
        <div class="panel-xp">EXPERIENCE <b>${character.xp} / ${100 + (character.level - 1) * 75} XP</b></div>
      `,
      companion: update?.companion
        ? `<div class="companion-detail"><span class="companion-emblem" aria-hidden="true">◈</span><div><span>TRAVELING COMPANION</span><h3>DIREWOLF</h3><p>${Math.ceil(update.companion.health)} HP · ${this.escape(update.companion.companionState)}</p></div></div>`
        : `<div class="panel-empty-state"><span aria-hidden="true">◈</span><h3>Direwolf companion</h3><p>Your companion appears when you enter the world. Its health and combat state are shown here.</p><small>COMPANIONS · ${character.companions}</small></div>`,
      quests: `
        <div class="panel-intro"><span>TOWER PROGRESSION</span><p>${update?.prompt ? this.escape(update.prompt) : 'Travel between the sanctuary and the unlocked floors.'}</p></div>
        ${update ? `<div class="tower-progress-list">${[
          ['eastern-dragon', 'Floor 1 · Eastern Dragon'],
          ['three-headed-hydra', 'Floor 2 · Three-Headed Hydra'],
          ['ice-dragon', 'Floor 3 · Ice Dragon'],
          ['fire-dragon', 'Floor 4 · Fire Dragon'],
        ].map(([boss, label], index) => {
          const floor = index + 1;
          const defeated = update.tower.defeatedBosses.includes(boss);
          const unlocked = update.tower.unlockedFloors.includes(floor);
          return `<div class="panel-list-row"><span class="panel-item-icon" aria-hidden="true">${defeated ? '◆' : '◇'}</span><span>${label}</span><small>${defeated ? 'DEFEATED' : unlocked ? 'UNLOCKED' : 'SEALED'}</small></div>`;
        }).join('')}</div>` : ''}
        <div class="journal-progress"><span>LANDMARKS DISCOVERED</span><b>${update?.landmarks.filter((landmark) => landmark.discovered).length ?? character.discoveredLocations.length} / ${update?.landmarks.length ?? 4}</b></div>
        ${itemList((update?.landmarks ?? []).map(({ name, discovered }) => `${discovered ? 'Discovered · ' : 'Unexplored · '}${name}`), 'Your journey into the valley has begun.', [], 'LANDMARK')}
      `,
      map: `
        <div class="panel-intro"><span>THE FORGOTTEN VALLEY</span><p>Known paths and landmarks. Continue exploring to reveal more.</p></div>
        <div class="map-board" role="img" aria-label="Map of discovered and undiscovered valley landmarks">
          <span class="map-compass">N</span><span class="map-river" aria-hidden="true"></span>
          ${(update?.landmarks ?? []).map((landmark) => {
            const x = Math.round(((landmark.x + 35) / 70) * 100);
            const y = Math.round(((landmark.z + 35) / 70) * 100);
            return `<span class="map-pin ${landmark.discovered ? 'discovered' : ''}" style="--map-x:${x}%;--map-y:${y}%" title="${this.escape(landmark.name)}">${landmark.discovered ? '◆' : '◇'}</span>`;
          }).join('')}
        </div>
        ${itemList((update?.landmarks ?? []).map(({ name, discovered }) => `${discovered ? '◆ ' : '◇ '}${name}`), 'The map will fill in as you explore.', [], 'LOCATION')}
      `,
      settings: `
        <div class="panel-intro"><span>YOUR ADVENTURE</span><p>Controls and current interface settings.</p></div>
        <div class="settings-list">
          <div class="mobile-setting"><label for="mobile-hud-scale"><span>HUD SCALE</span><output id="mobile-hud-scale-value">${Math.round(this.mobileControlSettings.scale * 100)}%</output></label><input id="mobile-hud-scale" type="range" min="75" max="130" step="5" value="${Math.round(this.mobileControlSettings.scale * 100)}" data-mobile-setting="scale"></div>
          <div class="mobile-setting"><label for="mobile-joystick-size"><span>JOYSTICK SIZE</span><output id="mobile-joystick-size-value">${this.mobileControlSettings.joystickSize}px</output></label><input id="mobile-joystick-size" type="range" min="84" max="152" step="4" value="${this.mobileControlSettings.joystickSize}" data-mobile-setting="joystickSize"></div>
          <div class="mobile-setting"><label for="mobile-button-size"><span>BUTTON SIZE</span><output id="mobile-button-size-value">${this.mobileControlSettings.buttonSize}px</output></label><input id="mobile-button-size" type="range" min="44" max="76" step="4" value="${this.mobileControlSettings.buttonSize}" data-mobile-setting="buttonSize"></div>
          <div class="mobile-setting"><label for="mobile-control-opacity"><span>CONTROL OPACITY</span><output id="mobile-control-opacity-value">${Math.round(this.mobileControlSettings.opacity * 100)}%</output></label><input id="mobile-control-opacity" type="range" min="35" max="100" step="5" value="${Math.round(this.mobileControlSettings.opacity * 100)}" data-mobile-setting="opacity"></div>
          <label class="mobile-toggle"><span>LEFT-HANDED LAYOUT</span><input type="checkbox" data-mobile-setting="leftHanded" ${this.mobileControlSettings.leftHanded ? 'checked' : ''}></label>
          <label class="mobile-toggle"><span>BUTTON LABELS</span><input type="checkbox" data-mobile-setting="labels" ${this.mobileControlSettings.labels ? 'checked' : ''}></label>
          <div><span>CREATURE TEST</span><button type="button" data-action="toggle-tyrannosaurus">${update?.tyrannosaurusTestActive ? 'REMOVE T-REX' : 'PLACE T-REX'}</button></div>
          <div><span>MOVE</span><b>W A S D · TOUCH JOYSTICK</b></div>
          <div><span>LOOK</span><b>MOUSE DRAG · TOUCH DRAG</b></div>
          <div><span>ACTIONS</span><b>SPACE / JUMP · B / BLOCK · SHIFT / SPRINT</b></div>
          <div><span>COMBAT</span><b>CLICK / ATTACK · E / USE</b></div>
          <div><span>SPIRIT</span><b>Q / SPIRIT · I / PACK</b></div>
          <div><span>CAMERA</span><button type="button" data-action="camera">SWITCH VIEW · V</button></div>
          <div class="asset-credits"><span>ASSET CREDITS</span><b>Dragon models by vinish.dev · CC BY 4.0 · Nature MegaKit by Quaternius · CC0</b></div>
          <label class="graphics-setting" for="graphics-quality"><span>GRAPHICS QUALITY</span>
            <select id="graphics-quality" name="graphics-quality">
              ${(['low', 'medium', 'high', 'ultra'] as GraphicsQuality[]).map((quality) => `
                <option value="${quality}" ${quality === this.graphicsQuality ? 'selected' : ''}>${quality.toUpperCase()}</option>
              `).join('')}
            </select>
          </label>
          <p class="panel-note">Quality changes apply immediately. Anti-aliasing follows the device profile chosen at startup.</p>
          <div><span>SAVE</span><b>LOCAL · AUTOMATIC</b></div>
        </div>
        <p class="panel-note">The T-Rex test plays its single embedded action in the current world. It is not a combat encounter.</p>
      `,
    };
    body.innerHTML = content[this.activePanel];
  }

  toastMessage(message: string): void {
    this.toast.textContent = message;
    this.toast.classList.add('visible');
    window.clearTimeout(this.toastTimeout);
    this.toastTimeout = window.setTimeout(() => this.toast.classList.remove('visible'), 2600);
  }

  private escape(text: string): string {
    return text.replace(/[&<>"']/g, (character) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    })[character] ?? character);
  }
}
