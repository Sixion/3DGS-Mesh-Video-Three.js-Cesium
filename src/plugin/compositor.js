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
uniform sampler2D tSplatDepth;
uniform sampler2D tProjDepth;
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
uniform float uSplatOn;
uniform vec2 uSplatTexel;
uniform float uShadowOn;
uniform vec2 uShadowTexel;
uniform vec2 uProjNearFar;
uniform vec2 uScreenTexel;

/**
 * 由屏幕 uv + 深度重建世界点（与主流程同一套反投影公式）。
 * 供法线差分用：不用 dFdx/dFdy —— 软件渲染下导数不可靠。
 */
vec3 rebuildWorldAt(vec2 uv, float dd) {
  vec4 ndc = vec4(uv * 2.0 - 1.0, dd * 2.0 - 1.0, 1.0);
  vec4 vp = uInvProj * ndc;
  vp /= vp.w;
  return (uInvView * vp).xyz;
}

/**
 * 投影方向的遮挡判定：把当前像素的世界点投回投影机深度图，
 * 若该方向上已有更近的表面（点云 / 建筑），就只能接收更弱的投影光。
 * 2x2 PCF 软化边缘，避免遮挡边界出现锯齿。
 */
/**
 * 透视深度 [0,1] -> 投影机空间的线性距离（米）。
 */
float projLinear(float d) {
  float n = uProjNearFar.x, f = uProjNearFar.y;
  return (n * f) / max(f - d * (f - n), 1e-4);
}

float projectorVisibility(vec4 clip) {
  if (uShadowOn < 0.5 || clip.w <= 0.05) return 1.0;
  vec3 pc = clip.xyz / clip.w;
  vec2 suv = pc.xy * 0.5 + 0.5;
  // 落在投影机视锥外 = 投影机照不到这个表面，不应给投影。
  // （边界处的柔和过渡由主流程的 edge 淡出负责，不会出现硬切。）
  if (suv.x < 0.0 || suv.x > 1.0 || suv.y < 0.0 || suv.y > 1.0) return 0.0;

  float recvZ = projLinear(pc.z * 0.5 + 0.5);
  vec2 o = uShadowTexel;

  // 阴影图存的是「线性距离 / far」（用线性归一化换取量化精度），
  // 这里乘回 far 得到米。
  float f_ = uProjNearFar.y;
  float b0  = texture2D(tProjDepth, suv).x * f_;
  float bx  = texture2D(tProjDepth, suv + vec2(o.x, 0.0)).x * f_;
  float by  = texture2D(tProjDepth, suv + vec2(0.0, o.y)).x * f_;
  float bxy = texture2D(tProjDepth, suv + o).x * f_;

  // 该方向在投影机深度图里仍是背景（没有任何表面写入）⇒ 投影机根本看不到
  // 这个表面，说明它背对投影机。阴影图用 FrontSide 渲染，背面不写深度，
  // 所以这个判据正好替代了 dFdx 背面剔除（后者在软件渲染下会算出 NaN）。
  if (b0 >= f_ * 0.995) return 0.0;

  // 斜率自适应 bias：掠射面上阴影图深度在相邻纹素间跳变大，固定容差会在
  // 墙面留下规律斜条纹。深度图改为线性归一化存储后（精度约 2cm），
  // grad 反映的是真实几何坡度，bias 可以收到很小，避免把楼阁南北墙之间
  // 2~3m 的真实遮挡关系也判成「可见」（那会表现为背面被照亮）。
  float grad = max(
    max(abs(dFdx(b0)), abs(dFdy(b0))),
    max(abs(bx - b0), abs(by - b0))
  );
  float bias = clamp(0.10 + grad * 0.5, 0.10, 0.45);

  float occ = 0.0;
  if (b0  + bias < recvZ) occ += 0.25;
  if (bx  + bias < recvZ) occ += 0.25;
  if (by  + bias < recvZ) occ += 0.25;
  if (bxy + bias < recvZ) occ += 0.25;
  return 1.0 - occ;
}

/**
 * 点云表面深度 = min 值滤波后的 3DGS 深度。
 * Spark 只做 alpha 累加、不写主深度，若直接用 tDepth，投影会按“背后的背景”
 * 求 UV，表现为穿过模型。这里取 3x3 邻域最小值把点与点之间的 1~2 像素缝隙填掉，
 * 让遮挡边界连续。
 */
