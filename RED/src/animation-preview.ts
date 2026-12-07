import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { retargetClip } from 'three/addons/utils/SkeletonUtils.js';
import { PATCH_ANIMATED_KNIGHT } from './actors/CharacterAssetConfig';
import { EQUIPPABLE_WEAPONS } from './player/WeaponConfig';
import {
  attachWeaponMount,
  createWeaponMount,
  getWeaponGripPlacement,
} from './player/WeaponMount';
import './animation-preview.css';

type ViewName = 'front' | 'side' | 'back';

interface SourceClip {
  clip: THREE.AnimationClip;
  rootMotion: string;
  sourceTrackCount: number;
  inferredFps: string;
}

type SkeletalObject = THREE.Object3D & { skeleton: THREE.Skeleton };

interface AnimationSource {
  name: string;
  root: THREE.Object3D;
  rig: SkeletalObject;
  clips: SourceClip[];
  gltf?: GLTF;
  sourceBoneNames: Set<string>;
  kind: 'GLB' | 'FBX';
}

const canvas = document.querySelector<HTMLCanvasElement>('#animation-canvas');
const status = document.querySelector<HTMLElement>('#preview-status');
const sourceInput = document.querySelector<HTMLInputElement>('#animation-source');
const clipSelect = document.querySelector<HTMLSelectElement>('#clip-select');
const playButton = document.querySelector<HTMLButtonElement>('#play-pause');
const speedControl = document.querySelector<HTMLInputElement>('#speed-control');
const speedValue = document.querySelector<HTMLOutputElement>('#speed-value');
const skeletonToggle = document.querySelector<HTMLInputElement>('#skeleton-toggle');
const weaponToggle = document.querySelector<HTMLInputElement>('#weapon-toggle');
const report = document.querySelector<HTMLDListElement>('#animation-report');
const details = document.querySelector<HTMLPreElement>('#animation-details');
const caption = document.querySelector<HTMLElement>('#view-caption');

if (!canvas || !status || !sourceInput || !clipSelect || !playButton || !speedControl
  || !speedValue || !skeletonToggle || !weaponToggle || !report || !details || !caption) {
  throw new Error('Animation preview page is missing required elements.');
}

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x202426);
scene.fog = new THREE.Fog(0x202426, 20, 56);
const environmentGenerator = new THREE.PMREMGenerator(renderer);
const environment = environmentGenerator.fromScene(new RoomEnvironment(), 0.04);
scene.environment = environment.texture;
scene.environmentIntensity = 0.75;
environmentGenerator.dispose();

const camera = new THREE.PerspectiveCamera(38, 1, 0.05, 120);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.07;
controls.minDistance = 1;
controls.maxDistance = 20;

scene.add(new THREE.HemisphereLight(0xdce7ed, 0x4c4338, 1.7));
const keyLight = new THREE.DirectionalLight(0xffedcf, 3.4);
keyLight.position.set(-5, 9, 6);
keyLight.castShadow = true;
keyLight.shadow.mapSize.set(2048, 2048);
keyLight.shadow.camera.left = -5;
keyLight.shadow.camera.right = 5;
keyLight.shadow.camera.top = 7;
keyLight.shadow.camera.bottom = -2;
keyLight.shadow.camera.near = 0.1;
keyLight.shadow.camera.far = 25;
keyLight.shadow.normalBias = 0.025;
scene.add(keyLight);
const fillLight = new THREE.DirectionalLight(0xd6e3ec, 1.5);
fillLight.position.set(5, 5, 4);
scene.add(fillLight);
const rimLight = new THREE.DirectionalLight(0xb9cbd6, 2.2);
rimLight.position.set(3, 6, -7);
scene.add(rimLight);

const ground = new THREE.Mesh(
  new THREE.CircleGeometry(5, 64),
  new THREE.MeshStandardMaterial({ color: 0x4c504d, roughness: 0.92, metalness: 0.02 }),
);
ground.rotation.x = -Math.PI / 2;
ground.position.y = -0.015;
ground.receiveShadow = true;
scene.add(ground);

const knightRoot = new THREE.Group();
knightRoot.name = 'Knight animation preview';
scene.add(knightRoot);

