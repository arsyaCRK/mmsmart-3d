import * as THREE from 'three';
import { PALETTE } from './palette';

export type ClimateFlowVariant = 'floor' | 'hvac';

const COMMON_NOISE_GLSL = /* glsl */ `
float mmHash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float mmValueNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = mmHash21(i);
  float b = mmHash21(i + vec2(1.0, 0.0));
  float c = mmHash21(i + vec2(0.0, 1.0));
  float d = mmHash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float mmFbm3(vec2 p) {
  float v = 0.0;
  float amp = 0.52;
  for (int i = 0; i < 3; i++) {
    v += amp * mmValueNoise(p);
    p = p * 2.03 + vec2(17.1, 31.7);
    amp *= 0.5;
  }
  return v;
}
`;

/**
 * 1. Architectural Twilight Sky Dome with anti-banding dithering, warm horizon
 *    atmospheric glow, and subtle elevation-masked starfield.
 */
export function createSkyDomeMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      uTopColor: { value: new THREE.Color('#080D16') },
      uHorizonColor: { value: new THREE.Color('#172235') },
      uGlowColor: { value: new THREE.Color(PALETTE.warm500) },
      uTime: { value: 0 },
      uStarIntensity: { value: 0.4 },
      uAlarmMix: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldDir;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uTopColor;
      uniform vec3 uHorizonColor;
      uniform vec3 uGlowColor;
      uniform float uTime;
      uniform float uStarIntensity;
      uniform float uAlarmMix;
      varying vec3 vWorldDir;

      ${COMMON_NOISE_GLSL}

      void main() {
        vec3 dir = normalize(vWorldDir);
        float elev = clamp(dir.y, -0.25, 1.0);

        // Smooth architectural twilight sky ramp
        float skyT = smoothstep(-0.08, 0.68, elev);
        vec3 col = mix(uHorizonColor, uTopColor, pow(max(skyT, 1e-4), 0.78));

        // Ground skirt fade into deep void below horizon
        float groundT = smoothstep(0.02, -0.22, elev);
        col = mix(col, vec3(0.027, 0.039, 0.059), groundT);

        // Warm horizon atmospheric glow band
        float hDelta = (elev - 0.04) * 6.5;
        float horizonBand = exp(-(hDelta * hDelta));
        float azimuthFocus = 0.55 + 0.45 * smoothstep(-0.4, 0.9, -dir.z * 0.6 + dir.x * 0.4);
        col += uGlowColor * horizonBand * azimuthFocus * (0.14 + uAlarmMix * 0.10);

        // Subtle high-altitude starfield (fades out in morning via uStarIntensity)
        if (uStarIntensity > 0.01 && elev > 0.08) {
          vec2 starUv = vec2(atan(dir.z, dir.x + 1e-6) * 28.0, asin(clamp(dir.y, -1.0, 1.0)) * 56.0);
          vec2 cell = floor(starUv);
          vec2 local = fract(starUv) - 0.5;
          float rnd = mmHash21(cell);
          if (rnd > 0.965) {
            float d = length(local);
            float twinkle = 0.65 + 0.35 * sin(uTime * 1.4 + rnd * 90.0);
            float star = smoothstep(0.18, 0.02, d) * twinkle * smoothstep(0.08, 0.38, elev);
            col += vec3(0.82, 0.89, 1.0) * star * uStarIntensity * 0.75;
          }
        }

        // Anti-banding triangular screen-space dithering (~1.5 LSB)
        float dither = (mmHash21(gl_FragCoord.xy) - 0.5) / 220.0;
        col += vec3(dither);

        gl_FragColor = vec4(max(col, 0.0), 1.0);
      }
    `,
  });
}

/**
 * 2. Volumetric Track Spotlight Cone (AdditiveBlending, soft Fresnel + axial falloff).
 */
export function createVolumetricBeamMaterial(colorHex: string = PALETTE.warm500): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uIntensity: { value: 1.0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewDir;

      void main() {
        vUv = uv;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vNormalView = normalize(normalMatrix * normal);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uIntensity;
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewDir;

      void main() {
        // vUv.y = 1 near ceiling fixture, 0 at floor base
        float topSoft = smoothstep(1.0, 0.88, vUv.y);
        float bottomFade = smoothstep(0.0, 0.65, vUv.y);
        float axial = topSoft * pow(max(bottomFade, 1e-4), 1.45);

        // Soft grazing edge fade so cone silhouettes never look hard
        float ndotv = abs(dot(normalize(vNormalView), normalize(vViewDir)));
        float edgeSoft = pow(max(clamp(ndotv, 0.0, 1.0), 1e-4), 1.75);

        // Slight luminous core near apex
        float coreBoost = 1.0 + 0.55 * smoothstep(0.55, 0.95, vUv.y);

        float alpha = axial * edgeSoft * coreBoost * clamp(uIntensity, 0.0, 2.5) * 0.24;
        if (alpha < 0.002) discard;

        vec3 col = uColor * (0.9 + 0.3 * vUv.y);
        gl_FragColor = vec4(col * alpha, alpha);
      }
    `,
  });
}

