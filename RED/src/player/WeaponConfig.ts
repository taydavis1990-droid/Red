import crystalStaffPath from '../../crystal-staff.glb?url';
import type { CharacterClass, Race } from '../core/types';

export type WeaponCategory = 'greatsword' | 'sword' | 'dagger' | 'staff' | 'axe';
export type WeaponLengthAxis = 'x' | 'y' | 'z';
export type WeaponGripEnd = 'min-x' | 'max-x' | 'min-y' | 'max-y' | 'min-z' | 'max-z' | 'min' | 'max';
export type WeaponRarity = 'Common' | 'Rare' | 'Epic' | 'Legendary';

export interface WeaponAttachmentConfig {
  socketName: 'WeaponSocket' | 'ElfWeaponSocket' | 'hand_R';
  gripEnd: WeaponGripEnd;
  lengthAxis: WeaponLengthAxis;
  lengthDirection?: readonly [number, number, number];
  headDirection?: readonly [number, number, number];
  /** Source-model distance from the grip end to the center of the palm. */
  gripOffset: number;
  targetHeight: number;
  firstPersonScale: number;
}

export interface WeaponAssetConfig {
  id: string;
  displayName: string;
  path: string;
  meshNamePrefix?: string;
  previewImage?: string;
  category: WeaponCategory;
  compatibleClasses: readonly CharacterClass[];
  description: string;
  rarity: WeaponRarity;
  handedness: 'one-handed' | 'two-handed';
  twoHandGripSupported: boolean;
  damageMultiplier: number;
  attackSpeed: number;
  reach: number;
  animationStyle: 'sword' | 'greatsword' | 'dagger' | 'staff';
  attachment: WeaponAttachmentConfig;
  specialAbility?: 'eruption';
}

export interface CharacterClassConfig {
  id: CharacterClass;
  name: string;
  subtitle: string;
  heritage: Race;
  description: string;
  available: boolean;
  unavailableReason?: string;
}

export const CHARACTER_CLASSES: readonly CharacterClassConfig[] = [
  {
    id: 'knight',
    name: 'Knight / Warrior',
    subtitle: 'STEEL · STRENGTH',
    heritage: 'Human',
    description: 'Armored front-line combatant; the existing Knight rig supports sword combos, blocks, and dodges.',
    available: true,
  },
  {
    id: 'mage',
    name: 'Elf Mage',
    subtitle: 'ARCANE · FOCUS',
    heritage: 'Elf',
    description: 'The existing Elf Mage can channel the Crystal Staff and its implemented arcane bolt.',
    available: true,
  },
  {
    id: 'ranger',
    name: 'Archer / Ranger',
    subtitle: 'BOW · PRECISION',
    heritage: 'Human',
    description: 'A bow asset exists, but ranged combat, a compatible rig, and arrow behavior are not integrated.',
    available: false,
    unavailableReason: 'Ranged combat and a compatible character rig are not implemented.',
  },
  {
    id: 'assassin',
    name: 'Assassin',
    subtitle: 'DAGGERS · AGILITY',
    heritage: 'Human',
    description: 'A dagger model exists, but the game has no verified fast dual-dagger combat style or assassin rig.',
    available: false,
    unavailableReason: 'Assassin-specific animations and dual-weapon combat are not implemented.',
  },
  {
    id: 'paladin',
    name: 'Paladin',
    subtitle: 'OATH · DEFENSE',
    heritage: 'Human',
    description: 'One-handed sword combat exists, but a shield attachment and paladin character presentation do not.',
    available: false,
    unavailableReason: 'A working shield attachment and paladin-compatible character rig are not integrated.',
  },
];