let targetGltf: GLTF | null = null;
let targetMesh: THREE.SkinnedMesh | null = null;
let weaponRoot: THREE.Group | null = null;
let mixer: THREE.AnimationMixer | null = null;
let activeAction: THREE.AnimationAction | null = null;
let skeletonHelper: THREE.SkeletonHelper | null = null;
let animationSource: AnimationSource | null = null;
let animationPaused = true;
let loadSequence = 0;
const modelHeight = PATCH_ANIMATED_KNIGHT.targetHeight;

function setStatus(message: string, state: 'loading' | 'ready' | 'error'): void {
  status!.textContent = message;
  status!.dataset.state = state;
}

function addReportRow(label: string, value: string): void {
  const term = document.createElement('dt');
  term.textContent = label;
  const description = document.createElement('dd');
  description.textContent = value;
  report!.append(term, description);
}

function textureSize(texture: THREE.Texture): string {
  const image = texture.image as { width?: number; height?: number } | undefined;
  return image?.width && image.height ? `${image.width} × ${image.height}` : 'size unavailable';
}

function disposeObject(root: THREE.Object3D): void {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();
  root.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    geometries.add(object.geometry);
    for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
      materials.add(material);
      for (const value of Object.values(material)) {
        if (value instanceof THREE.Texture) textures.add(value);
      }
    }
  });
  geometries.forEach((geometry) => geometry.dispose());
  textures.forEach((texture) => texture.dispose());
  materials.forEach((material) => material.dispose());
}

function disposeSource(): void {
  if (!animationSource) return;
  animationSource.gltf ? disposeObject(animationSource.gltf.scene) : disposeObject(animationSource.root);
  animationSource = null;
}

function findWeightedMesh(root: THREE.Object3D): THREE.SkinnedMesh | undefined {
  let mesh: THREE.SkinnedMesh | undefined;
  root.traverse((object) => {
    if (!mesh && object instanceof THREE.SkinnedMesh && object.skeleton.bones.length > 0) mesh = object;
  });
  return mesh;
}

function prepareClip(clip: THREE.AnimationClip, boneNames: Set<string>): THREE.AnimationClip {
  const tracks = clip.tracks.filter((track) => boneNames.has(track.name.split('.')[0]));
  if (!tracks.length) throw new Error(`Animation "${clip.name}" has no tracks targeting source rig bones.`);
  return new THREE.AnimationClip(clip.name, clip.duration, tracks.map((track) => track.clone()), clip.blendMode);
}

function translationRange(track: THREE.KeyframeTrack): number {
  const values = track.values;
  let maximum = 0;
  const itemSize = track.getValueSize();
  for (let axis = 0; axis < Math.min(itemSize, 3); axis++) {
    let minimum = Number.POSITIVE_INFINITY;
    let maximumAxis = Number.NEGATIVE_INFINITY;
    for (let index = axis; index < values.length; index += itemSize) {
      minimum = Math.min(minimum, values[index]);
      maximumAxis = Math.max(maximumAxis, values[index]);
    }
    maximum = Math.max(maximum, maximumAxis - minimum);
  }
  return maximum;
}

function describeRootMotion(clip: THREE.AnimationClip): string {
  const tracks = clip.tracks.filter((track) => /\.(position)$/.test(track.name)
    && /(root|armature|hips|pelvis)/i.test(track.name));
  if (!tracks.length) return 'No root/hip position track';
  const largestRange = Math.max(...tracks.map(translationRange));
  return largestRange > 0.02
    ? `Translation track present (max axis range ${largestRange.toFixed(3)} source units)`
    : 'Root/hip position track is effectively stationary';
}

function inferFrameRate(clip: THREE.AnimationClip): string {
  let maximumKeyIntervals = 0;
  for (const track of clip.tracks) maximumKeyIntervals = Math.max(maximumKeyIntervals, track.times.length - 1);
  if (clip.duration <= 0 || maximumKeyIntervals <= 0) return 'Unavailable';
  return `~${Math.round(maximumKeyIntervals / clip.duration)} fps inferred from keys`;
}