/**
 * 3. Bidirectional CAN/i3 Telemetry Pulse Shader for TubeGeometry bus lines.
 */
export function createCanPulseMaterial(colorHex: string = PALETTE.cyan400): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uSpeed: { value: 1.0 },
      uRepeat: { value: 3.5 },
      uColor: { value: new THREE.Color(colorHex) },
      uAlarmMix: { value: 0 },
      uAlarmColor: { value: new THREE.Color(PALETTE.alarm500) },
      uOpacity: { value: 0.92 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewDir;

      void main() {
        vUv = uv;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vNormalView = normalize(normalMatrix * normal);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uSpeed;
      uniform float uRepeat;
      uniform vec3 uColor;
      uniform float uAlarmMix;
      uniform vec3 uAlarmColor;
      uniform float uOpacity;

      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewDir;

      void main() {
        float t = uTime * uSpeed;

        // Primary forward telemetry frame packet
        float phaseFwd = fract(vUv.x * uRepeat - t * 0.65);
        float distFwd = abs(phaseFwd - 0.5) * 11.5;
        float pulseFwd = exp(-(distFwd * distFwd));

        // Secondary reverse ACK packet (CAN/i3 bidirectional)
        float phaseRev = fract(vUv.x * (uRepeat * 0.72) + t * 0.48 + 0.35);
        float distRev = abs(phaseRev - 0.5) * 14.0;
        float pulseRev = exp(-(distRev * distRev)) * 0.65;

        // Subtle alarm strobe modulation during leak
        float alarmBeat = 0.75 + 0.25 * sin(uTime * 11.0);
        float alarmFactor = clamp(uAlarmMix, 0.0, 1.0);

        vec3 baseCol = mix(uColor, uAlarmColor, alarmFactor);
        vec3 coreWhite = mix(vec3(0.85, 0.97, 1.0), vec3(1.0, 0.82, 0.82), alarmFactor);

        float ndotv = clamp(abs(dot(normalize(vNormalView), normalize(vViewDir))), 0.0, 1.0);
        float tubeCore = 0.45 + 0.55 * pow(max(ndotv, 1e-4), 0.8);

        float packetEnergy = clamp(pulseFwd + pulseRev, 0.0, 1.35);
        float energy = (0.18 + packetEnergy * 1.15) * mix(1.0, alarmBeat, alarmFactor);

        vec3 col = mix(baseCol, coreWhite, clamp(packetEnergy * 0.55, 0.0, 0.75));
        float alpha = clamp(energy * tubeCore * uOpacity, 0.0, 1.0);

        gl_FragColor = vec4(col * (0.85 + packetEnergy * 0.9), alpha);
      }
    `,
  });
}

/**
 * 4. Nocturnal Terrace Reflecting Water & Leak Ripple Shader.
 */
export function createWaterMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uWarmColor: { value: new THREE.Color(PALETTE.warm500) },
      uSkyColor: { value: new THREE.Color('#172235') },
      uWarmIntensity: { value: 0.85 },
      uAlarmMix: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vViewDir;

      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vViewDir = normalize(cameraPosition - wp.xyz);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uWarmColor;
      uniform vec3 uSkyColor;
      uniform float uWarmIntensity;
      uniform float uAlarmMix;

      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vViewDir;

      void main() {
        vec2 p = vUv * vec2(12.0, 8.0);
        float t = uTime * 0.85;

        // Analytic multi-wave surface ripple derivatives
        float w1 = sin(p.x * 2.1 + t * 1.15 + sin(p.y * 1.4 - t * 0.7) * 0.6);
        float w2 = cos(p.y * 3.3 - t * 1.35 + p.x * 0.8);
        float w3 = sin((p.x - p.y) * 4.2 + t * 0.9);
        float wave = (w1 * 0.45 + w2 * 0.35 + w3 * 0.20);

        // Perturbed normal for grazing sky & interior window reflections
        vec3 n = normalize(vec3(
          (w1 - w3) * 0.055,
          1.0,
          (w2 + w3) * 0.065
        ));

        vec3 V = normalize(vViewDir);
        float invNdotV = 1.0 - clamp(dot(n, V), 0.0, 1.0);
        float fresnel = invNdotV * invNdotV * invNdotV;

        // Detect morning vs evening/night from linear uSkyColor luminance
        float skyLuma = dot(uSkyColor, vec3(0.2126, 0.7152, 0.0722));
        float dayMix = smoothstep(0.022, 0.045, skyLuma);

        // 5-star illuminated architectural basin (evening sapphire-teal -> morning azure)
        vec3 deepWater = mix(vec3(0.067, 0.282, 0.400), vec3(0.106, 0.427, 0.580), dayMix);
        vec3 litBasin = mix(vec3(0.118, 0.420, 0.541), vec3(0.227, 0.608, 0.753), dayMix);

        // Subtle underwater LED cove glow + animated caustics
        float edgeDist = min(min(vUv.x, 1.0 - vUv.x), min(vUv.y, 1.0 - vUv.y));
        float coveLed = smoothstep(0.24, 0.02, edgeDist) * (0.48 + 0.22 * uWarmIntensity);
        float causticA = 0.5 + 0.5 * sin(p.x * 3.1 + p.y * 2.4 + t * 1.4);
        float causticB = 0.5 + 0.5 * cos(p.x * 2.3 - p.y * 3.7 - t * 1.15);
        float caustics = pow(max(causticA * causticB, 1e-4), 1.6);

        vec3 basinCol = mix(deepWater, litBasin, clamp(0.32 + caustics * 0.48 + coveLed * 0.55, 0.0, 1.0));
        vec3 skySrgb = pow(max(uSkyColor, vec3(0.0)), vec3(0.4545));
        vec3 skyRefl = mix(litBasin * 0.95, max(skySrgb * 1.15, litBasin), fresnel);

        // Shimmering architectural reflections near villa edge (vUv.y near 0..0.6)
        float houseProximity = smoothstep(1.0, 0.08, vUv.y);
        float windowCols = 0.5 + 0.5 * sin(vUv.x * 16.0 + wave * 1.3);
        float wCrest = clamp(0.5 + 0.5 * wave, 0.0, 1.0);
        float shimmer = pow(max(wCrest, 1e-4), 2.4);
        vec3 warmReflection = uWarmColor * houseProximity * (0.26 + 0.74 * windowCols) * (0.42 + 0.80 * shimmer) * uWarmIntensity;

        // Concentric leak ripple ring when used in WLS4 wet-zone alarm mode (alarmMix > 0.5)
        float alarmMix = clamp(uAlarmMix, 0.0, 1.0);
        float puddleMode = smoothstep(0.45, 0.75, alarmMix);
        float radialDist = length(vUv - vec2(0.5));
        float concentric = 0.5 + 0.5 * sin(radialDist * 38.0 - uTime * 5.2);
        float ringMask = smoothstep(0.50, 0.05, radialDist);
        vec3 leakTint = mix(vec3(0.15, 0.62, 0.95), vec3(0.94, 0.27, 0.27), 0.55 + 0.45 * concentric);

        vec3 col = mix(basinCol, skyRefl, 0.18 + 0.52 * fresnel) + warmReflection * 0.48;
        // Urgent crimson reflection on infinity pool during leak alert (alarmMix ~ 0.24)
        vec3 poolAlarmCol = mix(vec3(0.48, 0.14, 0.20), vec3(0.86, 0.25, 0.26), 0.35 + 0.65 * wCrest);
        col = mix(col, poolAlarmCol, clamp(alarmMix * 2.1, 0.0, 0.62) * (1.0 - puddleMode));
        // Concentric wet-zone leak rings on WLS4 tile podium (alarmMix = 1.0)
        col = mix(col, leakTint * (0.55 + 0.55 * concentric), puddleMode * 0.82);

        // Crisp specular glint on wave crests
        float wc2 = wCrest * wCrest;
        float wc4 = wc2 * wc2;
        float glint = (wc4 * wc4) * (0.24 + 0.46 * max(uWarmIntensity, dayMix));
        col += mix(uWarmColor, vec3(0.90, 0.98, 1.0), 0.55) * glint * 0.45;

        float baseAlpha = mix(0.94, ringMask * 0.85, puddleMode);
        gl_FragColor = vec4(col, baseAlpha);
      }
    `,
  });
}

