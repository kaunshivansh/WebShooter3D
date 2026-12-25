// ShaderEffects.ts — Custom GLSL enhancements for PBR materials and atmospheric surfaces:
//   • Subsurface Scattering (SSS) wrap + backlit translucency
//   • Fresnel Rim Lighting (view-dependent silhouette accent)
//   • Animated Voronoi Water Caustics (chromatic RGB dispersion)
//   • Planar-Reflection Fresnel Water Shader (compatible with Three.js Reflector)
//   • Atmospheric Rayleigh/Mie Scattering Sky Dome with drifting procedural clouds

import * as THREE from 'three';

export interface SSSOptions {
  color: THREE.ColorRepresentation;
  strength?: number;
  power?: number;
  distortion?: number;
  sunDir?: THREE.Vector3;
}

export interface FresnelOptions {
  color: THREE.ColorRepresentation;
  intensity?: number;
  power?: number;
}

const DEFAULT_SUN_DIR = new THREE.Vector3(54, 58, 16).normalize();

/**
 * Enhances a MeshStandardMaterial with combined Subsurface Scattering (SSS) and/or Fresnel Rim Lighting
 * using onBeforeCompile, preserving full PBR shading, normal maps, shadows, fog, and ACES tone mapping.
 */
export function applySurfaceShaderEnhancements(
  mat: THREE.MeshStandardMaterial,
  options: {
    sss?: SSSOptions;
    fresnel?: FresnelOptions;
    cacheKey?: string;
  },
): THREE.MeshStandardMaterial {
  const hasSSS = Boolean(options.sss);
  const hasFresnel = Boolean(options.fresnel);
  if (!hasSSS && !hasFresnel) return mat;

  const sssColor = new THREE.Color(options.sss?.color ?? 0xff7050);
  const sssStrength = options.sss?.strength ?? 0.55;
  const sssPower = options.sss?.power ?? 2.8;
  const sssDistortion = options.sss?.distortion ?? 0.25;
  const sunDir = (options.sss?.sunDir ?? DEFAULT_SUN_DIR).clone().normalize();

  const fresnelColor = new THREE.Color(options.fresnel?.color ?? 0x8ad4ff);
  const fresnelIntensity = options.fresnel?.intensity ?? 0.45;
  const fresnelPower = options.fresnel?.power ?? 3.0;

  const key = options.cacheKey ?? `fx_${hasSSS ? 's' : ''}${hasFresnel ? 'f' : ''}`;
  mat.customProgramCacheKey = () => key;

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uSunDirW = { value: sunDir };
    shader.uniforms.uSssColor = { value: sssColor };
    shader.uniforms.uSssStrength = { value: sssStrength };
    shader.uniforms.uSssPower = { value: sssPower };
    shader.uniforms.uSssDistortion = { value: sssDistortion };
    shader.uniforms.uFresnelColor = { value: fresnelColor };
    shader.uniforms.uFresnelIntensity = { value: fresnelIntensity };
    shader.uniforms.uFresnelPower = { value: fresnelPower };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vFxWorldNormal;
varying vec3 vFxWorldPos;`,
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
vec4 fxWorldPos = vec4( transformed, 1.0 );
#ifdef USE_INSTANCING
  fxWorldPos = instanceMatrix * fxWorldPos;
#endif
fxWorldPos = modelMatrix * fxWorldPos;
vFxWorldPos = fxWorldPos.xyz;
vec3 fxNormal = objectNormal;
#ifdef USE_INSTANCING
  fxNormal = mat3( instanceMatrix ) * fxNormal;
#endif
vFxWorldNormal = normalize( mat3( modelMatrix ) * fxNormal );`,
      );

    let extraFrag = '';
    if (hasSSS) {
      extraFrag += `
  // Subsurface Scattering (wrap diffuse + view-dependent backlit translucency)
  vec3 fxN = normalize( vFxWorldNormal );
  vec3 fxV = normalize( cameraPosition - vFxWorldPos );
  vec3 fxL = normalize( uSunDirW );
  vec3 fxBackH = normalize( fxL + fxN * uSssDistortion );
  float fxTrans = pow( clamp( dot( fxV, -fxBackH ), 0.0, 1.0 ), uSssPower );
  float fxWrap = clamp( ( dot( fxN, fxL ) + 0.5 ) / 1.5, 0.0, 1.0 );
  float fxRimBack = pow( clamp( 1.0 - dot( fxN, fxV ), 0.0, 1.0 ), 2.0 );
  vec3 fxSssContrib = uSssColor * diffuseColor.rgb * ( fxTrans * 0.85 + fxWrap * 0.25 + fxRimBack * 0.22 ) * uSssStrength;
  outgoingLight += fxSssContrib;`;
    }

    if (hasFresnel) {
      extraFrag += `
  // Fresnel Rim Lighting (crisp silhouette edge readability)
  vec3 fxFN = normalize( vFxWorldNormal );
  vec3 fxFV = normalize( cameraPosition - vFxWorldPos );
  float fxFresnel = pow( clamp( 1.0 - max( dot( fxFN, fxFV ), 0.0 ), 0.0, 1.0 ), uFresnelPower );
  float fxUpBias = mix( 0.55, 1.0, clamp( fxFN.y * 0.5 + 0.5, 0.0, 1.0 ) );
  outgoingLight += uFresnelColor * fxFresnel * fxUpBias * uFresnelIntensity;`;
    }

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform vec3 uSunDirW;
uniform vec3 uSssColor;
uniform float uSssStrength;
uniform float uSssPower;
uniform float uSssDistortion;
uniform vec3 uFresnelColor;
uniform float uFresnelIntensity;
uniform float uFresnelPower;
varying vec3 vFxWorldNormal;
varying vec3 vFxWorldPos;`,
      )
      .replace(
        '#include <opaque_fragment>',
        `${extraFrag}