function getSourceClips(
  clips: THREE.AnimationClip[],
  boneNames: Set<string>,
): SourceClip[] {
  return clips.map((clip) => {
    const prepared = prepareClip(clip, boneNames);
    return {
      clip: prepared,
      rootMotion: describeRootMotion(clip),
      sourceTrackCount: clip.tracks.length,
      inferredFps: inferFrameRate(clip),
    };
  });
}

function disposeSkeletonHelper(): void {
  if (!skeletonHelper) return;
  scene.remove(skeletonHelper);
  skeletonHelper.geometry.dispose();
  const material = skeletonHelper.material;
  if (Array.isArray(material)) material.forEach((entry) => entry.dispose());
  else material.dispose();
  skeletonHelper = null;
}

function resetTargetAnimation(): void {
  activeAction?.stop();
  mixer?.stopAllAction();
  if (mixer && targetGltf) mixer.uncacheRoot(targetGltf.scene);
  mixer = null;
  activeAction = null;
}

function retargetNames(sourceBoneNames: Set<string>): Record<string, string> {
  const normalized = new Map([...sourceBoneNames].map((name) => [name.toLowerCase().replace(/[^a-z0-9]/g, ''), name]));
  const aliases: Record<string, string[]> = {
    pelvis: ['pelvis'],
    spine1: ['spine_01', 'spine1'],
    spine2: ['spine_02', 'spine2'],
    chest: ['spine_03', 'chest'],
    neck: ['neck_01', 'neck'],
    head: ['head'],
    clavicle_R: ['clavicle_r'],
    upperarm_R: ['upperarm_r'],
    forearm_R: ['lowerarm_r', 'forearm_r'],
    hand_R: ['hand_r'],
    clavicle_L: ['clavicle_l'],
    upperarm_L: ['upperarm_l'],
    forearm_L: ['lowerarm_l', 'forearm_l'],
    hand_L: ['hand_l'],
    thigh_R: ['thigh_r'],
    shin_R: ['calf_r', 'shin_r'],
    foot_R: ['foot_r'],
    toe_R: ['ball_r', 'toe_r'],
    thigh_L: ['thigh_l'],
    shin_L: ['calf_l', 'shin_l'],
    foot_L: ['foot_l'],
    toe_L: ['ball_l', 'toe_l'],
  };
  const result: Record<string, string> = {};
  for (const [targetName, candidates] of Object.entries(aliases)) {
    const sourceName = candidates
      .map((candidate) => normalized.get(candidate.toLowerCase().replace(/[^a-z0-9]/g, '')))
      .find((candidate) => candidate !== undefined);
    if (sourceName) result[targetName] = sourceName;
  }
  return result;
}

function mapRetargetedTrack(track: THREE.KeyframeTrack): THREE.KeyframeTrack {
  const match = track.name.match(/^\.bones\[([^\]]+)\]\.(position|quaternion|scale)$/);
  if (!match) throw new Error(`Unexpected retargeted track path "${track.name}".`);
  const result = track.clone();
  result.name = `${match[1]}.${match[2]}`;
  return result;
}

function makePreviewClip(sourceClip: THREE.AnimationClip): { clip: THREE.AnimationClip; suppressed: boolean } {
  if (!targetMesh || !animationSource) throw new Error('The Knight or animation source is not ready.');
  animationSource.rig.skeleton.pose();
  animationSource.rig.updateMatrixWorld(true);
  targetMesh.skeleton.pose();
  targetMesh.updateMatrixWorld(true);
  const names = retargetNames(animationSource.sourceBoneNames);
  const required = ['pelvis', 'spine1', 'spine2', 'chest', 'head', 'upperarm_R', 'forearm_R', 'hand_R', 'thigh_L', 'thigh_R'];
  const missing = required.filter((name) => !names[name]);
  if (missing.length) {
    throw new Error(`Source rig cannot map required Knight bones: ${missing.join(', ')}.`);
  }
  const retargeted = retargetClip(targetMesh, animationSource.rig, sourceClip, {
    names,
    hip: 'pelvis',
  });
  let suppressed = false;
  const safeTracks = retargeted.tracks
    .map(mapRetargetedTrack)
    .filter((track) => {
      if (track.name !== 'pelvis.position' || translationRange(track) <= modelHeight * 0.35) return true;
      suppressed = true;
      return false;
    });
  return {
    clip: new THREE.AnimationClip(sourceClip.name, retargeted.duration, safeTracks, retargeted.blendMode),
    suppressed,
  };
}

