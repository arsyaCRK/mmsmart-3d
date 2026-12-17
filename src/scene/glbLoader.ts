import * as THREE from 'three';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const EXPECTED_GLB_COUNT = 4;

let sharedGltfLoader: GLTFLoader | null = null;
let sharedDracoLoader: DRACOLoader | null = null;

const glbTemplatePromiseCache = new Map<string, Promise<THREE.Group>>();
const cachedTemplateResources = new WeakSet<object>();

const loadedGlbPaths = new Set<string>();
const mountedGlbNames = new Set<string>();
let anonymousMountedCount = 0;
let glbEventListenerAttached = false;

function getBaseUrl(): string {
  const raw = typeof import.meta !== 'undefined' && import.meta.env?.BASE_URL
    ? String(import.meta.env.BASE_URL)
    : '/';
  return raw.endsWith('/') ? raw : `${raw}/`;
}

function normalizeRelativePath(relativePath: string): string {
  return relativePath.replace(/^\/+/, '');
}

function attachGlobalGlbEventListener(): void {
  if (glbEventListenerAttached || typeof window === 'undefined') {
    return;
  }
  glbEventListenerAttached = true;
  window.addEventListener('mmsmart:glb-loaded', (event: Event) => {
    const customEvent = event as CustomEvent<{ name?: string } | undefined>;
    const name = customEvent.detail?.name;
    if (typeof name === 'string' && name.trim().length > 0) {
      mountedGlbNames.add(name.trim());
    } else {
      anonymousMountedCount += 1;
    }
  });
}

attachGlobalGlbEventListener();

function getGltfLoader(): GLTFLoader {
  if (sharedGltfLoader) {
    return sharedGltfLoader;
  }

  const dracoLoader = new DRACOLoader();
  dracoLoader.setDecoderPath(`${getBaseUrl()}draco/`);
  dracoLoader.preload();

  const gltfLoader = new GLTFLoader();
  gltfLoader.setDRACOLoader(dracoLoader);

  sharedDracoLoader = dracoLoader;
  sharedGltfLoader = gltfLoader;
  return gltfLoader;
}

const MATERIAL_TEXTURE_KEYS = [
  'map',
  'alphaMap',
  'aoMap',
  'bumpMap',
  'clearcoatMap',
  'clearcoatNormalMap',
  'clearcoatRoughnessMap',
  'displacementMap',
  'emissiveMap',
  'envMap',
  'iridescenceMap',
  'iridescenceThicknessMap',
  'lightMap',
  'metalnessMap',
  'normalMap',
  'roughnessMap',
  'sheenColorMap',
  'sheenRoughnessMap',
  'specularColorMap',
  'specularIntensityMap',
  'thicknessMap',
  'transmissionMap',
] as const;

function markTemplateResources(root: THREE.Object3D): void {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry) {
      cachedTemplateResources.add(mesh.geometry);
    }
    if (mesh.material) {
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const mat of mats) {
        cachedTemplateResources.add(mat);
        const rec = mat as unknown as Record<string, unknown>;
        for (const key of MATERIAL_TEXTURE_KEYS) {
          const tex = rec[key];
          if (tex && tex instanceof THREE.Texture) {
            cachedTemplateResources.add(tex);
          }
        }
      }
    }
  });
}

function isOpaqueMaterial(mat: THREE.Material): boolean {
  if (mat.transparent) return false;
  if (typeof mat.opacity === 'number' && mat.opacity < 0.99) return false;
  const physical = mat as THREE.MeshPhysicalMaterial;
  if (typeof physical.transmission === 'number' && physical.transmission > 0.01) {
    return false;
  }
  return true;
}