#include <opaque_fragment>`,
      );
  };

  mat.needsUpdate = true;
  return mat;
}

/**
 * Animated submerged Voronoi Water Caustics material with chromatic RGB dispersion.
 */
export function createWaterCausticsMaterial(sunDir: THREE.Vector3 = DEFAULT_SUN_DIR): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uSunDir: { value: sunDir.clone().normalize() },
      uBaseColor: { value: new THREE.Color(0x0c3442) },
      uShallowColor: { value: new THREE.Color(0x1f6a7a) },
      uCausticColor: { value: new THREE.Color(0x98f2ff) },
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vWorldPos;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform vec3 uBaseColor;
      uniform vec3 uShallowColor;
      uniform vec3 uCausticColor;
      varying vec2 vUv;
      varying vec3 vWorldPos;

      vec2 hash22(vec2 p) {
        p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
        return fract(sin(p) * 43758.5453123);
      }

      float voronoiCaustic(vec2 x, float t) {
        vec2 n = floor(x);
        vec2 f = fract(x);
        float md = 8.0;
        for (int j = -1; j <= 1; j++) {
          for (int i = -1; i <= 1; i++) {
            vec2 g = vec2(float(i), float(j));
            vec2 o = hash22(n + g);
            o = 0.5 + 0.45 * sin(t + 6.2831 * o);
            vec2 r = g + o - f;
            float d = dot(r, r);
            md = min(md, d);
          }
        }
        return pow(clamp(sqrt(md), 0.0, 1.0), 2.8);
      }

      float causticPattern(vec2 p, float t) {
        float c1 = voronoiCaustic(p * 1.15 + vec2(t * 0.11, -t * 0.07), t * 1.25);
        float c2 = voronoiCaustic(p * 1.85 + vec2(-t * 0.09, t * 0.13) + 3.1, t * 1.55);
        return clamp((c1 * 0.65 + c2 * 0.55), 0.0, 1.0);
      }

      void main() {
        vec2 tileUv = vUv * 8.0;
        vec2 tile = abs(fract(tileUv) - 0.5);
        float grout = smoothstep(0.44, 0.49, max(tile.x, tile.y));
        float tileVar = fract(sin(dot(floor(tileUv), vec2(12.9898, 78.233))) * 43758.5453);

        // Edge shallow gradient
        float edgeDist = min(min(vUv.x, 1.0 - vUv.x), min(vUv.y, 1.0 - vUv.y));
        float shallow = 1.0 - smoothstep(0.0, 0.28, edgeDist);
        vec3 bed = mix(uBaseColor, uShallowColor, shallow) * (0.86 + tileVar * 0.24);
        bed *= (1.0 - grout * 0.45);

        // Chromatic RGB caustics
        vec2 cp = vWorldPos.xz * 0.95;
        float t = uTime * 1.1;
        float cR = causticPattern(cp + vec2(0.025, 0.01), t);
        float cG = causticPattern(cp, t);
        float cB = causticPattern(cp - vec2(0.022, 0.018), t);
        vec3 caustic = vec3(cR, cG, cB) * uCausticColor * (1.35 + shallow * 0.6);

        // Soft pool edge shadow (ambient occlusion around pool walls)
        float wallAO = smoothstep(0.0, 0.14, edgeDist);
        vec3 col = bed * mix(0.42, 1.0, wallAO) + caustic * mix(0.55, 1.15, wallAO);

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}

/**
 * Custom Reflector shader combining real-time planar reflections with animated multi-octave wave distortion,
 * Fresnel blending, deep-to-shallow water tinting, chromatic caustic glints, and sun specular sparkle.
 */