function setPlaybackButton(paused: boolean): void {
  animationPaused = paused;
  playButton!.textContent = paused ? 'Play clip' : 'Pause clip';
  if (activeAction) activeAction.paused = paused;
}

function playSelectedClip(): void {
  if (!animationSource || !mixer || !targetGltf) return;
  const selected = animationSource.clips[Number(clipSelect!.value)];
  if (!selected) return;
  try {
    const { clip, suppressed } = makePreviewClip(selected.clip);
    activeAction?.fadeOut(0.12);
    const action = mixer.clipAction(clip);
    action.reset();
    const loops = /idle|walk|run|sprint|jog|loop|cycle|aim|block/i.test(clip.name);
    action.setLoop(loops ? THREE.LoopRepeat : THREE.LoopOnce, loops ? Infinity : 1);
    action.clampWhenFinished = !loops;
    action.timeScale = Number(speedControl!.value);
    action.fadeIn(0.12).play();
    activeAction = action;
    setPlaybackButton(false);
    const suppressionNote = suppressed ? ' · large pelvis translation suppressed for safe preview framing' : '';
    setStatus(
      `${animationSource.name} · ${clip.name} · ${clip.duration.toFixed(2)} s${suppressionNote}`,
      'ready',
    );
    updateReport(selected);
  } catch (error) {
    console.error(`Could not retarget ${selected.clip.name} from ${animationSource.name}.`, error);
    setStatus(`Retarget failed: ${error instanceof Error ? error.message : String(error)}`, 'error');
  }
}

function updateReport(selected?: SourceClip): void {
  report!.replaceChildren();
  const source = animationSource;
  if (!source) return;
  const triangles = { count: 0 };
  const materials = new Set<THREE.Material>();
  const textures = new Map<string, string>();
  let skinnedMeshes = 0;
  let weightedVertices = 0;
  const sourceBoneCount = source.rig.skeleton.bones.length;
  let sourceMeshCount = 0;
  source.root.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    sourceMeshCount++;
    triangles.count += Math.floor(
      (object.geometry.index?.count ?? object.geometry.getAttribute('position')?.count ?? 0) / 3,
    );
    if (object instanceof THREE.SkinnedMesh) {
      skinnedMeshes++;
      const weights = object.geometry.getAttribute('skinWeight');
      if (weights) weightedVertices += weights.count;
    }
    for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
      materials.add(material);
      if (!(material instanceof THREE.MeshStandardMaterial)) continue;
      for (const [slot, texture] of [
        ['base color', material.map],
        ['normal', material.normalMap],
        ['roughness', material.roughnessMap],
        ['metalness', material.metalnessMap],
        ['ambient occlusion', material.aoMap],
        ['emissive', material.emissiveMap],
      ] as const) {
        if (texture) textures.set(`${material.name || material.type} / ${slot}`, textureSize(texture));
      }
    }
  });
  const map = retargetNames(source.sourceBoneNames);
  const originalClip = selected?.clip;
  const rootMotion = selected?.rootMotion ?? 'Select a clip to inspect';
  const fps = selected?.inferredFps ?? 'Select a clip to inspect';
  addReportRow('Knight target', `${targetMesh?.skeleton.bones.length ?? 0} bones · weighted`);
  addReportRow('Source file', source.name);
  addReportRow('Source rig', `${sourceBoneCount} bones · ${source.kind}`);
  addReportRow('Source weighted meshes', source.kind === 'FBX' && skinnedMeshes === 0
    ? 'No model mesh / weights (animation-only)'
    : `${skinnedMeshes} skinned · ${weightedVertices.toLocaleString()} weighted vertices`);
  addReportRow('Source geometry', triangles.count ? `${triangles.count.toLocaleString()} triangles` : 'No visible source geometry');
  addReportRow('Mapped Knight bones', `${Object.keys(map).length} / ${targetMesh?.skeleton.bones.length ?? 0}`);
  addReportRow('Selected clip', originalClip ? `${originalClip.name} · ${originalClip.duration.toFixed(3)} s` : 'None');
  addReportRow('Estimated frame rate', fps);
  addReportRow('Root motion', rootMotion);
  addReportRow('Source materials / maps', `${materials.size} materials / ${textures.size} texture slots`);
  addReportRow('Weapon attachment', 'Gameplay Broadsword asset mounted to hand_R');

  const clipLines = source.clips.map(({ clip, rootMotion: motion, sourceTrackCount, inferredFps }) =>
    `- ${clip.name} | ${clip.duration.toFixed(3)} s | ${sourceTrackCount} source tracks | ${inferredFps} | ${motion}`);
  const boneLines = [...source.sourceBoneNames].sort().map((name) => `- ${name}`);
  const textureLines = [...textures].map(([slot, size]) => `- ${slot}: ${size}`);
  details!.textContent = [
    `Source file: ${source.name}`,
    `Format: ${source.kind}`,
    `Source bones: ${sourceBoneCount}`,
    `Source clip count: ${source.clips.length}`,
    '',
    'Mapped source → Knight bones:',
    ...Object.entries(map).map(([targetName, sourceName]) => `- ${sourceName} → ${targetName}`),
    '',
    'Source skeleton bones:',
    ...(boneLines.length ? boneLines : ['- (none)']),
    '',
    'Materials and texture slots:',
    ...(textureLines.length ? textureLines : ['- No material textures reported']),
    '',
    `Root-motion detection uses root/armature/hips/pelvis position tracks; values are source units.`,
    'Frame rates are inferred from key counts; they are not declared metadata.',
    '',
    'Available source clips (not code-generated):',
    ...(clipLines.length ? clipLines : ['- (none)']),
    '',
    'Every preview clip is retargeted onto the existing Knight. If retargeted pelvis translation exceeds 35% of Knight height, that track is suppressed for stable preview framing; this is reported in the status and is not an integration-ready root-motion solution.',
  ].join('\n');
}

