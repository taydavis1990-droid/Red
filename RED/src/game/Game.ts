import * as THREE from 'three';
import * as RAPIER from '@dimforge/rapier3d-compat';
import { AssetManager } from '../core/AssetManager';
import { getGraphicsConfig, selectGraphicsConfig, type GraphicsQuality } from '../core/GraphicsConfig';
import { InputManager } from '../core/InputManager';
import { SaveManager } from '../core/SaveManager';
import {
  createCharacter,
  type CharacterClass,
  type CharacterData,
  type GameLocation,
  type Race,
} from '../core/types';
import { CreatureSystem } from '../creatures/CreatureSystem';
import type { Creature } from '../creatures/Creature';
import type { DragonBossStyle } from '../creatures/CreatureAssetConfig';
import { DRAGON_BOSSES } from '../creatures/CreatureAssetConfig';
import { ArcaneSpellSystem } from './ArcaneSpellSystem';
import { loadCreatureAsset, type GLTFCreatureRig } from '../creatures/CreatureAssetLoader';
import { TYRANNOSAURUS_TEST_ASSET } from '../creatures/CreatureAssetConfig';
import { createCharacterRig, type CharacterRig } from '../actors/CharacterRig';
import { GLTFCharacterRig } from '../actors/GLTFCharacterRig';
import { PLAYER_CHARACTER_ASSETS } from '../actors/CharacterAssetConfig';
import { disposeActorModel } from '../actors/ActorGeometry';
import { Player } from '../player/Player';
import {
  getPlayableWeapons,
  getWeaponAttackSpeed,
  getWeaponAssetConfig,
  getWeaponDamageMultiplier,
  getWeaponReachMultiplier,
} from '../player/WeaponConfig';
import {
  attachWeaponMount,
  createWeaponMount,
  filterWeaponVariant,
  getWeaponGripPlacement,
} from '../player/WeaponMount';
import { World, type WorldPortal } from '../world/World';
import { UI } from '../ui/UI';
import {
  clipWeaponSweepToHitWindow,
  sweptBladeIntersectsCapsule,
  type WeaponHitCapsule,
  type WeaponBladePose,
} from './SwordHitDetection';

const PORTAL_TRIGGER_RADIUS = 1.35;
const PORTAL_VERTICAL_TOLERANCE = 2.4;

interface HitEffect {
  points: THREE.Points;
  material: THREE.PointsMaterial;
  ring: THREE.Mesh<THREE.TorusGeometry, THREE.MeshBasicMaterial>;
  velocities: THREE.Vector3[];
  remaining: number;
  duration: number;
}

interface PendingAttack {
  damage: number;
  sequence: number;
  heavy: boolean;
  elapsed: number;
  hitStart: number;
  hitEnd: number;
  previousPose: WeaponBladePose | null;
  useWeaponSweep: boolean;
  legacyTarget: Creature | null;
  legacyResolved: boolean;
  hitCreatures: Set<Creature>;
}

interface AttackDebugTiming {
  sequence: number;
  heavy: boolean;
  hitStart: number;
  hitEnd: number;
}

interface MeleeDebugState {
  attack: string;
  weapon: string;
  hitWindow: string;
  previousPose: WeaponBladePose | null;
  currentPose: WeaponBladePose | null;
  target: string;
  collider: string;
  result: string;
  damageSubmitted: number;
  healthBefore: number | null;
  healthAfter: number | null;
}

interface PendingSpell {
  remaining: number;
  duration: number;
  damage: number;
}

interface EruptionZone {
  position: THREE.Vector3;
  delay: number;
  pillar: THREE.Mesh<THREE.CylinderGeometry, THREE.MeshBasicMaterial>;
  ring: THREE.Mesh<THREE.TorusGeometry, THREE.MeshBasicMaterial>;
  damaged: Set<Creature>;
}

interface EruptionSequence {
  player: Player;
  elapsed: number;
  chargeDuration: number;
  impactAt: number | null;
  impactDone: boolean;
  duration: number;
  origin: THREE.Vector3;
  shockwave: THREE.Mesh<THREE.TorusGeometry, THREE.MeshBasicMaterial>;
  cracks: THREE.Line<THREE.BufferGeometry, THREE.LineBasicMaterial>[];
  zones: EruptionZone[];
  damaged: Set<Creature>;
}

export class Game {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly camera = new THREE.PerspectiveCamera(68, 1, 0.1, 400);
  private graphics = selectGraphicsConfig();
  private readonly assets: AssetManager;
  private readonly saves = new SaveManager();
  private readonly input: InputManager;
  private readonly ui: UI;
  private physics!: RAPIER.World;
  private world!: World;
  private player: Player | null = null;
  private menuPreview: CharacterRig | null = null;
  private menuPreviewWeapon: { loaded: Awaited<ReturnType<AssetManager['loadModel']>>; root: THREE.Group } | null = null;
  private menuPreviewWeaponSequence = 0;
  private menuPreviewCharacterSequence = 0;
  private menuPreviewElapsed = 0;
  private menuPreviewScale = 1;
  private creatures: CreatureSystem | null = null;
  private arcaneSpells: ArcaneSpellSystem | null = null;
  private pendingSpell: PendingSpell | null = null;
  private eruption: EruptionSequence | null = null;
  private arcaneCooldown = 0;
  private tyrannosaurusTestRig: GLTFCreatureRig | null = null;
  private savedCharacter: CharacterData | null = null;
  private playing = false;
  private disposed = false;
  private transitionInProgress = false;
  private activePortal: WorldPortal | null = null;
  private lastFrame = 0;
  private attackCooldown = 0;
  private frostSlowRemaining = 0;
  private comboStep = 0;
  private comboWindow = 0;
  private comboHeavy = false;
  private pendingAttack: PendingAttack | null = null;
  private lastAttackTiming: AttackDebugTiming | null = null;
  private lastAttackElapsed = 0;
  private lastRegisteredHitCount = 0;
  private lastMeleeDebug: MeleeDebugState = {
    attack: 'idle',
    weapon: 'none',
    hitWindow: 'inactive',
    previousPose: null,
    currentPose: null,
    target: 'none',
    collider: 'none',
    result: 'No melee attack yet.',
    damageSubmitted: 0,
    healthBefore: null,
    healthAfter: null,
  };
  private readonly hitEffects: HitEffect[] = [];
  private combatDebugPanel: HTMLPreElement | null = null;
  private combatDebugVisible = false;
  private respawnTimer = 0;
  private autoSaveTimer = 0;
  private deathTimeout = 0;
  private sprintTouch = false;
  private blockTouch = false;
  private promptText = '';
  private readonly lootDrops: Array<{ mesh: THREE.Mesh; item: string }> = [];
  private readonly onCanvasPointerDown = (event: PointerEvent): void => {
    if (event.pointerType === 'mouse' && event.button === 0 && this.playing) {
      this.input.attackPressed = true;
    } else if (event.pointerType === 'mouse' && event.button === 2 && this.playing) {
      this.input.heavyAttackPressed = true;
    }
  };
  private readonly onCanvasContextMenu = (event: MouseEvent): void => { event.preventDefault(); };
  private readonly onCombatDebugToggle = (event: KeyboardEvent): void => {
    if (event.code !== 'F8' || !this.playing || !this.combatDebugPanel) return;
    event.preventDefault();
    this.combatDebugVisible = !this.combatDebugVisible;
    this.combatDebugPanel.hidden = !this.combatDebugVisible;
  };

