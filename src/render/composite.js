/**
 * 渲染管线：三维层 → 带深度纹理的 RT → 基于深度反投影的视频融合 → 输出
 */
import * as THREE from 'three';

const COMPOSITE_VERT = /* glsl */`
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const COMPOSITE_FRAG = /* glsl */`
precision highp float;
varying vec2 vUv;

uniform sampler2D tColor;
uniform sampler2D tDepth;
uniform sampler2D tVideo;
uniform mat4 uInvProj;
uniform mat4 uInvView;
uniform mat4 uProjView;
uniform vec3 uProjPos;
uniform float uOpacity;
uniform float uDepthOn;
uniform float uTime;
uniform float uRadius;
uniform float uHasVideo;

void main() {
  vec4 src = texture2D(tColor, vUv);
  vec3 col = src.rgb;
  float alpha = src.a;

  // 仅对“有几何体”的像素做投影（alpha 为 0 即天空/空白，跳过）
  if (uHasVideo > 0.5 && uOpacity > 0.002 && src.a > 0.004) {
    float d = texture2D(tDepth, vUv).x;

    vec3 world;
    if (uDepthOn > 0.5) {
      // 由深度重建视空间点 → 世界坐标（真正贴合三维表面）
      vec4 ndc = vec4(vUv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
      vec4 vp = uInvProj * ndc;
      vp /= vp.w;
      world = (uInvView * vp).xyz;
    } else {
      // 关闭深度融合：固定距离的屏幕空间叠加，会穿透前景物体
      vec4 ndc = vec4(vUv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
      vec4 vp = uInvProj * ndc;
      vp /= vp.w;
      vec3 dir = normalize((uInvView * vec4(vp.xyz, 0.0)).xyz);
      world = cameraPosition + dir * 16.0;
    }

    vec4 clip = uProjView * vec4(world, 1.0);
    if (clip.w > 0.05) {
      vec2 uv = clip.xy / clip.w * 0.5 + 0.5;
      if (uv.x > 0.0 && uv.x < 1.0 && uv.y > 0.0 && uv.y < 1.0) {
        float feather = 0.11;
        float edge = smoothstep(0.0, feather, uv.x) * smoothstep(0.0, feather, 1.0 - uv.x)
                   * smoothstep(0.0, feather, uv.y) * smoothstep(0.0, feather, 1.0 - uv.y);
        float dist = distance(world, uProjPos);
        // 投影随距离快速衰减：相机附近（点云/广场）贴合最实，远处自然淡出，
        // 否则整个广场都会被均匀铺上一层“白雾”
        float atten = clamp(1.18 - dist * 0.021, 0.0, 1.0);
        atten *= atten;

        vec3 vid = texture2D(tVideo, uv).rgb;
        float w = uOpacity * edge * atten;
        // 轻微的投影机刷新闪烁
        w *= 0.985 + 0.015 * sin(uTime * 21.0);
        // 投影光按表面反照率调制：石面纹理与阴影仍然可见，同时画面可读
        float albedo = clamp(dot(col, vec3(0.32, 0.55, 0.13)), 0.0, 1.0);
        vec3 lit = vid * (0.72 + 0.80 * albedo);
        col = mix(col, lit, clamp(w, 0.0, 1.0));
        col = min(col + vid * w * 0.22, vec3(1.35));
        alpha = max(alpha, w * 0.06);
      }
    }
  }

  gl_FragColor = vec4(col, alpha);
  #include <colorspace_fragment>
}
`;

export class Compositor {
  constructor(renderer) {
    this.renderer = renderer;
    this.width = 2;
    this.height = 2;

    this.rt = new THREE.WebGLRenderTarget(2, 2, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      type: THREE.HalfFloatType,
      depthBuffer: true,
      stencilBuffer: false,
      samples: 0,
    });
    this.rt.texture.colorSpace = THREE.LinearSRGBColorSpace;
    this.depthTexture = new THREE.DepthTexture(2, 2);
    this.depthTexture.format = THREE.DepthFormat;
    this.depthTexture.type = THREE.UnsignedIntType;
    this.rt.depthTexture = this.depthTexture;

    this.scene = new THREE.Scene();
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.material = new THREE.ShaderMaterial({
      uniforms: {
        tColor: { value: this.rt.texture },
        tDepth: { value: this.depthTexture },
        tVideo: { value: null },
        uInvProj: { value: new THREE.Matrix4() },
        uInvView: { value: new THREE.Matrix4() },
        uProjView: { value: new THREE.Matrix4() },
        uProjPos: { value: new THREE.Vector3() },
        uOpacity: { value: 0.8 },
        uDepthOn: { value: 1 },
        uTime: { value: 0 },
        uRadius: { value: 90 },
        uHasVideo: { value: 0 },
      },
      vertexShader: COMPOSITE_VERT,
      fragmentShader: COMPOSITE_FRAG,
      depthTest: false,
      depthWrite: false,
      transparent: true,
      blending: THREE.NoBlending,
    });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material);
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
  }

  setSize(w, h) {
    const nw = Math.max(2, Math.floor(w));
    const nh = Math.max(2, Math.floor(h));
    if (nw === this.width && nh === this.height) return;
    this.width = nw;
    this.height = nh;
    this.rt.setSize(nw, nh);
    this.depthTexture.image.width = nw;
    this.depthTexture.image.height = nh;
    this.depthTexture.needsUpdate = true;
  }

  setVideo(texture, hasVideo) {
    this.material.uniforms.tVideo.value = texture;
    this.material.uniforms.uHasVideo.value = hasVideo ? 1 : 0;
  }

  setProjection(channel, opacity, depthOn, radius, time) {
    const u = this.material.uniforms;
    u.uProjView.value.copy(channel.projView);
    u.uProjPos.value.copy(channel.camera.position);
    u.uOpacity.value = opacity;
    u.uDepthOn.value = depthOn ? 1 : 0;
    u.uRadius.value = radius;
    u.uTime.value = time;
  }

  renderWorld(scene, camera) {
    const r = this.renderer;
    r.setRenderTarget(this.rt);
    r.setClearColor(0x000000, 0);
    r.clear(true, true, false);
    camera.layers.set(0);
    r.render(scene, camera);
  }

  composite(camera) {
    const u = this.material.uniforms;
    u.uInvProj.value.copy(camera.projectionMatrixInverse);
    u.uInvView.value.copy(camera.matrixWorld);

    const r = this.renderer;
    r.setRenderTarget(null);
    r.setClearColor(0x000000, 0);
    r.clear(true, true, false);
    r.render(this.scene, this.camera);
  }

  renderOverlay(scene, camera) {
    const r = this.renderer;
    camera.layers.set(1);
    r.autoClear = false;
    r.render(scene, camera);
    r.autoClear = true;
    camera.layers.set(0);
  }
}
