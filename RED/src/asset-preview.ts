import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import elfModelPath from '../elf-rigged.glb?url';
import { PATCH_ANIMATED_KNIGHT } from './actors/CharacterAssetConfig';
import { DIREWOLF_COMPANION_ASSET, DRAGON_BOSSES } from './creatures/CreatureAssetConfig';
import './asset-preview.css';

interface GalleryAsset {
  id: string;
  label: string;
  category: 'Character foundation' | 'Creature' | 'Local preview';
  path: string;
  url?: string;
  fileSizeBytes?: number;
  targetHeight: number;
  source: string;
  creator: string;
  license: string;
  attachment: string;
  notes: string;
}

const assets: GalleryAsset[] = [
  {
    id: 'human-knight',
    label: 'Human / Knight foundation',
    category: 'Character foundation',
    path: PATCH_ANIMATED_KNIGHT.path,
    targetHeight: PATCH_ANIMATED_KNIGHT.targetHeight,
    source: 'https://github.com/patch-gg/anymove',
    creator: 'Patch',
    license: 'CC0-1.0',
    attachment: 'Weapon mounts to the existing hand_R skeleton bone; no dedicated socket node.',
    notes: 'Current playable Knight foundation; this gallery does not modify gameplay use.',
  },
  {
    id: 'elf-mage',
    label: 'Elf Mage foundation',
    category: 'Character foundation',
    path: elfModelPath,
    targetHeight: 1.72,
    source: '',
    creator: 'Unverified',
    license: 'Unverified; not cleared for redistribution',
    attachment: 'ElfWeaponSocket is added to the existing hand_R bone at runtime.',
    notes: 'Current rigged Elf. It has no embedded animation clips; do not interpret code-driven poses as authored clips.',
  },
  {
    id: 'direwolf',
    label: 'Direwolf companion (current)',
    category: 'Creature',
    path: DIREWOLF_COMPANION_ASSET.path,
    targetHeight: DIREWOLF_COMPANION_ASSET.targetHeight,
    source: 'https://www.blendswap.com/blends/view/24800',
    creator: 'Unverified attribution',
    license: 'CC BY-NC 3.0; local-only pending attribution',
    attachment: 'Not applicable to a companion creature.',
    notes: 'Current companion model. Attack is mapped to a run clip with code-driven pose offsets.',
  },
  {
    id: 'marsh-direwolf',
    label: 'Marsh Direwolf (static reference)',
    category: 'Creature',
    path: 'assets/monsters/bosses/ancient-wolf/marsh-direwolf.glb',
    targetHeight: 1.4,
    source: '',
    creator: 'Unverified',
    license: 'Unverified',
    attachment: 'Not applicable to a static creature reference.',
    notes: 'Static reference only; it is not a replacement for the animated companion.',
  },
  ...DRAGON_BOSSES.map(({ asset }) => ({
    id: asset.id,
    label: asset.label,
    category: 'Creature' as const,
    path: asset.path,
    targetHeight: asset.targetHeight,
    source: 'https://vinish.dev/free-3d-models/dragons',
    creator: 'vinish.dev',
    license: 'CC BY 4.0',
    attachment: 'Not applicable to a boss creature.',
    notes: 'Current boss asset. Embedded clips are played only when selected in this preview.',
  })),
];

const canvas = document.querySelector<HTMLCanvasElement>('#asset-canvas');
const assetSelect = document.querySelector<HTMLSelectElement>('#asset-select');
const status = document.querySelector<HTMLElement>('#asset-status');
const report = document.querySelector<HTMLDListElement>('#asset-report');
const details = document.querySelector<HTMLPreElement>('#asset-details');
const clipSelect = document.querySelector<HTMLSelectElement>('#clip-select');
const playButton = document.querySelector<HTMLButtonElement>('#play-clip');
const skeletonToggle = document.querySelector<HTMLInputElement>('#skeleton-toggle');
const wireframeToggle = document.querySelector<HTMLInputElement>('#wireframe-toggle');
const caption = document.querySelector<HTMLElement>('#view-caption');
const localWolfFile = document.querySelector<HTMLInputElement>('#local-wolf-file');
const localKnightFile = document.querySelector<HTMLInputElement>('#local-knight-file');