/**
 * 5. Living Bio-Fireplace Flame Shader (layered noise blackbody tongues).
 */
export function createFireplaceMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uIntensity: { value: 1.0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uIntensity;
      varying vec2 vUv;

      ${COMMON_NOISE_GLSL}

      void main() {
        if (uIntensity <= 0.005) discard;

        vec2 uv = vUv;
        float t = uTime * 2.1;

        // Horizontal ribbon profile (wide linear bio-fireplace burner)
        float edgeMask = smoothstep(0.0, 0.14, uv.x) * smoothstep(1.0, 0.86, uv.x);

        // Rising turbulent noise layers
        float n1 = mmFbm3(vec2(uv.x * 7.5, uv.y * 3.4 - t * 1.15));
        float n2 = mmFbm3(vec2(uv.x * 13.0 + 4.2, uv.y * 5.2 - t * 1.75));
        float turb = n1 * 0.65 + n2 * 0.35;

        // Flame envelope rises higher when uIntensity is stronger
        float flameHeight = (0.35 + 0.62 * clamp(uIntensity, 0.0, 1.4)) * (0.65 + 0.55 * turb);
        float shape = smoothstep(flameHeight, 0.02, uv.y) * smoothstep(0.0, 0.12, uv.y) * edgeMask;

        // Blackbody color gradient: white-gold base -> amber mid -> ember crimson tip
        vec3 colEmber = vec3(0.86, 0.24, 0.05);
        vec3 colAmber = vec3(1.00, 0.58, 0.16);
        vec3 colCore = vec3(1.00, 0.94, 0.76);

        float heat = clamp(shape * (1.15 - uv.y * 0.55), 0.0, 1.0);
        vec3 col = mix(colEmber, colAmber, smoothstep(0.10, 0.52, heat));
        col = mix(col, colCore, smoothstep(0.58, 0.92, heat));

        // Subtle blue-violet alcohol burner base line
        float burnerBase = smoothstep(0.14, 0.02, uv.y) * edgeMask * 0.35;
        col = mix(col, vec3(0.35, 0.58, 1.0), burnerBase * 0.45);

        float alpha = clamp(shape * clamp(uIntensity, 0.0, 1.25), 0.0, 1.0);
        if (alpha < 0.01) discard;

        gl_FragColor = vec4(col * (1.1 + heat * 0.65), alpha);
      }
    `,
  });
}

/**
 * 6. Motorized Blackout Curtain Fabric Shader (vertex pleats + uOpen retraction).
 *    `uSide`: -1.0 anchors left edge (retracts left), +1.0 anchors right edge (retracts right).
 */
export function createCurtainFabricMaterial(colorHex: string = '#1C2432'): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    transparent: false,
    uniforms: {
      uOpen: { value: 0.35 },
      uTime: { value: 0 },
      uColor: { value: new THREE.Color(colorHex) },
      uWarmGlow: { value: 0.35 },
      uWarmColor: { value: new THREE.Color(PALETTE.warm500) },
      uSide: { value: -1.0 },
      uHalfWidth: { value: 1.97 },
    },
    vertexShader: /* glsl */ `
      uniform float uOpen;
      uniform float uTime;
      uniform float uSide;
      uniform float uHalfWidth;

      varying vec2 vUv;
      varying float vFold;
      varying vec3 vNormalView;
      varying vec3 vViewDir;

      void main() {
        vUv = uv;
        vec3 pos = position;

        float openAmt = clamp(uOpen, 0.0, 1.0);
        // Scale width smoothly toward the anchored cornice side (leaves neat bunched stack ~18%)
        float widthScale = mix(1.0, 0.18, openAmt);
        float anchorUv = uSide < 0.0 ? 0.0 : 1.0;
        float relUv = uv.x - anchorUv;

        // Recover exact plane half-width without discontinuity at center column (uv.x == 0.5)
        float halfW = abs(uv.x - 0.5) > 0.001
          ? abs(pos.x / (uv.x - 0.5)) * 0.5
          : uHalfWidth;
        float anchorX = uSide < 0.0 ? -halfW : halfW;
        pos.x = anchorX + (pos.x - anchorX) * widthScale;

        // Pleat depth intensifies as fabric gathers
        float pleatFreq = 26.0;
        float pleatAmp = mix(0.048, 0.125, openAmt) * (0.35 + 0.65 * (1.0 - uv.y));
        float wave = sin(relUv * pleatFreq + uSide * 0.6);
        float sway = sin(uTime * 0.75 + uv.x * 5.0 - uv.y * 2.0) * 0.012 * (1.0 - uv.y);
        pos.z += wave * pleatAmp + sway;

        vFold = wave;

        // Approximate pleated normal in view space
        vec3 pleatedNormal = normalize(normal + vec3(cos(relUv * pleatFreq) * 0.42, 0.0, 0.0));
        vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
        vNormalView = normalize(normalMatrix * pleatedNormal);
        vViewDir = normalize(-mvPos.xyz);

        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uWarmGlow;
      uniform vec3 uWarmColor;

      varying vec2 vUv;
      varying float vFold;
      varying vec3 vNormalView;
      varying vec3 vViewDir;

      void main() {
        // Subtle woven linen grain
        float weave = 0.96 + 0.04 * sin(vUv.x * 240.0) * sin(vUv.y * 340.0);

        // Soft fold shading + top cornice ambient occlusion
        float foldLight = 0.72 + 0.28 * vFold;
        float topAO = smoothstep(1.0, 0.86, vUv.y) * 0.25 + 0.75;

        // Grazing warm subsurface glow from living room lighting
        float ndotv = clamp(abs(dot(normalize(vNormalView), normalize(vViewDir))), 0.0, 1.0);
        float rim = pow(max(1.0 - ndotv, 1e-4), 2.2);

        vec3 col = uColor * foldLight * topAO * weave;
        col += uWarmColor * clamp(uWarmGlow, 0.0, 1.8) * (0.08 + 0.34 * rim + 0.10 * max(vFold, 0.0));

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}

/**
 * 7. Climate Layer Shader:
 *    - 'floor': luminous hydronic underfloor serpentine pipe loops under oak parquet
 *    - 'hvac': silky laminar cooled-air ribbons descending from ceiling diffuser
 */
export function createClimateFlowMaterial(variant: ClimateFlowVariant): THREE.ShaderMaterial {
  const isFloor = variant === 'floor';
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uIntensity: { value: isFloor ? 0.8 : 0.55 },
      uColorA: { value: new THREE.Color(isFloor ? '#FF6B35' : PALETTE.cyan400) },
      uColorB: { value: new THREE.Color(isFloor ? PALETTE.warm500 : '#9AE6FF') },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: isFloor
      ? /* glsl */ `
      uniform float uTime;
      uniform float uIntensity;
      uniform vec3 uColorA;
      uniform vec3 uColorB;
      varying vec2 vUv;

      void main() {
        float intensity = clamp(uIntensity, 0.0, 2.0);
        if (intensity <= 0.01) discard;

        // Margin inside room perimeter
        float marginX = smoothstep(0.03, 0.09, vUv.x) * smoothstep(0.97, 0.91, vUv.x);
        float marginY = smoothstep(0.04, 0.10, vUv.y) * smoothstep(0.96, 0.90, vUv.y);
        float bounds = marginX * marginY;

        // Procedural serpentine underfloor heating pipe loops (6 parallel runs + U-turns)
        float loops = 6.0;
        float yScaled = vUv.y * loops;
        float rowIndex = floor(yScaled);
        float rowFrac = fract(yScaled);

        // Straight horizontal pipe runs
        float inStraight = smoothstep(0.10, 0.14, vUv.x) * smoothstep(0.90, 0.86, vUv.x);
        float straightDist = abs(rowFrac - 0.5) * 13.0;
        float pipeStraight = exp(-(straightDist * straightDist)) * inStraight;

        // Alternating left/right U-bends connecting adjacent rows
        float isEven = mod(rowIndex, 2.0);
        vec2 bendCenter = vec2(isEven < 0.5 ? 0.88 : 0.12, (rowIndex + 1.0) / loops);
        float bendRadius = 0.5 / loops;
        vec2 dBend = vec2((vUv.x - bendCenter.x) * 0.42, vUv.y - bendCenter.y);
        float bendDist = abs(length(dBend) - bendRadius) * 75.0;
        float sideMask = isEven < 0.5 ? step(0.86, vUv.x) : step(vUv.x, 0.14);
        float notLast = step(rowIndex, loops - 1.5);
        float pipeBend = exp(-(bendDist * bendDist)) * sideMask * notLast;

        float pipeMask = clamp(max(pipeStraight, pipeBend), 0.0, 1.0);

        // Traveling hydronic thermal pulse along serpentine path
        float dirSign = isEven < 0.5 ? 1.0 : -1.0;
        float pathParam = (rowIndex + (dirSign > 0.0 ? vUv.x : (1.0 - vUv.x))) / loops;
        float flowWave = 0.55 + 0.45 * sin(pathParam * 18.0 - uTime * 2.4);

        // Soft radiant floor warmth aura
        float radiantGlow = bounds * 0.14 * (0.75 + 0.25 * sin(vUv.x * 6.0 + vUv.y * 6.0 - uTime * 1.1));

        vec3 col = mix(uColorA, uColorB, clamp(pathParam * 0.65 + flowWave * 0.35, 0.0, 1.0));
        float alpha = clamp((pipeMask * (0.55 + 0.45 * flowWave) + radiantGlow) * intensity * 0.68, 0.0, 0.95);
        if (alpha < 0.005) discard;

        gl_FragColor = vec4(col * (0.95 + pipeMask * 0.55), alpha);
      }
    `
      : /* glsl */ `
      uniform float uTime;
      uniform float uIntensity;
      uniform vec3 uColorA;
      uniform vec3 uColorB;
      varying vec2 vUv;

      void main() {
        float intensity = clamp(uIntensity, 0.0, 2.0);
        if (intensity <= 0.01) discard;

        // Soft entrance/exit taper along stream direction vUv.x
        float streamFade = smoothstep(0.0, 0.18, vUv.x) * smoothstep(1.0, 0.72, vUv.x);
        float crossFade = smoothstep(0.0, 0.22, vUv.y) * smoothstep(1.0, 0.78, vUv.y);

        // Layered aerodynamic laminar streamlines
        float s1 = 0.5 + 0.5 * sin(vUv.x * 14.0 - uTime * 2.8 + sin(vUv.y * 6.2831) * 0.6);
        float s2 = 0.5 + 0.5 * sin(vUv.x * 24.0 - uTime * 4.1 + vUv.y * 12.566);
        float lanes = pow(max(0.5 + 0.5 * sin(vUv.y * 18.8495), 1e-4), 2.2);

        float ribbon = (0.30 + 0.70 * (s1 * s1)) * (0.55 + 0.45 * s2) * (0.45 + 0.55 * lanes);
        vec3 col = mix(uColorA, uColorB, s1 * 0.7);
        float alpha = clamp(ribbon * streamFade * crossFade * intensity * 0.58, 0.0, 0.85);
        if (alpha < 0.004) discard;

        gl_FragColor = vec4(col * 1.15, alpha);
      }
    `,
  });
}

