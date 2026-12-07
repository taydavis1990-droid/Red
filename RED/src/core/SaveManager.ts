import type { CharacterClass, CharacterData, Race } from './types';
import { createCharacter, normalizeTowerProgression } from './types';
import {
  getDefaultWeapon,
  getPlayableWeapons,
  isSupportedCharacterClass,
} from '../player/WeaponConfig';

const DATABASE = 'red-forgotten-valley';
const STORE = 'saves';
const SAVE_KEY = 'main';
const SAVE_VERSION = 7;

const RACES: readonly Race[] = ['Human', 'Elf', 'Dwarf'];
const CLASSES: readonly CharacterClass[] = ['knight', 'mage', 'ranger', 'assassin', 'paladin'];

function normalizeRace(value: unknown): Race {
  return RACES.find((race) => race === value) ?? 'Human';
}

interface SaveRecord {
  version: number;
  character: CharacterData;
  savedAt: number;
}

export class SaveManager {
  private database: IDBDatabase | null = null;

  async open(): Promise<void> {
    this.database = await new Promise((resolve, reject) => {
      const request = indexedDB.open(DATABASE, 1);
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains(STORE)) request.result.createObjectStore(STORE);
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error('Could not open local save database.'));
    });
  }

  close(): void {
    this.database?.close();
    this.database = null;
  }

  async load(): Promise<CharacterData | null> {
    const db = this.requireDatabase();
    const saved = await this.request<SaveRecord | undefined>(
      db.transaction(STORE).objectStore(STORE).get(SAVE_KEY),
    );
    if (!saved) return null;
    if (saved.version > SAVE_VERSION || saved.version < 0) {
      throw new Error(`Save version ${saved.version} is not supported by this build.`);
    }
    let record = saved;
    while (record.version < SAVE_VERSION) {
      if (record.version === 0) {
        const defaults = createCharacter('Human', 'Wayfarer');
        record = {
          ...record,
          version: 1,
          character: {
            ...defaults,
            ...record.character,
            attributes: { ...defaults.attributes, ...record.character.attributes },
            inventory: record.character.inventory ?? defaults.inventory,
            equipment: record.character.equipment ?? defaults.equipment,
            discoveredLocations: record.character.discoveredLocations ?? defaults.discoveredLocations,
          },
        };
        continue;
      }
      if (record.version === 1) {
        record = {
          ...record,
          version: 2,
          character: {
            ...record.character,
            tower: normalizeTowerProgression(record.character.tower, 'hub'),
          },
        };
        continue;
      }
      if (record.version === 2) {
        const character = record.character;
        const equipment = [...character.equipment];
        const wornSwordIndex = equipment.indexOf('Worn sword');
        if (character.race === 'Human'
          && character.inventory.includes('Broadsword')
          && (wornSwordIndex !== -1 || equipment.length === 0)) {
          if (wornSwordIndex !== -1) equipment[wornSwordIndex] = 'Broadsword';
          else equipment.push('Broadsword');
        }
        record = {
          ...record,
          version: 3,
          character: { ...character, equipment },
        };
        continue;
      }
      if (record.version === 3) {
        const character = record.character;
        const inventory = [...character.inventory];
        const equipment = [...character.equipment];
        if (character.race === 'Elf') {
          if (!inventory.includes('Crystal Staff')) inventory.push('Crystal Staff');
          const wornSwordIndex = equipment.indexOf('Worn sword');
          if (wornSwordIndex !== -1) equipment[wornSwordIndex] = 'Crystal Staff';
          else if (equipment.length === 0) equipment.push('Crystal Staff');
        }
        record = {
          ...record,
          version: 4,
          character: { ...character, inventory, equipment },
        };
        continue;
      }
      if (record.version === 4) {
        const character = record.character;
        const race = RACES.includes(character.race) ? character.race : 'Human';
        const requestedClass = CLASSES.includes(character.characterClass)
          ? character.characterClass
          : race === 'Elf' ? 'mage' : 'knight';
        const characterClass = isSupportedCharacterClass(requestedClass, race)
          ? requestedClass
          : race === 'Elf' ? 'mage' : 'knight';
        const weaponOptions = getPlayableWeapons(characterClass, race);
        const legacyEquipment = Array.isArray(character.equipment) ? character.equipment : [];
        const equippedWeapon = legacyEquipment.find((item) =>
          weaponOptions.some((weapon) => weapon.displayName === item)
          || (characterClass === 'knight' && item === 'Worn sword'),
        ) ?? getDefaultWeapon(characterClass, race);
        const inventory = Array.isArray(character.inventory) ? [...character.inventory] : [];
        if (characterClass === 'mage' && !inventory.includes('Crystal Staff')) {
          inventory.push('Crystal Staff');
        }
        if (!inventory.includes(equippedWeapon)) inventory.push(equippedWeapon);
        const busterKills = Number.isFinite(character.busterKills)
          ? Math.max(0, Math.min(10, Math.floor(character.busterKills)))
          : 0;
        record = {
          ...record,
          version: 5,
          character: {
            ...character,
            race,
            characterClass,
            inventory,
            equipment: [equippedWeapon],
            busterKills,
            eruptionCharge: 0,
            eruptionCooldownUntil: 0,
          },
        };
        continue;
      }
      if (record.version === 5) {
        record = {
          ...record,
          version: 6,
          character: {
            ...record.character,
            eruptionCharge: Number.isFinite(record.character.eruptionCharge)
              ? Math.max(0, Math.min(100, record.character.eruptionCharge))
              : 0,
            eruptionCooldownUntil: Number.isFinite(record.character.eruptionCooldownUntil)
              ? Math.max(0, record.character.eruptionCooldownUntil)
              : 0,
          },
        };
        continue;
      }
      if (record.version === 6) {
        record = {
          ...record,
          version: 7,
          character: {
            ...record.character,
            race: normalizeRace(record.character.race),
          },
        };
        continue;
      }
      throw new Error(`No migration exists for save version ${record.version}.`);
    }
    let needsSave = record.version !== saved.version;
    const normalizedCharacter = this.normalizeCharacterSelection(record.character);
    if (JSON.stringify(normalizedCharacter) !== JSON.stringify(record.character)) {
      record = { ...record, character: normalizedCharacter };
      needsSave = true;
    }
    const tower = normalizeTowerProgression(record.character.tower, 'hub');
    if (JSON.stringify(tower) !== JSON.stringify(record.character.tower)) {
      record = { ...record, character: { ...record.character, tower } };
      needsSave = true;
    }
    if (needsSave) await this.save(record.character);
    return record.character;
  }

  private normalizeCharacterSelection(character: CharacterData): CharacterData {
    const race = normalizeRace(character.race);
    const requestedClass = CLASSES.includes(character.characterClass)
      ? character.characterClass
      : race === 'Elf' ? 'mage' : 'knight';
    const characterClass = isSupportedCharacterClass(requestedClass, race)
      ? requestedClass
      : race === 'Elf' ? 'mage' : 'knight';
    const weaponOptions = getPlayableWeapons(characterClass, race);
    const priorEquipment = Array.isArray(character.equipment) ? character.equipment : [];
    const equippedWeapon = priorEquipment.find((item) =>
      weaponOptions.some((weapon) => weapon.displayName === item)
      || (characterClass === 'knight' && item === 'Worn sword'),
    ) ?? getDefaultWeapon(characterClass, race);
    const inventory = Array.isArray(character.inventory) ? [...character.inventory] : [];
    if (characterClass === 'mage' && !inventory.includes('Crystal Staff')) inventory.push('Crystal Staff');
    for (const weapon of weaponOptions) {
      if (!inventory.includes(weapon.displayName)) inventory.push(weapon.displayName);
    }
    if (!inventory.includes(equippedWeapon)) inventory.push(equippedWeapon);
    const busterKills = Number.isFinite(character.busterKills)
      ? Math.max(0, Math.min(10, Math.floor(character.busterKills)))
      : 0;
    const eruptionCharge = Number.isFinite(character.eruptionCharge)
      ? Math.max(0, Math.min(100, character.eruptionCharge))
      : 0;
    const eruptionCooldownUntil = Number.isFinite(character.eruptionCooldownUntil)
      ? Math.max(0, Math.min(Date.now() + 60_000, character.eruptionCooldownUntil))
      : 0;
    const equipment = priorEquipment.length === 1 && priorEquipment[0] === equippedWeapon
      ? priorEquipment
      : [equippedWeapon];
    return {
      ...character,
      race,
      characterClass,
      inventory,
      equipment,
      busterKills,
      eruptionCharge,
      eruptionCooldownUntil,
    };
  }

  async save(character: CharacterData): Promise<void> {
    const db = this.requireDatabase();
    const transaction = db.transaction(STORE, 'readwrite');
    transaction.objectStore(STORE).put({ version: SAVE_VERSION, character, savedAt: Date.now() } satisfies SaveRecord, SAVE_KEY);
    await new Promise<void>((resolve, reject) => {
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error ?? new Error('Could not save character.'));
      transaction.onabort = () => reject(transaction.error ?? new Error('Character save was aborted.'));
    });
  }

  private requireDatabase(): IDBDatabase {
    if (!this.database) throw new Error('Save database has not been opened.');
    return this.database;
  }

  private request<T>(request: IDBRequest<T>): Promise<T> {
    return new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error('Could not read local save.'));
    });
  }
}