if (!canvas || !assetSelect || !status || !report || !details || !clipSelect
  || !playButton || !skeletonToggle || !wireframeToggle || !caption
  || !localWolfFile || !localKnightFile) {
  throw new Error('Asset preview page is missing required elements.');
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
controls.maxDistance = 40;
controls.target.set(0, 1, 0);

scene.add(new THREE.HemisphereLight(0xdce7ed, 0x4c4338, 1.7));
const keyLight = new THREE.DirectionalLight(0xffedcf, 3.4);
keyLight.position.set(-5, 9, 6);
keyLight.castShadow = true;
keyLight.shadow.mapSize.set(2048, 2048);
keyLight.shadow.camera.left = -16;
keyLight.shadow.camera.right = 16;
keyLight.shadow.camera.top = 18;
keyLight.shadow.camera.bottom = -2;
keyLight.shadow.camera.near = 0.1;
keyLight.shadow.camera.far = 45;
keyLight.shadow.normalBias = 0.025;
scene.add(keyLight);
const fillLight = new THREE.DirectionalLight(0xd6e3ec, 1.5);
fillLight.position.set(5, 5, 4);
scene.add(fillLight);
const rimLight = new THREE.DirectionalLight(0xb9cbd6, 2.2);
rimLight.position.set(3, 6, -7);
scene.add(rimLight);

const ground = new THREE.Mesh(
  new THREE.CircleGeometry(22, 96),
  new THREE.MeshStandardMaterial({ color: 0x4c504d, roughness: 0.92, metalness: 0.02 }),
);
ground.rotation.x = -Math.PI / 2;
ground.position.y = -0.015;
ground.receiveShadow = true;
scene.add(ground);

let currentModel: THREE.Group | null = null;
let currentGltf: GLTF | null = null;
let mixer: THREE.AnimationMixer | null = null;
let activeAction: THREE.AnimationAction | null = null;
let skeletonHelper: THREE.SkeletonHelper | null = null;
let currentGround: THREE.Mesh<THREE.CircleGeometry, THREE.MeshStandardMaterial> | null = null;
let loadSequence = 0;
let modelHeight = 1.8;
let currentView: 'front' | 'side' | 'back' = 'front';
let originalMaterials: Array<{ material: THREE.Material & { wireframe: boolean }; wireframe: boolean }> = [];
const localAssetUrls = new Map<string, string>();

function isWireframeMaterial(material: THREE.Material): material is THREE.Material & { wireframe: boolean } {
  return 'wireframe' in material && typeof material.wireframe === 'boolean';
}

for (const asset of assets) {
  const option = document.createElement('option');
  option.value = asset.id;
  option.textContent = `${asset.category} · ${asset.label}`;
  assetSelect.append(option);
}

function addLocalAsset(file: File, asset: Omit<GalleryAsset, 'path' | 'url' | 'fileSizeBytes'>): void {
  if (!file.name.toLowerCase().endsWith('.glb')) {
    setStatus('Choose an extracted .glb file. glTF files with external dependencies are not supported here.', 'error');
    return;
  }

  const url = URL.createObjectURL(file);
  const existing = assets.find((candidate) => candidate.id === asset.id);
  if (existing) {
    const previousUrl = localAssetUrls.get(asset.id);
    if (previousUrl) URL.revokeObjectURL(previousUrl);
    Object.assign(existing, asset, { path: '', url, fileSizeBytes: file.size });
  } else {
    assets.push({ ...asset, path: '', url, fileSizeBytes: file.size });
    const option = document.createElement('option');
    option.value = asset.id;
    option.textContent = `${asset.category} · ${asset.label}`;
    assetSelect!.append(option);
  }
  localAssetUrls.set(asset.id, url);
  assetSelect!.value = asset.id;
  void loadAsset(asset.id);
}

function registerLocalFileInput(
  input: HTMLInputElement,
  asset: Omit<GalleryAsset, 'path' | 'url' | 'fileSizeBytes'>,
): void {
  input.addEventListener('change', () => {
    const file = input.files?.[0];
    input.value = '';
    if (file) addLocalAsset(file, asset);
  });
}

function validateLocalModel(gltf: GLTF, asset: GalleryAsset): void {
  const clipNames = new Set(gltf.animations.map((clip) => clip.name));
  if (asset.id === 'local-dire-wolf-lite') {
    const expectedClips = ['bite', 'idle_loop', 'run_loop', 'walk_loop'];
    if (gltf.animations.length !== expectedClips.length
      || expectedClips.some((name) => !clipNames.has(name))) {
      throw new Error('This is not the expected Dire Wolf Lite GLB: required authored clips were not found.');
    }
  }
  if (asset.id === 'local-dark-fantasy-knight') {
    const armedClips = [
      'idle_sword',
      'km_attack_slash_sword',
      'km_march_forward_sword',
      'km_parry_riposte_sword',
      'km_walk_forward_sword',
      'km_warrior_idle_b_sword',
      'victory_celebration_sword',
    ];
    if (gltf.animations.length !== 313 || armedClips.some((name) => !clipNames.has(name))
      || !gltf.scene.getObjectByName('weapon_r')) {
      throw new Error('This is not the expected Dark Fantasy Knight GLB: clip inventory or weapon_r socket is missing.');
    }
  }
}

registerLocalFileInput(localWolfFile, {
  id: 'local-dire-wolf-lite',
  label: 'Dire Wolf Lite (local preview)',
  category: 'Local preview',
  targetHeight: 1.38,
  source: 'https://literock-studios.itch.io/direwolf-pack',
  creator: 'Literock Ventures trading as Literock Studios',
  license: 'Dire Wolf Lite Free Licence (2026); end-product embedding allowed, standalone redistribution prohibited',
  attachment: 'Not applicable to a companion creature.',
  notes: 'Local-only preview. Four authored clips: bite, idle_loop, run_loop, walk_loop. Not assigned to companion gameplay.',
});
registerLocalFileInput(localKnightFile, {
  id: 'local-dark-fantasy-knight',
  label: 'Dark Fantasy Knight (local preview)',
  category: 'Local preview',
  targetHeight: 1.85,
  source: 'Source channel unverified; archive identifies Bento Pack',
  creator: 'Bento Pack (per included README and licence)',
  license: 'Included licence conditionally permits end-product integration; no raw/extractable public-repository files',
  attachment: 'The GLB contains weapon_r with an equipped longsword child; controller compatibility is untested.',
  notes: 'Local-only preview. 313 embedded clips and 4K textures; the archive licence requires interactive builds to package the asset and bars raw/extractable files in public repositories.',
});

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

function inspectModel(gltf: GLTF, asset: GalleryAsset, fileSize: number): void {
  const bones = new Set<THREE.Bone>();
  const materials = new Set<THREE.Material>();
  const textures = new Map<string, string>();
  let triangles = 0;
  let meshCount = 0;
  let skinnedMeshCount = 0;
  let weightedVertices = 0;
  let verticesWithMultipleWeights = 0;

  gltf.scene.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    meshCount++;
    triangles += Math.floor(
      (object.geometry.index?.count ?? object.geometry.getAttribute('position')?.count ?? 0) / 3,
    );
    if (object instanceof THREE.SkinnedMesh) {
      skinnedMeshCount++;
      object.skeleton.bones.forEach((bone) => bones.add(bone));
      const weights = object.geometry.getAttribute('skinWeight');
      if (weights) {
        weightedVertices += weights.count;
        for (let vertex = 0; vertex < weights.count; vertex++) {
          let influenceCount = 0;
          for (let component = 0; component < Math.min(4, weights.itemSize); component++) {
            if (weights.getComponent(vertex, component) > 1e-4) influenceCount++;
          }
          if (influenceCount > 1) verticesWithMultipleWeights++;
        }
      }
    }

    for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
      materials.add(material);
      if (!(material instanceof THREE.MeshStandardMaterial)) continue;
      const slots: Array<[string, THREE.Texture | null]> = [
        ['base color', material.map],
        ['normal', material.normalMap],
        ['roughness', material.roughnessMap],
        ['metalness', material.metalnessMap],
        ['ambient occlusion', material.aoMap],
        ['emissive', material.emissiveMap],
      ];
      for (const [slot, texture] of slots) {
        if (texture) textures.set(`${material.name || material.type} / ${slot}`, textureSize(texture));
      }
    }

    object.castShadow = true;
    object.receiveShadow = true;
  });

  const bounds = new THREE.Box3().setFromObject(gltf.scene);
  const dimensions = bounds.getSize(new THREE.Vector3());
  if (!meshCount || !Number.isFinite(dimensions.y) || dimensions.y <= 0) {
    throw new Error('The model has no renderable meshes or valid bounds.');
  }
  modelHeight = asset.targetHeight;
  const authoredClips = gltf.animations.map((clip) => `${clip.name} (${clip.duration.toFixed(2)} s)`);
  const textureLines = [...textures].map(([slot, size]) => `${slot}: ${size}`);
  const materialLines = [...materials].map((material) => material.name || material.type);
  const weightLine = weightedVertices
    ? `${weightedVertices.toLocaleString()} weighted vertices; ${verticesWithMultipleWeights.toLocaleString()} have multiple influences`
    : 'No skin-weight attributes found';

  report!.replaceChildren();
  addReportRow('Role / asset', asset.label);
  addReportRow('Creator', asset.creator);
  addReportRow('License', asset.license);
  addReportRow('Attachment', asset.attachment);
  addReportRow('File size', fileSize > 0 ? `${(fileSize / 1024 / 1024).toFixed(2)} MiB` : 'Not reported by server');
  addReportRow('Triangles', triangles.toLocaleString());
  addReportRow('Meshes / skinned', `${meshCount} / ${skinnedMeshCount}`);
  addReportRow('Skeleton joints', String(bones.size));
  addReportRow('Weight data', weightLine);
  addReportRow('Target height', `${asset.targetHeight.toFixed(2)} m`);
  addReportRow('Embedded clips', String(gltf.animations.length));
  addReportRow('Texture maps', String(textures.size));
  addReportRow('Preview limitations', asset.notes);

  const sourceLine = asset.source ? `Source: ${asset.source}` : 'Source: unverified';
  details!.textContent = [
    sourceLine,
    '',
    'Materials:',
    ...(materialLines.length ? materialLines.map((line) => `- ${line}`) : ['- (none)']),
    '',
    'Texture slots and reported image sizes:',
    ...(textureLines.length ? textureLines.map((line) => `- ${line}`) : ['- (none)']),
    '',
    'Skeleton bones:',
    ...(bones.size ? [...bones].map((bone) => `- ${bone.name || '(unnamed)'}`) : ['- (none)']),
    '',
    `Skin weight status: ${weightLine}`,
    '',
    'Embedded animation clips (no clips are synthesized by this gallery):',
    ...(authoredClips.length ? authoredClips.map((clip) => `- ${clip}`) : ['- (none)']),
  ].join('\n');

  clipSelect!.replaceChildren();
  if (gltf.animations.length) {
    for (const clip of gltf.animations) {
      const option = document.createElement('option');
      option.value = clip.name;
      option.textContent = `${clip.name} · ${clip.duration.toFixed(2)} s`;
      clipSelect!.append(option);
    }
    clipSelect!.disabled = false;
    playButton!.disabled = false;
  } else {
    const option = document.createElement('option');
    option.textContent = 'No embedded clips';
    clipSelect!.append(option);
    clipSelect!.disabled = true;
    playButton!.disabled = true;
  }

  skeletonToggle!.disabled = bones.size === 0;
  skeletonToggle!.checked = false;
  wireframeToggle!.disabled = false;
  wireframeToggle!.checked = false;
  if (gltf.animations.length) {
    const idleClip = gltf.animations.find((clip) => /idle/i.test(clip.name)) ?? gltf.animations[0];
    clipSelect!.value = idleClip.name;
    playClip(idleClip.name);
  }
}

