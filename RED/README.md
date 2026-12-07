# RED

## Getting started

Requires Node.js and npm.

```sh
npm ci
npm run dev
```

Open the local URL printed by Vite. To create a production build, run:

```sh
npm run build
```

To serve the production build locally, run `npm run preview` after building.

## Mobile controls implementation notes

### Files changed

- `src/ui/UI.ts` — class-aware mobile actions, held-button cleanup, and persisted control settings.
- `src/core/InputManager.ts` — joystick resizing/orientation cleanup while keeping movement in the existing input path.
- `src/game/Game.ts` — exposes existing action cooldown/readiness state to the HUD.
- `src/player/Player.ts` — exposes dodge recovery and equips the Mage's configured staff after its rig loads.
- `src/styles.css` — landscape-first touch layout, safe-area spacing, portrait hint, and responsive fantasy control styling.
- `README.md` — setup and test notes.

### Emulated checks

Tested with Playwright Chromium touch emulation (not physical devices) at:

- 640 × 360 — compact phone landscape
- 844 × 390 — phone landscape
- 932 × 430 — wide phone landscape
- 1024 × 768 — tablet landscape
- 390 × 844 — portrait, then rotated back to landscape without reloading

The emulated checks verified visible controls and non-overlapping touch targets, responsive rotation, simultaneous joystick/action input and joystick recentering, one-tap attack dispatch, held-block release on focus loss, persisted settings, Mage spell casting (mana spent), the Knight ultimate appearing after equipping its required weapon, and hidden touch controls in a desktop mouse viewport.

### Remaining limitations

- Physical touch hardware and real notch/gesture safe-area insets were unavailable. Safe-area CSS is applied, but device-specific inset behavior still needs physical-device verification.
- Ranger, Assassin, and Paladin remain unavailable in character selection because their combat kits are not implemented. Their requested class-specific actions are therefore not exposed.
- Dwarf is a race using the existing Knight combat kit, not a separate class. Axe labels appear when a Dwarf equips an axe; no new combat ability is added.
- Mage currently has one implemented arcane bolt, so there is no spell-selection control. Ranged aiming, bow draw/release, and arrow selection are not implemented.

## Gameplay attachment and companion fixes

### Files changed

- `src/player/WeaponMount.ts` — replaces the generic bounds-centered weapon transform with a grip-origin mount and a real grip-to-tip blade axis.
- `src/player/Player.ts` — resolves the Knight to `hand_R`, Dwarf to `RightHand`, and Mage to `ElfWeaponSocket`; clears and sequences weapon loads, prevents duplicate/replaced models, and rotates the player toward movement.
- `src/game/Game.ts` — passes the player-facing yaw into the companion system.
- `src/creatures/Creature.ts` — adds a dedicated companion-follow target, distance-based walk/run/catch-up movement, and an explicit sane teleport fallback.
- `src/creatures/CreatureSystem.ts` — calculates a right-side, slightly behind-player follow offset in world space and supplies it to the tamed wolf.

### Root causes fixed

The sword was being mounted with a generic world-oriented transform and was not cleared consistently at the beginning of re-equips. This could leave stale or duplicate weapon roots while the procedural and imported Knight rigs swapped asynchronously. The mount also used a fixed grip offset instead of placing the modeled grip directly at the selected animated socket.

The companion was following the player's exact collider position and separating/catch-up logic was split across an unconditional translation and the normal creature AI update. This could place the wolf in the player's center, fight the physics controller, or look inconsistent during movement. The companion now receives one player-facing world-space follow target beside and behind the player, moves with delta-frame-scaled speed, rotates toward that target, and only uses a distant rescue teleport at an extreme separation.

### Local verification

`npm run build` passes. Browser verification was performed with Playwright Chromium touch emulation at 844×390 and 640×360. Evidence captures were taken for standing, walking, and the equipped Buster Sword; the Knight showed no runtime weapon socket errors after the socket correction. Knight movement and companion state updates were exercised, and the companion remained separate while following. Mage staff casting was retested after the attachment change.

Additional browser checks verified:

- the Knight action buttons dispatch attack, dodge, and held block cleanup;
- Buster Sword and axe equipment update the mobile action cluster;
- Buster Sword remains equipped after a browser reload and Continue;
- Dwarf Axe labels and the Buster ERUPTION control appear correctly;
- Mage casting spends 22 mana with no runtime weapon or staff errors;
- sustained player movement allows the wolf to catch up and return to following/exploring beside the player;
- no companion or sword runtime errors occurred in the final verification run.

Physical touch hardware and a real mobile GPU/browser were not available. Uneven-terrain and obstacle-clipping behavior may need a final physical-device pass. No commit, push, or deployment was made for this fix.

## Knight weapon grip, movement, and portal transitions

### Root causes and implementation