const CC0_DARK_FANTASY_SWORDS: readonly WeaponAssetConfig[] = [
  {
    id: 'chaos-katana', displayName: 'Chaos Katana', category: 'sword',
    path: 'assets/weapons/dark-fantasy/chaos-katana.glb',
    compatibleClasses: ['knight'],
    description: 'A curved shadow-forged blade from the CC0 Dark Fantasy Boss Weapons pack.',
    rarity: 'Epic', handedness: 'one-handed', twoHandGripSupported: false,
    damageMultiplier: 1.12, attackSpeed: 1.05, reach: 1.12, animationStyle: 'sword',
    attachment: { socketName: 'hand_R', lengthAxis: 'x', gripEnd: 'max-x', targetHeight: 1.08, gripOffset: 0.16, firstPersonScale: 0.92 },
  },
  {
    id: 'corrupted-greatsword', displayName: 'Corrupted Greatsword', category: 'greatsword',
    path: 'assets/weapons/dark-fantasy/corrupted-greatsword.glb',
    compatibleClasses: ['knight'],
    description: 'A broad, dark greatsword. Uses the shared Knight sword animation set.',
    rarity: 'Epic', handedness: 'two-handed', twoHandGripSupported: true,
    damageMultiplier: 1.2, attackSpeed: 0.84, reach: 1.24, animationStyle: 'greatsword',
    attachment: { socketName: 'hand_R', lengthAxis: 'y', lengthDirection: [0, -1, 1], gripEnd: 'min', targetHeight: 1.55, gripOffset: 0.19, firstPersonScale: 0.7 },
  },
  {
    id: 'cracked-exile-blade', displayName: 'Cracked Exile Blade', category: 'sword',
    path: 'assets/weapons/dark-fantasy/cracked-exile-blade.glb',
    compatibleClasses: ['knight'],
    description: 'A weathered, long-bladed exile sword from the CC0 weapon pack.',
    rarity: 'Rare', handedness: 'one-handed', twoHandGripSupported: false,
    damageMultiplier: 1.14, attackSpeed: 0.96, reach: 1.16, animationStyle: 'sword',
    attachment: { socketName: 'hand_R', lengthAxis: 'y', gripEnd: 'max-y', targetHeight: 1.24, gripOffset: 0.16, firstPersonScale: 0.88 },
  },
  {
    id: 'crimson-shadow-greatsword', displayName: 'Crimson Shadow Greatsword', category: 'greatsword',
    path: 'assets/weapons/dark-fantasy/crimson-shadow-greatsword.glb',
    compatibleClasses: ['knight'],
    description: 'A red-inlaid greatsword with a striking dark silhouette.',
    rarity: 'Epic', handedness: 'two-handed', twoHandGripSupported: true,
    damageMultiplier: 1.22, attackSpeed: 0.82, reach: 1.27, animationStyle: 'greatsword',
    attachment: { socketName: 'hand_R', lengthAxis: 'y', lengthDirection: [0, -1, 1], gripEnd: 'min', targetHeight: 1.58, gripOffset: 0.19, firstPersonScale: 0.68 },
  },
  {
    id: 'cursed-claymore', displayName: 'Cursed Claymore', category: 'greatsword',
    path: 'assets/weapons/dark-fantasy/cursed-claymore.glb',
    compatibleClasses: ['knight'],
    description: 'A broad, rune-marked claymore with luminous red details in its source material.',
    rarity: 'Epic', handedness: 'two-handed', twoHandGripSupported: true,
    damageMultiplier: 1.24, attackSpeed: 0.8, reach: 1.26, animationStyle: 'greatsword',
    attachment: { socketName: 'hand_R', lengthAxis: 'y', gripEnd: 'min-y', targetHeight: 1.52, gripOffset: 0.19, firstPersonScale: 0.7 },
  },
  {
    id: 'death-goddess-blade', displayName: 'Death Goddess Blade', category: 'sword',
    path: 'assets/weapons/dark-fantasy/death-goddess-blade.glb',
    compatibleClasses: ['knight'],
    description: 'A long, distinctive fantasy blade with a decorated hilt.',
    rarity: 'Epic', handedness: 'one-handed', twoHandGripSupported: false,
    damageMultiplier: 1.18, attackSpeed: 0.92, reach: 1.2, animationStyle: 'sword',
    attachment: { socketName: 'hand_R', lengthAxis: 'z', gripEnd: 'max-z', targetHeight: 1.42, gripOffset: 0.17, firstPersonScale: 0.8 },
  },
  {
    id: 'exile-sword', displayName: 'Exile Sword', category: 'sword',
    path: 'assets/weapons/dark-fantasy/exile-sword.glb',
    compatibleClasses: ['knight'],
    description: 'A restrained, dark-steel sword from the CC0 weapon pack.',
    rarity: 'Rare', handedness: 'one-handed', twoHandGripSupported: false,
    damageMultiplier: 1.12, attackSpeed: 0.98, reach: 1.12, animationStyle: 'sword',
    attachment: { socketName: 'hand_R', lengthAxis: 'y', gripEnd: 'max-y', targetHeight: 1.08, gripOffset: 0.16, firstPersonScale: 0.92 },
  },
  {
    id: 'moonlight-greatsword', displayName: 'Moonlight Greatsword', category: 'greatsword',
    path: 'assets/weapons/dark-fantasy/moonlight-greatsword.glb',
    compatibleClasses: ['knight'],
    description: 'A bright, ornate greatsword with blue accents in its source materials.',
    rarity: 'Legendary', handedness: 'two-handed', twoHandGripSupported: true,
    damageMultiplier: 1.25, attackSpeed: 0.82, reach: 1.28, animationStyle: 'greatsword',
    attachment: { socketName: 'hand_R', lengthAxis: 'y', lengthDirection: [1, -1, 0], gripEnd: 'min', targetHeight: 1.6, gripOffset: 0.2, firstPersonScale: 0.68 },
  },
  {
    id: 'rusted-estoc', displayName: 'Rusted Estoc', category: 'sword',
    path: 'assets/weapons/dark-fantasy/rusted-estoc.glb',
    compatibleClasses: ['knight'],
    description: 'A narrow thrusting sword with a weathered metal finish.',
    rarity: 'Rare', handedness: 'one-handed', twoHandGripSupported: false,
    damageMultiplier: 1.1, attackSpeed: 1.02, reach: 1.18, animationStyle: 'sword',
    attachment: { socketName: 'hand_R', lengthAxis: 'x', gripEnd: 'min-x', targetHeight: 1.08, gripOffset: 0.16, firstPersonScale: 0.9 },
  },
  {
    id: 'tomb-lord-sword', displayName: 'Tomb Lord Sword', category: 'sword',
    path: 'assets/weapons/dark-fantasy/tomb-lord-sword.glb',
    compatibleClasses: ['knight'],
    description: 'A long, weathered sword with a skeletal pommel and dark steel.',
    rarity: 'Epic', handedness: 'one-handed', twoHandGripSupported: false,
    damageMultiplier: 1.16, attackSpeed: 0.92, reach: 1.22, animationStyle: 'sword',
    attachment: { socketName: 'hand_R', lengthAxis: 'y', gripEnd: 'max-y', targetHeight: 1.52, gripOffset: 0.17, firstPersonScale: 0.78 },
  },
  {
    id: 'void-shadow-greatsword', displayName: 'Void Shadow Greatsword', category: 'greatsword',
    path: 'assets/weapons/dark-fantasy/void-shadow-greatsword.glb',
    compatibleClasses: ['knight'],
    description: 'A black greatsword with vivid blue void detailing in its source materials.',
    rarity: 'Legendary', handedness: 'two-handed', twoHandGripSupported: true,
    damageMultiplier: 1.26, attackSpeed: 0.8, reach: 1.3, animationStyle: 'greatsword',
    attachment: { socketName: 'hand_R', lengthAxis: 'y', lengthDirection: [0, -1, 1], gripEnd: 'min', targetHeight: 1.58, gripOffset: 0.2, firstPersonScale: 0.68 },
  },
];