function resetCamera(view = currentView): void {
  currentView = view;
  const centerY = modelHeight * 0.5;
  const distance = Math.max(3, modelHeight * 2.45);
  controls.target.set(0, centerY, 0);
  const positions = {
    front: new THREE.Vector3(0, centerY + modelHeight * 0.16, distance),
    side: new THREE.Vector3(distance, centerY + modelHeight * 0.16, 0),
    back: new THREE.Vector3(0, centerY + modelHeight * 0.16, -distance),
  };
  camera.position.copy(positions[view]);
  camera.near = Math.max(0.02, distance / 1000);
  camera.far = Math.max(120, distance * 10);
  camera.updateProjectionMatrix();
  controls.update();
  caption!.textContent = `${view.toUpperCase()} VIEW`;
  document.querySelectorAll<HTMLButtonElement>('[data-view]').forEach((button) => {
    button.setAttribute('aria-pressed', String(button.dataset.view === view));
  });
}

function playClip(name: string): void {
  const clip = currentGltf?.animations.find((candidate) => candidate.name === name);
  if (!clip || !mixer) return;
  activeAction?.fadeOut(0.15);
  const action = mixer.clipAction(clip);
  action.reset();
  const loops = /idle|walk|run|fly|loop|cycle/i.test(clip.name);
  action.setLoop(loops ? THREE.LoopRepeat : THREE.LoopOnce, loops ? Infinity : 1);
  action.clampWhenFinished = !loops;
  action.fadeIn(0.15).play();
  activeAction = action;
}

