/* ===========================================================
   viewer3d.js — 图鉴中间栏的 Three.js 渲染器
   · 只负责「有 glb 的作品」：PBR 材质 / 环境光照 / 阴影
   · 没有 glb 的作品，由 app.js 自动降级到 canvas 引擎
   · 依赖本地 vendor/（不走 CDN，答辩现场断网也能跑）
   =========================================================== */
import * as THREE from "three";
import { GLTFLoader } from "./vendor/jsm/loaders/GLTFLoader.js";
import { RoomEnvironment } from "./vendor/jsm/environments/RoomEnvironment.js";
import "./room3d.js";

var container = null, renderer = null, scene = null, camera = null;
var model = null, ground = null, keyLight = null, envRT = null;
var target = new THREE.Vector3(0, 1, 0);

/* 相机：球坐标。phi 从 +Y 轴量起，1.22rad ≈ 抬升 20° 的常规产品视角 */
var theta = 0.62, phi = 1.22;
var radius = 4.6, radiusTarget = 4.6, fitRadius = 4.6;
var autoRotate = true, dragging = false, visible = false, userZoomed = false;
var frameIsArtFrame = false;   /* 当前模型是否为图片画框（正面机位、不自动旋转） */
var modelDefaultView = null;   /* 当前作品的默认机位 [theta,phi]，来自 MODEL_VIEW */
var lastX = 0, lastY = 0, dirty = true;
var loader = null, ready = false;