  constructor(private readonly canvas: HTMLCanvasElement, root: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: this.graphics.antialias,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, this.graphics.maxPixelRatio));
    this.renderer.shadowMap.enabled = this.graphics.shadows;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = this.graphics.toneMappingExposure;
    this.assets = new AssetManager(
      Math.min(this.graphics.textureAnisotropy, this.renderer.capabilities.getMaxAnisotropy()),
    );
    this.input = new InputManager(root, canvas);
    if (import.meta.env.DEV) {
      this.combatDebugPanel = document.createElement('pre');
      this.combatDebugPanel.className = 'combat-debug-panel';
      this.combatDebugPanel.hidden = true;
      this.combatDebugPanel.textContent = 'Movement diagnostics · press F8';
      root.append(this.combatDebugPanel);
      window.addEventListener('keydown', this.onCombatDebugToggle);
    }
    this.ui = new UI(root, {
      start: (race, name, characterClass, weapon) => this.startNewCharacter(race, name, characterClass, weapon),
      preview: (race, characterClass, weapon) => this.showMenuPreview(race, characterClass, weapon),
      continue: () => this.continueCharacter(),
      attack: () => { this.input.attackPressed = true; },
      heavyAttack: () => { this.input.heavyAttackPressed = true; },
      jump: () => { this.input.jumpPressed = true; },
      interact: () => { this.input.interactPressed = true; },
      spirit: () => { this.input.spiritPressed = true; },
      cast: () => { this.input.castPressed = true; },
      dodge: () => { this.input.dodgePressed = true; },
      eruption: () => { this.input.eruptionPressed = true; },
      camera: () => { this.input.cameraPressed = true; },
      toggleInventory: () => this.toggleInventory(),
      toggleTyrannosaurusTest: () => { void this.toggleTyrannosaurusTest(); },
      equipItem: (item) => { void this.equipItem(item); },
      setGraphicsQuality: (quality) => this.setGraphicsQuality(quality),
      setBlocking: (blocked) => { this.blockTouch = blocked; },
      setSprinting: (sprinting) => { this.sprintTouch = sprinting; },
    });
    this.canvas.addEventListener('pointerdown', this.onCanvasPointerDown);
    this.canvas.addEventListener('contextmenu', this.onCanvasContextMenu);
    window.addEventListener('resize', this.resize);
    this.resize();
  }

  async start(): Promise<void> {
    await RAPIER.init();
    if (this.disposed) return;
    this.physics = new RAPIER.World({ x: 0, y: -19.6, z: 0 });
    this.physics.timestep = 1 / 60;
    this.world = new World(this.assets, this.physics, this.graphics, 'hub');
    this.arcaneSpells = new ArcaneSpellSystem(this.world.scene);
    this.world.scene.add(this.camera);
    this.positionMenuCamera();
    await this.saves.open();
    if (this.disposed) {
      this.saves.close();
      return;
    }
    this.savedCharacter = await this.saves.load();
    if (this.disposed) {
      this.saves.close();
      return;
    }
    if (this.savedCharacter && this.savedCharacter.tower.currentLocation !== this.world.location) {
      this.replaceWorld(this.savedCharacter.tower.currentLocation);
    }
    this.ui.showSavedCharacter(this.savedCharacter);
    this.renderer.setAnimationLoop(this.frame);
  }

  private startNewCharacter(race: Race, name: string, characterClass: CharacterClass, weapon: string): void {
    const character = createCharacter(race, name.slice(0, 20) || 'Wayfarer', characterClass, weapon);
    character.inventory.push(...getPlayableWeapons(characterClass, race)
      .map(({ displayName }) => displayName)
      .filter((displayName) => !character.inventory.includes(displayName)));
    this.launchCharacter(character);
  }

  private continueCharacter(): void {
    if (this.savedCharacter) this.launchCharacter(this.savedCharacter);
  }

  private launchCharacter(character: CharacterData): void {
    window.clearTimeout(this.deathTimeout);
    this.deathTimeout = 0;
    if (this.playing) this.disposeActors();
    if (this.world.location !== character.tower.currentLocation) {
      this.replaceWorld(character.tower.currentLocation);
    }
    this.disposeMenuPreview();
    this.clearLootDrops();
    this.savedCharacter = character;
    this.player = new Player(
      this.physics,
      this.camera,
      character,
      this.world.spawn,
      (x, z) => this.world.getSurfaceHeight(x, z),
      this.assets,
    );
    this.world.scene.add(this.player.model);
    this.creatures = new CreatureSystem(
      this.world.scene,
      this.physics,
      this.assets,
      character,
      (x, z) => this.world.getSurfaceHeight(x, z),
      this.world.location,
    );
    this.world.startAmbience();
    this.playing = true;
    this.ui.startGame(character);
    this.ui.toastMessage(this.world.location === 'hub'
      ? `Welcome to the Eternal Sanctuary, ${character.name}.`
      : `Welcome back, ${character.name}.`);
    void this.persist();
  }

  private frame = (time: number): void => {
    if (this.disposed) return;
    const rawDelta = this.lastFrame === 0 ? 0 : (time - this.lastFrame) / 1000;
    const delta = Math.min(rawDelta, 0.05);
    this.lastFrame = time;
    this.physics.timestep = Math.max(delta, 1 / 120);
    this.world.update(delta);
    this.updateHitEffects(delta);
    this.tyrannosaurusTestRig?.update(delta, 0, false, false, false, false, false);
    if (this.playing && this.player && this.creatures) this.updateGame(delta);
    else this.updateMenuPreview(delta);
    this.renderer.render(this.world.scene, this.camera);
  };

  private showMenuPreview(race: Race, characterClass: CharacterClass, weapon: string): void {
    this.disposeMenuPreview();
    this.menuPreviewElapsed = 0;
    this.menuPreviewScale = 0;
    if (race === 'Dwarf') {
      const characterConfig = PLAYER_CHARACTER_ASSETS.Dwarf;
      if (!characterConfig) return;
      this.positionMenuCamera();
      const sequence = ++this.menuPreviewCharacterSequence;
      void this.loadMenuPreviewCharacter(characterConfig, characterClass, weapon, sequence);
      return;
    }

    this.menuPreview = createCharacterRig(race);
    this.menuPreview.model.position.set(4.2, this.world.getSurfaceHeight(4.2, 8), 8);
    this.menuPreview.model.rotation.y = 0;
    this.menuPreview.model.scale.setScalar(0.82);
    this.world.scene.add(this.menuPreview.model);
    this.positionMenuCamera();
    const config = getWeaponAssetConfig(weapon);
    if (!config || !config.compatibleClasses.includes(characterClass)) return;
    const sequence = ++this.menuPreviewWeaponSequence;
    void this.loadMenuPreviewWeapon(config, race, sequence);
  }

  private async loadMenuPreviewCharacter(
    config: NonNullable<typeof PLAYER_CHARACTER_ASSETS.Dwarf>,
    characterClass: CharacterClass,
    weaponName: string,
    sequence: number,
  ): Promise<void> {
    const loaded = await this.assets.loadModel(config.path, () => new THREE.Group());
    if (sequence !== this.menuPreviewCharacterSequence || this.playing) {
      this.assets.releaseModel(loaded.scene);
      return;
    }
    let rig: GLTFCharacterRig;
    try {
      rig = new GLTFCharacterRig(loaded, config, this.assets);
    } catch (error) {
      this.assets.releaseModel(loaded.scene);
      console.error(`Could not create the Dwarf character preview from "${config.path}".`, error);
      return;
    }
    this.menuPreview = rig;
    rig.model.position.set(4.2, this.world.getSurfaceHeight(4.2, 8), 8);
    rig.model.scale.setScalar(0.82);
    this.world.scene.add(rig.model);
    this.positionMenuCamera();
    const weapon = getWeaponAssetConfig(weaponName);
    if (!weapon || !weapon.compatibleClasses.includes(characterClass)) return;
    const weaponSequence = ++this.menuPreviewWeaponSequence;
    void this.loadMenuPreviewWeapon(weapon, 'Dwarf', weaponSequence);
  }

  private async loadMenuPreviewWeapon(
    config: NonNullable<ReturnType<typeof getWeaponAssetConfig>>,
    race: Race,
    sequence: number,
  ): Promise<void> {
    const path = config.path;
    try {
      const response = await fetch(this.assets.resolveAssetUrl(path), { method: 'HEAD' });
      if (!response.ok) throw new Error(`Could not load preview weapon: HTTP ${response.status}.`);
      const loaded = await this.assets.loadModel(path, () => new THREE.Group());
      if (sequence !== this.menuPreviewWeaponSequence || !this.menuPreview) {
        this.assets.releaseModel(loaded.scene);
        return;
      }
      if (filterWeaponVariant(loaded.scene, config.meshNamePrefix) === 0) {
        this.assets.releaseModel(loaded.scene);
        throw new Error(`Preview weapon "${path}" contains no meshes for ${config.meshNamePrefix ?? 'the selected variant'}.`);
      }
      let socket = this.menuPreview.model.getObjectByName(config.attachment.socketName);
      const heritageSocket = config.attachment.socketName === 'hand_R'
        ? PLAYER_CHARACTER_ASSETS[race]?.weaponSocketName
        : undefined;
      if (!socket) socket = this.menuPreview.model.getObjectByName(heritageSocket ?? 'WeaponSocket');
      if (!socket) {
        this.assets.releaseModel(loaded.scene);
        return;
      }
      const mount = createWeaponMount(loaded.scene, config.attachment);
      if (socket instanceof THREE.Bone
        && (socket.name === 'hand_R' || socket.name === 'RightHand')) {
        const placement = getWeaponGripPlacement(this.menuPreview.model, socket, config.attachment);
        mount.root.quaternion.setFromUnitVectors(mount.gripToTip, placement.direction);
        mount.root.position.copy(placement.position);
      }
      attachWeaponMount(mount, socket);
      this.menuPreviewWeapon = { loaded, root: mount.root };
    } catch (error) {
      console.error(`Could not load character preview weapon "${path}".`, error);
    }
  }

  private updateMenuPreview(delta: number): void {
    if (!this.menuPreview) return;
    this.menuPreviewElapsed += delta;
    this.menuPreviewScale = Math.min(1, this.menuPreviewScale + delta * 3.6);
    this.menuPreview.model.scale.setScalar(0.82 + this.menuPreviewScale * 0.18);
    this.menuPreview.model.rotation.y = Math.sin(this.menuPreviewElapsed * 0.45) * 0.09;
    this.menuPreview.update(delta, 0, false, false, false, false, false, false);
  }

  private positionMenuCamera(): void {
    const mobile = window.matchMedia('(max-width: 760px), (pointer: coarse)').matches;
    const dwarfPreview = this.menuPreview instanceof GLTFCharacterRig;
    const dwarfHeight = PLAYER_CHARACTER_ASSETS.Dwarf?.targetHeight ?? 1.4;
    const dwarfTarget = dwarfHeight * 0.5;
    if (mobile) {
      this.camera.position.set(0, dwarfPreview ? 2.2 : 3.4, 19);
      this.camera.lookAt(0, dwarfPreview ? dwarfTarget : 1.4, 7);
      if (this.menuPreview) {
        this.menuPreview.model.position.set(0, this.world.getSurfaceHeight(0, 7), 7);
      }
      return;
    }
    this.camera.position.set(0, dwarfPreview ? 2.8 : 3.8, 20);
    this.camera.lookAt(0, dwarfPreview ? dwarfTarget : 1.4, 5);
    if (this.menuPreview) {
      this.menuPreview.model.position.set(4.2, this.world.getSurfaceHeight(4.2, 8), 8);
    }
  }

  private updateGame(delta: number): void {
    if (this.transitionInProgress) return;
    const player = this.player!;
    const creatures = this.creatures!;
    this.attackCooldown = Math.max(0, this.attackCooldown - delta);
    this.comboWindow = Math.max(0, this.comboWindow - delta);
    this.arcaneCooldown = Math.max(0, this.arcaneCooldown - delta);
    if (this.comboWindow === 0) {
      this.comboStep = 0;
      this.comboHeavy = false;
    }
    this.respawnTimer = Math.max(0, this.respawnTimer - delta);
    this.autoSaveTimer += delta;
    const look = this.input.takeLookDelta();
    this.frostSlowRemaining = Math.max(0, this.frostSlowRemaining - delta);
    player.movementMultiplier = this.eruption ? 0 : this.frostSlowRemaining > 0 ? 0.62 : 1;
    if (this.input.cameraPressed) {
      player.cameraManager.toggle();
      this.ui.toastMessage(`Camera · ${player.cameraManager.mode}`);
    }

    const movementPaused = this.ui.isPanelOpen || this.respawnTimer > 0 || player.health <= 0;
    const playerInput = this.input.move();
    const movement = movementPaused
      ? { x: 0, y: 0 }
      : playerInput;
    const movementLength = Math.hypot(movement.x, movement.y);
    if (movementLength > 1) {
      movement.x /= movementLength;
      movement.y /= movementLength;
    }
    player.blocking = !movementPaused && !this.eruption && !player.isDodging
      && (this.blockTouch || this.input.isDown('KeyB'));
    const sprinting = !movementPaused
      && (this.sprintTouch || this.input.isDown('ShiftLeft') || this.input.isDown('ShiftRight'));
    if (!movementPaused && this.input.dodgePressed && player.startDodge(movement, player.cameraManager.yaw)) {
      this.pendingAttack = null;
      this.attackCooldown = 0;
      this.comboWindow = 0;
      this.comboStep = 0;
    }
    this.input.dodgePressed = false;
    player.update(
      delta,
      movement,
      player.cameraManager.yaw,
      sprinting,
      !movementPaused && this.input.jumpPressed,
      look,
    );
    this.input.jumpPressed = false;
    if (this.input.castPressed) this.beginArcaneCast(player);
    this.input.castPressed = false;

    const position = player.model.position;
    creatures.update(
      delta,
      position,
      player.facingYaw,
      (damage, style?: DragonBossStyle, sourcePosition?: THREE.Vector3, heavy = false) => {
        if (player.isInvulnerable) return;
        const blocked = player.consumeBlockImpact();
        if (blocked) {
          this.spawnHitEffect(
            player.model.position.clone().add(new THREE.Vector3(0, 1.05, 0)),
            0,
            false,
            true,
          );
          this.ui.toastMessage('Blocked · stamina spent.');
        } else {
          this.spawnHitEffect(
            player.model.position.clone().add(new THREE.Vector3(0, 1.05, 0)),
            0,
            heavy,
          );
        }
        player.takeDamage(damage, blocked, sourcePosition, heavy);
        if (style === 'ice') {
          this.frostSlowRemaining = Math.max(this.frostSlowRemaining, 2.4);
          player.movementMultiplier = 0.62;
          this.ui.toastMessage('Frostbite · movement slowed.');
        }
        if (player.health <= 0 && this.respawnTimer === 0) this.handleDeath();
      },
      (creature) => this.rewardCreature(creature),
    );

    this.physics.step();
    player.capturePostPhysics(delta);
    this.updatePortalActivation();
    if (this.transitionInProgress) return;
    this.updateArcaneSpell(delta, player, creatures.creatures);
    this.updatePendingAttack(delta);
    this.updateEruption(delta, creatures.creatures);
    if (this.input.heavyAttackPressed) this.performAttack(true);
    else if (this.input.attackPressed) this.performAttack(false);
    if (this.input.interactPressed) this.interact();
    if (this.input.spiritPressed) this.toggleSpirit();
    if (this.input.eruptionPressed) this.startEruption();
    if (this.input.inventoryPressed) this.toggleInventory();
    this.input.attackPressed = false;
    this.input.heavyAttackPressed = false;
    this.input.interactPressed = false;
    this.input.spiritPressed = false;
    this.input.eruptionPressed = false;
    this.input.inventoryPressed = false;
    this.input.cameraPressed = false;

    this.discoverLandmarks();
    this.updatePrompt();
    const boss = creatures.creatures.find((creature) =>
      creature.bossId && creature.mood !== 'dead',
    );
    this.ui.update({
      character: player.character,
      health: player.health,
      stamina: player.stamina,
      mana: player.mana,
      camera: player.cameraManager.mode,
      prompt: this.promptText,
      companion: creatures.companion,
      spiritActive: creatures.spiritActive,
      spiritCooldown: creatures.spiritRemainingCooldown,
      graphicsQuality: this.graphics.quality,
      landmarks: this.world.landmarks.map(({ name, position }) => ({
        name,
        x: position.x,
        z: position.z,
        discovered: player.character.discoveredLocations.includes(name),
      })),
      location: this.world.location,
      tower: player.character.tower,
      tyrannosaurusTestActive: this.tyrannosaurusTestRig !== null,
      eruptionCharge: player.character.eruptionCharge,
      eruptionCooldownRemaining: Math.max(0, (player.character.eruptionCooldownUntil - Date.now()) / 1000),
      attackCooldown: this.attackCooldown,
      dodgeCooldownRemaining: player.dodgeCooldown,
      arcaneCooldownRemaining: this.arcaneCooldown,
      supportsHeavyAttack: player.supportsHeavyAttack,
      canCastArcane: player.canCastArcane,
      boss: boss ? {
        id: boss.bossId ?? 'boss',
        name: boss.bossName ?? 'Boss',
        health: boss.health,
        maxHealth: boss.maxHealth,
        phase: boss.bossPhase,
        visualStatus: boss.visualAnimationStatus,
      } : undefined,
    });
    this.updateCombatDebug(player);
    if (this.autoSaveTimer > 20) {
      this.autoSaveTimer = 0;
      void this.persist();
    }
  }

  private performAttack(heavy: boolean): void {
    const player = this.player!;
    if (this.eruption) return;
    if (!player.canStartAttack || this.attackCooldown > 0) return;
    if (heavy && !player.supportsHeavyAttack) {
      this.ui.toastMessage('Heavy attacks are available when the Knight animation set is ready.');
      return;
    }
    if (this.comboHeavy !== heavy) {
      this.comboStep = 0;
      this.comboWindow = 0;
      this.comboHeavy = heavy;
    }
    const sequence = this.comboWindow > 0 ? (this.comboStep + 1) % 3 : 0;
    this.comboStep = sequence;
    this.comboWindow = 1.15;
    const timing = player.attackAnimation(
      sequence,
      heavy ? 'heavy' : 'light',
      getWeaponAttackSpeed(player.character.equipment),
    );
    this.attackCooldown = timing.duration + 0.08;
    const previousPose = player.weaponBladePose();
    const useWeaponSweep = player.supportsWeaponSweep && previousPose !== null;
    const damage = ([16, 20, 28][sequence] + player.attributes.strength * 0.65)
      * timing.damageMultiplier
      * getWeaponDamageMultiplier(player.character.equipment, player.character.busterKills);
    this.lastAttackTiming = {
      sequence,
      heavy,
      hitStart: timing.hitStart,
      hitEnd: timing.hitEnd,
    };
    this.lastAttackElapsed = 0;
    this.lastRegisteredHitCount = 0;
    this.lastMeleeDebug = {
      attack: heavy ? 'heavy' : 'light',
      weapon: player.character.equipment[0] ?? 'none',
      hitWindow: `${timing.hitStart.toFixed(3)}-${timing.hitEnd.toFixed(3)}s`,
      previousPose,
      currentPose: previousPose,
      target: 'none',
      collider: 'none',
      result: useWeaponSweep ? 'Waiting for active hit window.' : 'Waiting for legacy hit window.',
      damageSubmitted: 0,
      healthBefore: null,
      healthAfter: null,
    };
    this.pendingAttack = {
      damage,
      sequence,
      heavy,
      elapsed: 0,
      hitStart: timing.hitStart,
      hitEnd: timing.hitEnd,
      previousPose,
      useWeaponSweep,
      legacyTarget: useWeaponSweep ? null : this.selectLegacyMeleeTarget(),
      legacyResolved: false,
      hitCreatures: new Set(),
    };
  }

  private isBusterEquipped(player = this.player): boolean {
    return Boolean(player?.character.equipment
      .map(getWeaponAssetConfig)
      .some((weapon) => weapon?.specialAbility === 'eruption'));
  }

  private addEruptionCharge(amount: number): void {
    const player = this.player;
    if (!player || !this.isBusterEquipped(player) || !Number.isFinite(amount) || amount <= 0) return;
    player.character.eruptionCharge = Math.min(100, player.character.eruptionCharge + amount);
  }

  private awardBusterKill(): void {
    const player = this.player;
    if (!player || !this.isBusterEquipped(player)) return;
    player.character.busterKills = Math.min(10, player.character.busterKills + 1);
    this.addEruptionCharge(16);
    if (player.character.busterKills === 10) this.ui.toastMessage('Buster Sword · maximum power reached.');
    else this.ui.toastMessage(`Buster Sword · ${player.character.busterKills} kill${player.character.busterKills === 1 ? '' : 's'} · +${player.character.busterKills * 5}% damage.`);
  }

  private startEruption(): void {
    const player = this.player;
    if (!player || player.character.characterClass !== 'knight' || !this.isBusterEquipped(player)) {
      this.ui.toastMessage('ERUPTION requires the Knight’s Buster Sword.');
      return;
    }
    if (this.eruption) return;
    if (player.character.eruptionCooldownUntil > Date.now()) {
      const seconds = Math.ceil((player.character.eruptionCooldownUntil - Date.now()) / 1000);
      this.ui.toastMessage(`ERUPTION recovering · ${seconds}s`);
      return;
    }
    if (player.character.eruptionCharge < 100) {
      this.ui.toastMessage(`ERUPTION charge · ${Math.floor(player.character.eruptionCharge)}%`);
      return;
    }
    if (!player.canStartAttack || player.isDodging || player.isHitReacting) {
      this.ui.toastMessage('ERUPTION cannot begin during another combat action.');
      return;
    }

    const origin = player.model.position.clone();
    origin.y = this.world.getSurfaceHeight(origin.x, origin.z) + 0.045;
    const shockwaveMaterial = new THREE.MeshBasicMaterial({
      color: 0xffc15d,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    const shockwave = new THREE.Mesh(new THREE.TorusGeometry(1, 0.045, 8, 64), shockwaveMaterial);
    shockwave.rotation.x = -Math.PI / 2;
    shockwave.position.copy(origin);
    shockwave.scale.setScalar(0.1);
    shockwave.visible = false;
    this.world.scene.add(shockwave);

    const crackMaterial = new THREE.LineBasicMaterial({
      color: 0xff792e,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    const cracks: EruptionSequence['cracks'] = [];
    for (let spoke = 0; spoke < 8; spoke++) {
      const angle = (spoke / 8) * Math.PI * 2;
      const points: THREE.Vector3[] = [];
      for (let segment = 0; segment <= 4; segment++) {
        const distance = segment * 0.62;
        const jitter = segment === 0 || segment === 4 ? 0 : (spoke % 2 ? 0.18 : -0.18);
        const offsetAngle = angle + jitter;
        points.push(new THREE.Vector3(
          origin.x + Math.cos(offsetAngle) * distance,
          origin.y + 0.025,
          origin.z + Math.sin(offsetAngle) * distance,
        ));
      }
      const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(points), crackMaterial.clone());
      line.visible = false;
      this.world.scene.add(line);
      cracks.push(line);
    }
    crackMaterial.dispose();

    const pattern = [
      { x: 0, z: 0, delay: 0.05 },
      { x: -1.9, z: 0, delay: 0.28 },
      { x: 1.9, z: 0, delay: 0.36 },
      { x: 0, z: -1.9, delay: 0.44 },
      { x: 0, z: 1.9, delay: 0.52 },
      { x: -2.8, z: -2.1, delay: 0.68 },
      { x: 2.8, z: -2.1, delay: 0.8 },
      { x: -2.8, z: 2.1, delay: 0.92 },
      { x: 2.8, z: 2.1, delay: 1.04 },
    ];
    const zones: EruptionZone[] = pattern.map(({ x, z, delay }) => {
      const position = new THREE.Vector3(
        origin.x + x,
        this.world.getSurfaceHeight(origin.x + x, origin.z + z),
        origin.z + z,
      );
      const pillarMaterial = new THREE.MeshBasicMaterial({
        color: 0xff6a27,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.72, 1, 12, 1), pillarMaterial);
      pillar.position.copy(position);
      pillar.visible = false;
      this.world.scene.add(pillar);
      const ringMaterial = new THREE.MeshBasicMaterial({
        color: 0xffad48,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.9, 0.035, 6, 32), ringMaterial);
      ring.rotation.x = -Math.PI / 2;
      ring.position.copy(position).add(new THREE.Vector3(0, 0.035, 0));
      ring.visible = false;
      this.world.scene.add(ring);
      return { position, delay, pillar, ring, damaged: new Set<Creature>() };
    });

    player.character.eruptionCharge = 0;
    player.character.eruptionCooldownUntil = Date.now() + 30_000;
    player.blocking = false;
    player.movementMultiplier = 0;
    this.pendingAttack = null;
    this.attackCooldown = 1;
    this.eruption = {
      player,
      elapsed: 0,
      chargeDuration: 0.85,
      impactAt: null,
      impactDone: false,
      duration: 4.1,
      origin,
      shockwave,
      cracks,
      zones,
      damaged: new Set<Creature>(),
    };
    player.cameraManager.triggerCombatImpact(true);
    this.ui.toastMessage('ERUPTION · the Buster Sword gathers its fire.');
    void this.persist();
  }

  private updateEruption(delta: number, creatures: readonly Creature[]): void {
    const eruption = this.eruption;
    if (!eruption) return;
    eruption.elapsed += delta;
    if (eruption.elapsed >= eruption.chargeDuration && eruption.impactAt === null) {
      const timing = eruption.player.attackAnimation(
        0,
        'heavy',
        getWeaponAttackSpeed(eruption.player.character.equipment),
      );
      eruption.impactAt = eruption.elapsed + timing.hitStart;
    }
    if (eruption.impactAt !== null && !eruption.impactDone && eruption.elapsed >= eruption.impactAt) {
      eruption.impactDone = true;
      eruption.shockwave.visible = true;
      eruption.cracks.forEach((crack) => { crack.visible = true; });
      eruption.player.cameraManager.triggerCombatImpact(true);
      this.ui.toastMessage('ERUPTION · the blade strikes stone.');
    }

    if (eruption.impactAt !== null) {
      const aftermath = eruption.elapsed - eruption.impactAt;
      const shockwaveAge = Math.max(0, aftermath);
      eruption.shockwave.scale.setScalar(0.25 + shockwaveAge * 3.2);
      eruption.shockwave.material.opacity = Math.max(0, 0.82 - shockwaveAge * 0.68);
      const crackOpacity = Math.max(0, 0.72 - Math.max(0, aftermath - 0.28) * 0.36);
      eruption.cracks.forEach((crack) => {
        crack.material.opacity = crackOpacity;
      });
      for (const zone of eruption.zones) {
        const zoneAge = aftermath - zone.delay;
        if (zoneAge < 0) continue;
        zone.pillar.visible = true;
        zone.ring.visible = true;
        const rise = THREE.MathUtils.clamp(zoneAge / 0.18, 0, 1);
        const fade = Math.max(0, 1 - Math.max(0, zoneAge - 0.38) / 0.6);
        zone.pillar.scale.y = Math.max(0.02, rise * 3.2);
        zone.pillar.position.set(zone.position.x, zone.position.y + zone.pillar.scale.y * 0.5, zone.position.z);
        zone.pillar.material.opacity = 0.82 * fade;
        zone.ring.scale.setScalar(0.35 + rise * 0.9);
        zone.ring.material.opacity = 0.75 * fade;
        if (zone.damaged.size === 0) {
          for (const creature of creatures) {
            if (creature.mood === 'dead' || creature.mood === 'tamed' || eruption.damaged.has(creature)) continue;
            const dx = creature.model.position.x - zone.position.x;
            const dz = creature.model.position.z - zone.position.z;
            if (dx * dx + dz * dz > 1.15 * 1.15) continue;
            const direction = creature.model.position.clone().sub(zone.position).setY(0);
            const damage = (58 + eruption.player.attributes.strength * 2)
              * getWeaponDamageMultiplier(
                eruption.player.character.equipment,
                eruption.player.character.busterKills,
              )
              * (creature.bossId ? 0.55 : 1);
            eruption.damaged.add(creature);
            zone.damaged.add(creature);
            creature.takeDamage(damage, direction);
            this.spawnHitEffect(
              creature.model.position.clone().add(new THREE.Vector3(0, creature.height * 0.55, 0)),
              1,
              true,
            );
          }
        }
      }
    }
    if (eruption.elapsed >= eruption.duration) this.clearEruption();
  }

  private clearEruption(): void {
    const eruption = this.eruption;
    if (!eruption) return;
    this.world.scene.remove(eruption.shockwave);
    eruption.shockwave.geometry.dispose();
    eruption.shockwave.material.dispose();
    for (const crack of eruption.cracks) {
      this.world.scene.remove(crack);
      crack.geometry.dispose();
      crack.material.dispose();
    }
    for (const zone of eruption.zones) {
      this.world.scene.remove(zone.pillar, zone.ring);
      zone.pillar.geometry.dispose();
      zone.pillar.material.dispose();
      zone.ring.geometry.dispose();
      zone.ring.material.dispose();
    }
    if (this.player === eruption.player) {
      eruption.player.movementMultiplier = this.frostSlowRemaining > 0 ? 0.62 : 1;
    }
    this.eruption = null;
  }

  private selectLegacyMeleeTarget(): Creature | null {
    const player = this.player!;
    const forward = new THREE.Vector3(-Math.sin(player.cameraManager.yaw), 0, -Math.cos(player.cameraManager.yaw));
    return this.creatures!.creatures
      .filter((creature) => creature.mood !== 'dead' && creature.mood !== 'tamed')
      .map((creature) => ({ creature, offset: creature.model.position.clone().sub(player.model.position) }))
      .filter(({ creature, offset }) =>
        offset.length() <= this.getMeleeRange(creature)
        && offset.normalize().dot(forward) > 0.2,
      )
      .filter(({ creature }) => this.getMeleeHitDirection(creature, creature.weaponHitCapsule).direction !== null)
      .sort((a, b) =>
        Number(Boolean(b.creature.bossId)) - Number(Boolean(a.creature.bossId))
        || a.creature.model.position.distanceTo(player.model.position)
          - b.creature.model.position.distanceTo(player.model.position),
      )[0]?.creature ?? null;
  }

  private getMeleeHitDirection(
    target: Creature,
    capsule: WeaponHitCapsule,
  ): { direction: THREE.Vector3 | null; reason: string } {
    const player = this.player!;
    const origin = new THREE.Vector3(
      player.model.position.x,
      player.model.position.y + 1,
      player.model.position.z,
    );
    const capsuleAxis = capsule.end.clone().sub(capsule.start);
    const axisLengthSquared = capsuleAxis.lengthSq();
    const closestPoint = capsule.start.clone();
    if (axisLengthSquared > 1e-8) {
      const projection = origin.clone().sub(capsule.start).dot(capsuleAxis) / axisLengthSquared;
      closestPoint.addScaledVector(capsuleAxis, THREE.MathUtils.clamp(projection, 0, 1));
    }
    const targetOffset = closestPoint.clone().sub(player.model.position);
    const direction = targetOffset.clone().setY(0);
    if (direction.lengthSq() < 1e-8) direction.set(0, 0, -1);
    direction.normalize();
    const range = this.getMeleeRange(target);
    const surfaceDistance = Math.max(0, origin.distanceTo(closestPoint) - capsule.radius);
    if (surfaceDistance > range) {
      return { direction: null, reason: `outside reach (${surfaceDistance.toFixed(2)}m)` };
    }

    const forward = new THREE.Vector3(-Math.sin(player.cameraManager.yaw), 0, -Math.cos(player.cameraManager.yaw));
    if (direction.dot(forward) <= 0.2) {
      return { direction: null, reason: 'target is outside the forward attack arc' };
    }

    const rayDirection = closestPoint.clone().sub(origin);
    const distance = rayDirection.length();
    if (distance <= 1e-6) return { direction, reason: 'connected at contact' };
    rayDirection.normalize();
    const hit = this.physics.queryPipeline.castRay(
      this.physics.bodies,
      this.physics.colliders,
      new RAPIER.Ray(origin, rayDirection),
      distance,
      true,
      undefined,
      undefined,
      player.collider.handle,
    );
    if (hit && hit.collider.handle !== target.collider.handle) {
      const label = hit.collider.parent()?.userData;
      const blocker = label && typeof label === 'object' && 'label' in label
        && typeof label.label === 'string'
        ? label.label
        : 'another collider';
      return { direction: null, reason: `line of sight blocked by ${blocker}` };
    }
    return { direction, reason: 'target volume and line of sight accepted' };
  }

  private getMeleeRange(target: Creature): number {
    const player = this.player;
    const baseRange = target.bossId ? Math.max(3.2, target.height * 1.2) : 3.2;
    return baseRange * (player ? getWeaponReachMultiplier(player.character.equipment) : 1);
  }

  private beginArcaneCast(player: Player): void {
    if (!player.canCastArcane) {
      this.ui.toastMessage('Equip the Crystal Staff to cast arcane spells.');
      return;
    }
    if (this.arcaneCooldown > 0) {
      this.ui.toastMessage(`Arcane focus recovering · ${this.arcaneCooldown.toFixed(1)}s`);
      return;
    }
    const manaCost = 22;
    if (player.mana < manaCost) {
      this.ui.toastMessage('Not enough mana · arcane bolt costs 22.');
      return;
    }
    const duration = player.startSpellCast();
    if (duration === null) return;
    if (!player.spendMana(manaCost)) {
      player.cancelSpellCast();
      this.ui.toastMessage('Not enough mana · arcane bolt costs 22.');
      return;
    }
    const tip = player.staffTipWorldPosition();
    if (!tip || !this.arcaneSpells) {
      player.cancelSpellCast();
      player.mana = Math.min(player.attributes.mana, player.mana + manaCost);
      this.ui.toastMessage('The Crystal Staff is not ready to channel.');
      return;
    }
    this.pendingSpell = {
      remaining: duration,
      duration,
      damage: 24 + player.attributes.intelligence * 1.15,
    };
    this.arcaneSpells.beginCharge(tip);
  }

  private updateArcaneSpell(delta: number, player: Player, creatures: readonly Creature[]): void {
    const spellSystem = this.arcaneSpells;
    if (!spellSystem) return;
    if (this.pendingSpell) {
      const spell = this.pendingSpell;
      spell.remaining = Math.max(0, spell.remaining - delta);
      const tip = player.staffTipWorldPosition();
      if (!tip) {
        player.cancelSpellCast();
        player.mana = Math.min(player.attributes.mana, player.mana + 22);
        this.pendingSpell = null;
        spellSystem.cancelCharge();
        this.ui.toastMessage('Spell channel interrupted · the mana was returned.');
      } else {
        spellSystem.updateCharge(delta, tip, 1 - spell.remaining / spell.duration);
        if (spell.remaining === 0) {
          const direction = this.getArcaneAimDirection(tip, creatures);
          spellSystem.launch(tip, direction, spell.damage);
          this.pendingSpell = null;
          this.arcaneCooldown = 1.15;
        }
      }
    }
    spellSystem.update(
      delta,
      creatures,
      (x, z) => this.world.getSurfaceHeight(x, z),
      ({ target, damage }) => {
        if (!target) return;
        this.ui.toastMessage(`Arcane bolt · ${target.displayName} · ${Math.ceil(damage)} damage`);
      },
    );
  }

  private getArcaneAimDirection(origin: THREE.Vector3, creatures: readonly Creature[]): THREE.Vector3 {
    const aim = this.camera.getWorldDirection(new THREE.Vector3()).normalize();
    let bestTarget: Creature | null = null;
    let bestDistance = Infinity;
    for (const creature of creatures) {
      if (creature.mood === 'dead' || creature.mood === 'tamed') continue;
      const center = creature.model.position.clone().add(new THREE.Vector3(0, creature.height * 0.55, 0));
      const offset = center.sub(this.camera.position);
      const distance = offset.dot(aim);
      if (distance <= 0 || distance > 32 || distance >= bestDistance) continue;
      const missDistance = offset.addScaledVector(aim, -distance).length();
      const radius = creature.kind === 'bear' ? 1.15 : 0.8;
      if (missDistance <= radius) {
        bestTarget = creature;
        bestDistance = distance;
      }
    }
    if (bestTarget) {
      return bestTarget.model.position.clone()
        .add(new THREE.Vector3(0, bestTarget.height * 0.55, 0))
        .sub(origin)
        .normalize();
    }
    return aim;
  }

  private updatePendingAttack(delta: number): void {
    if (!this.pendingAttack) return;
    const attack = this.pendingAttack;
    const player = this.player;
    if (!player || player.blocking || player.isDodging || player.isHitReacting || player.health <= 0) {
      this.pendingAttack = null;
      return;
    }
    const frameStart = attack.elapsed;
    const frameEnd = frameStart + delta;
    const currentPose = player.weaponBladePose();
    const activeTimeOverlap = frameEnd >= attack.hitStart && frameStart <= attack.hitEnd;
    this.lastMeleeDebug = {
      ...this.lastMeleeDebug,
      hitWindow: `${attack.elapsed.toFixed(3)}s · ${attack.hitStart.toFixed(3)}-${attack.hitEnd.toFixed(3)}s · ${
        activeTimeOverlap ? 'active' : 'inactive'
      }`,
      currentPose,
      target: 'none',
      collider: 'none',
      result: activeTimeOverlap ? 'Checking blade sweep against target volumes.' : 'Outside active damage window.',
      damageSubmitted: 0,
      healthBefore: null,
      healthAfter: null,
    };
    if (attack.useWeaponSweep) {
      const previousPose = attack.previousPose ?? currentPose;
      const activeSweep = previousPose && currentPose
        ? clipWeaponSweepToHitWindow(
          previousPose,
          currentPose,
          frameStart,
          frameEnd,
          attack.hitStart,
          attack.hitEnd,
        )
        : null;
      let intersectedTargetVolume = false;
      if (activeSweep) {
        this.lastMeleeDebug.previousPose = activeSweep.previous;
        this.lastMeleeDebug.currentPose = activeSweep.current;
        for (const creature of this.creatures?.creatures ?? []) {
          if (creature.mood === 'dead' || creature.mood === 'tamed' || attack.hitCreatures.has(creature)) {
            continue;
          }
          const hitCapsule = creature.weaponHitCapsules.find((capsule) =>
            sweptBladeIntersectsCapsule(activeSweep, capsule),
          );
          if (!hitCapsule) continue;
          intersectedTargetVolume = true;
          const hit = this.getMeleeHitDirection(creature, hitCapsule);
          if (!hit.direction) {
            this.lastMeleeDebug = {
              ...this.lastMeleeDebug,
              target: creature.displayName,
              collider: `${creature.collider.handle}`,
              result: `Rejected: ${hit.reason}`,
            };
            continue;
          }

          this.registerMeleeHit(attack, creature, hit.direction, true);
        }
      }
      if (attack.hitCreatures.size === 0 && activeTimeOverlap) {
        const target = this.selectLegacyMeleeTarget();
        if (target) {
          const hit = this.getMeleeHitDirection(target, target.weaponHitCapsule);
          if (hit.direction) {
            this.registerMeleeHit(attack, target, hit.direction, true);
          } else {
            this.lastMeleeDebug = {
              ...this.lastMeleeDebug,
              target: target.displayName,
              collider: `${target.collider.handle}`,
              result: `Rejected: ${hit.reason}`,
            };
          }
        }
      }
      if (attack.hitCreatures.size === 0 && activeTimeOverlap
        && !this.lastMeleeDebug.result.startsWith('Rejected:')) {
        if (activeSweep && !intersectedTargetVolume) {
          this.lastMeleeDebug.result = 'Missed: swept blade did not intersect a target; no in-range fallback target.';
        } else if (!activeSweep) {
          this.lastMeleeDebug.result = 'Active frame had no clipped blade sweep or in-range fallback target.';
        }
      }
    } else if (activeTimeOverlap && !attack.legacyResolved) {
      attack.legacyResolved = true;
      const target = attack.legacyTarget;
      if (target && target.mood !== 'dead' && target.mood !== 'tamed') {
        const hit = this.getMeleeHitDirection(target, target.weaponHitCapsule);
        if (hit.direction) {
          this.registerMeleeHit(attack, target, hit.direction, attack.heavy);
        } else {
          this.lastMeleeDebug = {
            ...this.lastMeleeDebug,
            target: target.displayName,
            collider: `${target.collider.handle}`,
            result: `Rejected: ${hit.reason}`,
          };
        }
      }
    }

    attack.elapsed = frameEnd;
    attack.previousPose = currentPose;
    this.lastAttackElapsed = attack.elapsed;
    if (attack.elapsed > attack.hitEnd) {
      if (attack.hitCreatures.size === 0) {
        this.ui.toastMessage('Miss · the blade did not contact an enemy during its strike window.');
      }
      this.pendingAttack = null;
    }
  }

  private registerMeleeHit(
    attack: PendingAttack,
    target: Creature,
    direction: THREE.Vector3,
    triggerImpact: boolean,
  ): void {
    const player = this.player;
    if (!player) return;
    const firstHit = attack.hitCreatures.size === 0;
    attack.hitCreatures.add(target);
    this.lastRegisteredHitCount = attack.hitCreatures.size;
    const healthBefore = target.health;
    target.takeDamage(attack.damage, direction);
    this.lastMeleeDebug = {
      ...this.lastMeleeDebug,
      target: target.displayName,
      collider: `${target.collider.handle}`,
      result: 'Accepted · damage submitted.',
      damageSubmitted: attack.damage,
      healthBefore,
      healthAfter: target.health,
    };
    this.addEruptionCharge(6);
    this.spawnHitEffect(
      target.model.position.clone().add(new THREE.Vector3(0, target.height * 0.55, 0)),
      attack.sequence,
      attack.heavy,
    );
    if (triggerImpact && firstHit) player.cameraManager.triggerCombatImpact(attack.heavy);
    this.ui.toastMessage(
      `${attack.heavy ? 'Heavy' : 'Light'} combo ${attack.sequence + 1}/3 · ${target.displayName} · ${Math.ceil(attack.damage)} damage`,
    );
  }

  private updateCombatDebug(player: Player): void {
    if (!this.combatDebugVisible || !this.combatDebugPanel) return;
    const movement = player.movementDiagnostics;
    const weapon = player.weaponDiagnostics;
    const weaponLoad = player.weaponLoadDiagnostics;
    const attack = this.pendingAttack;
    const active = Boolean(
      attack
      && attack.elapsed >= attack.hitStart
      && attack.elapsed <= attack.hitEnd,
    );
    const state = player.isDodging
      ? 'DODGING'
      : player.blocking
        ? 'BLOCKING'
        : active
          ? 'ACTIVE HIT WINDOW'
          : attack
            ? 'WINDUP'
            : this.attackCooldown > 0 ? 'RECOVERY' : 'IDLE';
    const timing = this.lastAttackTiming;
    const hitWindow = timing
      ? `${this.lastAttackElapsed.toFixed(2)}s · ${timing.hitStart.toFixed(2)}-${timing.hitEnd.toFixed(2)}s`
      : '--';
    const inputMagnitude = Math.hypot(movement.input.x, movement.input.y);
    const requestedDistance = Math.hypot(movement.desiredMovement.x, movement.desiredMovement.z);
    const computedDistance = Math.hypot(movement.computedMovement.x, movement.computedMovement.z);
    const observedSpeed = Math.hypot(
      movement.observedLinearVelocity.x,
      movement.observedLinearVelocity.z,
    );
    const horizontalCollision = movement.collisions.find(({ normal }) => Math.hypot(normal.x, normal.z) > 0.35);
    const diagnostic = !movement.grounded && movement.verticalSpeed < -0.5
      ? 'PLAYER FALLING'
      : inputMagnitude < 0.05
        ? 'INPUT NOT RECEIVED'
        : !this.playing || !movement.movementEnabled
          ? 'INPUT RECEIVED BUT MOVEMENT DISABLED'
          : requestedDistance > 0.001
            && computedDistance < requestedDistance * 0.2
            && horizontalCollision
              ? 'MOVEMENT APPLIED BUT COLLISION BLOCKED'
              : movement.grounded && observedSpeed > 0.1
                ? 'PLAYER GROUNDED AND MOVING'
                : requestedDistance > 0.001 && computedDistance > 0.001 && observedSpeed <= 0.1
                  ? 'MOVEMENT REQUESTED; RAPIER POSITION NOT ADVANCING'
                  : 'INPUT RECEIVED; MOVEMENT PENDING';
    const boss = this.creatures?.creatures.find((creature) => creature.bossId) ?? null;
    const collisionLines = movement.collisions.length
      ? movement.collisions.slice(0, 4).map(({ colliderHandle, label, toi, normal }) =>
        `  #${colliderHandle} ${label} · TOI ${toi.toFixed(3)} · normal (${normal.x.toFixed(2)}, ${normal.y.toFixed(2)}, ${normal.z.toFixed(2)})`)
      : ['  none'];
    const overlapLines = movement.overlaps.length
      ? movement.overlaps.map(({ handle, label, position }) =>
        `  #${handle} ${label} @ (${position.x.toFixed(2)}, ${position.y.toFixed(2)}, ${position.z.toFixed(2)})`)
      : ['  none'];
    const bodyType = movement.bodyType === RAPIER.RigidBodyType.KinematicPositionBased
      ? 'KinematicPositionBased'
      : movement.bodyType === RAPIER.RigidBodyType.KinematicVelocityBased
        ? 'KinematicVelocityBased'
        : movement.bodyType === RAPIER.RigidBodyType.Dynamic ? 'Dynamic' : 'Fixed';
    const cameraObstruction = player.cameraManager.lastObstruction;
    const bossBodyPosition = boss?.body.translation();
    const formatPose = (pose: WeaponBladePose | null): string => pose
      ? `hilt (${pose.hilt.x.toFixed(2)}, ${pose.hilt.y.toFixed(2)}, ${pose.hilt.z.toFixed(2)}) → tip (${pose.tip.x.toFixed(2)}, ${pose.tip.y.toFixed(2)}, ${pose.tip.z.toFixed(2)})`
      : 'unavailable';
    this.combatDebugPanel.textContent = [
      'MOVEMENT / COMBAT DIAGNOSTICS · F8 hide',
      `RESULT: ${diagnostic}`,
      `Location: ${this.world.location} · playing: ${this.playing}`,
      `Player model: (${movement.modelPosition.x.toFixed(2)}, ${movement.modelPosition.y.toFixed(2)}, ${movement.modelPosition.z.toFixed(2)})`,
      `Player body: (${movement.bodyPosition.x.toFixed(2)}, ${movement.bodyPosition.y.toFixed(2)}, ${movement.bodyPosition.z.toFixed(2)})`,
      `Rapier linvel: (${movement.rapierLinearVelocity.x.toFixed(2)}, ${movement.rapierLinearVelocity.y.toFixed(2)}, ${movement.rapierLinearVelocity.z.toFixed(2)})`,
      `Observed body velocity: (${movement.observedLinearVelocity.x.toFixed(2)}, ${movement.observedLinearVelocity.y.toFixed(2)}, ${movement.observedLinearVelocity.z.toFixed(2)})`,
      `Input (x,y): (${movement.input.x.toFixed(2)}, ${movement.input.y.toFixed(2)}) · desired Δ: (${movement.desiredMovement.x.toFixed(3)}, ${movement.desiredMovement.y.toFixed(3)}, ${movement.desiredMovement.z.toFixed(3)})`,
      `Controller Δ: (${movement.computedMovement.x.toFixed(3)}, ${movement.computedMovement.y.toFixed(3)}, ${movement.computedMovement.z.toFixed(3)}) · horizontal requested/applied: ${requestedDistance.toFixed(3)}/${computedDistance.toFixed(3)}m`,
      `Grounded: ${movement.grounded} · falling speed: ${movement.verticalSpeed.toFixed(2)}m/s`,
      `Collider: ${movement.colliderEnabled ? 'enabled' : 'DISABLED'} · body: ${movement.bodyEnabled ? 'enabled' : 'DISABLED'} · ${bodyType} · sleeping: ${movement.bodySleeping}`,
      'Translation locks: none applied (position-based descriptor defaults; no lock calls in player controller)',
      `Movement enabled: ${movement.movementEnabled} · speed multiplier: ${movement.movementMultiplier.toFixed(2)} · movement/animation state requested: ${movement.poseState}`,
      'Control gate: none found · Player.update runs on every gameplay frame; no boss-state movement gate.',
      `Boss: ${boss ? `${boss.bossName} · ${boss.combatState} · phase ${boss.bossPhase}` : 'no active boss'}`,
      `Dragon body position: ${bossBodyPosition ? `(${bossBodyPosition.x.toFixed(2)}, ${bossBodyPosition.y.toFixed(2)}, ${bossBodyPosition.z.toFixed(2)})` : 'n/a'}`,
      `Camera: (${this.camera.position.x.toFixed(2)}, ${this.camera.position.y.toFixed(2)}, ${this.camera.position.z.toFixed(2)}) · mode ${player.cameraManager.mode}`,
      `Camera obstruction: ${cameraObstruction ? `${cameraObstruction.label} (#${cameraObstruction.colliderHandle})` : 'none'}`,
      `Controller collisions (${movement.collisions.length}):`,
      ...collisionLines,
      `Collider overlaps with player capsule (${movement.overlaps.length}):`,
      ...overlapLines,
      '',
      'COMBAT',
      `State: ${state}`,
      `Hit window: ${active ? 'ACTIVE' : 'inactive'} · ${hitWindow}`,
      `Combo stage: ${this.comboWindow > 0 ? this.comboStep + 1 : 0}/3 · ${timing?.heavy ? 'heavy' : 'light'}`,
      `Stamina: ${player.stamina.toFixed(1)}`,
      `Registered hits: ${this.lastRegisteredHitCount}`,
      `Melee weapon/attack: ${this.lastMeleeDebug.weapon} · ${this.lastMeleeDebug.attack}`,
      `Melee active window: ${this.lastMeleeDebug.hitWindow}`,
      `Blade sweep start: ${formatPose(this.lastMeleeDebug.previousPose)}`,
      `Blade sweep end: ${formatPose(this.lastMeleeDebug.currentPose)}`,
      `Melee target: ${this.lastMeleeDebug.target} · collider ${this.lastMeleeDebug.collider}`,
      `Melee filter: ${this.lastMeleeDebug.result}`,
      `Damage: ${this.lastMeleeDebug.damageSubmitted.toFixed(1)} · health ${this.lastMeleeDebug.healthBefore ?? '--'} → ${this.lastMeleeDebug.healthAfter ?? '--'}`,
      `Weapon sweep: ${player.weaponBladePose() ? 'hand_R blade ready' : 'waiting for equipped weapon'}`,
      `Weapon load: requested ${weaponLoad.requestedWeapon} · equipped ${weaponLoad.equippedWeapon ?? 'none'} · socket ${weaponLoad.socketName} (${weaponLoad.socketType})`,
      `Weapon render: ${weapon ? `${weapon.name} · ${weapon.visible ? 'visible' : 'HIDDEN'} · ${weapon.visibleMeshCount}/${weapon.meshCount} meshes · valid geometry ${weapon.hasValidGeometry}` : 'none'}`,
      ...(weapon ? [
        `Weapon hand ${weapon.socketName} @ (${weapon.handPosition.x.toFixed(3)}, ${weapon.handPosition.y.toFixed(3)}, ${weapon.handPosition.z.toFixed(3)})`,
        `Weapon grip @ (${weapon.gripPosition.x.toFixed(3)}, ${weapon.gripPosition.y.toFixed(3)}, ${weapon.gripPosition.z.toFixed(3)}) · hilt @ (${weapon.hiltPosition.x.toFixed(3)}, ${weapon.hiltPosition.y.toFixed(3)}, ${weapon.hiltPosition.z.toFixed(3)}) · tip @ (${weapon.tipPosition.x.toFixed(3)}, ${weapon.tipPosition.y.toFixed(3)}, ${weapon.tipPosition.z.toFixed(3)})`,
        `Weapon bounds @ (${weapon.boundsCenter.x.toFixed(3)}, ${weapon.boundsCenter.y.toFixed(3)}, ${weapon.boundsCenter.z.toFixed(3)}) · size (${weapon.boundsSize.x.toFixed(3)}, ${weapon.boundsSize.y.toFixed(3)}, ${weapon.boundsSize.z.toFixed(3)}) · center gap ${weapon.centerDistance.toFixed(3)}m`,
        `Weapon world scale: (${weapon.worldScale.x.toFixed(3)}, ${weapon.worldScale.y.toFixed(3)}, ${weapon.worldScale.z.toFixed(3)})`,
      ] : []),
    ].join('\n');
  }

  private spawnHitEffect(
    position: THREE.Vector3,
    sequence: number,
    heavy = false,
    blocked = false,
  ): void {
    const count = blocked || heavy ? 14 : 9;
    const color = blocked
      ? 0x9fe8ff
      : heavy
        ? 0xffe0a1
        : sequence === 2 ? 0x9fe8ff : sequence === 1 ? 0xff9d55 : 0xffd66b;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    const material = new THREE.PointsMaterial({
      color,
      size: blocked || heavy ? 0.21 : sequence === 2 ? 0.2 : 0.16,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const points = new THREE.Points(geometry, material);
    points.position.copy(position);
    points.frustumCulled = false;
    this.world.scene.add(points);
    const ringMaterial = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(blocked || heavy ? 0.3 : 0.24, 0.035, 6, 24),
      ringMaterial,
    );
    ring.position.copy(position);
    ring.quaternion.copy(this.camera.quaternion);
    ring.frustumCulled = false;
    this.world.scene.add(ring);
    const velocities = Array.from({ length: count }, (_, index) => {
      const angle = (index / count) * Math.PI * 2;
      const speed = 1.2 + (index % 3) * 0.35;
      return new THREE.Vector3(
        Math.cos(angle) * speed,
        0.6 + (index % 3) * 0.35,
        Math.sin(angle) * speed,
      );
    });
    const duration = blocked || heavy ? 0.42 : 0.32;
    this.hitEffects.push({ points, material, ring, velocities, remaining: duration, duration });
  }

  private updateHitEffects(delta: number): void {
    for (let index = this.hitEffects.length - 1; index >= 0; index--) {
      const effect = this.hitEffects[index];
      effect.remaining = Math.max(0, effect.remaining - delta);
      const progress = 1 - effect.remaining / effect.duration;
      const positions = effect.points.geometry.getAttribute('position');
      for (let particle = 0; particle < effect.velocities.length; particle++) {
        const velocity = effect.velocities[particle];
        velocity.y -= delta * 4.5;
        positions.setXYZ(
          particle,
          positions.getX(particle) + velocity.x * delta,
          positions.getY(particle) + velocity.y * delta,
          positions.getZ(particle) + velocity.z * delta,
        );
      }
      positions.needsUpdate = true;
      effect.material.opacity = 0.95 * (1 - progress);
      effect.ring.scale.setScalar(0.65 + progress * 2.1);
      effect.ring.rotation.z = progress * 1.1;
      effect.ring.material.opacity = 0.9 * (1 - progress);
      if (effect.remaining === 0) {
        this.world.scene.remove(effect.points);
        this.world.scene.remove(effect.ring);
        effect.points.geometry.dispose();
        effect.material.dispose();
        effect.ring.geometry.dispose();
        effect.ring.material.dispose();
        this.hitEffects.splice(index, 1);
      }
    }
  }

  private updatePortalActivation(): void {
    const player = this.player;
    if (!player) return;
    const position = player.model.position;
    const portal = this.world.portals.find(({ position: portalPosition }) =>
      Math.hypot(position.x - portalPosition.x, position.z - portalPosition.z) <= PORTAL_TRIGGER_RADIUS
      && Math.abs(position.y - portalPosition.y) <= PORTAL_VERTICAL_TOLERANCE,
    ) ?? null;
    const entered = portal !== this.activePortal;
    this.activePortal = portal;
    if (!portal) return;

    if (portal.floor !== null && !player.character.tower.unlockedFloors.includes(portal.floor)) {
      if (entered) {
        this.ui.toastMessage(`${portal.label} remains sealed · defeat the previous floor boss first.`);
      }
      return;
    }
    if (this.transitionInProgress) return;

    this.transitionInProgress = true;
    void this.ui.playPortalTransition(() => this.transitionTo(portal.destination))
      .catch((error: unknown) => {
        console.error(`Could not transition through "${portal.label}".`, error);
        this.ui.toastMessage('Portal transition failed · return to the portal and try again.');
      })
      .finally(() => {
        this.transitionInProgress = false;
        this.activePortal = null;
      });
  }

  private interact(): void {
    const player = this.player!;
    const dropIndex = this.lootDrops.findIndex(({ mesh }) => mesh.position.distanceTo(player.model.position) < 2.7);
    if (dropIndex !== -1) {
      const [drop] = this.lootDrops.splice(dropIndex, 1);
      player.character.inventory.push(drop.item);
      this.world.scene.remove(drop.mesh);
      this.disposeLootDrop(drop.mesh);
      this.ui.toastMessage(`${drop.item} added to your pack.`);
      void this.persist();
      return;
    }
    const location = this.world.landmarks.find((landmark) => landmark.position.distanceTo(player.model.position) < 5);
    if (location) {
      if (!player.character.discoveredLocations.includes(location.name)) {
        player.character.discoveredLocations.push(location.name);
        this.ui.toastMessage(`Discovered · ${location.name}`);
        void this.persist();
      } else {
        this.ui.toastMessage(location.name);
      }
      return;
    }
    this.ui.toastMessage('Nothing nearby answers your call.');
  }

  private toggleSpirit(): void {
    const creatures = this.creatures!;
    if (creatures.spiritActive) {
      creatures.dismissSpirit();
      this.ui.toastMessage('The spirit returns to the unseen realm.');
      return;
    }
    if (creatures.summonSpirit(this.player!.model.position)) {
      this.ui.toastMessage('Spirit of the Wolf · summoned for 18 seconds.');
    } else {
      this.ui.toastMessage(`Spirit recovering · ${Math.ceil(creatures.spiritRemainingCooldown)}s`);
    }
  }

  private rewardCreature(creature: Creature): void {
    if (creature.bossId) {
      void this.completeBoss(creature);
      return;
    }
    let item: string;
    let experience: number;
    if (creature.displayName === 'Gloom Stalker') {
      item = 'Gloom shard';
      experience = 42;
    } else if (creature.displayName === 'Hollow Warden') {
      item = 'Warden iron';
      experience = 58;
    } else if (creature.kind === 'deer') {
      item = 'Deer hide';
      experience = 18;
    } else if (creature.kind === 'wolf') {
      item = 'Wolf pelt';
      experience = 30;
    } else {
      item = 'Bear claw';
      experience = 55;
    }
    this.awardBusterKill();
    const mesh = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.24, 0),
      new THREE.MeshStandardMaterial({ color: 0xd5b76d, emissive: 0x594321, emissiveIntensity: 0.8, roughness: 0.45 }),
    );
    mesh.position.copy(creature.model.position).add(new THREE.Vector3(0, 0.3, 0));
    mesh.castShadow = true;

    this.world.scene.add(mesh);
    this.lootDrops.push({ mesh, item });
    this.addExperience(experience);
    this.ui.toastMessage(`${item} dropped · +${experience} XP · press E to collect`);
    void this.persist();
  }

  private async completeBoss(creature: Creature): Promise<void> {
    const player = this.player;
    const character = player?.character;
    if (!character || !creature.bossId || character.tower.defeatedBosses.includes(creature.bossId)) return;
    this.awardBusterKill();
    character.tower.defeatedBosses.push(creature.bossId);
    const defeatedDragon = DRAGON_BOSSES.find(({ id }) => id === creature.bossId);
    if (defeatedDragon && defeatedDragon.floor < DRAGON_BOSSES.length) {
      const nextFloor = defeatedDragon.floor + 1;
      if (!character.tower.unlockedFloors.includes(nextFloor)) character.tower.unlockedFloors.push(nextFloor);
    }
    if (defeatedDragon) {
      const reward = `${defeatedDragon.name} Scale`;
      if (!character.inventory.includes(reward)) character.inventory.push(reward);
    }
    this.addExperience(300);
    const message = defeatedDragon?.floor === DRAGON_BOSSES.length
      ? `${creature.bossName} defeated · the dragon tower is cleared.`
      : `${creature.bossName} defeated · the staircase to Floor ${(defeatedDragon?.floor ?? 0) + 1} is unlocked.`;
    await this.persist();
    if (!this.disposed && this.playing && this.player?.character === character) {
      this.ui.toastMessage(message);
    }
  }

  private addExperience(amount: number): void {
    const character = this.player!.character;
    character.xp += amount;
    let requirement = 100 + (character.level - 1) * 75;
    while (character.xp >= requirement) {
      character.xp -= requirement;
      character.level++;
      character.attributes.health += 12;
      character.attributes.stamina += 8;
      character.attributes.mana += 6;
      character.attributes.strength += 2;
      character.attributes.agility += 1;
      character.attributes.intelligence += 1;
      character.attributes.defense += 1;
      this.player!.health = character.attributes.health;
      this.player!.stamina = character.attributes.stamina;
      this.player!.mana = character.attributes.mana;
      this.ui.toastMessage(`Level ${character.level} reached · attributes increased.`);
      requirement = 100 + (character.level - 1) * 75;
    }
  }

  private handleDeath(): void {
    this.respawnTimer = 3;
    this.player!.health = 0;
    this.ui.toastMessage('You have fallen · returning to the valley in 3 seconds.');
    window.clearTimeout(this.deathTimeout);
    this.deathTimeout = window.setTimeout(() => {
      this.deathTimeout = 0;
      if (!this.playing || !this.player) return;
      this.player.restore(this.world.spawn);
      this.ui.toastMessage('You awaken at the floor entrance.');
    }, 3000);
  }

  private discoverLandmarks(): void {
    const player = this.player!;
    for (const landmark of this.world.landmarks) {
      if (landmark.position.distanceTo(player.model.position) >= 6) continue;
      if (player.character.discoveredLocations.includes(landmark.name)) continue;
      player.character.discoveredLocations.push(landmark.name);
      this.ui.toastMessage(`Discovered · ${landmark.name}`);
      void this.persist();
    }
  }



  private updatePrompt(): void {
    const position = this.player!.model.position;
    const portal = this.world.portals.find(({ position: portalPosition }) => portalPosition.distanceTo(position) < 3);
    if (portal) {
      const locked = portal.floor !== null && !this.player!.character.tower.unlockedFloors.includes(portal.floor);
      this.promptText = locked
        ? `SEALED · defeat the previous floor boss first`
        : `PORTAL · ${portal.label}`;
      return;
    }
    const drop = this.lootDrops.find(({ mesh }) => mesh.position.distanceTo(position) < 2.7);
    if (drop) {
      this.promptText = `E · Collect ${drop.item}`;
      return;
    }
    const landmark = this.world.landmarks.find((place) => place.position.distanceTo(position) < 5);
    this.promptText = landmark ? `E · Explore ${landmark.name}` : '';
  }

  private toggleInventory(): void {
    this.ui.toggleInventory();
    this.input.inventoryPressed = false;
  }

  private async toggleTyrannosaurusTest(): Promise<void> {
    if (this.tyrannosaurusTestRig) {
      this.clearTyrannosaurusTest();
      this.ui.toastMessage('T-Rex test model removed.');
      return;
    }
    const player = this.player;
    const world = this.world;
    if (!player) return;
    try {
      const rig = await loadCreatureAsset(this.assets, TYRANNOSAURUS_TEST_ASSET);
      if (this.player !== player || this.world !== world || !this.playing) {
        rig.dispose();
        return;
      }
      const forward = new THREE.Vector3(-Math.sin(player.cameraManager.yaw), 0, -Math.cos(player.cameraManager.yaw));
      rig.model.position.copy(player.model.position).addScaledVector(forward, 8);
      rig.model.position.y = world.getSurfaceHeight(rig.model.position.x, rig.model.position.z);
      const towardPlayer = player.model.position.clone().sub(rig.model.position).setY(0);
      rig.model.rotation.y = Math.atan2(towardPlayer.x, towardPlayer.z);
      world.scene.add(rig.model);
      this.tyrannosaurusTestRig = rig;
      rig.update(0, 0, false, false, false, false, false);
      this.ui.toastMessage('T-Rex placed ahead · its embedded action is playing; it is noncombat.');
    } catch (error) {
      console.error('Could not load the T-Rex test model.', error);
      this.ui.toastMessage('T-Rex test model could not be loaded.');
    }
  }

  private clearTyrannosaurusTest(): void {
    if (!this.tyrannosaurusTestRig) return;
    this.world?.scene.remove(this.tyrannosaurusTestRig.model);
    this.tyrannosaurusTestRig.dispose();
    this.tyrannosaurusTestRig = null;
  }

  private async equipItem(item: string): Promise<void> {
    const player = this.player;
    if (!player || !player.character.inventory.includes(item)) {
      this.ui.toastMessage('That weapon is not in your pack.');
      return;
    }
    const config = getWeaponAssetConfig(item);
    if (config && !config.compatibleClasses.includes(player.character.characterClass)) {
      this.ui.toastMessage(`${item} is not compatible with this class.`);
      return;
    }
    try {
      const equipped = await player.equipWeapon(item);
      if (!equipped || this.player !== player) return;
      player.character.equipment = [item];
      await this.persist();
      this.ui.toastMessage(`${item} equipped.`);
    } catch (error) {
      console.error(`Could not equip "${item}".`, error);
      this.ui.toastMessage(`${item} could not be equipped · the current weapon remains ready.`);
    }
  }

  private transitionTo(location: GameLocation): void {
    if (!this.player) return;
    this.activePortal = null;
    const character = this.player.character;
    if (location.startsWith('floor')) {
      const floor = Number(location.slice(-1));
      if (!character.tower.unlockedFloors.includes(floor)) {
        this.ui.toastMessage(`Floor ${floor} is locked · defeat the previous floor boss first.`);
        return;
      }
    }
    this.replaceWorld(location);
    character.tower.currentLocation = location;
    this.respawnTimer = 0;
    window.clearTimeout(this.deathTimeout);
    this.deathTimeout = 0;
    this.creatures = new CreatureSystem(
      this.world.scene,
      this.physics,
      this.assets,
      character,
      (x, z) => this.world.getSurfaceHeight(x, z),
      this.world.location,
    );
    this.world.startAmbience();
    this.ui.toastMessage(location === 'hub'
      ? 'The Eternal Sanctuary · safe haven'
      : `Entered ${this.world.location.replace('floor', 'Floor ')}.`);
    void this.persist();
  }

  private replaceWorld(location: GameLocation): void {
    this.clearTyrannosaurusTest();
    this.creatures?.dispose();
    this.creatures = null;
    this.cancelPendingSpell();
    this.arcaneSpells?.dispose();
    this.arcaneSpells = null;
    this.clearLootDrops();
    this.clearHitEffects();
    this.world.scene.remove(this.camera);
    this.world.dispose();
    this.world = new World(this.assets, this.physics, this.graphics, location);
    this.arcaneSpells = new ArcaneSpellSystem(this.world.scene);
    this.world.scene.add(this.camera);
    if (this.player) {
      this.player.teleport(this.world.spawn);
      this.world.scene.add(this.player.model);
    }
    this.physics.updateSceneQueries();
  }

  private setGraphicsQuality(quality: GraphicsQuality): void {
    this.graphics = getGraphicsConfig(quality);
    this.renderer.shadowMap.enabled = this.graphics.shadows;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.graphics.maxPixelRatio));
    this.renderer.setSize(this.canvas.clientWidth, this.canvas.clientHeight, false);
    this.assets.setTextureAnisotropy(
      Math.min(this.graphics.textureAnisotropy, this.renderer.capabilities.getMaxAnisotropy()),
    );
    this.world.setGraphicsConfig(this.graphics);
    this.ui.toastMessage(`Graphics quality · ${quality.toUpperCase()}`);
  }

  private async persist(): Promise<void> {
    if (!this.player) return;
    try {
      await this.saves.save(this.player.character);
    } catch (error) {
      console.error('Could not save RED progress.', error);
      if (!this.disposed) this.ui.toastMessage('Save failed · check browser storage permissions.');
    }
  }

  private disposeActors(): void {
    this.clearEruption();
    this.clearTyrannosaurusTest();
    this.cancelPendingSpell();
    if (this.player) {
      this.world.scene.remove(this.player.model);
      this.player.dispose();
    }
    this.creatures?.dispose();
    this.player = null;
    this.creatures = null;
  }

  private clearLootDrops(): void {
    for (const drop of this.lootDrops) {
      this.world.scene.remove(drop.mesh);
      this.disposeLootDrop(drop.mesh);
    }
    this.lootDrops.length = 0;
  }

  private disposeLootDrop(mesh: THREE.Mesh): void {
    mesh.geometry.dispose();
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const material of materials) material.dispose();
  }

  private disposeMenuPreview(): void {
    this.menuPreviewWeaponSequence++;
    this.menuPreviewCharacterSequence++;
    if (this.menuPreviewWeapon) {
      this.menuPreviewWeapon.root.removeFromParent();
      this.assets.releaseModel(this.menuPreviewWeapon.loaded.scene);
      this.menuPreviewWeapon = null;
    }
    if (this.menuPreview) {
      this.world.scene.remove(this.menuPreview.model);
      if (this.menuPreview.dispose) this.menuPreview.dispose();
      else disposeActorModel(this.menuPreview.model);
    }
    this.menuPreview = null;
  }

  private resize = (): void => {
    const width = Math.max(1, this.canvas.clientWidth);
    const height = Math.max(1, this.canvas.clientHeight);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
    if (!this.playing && this.world) this.positionMenuCamera();
  };

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    window.clearTimeout(this.deathTimeout);
    window.removeEventListener('resize', this.resize);
    if (this.combatDebugPanel) {
      window.removeEventListener('keydown', this.onCombatDebugToggle);
      this.combatDebugPanel.remove();
    }
    this.canvas.removeEventListener('pointerdown', this.onCanvasPointerDown);
    this.canvas.removeEventListener('contextmenu', this.onCanvasContextMenu);
    this.renderer.setAnimationLoop(null);
    this.disposeActors();
    this.disposeMenuPreview();
    this.clearLootDrops();
    this.clearHitEffects();
    this.arcaneSpells?.dispose();
    this.arcaneSpells = null;
    this.world?.scene.remove(this.camera);
    this.world?.dispose();
    this.assets.dispose();
    this.input.dispose();
    this.ui.dispose();
    this.saves.close();
    this.renderer.dispose();
    this.physics?.free();
  }

  private clearHitEffects(): void {
    for (const effect of this.hitEffects) {
      this.world.scene.remove(effect.points);
      this.world.scene.remove(effect.ring);
      effect.points.geometry.dispose();
      effect.material.dispose();
      effect.ring.geometry.dispose();
      effect.ring.material.dispose();
    }
    this.hitEffects.length = 0;
  }

  private cancelPendingSpell(): void {
    if (this.pendingSpell && this.player) {
      this.player.mana = Math.min(this.player.attributes.mana, this.player.mana + 22);
      this.player.cancelSpellCast();
    }
    this.pendingSpell = null;
    this.arcaneSpells?.cancelCharge();
  }
}