function disposeCurrentModel(): void {
  activeAction?.stop();
  mixer?.stopAllAction();
  if (currentModel) {
    scene.remove(currentModel);
    const geometries = new Set<THREE.BufferGeometry>();
    const materials = new Set<THREE.Material>();
    const textures = new Set<THREE.Texture>();
    currentModel.traverse((object) => {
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
  if (currentGround) {
    scene.remove(currentGround);
    currentGround.geometry.dispose();
    currentGround.material.dispose();
  }
  if (skeletonHelper) {
    scene.remove(skeletonHelper);
    skeletonHelper.geometry.dispose();
    const helperMaterial = skeletonHelper.material;
    if (Array.isArray(helperMaterial)) helperMaterial.forEach((material) => material.dispose());
    else helperMaterial.dispose();
  }
  currentModel = null;
  currentGltf = null;
  mixer = null;
  activeAction = null;
  skeletonHelper = null;
  currentGround = null;
  originalMaterials = [];
}

async function loadAsset(id: string): Promise<void> {
  const asset = assets.find((candidate) => candidate.id === id);
  if (!asset) {
    setStatus(`Unknown asset: ${id}`, 'error');
    return;
  }

  const sequence = ++loadSequence;
  disposeCurrentModel();
  report!.replaceChildren();
  details!.textContent = 'Loading asset metadata…';
  clipSelect!.replaceChildren();
  clipSelect!.disabled = true;
  playButton!.disabled = true;
  skeletonToggle!.checked = false;
  skeletonToggle!.disabled = true;
  wireframeToggle!.checked = false;
  wireframeToggle!.disabled = true;
  setStatus(`Loading ${asset.label}…`, 'loading');

  try {
    let assetUrl: string;
    let fileSize = asset.fileSizeBytes ?? 0;
    if (asset.url) {
      assetUrl = asset.url;
    } else {
      assetUrl = new URL(asset.path, document.baseURI).href;
      const sizeResponse = await fetch(assetUrl, { method: 'HEAD' });
      if (!sizeResponse.ok) throw new Error(`Metadata request failed: HTTP ${sizeResponse.status}.`);
      fileSize = Number(sizeResponse.headers.get('content-length')) || 0;
    }
    const gltf = await new GLTFLoader().loadAsync(assetUrl);
    try {
      validateLocalModel(gltf, asset);
    } catch (error) {
      disposeGltf(gltf);
      throw error;
    }
    if (sequence !== loadSequence) {
      disposeGltf(gltf);
      return;
    }

    const bounds = new THREE.Box3().setFromObject(gltf.scene);
    const sourceHeight = bounds.getSize(new THREE.Vector3()).y;
    if (!Number.isFinite(sourceHeight) || sourceHeight <= 0) throw new Error('The model has invalid vertical bounds.');
    const root = new THREE.Group();
    root.name = `${asset.label} asset preview`;
    const scale = asset.targetHeight / sourceHeight;
    root.scale.setScalar(scale);
    const center = bounds.getCenter(new THREE.Vector3());
    root.position.set(-center.x * scale, -bounds.min.y * scale, -center.z * scale);
    root.add(gltf.scene);
    scene.add(root);
    root.updateMatrixWorld(true);

    currentModel = root;
    currentGltf = gltf;
    mixer = new THREE.AnimationMixer(gltf.scene);
    originalMaterials = [];
    root.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      const meshMaterials = Array.isArray(object.material) ? object.material : [object.material];
      for (const material of meshMaterials) {
        if (isWireframeMaterial(material)) {
          originalMaterials.push({ material, wireframe: Boolean(material.wireframe) });
        }
      }
    });
    inspectModel(gltf, asset, fileSize);

    const normalizedBounds = new THREE.Box3().setFromObject(root);
    const normalizedSize = normalizedBounds.getSize(new THREE.Vector3());
    currentGround = new THREE.Mesh(
      new THREE.CircleGeometry(Math.max(1.3, Math.max(normalizedSize.x, normalizedSize.z) * 0.68), 64),
      new THREE.MeshStandardMaterial({ color: 0x4c504d, roughness: 0.92, metalness: 0.02 }),
    );
    currentGround.rotation.x = -Math.PI / 2;
    currentGround.position.y = 0.002;
    currentGround.receiveShadow = true;
    scene.add(currentGround);
    skeletonHelper = new THREE.SkeletonHelper(root);
    skeletonHelper.visible = false;
    skeletonHelper.renderOrder = 10;
    skeletonHelper.material = new THREE.LineBasicMaterial({ color: 0x9edbc1, depthTest: false, toneMapped: false });
    scene.add(skeletonHelper);
    resetCamera('front');
    setStatus(
      `${asset.label} loaded · ${gltf.animations.length} embedded clip${gltf.animations.length === 1 ? '' : 's'}; no clips synthesized.`,
      'ready',
    );
  } catch (error) {
    if (sequence !== loadSequence) return;
    disposeCurrentModel();
    console.error(`Asset preview failed for ${asset.url ?? asset.path}.`, error);
    setStatus(`Could not load ${asset.label}: ${error instanceof Error ? error.message : String(error)}`, 'error');
    details!.textContent = 'Model load failed. Check the browser console and Network panel for the underlying error.';
  }
}

function disposeGltf(gltf: GLTF): void {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();
  gltf.scene.traverse((object) => {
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

assetSelect.addEventListener('change', () => { void loadAsset(assetSelect!.value); });
clipSelect.addEventListener('change', () => playClip(clipSelect!.value));
playButton.addEventListener('click', () => playClip(clipSelect!.value));
skeletonToggle.addEventListener('change', () => {
  if (skeletonHelper) skeletonHelper.visible = skeletonToggle!.checked;
});
wireframeToggle.addEventListener('change', () => {
  for (const { material, wireframe } of originalMaterials) {
    material.wireframe = wireframeToggle!.checked || wireframe;
  }
});
document.querySelectorAll<HTMLButtonElement>('[data-view]').forEach((button) => {
  button.addEventListener('click', () => {
    const view = button.dataset.view;
    if (view === 'front' || view === 'side' || view === 'back') resetCamera(view);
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
  disposeCurrentModel();
  localAssetUrls.forEach((url) => URL.revokeObjectURL(url));
  localAssetUrls.clear();
  controls.dispose();
  renderer.dispose();
  environment.dispose();
});
resize();
void loadAsset(assets[0].id);