function setCamera(view: ViewName): void {
  const centerY = modelHeight * 0.52;
  const distance = Math.max(3.2, modelHeight * 2.35);
  controls.target.set(0, centerY, 0);
  const positions: Record<ViewName, THREE.Vector3> = {
    front: new THREE.Vector3(0, centerY + modelHeight * 0.12, distance),
    side: new THREE.Vector3(distance, centerY + modelHeight * 0.12, 0),
    back: new THREE.Vector3(0, centerY + modelHeight * 0.12, -distance),
  };
  camera.position.copy(positions[view]);
  camera.near = Math.max(0.02, distance / 1000);
  camera.far = 50;
  camera.updateProjectionMatrix();
  controls.update();
  caption!.textContent = `${view.toUpperCase()} VIEW`;
  document.querySelectorAll<HTMLButtonElement>('[data-view]').forEach((button) => {
    button.setAttribute('aria-pressed', String(button.dataset.view === view));
  });
}

function createWeaponRoot(loaded: GLTF, rig: THREE.Object3D, hand: THREE.Bone): THREE.Group {
  const config = EQUIPPABLE_WEAPONS.Broadsword;
  const mount = createWeaponMount(loaded.scene, config.attachment);
  const placement = getWeaponGripPlacement(rig, hand, config.attachment);
  mount.root.quaternion.setFromUnitVectors(mount.gripToTip, placement.direction);
  mount.root.position.copy(placement.position);
  attachWeaponMount(mount, hand);
  return mount.root;
}

