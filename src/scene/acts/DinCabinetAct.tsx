import { useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react';
import { useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import { ACT_PRESENCE_RANGES } from '../../data/acts';
import { HARDWARE_MODULES } from '../../data/hardware';
import { SCENARIOS } from '../../data/scenarios';
import { computeCm9ExplodeFactor, worldStore } from '../../state/worldStore';
import type { HardwareId } from '../../types/domain';
import { batchStaticMeshesByMaterial, disposeObject3D, loadDracoGlb } from '../glbLoader';
import { PALETTE } from '../palette';
import { createCanPulseMaterial } from '../shaders';
import { createDinFaceTexture, type SceneTexturePack } from '../textures';
import { useActPresence } from '../useActPresence';

export interface DinCabinetActProps {
  scrollProgressRef: MutableRefObject<number>;
  textures: SceneTexturePack;
  reducedMotion: boolean;
}

const DIN_ORIGIN: readonly [number, number, number] = [4.5, -1.3, 1.8];

const MODULE_NODE_MAP: ReadonlyArray<{
  id: HardwareId;
  modName: string;
  faceName: string;
}> = [
  { id: 'cm9', modName: 'Mod_CM9', faceName: 'Face_CM9' },
  { id: 'gw5x2', modName: 'Mod_GW5X2', faceName: 'Face_GW5X2' },
  { id: 'dali2', modName: 'Mod_DALI2', faceName: 'Face_DALI2' },
  { id: 'rs485', modName: 'Mod_RS485', faceName: 'Face_RS485' },
  { id: 'rhx8', modName: 'Mod_RHX8', faceName: 'Face_RHX8' },
  { id: 'dmd4', modName: 'Mod_DMD4', faceName: 'Face_DMD4' },
  { id: 'psu24', modName: 'Mod_PSU24', faceName: 'Face_PSU24' },
];

// Preserve only animated / individually silkscreened nodes so all static cabinet & module housing
// geometry batches by material -> cuts Act 3 draw calls from ~141 down to <= 90!
const PRESERVE_DIN_NODES: ReadonlySet<string> = new Set([
  'CabinetDoor',
  'CAN_Bus_Spine',
  'CM9_Base',
  'CM9_Pcb',
  'CM9_Lightguide',
  'CM9_Cover',
  'Face_CM9',
  'Face_GW5X2',
  'Face_DALI2',
  'Face_RS485',
  'Face_RHX8',
  'Face_DMD4',
  'Face_PSU24',
]);

// Exact zero-clipping CM9 exploded view coordinates — keeps PCB 100% open & clear of GW5X2 (#62/#71)
const CM9_PCB_REST_Z = 0.094;
const CM9_PCB_OPEN_Z = 0.235;
const CM9_LG_REST: readonly [number, number, number] = [0, 0, 0.156];
const CM9_LG_OPEN: readonly [number, number, number] = [0.02, 0.165, 0.285];
const CM9_COVER_REST: readonly [number, number, number] = [0, 0, 0.188];
const CM9_COVER_OPEN: readonly [number, number, number] = [0.06, 0.34, 0.32];
const CM9_COVER_OPEN_ROTX = -0.22;
const CM9_COVER_OPEN_ROTY = 0.16;

function computeDoorOpenTarget(progress: number): number {
  if (progress <= 0.34) return 0;
  if (progress < 0.4) {
    const t = (progress - 0.34) / 0.06;
    return t * t * (3 - 2 * t);
  }
  if (progress <= 0.54) return 1;
  if (progress < 0.6) {
    const t = 1 - (progress - 0.54) / 0.06;
    return t * t * (3 - 2 * t);
  }
  return 0;
}

function isStandardMat(mat: THREE.Material): mat is THREE.MeshStandardMaterial {
  return 'emissive' in mat && 'emissiveIntensity' in mat;
}

function findHardwareId(obj: THREE.Object3D | null): HardwareId | null {
  let cur: THREE.Object3D | null = obj;
  while (cur) {
    if (cur.userData && typeof cur.userData.hardwareId === 'string') {
      return cur.userData.hardwareId as HardwareId;
    }
    cur = cur.parent;
  }
  return null;
}

interface CabinetRigRefs {
  door: THREE.Object3D | null;
  cm9Pcb: THREE.Object3D | null;
  cm9Lightguide: THREE.Object3D | null;
  cm9Cover: THREE.Object3D | null;
  ledEmerald: THREE.MeshStandardMaterial[];
  ledAmber: THREE.MeshStandardMaterial[];
  ledCyan: THREE.MeshStandardMaterial[];
  ledBar: THREE.MeshStandardMaterial[];
  moduleBounds: Partial<Record<HardwareId, { x: number; y: number; z: number; w: number; h: number }>>;
  moduleHitBoxes: Partial<Record<HardwareId, THREE.Box3>>;
}

const LOCAL_HIT_PT = new THREE.Vector3();

const AMBER_DEFAULT = new THREE.Color('#FF6D00');
const ALARM_RED = new THREE.Color(PALETTE.alarm500);

export function DinCabinetAct({
  scrollProgressRef,
  textures: _textures,
  reducedMotion,
}: DinCabinetActProps) {
  const { gl } = useThree();
  const rootRef = useRef<THREE.Group>(null);
  const serviceLightRef = useRef<THREE.PointLight>(null);
  const selectionOutlineRef = useRef<THREE.Mesh>(null);
  const selectionMatRef = useRef<THREE.MeshBasicMaterial>(null);

  const [cabinetScene, setCabinetScene] = useState<THREE.Group | null>(null);

  const rigRef = useRef<CabinetRigRefs>({
    door: null,
    cm9Pcb: null,
    cm9Lightguide: null,
    cm9Cover: null,
    ledEmerald: [],
    ledAmber: [],
    ledCyan: [],
    ledBar: [],
    moduleBounds: {},
    moduleHitBoxes: {},
  });

  const doorOpenRef = useRef(0);
  const explodeRef = useRef(0);
  const alarmMixRef = useRef(0);
  const hoveredRef = useRef(false);

  useActPresence(rootRef, scrollProgressRef, ACT_PRESENCE_RANGES.dinCabinet);

  // Shared GLSL animated CAN/i3 pulse shader assigned directly to CAN_Bus_Spine
  const canPulseMat = useMemo(() => createCanPulseMaterial(PALETTE.cyan400), []);

  // Crisp selection highlight outline geometry (4-bar thin frame)
  const outlineGeom = useMemo(() => {
    const shape = new THREE.Shape();
    const o = 0.518;
    const i = 0.488;
    shape.moveTo(-o, -o);
    shape.lineTo(o, -o);
    shape.lineTo(o, o);
    shape.lineTo(-o, o);
    shape.closePath();
    const hole = new THREE.Path();
    hole.moveTo(-i, -i);
    hole.lineTo(i, -i);
    hole.lineTo(i, i);
    hole.lineTo(-i, i);
    hole.closePath();
    shape.holes.push(hole);
    return new THREE.ShapeGeometry(shape);
  }, []);

  useEffect(() => {
    return () => {
      canPulseMat.dispose();
      outlineGeom.dispose();
    };
  }, [canPulseMat, outlineGeom]);

  // Load photorealistic Blender CAD din_cabinet.glb and bind faceplates, CAN shader, LEDs & interactions
  useEffect(() => {
    let cancelled = false;
    let loadedGroup: THREE.Group | null = null;
    const createdTextures: THREE.CanvasTexture[] = [];
    const createdMaterials: THREE.Material[] = [];

    loadDracoGlb('models/din_cabinet.glb')
      .then((group) => {
        if (cancelled) {
          disposeObject3D(group);
          return;
        }

        loadedGroup = group;
        group.updateMatrixWorld(true);

        // 1. Capture full module hitboxes & faceplate bounds BEFORE batching static module bodies
        const moduleBounds: CabinetRigRefs['moduleBounds'] = {};
        const moduleHitBoxes: CabinetRigRefs['moduleHitBoxes'] = {};
        const tmpBox = new THREE.Box3();
        const tmpSize = new THREE.Vector3();
        const tmpCenter = new THREE.Vector3();

        for (const entry of MODULE_NODE_MAP) {
          const modObj = group.getObjectByName(entry.modName);
          if (modObj) {
            modObj.userData.hardwareId = entry.id;
            modObj.traverse((child) => {
              child.userData.hardwareId = entry.id;
            });
            const hitBox = new THREE.Box3().setFromObject(modObj);
            hitBox.expandByScalar(0.012);
            moduleHitBoxes[entry.id] = hitBox;
          }

          const faceObj = group.getObjectByName(entry.faceName);
          if (faceObj instanceof THREE.Mesh) {
            const spec = HARDWARE_MODULES.find((m) => m.id === entry.id);
            const tex = createDinFaceTexture(
              spec ?? { id: entry.id, model: entry.id.toUpperCase() },
            );
            tex.flipY = true;
            tex.colorSpace = THREE.SRGBColorSpace;
            tex.needsUpdate = true;
            createdTextures.push(tex);

            // Matte industrial silkscreen finish — eliminates specular glare on tilted CM9 cover
            const faceMat = new THREE.MeshStandardMaterial({
              map: tex,
              roughness: 0.68,
              metalness: 0.04,
              envMapIntensity: 0.45,
            });
            createdMaterials.push(faceMat);
            faceObj.material = faceMat;
            faceObj.userData.hardwareId = entry.id;

            faceObj.updateWorldMatrix(true, false);
            tmpBox.setFromObject(faceObj);
            tmpBox.getCenter(tmpCenter);
            tmpBox.getSize(tmpSize);
            moduleBounds[entry.id] = {
              x: tmpCenter.x,
              y: tmpCenter.y,
              z: tmpCenter.z + 0.008,
              w: Math.max(0.18, tmpSize.x + 0.025),
              h: Math.max(0.18, tmpSize.y + 0.025),
            };
          }
        }

        // 2. Batch static cabinet, rails, ducts, wire harnesses & non-moving module housings by material
        const batched = batchStaticMeshesByMaterial(group, PRESERVE_DIN_NODES);
        if (batched !== group) {
          disposeObject3D(group);
        }
        loadedGroup = batched;

        const emeraldSet = new Set<THREE.MeshStandardMaterial>();
        const amberSet = new Set<THREE.MeshStandardMaterial>();
        const cyanSet = new Set<THREE.MeshStandardMaterial>();
        const ledBarSet = new Set<THREE.MeshStandardMaterial>();

        // 3. Collect shared LED materials & bind CAN_Bus_Spine GLSL pulse shader
        batched.traverse((obj) => {
          if (!(obj instanceof THREE.Mesh)) return;
          if (obj.name === 'CAN_Bus_Spine') {
            obj.material = canPulseMat;
            return;
          }
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          let isTransparent = false;
          for (const mat of mats) {
            if (!mat) continue;
            if (mat.transparent) isTransparent = true;
            if (isStandardMat(mat)) {
              if (mat.name === 'LED_Emerald') emeraldSet.add(mat);
              else if (mat.name === 'LED_Amber') amberSet.add(mat);
              else if (mat.name === 'LED_Cyan') cyanSet.add(mat);
              else if (mat.name === 'Cab_LedBar_Diffuser') ledBarSet.add(mat);
            }
          }
          if (!isTransparent) {
            obj.castShadow = true;
            obj.receiveShadow = true;
          }
        });

        rigRef.current = {
          door: batched.getObjectByName('CabinetDoor') ?? null,
          cm9Pcb: batched.getObjectByName('CM9_Pcb') ?? null,
          cm9Lightguide: batched.getObjectByName('CM9_Lightguide') ?? null,
          cm9Cover: batched.getObjectByName('CM9_Cover') ?? null,
          ledEmerald: Array.from(emeraldSet),
          ledAmber: Array.from(amberSet),
          ledCyan: Array.from(cyanSet),
          ledBar: Array.from(ledBarSet),
          moduleBounds,
          moduleHitBoxes,
        };

        setCabinetScene(batched);
        gl.shadowMap.needsUpdate = true;
        window.dispatchEvent(
          new CustomEvent('mmsmart:glb-loaded', { detail: { name: 'din_cabinet.glb' } }),
        );
      })
      .catch((err) => {
        if (!cancelled) {
          console.error('[DinCabinetAct] Failed to load models/din_cabinet.glb:', err);
        }
      });

    return () => {
      cancelled = true;
      rigRef.current = {
        door: null,
        cm9Pcb: null,
        cm9Lightguide: null,
        cm9Cover: null,
        ledEmerald: [],
        ledAmber: [],
        ledCyan: [],
        ledBar: [],
        moduleBounds: {},
        moduleHitBoxes: {},
      };
      if (loadedGroup) {
        // Restore CAN_Bus_Spine before disposeObject3D so shared canPulseMat isn't disposed early
        const spine = loadedGroup.getObjectByName('CAN_Bus_Spine');
        if (spine instanceof THREE.Mesh && spine.material === canPulseMat) {
          spine.material = new THREE.MeshBasicMaterial();
        }
        disposeObject3D(loadedGroup);
      }
      for (const tex of createdTextures) tex.dispose();
      for (const mat of createdMaterials) mat.dispose();
      if (hoveredRef.current) {
        document.body.style.cursor = 'auto';
        hoveredRef.current = false;
      }
      setCabinetScene(null);
    };
  }, [gl, canPulseMat]);

  const resolveHitHardwareId = useCallback(
    (e: ThreeEvent<MouseEvent | PointerEvent>): HardwareId | null => {
      const direct = findHardwareId(e.object);
      if (direct) return direct;
      if (!rootRef.current) return null;
      LOCAL_HIT_PT.copy(e.point);
      rootRef.current.worldToLocal(LOCAL_HIT_PT);
      const boxes = rigRef.current.moduleHitBoxes;
      for (const entry of MODULE_NODE_MAP) {
        const box = boxes[entry.id];
        if (box && box.containsPoint(LOCAL_HIT_PT)) {
          return entry.id;
        }
      }
      return null;
    },
    [],
  );

  const handleClick = useCallback(
    (e: ThreeEvent<MouseEvent>) => {
      const hwId = resolveHitHardwareId(e);
      if (!hwId) return;
      e.stopPropagation();
      worldStore.setSelectedHardware(hwId);
    },
    [resolveHitHardwareId],
  );

  const handlePointerMove = useCallback(
    (e: ThreeEvent<PointerEvent>) => {
      const hwId = resolveHitHardwareId(e);
      if (hwId) {
        e.stopPropagation();
        if (!hoveredRef.current) {
          document.body.style.cursor = 'pointer';
          hoveredRef.current = true;
        }
      } else if (hoveredRef.current) {
        document.body.style.cursor = 'auto';
        hoveredRef.current = false;
      }
    },
    [resolveHitHardwareId],
  );

  const handlePointerOut = useCallback(() => {
    if (hoveredRef.current) {
      document.body.style.cursor = 'auto';
      hoveredRef.current = false;
    }
  }, []);

  useFrame((state, rawDelta) => {
    if (!rootRef.current || !rootRef.current.visible) return;

    const dt = Math.min(rawDelta, 0.05);
    const p = scrollProgressRef.current;
    const t = reducedMotion ? 0 : state.clock.elapsedTime;
    const storeState = worldStore.getState();
    const scenario = SCENARIOS[storeState.scenario];
    const isLeak = scenario.leakActive;

    const rig = rigRef.current;

    // 1. Hinged door animation (0 -> -1.85 rad, i.e. -106 deg) on approach to Act 3
    const targetDoor = computeDoorOpenTarget(p);
    doorOpenRef.current = reducedMotion
      ? targetDoor
      : THREE.MathUtils.damp(doorOpenRef.current, targetDoor, 5.2, dt);

    if (rig.door) {
      rig.door.rotation.y = -doorOpenRef.current * 1.85;
    }

    // 2. Service illumination ramping up as the cabinet door opens
    const serviceBoost = 0.25 + 0.75 * doorOpenRef.current;
    if (serviceLightRef.current) {
      serviceLightRef.current.intensity = 2.6 * serviceBoost;
      serviceLightRef.current.color.set(isLeak ? '#FFD1D1' : '#EBF4FF');
    }
    for (let i = 0; i < rig.ledBar.length; i++) {
      rig.ledBar[i].emissiveIntensity = 1.2 + 2.2 * doorOpenRef.current;
    }

    // 3. CM9 Exploded View along exact zero-clipping CAD vector (#62)
    const targetExplode = computeCm9ExplodeFactor(p, storeState.cm9ExplodeMode);
    explodeRef.current = reducedMotion
      ? targetExplode
      : THREE.MathUtils.damp(explodeRef.current, targetExplode, 5.5, dt);
    const e = explodeRef.current;

    if (rig.cm9Pcb) {
      rig.cm9Pcb.position.z = THREE.MathUtils.lerp(CM9_PCB_REST_Z, CM9_PCB_OPEN_Z, e);
    }
    if (rig.cm9Lightguide) {
      rig.cm9Lightguide.position.set(
        THREE.MathUtils.lerp(CM9_LG_REST[0], CM9_LG_OPEN[0], e),
        THREE.MathUtils.lerp(CM9_LG_REST[1], CM9_LG_OPEN[1], e),
        THREE.MathUtils.lerp(CM9_LG_REST[2], CM9_LG_OPEN[2], e),
      );
    }
    if (rig.cm9Cover) {
      rig.cm9Cover.position.set(
        THREE.MathUtils.lerp(CM9_COVER_REST[0], CM9_COVER_OPEN[0], e),
        THREE.MathUtils.lerp(CM9_COVER_REST[1], CM9_COVER_OPEN[1], e),
        THREE.MathUtils.lerp(CM9_COVER_REST[2], CM9_COVER_OPEN[2], e),
      );
      rig.cm9Cover.rotation.x = CM9_COVER_OPEN_ROTX * e;
      rig.cm9Cover.rotation.y = CM9_COVER_OPEN_ROTY * e;
    }

    // 4. CAN/i3 Bus Spine bidirectional GLSL telemetry pulses
    alarmMixRef.current = reducedMotion
      ? isLeak
        ? 1
        : 0
      : THREE.MathUtils.damp(alarmMixRef.current, isLeak ? 1 : 0, 8.0, dt);

    canPulseMat.uniforms.uTime.value = t;
    canPulseMat.uniforms.uSpeed.value = reducedMotion ? 0 : scenario.busSpeed;
    canPulseMat.uniforms.uColor.value.set(scenario.busColorHex);
    canPulseMat.uniforms.uAlarmMix.value = alarmMixRef.current;

    // 5. Status LED shimmer (mutating emissiveIntensity only, zero GPU buffer uploads)
    const emeraldPulse = reducedMotion ? 1.5 : 1.35 + 0.35 * Math.sin(t * 2.2);
    for (let i = 0; i < rig.ledEmerald.length; i++) {
      rig.ledEmerald[i].emissiveIntensity = emeraldPulse;
    }

    const cyanPulse = reducedMotion
      ? 2.2
      : 1.5 + 1.35 * Math.pow(0.5 + 0.5 * Math.sin(t * (3.2 * scenario.busSpeed + 1.4)), 2);
    for (let i = 0; i < rig.ledCyan.length; i++) {
      rig.ledCyan[i].emissiveIntensity = cyanPulse;
    }

    const amberPulse = isLeak
      ? reducedMotion
        ? 4.2
        : 1.2 + 3.6 * Math.abs(Math.sin(t * 9.5))
      : reducedMotion
        ? 2.0
        : 1.6 + 0.8 * Math.sin(t * 3.8 + 1.1);
    for (let i = 0; i < rig.ledAmber.length; i++) {
      rig.ledAmber[i].emissive.copy(AMBER_DEFAULT).lerp(ALARM_RED, alarmMixRef.current);
      rig.ledAmber[i].emissiveIntensity = amberPulse;
    }

    // 6. Selected DIN module highlight outline
    if (selectionOutlineRef.current && selectionMatRef.current) {
      const selId = storeState.selectedHardware;
      const bounds = rig.moduleBounds[selId];
      const showOutline = Boolean(bounds) && (selId !== 'cm9' || e < 0.08);
      selectionOutlineRef.current.visible = showOutline;
      if (bounds && showOutline) {
        selectionOutlineRef.current.position.set(bounds.x, bounds.y, bounds.z);
        selectionOutlineRef.current.scale.set(bounds.w, bounds.h, 1);
        selectionMatRef.current.color.set(isLeak ? PALETTE.alarm500 : PALETTE.cyan400);
        selectionMatRef.current.opacity = reducedMotion
          ? 0.82
          : 0.62 + 0.28 * Math.sin(t * 4.0);
      }
    }
  });

  return (
    <group ref={rootRef} position={[DIN_ORIGIN[0], DIN_ORIGIN[1], DIN_ORIGIN[2]]} name="din-cabinet-act">
      {cabinetScene && (
        <primitive
          object={cabinetScene}
          onClick={handleClick}
          onPointerMove={handlePointerMove}
          onPointerOut={handlePointerOut}
        />
      )}

      {/* Selected DIN module subtle glowing outline */}
      <mesh ref={selectionOutlineRef} geometry={outlineGeom} visible={false}>
        <meshBasicMaterial
          ref={selectionMatRef}
          color={PALETTE.cyan400}
          transparent
          opacity={0.8}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
          toneMapped={false}
        />
      </mesh>

      {/* Soft shadow-free internal cabinet service illumination */}
      <pointLight
        ref={serviceLightRef}
        position={[0, 0.82, 0.36]}
        color="#EBF4FF"
        intensity={2.2}
        distance={3.6}
        decay={2}
        castShadow={false}
      />
    </group>
  );
}