function cloneSceneWithInstanceMaterials(template: THREE.Group): THREE.Group {
  const cloned = template.clone(true);
  const materialCloneMap = new Map<THREE.Material, THREE.Material>();

  const cloneMaterialOnce = (mat: THREE.Material): THREE.Material => {
    const existing = materialCloneMap.get(mat);
    if (existing) return existing;
    const next = mat.clone();
    materialCloneMap.set(mat, next);
    return next;
  };

  cloned.updateMatrixWorld(true);

  cloned.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) {
      return;
    }

    if (obj.geometry && !obj.geometry.attributes.normal) {
      obj.geometry.computeVertexNormals();
    }

    if (Array.isArray(obj.material)) {
      const nextMats = obj.material.map(cloneMaterialOnce);
      obj.material = nextMats;
      const allOpaque = nextMats.every(isOpaqueMaterial);
      obj.castShadow = allOpaque;
      obj.receiveShadow = true;
    } else if (obj.material) {
      const nextMat = cloneMaterialOnce(obj.material);
      obj.material = nextMat;
      const opaque = isOpaqueMaterial(nextMat);
      obj.castShadow = opaque;
      obj.receiveShadow = true;
    }
  });

  cloned.updateMatrixWorld(true);
  return cloned;
}

/**
 * Loads a Draco-compressed GLB from `public/` using 100% self-hosted decoders
 * at `${import.meta.env.BASE_URL}draco/`. Caches the decoded promise per path
 * and returns a fresh cloned `THREE.Group` with per-instance materials,
 * guaranteed vertex normals, world matrices updated, and shadow flags configured
 * on opaque meshes.
 */
export async function loadDracoGlb(relativePath: string): Promise<THREE.Group> {
  attachGlobalGlbEventListener();

  const normalized = normalizeRelativePath(relativePath);
  let pending = glbTemplatePromiseCache.get(normalized);

  if (!pending) {
    const url = `${getBaseUrl()}${normalized}`;
    const loader = getGltfLoader();

    pending = loader
      .loadAsync(url)
      .then((gltf) => {
        const sceneRoot = gltf.scene;
        sceneRoot.updateMatrixWorld(true);

        sceneRoot.traverse((obj) => {
          if (obj instanceof THREE.Mesh && obj.geometry && !obj.geometry.attributes.normal) {
            obj.geometry.computeVertexNormals();
          }
        });

        markTemplateResources(sceneRoot);
        loadedGlbPaths.add(normalized);
        return sceneRoot;
      })
      .catch((error) => {
        glbTemplatePromiseCache.delete(normalized);
        throw error;
      });

    glbTemplatePromiseCache.set(normalized, pending);
  }

  const template = await pending;
  return cloneSceneWithInstanceMaterials(template);
}

function toFloat32BufferAttribute(
  attr: THREE.BufferAttribute | THREE.InterleavedBufferAttribute,
): THREE.BufferAttribute {
  if (
    attr instanceof THREE.BufferAttribute &&
    attr.array instanceof Float32Array &&
    !attr.normalized
  ) {
    return attr.clone();
  }

  const itemSize = attr.itemSize;
  const count = attr.count;
  const out = new Float32Array(count * itemSize);

  for (let i = 0; i < count; i += 1) {
    const base = i * itemSize;
    if (itemSize >= 1) out[base] = attr.getX(i);
    if (itemSize >= 2) out[base + 1] = attr.getY(i);
    if (itemSize >= 3) out[base + 2] = attr.getZ(i);
    if (itemSize >= 4) out[base + 3] = attr.getW(i);
  }

  return new THREE.BufferAttribute(out, itemSize, false);
}