float splatDepth(vec2 uv) {
  float d = texture2D(tSplatDepth, uv).x;
  vec2 o = uSplatTexel * 1.25;
  d = min(d, texture2D(tSplatDepth, uv + vec2(o.x, 0.0)).x);
  d = min(d, texture2D(tSplatDepth, uv - vec2(o.x, 0.0)).x);
  d = min(d, texture2D(tSplatDepth, uv + vec2(0.0, o.y)).x);
  d = min(d, texture2D(tSplatDepth, uv - vec2(0.0, o.y)).x);
  return d;
}

/**
 * 该像素中心是否真的被点云覆盖（不做邻域扩散）。
 * 3x3 min 滤波只用于“取更准确的表面深度”，不能用来扩大覆盖范围 ——
 * 否则点云深度会扩散到相邻的 Mesh 像素上，让建筑按背景/远处深度求 UV，
 * 表现为视频投影整体错位、穿到建筑背面。
 */
bool hasSplatAt(vec2 uv) {
  return texture2D(tSplatDepth, uv).x < 0.9999;
}

void main() {
  vec4 src = texture2D(tColor, vUv);
  vec3 col = src.rgb;
  float alpha = src.a;

  // 仅对“有几何体”的像素做投影（alpha 为 0 即天空/空白，跳过）
  if (uHasVideo > 0.5 && uOpacity > 0.002 && src.a > 0.004) {
    // 场景几何深度 与 点云表面深度 取近者：点云挡住的像素按点云表面贴合，
    // 否则投影会从模型“穿”到背后的地面/墙上
    float d = texture2D(tDepth, vUv).x;
    // 只有中心像素确有点云时才用点云深度（滤波值仅提升该点的深度精度），
    // 避免邻域 min 把点云深度扩散到 Mesh 表面造成投影错位/穿模。
    if (uSplatOn > 0.5 && hasSplatAt(vUv)) d = min(d, splatDepth(vUv));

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
        // 投影亮度随投距缓慢衰减（真实投影机也就是这个量级）。
        // 早先为了压掉"整片广场发白"，衰减得很陡，结果 10~20 m 处只剩六七成，
        // 投影永远像蒙了层雾 —— 那个问题的真因是深度错位把画面铺满了屏幕，
        // 深度修好后衰减就可以回到正常范围。
        float atten = 1.0 - smoothstep(30.0, 100.0, dist) * 0.8;

        vec3 vid = texture2D(tVideo, uv).rgb;
        float w = clamp(uOpacity * edge * atten, 0.0, 1.0);

        // 背向投影机的 Mesh 表面不接收投影：真实投影机只能照亮朝向它的面，
        // 这一项消掉"投影爬到建筑背面/屋檐内侧、看起来像穿模"的现象。
        // 只对 Mesh 生效 —— 3DGS 点云的屏幕导数法线是噪声，剔除会误伤其投影。
        // 用中心像素判断是否点云覆盖，而非滤波后的扩散结果
        // 背向投影机的表面不接收投影，靠下面三层判定共同保证：
        // 1) 投影机视锥外 → return 0（照不到）
        // 2) 该方向在阴影图里是背景 → return 0（投影机看不到这个面）
        // 3) 该方向有更近的表面 → 判为遮挡
        // 不再用 dFdx / 相邻差分估算几何法线：软件渲染下 dFdx 恒为 0，
        // 而相邻像素的几何差比深度量化误差还小，两种方式都会把整面墙误剔除。

        // 3DGS / Mesh 在投影机方向挡住的地方不接收投影（不会被“穿过去”照亮）
        w *= projectorVisibility(clip);
        // 轻微的投影机刷新闪烁
        w *= 0.985 + 0.015 * sin(uTime * 21.0);
        // 投影光按表面反照率调制：保留石面纹理与阴影
        float albedo = clamp(dot(col, vec3(0.30, 0.55, 0.15)), 0.0, 1.0);
        vec3 img = vid * (0.90 + 0.26 * albedo);
        // 混合强度随「投影强度」渐进：中档只是一层薄薄的光，不糊掉点云细节；
        // 拉满时完全成像（×1.0），不再是"半透明的鬼影"
        float cover = smoothstep(0.25, 0.95, uOpacity);
        float strength = clamp(w * (0.30 + 0.70 * cover * cover), 0.0, 1.0);
        col = mix(col, img, strength);
        // 关键：投影覆盖处补足 alpha。叠加画布与 Cesium 是按 alpha 混合的，
        // 点云自身 alpha < 1，投影会被底图稀释 —— 这就是“强度拉满仍然透明”的原因。
        alpha = max(alpha, clamp(strength * 1.7, 0.0, 1.0));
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

    // 多路投影的接力缓冲：第 i 路读上一路的结果、写下一张，
    // 两趟交替（ping-pong）避免同一张纹理既读又写。
    this.acc = [0, 1].map(() => {
      const rt = new THREE.WebGLRenderTarget(2, 2, {
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        type: THREE.HalfFloatType,
        depthBuffer: false,
        stencilBuffer: false,
        samples: 0,
      });
      rt.texture.colorSpace = THREE.LinearSRGBColorSpace;
      return rt;
    });

    this.scene = new THREE.Scene();
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.material = new THREE.ShaderMaterial({
      uniforms: {
        tColor: { value: this.rt.texture },
        tDepth: { value: this.depthTexture },
        tSplatDepth: { value: null },
        tProjDepth: { value: null },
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
        uSplatOn: { value: 0 },
        uSplatTexel: { value: new THREE.Vector2(1 / 2, 1 / 2) },
        uShadowOn: { value: 0 },
        uShadowTexel: { value: new THREE.Vector2(1 / 1024, 1 / 1024) },
        uScreenTexel: { value: new THREE.Vector2(1 / 1600, 1 / 900) },
        uProjNearFar: { value: new THREE.Vector2(0.3, 100) },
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
    for (const a of this.acc) a.setSize(nw, nh);
  }

  setVideo(texture, hasVideo) {
    this.material.uniforms.tVideo.value = texture;
    this.material.uniforms.uHasVideo.value = hasVideo ? 1 : 0;
  }

  /** 点云深度代理：用于把投影贴合到 3DGS 表面（而非它背后的背景） */
  setSplatDepth(texture, on) {
    const u = this.material.uniforms;
    u.tSplatDepth.value = texture;
    u.uSplatOn.value = texture && on ? 1 : 0;
    if (texture) {
      u.uSplatTexel.value.set(1 / texture.image.width, 1 / texture.image.height);
    }
  }

  /** 投影机视角阴影图：让点云和建筑挡住投向其背后的光 */
  setProjectionShadow(texture, on) {
    const u = this.material.uniforms;
    u.tProjDepth.value = texture;
    u.uShadowOn.value = texture && on ? 1 : 0;
    if (texture) {
      u.uShadowTexel.value.set(1 / texture.image.width, 1 / texture.image.height);
    }
  }

  /** 投影机 near/far 用于把深度换算成线性距离 */
  setProjClip(near, far) {
    this.material.uniforms.uProjNearFar.value.set(near, far);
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

  /**
   * 合成输出。
   * @param camera 观察相机（用于反投影重建世界点）
   * @param layers 参与投影的通道列表，每项：
   *   { channel, texture, opacity, shadowTexture, time }
   *   为空数组时只把三维层原样输出（相当于关闭视频投影）。
   */
  composite(camera, layers = []) {
    const u = this.material.uniforms;
    const r = this.renderer;
    u.uInvProj.value.copy(camera.projectionMatrixInverse);
    u.uInvView.value.copy(camera.matrixWorld);
    u.uScreenTexel.value.set(1 / this.width, 1 / this.height);

    if (!layers.length) {
      u.tColor.value = this.rt.texture;
      u.uHasVideo.value = 0;
      r.setRenderTarget(null);
      r.setClearColor(0x000000, 0);
      r.clear(true, true, false);
      r.render(this.scene, this.camera);
      return;
    }

    // 多路投影：每路一趟全屏合成，一路接一路叠上去。
    // 世界颜色只读一次（第一路读世界 RT），之后读上一路的输出，
    // 深度纹理始终是世界 RT 的深度（重建世界点用，不随路数变）。
    let srcTex = this.rt.texture;
    for (let i = 0; i < layers.length; i++) {
      const L = layers[i];
      const last = i === layers.length - 1;
      const hasVideo = L.texture && L.opacity > 0.002;

      u.tColor.value = srcTex;
      u.uProjView.value.copy(L.channel.projView);
      u.uProjPos.value.copy(L.channel.camera.position);
      u.uProjNearFar.value.set(L.channel.camera.near, L.channel.camera.far);
      u.uOpacity.value = L.opacity;
      u.uTime.value = L.time ?? 0;
      u.tVideo.value = L.texture || null;
      u.uHasVideo.value = hasVideo ? 1 : 0;
      u.tProjDepth.value = L.shadowTexture || null;
      u.uShadowOn.value = L.shadowTexture ? 1 : 0;
      if (L.shadowTexture && L.shadowTexture.image) {
        u.uShadowTexel.value.set(1 / L.shadowTexture.image.width, 1 / L.shadowTexture.image.height);
      }

      const target = last ? null : this.acc[i % 2];
      r.setRenderTarget(target);
      r.setClearColor(0x000000, 0);
      r.clear(true, true, false);
      r.render(this.scene, this.camera);
      if (!last) srcTex = target.texture;
    }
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
