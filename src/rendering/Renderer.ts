import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { SMAAPass } from 'three/examples/jsm/postprocessing/SMAAPass.js';
import { QualityTier } from './AdaptiveQuality.ts';

export class GameRenderer {
  renderer: THREE.WebGLRenderer;
  composer: EffectComposer;
  camera: THREE.PerspectiveCamera;
  scene: THREE.Scene;
  
  bloomPass: UnrealBloomPass;
  smaaPass: SMAAPass;
  qualityTier: QualityTier = 'medium';

  constructor(canvasParent: HTMLElement, width: number, height: number) {
    this.renderer = new THREE.WebGLRenderer({
      antialias: false,
      powerPreference: "high-performance",
      failIfMajorPerformanceCaveat: false,
      stencil: false,
    });
    
    const initialPixelRatio = Math.min(window.devicePixelRatio || 1, 1.25);
    this.renderer.setPixelRatio(initialPixelRatio);
    this.renderer.setSize(width, height);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.info.autoReset = false;
    
    canvasParent.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x7c9cb2);
    this.scene.fog = new THREE.FogExp2(0x88a2b2, 0.0068);

    this.camera = new THREE.PerspectiveCamera(75, width / height, 0.05, 500);

    const renderTarget = new THREE.WebGLRenderTarget(width, height, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      format: THREE.RGBAFormat,
      type: THREE.HalfFloatType,
    });

    this.composer = new EffectComposer(this.renderer, renderTarget);

    const renderPass = new RenderPass(this.scene, this.camera);
    this.composer.addPass(renderPass);

    // Half-resolution selective emissive bloom for high FPS + crisp neon/sun glow
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(Math.max(1, Math.floor(width / 2)), Math.max(1, Math.floor(height / 2))),
      0.38,
      0.36,
      0.92
    );
    this.composer.addPass(this.bloomPass);

    this.smaaPass = new SMAAPass();
    this.smaaPass.enabled = false; // enabled on high tier for snappy laptops
    this.composer.addPass(this.smaaPass);

    const outputPass = new OutputPass();
    this.composer.addPass(outputPass);
  }

  /**
   * Configures a directional sun light for smooth, acne-free soft PCF shadows.
   */
  configureSoftDirectionalShadow(light: THREE.DirectionalLight, frustumSize = 58) {
    light.castShadow = true;
    light.shadow.mapSize.set(1024, 1024);
    light.shadow.camera.left = -frustumSize;
    light.shadow.camera.right = frustumSize;
    light.shadow.camera.top = frustumSize;
    light.shadow.camera.bottom = -frustumSize;
    light.shadow.camera.near = 6;
    light.shadow.camera.far = 155;
    light.shadow.bias = -0.0004;
    light.shadow.normalBias = 0.04;
    light.shadow.radius = 2.6;
    light.shadow.needsUpdate = true;
  }

  setQualityTier(tier: QualityTier) {
    this.qualityTier = tier;
    if (tier === 'low') {
      this.renderer.shadowMap.enabled = false;
      this.bloomPass.enabled = false;
      this.smaaPass.enabled = false;
      (this.scene.fog as THREE.FogExp2).density = 0.0045;
    } else if (tier === 'medium') {
      this.renderer.shadowMap.enabled = true;
      this.renderer.shadowMap.type = THREE.PCFShadowMap;
      this.bloomPass.enabled = true;
      this.bloomPass.strength = 0.28;
      this.bloomPass.radius = 0.34;
      this.bloomPass.threshold = 0.92;
      this.smaaPass.enabled = false;
      (this.scene.fog as THREE.FogExp2).density = 0.0064;
    } else {
      this.renderer.shadowMap.enabled = true;
      this.renderer.shadowMap.type = THREE.PCFShadowMap;
      this.bloomPass.enabled = true;
      this.bloomPass.strength = 0.42;
      this.bloomPass.radius = 0.38;
      this.bloomPass.threshold = 0.88;
      this.smaaPass.enabled = true;
      (this.scene.fog as THREE.FogExp2).density = 0.0072;
    }
  }

  setPixelRatio(pixelRatio: number) {
    this.renderer.setPixelRatio(pixelRatio);
    this.composer.setPixelRatio(pixelRatio);
  }

  resize(width: number, height: number, pixelRatio?: number) {
    const pr = pixelRatio ?? this.renderer.getPixelRatio();
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(width, height);
    this.composer.setPixelRatio(pr);
    this.composer.setSize(width, height);
    this.smaaPass.setSize(width * pr, height * pr);
  }

  render(dt: number) {
    this.composer.render(dt);
    this.renderer.info.reset();
  }

  dispose() {
    this.composer.dispose();
    this.renderer.dispose();
    const dom = this.renderer.domElement;
    if (dom && dom.parentNode) {
      dom.parentNode.removeChild(dom);
    }
  }
}