/* ---------- 初始化 ---------- */
function init(el) {
  if (ready) return;
  container = el;

  renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.domElement.style.display = "block";
  renderer.domElement.style.width = "100%";
  renderer.domElement.style.height = "100%";
  renderer.domElement.style.cursor = "grab";
  container.appendChild(renderer.domElement);

  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(36, 1, 0.05, 200);

  /* 环境光照：室内柔光箱，让金属/高光有东西可反射。
     没有它，镀铬管会渲染成一块死灰的塑料。 */
  var pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  envRT = pmrem.fromScene(new RoomEnvironment(renderer), 0.04);
  scene.environment = envRT.texture;
  pmrem.dispose();

  /* 主光：投射阴影，定调子 */
  keyLight = new THREE.DirectionalLight(0xfff6e8, 2.1);
  keyLight.position.set(3.2, 5.4, 3.6);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(1024, 1024);
  keyLight.shadow.camera.near = 0.5;
  keyLight.shadow.camera.far = 24;
  keyLight.shadow.camera.left = -4;
  keyLight.shadow.camera.right = 4;
  keyLight.shadow.camera.top = 4;
  keyLight.shadow.camera.bottom = -4;
  keyLight.shadow.bias = -0.0012;
  keyLight.shadow.radius = 3;
  scene.add(keyLight);

  /* 补光：压暗部，别让背面死黑 */
  var fill = new THREE.DirectionalLight(0xd6e4f0, 0.55);
  fill.position.set(-4.5, 2.4, -3.2);
  scene.add(fill);

  var rim = new THREE.DirectionalLight(0xffffff, 0.35);
  rim.position.set(0, 1.2, -5);
  scene.add(rim);

  /* 接影地面：只显阴影，不显颜色，所以背景仍透出页面底色 */
  ground = new THREE.Mesh(
    new THREE.PlaneGeometry(30, 30),
    new THREE.ShadowMaterial({ opacity: 0.16 })
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.002;
  ground.receiveShadow = true;
  scene.add(ground);

  loader = new GLTFLoader();

  /* 强制走 <img> 而不是 ImageBitmapLoader。
     three.js 默认在支持 createImageBitmap 的浏览器上用 ImageBitmapLoader，
     它内部是 fetch(blob:)。有些浏览器在 file:// 页面里 fetch 同源 blob 会被拦，
     贴图就静默拉不到（GLB 照样解析成功，只是 material.map 为空 → 白模）。
     TextureLoader 走 <img src="blob:...">，兼容性最好，速度差别可以忽略。 */
  try { loader.textureLoader = new THREE.TextureLoader(); } catch (e) {}

  bindEvents();
  resize();
  ready = true;
  loop();
}

/* ---------- 交互 ---------- */
function bindEvents() {
  var cv = renderer.domElement;

  cv.addEventListener("pointerdown", function (e) {
    dragging = true;
    autoRotate = false;
    lastX = e.clientX; lastY = e.clientY;
    try { cv.setPointerCapture(e.pointerId); } catch (err) {}
    cv.style.cursor = "grabbing";
  });

  cv.addEventListener("pointermove", function (e) {
    if (!dragging) return;
    theta -= (e.clientX - lastX) * 0.008;
    phi = Math.max(0.22, Math.min(1.62, phi - (e.clientY - lastY) * 0.006));
    lastX = e.clientX; lastY = e.clientY;
    dirty = true;
  });

  function up() { dragging = false; cv.style.cursor = "grab"; }
  cv.addEventListener("pointerup", up);
  cv.addEventListener("pointercancel", up);
  cv.addEventListener("pointerleave", up);

  cv.addEventListener("wheel", function (e) {
    e.preventDefault();
    userZoomed = true;
    var lo = fitRadius * 0.42, hi = fitRadius * 2.6;
    radiusTarget = Math.max(lo, Math.min(hi, radiusTarget * (e.deltaY > 0 ? 1.1 : 0.9)));
    dirty = true;
  }, { passive: false });

  cv.addEventListener("dblclick", function () {
    userZoomed = false;
    reset();
  });

  window.addEventListener("resize", resize);
}

function resize() {
  if (!renderer || !container) return;
  var w = container.clientWidth || 1;
  var h = container.clientHeight || 1;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  /* 视口比例变了要重新取景，但用户手动缩放过的就别打扰 */
  if (model && !userZoomed) frameModel();
  dirty = true;
}

/* ---------- 模型 ---------- */
function disposeModel() {
  if (!model) return;
  scene.remove(model);
  model.traverse(function (o) {
    if (o.isMesh) {
      o.geometry.dispose();
      if (Array.isArray(o.material)) o.material.forEach(function (m) { m.dispose(); });
      else if (o.material) o.material.dispose();
    }
  });
  model = null;
}

/**
 * 稳健包围盒：把所有网格的世界角点收集起来，按轴取分位数。
 * 直接 setFromObject 会被几个飞出去的零件撑爆 —— 一个 1km 的包围盒套一栋 100m 的楼，
 * 相机只能拉到很远，模型就缩成一个点。
 */
function robustBox(root, lo, hi) {
  lo = lo === undefined ? 0.02 : lo;
  hi = hi === undefined ? 0.98 : hi;
  var xs = [], ys = [], zs = [], v = new THREE.Vector3();
  root.updateMatrixWorld(true);
  root.traverse(function (o) {
    if (!o.isMesh || !o.geometry) return;
    if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
    var bb = o.geometry.boundingBox;
    if (!bb) return;
    for (var i = 0; i < 8; i++) {
      v.set((i & 1) ? bb.max.x : bb.min.x,
            (i & 2) ? bb.max.y : bb.min.y,
            (i & 4) ? bb.max.z : bb.min.z);
      v.applyMatrix4(o.matrixWorld);
      xs.push(v.x); ys.push(v.y); zs.push(v.z);
    }
  });
  if (!xs.length) return new THREE.Box3().setFromObject(root);

  function pick(arr, q) {
    arr.sort(function (a, b) { return a - b; });
    return arr[Math.min(arr.length - 1, Math.max(0, Math.floor(arr.length * q)))];
  }
  return new THREE.Box3(
    new THREE.Vector3(pick(xs, lo), pick(ys, lo), pick(zs, lo)),
    new THREE.Vector3(pick(xs, hi), pick(ys, hi), pick(zs, hi))
  );
}

/**
 * 归一化：最大边缩到 2.0，水平居中，底面贴 y=0。
 * 顺序很关键 —— 先缩放、再重新测量、最后平移。
 * 先平移再缩放会把偏移一起放大，模型就会悬空。
 */
function normalize(root) {
  var box = robustBox(root);
  var size = box.getSize(new THREE.Vector3());
  var maxDim = Math.max(size.x, size.y, size.z) || 1;

  root.scale.multiplyScalar(2.0 / maxDim);
  root.updateMatrixWorld(true);

  var b2 = robustBox(root);
  var c2 = b2.getCenter(new THREE.Vector3());
  root.position.x -= c2.x;
  root.position.z -= c2.z;
  root.position.y -= b2.min.y;   /* 底面落到 y=0 */
  root.updateMatrixWorld(true);
}

/* 把相机摆到球坐标位置（theta/phi 不变，只改距离） */
function placeCamera(r) {
  var sp = Math.sin(phi), cp = Math.cos(phi);
  camera.position.set(
    target.x + r * sp * Math.sin(theta),
    target.y + r * cp,
    target.z + r * sp * Math.cos(theta)
  );
  camera.lookAt(target);
  camera.updateMatrixWorld(true);
  camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
}

/* 包围盒 8 个角投影到屏幕，返回「占视口比例」（1 = 正好占满） */
function screenExtent(box) {
  var minx = 1e9, maxx = -1e9, miny = 1e9, maxy = -1e9;
  var v = new THREE.Vector3();
  for (var i = 0; i < 8; i++) {
    v.set(
      (i & 1) ? box.max.x : box.min.x,
      (i & 2) ? box.max.y : box.min.y,
      (i & 4) ? box.max.z : box.min.z
    ).project(camera);
    if (v.x < minx) minx = v.x;
    if (v.x > maxx) maxx = v.x;
    if (v.y < miny) miny = v.y;
    if (v.y > maxy) maxy = v.y;
  }
  /* NDC 跨度 2 对应整个视口，所以除以 2 就是比例 */
  return Math.max((maxx - minx) / 2, (maxy - miny) / 2);
}

/**
 * 自动取景：先按视锥粗估一个距离，再按「实际投影出来的占比」迭代修正。
 * 不依赖对 fov/抬升角的解析推算，换任何模型都能稳定装进画面。
 */
function frameModel() {
  if (!model) return;
  model.updateMatrixWorld(true);

  var box = robustBox(model);
  target.copy(box.getCenter(new THREE.Vector3()));

  var size = box.getSize(new THREE.Vector3());
  var tanHalf = Math.tan((camera.fov * Math.PI) / 360);
  var est = Math.max(
    size.y / 2 / tanHalf,
    Math.max(size.x, size.z) / 2 / (tanHalf * Math.max(camera.aspect, 0.35))
  );

  var want = 0.72;                 /* 目标：最长边占视口 72%，四周留白 */
  var r = Math.max(1.2, Math.min(40, est * 1.3));

  for (var i = 0; i < 10; i++) {
    placeCamera(r);
    var f = screenExtent(box);
    if (!isFinite(f) || f <= 0.001) break;
    r *= f / want;                 /* 装得太满就拉远，留白太多就推近 */
  }

  radius = radiusTarget = fitRadius = Math.max(1.2, Math.min(40, r));
  dirty = true;
}

/* 材质名 → 兜底色。
   有些环境（旧浏览器 / 关掉硬件加速 / 贴图解码失败）拿不到 baseColorTexture，
   材质就退回纯白，金属度又是 glTF 默认的 1，整件东西变成一坨白塑料。
   这里按材质名给个说得过去的颜色，至少不会白。 */
var MAT_FALLBACK = [
  [/copper|铜/i, 0xb87333],
  [/brass|bronze|黄铜|青铜/i, 0xc9a24a],
  [/gold|金/i, 0xd4af37],
  [/steel|chrome|metal|iron|钢|铁|铬/i, 0xb2b6ba],
  [/wood|oak|walnut|木/i, 0xa9784b],
  [/leather|皮革/i, 0x2f3238],
  [/fabric|cloth|canvas|textile|weave|布|帆布|织/i, 0xd9d3c4],
  [/glass|玻璃/i, 0xa8c4cd],
  [/ceramic|porcelain|porcelaine|瓷|陶/i, 0xe4dcca],
  [/white|weiss|白/i, 0xf2f0e8],
  [/black|黑/i, 0x26262a],
  [/red|红/i, 0xc9342b],
  [/blue|蓝/i, 0x245c8c],
  [/yellow|黄/i, 0xe0a92e]
];

function fallbackColor(name) {
  for (var i = 0; i < MAT_FALLBACK.length; i++) {
    if (MAT_FALLBACK[i][0].test(name)) return MAT_FALLBACK[i][1];
  }
  return 0xcfcac0;
}

/* 模型装载完成后的统一处理：补法线、兜底材质、归一化、取景 */
var textureFailures = [];

function adopt(gltf) {
  disposeModel();
  model = gltf.scene;

  var noMap = [];
  textureFailures = [];

  model.traverse(function (o) {
    if (!o.isMesh) return;
    o.castShadow = true;
    o.receiveShadow = true;

    /* O006 摇篮的 3DS 巨型嵌套矩阵已在 glb 层面用 double 精度烘焙进顶点，
       材质/藤编全部是模型原生数据，这里不再做任何隐藏或染色 hack。 */

    /* 无法线的几何会全黑，补一份 */
    if (!o.geometry.attributes.normal) o.geometry.computeVertexNormals();

    var mats = Array.isArray(o.material) ? o.material : [o.material];
    mats.forEach(function (m, mi) {
      if (!m) return;
      if (m.type === "MeshBasicMaterial") {
        /* 导出时丢了 PBR 信息的，按哑光材质兜底 */
        m = new THREE.MeshStandardMaterial({
          color: m.color ? m.color.clone() : new THREE.Color(0xcfcfc8),
          map: m.map || null,
          roughness: 0.6, metalness: 0.1
        });
        m.name = mats[mi].name || "";
        if (Array.isArray(o.material)) o.material[mi] = m; else o.material = m;
      } else if (m.isMeshStandardMaterial || m.isMeshPhysicalMaterial) {
        m.envMapIntensity = 1.0;
        if (m.roughness === undefined) m.roughness = 0.6;
        if (m.metalness === undefined) m.metalness = 0.1;
      }
      /* 双面材质别强行改成单面：摇篮、织物这类薄片模型是单层几何，
         一旦只渲染正面，从背后看就是镂空的"白纸片"。 */
      if (m.side !== THREE.DoubleSide) m.side = THREE.FrontSide;

      /* 贴图没解出来 + 底色还是纯白 = 白模。按材质名补色。 */
      if (!m.map && m.color) {
        var c = m.color;
        if (c.r > 0.97 && c.g > 0.97 && c.b > 0.97) {
          m.color = new THREE.Color(fallbackColor(m.name || ""));
          /* 没有贴图还保持金属度 1，会渲染成一坨发灰的铬，压一压 */
          if (m.metalness > 0.8) m.metalness = 0.45;
          m.roughness = Math.max(m.roughness, 0.42);
          noMap.push(m.name || "(未命名)");
        }
      }
    });
  });

  if (noMap.length && window.console) {
    console.warn("[Viewer3D] 这些材质没拿到贴图，已按材质名兜底上色：" + noMap.join(" / "));
  }
  textureFailures = noMap;

  /* 图片画框（art_frame）：真实图片贴在带厚度的展板上，默认摆正、关自动旋转。
     其它配了 MODEL_VIEW 的作品：用它的最佳展示角度。都要在取景前设好机位。 */
  var isArtFrame = false;
  model.traverse(function (o) { if (o.name === "art_frame") isArtFrame = true; });
  frameIsArtFrame = isArtFrame;
  if (isArtFrame) {
    theta = 0; phi = 1.50; autoRotate = false; userZoomed = false;
  } else if (modelDefaultView) {
    theta = modelDefaultView[0]; phi = modelDefaultView[1];
    autoRotate = false; userZoomed = false;
  }

  normalize(model);
  scene.add(model);
  frameModel();            /* 按上面的机位算取景距离 */
  dirty = true;
}

/**
 * 加载模型
 * @param {string} url  glb/gltf 路径
 * @param {function} ok  成功回调
 * @param {function} fail 失败回调
 */
function load(url, ok, fail) {
  if (!ready) return;
  show();
  dirty = true;

  loader.load(url, function (gltf) {
    adopt(gltf);
    if (ok) ok(gltf);
  }, undefined, function (err) {
    if (fail) fail(err);
  });
}

/* base64 → ArrayBuffer（单文件离线版把模型内嵌成 base64，不走 fetch） */
function b64ToBuf(b64) {
  var bin = atob(b64), n = bin.length, u8 = new Uint8Array(n);
  for (var i = 0; i < n; i++) u8[i] = bin.charCodeAt(i);
  return u8.buffer;
}

function loadBuffer(buf, ok, fail) {
  if (!ready) return;
  show();
  dirty = true;
  try {
    loader.parse(buf, "", function (gltf) {
      adopt(gltf);
      if (ok) ok(gltf);
    }, function (err) { if (fail) fail(err); });
  } catch (e) {
    if (fail) fail(e);
  }
}

/**
 * 按实体 ID 加载：优先用内嵌的 MODEL_DATA（单文件版），否则按 MODEL_MAP 取 URL。
 * 调用方不用关心当前是哪种版本。
 */
function loadModel(id, ok, fail) {
  /* 切作品前先记下它的默认机位，adopt() 里会应用 */
  var mv = window.MODEL_VIEW && window.MODEL_VIEW[id];
  modelDefaultView = mv || null;
  var data = window.MODEL_DATA && window.MODEL_DATA[id];
  if (data) { loadBuffer(b64ToBuf(data), ok, fail); return; }
  var url = (window.MODEL_MAP || {})[id];
  if (!url) { if (fail) fail(new Error("没有模型：" + id)); return; }
  load(url, ok, fail);
}

function hasModel(id) {
  if (window.MODEL_DATA && window.MODEL_DATA[id]) return true;
  return !!(window.MODEL_MAP || {})[id];
}

/* ---------- 相机与循环 ---------- */
function updateCamera() {
  radius += (radiusTarget - radius) * 0.14;
  placeCamera(radius);
}

function loop() {
  requestAnimationFrame(loop);
  if (!visible || !ready) return;
  if (autoRotate && !dragging) { theta += 0.0032; dirty = true; }
  if (dirty || Math.abs(radiusTarget - radius) > 0.001) {
    updateCamera();
    renderer.render(scene, camera);
    dirty = false;
  }
}

/* ---------- 显隐 ---------- */
/**
 * 换挂载点：WebGL 上下文只有一个，但 canvas 可以在容器之间搬来搬去。
 * 比重建一个渲染器便宜得多 —— 图鉴信息面板里看建筑模型就靠这个。
 */
function mount(el) {
  if (!el) return;
  if (!ready) { init(el); return; }
  if (container === el) { show(); return; }
  container = el;
  el.appendChild(renderer.domElement);
  show();
}

function show() {
  if (!ready) return;
  visible = true;
  container.style.display = "block";
  resize();
  dirty = true;
}
function hide() {
  visible = false;
  if (container) container.style.display = "none";
}
function reset() {
  if (frameIsArtFrame) {
    theta = 0; phi = 1.50; autoRotate = false;
  } else if (modelDefaultView) {
    theta = modelDefaultView[0]; phi = modelDefaultView[1]; autoRotate = false;
  } else {
    theta = 0.62; phi = 1.22; autoRotate = true;
  }
  userZoomed = false;
  if (model) frameModel();
  dirty = true;
}
function setAuto(v) { autoRotate = !!v; dirty = true; }

/* 直接指定机位（离线渲染封面图用）：theta 是绕 Y 轴的方位角，phi 是从 +Y 量起的极角 */
function setView(t, p) {
  theta = t;
  if (p !== undefined) phi = Math.max(0.22, Math.min(1.62, p));
  autoRotate = false;
  dirty = true;
}

/* 只有当画布确实挂在这个容器里时才隐藏，避免误伤别的视图 */
function release(el) {
  if (el && container === el) hide();
}

/* ---------- 导出 ---------- */
window.Viewer3D = {
  init: init,
  mount: mount,
  load: load,
  loadBuffer: loadBuffer,
  loadModel: loadModel,
  hasModel: hasModel,
  show: show,
  hide: hide,
  reset: reset,
  setAuto: setAuto,
  setView: setView,
  release: release,
  isReady: function () { return ready; },
  isVisible: function () { return visible; },
  isArtFrame: function () { return frameIsArtFrame; },
  hasLoaded: function () { return !!model; },
  textureFailures: function () { return textureFailures.slice(); },
  _scene: function () { return scene; },
  _model: function () { return model; }
};

window.VIEWER_BUILD = "v1113";

window.dispatchEvent(new Event("viewer3d-ready"));