The Knight GLB has an animated `hand_R` bone in the `clavicle_R` → `upperarm_R` → `forearm_R` → `hand_R` hierarchy, but no dedicated weapon socket. The earlier mount treated the weapon as a bounds-centered model with a generic axis. That did not use the imported hand's orientation or the modeled palm location; the Broadsword's grip is at the maximum-Z end, while the Buster Sword's length axis is diagonal in its source geometry.

`src/player/WeaponMount.ts` now measures each weapon along its configured source axis, derives its grip-to-tip vector from mesh geometry, and exposes a shared placement helper. The helper resolves the palm center from vertices weighted to the actual hand bone and expresses the placement in that bone's local space. `src/player/Player.ts` mounts the weapon to the loaded animated bone and recalculates placement when the procedural rig is replaced by the imported rig. `src/player/WeaponConfig.ts` contains the per-weapon grip end, axis, offset, and scale settings. Mage staff placement continues through its existing `ElfWeaponSocket` path. The browser animation preview uses the same helper as gameplay.

Movement is run-on-input: the Knight and Mage stand still with no keyboard or joystick input, and run in the requested camera-relative direction while input is held. WASD and arrow keys share the same smoothed movement path, the joystick releases to a zero vector, and no setting re-enables automatic forward movement. Opening a game panel, death/respawn, or a floor transition pauses normal movement.

Portals now activate when the player enters the existing world-space trigger volume; interaction remains available for other objects. A per-entry guard prevents repeated activation, locked floors retain their boss requirement and explain why they are sealed, and the existing short transition fade is used before changing floors. The physical staircase progression code was not changed.

### Files changed

- `src/player/WeaponMount.ts` — geometry-derived grip axis and shared hand/palm placement.
- `src/player/Player.ts` — applies the grip placement to the current animated rig, uses run-on-input locomotion, and stages replacement weapon models before clearing the previous mount.
- `src/player/WeaponConfig.ts` — correct Broadsword grip end and Buster Sword diagonal axis, plus per-weapon grip data.
- `src/animation-preview.ts` — uses the gameplay grip helper for the imported Knight and Broadsword.
- `src/game/Game.ts` — run-on-input movement gating and automatic portal entry/locking.
- `src/ui/UI.ts` — mobile input and portal transition overlay.
- `src/styles.css` — portal fade styling.
- `docs/evidence/knight-weapon-*.png` — front, side, and rear browser captures.
- `README.md` — implementation and verification notes.

### Verification

- `npm run build` passes. Vite reports the existing large-chunk warning; there is no separate `test` script in `package.json`.
- Chromium browser captures of the actual imported Knight GLB with the gameplay Broadsword were taken at 1600 × 900 in front, side, and rear views. These show the weapon attached at the right hand in the preview using the same placement helper as gameplay:

  ![Knight holding the Broadsword, front view](docs/evidence/knight-weapon-front.png)
  ![Knight holding the Broadsword, side view](docs/evidence/knight-weapon-side.png)
  ![Knight holding the Broadsword, rear view](docs/evidence/knight-weapon-rear.png)

- Headless Chromium gameplay checks at 960 × 540 and 1280 × 720 confirmed zero input produces `Idle` and keyboard or joystick input produces `Run`. Releasing input returns the character to deceleration and then `Idle`.
- Touch emulation at 844 × 390 confirmed joystick steering and attack/button multitouch; releasing the joystick returned movement input to `(0, 0)`.
- Runtime controls dispatched block, dodge, light attack, and heavy attack. Runtime equipment checks mounted both the Buster Sword and Amber Crescent Axe to `hand_R`; the Mage Crystal Staff remained available and spell casting consumed the expected 22 mana.
- Portal integration was exercised in the running browser by placing the player at the actual portal coordinates through a temporary test-only browser hook and calling the game's entry-volume handler. The locked Ashen Sanctuary displayed its boss-lock explanation without transitioning; entering the unlocked Floor 1 portal showed the fade, transitioned to Floor 1 once, and settled with no active transition.
- No browser page errors were reported during these checks.

### Remaining limitations

- Browser rendering used headless Chromium with SwiftShader, not a physical phone or a hardware-accelerated browser. The portal integration check exercised the real trigger and transition code at the portal coordinates, but did not physically walk the full route from spawn into the trigger; software-rendered gameplay advanced too slowly for that route test.
- The angle screenshots show the imported Knight in its bind pose. Gameplay movement and combat inputs were exercised, but a screenshot sequence of the sword through every individual idle, run, attack, block, and dodge animation was not captured.
- The physical staircase was left unchanged and was not independently traversed in this final verification.

## Eastern Dragon melee damage

The original browser trace reached the Knight's weapon sweep, but the sweep missed all dragon hit volumes. The Eastern Dragon's movement collider does not cover its animated body, so melee targets are now represented by capsules following the loaded rig's spine, neck, head, and tail bones. F8 diagnostics report the equipped weapon, active window, blade sweep, candidate target/collider, filtering result, and submitted damage/health delta.