const ANIME_WEAPONS: readonly WeaponAssetConfig[] = [
  {
    id: 'radiant-feather-greatsword', displayName: 'Radiant Feather Greatsword',
    path: 'assets/weapons/anime/anime-greatsword-kit.glb', meshNamePrefix: 'WG',
    category: 'greatsword', compatibleClasses: ['knight'],
    description: 'A winged anime greatsword from the CC0 Anime Greatsword Kit.',
    rarity: 'Epic', handedness: 'two-handed', twoHandGripSupported: true,
    damageMultiplier: 1.2, attackSpeed: 0.84, reach: 1.25, animationStyle: 'greatsword',
    attachment: { socketName: 'hand_R', lengthAxis: 'y', gripEnd: 'min-y', targetHeight: 1.65, gripOffset: 0.19, firstPersonScale: 0.68 },
  },
  {
    id: 'mech-hub-greatsword', displayName: 'Mech Hub Greatsword',
    path: 'assets/weapons/anime/anime-greatsword-kit.glb', meshNamePrefix: 'GC',
    category: 'greatsword', compatibleClasses: ['knight'],
    description: 'A mechanical anime greatsword from the CC0 Anime Greatsword Kit.',
    rarity: 'Epic', handedness: 'two-handed', twoHandGripSupported: true,
    damageMultiplier: 1.22, attackSpeed: 0.82, reach: 1.25, animationStyle: 'greatsword',
    attachment: { socketName: 'hand_R', lengthAxis: 'y', gripEnd: 'min-y', targetHeight: 1.65, gripOffset: 0.19, firstPersonScale: 0.68 },
  },
  {
    id: 'crimson-cleaver-greatsword', displayName: 'Crimson Cleaver Greatsword',
    path: 'assets/weapons/anime/anime-greatsword-kit.glb', meshNamePrefix: 'BR',
    category: 'greatsword', compatibleClasses: ['knight'],
    description: 'A crimson anime greatsword from the CC0 Anime Greatsword Kit.',
    rarity: 'Epic', handedness: 'two-handed', twoHandGripSupported: true,
    damageMultiplier: 1.24, attackSpeed: 0.8, reach: 1.27, animationStyle: 'greatsword',
    attachment: { socketName: 'hand_R', lengthAxis: 'y', gripEnd: 'min-y', targetHeight: 1.65, gripOffset: 0.19, firstPersonScale: 0.68 },
  },
  {
    id: 'crystal-leaf-greatsword', displayName: 'Crystal Leaf Greatsword',
    path: 'assets/weapons/anime/anime-greatsword-kit.glb', meshNamePrefix: 'WB',
    category: 'greatsword', compatibleClasses: ['knight'],
    description: 'A crystal-inlaid anime greatsword from the CC0 Anime Greatsword Kit.',
    rarity: 'Legendary', handedness: 'two-handed', twoHandGripSupported: true,
    damageMultiplier: 1.25, attackSpeed: 0.82, reach: 1.26, animationStyle: 'greatsword',
    attachment: { socketName: 'hand_R', lengthAxis: 'y', gripEnd: 'min-y', targetHeight: 1.65, gripOffset: 0.19, firstPersonScale: 0.68 },
  },
  {
    id: 'amber-crescent-axe', displayName: 'Amber Crescent Axe',
    path: 'assets/weapons/anime/anime-axe-kit.glb', meshNamePrefix: 'AXE',
    category: 'axe', compatibleClasses: ['knight'],
    description: 'A crescent-bladed anime axe from the CC0 Anime Axe Kit.',
    rarity: 'Epic', handedness: 'two-handed', twoHandGripSupported: true,
    damageMultiplier: 1.2, attackSpeed: 0.86, reach: 1.2, animationStyle: 'greatsword',
    attachment: { socketName: 'hand_R', lengthAxis: 'y', gripEnd: 'min-y', headDirection: [-1, 0, 0], targetHeight: 1.58, gripOffset: 0.3, firstPersonScale: 0.7 },
  },
  {
    id: 'halo-wing-axe', displayName: 'Halo Wing Axe',
    path: 'assets/weapons/anime/anime-axe-kit.glb', meshNamePrefix: 'AXH',
    category: 'axe', compatibleClasses: ['knight'],
    description: 'A winged anime axe from the CC0 Anime Axe Kit.',
    rarity: 'Epic', handedness: 'two-handed', twoHandGripSupported: true,
    damageMultiplier: 1.22, attackSpeed: 0.84, reach: 1.22, animationStyle: 'greatsword',
    attachment: { socketName: 'hand_R', lengthAxis: 'y', gripEnd: 'min-y', headDirection: [-1, 0, 0], targetHeight: 1.58, gripOffset: 0.19, firstPersonScale: 0.7 },
  },
  {
    id: 'machine-hub-axe', displayName: 'Machine Hub Axe',
    path: 'assets/weapons/anime/anime-axe-kit.glb', meshNamePrefix: 'AXM',
    category: 'axe', compatibleClasses: ['knight'],
    description: 'A mechanical anime axe from the CC0 Anime Axe Kit.',
    rarity: 'Epic', handedness: 'two-handed', twoHandGripSupported: true,
    damageMultiplier: 1.24, attackSpeed: 0.82, reach: 1.22, animationStyle: 'greatsword',
    attachment: { socketName: 'hand_R', lengthAxis: 'y', gripEnd: 'min-y', headDirection: [1, 0, 0], targetHeight: 1.58, gripOffset: 0.19, firstPersonScale: 0.7 },
  },
  {
    id: 'dusk-serrated-axe', displayName: 'Dusk Serrated Axe',
    path: 'assets/weapons/anime/anime-axe-kit.glb', meshNamePrefix: 'AXD',
    category: 'axe', compatibleClasses: ['knight'],
    description: 'A serrated anime axe from the CC0 Anime Axe Kit.',
    rarity: 'Legendary', handedness: 'two-handed', twoHandGripSupported: true,
    damageMultiplier: 1.26, attackSpeed: 0.8, reach: 1.24, animationStyle: 'greatsword',
    attachment: { socketName: 'hand_R', lengthAxis: 'y', gripEnd: 'min-y', headDirection: [1, 0, 0], targetHeight: 1.58, gripOffset: 0.19, firstPersonScale: 0.7 },
  },
];

