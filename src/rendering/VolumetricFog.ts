// VolumetricFog.ts — Layered atmospheric volumetric fog, angled sun god-ray shafts,
// drifting ground mist, and floating sunlit dust motes for WebShooter3D.

import * as THREE from 'three';

export interface VolumetricFogSystem {
  group: THREE.Group;
  update: (dt: number) => void;
  setIntensity: (intensity: number) => void;
  dispose: () => void;
}

export function createVolumetricFogSystem(
  sunPos: THREE.Vector3,
  options?: {
    mistColor?: THREE.ColorRepresentation;
    rayColor?: THREE.ColorRepresentation;
    lampPositions?: THREE.Vector3[];
  },
): VolumetricFogSystem {
  const group = new THREE.Group();
  group.name = 'VolumetricFogSystem';

  const mistColor = new THREE.Color(options?.mistColor ?? 0x9ab6c8);
  const rayColor = new THREE.Color(options?.rayColor ?? 0xffe2b0);
  const sunDir = sunPos.clone().normalize();
  const materials: THREE.ShaderMaterial[] = [];
  let intensity = 1.0;
  let elapsed = 0;

  // ── 1. Volumetric Height Mist Layers (drifting fBM fog sheets) ─────────────
  const mistGeo = new THREE.PlaneGeometry(120, 120, 1, 1);
  const mistHeights = [0.65, 2.2];
  const mistAlphas = [0.13, 0.08];

  for (let i = 0; i < mistHeights.length; i++) {
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        uTime: { value: 0 },
        uColor: { value: mistColor.clone() },
        uOpacity: { value: mistAlphas[i] },
        uSeed: { value: i * 17.3 },
        uIntensity: { value: 1.0 },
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
        uniform vec3 uColor;
        uniform float uOpacity;
        uniform float uSeed;
        uniform float uIntensity;
        varying vec2 vUv;
        varying vec3 vWorldPos;

        float hash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
        }

        float noise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
            mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
            u.y
          );
        }

        float fbm(vec2 p) {
          float v = 0.0;
          float a = 0.5;
          for (int i = 0; i < 3; i++) {
            v += a * noise(p);
            p *= 2.05;
            a *= 0.5;
          }
          return v;
        }

        void main() {
          vec2 drift = vec2(uTime * 0.018, uTime * 0.009) + uSeed;
          float n = fbm(vWorldPos.xz * 0.055 + drift);
          float edge = 1.0 - smoothstep(0.32, 0.50, length(vUv - 0.5));
          // Fade out very close to camera to avoid hard clipping planes
          float camDist = length(cameraPosition - vWorldPos);
          float nearFade = smoothstep(3.5, 14.0, camDist);
          float alpha = smoothstep(0.30, 0.78, n) * edge * nearFade * uOpacity * uIntensity;
          if (alpha < 0.004) discard;
          gl_FragColor = vec4(uColor, alpha);
        }
      `,
    });
    materials.push(mat);

    const mesh = new THREE.Mesh(mistGeo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = mistHeights[i];
    mesh.renderOrder = 2;
    group.add(mesh);
  }

  // ── 2. Directional Volumetric God-Ray Shafts ───────────────────────────────
  const rayMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: rayColor.clone() },
      uIntensity: { value: 1.0 },
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vNormalW;
      varying vec3 vWorldPos;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vNormalW = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uColor;
      uniform float uIntensity;
      varying vec2 vUv;
      varying vec3 vNormalW;
      varying vec3 vWorldPos;

      void main() {
        vec3 V = normalize(cameraPosition - vWorldPos);
        // Smooth radial edge fade using Fresnel so shaft edges never look polygonal
        float edge = pow(abs(dot(normalize(vNormalW), V)), 1.75);
        // Vertical attenuation (brighter higher up, gently dissolving near ground)
        float vert = smoothstep(0.0, 0.28, vUv.y) * smoothstep(1.0, 0.55, vUv.y);
        float shimmer = 0.85 + 0.15 * sin(uTime * 0.45 + vWorldPos.x * 0.18 + vWorldPos.z * 0.13);
        float camDist = length(cameraPosition - vWorldPos);
        float nearFade = smoothstep(4.0, 14.0, camDist);
        float alpha = edge * vert * shimmer * nearFade * 0.085 * uIntensity;
        gl_FragColor = vec4(uColor * alpha, alpha);
      }
    `,
  });
  materials.push(rayMat);

  const shaftGeo = new THREE.CylinderGeometry(2.2, 6.2, 34, 14, 1, true);
  const up = new THREE.Vector3(0, 1, 0);
  const quat = new THREE.Quaternion().setFromUnitVectors(up, sunDir);

  const shaftAnchors: [number, number, number][] = [
    [0, 11, 0],
    [-12, 11, 14],
    [12, 11, -14],
    [22, 12, 12],
  ];

  for (const [x, y, z] of shaftAnchors) {
    const shaft = new THREE.Mesh(shaftGeo, rayMat);
    shaft.position.set(x, y, z);
    shaft.quaternion.copy(quat);
    shaft.renderOrder = 3;
    group.add(shaft);
  }

  // ── 3. Floating Volumetric Sunlit Dust Motes ───────────────────────────────
  const moteCount = 110;
  const motePos = new Float32Array(moteCount * 3);
  const moteSeed = new Float32Array(moteCount);
  for (let i = 0; i < moteCount; i++) {
    motePos[i * 3] = (Math.random() - 0.5) * 96;
    motePos[i * 3 + 1] = 0.6 + Math.random() * 14.0;
    motePos[i * 3 + 2] = (Math.random() - 0.5) * 96;
    moteSeed[i] = Math.random() * Math.PI * 2;
  }

  const moteGeo = new THREE.BufferGeometry();
  moteGeo.setAttribute('position', new THREE.BufferAttribute(motePos, 3));
  moteGeo.setAttribute('aSeed', new THREE.BufferAttribute(moteSeed, 1));

  const moteMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: new THREE.Color(0xfff1cf) },
      uIntensity: { value: 1.0 },
    },
    vertexShader: `
      attribute float aSeed;
      uniform float uTime;
      varying float vAlpha;
      void main() {
        vec3 p = position;
        p.x += sin(uTime * 0.25 + aSeed) * 1.1;
        p.y += cos(uTime * 0.18 + aSeed * 1.7) * 0.65;
        p.z += sin(uTime * 0.21 + aSeed * 0.8) * 1.1;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        float dist = max(1.0, -mv.z);
        gl_PointSize = clamp(24.0 / dist, 1.5, 5.5);
        vAlpha = smoothstep(55.0, 12.0, dist) * (0.35 + 0.35 * sin(uTime * 1.1 + aSeed * 3.0));
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uIntensity;
      varying float vAlpha;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        if (d > 0.5) discard;
        float glow = pow(1.0 - d * 2.0, 2.0);
        float a = glow * vAlpha * 0.55 * uIntensity;
        gl_FragColor = vec4(uColor * a, a);
      }
    `,
  });
  materials.push(moteMat);

  const motes = new THREE.Points(moteGeo, moteMat);
  motes.frustumCulled = false;
  motes.renderOrder = 4;
  group.add(motes);

  // ── 4. Warm Volumetric Halos Under Street Lamps ────────────────────────────
  const lampPositions = options?.lampPositions ?? [];
  if (lampPositions.length > 0) {
    const haloGeo = new THREE.ConeGeometry(2.8, 5.2, 12, 1, true);
    const haloMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: {
        uTime: { value: 0 },
        uColor: { value: new THREE.Color(0xffdfa0) },
        uIntensity: { value: 1.0 },
      },
      vertexShader: `
        varying vec2 vUv;
        varying vec3 vNormalW;
        varying vec3 vWorldPos;
        void main() {
          vUv = uv;
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          vNormalW = normalize(mat3(modelMatrix) * normal);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform vec3 uColor;
        uniform float uIntensity;
        varying vec2 vUv;
        varying vec3 vNormalW;
        varying vec3 vWorldPos;
        void main() {
          vec3 V = normalize(cameraPosition - vWorldPos);
          float edge = pow(abs(dot(normalize(vNormalW), V)), 1.6);
          float falloff = pow(vUv.y, 1.8);
          float a = edge * falloff * 0.11 * uIntensity;
          gl_FragColor = vec4(uColor * a, a);
        }
      `,
    });
    materials.push(haloMat);

    for (const lp of lampPositions) {
      const cone = new THREE.Mesh(haloGeo, haloMat);
      cone.position.set(lp.x, lp.y - 2.6, lp.z);
      cone.renderOrder = 3;
      group.add(cone);
    }
  }

  return {
    group,
    update(dt: number) {
      elapsed += dt;
      for (const m of materials) {
        m.uniforms.uTime.value = elapsed;
        m.uniforms.uIntensity.value = intensity;
      }
    },
    setIntensity(value: number) {
      intensity = Math.max(0, Math.min(1.5, value));
      for (const m of materials) {
        m.uniforms.uIntensity.value = intensity;
      }
    },
    dispose() {
      group.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh || (obj as THREE.Points).isPoints) {
          const geo = (obj as THREE.Mesh).geometry;
          if (geo) geo.dispose();
        }
      });
      for (const m of materials) {
        m.dispose();
      }
    },
  };
}