function buildPreparedGeometry(
  source: THREE.BufferGeometry,
  bakeMatrix: THREE.Matrix4,
): THREE.BufferGeometry {
  const geom = new THREE.BufferGeometry();

  const srcPos = source.getAttribute('position');
  if (!srcPos) {
    return geom;
  }

  geom.setAttribute('position', toFloat32BufferAttribute(srcPos));

  const srcNormal = source.getAttribute('normal');
  if (srcNormal) {
    geom.setAttribute('normal', toFloat32BufferAttribute(srcNormal));
  }

  const srcUv = source.getAttribute('uv');
  if (srcUv) {
    geom.setAttribute('uv', toFloat32BufferAttribute(srcUv));
  }

  const srcUv1 = source.getAttribute('uv1');
  if (srcUv1) {
    geom.setAttribute('uv1', toFloat32BufferAttribute(srcUv1));
  }

  const srcColor = source.getAttribute('color');
  if (srcColor) {
    geom.setAttribute('color', toFloat32BufferAttribute(srcColor));
  }

  if (source.index) {
    geom.setIndex(source.index.clone());
  }

  geom.applyMatrix4(bakeMatrix);

  if (!geom.getAttribute('normal')) {
    geom.computeVertexNormals();
  }

  return geom;
}

function getGeometrySignature(
  geom: THREE.BufferGeometry,
  castShadow: boolean,
  receiveShadow: boolean,
): string {
  const attrParts = Object.keys(geom.attributes)
    .sort()
    .map((key) => {
      const attr = geom.attributes[key];
      return `${key}:${attr.itemSize}`;
    });
  return `${attrParts.join('|')}|idx:${geom.index ? 1 : 0}|cs:${castShadow ? 1 : 0}|rs:${receiveShadow ? 1 : 0}`;
}

interface StaticMeshBucket {
  material: THREE.Material;
  castShadow: boolean;
  receiveShadow: boolean;
  meshes: THREE.Mesh[];
  geometries: THREE.BufferGeometry[];
}

/**
 * Traverses `root`, keeping every node listed in `preserveNames` (plus all of
 * its descendants and ancestor chain) intact for runtime animation/interaction,
 * while merging all remaining static `Mesh` nodes that share the same material
 * and vertex attribute layout (`position`/`normal`/`uv`) into single batched
 * draw calls with baked root-local transforms.
 */
export function batchStaticMeshesByMaterial(
  root: THREE.Group,
  preserveNames: ReadonlySet<string> = new Set(),
): THREE.Group {
  root.updateMatrixWorld(true);

  const preservedNodes = new Set<THREE.Object3D>();

  const markDescendants = (node: THREE.Object3D): void => {
    preservedNodes.add(node);
    for (const child of node.children) {
      markDescendants(child);
    }
  };

  const markAncestors = (node: THREE.Object3D): void => {
    let cursor: THREE.Object3D | null = node.parent;
    while (cursor) {
      preservedNodes.add(cursor);
      cursor = cursor.parent;
    }
  };

  root.traverse((obj) => {
    if (obj.name && preserveNames.has(obj.name)) {
      markDescendants(obj);
      markAncestors(obj);
    }
  });

  const invRootMatrix = root.matrixWorld.clone().invert();
  const bakeMatrix = new THREE.Matrix4();

  const bucketsByMaterial = new Map<THREE.Material, Map<string, StaticMeshBucket>>();

  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    if (preservedNodes.has(obj)) return;
    if (obj instanceof THREE.SkinnedMesh || obj instanceof THREE.InstancedMesh) return;
    if (obj.morphTargetInfluences && obj.morphTargetInfluences.length > 0) return;
    if (Array.isArray(obj.material) || !obj.material) return;
    if (!obj.geometry || !obj.geometry.getAttribute('position')) return;

    bakeMatrix.multiplyMatrices(invRootMatrix, obj.matrixWorld);
    // Skip mirrored (negative-determinant) meshes so triangle winding is never inverted
    if (bakeMatrix.determinant() < 0) return;

    const prepared = buildPreparedGeometry(obj.geometry, bakeMatrix);
    if (!prepared.getAttribute('position')) {
      prepared.dispose();
      return;
    }

    const sig = getGeometrySignature(prepared, obj.castShadow, obj.receiveShadow);
    let sigMap = bucketsByMaterial.get(obj.material);
    if (!sigMap) {
      sigMap = new Map<string, StaticMeshBucket>();
      bucketsByMaterial.set(obj.material, sigMap);
    }

    let bucket = sigMap.get(sig);
    if (!bucket) {
      bucket = {
        material: obj.material,
        castShadow: obj.castShadow,
        receiveShadow: obj.receiveShadow,
        meshes: [],
        geometries: [],
      };
      sigMap.set(sig, bucket);
    }

    bucket.meshes.push(obj);
    bucket.geometries.push(prepared);
  });

  let batchIndex = 0;

  for (const sigMap of bucketsByMaterial.values()) {
    for (const bucket of sigMap.values()) {
      // Single-mesh buckets need no merge work — keep original node in place
      if (bucket.meshes.length < 2) {
        for (const tempGeom of bucket.geometries) {
          tempGeom.dispose();
        }
        continue;
      }

      const merged = mergeGeometries(bucket.geometries, false);
      for (const tempGeom of bucket.geometries) {
        tempGeom.dispose();
      }

      if (!merged) {
        continue;
      }

      merged.computeBoundingBox();
      merged.computeBoundingSphere();

      const batchedMesh = new THREE.Mesh(merged, bucket.material);
      batchedMesh.name = `Batched_${bucket.material.name || batchIndex}`;
      batchedMesh.castShadow = bucket.castShadow;
      batchedMesh.receiveShadow = bucket.receiveShadow;
      batchedMesh.frustumCulled = true;
      batchIndex += 1;

      for (const originalMesh of bucket.meshes) {
        originalMesh.parent?.remove(originalMesh);
      }

      root.add(batchedMesh);
    }
  }

  root.updateMatrixWorld(true);
  return root;
}