export const EQUIPPABLE_WEAPONS: Readonly<Record<string, WeaponAssetConfig>> = {
  Broadsword: {
    id: 'broadsword',
    displayName: 'Broadsword',
    path: 'assets/weapons/medieval-pack-1/broadsword.glb',
    previewImage: 'assets/weapons/thumbnails/broadsword.png',
    category: 'sword',
    compatibleClasses: ['knight'],
    description: 'A balanced steel blade suited to the Knight sword set.',
    rarity: 'Common',
    handedness: 'one-handed',
    twoHandGripSupported: false,
    damageMultiplier: 1.15,
    attackSpeed: 1,
    reach: 1.05,
    animationStyle: 'sword',
    attachment: {
      socketName: 'hand_R',
      targetHeight: 0.85,
      gripEnd: 'max-z',
      lengthAxis: 'z',
      gripOffset: 0.152,
      firstPersonScale: 1,
    },
  },
  'Ornate Sword': {
    id: 'ornate-sword',
    displayName: 'Ornate Sword',
    path: 'assets/weapons/medieval-pack-1/ornate-sword.glb',
    previewImage: 'assets/weapons/thumbnails/ornate-sword.png',
    category: 'sword',
    compatibleClasses: ['knight'],
    description: 'An engraved one-handed blade using the existing sword attack set.',
    rarity: 'Rare',
    handedness: 'one-handed',
    twoHandGripSupported: false,
    damageMultiplier: 1.28,
    attackSpeed: 0.92,
    reach: 1.12,
    animationStyle: 'sword',
    attachment: {
      socketName: 'hand_R',
      targetHeight: 1.05,
      gripEnd: 'max-z',
      lengthAxis: 'z',
      gripOffset: 0.168,
      firstPersonScale: 1,
    },
  },
  Dagger: {
    id: 'dagger',
    displayName: 'Dagger',
    path: 'assets/weapons/medieval-pack-1/dagger.glb',
    previewImage: 'assets/weapons/thumbnails/dagger.png',
    category: 'dagger',
    compatibleClasses: ['knight'],
    description: 'A short blade. The shared Knight sword animations are used; no dual-dagger style is claimed.',
    rarity: 'Common',
    handedness: 'one-handed',
    twoHandGripSupported: false,
    damageMultiplier: 0.9,
    attackSpeed: 1,
    reach: 0.72,
    animationStyle: 'dagger',
    attachment: {
      socketName: 'hand_R',
      targetHeight: 0.68,
      gripEnd: 'min-z',
      lengthAxis: 'z',
      gripOffset: 0.109,
      firstPersonScale: 1,
    },
  },
  'Crystal Staff': {
    id: 'crystal-staff',
    displayName: 'Crystal Staff',
    path: crystalStaffPath,
    previewImage: 'assets/weapons/thumbnails/crystal-staff.png',
    category: 'staff',
    compatibleClasses: ['mage'],
    description: 'The Elf Mage focus; enables the implemented arcane bolt.',
    rarity: 'Rare',
    handedness: 'one-handed',
    twoHandGripSupported: false,
    damageMultiplier: 1.1,
    attackSpeed: 1,
    reach: 1.18,
    animationStyle: 'staff',
    attachment: {
      socketName: 'ElfWeaponSocket',
      targetHeight: 1.18,
      gripEnd: 'min-y',
      lengthAxis: 'y',
      gripOffset: 0,
      firstPersonScale: 0.45,
    },
  },
  'Absolute Shadow Sword': {
    id: 'absolute-shadow-sword',
    displayName: 'Absolute Shadow Sword',
    path: 'assets/weapons/dark-fantasy/absolute-shadow-sword.glb',
    previewImage: 'assets/weapons/thumbnails/absolute-shadow-sword.png',
    category: 'sword',
    compatibleClasses: ['knight'],
    description: 'A slender one-handed sword from the CC0 Dark Fantasy Boss Weapons pack.',
    rarity: 'Epic',
    handedness: 'one-handed',
    twoHandGripSupported: false,
    damageMultiplier: 1.08,
    attackSpeed: 0.96,
    reach: 1.1,
    animationStyle: 'sword',
    attachment: {
      socketName: 'hand_R',
      targetHeight: 1.12,
      gripEnd: 'min-z',
      lengthAxis: 'z',
      gripOffset: 0.18,
      firstPersonScale: 0.92,
    },
  },
  'Buster Sword': {
    id: 'buster-sword',
    displayName: 'Buster Sword',
    path: 'assets/weapons/dark-fantasy/colossal-rusted-greatsword.glb',
    previewImage: 'assets/weapons/thumbnails/buster-colossal-rusted.png',
    category: 'greatsword',
    compatibleClasses: ['knight'],
    description: 'Colossal Rusted Greatsword, scaled as the Knight signature Buster Sword. Uses the existing sword clips.',
    rarity: 'Legendary',
    handedness: 'two-handed',
    twoHandGripSupported: true,
    damageMultiplier: 1,
    attackSpeed: 0.8,
    reach: 1.3,
    animationStyle: 'greatsword',
    attachment: {
      socketName: 'hand_R',
      targetHeight: 1.1,
      gripEnd: 'min',
      lengthAxis: 'z',
      lengthDirection: [0, -1, 1],
      gripOffset: 0.22,
      firstPersonScale: 0.58,
    },
    specialAbility: 'eruption',
  },
  ...Object.fromEntries(CC0_DARK_FANTASY_SWORDS.map((weapon) => [weapon.displayName, weapon])),
  ...Object.fromEntries(ANIME_WEAPONS.map((weapon) => [weapon.displayName, weapon])),
};