/**
 * 8. Architectural X-Ray Fresnel Shell for Act 5 Ecosystem Scan.
 */
export function createXRayFresnelMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uXRayMix: { value: 0 },
      uColor: { value: new THREE.Color(PALETTE.cyan400) },
      uAlarmMix: { value: 0 },
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      varying vec3 vWorldPos;

      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vec4 mvPos = viewMatrix * wp;
        vNormalView = normalize(normalMatrix * normal);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uXRayMix;
      uniform vec3 uColor;
      uniform float uAlarmMix;
      uniform float uTime;

      varying vec3 vNormalView;
      varying vec3 vViewDir;
      varying vec3 vWorldPos;

      void main() {
        float mixAmt = clamp(uXRayMix, 0.0, 1.0);
        if (mixAmt <= 0.005) discard;

        float ndotv = clamp(abs(dot(normalize(vNormalView), normalize(vViewDir))), 0.0, 1.0);
        float fresnel = pow(max(1.0 - ndotv, 1e-4), 2.4);

        // Subtle architectural blueprint horizontal scanline + elevation grid
        float scanPos = fract(uTime * 0.14) * 10.0 - 3.2;
        float scanDelta = (vWorldPos.y - scanPos) * 1.9;
        float scanBand = exp(-(scanDelta * scanDelta)) * 0.34;
        float gridY = smoothstep(0.955, 1.0, abs(sin(vWorldPos.y * 6.2831)));
        float gridX = smoothstep(0.975, 1.0, abs(sin(vWorldPos.x * 3.1415)));
        float blueprint = max(gridY, gridX) * 0.13;

        vec3 alarmCol = vec3(0.937, 0.267, 0.267); // #EF4444
        float alarmFactor = clamp(uAlarmMix, 0.0, 1.0);
        float alarmDamp = mix(1.0, 0.76, alarmFactor);
        vec3 baseCol = mix(uColor, alarmCol, alarmFactor);
        vec3 col = mix(baseCol * 0.46, baseCol * 0.90, clamp(fresnel + scanBand, 0.0, 1.0)) * alarmDamp;

        float alpha = clamp((0.032 + fresnel * 0.38 + scanBand * 0.16 + blueprint) * mixAmt * alarmDamp, 0.0, 0.55);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}