function disposeMaterialSafe(mat: THREE.Material, disposedMaterials: Set<THREE.Material>): void {
  if (disposedMaterials.has(mat) || cachedTemplateResources.has(mat)) {
    return;
  }
  disposedMaterials.add(mat);

  const rec = mat as unknown as Record<string, unknown>;
  for (const key of MATERIAL_TEXTURE_KEYS) {
    const tex = rec[key];
    if (tex instanceof THREE.Texture && !cachedTemplateResources.has(tex)) {
      tex.dispose();
    }
  }

  mat.dispose();
}

/**
 * Recursively disposes all non-cached geometries, materials, and textures
 * under `obj`. Safely preserves shared template resources still held by
 * `loadDracoGlb`'s cache (for React StrictMode remounts).
 */
export function disposeObject3D(obj: THREE.Object3D): void {
  const disposedGeometries = new Set<THREE.BufferGeometry>();
  const disposedMaterials = new Set<THREE.Material>();

  obj.traverse((child) => {
    const renderable = child as THREE.Mesh | THREE.Line | THREE.Points;
    if (
      renderable.geometry &&
      !disposedGeometries.has(renderable.geometry) &&
      !cachedTemplateResources.has(renderable.geometry)
    ) {
      disposedGeometries.add(renderable.geometry);
      renderable.geometry.dispose();
    }

    if (renderable.material) {
      if (Array.isArray(renderable.material)) {
        for (const mat of renderable.material) {
          disposeMaterialSafe(mat, disposedMaterials);
        }
      } else {
        disposeMaterialSafe(renderable.material, disposedMaterials);
      }
    }
  });
}

export function getLoadedGlbCount(): number {
  return Math.max(loadedGlbPaths.size, mountedGlbNames.size + anonymousMountedCount);
}

export function getMountedGlbCount(): number {
  return mountedGlbNames.size + anonymousMountedCount;
}

export function areAllGlbsLoaded(expectedCount: number = EXPECTED_GLB_COUNT): boolean {
  return getMountedGlbCount() >= expectedCount;
}

export function disposeSharedGlbLoaders(): void {
  sharedDracoLoader?.dispose();
  sharedDracoLoader = null;
  sharedGltfLoader = null;
}