export const WEAPON_BY_ID: Readonly<Record<string, WeaponAssetConfig>> = Object.fromEntries(
  Object.values(EQUIPPABLE_WEAPONS).map((weapon) => [weapon.id, weapon]),
);

export function getWeaponAssetConfig(item: string): WeaponAssetConfig | null {
  return Object.prototype.hasOwnProperty.call(EQUIPPABLE_WEAPONS, item)
    ? EQUIPPABLE_WEAPONS[item]
    : null;
}

export function getPlayableWeapons(characterClass: CharacterClass, race: Race): WeaponAssetConfig[] {
  const classConfig = CHARACTER_CLASSES.find((candidate) => candidate.id === characterClass);
  if (!classConfig?.available) return [];
  if (characterClass === 'mage' && race !== 'Elf') return [];
  return Object.values(EQUIPPABLE_WEAPONS)
    .filter((weapon) => weapon.compatibleClasses.includes(characterClass));
}

export function isSupportedCharacterClass(characterClass: CharacterClass, race: Race): boolean {
  const classConfig = CHARACTER_CLASSES.find((candidate) => candidate.id === characterClass);
  return Boolean(classConfig?.available && (characterClass !== 'mage' || race === 'Elf'));
}

export function getDefaultWeapon(characterClass: CharacterClass, race: Race): string {
  if (characterClass === 'mage' && race === 'Elf') return 'Crystal Staff';
  if (characterClass === 'knight') return race === 'Human' ? 'Broadsword' : 'Worn sword';
  return '';
}

export function getWeaponDamageMultiplier(
  equipment: readonly string[],
  busterKills = 0,
): number {
  const equippedWeapon = equipment
    .map(getWeaponAssetConfig)
    .find((weapon) => weapon !== null);
  if (!equippedWeapon) return 1;
  const busterStacks = equippedWeapon.specialAbility === 'eruption'
    ? Math.max(0, Math.min(10, Math.floor(busterKills)))
    : 0;
  return equippedWeapon.damageMultiplier * (1 + busterStacks * 0.05);
}

export function getWeaponAttackSpeed(equipment: readonly string[]): number {
  const equippedWeapon = equipment.map(getWeaponAssetConfig).find((weapon) => weapon !== null);
  return equippedWeapon?.attackSpeed ?? 1;
}

export function getWeaponReachMultiplier(equipment: readonly string[]): number {
  const equippedWeapon = equipment.map(getWeaponAssetConfig).find((weapon) => weapon !== null);
  return equippedWeapon?.reach ?? 1;
}

export function getBusterDamageBonusPercent(kills: number): number {
  return Math.max(0, Math.min(10, Math.floor(kills))) * 5;
}