async function loadKnight(): Promise<void> {
  setStatus('Loading the existing Knight and equipped Broadsword…', 'loading');
  const assetUrl = new URL(PATCH_ANIMATED_KNIGHT.path, document.baseURI).href;
  const weaponUrl = new URL(EQUIPPABLE_WEAPONS.Broadsword.path, document.baseURI).href;
  const [gltf, weapon] = await Promise.all([
    new GLTFLoader().loadAsync(assetUrl),
    new GLTFLoader().loadAsync(weaponUrl),
  ]);
  const mesh = findWeightedMesh(gltf.scene);
  const hand = gltf.scene.getObjectByName(PATCH_ANIMATED_KNIGHT.weaponSocketName ?? 'hand_R');
  if (!mesh || !(hand instanceof THREE.Bone)) {
    disposeObject(gltf.scene);
    disposeObject(weapon.scene);
    throw new Error('Existing Knight must contain a weighted SkinnedMesh and its configured hand_R bone.');
  }
  const bounds = new THREE.Box3().setFromObject(gltf.scene);
  const size = bounds.getSize(new THREE.Vector3());
  if (!Number.isFinite(size.y) || size.y <= 0) {
    disposeObject(gltf.scene);
    disposeObject(weapon.scene);
    throw new Error('Existing Knight model has invalid bounds.');
  }
  const scale = modelHeight / size.y;
  knightRoot.scale.setScalar(scale);
  knightRoot.position.set(
    -bounds.getCenter(new THREE.Vector3()).x * scale,
    -bounds.min.y * scale,
    -bounds.getCenter(new THREE.Vector3()).z * scale,
  );
  gltf.scene.traverse((object) => {
    if (object instanceof THREE.Mesh) {
      object.castShadow = true;
      object.receiveShadow = true;
    }
  });
  knightRoot.add(gltf.scene);
  weaponRoot = createWeaponRoot(weapon, gltf.scene, hand);
  weaponRoot.visible = weaponToggle!.checked;
  targetGltf = gltf;
  targetMesh = mesh;
  mixer = new THREE.AnimationMixer(gltf.scene);
  disposeSkeletonHelper();
  skeletonHelper = new THREE.SkeletonHelper(gltf.scene);
  skeletonHelper.visible = false;
  skeletonHelper.renderOrder = 10;
  skeletonHelper.material = new THREE.LineBasicMaterial({ color: 0x9edbc1, depthTest: false, toneMapped: false });
  scene.add(skeletonHelper);
  skeletonToggle!.disabled = false;
  weaponToggle!.disabled = false;
  sourceInput!.disabled = false;
  updateReport();
  setCamera('front');
  setStatus('Existing Knight loaded · original model and gameplay clips unchanged.', 'ready');
}

function makeFbxSource(fileName: string, arrayBuffer: ArrayBuffer): AnimationSource {
  const root = new FBXLoader().parse(arrayBuffer, '');
  const bones: THREE.Bone[] = [];
  root.traverse((object) => {
    if (object instanceof THREE.Bone) bones.push(object);
  });
  if (bones.length < 12 || !root.animations.length) {
    disposeObject(root);
    throw new Error('FBX must contain an animated skeletal hierarchy with at least 12 bones.');
  }
  const wrapper = Object.assign(new THREE.Group(), { skeleton: new THREE.Skeleton(bones) });
  wrapper.name = 'FBX animation source hierarchy';
  wrapper.add(root);
  wrapper.updateMatrixWorld(true);
  const sourceBoneNames = new Set(bones.map((bone) => bone.name));
  return {
    name: fileName,
    root: wrapper,
    rig: wrapper,
    clips: getSourceClips(root.animations, sourceBoneNames),
    sourceBoneNames,
    kind: 'FBX',
  };
}

async function makeGltfSource(fileName: string, arrayBuffer: ArrayBuffer): Promise<AnimationSource> {
  const gltf = await new Promise<GLTF>((resolve, reject) => {
    new GLTFLoader().parse(arrayBuffer, '', resolve, reject);
  });
  const mesh = findWeightedMesh(gltf.scene);
  if (!mesh || !gltf.animations.length) {
    disposeObject(gltf.scene);
    throw new Error('GLB must contain a weighted SkinnedMesh and at least one animation clip.');
  }
  const sourceBoneNames = new Set(mesh.skeleton.bones.map((bone) => bone.name));
  return {
    name: fileName,
    root: gltf.scene,
    rig: mesh,
    clips: getSourceClips(gltf.animations, sourceBoneNames),
    gltf,
    sourceBoneNames,
    kind: 'GLB',
  };
}

