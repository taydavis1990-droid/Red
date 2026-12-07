import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { filterWeaponVariant } from '../player/WeaponMount';

export class WeaponPreview {
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(34, 1, 0.01, 50);
  private readonly renderer: THREE.WebGLRenderer;
  private readonly controls: OrbitControls;
  private readonly resizeObserver: ResizeObserver;
  private model: THREE.Object3D | null = null;
  private loadSequence = 0;
  private currentSelection = '';

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly status: HTMLElement,
  ) {
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      alpha: true,
      antialias: false,
      powerPreference: 'low-power',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.25));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1;
    this.camera.position.set(0, 0, 3.8);
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = false;
    this.controls.enablePan = false;
    this.controls.enableZoom = false;
    this.controls.target.set(0, 0, 0);
    this.controls.addEventListener('change', this.render);
    this.scene.add(new THREE.HemisphereLight(0xe4e9ef, 0x39362f, 2));
    const key = new THREE.DirectionalLight(0xffe6bc, 3.2);
    key.position.set(-3, 5, 6);
    this.scene.add(key);
    const fill = new THREE.DirectionalLight(0xb7d4ff, 1.4);
    fill.position.set(4, 1, -3);
    this.scene.add(fill);
    this.resizeObserver = new ResizeObserver(this.resize);
    this.resizeObserver.observe(canvas);
    this.resize();
  }

  setWeapon(path: string | null, name = '', meshNamePrefix?: string): void {
    const selection = `${path ?? ''}|${meshNamePrefix ?? ''}`;
    if (selection === this.currentSelection) return;
    this.currentSelection = selection;
    const sequence = ++this.loadSequence;
    this.removeModel();
    if (!path) {
      this.status.textContent = 'No compatible weapon preview.';
      return;
    }

    this.status.textContent = `Loading ${name} model…`;
    void new GLTFLoader().loadAsync(path).then(({ scene }) => {
      if (sequence !== this.loadSequence) {
        this.disposeModel(scene);
        return;
      }
      if (filterWeaponVariant(scene, meshNamePrefix) === 0) {
        this.disposeModel(scene);
        throw new Error(`Weapon preview "${name}" has no meshes for ${meshNamePrefix}.`);
      }
      let hasMeshes = false;
      scene.traverse((object) => {
        if (object instanceof THREE.Mesh) hasMeshes = true;
      });
      if (!hasMeshes) {
        this.disposeModel(scene);
        throw new Error(`Weapon preview "${name}" has no renderable meshes.`);
      }
      const bounds = new THREE.Box3().setFromObject(scene);
      const center = bounds.getCenter(new THREE.Vector3());
      const size = bounds.getSize(new THREE.Vector3());
      const extent = Math.max(size.x, size.y, size.z);
      if (!Number.isFinite(extent) || extent <= 0) {
        this.disposeModel(scene);
        throw new Error(`Weapon preview "${name}" has invalid model bounds.`);
      }
      scene.position.sub(center);
      scene.scale.setScalar(1.7 / extent);
      this.scene.add(scene);
      this.model = scene;
      this.status.textContent = `${name} · drag to rotate`;
      this.render();
    }).catch((error: unknown) => {
      if (sequence !== this.loadSequence) return;
      this.status.textContent = `${name} preview unavailable.`;
      console.error(`Could not load weapon selection preview "${name}".`, error);
    });
  }

  dispose(): void {
    this.loadSequence++;
    this.resizeObserver.disconnect();
    this.controls.removeEventListener('change', this.render);
    this.controls.dispose();
    this.removeModel();
    this.renderer.dispose();
  }

  private readonly render = (): void => {
    this.renderer.render(this.scene, this.camera);
  };

  private readonly resize = (): void => {
    const { width, height } = this.canvas.getBoundingClientRect();
    if (width <= 0 || height <= 0) return;
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.render();
  };

  private removeModel(): void {
    if (!this.model) return;
    this.scene.remove(this.model);
    this.disposeModel(this.model);
    this.model = null;
  }

  private disposeModel(model: THREE.Object3D): void {
    const geometries = new Set<THREE.BufferGeometry>();
    const materials = new Set<THREE.Material>();
    const textures = new Set<THREE.Texture>();
    model.traverse((object) => {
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
    materials.forEach((material) => material.dispose());
    textures.forEach((texture) => texture.dispose());
  }
}
