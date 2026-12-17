import { useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react';
import { useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import { SCENARIO_ORDER, SCENARIOS } from '../../data/scenarios';
import { useWorldState, worldStore } from '../../state/worldStore';
import type { Lang, ScenarioId } from '../../types/domain';
import { disposeObject3D, loadDracoGlb } from '../glbLoader';
import { PALETTE } from '../palette';
import {
  MIMIPANEL_HIT_ZONES,
  createMiMiPanelTexture,
  createPhoneScreenTexture,
  type SceneTexturePack,
} from '../textures';
import { useActPresence } from '../useActPresence';

export interface MiMiPanelActProps {
  scrollProgressRef: MutableRefObject<number>;
  textures: SceneTexturePack;
  reducedMotion: boolean;
  lang: Lang;
}

type HitResult =
  | { kind: 'scenario'; id: ScenarioId }
  | { kind: 'dimmer'; level: number }
  | null;

// Real Blender CAD mount position & strict Act 4 presence range (#62, #63)
const MIMIPANEL_MOUNT: readonly [number, number, number] = [4.05, 1.8, 0.16];
const ACT4_PRESENCE_RANGE: readonly [number, number] = [0.56, 0.72];

// Exact Feature_Wall extents from mimipanel_suite.glb so surround panels join 100% flush
const WALL_HALF_W = 0.958;
const WALL_HALF_H = 0.66;
const SURROUND_W = 8.4;
const SURROUND_H = 5.4;
const WALL_UV_SCALE_X = 1 / (WALL_HALF_W * 2);
const WALL_UV_SCALE_Y = 1 / (WALL_HALF_H * 2);

function makeWorldTiledWallPlane(
  w: number,
  h: number,
  cx: number,
  cy: number,
): THREE.BufferGeometry {
  const geo = new THREE.PlaneGeometry(w, h);
  const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const wx = pos.getX(i) + cx;
    const wy = pos.getY(i) + cy;
    uv.setXY(i, (wx + WALL_HALF_W) * WALL_UV_SCALE_X, (wy + WALL_HALF_H) * WALL_UV_SCALE_Y);
  }
  uv.needsUpdate = true;
  geo.translate(cx, cy, 0);
  return geo;
}

const SWITCH_KEY_SCENARIOS: readonly ScenarioId[] = ['morning', 'evening', 'cinema', 'night'];
const KEY_PRESS_DEPTH = 0.002; // 2mm tactile click travel

const WARM_ACTIVE_COLOR = new THREE.Color(PALETTE.warm400);
const STANDBY_LED_COLOR = new THREE.Color('#4E5A6C');
const ALARM_RED_COLOR = new THREE.Color(PALETTE.alarm500);

function hitTestMiMiPanel(u: number, v: number): HitResult {
  for (const id of SCENARIO_ORDER) {
    const z = MIMIPANEL_HIT_ZONES.scenarios[id];
    if (u >= z.uMin && u <= z.uMax && v >= z.vMin && v <= z.vMax) {
      return { kind: 'scenario', id };
    }
  }
  const bar = MIMIPANEL_HIT_ZONES.dimmerBar;
  if (u >= bar.uMin && u <= bar.uMax && v >= bar.vMin && v <= bar.vMax) {
    const span = Math.max(1e-4, bar.uMax - bar.uMin);
    const t = Math.min(1, Math.max(0, (u - bar.uMin) / span));
    const level = 0.1 + t * 0.9;
    return { kind: 'dimmer', level };
  }
  return null;
}

function isStandardMat(mat: THREE.Material): mat is THREE.MeshStandardMaterial {
  return 'emissive' in mat && 'emissiveIntensity' in mat;
}

function parseSwitchKeyIndex(name: string): number {
  if (!name.startsWith('Switch_Key_')) return -1;
  const idx = Number.parseInt(name.slice('Switch_Key_'.length), 10);
  return idx >= 0 && idx < 4 ? idx : -1;
}

interface SuiteRigRefs {
  haloMat: THREE.MeshStandardMaterial | null;
  switchKeys: Array<{ obj: THREE.Object3D; restZ: number } | null>;
  switchLedMats: Array<THREE.MeshStandardMaterial | null>;
}

export function MiMiPanelAct({
  scrollProgressRef,
  textures: _textures,
  reducedMotion,
  lang,
}: MiMiPanelActProps) {
  const { gl } = useThree();
  const rootRef = useRef<THREE.Group>(null);
  const backdropGroupRef = useRef<THREE.Group>(null);
  const wallLightRef = useRef<THREE.PointLight>(null);

  const [suiteScene, setSuiteScene] = useState<THREE.Group | null>(null);
  const [backdropMat, setBackdropMat] = useState<THREE.Material | null>(null);

  // 4 flush architectural microcement surround panels (L, R, Top, Bottom) outside Feature_Wall
  // with exact world-scale UVs matching Wall_Microcement_Warm — zero seam, zero floating slab!
  const surroundGeoms = useMemo(() => {
    const sideW = (SURROUND_W - WALL_HALF_W * 2) * 0.5;
    const sideX = WALL_HALF_W + sideW * 0.5;
    const topH = (SURROUND_H - WALL_HALF_H * 2) * 0.5;
    const topY = WALL_HALF_H + topH * 0.5;

    return {
      left: makeWorldTiledWallPlane(sideW, WALL_HALF_H * 2, -sideX, 0),
      right: makeWorldTiledWallPlane(sideW, WALL_HALF_H * 2, sideX, 0),
      top: makeWorldTiledWallPlane(SURROUND_W, topH, 0, topY),
      bottom: makeWorldTiledWallPlane(SURROUND_W, topH, 0, -topY),
    };
  }, []);

  useEffect(() => {
    return () => {
      surroundGeoms.left.dispose();
      surroundGeoms.right.dispose();
      surroundGeoms.top.dispose();
      surroundGeoms.bottom.dispose();
    };
  }, [surroundGeoms]);

  const scenario = useWorldState((s) => s.scenario);
  const dimmerLevel = useWorldState((s) => s.dimmerLevel);
  const [rippleUv, setRippleUv] = useState<readonly [number, number] | null>(null);
  const rippleTimerRef = useRef<number | null>(null);

  const rigRef = useRef<SuiteRigRefs>({
    haloMat: null,
    switchKeys: [null, null, null, null],
    switchLedMats: [null, null, null, null],
  });

  // Tactile spring press state for Switch_Key_0..3
  const keyPressRef = useRef<[number, number, number, number]>([0, 0, 0, 0]);
  const hoveredRef = useRef(false);
  const haloColorRef = useRef(new THREE.Color(PALETTE.warm500));
  const targetHaloColor = useMemo(() => new THREE.Color(), []);
  const ledColorTmp = useMemo(() => new THREE.Color(), []);

  // Strict Act 4 presence culling [0.56, 0.72] so villa wall is visible in Acts 1/2/5/6
  useActPresence(rootRef, scrollProgressRef, ACT4_PRESENCE_RANGE);

  // Live CanvasTextures (never redrawn per frame; only redrawn when state changes while in Act 4)
  const panelTex = useMemo(() => createMiMiPanelTexture(), []);
  const phoneTex = useMemo(() => createPhoneScreenTexture(), []);

  const panelScreenMat = useMemo(
    () => new THREE.MeshBasicMaterial({ map: panelTex.texture, toneMapped: false }),
    [panelTex],
  );
  const phoneScreenMat = useMemo(
    () => new THREE.MeshBasicMaterial({ map: phoneTex.texture, toneMapped: false }),
    [phoneTex],
  );

  const panelDirtyRef = useRef(true);
  const phoneDirtyRef = useRef(true);
  const latestUiRef = useRef({ scenario, dimmerLevel, lang, rippleUv });

  // Initial canvas paint so textures are ready immediately on first view
  useEffect(() => {
    panelTex.update({ scenario, dimmerLevel, lang, rippleUv: null });
    phoneTex.update({ scenario, dimmerLevel, lang });
    panelDirtyRef.current = false;
    phoneDirtyRef.current = false;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [panelTex, phoneTex]);

  // Mark dirty on discrete state changes; actual redraw runs only when in Act 4
  useEffect(() => {
    const prev = latestUiRef.current;
    const phoneChanged =
      prev.scenario !== scenario || prev.dimmerLevel !== dimmerLevel || prev.lang !== lang;
    latestUiRef.current = { scenario, dimmerLevel, lang, rippleUv };
    panelDirtyRef.current = true;
    if (phoneChanged) {
      phoneDirtyRef.current = true;
    }
    if (rootRef.current?.visible) {
      panelTex.update({ scenario, dimmerLevel, lang, rippleUv });
      panelDirtyRef.current = false;
      if (phoneChanged) {
        phoneTex.update({ scenario, dimmerLevel, lang });
        phoneDirtyRef.current = false;
      }
    }
  }, [panelTex, phoneTex, scenario, dimmerLevel, lang, rippleUv]);

  // Load photorealistic Blender CAD mimipanel_suite.glb
  useEffect(() => {
    let cancelled = false;
    let loadedGroup: THREE.Group | null = null;
    const clonedMats: THREE.Material[] = [];
    const clonedTexs: THREE.Texture[] = [];

    loadDracoGlb('models/mimipanel_suite.glb')
      .then((group) => {
        if (cancelled) {
          disposeObject3D(group);
          return;
        }

        loadedGroup = group;

        let foundWallMat: THREE.MeshStandardMaterial | null = null;
        let foundHaloMat: THREE.MeshStandardMaterial | null = null;

        group.traverse((obj) => {
          if (!(obj instanceof THREE.Mesh)) return;

          if (obj.name === 'MiMiPanel_Screen') {
            obj.material = panelScreenMat;
            return;
          }
          if (obj.name === 'Phone_Screen') {
            obj.material = phoneScreenMat;
            return;
          }

          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          for (const mat of mats) {
            if (!mat) continue;
            if (mat.name === 'Wall_Microcement_Warm' && isStandardMat(mat) && !foundWallMat) {
              foundWallMat = mat;
            }
            if (mat.name === 'MiMiPanel_Halo_Mat' && isStandardMat(mat) && !foundHaloMat) {
              foundHaloMat = mat;
            }
          }

          if (!mats.some((m) => m?.transparent)) {
            obj.castShadow = true;
            obj.receiveShadow = true;
          }
        });

        // Build seamless tiled surround material cloned from Wall_Microcement_Warm
        let surroundMat: THREE.Material | null = null;
        if (foundWallMat) {
          const baseWall = foundWallMat as THREE.MeshStandardMaterial;
          const cloned = baseWall.clone();
          const cloneTiled = (src: THREE.Texture | null): THREE.Texture | null => {
            if (!src) return null;
            const t = src.clone();
            t.wrapS = THREE.RepeatWrapping;
            t.wrapT = THREE.RepeatWrapping;
            t.needsUpdate = true;
            clonedTexs.push(t);
            return t;
          };
          cloned.map = cloneTiled(baseWall.map);
          cloned.normalMap = cloneTiled(baseWall.normalMap);
          cloned.roughnessMap = cloneTiled(baseWall.roughnessMap);
          if (cloned.normalScale) {
            cloned.normalScale = new THREE.Vector2(0.32, 0.32);
          }
          cloned.roughness = 0.94;
          cloned.needsUpdate = true;
          clonedMats.push(cloned);
          surroundMat = cloned;
        }

        const switchKeys: SuiteRigRefs['switchKeys'] = [null, null, null, null];
        const switchLedMats: SuiteRigRefs['switchLedMats'] = [null, null, null, null];

        for (let i = 0; i < 4; i++) {
          const keyObj = group.getObjectByName(`Switch_Key_${i}`);
          if (keyObj) {
            switchKeys[i] = { obj: keyObj, restZ: keyObj.position.z };
          }
          const ledObj = group.getObjectByName(`Switch_Led_${i}`);
          if (ledObj instanceof THREE.Mesh && !Array.isArray(ledObj.material)) {
            // Clone material per LED so all 4 keys animate independently
            const cloned = ledObj.material.clone();
            clonedMats.push(cloned);
            ledObj.material = cloned;
            if (isStandardMat(cloned)) {
              switchLedMats[i] = cloned;
            }
          }
        }

        rigRef.current = {
          haloMat: foundHaloMat,
          switchKeys,
          switchLedMats,
        };

        setBackdropMat(surroundMat);
        setSuiteScene(group);
        gl.shadowMap.needsUpdate = true;
        window.dispatchEvent(
          new CustomEvent('mmsmart:glb-loaded', { detail: { name: 'mimipanel_suite.glb' } }),
        );
      })
      .catch((err) => {
        if (!cancelled) {
          console.error('[MiMiPanelAct] Failed to load models/mimipanel_suite.glb:', err);
        }
      });

    return () => {
      cancelled = true;
      rigRef.current = {
        haloMat: null,
        switchKeys: [null, null, null, null],
        switchLedMats: [null, null, null, null],
      };
      if (loadedGroup) {
        // Detach shared screen materials before disposeObject3D
        const pScreen = loadedGroup.getObjectByName('MiMiPanel_Screen');
        if (pScreen instanceof THREE.Mesh && pScreen.material === panelScreenMat) {
          pScreen.material = new THREE.MeshBasicMaterial();
        }
        const phScreen = loadedGroup.getObjectByName('Phone_Screen');
        if (phScreen instanceof THREE.Mesh && phScreen.material === phoneScreenMat) {
          phScreen.material = new THREE.MeshBasicMaterial();
        }
        disposeObject3D(loadedGroup);
      }
      for (const m of clonedMats) m.dispose();
      for (const t of clonedTexs) t.dispose();
      setBackdropMat(null);
      setSuiteScene(null);
    };
  }, [gl, panelScreenMat, phoneScreenMat]);

  // Dispose shared CanvasTextures & materials on unmount
  useEffect(() => {
    return () => {
      panelScreenMat.dispose();
      phoneScreenMat.dispose();
      panelTex.dispose();
      phoneTex.dispose();
    };
  }, [panelScreenMat, phoneScreenMat, panelTex, phoneTex]);

  // Cleanup timer & cursor on unmount
  useEffect(() => {
    return () => {
      if (rippleTimerRef.current !== null) {
        window.clearTimeout(rippleTimerRef.current);
      }
      if (hoveredRef.current) {
        document.body.style.cursor = 'auto';
        hoveredRef.current = false;
      }
    };
  }, []);

  const triggerRipple = useCallback((u: number, v: number) => {
    setRippleUv([u, v]);
    if (rippleTimerRef.current !== null) {
      window.clearTimeout(rippleTimerRef.current);
    }
    rippleTimerRef.current = window.setTimeout(() => {
      setRippleUv(null);
      rippleTimerRef.current = null;
    }, 380);
  }, []);

  const handlePointerMove = useCallback((e: ThreeEvent<PointerEvent>) => {
    const name = e.object.name;
    if (name === 'MiMiPanel_Screen' && e.uv) {
      e.stopPropagation();
      const hit = hitTestMiMiPanel(e.uv.x, e.uv.y);
      const wantPointer = Boolean(hit);
      if (hoveredRef.current !== wantPointer) {
        document.body.style.cursor = wantPointer ? 'pointer' : 'auto';
        hoveredRef.current = wantPointer;
      }
      return;
    }

    const keyIdx = parseSwitchKeyIndex(name);
    if (keyIdx >= 0) {
      e.stopPropagation();
      if (!hoveredRef.current) {
        document.body.style.cursor = 'pointer';
        hoveredRef.current = true;
      }
      return;
    }

    if (hoveredRef.current) {
      document.body.style.cursor = 'auto';
      hoveredRef.current = false;
    }
  }, []);

  const handlePointerOut = useCallback(() => {
    if (hoveredRef.current) {
      document.body.style.cursor = 'auto';
      hoveredRef.current = false;
    }
  }, []);

  const handleClick = useCallback(
    (e: ThreeEvent<MouseEvent>) => {
      const name = e.object.name;
      if (name === 'MiMiPanel_Screen' && e.uv) {
        e.stopPropagation();
        const hit = hitTestMiMiPanel(e.uv.x, e.uv.y);
        if (!hit) return;
        triggerRipple(e.uv.x, e.uv.y);
        if (hit.kind === 'scenario') {
          worldStore.setScenario(hit.id);
        } else {
          worldStore.setDimmerLevel(hit.level);
        }
        return;
      }

      const keyIdx = parseSwitchKeyIndex(name);
      if (keyIdx >= 0) {
        e.stopPropagation();
        keyPressRef.current[keyIdx] = 1.0;
        worldStore.setScenario(SWITCH_KEY_SCENARIOS[keyIdx]);
      }
    },
    [triggerRipple],
  );

  useFrame((state, rawDelta) => {
    if (!rootRef.current || !rootRef.current.visible) return;

    // Flush deferred CanvasTexture redraws the instant Act 4 enters view
    if (panelDirtyRef.current) {
      panelTex.update(latestUiRef.current);
      panelDirtyRef.current = false;
    }
    if (phoneDirtyRef.current) {
      const { scenario: s, dimmerLevel: d, lang: l } = latestUiRef.current;
      phoneTex.update({ scenario: s, dimmerLevel: d, lang: l });
      phoneDirtyRef.current = false;
    }

    const p = scrollProgressRef.current;
    // Show flush microcement wall surround strictly while villa.glb is culled in Act 4 close-up
    if (backdropGroupRef.current) {
      const showBackdrop = p >= 0.595 && p <= 0.685;
      if (backdropGroupRef.current.visible !== showBackdrop) {
        backdropGroupRef.current.visible = showBackdrop;
      }
    }

    const dt = Math.min(rawDelta, 0.05);
    const t = reducedMotion ? 0 : state.clock.elapsedTime;
    const storeState = worldStore.getState();
    const activeScenario = SCENARIOS[storeState.scenario];
    const isLeak = activeScenario.leakActive;
    const rig = rigRef.current;

    // 1. Rear MiMiPanel_Halo + grazing wall light synced to active scenario & dimmerLevel
    targetHaloColor.set(activeScenario.accentHex);
    if (reducedMotion) {
      haloColorRef.current.copy(targetHaloColor);
    } else {
      haloColorRef.current.lerp(targetHaloColor, 1 - Math.exp(-5.5 * dt));
    }

    const alarmPulse = isLeak && !reducedMotion ? 0.72 + 0.48 * Math.sin(t * 10.0) : 1.0;
    const haloIntensity = (1.1 + 1.8 * storeState.dimmerLevel) * alarmPulse;

    if (rig.haloMat) {
      rig.haloMat.emissive.copy(haloColorRef.current);
      rig.haloMat.color.copy(haloColorRef.current);
      rig.haloMat.emissiveIntensity = haloIntensity;
    }

    if (wallLightRef.current) {
      wallLightRef.current.color.copy(haloColorRef.current);
      wallLightRef.current.intensity = (0.75 + 0.65 * storeState.dimmerLevel) * alarmPulse;
    }

    // 2. Designer 4-key switch LED indicators & tactile key spring-back
    const activeKeyIdx = SWITCH_KEY_SCENARIOS.indexOf(storeState.scenario);
    for (let i = 0; i < 4; i++) {
      const keyEntry = rig.switchKeys[i];
      if (keyEntry) {
        const press = keyPressRef.current[i];
        if (press > 0.001) {
          keyPressRef.current[i] = reducedMotion
            ? 0
            : THREE.MathUtils.damp(press, 0, 14.0, dt);
          keyEntry.obj.position.z = keyEntry.restZ - keyPressRef.current[i] * KEY_PRESS_DEPTH;
        } else if (keyEntry.obj.position.z !== keyEntry.restZ) {
          keyEntry.obj.position.z = keyEntry.restZ;
        }
      }

      const ledMat = rig.switchLedMats[i];
      if (ledMat) {
        if (isLeak) {
          const blink = reducedMotion ? 1 : 0.35 + 0.65 * Math.abs(Math.sin(t * 7.5));
          ledMat.emissive.copy(ALARM_RED_COLOR);
          ledMat.color.copy(ALARM_RED_COLOR);
          ledMat.emissiveIntensity = 3.6 * blink;
        } else if (i === activeKeyIdx) {
          ledColorTmp.copy(WARM_ACTIVE_COLOR).lerp(haloColorRef.current, 0.35);
          ledMat.emissive.copy(ledColorTmp);
          ledMat.color.copy(ledColorTmp);
          ledMat.emissiveIntensity = 3.2;
        } else {
          ledMat.emissive.copy(STANDBY_LED_COLOR);
          ledMat.color.copy(STANDBY_LED_COLOR);
          ledMat.emissiveIntensity = 0.45;
        }
      }
    }
  });

  return (
    <group
      ref={rootRef}
      position={[MIMIPANEL_MOUNT[0], MIMIPANEL_MOUNT[1], MIMIPANEL_MOUNT[2]]}
      name="mimipanel-act"
    >
      {suiteScene && (
        <primitive
          object={suiteScene}
          onClick={handleClick}
          onPointerMove={handlePointerMove}
          onPointerOut={handlePointerOut}
        />
      )}

      {/* Seamless flush warm microcement surround panels strictly while villa is culled in Act 4 [0.595..0.685] */}
      {backdropMat && (
        <group
          ref={backdropGroupRef}
          position={[0, 0, -0.0005]}
          visible={false}
          name="mimipanel-wall-extension"
        >
          <mesh geometry={surroundGeoms.left} material={backdropMat} receiveShadow />
          <mesh geometry={surroundGeoms.right} material={backdropMat} receiveShadow />
          <mesh geometry={surroundGeoms.top} material={backdropMat} receiveShadow />
          <mesh geometry={surroundGeoms.bottom} material={backdropMat} receiveShadow />
        </group>
      )}

      {/* Soft grazing wall PointLight (shadow-free) */}
      <pointLight
        ref={wallLightRef}
        position={[0, 0.28, 0.72]}
        intensity={1.1}
        distance={3.8}
        decay={2}
        castShadow={false}
      />
    </group>
  );
}