async function loadAnimationSource(file: File): Promise<void> {
  const sequence = ++loadSequence;
  setStatus(`Reading local animation source ${file.name}…`, 'loading');
  try {
    const arrayBuffer = await file.arrayBuffer();
    const source = file.name.toLowerCase().endsWith('.fbx')
      ? makeFbxSource(file.name, arrayBuffer)
      : file.name.toLowerCase().endsWith('.glb')
        ? await makeGltfSource(file.name, arrayBuffer)
        : null;
    if (!source) throw new Error('Choose a binary .glb or .fbx file.');
    if (sequence !== loadSequence) {
      source.gltf ? disposeObject(source.gltf.scene) : disposeObject(source.root);
      return;
    }
    disposeSource();
    resetTargetAnimation();
    animationSource = source;
    clipSelect!.replaceChildren();
    source.clips.forEach(({ clip }, index) => {
      const option = document.createElement('option');
      option.value = String(index);
      option.textContent = `${clip.name} · ${clip.duration.toFixed(2)} s`;
      clipSelect!.append(option);
    });
    clipSelect!.disabled = source.clips.length === 0;
    playButton!.disabled = source.clips.length === 0;
    speedControl!.disabled = source.clips.length === 0;
    if (source.clips.length) {
      const preferredIndex = source.clips.findIndex(({ clip }) => /idle/i.test(clip.name));
      clipSelect!.value = String(preferredIndex >= 0 ? preferredIndex : 0);
    }
    updateReport(source.clips[Number(clipSelect!.value)]);
    setStatus(
      `${source.name} loaded · ${source.clips.length} source clips · local preview only; not integrated.`,
      'ready',
    );
    if (source.clips.length) playSelectedClip();
  } catch (error) {
    if (sequence !== loadSequence) return;
    console.error(`Animation preview failed for ${file.name}.`, error);
    setStatus(`Could not load ${file.name}: ${error instanceof Error ? error.message : String(error)}`, 'error');
  }
}

sourceInput.addEventListener('change', () => {
  const file = sourceInput!.files?.[0];
  sourceInput!.value = '';
  if (file) void loadAnimationSource(file);
});
clipSelect.addEventListener('change', playSelectedClip);
playButton.addEventListener('click', () => {
  if (!activeAction) {
    playSelectedClip();
    return;
  }
  setPlaybackButton(!animationPaused);
});
speedControl.addEventListener('input', () => {
  const speed = Number(speedControl!.value);
  speedValue!.textContent = `${speed.toFixed(2)}×`;
  if (activeAction) activeAction.timeScale = speed;
});
skeletonToggle.addEventListener('change', () => {
  if (skeletonHelper) skeletonHelper.visible = skeletonToggle!.checked;
});
weaponToggle.addEventListener('change', () => {
  if (weaponRoot) weaponRoot.visible = weaponToggle!.checked;
});
document.querySelectorAll<HTMLButtonElement>('[data-view]').forEach((button) => {
  button.addEventListener('click', () => {
    const view = button.dataset.view;
    if (view === 'front' || view === 'side' || view === 'back') setCamera(view);
  });
});

function resize(): void {
  const width = Math.max(1, canvas!.clientWidth);
  const height = Math.max(1, canvas!.clientHeight);
  renderer.setSize(width, height, false);
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
}

const clock = new THREE.Clock();
renderer.setAnimationLoop(() => {
  const delta = Math.min(clock.getDelta(), 0.05);
  mixer?.update(delta);
  controls.update();
  renderer.render(scene, camera);
});
window.addEventListener('resize', resize);
window.addEventListener('beforeunload', () => {
  loadSequence++;
  resetTargetAnimation();
  disposeSource();
  disposeSkeletonHelper();
  if (targetGltf) disposeObject(targetGltf.scene);
  controls.dispose();
  renderer.dispose();
});

resize();
void loadKnight().catch((error: unknown) => {
  console.error('Existing Knight could not be loaded for animation preview.', error);
  setStatus(`Could not load the Knight preview: ${error instanceof Error ? error.message : String(error)}`, 'error');
});