The live transform trace also found the sword blade pose detached from the Knight after a player relocation: the hand was near `(2.42, 1.03, -15.03)`, while the blade was near `(-1.84, -5.64, 0.02)`. The grip calculation evaluated skinned hand vertices after generic world-matrix updates, which did not refresh the `SkinnedMesh` attached-bind inverse matrix. The resulting palm center was in a mismatched coordinate space and could place the weapon outside the hand. `src/player/WeaponMount.ts` now updates each skinned mesh's world matrix before skinning its vertices, keeping grip placement and the weapon sweep in the same current transform space.

### Files changed

- `src/creatures/Creature.ts` — animated Eastern Dragon body hit capsules.
- `src/game/Game.ts` — continuous blade-sweep checks, boss body-region filtering, and F8 melee diagnostics.
- `src/player/WeaponMount.ts` — refreshes the skinned mesh bind transform before resolving the palm center.
- `README.md` — root cause, implementation, and verification notes.

### Verification and limitations

- `npm run build` passes. Vite reports its existing large-chunk warning; `package.json` has no separate test script.
- Headless Chromium with SwiftShader loaded the real Floor 1 Eastern Dragon encounter. Before the grip-transform correction, F8 reported that the swept blade did not intersect any dragon target volume. A health decrease observed in that run was companion damage, not a verified Knight hit.
- After the correction, the browser trace placed the Buster Sword hilt about 0.02 m from the animated hand and kept its mount at a small hand-local offset. The attack diagnostic remained at “Waiting for active hit window,” however, and dragon health stayed at 480; successful Knight damage is not confirmed. Buster Sword hit registration, axe, side/rear approaches, repeated swings, and Mage spell damage therefore remain unverified for this change.
- No gameplay screenshots are included as successful-hit evidence because none yet demonstrate a confirmed Knight hit. Physical-device testing was not performed.
- The development-only browser test hook was removed. No deployment was made.

## Dwarf locomotion and Elf casting

The shipped Dwarf GLB has only `walk` and `run` clips. Both animate `Hips.position` with root travel, while gameplay movement is already driven by the physics controller; the animation root was therefore moving independently and lifting/shifting the rendered rig. The Dwarf now strips those root translation tracks, uses the imported walk clip for normal movement and run for sprinting, and retains the existing 1.4 m model/collider alignment. Its axe remains attached to the animated `RightHand`.

The Elf GLB has no authored animation clips; its existing `ElfMageRig` pose system drives casting. Casting now has an anticipation phase, stronger spine/chest rotation and arm extension that reaches its release pose at the end of the existing 0.58 s cast (when the projectile launches), then a short recovery. The motion stays in the skeleton rather than translating the physics root, preserving grounded feet and staff attachment.

### Files changed

- `src/actors/CharacterAssetConfig.ts` — configures Dwarf in-place root motion and its locomotion clips.
- `src/actors/GLTFCharacterRig.ts` — allows Dwarf walk/run clips to follow normal movement/sprint states without changing other characters.
- `src/actors/ElfMageRig.ts` — strengthens the existing cast anticipation, release, and recovery pose.
- `README.md` — records causes, changes, and remaining asset limitations.

### Verification and limitations

- The GLB metadata was inspected directly: Dwarf contains `walk` and `run` only, with animated `Hips.position`; Elf contains no authored clips.
- `npm run build` passes. No dedicated test script exists. Per request, no extensive browser automation or screenshots were run.
- The Dwarf asset has no idle or attack clip. Idle remains its imported bind pose; a true axe attack animation cannot be connected without an existing attack clip, which this task forbids inventing or replacing.

## Dwarf camera framing

The shipped Dwarf GLB reports a 1.4 m height; its mesh bottom is at the model origin, and `GLTFCharacterRig` already normalizes that bound to the same 1.4 m height as the Dwarf physics capsule. No extra vertical root offset was needed, and the collider was left unchanged. The framing issue came from using the general third-person camera elevation for the shorter Dwarf and a generic 1.4 m menu-preview target.

The gameplay camera now derives the Dwarf look target and elevation from its configured model height while keeping Human and Elf camera values unchanged. The Dwarf selection preview uses a Dwarf-height target on both mobile and desktop. The Dwarf remains at ground height in both cases.

### Files changed

- `src/player/CameraManager.ts` — supports a character-specific third-person camera elevation.
- `src/player/Player.ts` — derives Dwarf eye/target/elevation values from the configured 1.4 m model height.
- `src/game/Game.ts` — frames the imported Dwarf selection preview around its actual height.
- `README.md` — documents the bounds check and camera adjustment.

### Verification

- Confirmed the Dwarf GLB metadata and mesh bounds: 1.4 m height with the mesh bottom at the model origin; configured model and collider heights are both 1.4 m.
- `npm run build` passes. No screenshots or extensive browser automation were run, as requested; full-body framing in live gameplay and character selection remains to be confirmed visually.