export function createPlanarWaterShader(sunDir: THREE.Vector3 = DEFAULT_SUN_DIR) {
  return {
    name: 'PlanarWaterCausticReflector',
    uniforms: {
      color: { value: new THREE.Color(0x286f80) },
      tDiffuse: { value: null },
      textureMatrix: { value: new THREE.Matrix4() },
      uTime: { value: 0 },
      uSunDir: { value: sunDir.clone().normalize() },
      uSunColor: { value: new THREE.Color(0xfff0cc) },
      uOpacity: { value: 0.72 },
      uReflectivity: { value: 0.88 },
    },
    vertexShader: `
      uniform mat4 textureMatrix;
      uniform float uTime;
      varying vec4 vUvRefl;
      varying vec2 vUv;
      varying vec3 vWorldPos;

      void main() {
        vUv = uv;
        vUvRefl = textureMatrix * vec4(position, 1.0);
        vec3 pos = position;
        float wave = sin(pos.x * 2.1 + uTime * 2.0) * 0.012 + cos(pos.y * 2.7 - uTime * 1.7) * 0.010;
        pos.z += wave;
        vec4 wp = modelMatrix * vec4(pos, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 color;
      uniform sampler2D tDiffuse;
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform float uOpacity;
      uniform float uReflectivity;

      varying vec4 vUvRefl;
      varying vec2 vUv;
      varying vec3 vWorldPos;

      float waveHeight(vec2 p, float t) {
        float w = 0.0;
        w += sin(dot(p, vec2(1.7, 0.9)) + t * 1.9) * 0.45;
        w += sin(dot(p, vec2(-1.1, 2.1)) - t * 2.4) * 0.30;
        w += sin(dot(p, vec2(2.8, -1.7)) + t * 3.1) * 0.16;
        w += sin(dot(p, vec2(-3.4, -2.5)) - t * 2.1) * 0.12;
        // Subtle radial fountain ripple rings from center
        float r = length(vUv - 0.5) * 18.0;
        w += sin(r * 2.6 - t * 5.0) * exp(-r * 0.25) * 0.65;
        return w;
      }

      void main() {
        vec2 p = vWorldPos.xz * 1.15;
        float eps = 0.08;
        float h0 = waveHeight(p, uTime);
        float hx = waveHeight(p + vec2(eps, 0.0), uTime);
        float hz = waveHeight(p + vec2(0.0, eps), uTime);
        vec3 N = normalize(vec3((h0 - hx) * 0.55, 1.0, (h0 - hz) * 0.55));
        vec3 V = normalize(cameraPosition - vWorldPos);

        // Schlick Fresnel approximation (grazing angle = crisp reflection, top-down = clear caustics)
        float cosTheta = max(dot(N, V), 0.0);
        float fresnel = 0.05 + 0.95 * pow(1.0 - cosTheta, 4.0);

        // Distorted planar reflection sample
        vec4 reflCoord = vUvRefl;
        reflCoord.xy += N.xz * 0.24 * reflCoord.w;
        vec3 reflColor = texture2DProj(tDiffuse, reflCoord).rgb;

        // Subtle surface caustic shimmer
        float shimmer = pow(max(0.0, sin(p.x * 3.1 + uTime * 2.2) * cos(p.y * 2.9 - uTime * 1.9)), 6.0);
        vec3 waterTint = color + vec3(0.18, 0.45, 0.52) * shimmer * 0.45;

        // Sun specular sparkle (triggers subtle ACES + bloom glint!)
        vec3 L = normalize(uSunDir);
        vec3 H = normalize(L + V);
        float spec = pow(max(dot(N, H), 0.0), 190.0) * 2.8;
        float specBroad = pow(max(dot(N, H), 0.0), 28.0) * 0.22;

        // Shoreline foam ring
        float edgeDist = min(min(vUv.x, 1.0 - vUv.x), min(vUv.y, 1.0 - vUv.y));
        float foam = (1.0 - smoothstep(0.0, 0.045, edgeDist)) * (0.45 + 0.35 * sin(p.x * 6.0 + uTime * 3.0));

        vec3 outColor = mix(waterTint, reflColor, clamp(fresnel * uReflectivity + 0.16, 0.0, 0.95));
        outColor += uSunColor * (spec + specBroad);
        outColor = mix(outColor, vec3(0.86, 0.95, 0.98), clamp(foam, 0.0, 0.65));

        float alpha = clamp(uOpacity + fresnel * 0.28 + foam * 0.25, 0.38, 0.96);
        gl_FragColor = vec4(outColor, alpha);
      }
    `,
  };
}

/**
 * Subtle planar reflection shader for wet asphalt street puddles (reflects neon signs, sky, lamps, operators).
 */
export function createWetPuddleShader() {
  return {
    name: 'WetPuddleReflector',
    uniforms: {
      color: { value: new THREE.Color(0x18222a) },
      tDiffuse: { value: null },
      textureMatrix: { value: new THREE.Matrix4() },
      uTime: { value: 0 },
    },
    vertexShader: `
      uniform mat4 textureMatrix;
      varying vec4 vUvRefl;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      void main() {
        vUv = uv;
        vUvRefl = textureMatrix * vec4(position, 1.0);
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 color;
      uniform sampler2D tDiffuse;
      uniform float uTime;
      varying vec4 vUvRefl;
      varying vec2 vUv;
      varying vec3 vWorldPos;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }

      void main() {
        vec2 c = vUv - 0.5;
        float dist = length(c) * 2.0;
        float wobble = sin(atan(c.y, c.x) * 5.0 + 1.2) * 0.08 + cos(atan(c.y, c.x) * 3.0) * 0.06;
        float mask = 1.0 - smoothstep(0.55 + wobble, 0.96 + wobble, dist);
        if (mask < 0.02) discard;

        vec2 ripple = vec2(
          sin(vWorldPos.x * 5.2 + uTime * 1.4),
          cos(vWorldPos.z * 4.8 - uTime * 1.2)
        ) * 0.008;

        vec4 rc = vUvRefl;
        rc.xy += ripple * rc.w;
        vec3 refl = texture2DProj(tDiffuse, rc).rgb;

        vec3 V = normalize(cameraPosition - vWorldPos);
        float fresnel = 0.25 + 0.75 * pow(1.0 - max(V.y, 0.0), 3.2);
        vec3 col = mix(color, refl, clamp(fresnel * 0.85, 0.2, 0.92));

        gl_FragColor = vec4(col, mask * (0.42 + fresnel * 0.42));
      }
    `,
  };
}

/**
 * Atmospheric Rayleigh/Mie sky dome with glowing sun disc, golden horizon haze, and drifting clouds.
 */
export function createAtmosphericSkyMaterial(sunDir: THREE.Vector3 = DEFAULT_SUN_DIR): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      uTime: { value: 0 },
      uSunDir: { value: sunDir.clone().normalize() },
      uTopColor: { value: new THREE.Color(0x2a5684) },
      uMidColor: { value: new THREE.Color(0x7ca2ba) },
      uHorizonColor: { value: new THREE.Color(0xf0c28c) },
      uGroundColor: { value: new THREE.Color(0x4b535a) },
      uSunColor: { value: new THREE.Color(0xfff1d2) },
    },
    vertexShader: `
      varying vec3 vWorldDir;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform vec3 uTopColor;
      uniform vec3 uMidColor;
      uniform vec3 uHorizonColor;
      uniform vec3 uGroundColor;
      uniform vec3 uSunColor;
      varying vec3 vWorldDir;

      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
          mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }

      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        for (int i = 0; i < 4; i++) {
          v += a * noise(p);
          p *= 2.03;
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec3 d = normalize(vWorldDir);
        float elev = d.y;

        // Rayleigh vertical gradient
        vec3 sky = mix(uHorizonColor, uMidColor, smoothstep(0.0, 0.28, max(elev, 0.0)));
        sky = mix(sky, uTopColor, smoothstep(0.24, 0.85, max(elev, 0.0)));
        sky = mix(uGroundColor, sky, smoothstep(-0.18, 0.03, elev));

        // Mie scattering sun glow & crisp sun disc (triggers warm ACES bloom!)
        float sunAmt = max(dot(d, normalize(uSunDir)), 0.0);
        vec3 mieGlow = uSunColor * (pow(sunAmt, 12.0) * 0.35 + pow(sunAmt, 96.0) * 0.85);
        float sunDisc = smoothstep(0.9985, 0.9996, sunAmt) * 2.8;
        sky += mieGlow + uSunColor * sunDisc;

        // Drifting volumetric cloud wisps above horizon
        if (elev > 0.02) {
          vec2 cloudUv = d.xz / (elev + 0.18) * 1.45 + vec2(uTime * 0.012, uTime * 0.005);
          float c = fbm(cloudUv);
          float cloudMask = smoothstep(0.47, 0.78, c) * smoothstep(0.02, 0.18, elev);
          float lit = 0.72 + pow(sunAmt, 4.0) * 0.45;
          vec3 cloudCol = mix(vec3(0.76, 0.80, 0.86), vec3(1.0, 0.93, 0.82), lit * 0.65);
          sky = mix(sky, cloudCol, cloudMask * 0.52);
        }

        gl_FragColor = vec4(sky, 1.0);
      }
    `,
  });
}
