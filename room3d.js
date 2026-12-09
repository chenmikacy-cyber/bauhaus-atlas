/* ===========================================================
   room3d.js — 客厅的 Three.js 实景
   · 家具、绘画、器皿全部用 models/ 里导入的 GLB 真模型
   · 每件按真实尺度归一化；绘画上墙、器皿上桌、家具落地
   · 自定义模式支持在地面 / 墙面 / 桌面之间拖动
   依赖：three + GLTFLoader + RoomEnvironment（与 viewer3d 同一个包）
   =========================================================== */
import * as THREE from "three";
import { GLTFLoader } from "./vendor/jsm/loaders/GLTFLoader.js";
import { RoomEnvironment } from "./vendor/jsm/environments/RoomEnvironment.js";

var W = 6.4, D = 4.6, H = 2.8, WALL_Z = -D / 2;
var TABLE = { x: 0, z: -0.4, top: 0.735, radius: 0.6 };

var host = null, renderer = null, scene = null, camera = null, loader = null;
var roomGroup = null, props = null, envRT = null, keyLight = null, ready = false;
var raycaster = null, pointer = new THREE.Vector2();
var entries = [];              /* 已装载的条目：{key,id,obj,item,size} */
var itemList = [];             /* 外部传入的权威数据 */
var selected = null, hover = null;
var drag = null, downAt = null;
var mode = "view", placement = "auto";
var cb = {};
var tipEl = null;
var camTarget = new THREE.Vector3(0, 1.18, -0.2);
var parallax = { x: 0, y: 0, tx: 0, ty: 0 };
var dirty = true;
var modelCache = Object.create(null);
var pending = Object.create(null);
var warnOnce = false;

/* 真实尺度（米）。h = 目标高度；wall 用 w = 目标最大边 */
var SIZE = {
  F001: { h: 0.74 }, F002: { h: 0.72 }, F003: { h: 0.78 },
  F005: { h: 0.84 }, F011: { h: 0.80 }, F016: { h: 0.74 },
  F017: { h: 0.80 }, F018: { h: 0.76 }, O006: { h: 0.82 },
  L001: { h: 0.42 }, M001: { h: 0.17 }, M007: { h: 0.13 }, M008: { h: 0.10 },
  F009: { h: 0.755 }, F010: { h: 0.46 }, F015: { h: 0.44 }, F019: { h: 0.79 },
  G015: { h: 0.075 }, G001: { w: 1.10 }, G002: { w: 1.10 }, G003: { w: 1.04 },
  G006: { w: 0.78 }, G008: { w: 1.10 }, G009: { w: 1.12 }, G010: { w: 1.00 },
  G011: { w: 1.18 }, G012: { w: 0.86 }, G013: { w: 1.12 }, G014: { w: 0.76 },
  G016: { w: 1.10 }, G017: { w: 0.84 }, G018: { w: 1.08 }, G019: { w: 0.82 },
  T002: { w: 0.95 }, T003: { w: 0.98 }, T005: { w: 1.02 }, T006: { w: 1.10 },
  T007: { w: 0.82 }, T008: { w: 0.88 }
};
var WALL_CATS = /绘画|平面|纺织|摄影|版画|海报|字体|墙挂|挂毯|地毯/;

function isWallWork(w) {
  if (!w) return false;
  return WALL_CATS.test((w.cat || "") + " " + (w.name || ""));
}
function isTableWork(w) {
  if (!w) return false;
  var c = (w.cat || "") + " " + (w.name || "");
  return /器皿|茶具|棋具|台灯/.test(c) && !/落地灯|吊灯/.test(c);
}

/* ---------------- 初始化 ---------------- */
function mount(el, options) {
  if (!el) return false;
  if (ready) {
    if (host !== el) { host = el; el.appendChild(renderer.domElement); resize(); }
    return true;
  }
  cb = options || {};
  host = el;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, preserveDrawingBuffer: true });
  } catch (e) {
    return false;
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  /* 家具是静态的，阴影只在摆放变化时重算，避免为了洛特的呼吸动画每帧重刷阴影图 */
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.95;
  renderer.domElement.style.width = "100%";
  renderer.domElement.style.height = "100%";
  renderer.domElement.style.display = "block";
  renderer.domElement.style.touchAction = "none";
  el.appendChild(renderer.domElement);

  scene = new THREE.Scene();
  scene.background = new THREE.Color(0xf7f5ef);

  camera = new THREE.PerspectiveCamera(42, 1.5, 0.08, 60);

  var pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  envRT = pmrem.fromScene(new RoomEnvironment(renderer), 0.05);
  scene.environment = envRT.texture;
  pmrem.dispose();

  scene.add(new THREE.HemisphereLight(0xfff8ec, 0xb8ab90, 0.55));

  keyLight = new THREE.DirectionalLight(0xfff4e2, 2.0);
  keyLight.position.set(2.8, 4.4, 3.2);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(1536, 1536);
  keyLight.shadow.camera.near = 0.5;
  keyLight.shadow.camera.far = 18;
  keyLight.shadow.camera.left = -4.6;
  keyLight.shadow.camera.right = 4.6;
  keyLight.shadow.camera.top = 4.2;
  keyLight.shadow.camera.bottom = -2.4;
  keyLight.shadow.bias = -0.0014;
  keyLight.shadow.radius = 2.5;
  scene.add(keyLight);

  var fill = new THREE.DirectionalLight(0xd9e6f2, 0.5);
  fill.position.set(-3.6, 2.2, 1.4);
  scene.add(fill);

  buildShell();
  buildProps();

  var l = new GLTFLoader();
  try { l.textureLoader = new THREE.TextureLoader(); } catch (e) {}
  loader = l;
  raycaster = new THREE.Raycaster();

  buildLotte();   /* 依赖 loader，放在它之后 */

  tipEl = document.getElementById("roomTip");
  bind();
  resize();
  ready = true;
  animate();
  if (cb.onReady) cb.onReady();
  window.dispatchEvent(new Event("room3d-ready"));
  return true;
}

/* ---------------- 房间壳体 ---------------- */
/* 房间配色：墙 / 侧墙 / 地面 / 天花板 / 踢脚线。
   三套预设各一组，自定义客厅由用户改墙面与地面。 */
var PALETTE = { wall: 0xe3dbc8, side: 0xd6cdb6, floor: 0xc6b99c, ceiling: 0xf2ecdd };
var shell = { back: null, side: null, floor: null, ceiling: null, skirt: null, seam: null };

function colorOf(v) {
  if (v == null) return null;
  if (typeof v === "number") return v;
  try { return new THREE.Color(String(v)).getHex(); } catch (e) { return null; }
}

function buildShell() {
  var paper = new THREE.MeshStandardMaterial({ color: PALETTE.wall, roughness: 0.94, metalness: 0 });
  var paperSide = new THREE.MeshStandardMaterial({ color: PALETTE.side, roughness: 0.95, metalness: 0 });
  var floorMat = new THREE.MeshStandardMaterial({ color: PALETTE.floor, roughness: 0.82, metalness: 0 });

  var floor = new THREE.Mesh(new THREE.PlaneGeometry(W, D), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = 0;
  floor.receiveShadow = true;
  scene.add(floor);

  var back = new THREE.Mesh(new THREE.PlaneGeometry(W, H), paper);
  back.position.set(0, H / 2, WALL_Z);
  back.receiveShadow = true;
  scene.add(back);

  var left = new THREE.Mesh(new THREE.PlaneGeometry(D, H), paperSide);
  left.rotation.y = Math.PI / 2;
  left.position.set(-W / 2, H / 2, 0);
  left.receiveShadow = true;
  scene.add(left);

  var right = new THREE.Mesh(new THREE.PlaneGeometry(D, H), paperSide);
  right.rotation.y = -Math.PI / 2;
  right.position.set(W / 2, H / 2, 0);
  right.receiveShadow = true;
  scene.add(right);

  var ceiling = new THREE.Mesh(new THREE.PlaneGeometry(W, D), new THREE.MeshStandardMaterial({ color: PALETTE.ceiling, roughness: 1 }));
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.y = H;
  scene.add(ceiling);

  /* 踢脚线与地板拼缝，给房间一点尺度参照 */
  var lineMat = new THREE.MeshStandardMaterial({ color: 0xb9ae94, roughness: 0.9 });
  var skirt = new THREE.Mesh(new THREE.BoxGeometry(W, 0.075, 0.02), lineMat);
  skirt.position.set(0, 0.037, WALL_Z + 0.01);
  scene.add(skirt);

  var seamMat = new THREE.MeshStandardMaterial({ color: 0xbfb397, roughness: 0.9 });
  for (var i = -2; i <= 2; i++) {
    var seam = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.003, D), seamMat);
    seam.position.set(i * 1.06, 0.002, 0);
    scene.add(seam);
  }

  shell.back = paper; shell.side = paperSide; shell.floor = floorMat; shell.ceiling = ceiling.material;
  shell.skirt = lineMat; shell.seam = seamMat;

  roomGroup = new THREE.Group();
  scene.add(roomGroup);
}

/* 换配色：只改颜色，不动几何。踢脚线/拼缝按墙与地各取一支派生色，
   免得深色地面上还压着一条浅色缝。 */
function setPalette(p) {
  if (!p) return;
  var changed = false;
  ["wall", "side", "floor", "ceiling"].forEach(function (k) {
    var c = colorOf(p[k]);
    if (c != null && PALETTE[k] !== c) { PALETTE[k] = c; changed = true; }
  });
  if (!changed) return;
  if (shell.back) shell.back.color.setHex(PALETTE.wall);
  if (shell.side) shell.side.color.setHex(PALETTE.side);
  if (shell.floor) shell.floor.color.setHex(PALETTE.floor);
  if (shell.ceiling) shell.ceiling.color.setHex(PALETTE.ceiling);
  if (shell.skirt) shell.skirt.color.setHex(mixHex(PALETTE.wall, 0x000000, 0.16));
  if (shell.seam) shell.seam.color.setHex(mixHex(PALETTE.floor, 0x000000, 0.08));
  dirty = true;
}

function mixHex(a, b, t) {
  var ca = new THREE.Color(a), cb = new THREE.Color(b);
  return ca.lerp(cb, t).getHex();
}

/* 展陈桌：导入模型里没有桌子，这张展台是客厅自己的陈列道具，
   用来把茶壶、奶壶、棋具这些器物放到桌面上。 */
function buildProps() {
  props = new THREE.Group();
  var steel = new THREE.MeshStandardMaterial({ color: 0xc3c7cb, metalness: 0.96, roughness: 0.24 });
  var dark = new THREE.MeshStandardMaterial({ color: 0x2b2c2e, metalness: 0.35, roughness: 0.55 });
  var table = new THREE.Group();
  var top = new THREE.Mesh(new THREE.CylinderGeometry(TABLE.radius, TABLE.radius, 0.035, 64), dark);
  top.position.y = TABLE.top - 0.0175;
  top.castShadow = true; top.receiveShadow = true;
  table.add(top);
  var rim = new THREE.Mesh(new THREE.TorusGeometry(TABLE.radius - 0.005, 0.008, 8, 64), steel);
  rim.rotation.x = Math.PI / 2;
  rim.position.y = TABLE.top - 0.002;
  table.add(rim);
  for (var i = 0; i < 3; i++) {
    var a = (i / 3) * Math.PI * 2 + 0.4;
    var leg = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, TABLE.top - 0.03, 12), steel);
    leg.position.set(Math.cos(a) * (TABLE.radius - 0.09), (TABLE.top - 0.03) / 2, Math.sin(a) * (TABLE.radius - 0.09));
    leg.castShadow = true;
    table.add(leg);
  }
  table.position.set(TABLE.x, 0, TABLE.z);
  table.userData.prop = "table";
  props.add(table);
  scene.add(props);
}

/* ---------------- 洛特：站在客厅里的导览员 ----------------
   用 LT01 的三维角色模型，落在真实空间里，投射阴影、投地环。
   悬停显示名字，点击打开右侧问洛特。 */
var LOTTE = { x: -1.62, z: 1.02, h: 1.62 };
var LOTTE_ID = "LT01";
var lotteRoot = null, lotteBody = null, lotteRing = null;
var lotteHot = false, lotteReady = false;
/* 洛特也站在地上，位置和家具一样可以拖 */
var lottePos = { x: LOTTE.x, z: LOTTE.z };
var LOTTE_FOOT = 0.34;          /* 她的占地半径，拖动时用来避让 */

function setLotte(x, z) {
  var nx = clamp(Number(x), -W / 2 + 0.5, W / 2 - 0.5);
  var nz = clamp(Number(z), WALL_Z + 0.5, 1.16);
  if (!Number.isFinite(nx) || !Number.isFinite(nz)) return;
  lottePos.x = nx; lottePos.z = nz;
  if (lotteRoot) {
    lotteRoot.position.set(nx, 0, nz);
    faceCamera(true);
  }
  dirty = true;
}

/* 拖洛特用的平面：过她脚下、法线朝着镜头的竖直面。
   用 y=0 的地面会把交推到十几米外，拖 1 像素能飞 1 米，手感是坏的。 */
function lottePlane() {
  var n = new THREE.Vector3(camera.position.x - lottePos.x, 0, camera.position.z - lottePos.z);
  if (n.lengthSq() < 1e-6) n.set(0, 0, 1);
  n.normalize();
  return new THREE.Plane().setFromNormalAndCoplanarPoint(n, new THREE.Vector3(lottePos.x, 0, lottePos.z));
}

function planePointOn(plane) {
  var p = new THREE.Vector3();
  raycaster.setFromCamera(pointer, camera);
  if (!raycaster.ray.intersectPlane(plane, p)) return null;
  return p;
}

/* 拖动洛特：避开展陈桌，不让她插进桌子中间 */
function moveLotte(nx, nz) {
  nx = clamp(nx, -W / 2 + 0.5, W / 2 - 0.5);
  nz = clamp(nz, WALL_Z + 0.5, 1.16);
  var dx = nx - TABLE.x, dz = nz - TABLE.z, d = Math.hypot(dx, dz);
  var min = TABLE.radius + LOTTE_FOOT;
  if (d < min) {
    if (d < 1e-4) { nx = TABLE.x + min; nz = TABLE.z; }
    else { nx = TABLE.x + dx / d * min; nz = TABLE.z + dz / d * min; }
    nx = clamp(nx, -W / 2 + 0.5, W / 2 - 0.5);
    nz = clamp(nz, WALL_Z + 0.5, 1.16);
  }
  lottePos.x = nx; lottePos.z = nz;
  if (lotteRoot) {
    lotteRoot.position.set(nx, 0, nz);
    faceCamera(true);
  }
  dirty = true;
}

function buildLotte() {
  lotteRoot = new THREE.Group();
  lotteRoot.position.set(lottePos.x, 0, lottePos.z);
  scene.add(lotteRoot);

  /* 脚下提示环（悬停才亮，不参与拾取） */
  lotteRing = new THREE.Mesh(
    new THREE.RingGeometry(0.24, 0.29, 48),
    new THREE.MeshBasicMaterial({ color: 0xc9342b, transparent: true, opacity: 0, depthWrite: false })
  );
  lotteRing.rotation.x = -Math.PI / 2;
  lotteRing.position.y = 0.008;
  lotteRing.renderOrder = 3;
  lotteRing.raycast = function () {};
  lotteRoot.add(lotteRing);

  var put = function (proto) {
    var obj = proto.clone(true);
    obj.traverse(function (o) { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    obj.updateMatrixWorld(true);
    var box = new THREE.Box3().setFromObject(obj);
    var size = box.getSize(new THREE.Vector3());
    var center = box.getCenter(new THREE.Vector3());
    var s = LOTTE.h / Math.max(size.y, 0.001);

    obj.position.set(-center.x, -box.min.y, -center.z);
    var inner = new THREE.Group();
    inner.scale.setScalar(s);
    inner.add(obj);

    lotteBody = new THREE.Group();
    lotteBody.add(inner);
    lotteRoot.add(lotteBody);

    lotteReady = true;
    faceCamera(true);
    touchShadows();
    dirty = true;
  };

  loadModel(LOTTE_ID).then(put).catch(function (err) {
    window.__lotteErr = String((err && err.message) || err);
    /* 模型缺失时用极简人形占位，至少不让人“消失” */
    var g = new THREE.Group();
    var skin = new THREE.MeshStandardMaterial({ color: 0x25405c, roughness: 0.7 });
    var body = new THREE.Mesh(new THREE.CapsuleGeometry(0.18, 0.9, 6, 12), skin);
    body.position.y = 1.05;
    var head = new THREE.Mesh(new THREE.SphereGeometry(0.13, 16, 12),
      new THREE.MeshStandardMaterial({ color: 0xf0cfb2, roughness: 0.8 }));
    head.position.y = 1.62;
    body.castShadow = head.castShadow = true;
    g.add(body); g.add(head);
    lotteBody = g;
    lotteRoot.add(g);
    lotteReady = true;
    touchShadows();
    dirty = true;
  });
}

/* 让洛特面向镜头（房间相机固定，只在初始化与尺寸变化时对一次，
   避免相机视差被放大成“人在原地缓缓转头”） */
function faceCamera(force) {
  if (!lotteBody || !lotteRoot || !camera) return;
  var dx = camera.position.x - lotteRoot.position.x;
  var dz = camera.position.z - lotteRoot.position.z;
  var a = Math.atan2(dx, dz);
  if (force || Math.abs(a - lotteBody.rotation.y) > 0.02) {
    lotteBody.rotation.y = a;
    dirty = true;
  }
}

function setLotteHot(on) {
  if (lotteHot === on) return;
  lotteHot = on;
  if (lotteRing) lotteRing.material.opacity = on ? 0.42 : 0;
  dirty = true;
}

function underLotte(node) {
  while (node) { if (node === lotteRoot) return true; node = node.parent; }
  return false;
}

/* 洛特的拾取 */
function lotteUnderPointer() {
  if (!lotteRoot || !raycaster) return false;
  raycaster.setFromCamera(pointer, camera);
  return raycaster.intersectObject(lotteRoot, true).length > 0;
}

/* ---------------- 模型装载 ---------------- */
function b64ToBuf(b64) {
  var bin = atob(b64), n = bin.length, u8 = new Uint8Array(n);
  for (var i = 0; i < n; i++) u8[i] = bin.charCodeAt(i);
  return u8.buffer;
}

var MAT_FALLBACK = [
  [/copper|铜/i, 0xb87333], [/brass|bronze|黄铜|青铜/i, 0xc9a24a],
  [/gold|金/i, 0xd4af37], [/steel|chrome|metal|iron|钢|铁|铬/i, 0xb2b6ba],
  [/wood|oak|walnut|木/i, 0xa9784b], [/leather|皮革/i, 0x2f3238],
  [/fabric|cloth|canvas|textile|weave|布|帆布|织/i, 0xd9d3c4],
  [/glass|玻璃/i, 0xa8c4cd], [/ceramic|porcelain|瓷|陶/i, 0xe4dcca]
];
function fallbackColor(name) {
  for (var i = 0; i < MAT_FALLBACK.length; i++) if (MAT_FALLBACK[i][0].test(name)) return MAT_FALLBACK[i][1];
  return 0xcfcac0;
}

function prepareScene(root) {
  root.traverse(function (o) {
    if (!o.isMesh) return;
    o.castShadow = true;
    o.receiveShadow = true;
    if (!o.geometry.attributes.normal) o.geometry.computeVertexNormals();
    var mats = Array.isArray(o.material) ? o.material : [o.material];
    mats.forEach(function (m, mi) {
      if (!m) return;
      if (m.type === "MeshBasicMaterial") {
        var nm = new THREE.MeshStandardMaterial({
          color: m.color ? m.color.clone() : new THREE.Color(0xcfcfc8),
          map: m.map || null, roughness: 0.62, metalness: 0.08
        });
        nm.name = m.name || "";
        if (Array.isArray(o.material)) o.material[mi] = nm; else o.material = nm;
      } else if (m.isMeshStandardMaterial || m.isMeshPhysicalMaterial) {
        m.envMapIntensity = 0.95;
        if (m.roughness === undefined) m.roughness = 0.62;
        if (m.metalness === undefined) m.metalness = 0.08;
      }
      if (!m.map && m.color && m.color.r > 0.97 && m.color.g > 0.97 && m.color.b > 0.97) {
        m.color = new THREE.Color(fallbackColor(m.name || ""));
        if (m.metalness > 0.8) m.metalness = 0.45;
        m.roughness = Math.max(m.roughness || 0.5, 0.42);
      }
    });
  });
}

function loadModel(id) {
  if (modelCache[id]) return modelCache[id];
  var data = window.MODEL_DATA && window.MODEL_DATA[id];
  if (!data) {
    /* 源码调试时没有内联数据，退回 MODEL_MAP 的相对路径 */
    var url = window.MODEL_MAP && window.MODEL_MAP[id];
    if (!url) return (modelCache[id] = Promise.reject(new Error("没有模型：" + id)));
    modelCache[id] = new Promise(function (res, rej) {
      loader.load(url, function (gltf) { prepareScene(gltf.scene); res(gltf.scene); }, undefined, rej);
    });
    return modelCache[id];
  }
  modelCache[id] = new Promise(function (res, rej) {
    try {
      loader.parse(b64ToBuf(data), "", function (gltf) {
        prepareScene(gltf.scene);
        res(gltf.scene);
      }, rej);
    } catch (e) { rej(e); }
  });
  return modelCache[id];
}

function workOf(id) {
  var db = window.DB && window.DB.works || [];
  for (var i = 0; i < db.length; i++) if (db[i].id === id) return db[i];
  return null;
}

function targetSize(id, w, place) {
  var s = SIZE[id] || {};
  if (place === "wall") return { wall: s.w || 1.0 };
  if (place === "table") return { h: s.h || (isTableWork(w) ? 0.16 : 0.4) };
  return { h: s.h || (isWallWork(w) ? 0.9 : 0.8) };
}

function buildEntry(item) {
  var w = workOf(item.id);
  var place = item.place || (isWallWork(w) ? "wall" : isTableWork(w) ? "table" : "floor");
  return loadModel(item.id).then(function (proto) {
    var obj = proto.clone(true);
    obj.traverse(function (o) { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });

    var holder = new THREE.Group();
    holder.add(obj);

    obj.updateMatrixWorld(true);
    var box = new THREE.Box3().setFromObject(obj);
    var size = box.getSize(new THREE.Vector3());
    var center = box.getCenter(new THREE.Vector3());

    var t = targetSize(item.id, w, place);
    var scale = place === "wall"
      ? (t.wall / Math.max(size.x, size.y, 0.001))
      : (t.h / Math.max(size.y, 0.001));

    obj.position.x -= center.x;
    obj.position.z -= center.z;
    obj.position.y -= box.min.y;
    holder.scale.setScalar(scale);
    if (place === "wall" && size.z * scale > 0.12) {
      /* 画框/展板模型可能带很厚的背板，挂墙时压薄，避免整幅凸出半米 */
      holder.scale.z = scale * (0.12 / (size.z * scale));
    }
    holder.userData.key = item.key;
    holder.userData.id = item.id;

    var dims = { x: size.x * scale, y: size.y * scale, z: Math.min(size.z * scale, place === "wall" ? 0.12 : 1e9) };
    holder.userData.dims = dims;
    holder.userData.place = place;
    holder.userData.item = item;

    return { key: item.key, id: item.id, obj: holder, item: item, place: place, dims: dims };
  });
}

function placeObject(e) {
  var it = e.item, dims = e.dims, p = e.obj;
  it.place = e.place;
  if (e.place === "wall") {
    var y = it.y;
    if (!Number.isFinite(y)) y = Math.min(1.68, Math.max(0.5, 1.55 - dims.y / 2));
    y = Math.max(0.28 + dims.y / 2, Math.min(H - 0.12 - dims.y / 2, y));
    it.y = y;
    p.position.set(clamp(it.x, -W / 2 + 0.2, W / 2 - 0.2), y, WALL_Z + 0.055 + dims.z / 2);
    /* 挂画/挂毯绕自身法线转，就是"斜着挂"，而不是转出墙面 */
    p.rotation.set(0, 0, it.turn || 0);
  } else if (e.place === "table") {
    it.y = TABLE.top + 0.001;
    var dx = it.x - TABLE.x, dz = it.z - TABLE.z, r = Math.hypot(dx, dz), max = TABLE.radius - 0.06;
    if (r > max) { it.x = TABLE.x + dx / r * max; it.z = TABLE.z + dz / r * max; }
    p.position.set(it.x, TABLE.top + 0.001, it.z);
    p.rotation.set(0, it.turn || 0, 0);
  } else {
    it.y = 0;
    p.position.set(it.x, 0, it.z);
    p.rotation.set(0, it.turn || 0, 0);
  }
  e.obj.userData.place = e.place;
  e.place = e.place;
  touchShadows();
}

function touchShadows() {
  if (renderer && renderer.shadowMap) renderer.shadowMap.needsUpdate = true;
}

function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

function syncItems(items) {
  itemList = items || [];
  if (!ready) return;
  var wanted = Object.create(null);
  itemList.forEach(function (it) { wanted[it.key] = it; });

  /* 移除不再需要的 */
  entries = entries.filter(function (e) {
    if (wanted[e.key]) return true;
    roomGroup.remove(e.obj);
    return false;
  });

  /* 更新已有 + 装载新增 */
  var byKey = Object.create(null);
  entries.forEach(function (e) { byKey[e.key] = e; });

  itemList.forEach(function (it) {
    var e = byKey[it.key];
    if (e) { e.item = it; e.obj.userData.item = it; placeObject(e); return; }
    if (pending[it.key]) return;
    pending[it.key] = true;
    buildEntry(it).then(function (ne) {
      /* 期间数据可能又变了 */
      var cur = itemList.find(function (x) { return x.key === ne.key; });
      pending[ne.key] = false;
      if (!cur) return;
      if (entries.some(function (x) { return x.key === ne.key; })) return;
      ne.item = cur; ne.obj.userData.item = cur;
      placeObject(ne);
      roomGroup.add(ne.obj);
      entries.push(ne);
      refreshSelectionRing();
      dirty = true;
    }).catch(function (err) {
      pending[it.key] = false;
      if (!warnOnce && window.console) { warnOnce = true; console.warn("[Room3D] 模型装载失败：", err && err.message); }
    });
  });
  refreshSelectionRing();
  touchShadows();
  dirty = true;
}

/* 选中提示：一圈红色的旋转手柄（带箭头），用户直接拖它转物件 */
var handle = null, handleMat = null, handleTex = null;
var handleR = 0.34;
var ROT_SIZE = 512, ROT_R = 186, ROT_K = 512 / 186;   /* 纹理里环半径 → plane 边长系数 */

function buildHandle() {
  var cv = document.createElement("canvas");
  cv.width = cv.height = ROT_SIZE;
  var g = cv.getContext("2d");
  var c = ROT_SIZE / 2, R = ROT_R, lw = ROT_SIZE * 0.05;
  var red = "#c9342b";

  g.clearRect(0, 0, ROT_SIZE, ROT_SIZE);
  g.strokeStyle = red;
  g.fillStyle = red;
  g.lineWidth = lw * 1.18;
  g.lineCap = "butt";

  var tri = function (ang, len) {
    var px = c + R * Math.cos(ang), py = c + R * Math.sin(ang);
    var d = ang + Math.PI / 2;                  /* 切线方向 */
    g.beginPath();
    g.moveTo(px + len * 1.18 * Math.cos(d), py + len * 1.18 * Math.sin(d));
    g.lineTo(px + len * Math.cos(d + 2.35), py + len * Math.sin(d + 2.35));
    g.lineTo(px + len * Math.cos(d - 2.35), py + len * Math.sin(d - 2.35));
    g.closePath();
    g.fill();
  };

  /* 两段对称的弧，每段末端一个顺时针箭头 */
  var seg = [[-0.30, 1.22], [3.02, 4.54]];

  /* 先垫一层白描边：深色地面上红环会糊掉，白边把它托出来 */
  g.strokeStyle = "rgba(255,255,255,0.7)";
  g.fillStyle = "rgba(255,255,255,0.7)";
  g.lineWidth = lw * 1.72;
  seg.forEach(function (s) {
    g.beginPath();
    g.arc(c, c, R, s[0], s[1]);
    g.stroke();
    tri(s[1], lw * 2.65);
  });

  g.strokeStyle = red;
  g.fillStyle = red;
  g.lineWidth = lw * 1.18;
  seg.forEach(function (s) {
    g.beginPath();
    g.arc(c, c, R, s[0], s[1]);
    g.stroke();
    tri(s[1], lw * 2.05);
  });

  handleTex = new THREE.CanvasTexture(cv);
  handleTex.anisotropy = 4;
  handleMat = new THREE.MeshBasicMaterial({
    map: handleTex, transparent: true, opacity: 0.94,
    depthWrite: false, side: THREE.DoubleSide, toneMapped: false
  });
  handle = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), handleMat);
  handle.renderOrder = 4;
  handle.raycast = function () {};
  scene.add(handle);
}

function refreshSelectionRing() {
  if (!scene) return;
  var e = entries.find(function (x) { return x.key === selected; });
  if (!e) { if (handle) handle.visible = false; return; }
  if (!handle) buildHandle();
  var d = e.dims;
  var r = Math.max(d.x, d.z) * 0.62 + 0.16;
  handleR = r;
  var L = r * ROT_K;
  handle.scale.set(L, L, 1);
  handle.visible = true;
  if (e.place === "wall") {
    handle.rotation.set(0, 0, 0);
    handle.position.set(e.obj.position.x, e.obj.position.y, WALL_Z + 0.10);
  } else {
    handle.rotation.set(-Math.PI / 2, 0, 0);
    handle.position.set(e.obj.position.x, e.place === "table" ? TABLE.top + 0.004 : 0.006, e.obj.position.z);
  }
}

/* 指针是否落在旋转手柄的环带上（只认环，不认中间那块透明区） */
function handleAngleAt(p, e) {
  if (!p || !e || !handle || !handle.visible) return null;
  var cx, cz, d;
  if (e.place === "wall") {
    var dx = p.x - e.obj.position.x, dy = p.y - e.obj.position.y;
    d = Math.hypot(dx, dy);
    if (d < handleR * 0.74 || d > handleR * 1.24) return null;
    return Math.atan2(dy, dx);
  }
  var ax = p.x - e.obj.position.x, az = p.z - e.obj.position.z;
  d = Math.hypot(ax, az);
  if (d < handleR * 0.74 || d > handleR * 1.24) return null;
  return Math.atan2(az, ax);
}

/* ---------------- 交互 ---------------- */
function ndc(e) {
  var r = renderer.domElement.getBoundingClientRect();
  pointer.x = ((e.clientX - r.left) / r.width) * 2 - 1;
  pointer.y = -((e.clientY - r.top) / r.height) * 2 + 1;
  return r;
}
function pickAt() {
  if (!raycaster) return null;
  raycaster.setFromCamera(pointer, camera);
  var objs = entries.map(function (e) { return e.obj; });
  if (lotteRoot) objs.push(lotteRoot);
  var hits = raycaster.intersectObjects(objs, true);
  if (!hits.length) return null;
  var node = hits[0].object;
  if (lotteRoot && underLotte(node)) return LOTTE_HIT;
  while (node && !node.userData.key) node = node.parent;
  if (!node) return null;
  return entries.find(function (e) { return e.key === node.userData.key; }) || null;
}
var LOTTE_HIT = { key: "__lotte", id: null, item: null, lotte: true, place: "floor", dims: { x: 0.55, y: 1.62, z: 0.42 } };
function planePoint(place) {
  var plane, p = new THREE.Vector3();
  if (place === "wall") {
    plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -WALL_Z);
  } else {
    var y = place === "table" ? TABLE.top : 0;
    plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -y);
  }
  raycaster.setFromCamera(pointer, camera);
  if (!raycaster.ray.intersectPlane(plane, p)) return null;
  return p;
}

function bind() {
  var cv = renderer.domElement;

  cv.addEventListener("pointerdown", function (e) {
    if (e.button !== 0) return;
    ndc(e);
    var hit = pickAt();
    downAt = { x: e.clientX, y: e.clientY, key: hit ? hit.key : null, moved: false };

    /* 洛特：和家具一样能拖，拖完不弹对话；没拖动才算点击 */
    if (hit && hit.lotte) {
      var lp0 = lottePlane();
      var lf = planePointOn(lp0);
      drag = {
        pointer: e.pointerId, lotte: true, plane: lp0,
        dx: lf ? lf.x - lottePos.x : 0,
        dz: lf ? lf.z - lottePos.z : 0
      };
      try { cv.setPointerCapture(e.pointerId); } catch (err) {}
      cv.style.cursor = "grabbing";
      return;
    }
    if (mode !== "build") return;

    /* 没点到家具，但点在选中物的旋转手柄环带上 → 开始旋转 */
    if (!hit && selected) {
      var cur = entries.find(function (x) { return x.key === selected; });
      if (cur) {
        var hp = planePoint(cur.place === "wall" ? "wall" : (cur.place === "table" ? "table" : "floor"));
        var ha = handleAngleAt(hp, cur);
        if (ha != null) {
          drag = {
            pointer: e.pointerId, rotate: true, entry: cur,
            place: cur.place, startAngle: ha, startTurn: cur.item.turn || 0
          };
          try { cv.setPointerCapture(e.pointerId); } catch (err) {}
          cv.style.cursor = "grabbing";
          if (tipEl) tipEl.classList.remove("on");
          return;
        }
      }
    }

    selected = hit ? hit.key : null;
    refreshSelectionRing();
    if (cb.onSelect) cb.onSelect(hit ? hit.item : null);
    if (!hit) return;
    var place = hit.item.place === "wall" ? "wall" : hit.item.place === "table" ? "table" : "floor";
    var p = planePoint(place);
    if (!p) return;
    drag = {
      pointer: e.pointerId,
      entry: hit,
      place: place,
      dx: p.x - hit.item.x,
      dz: p.z - hit.item.z,
      dy: hit.place === "wall" ? p.y - hit.item.y : 0
    };
    try { cv.setPointerCapture(e.pointerId); } catch (err) {}
    cv.style.cursor = "grabbing";
  });

  cv.addEventListener("pointermove", function (e) {
    var r = ndc(e);
    if (downAt && (Math.abs(e.clientX - downAt.x) > 3 || Math.abs(e.clientY - downAt.y) > 3)) downAt.moved = true;

    if (drag && drag.pointer === e.pointerId) {
      /* 拖洛特 */
      if (drag.lotte) {
        var lp = planePointOn(drag.plane);
        if (!lp) return;
        moveLotte(lp.x - drag.dx, lp.z - drag.dz);
        if (tipEl) tipEl.classList.remove("on");
        return;
      }

      /* 拖旋转手柄 */
      if (drag.rotate) {
        var rp = planePoint(drag.place);
        if (!rp) return;
        var ra = handleAngleAt(rp, drag.entry);
        /* 稍稍放宽环带判定，免得拖快了一出手就掉 */
        if (ra == null) ra = drag.place === "wall"
          ? Math.atan2(rp.y - drag.entry.obj.position.y, rp.x - drag.entry.obj.position.x)
          : Math.atan2(rp.z - drag.entry.obj.position.z, rp.x - drag.entry.obj.position.x);
        drag.entry.item.turn = drag.startTurn + (ra - drag.startAngle);
        placeObject(drag.entry);
        refreshSelectionRing();
        dirty = true;
        if (tipEl) tipEl.classList.remove("on");
        return;
      }

      var p = planePoint(drag.place);
      if (!p) return;
      var it = drag.entry.item;
      if (drag.place === "wall") {
        it.x = clamp(p.x - drag.dx, -2.9, 2.9);
        it.z = WALL_Z + 0.06;
        it.y = clamp(p.y - drag.dy, 0.55, H - 0.2);
      } else {
        it.x = clamp(p.x - drag.dx, -2.2, 2.2);
        it.z = clamp(p.z - drag.dz, WALL_Z + 0.35, 1.25);
      }
      placeObject(drag.entry);
      refreshSelectionRing();
      dirty = true;
      if (tipEl) tipEl.classList.remove("on");
      return;
    }

    var h = pickAt();
    var k = h ? (h.lotte ? "__lotte" : h.key) : null;

    /* 指针压在旋转手柄上时，光标提示可以转 */
    if (!h && mode === "build" && selected) {
      var cur3 = entries.find(function (x) { return x.key === selected; });
      var cur3p = cur3 ? planePoint(cur3.place === "wall" ? "wall" : (cur3.place === "table" ? "table" : "floor")) : null;
      if (cur3 && handleAngleAt(cur3p, cur3) != null) {
        hover = "__handle";
        cv.style.cursor = "grab";
        if (tipEl) {
          tipEl.textContent = cur3.id ? "拖动这圈箭头 · 转个角度" : "拖动这圈箭头";
          tipEl.style.left = Math.min(e.clientX - r.left, Math.max(8, r.width - 200)) + "px";
          tipEl.style.top = (e.clientY - r.top) + "px";
          tipEl.classList.add("on");
        }
        return;
      }
    }

    if (k !== hover) {
      hover = k;
      setLotteHot(k === "__lotte");
      cv.style.cursor = h ? (h.lotte ? "grab" : mode === "build" ? "grab" : "pointer") : "default";
      if (h && tipEl) {
        if (h.lotte) {
          tipEl.textContent = "洛特 · 贝格 —— 拖动换位置，点一下和她说话";
        } else {
          var w = workOf(h.id);
          tipEl.textContent = (w ? w.name : h.id) + (mode === "build" ? " · 拖动摆放" : " · 点击看图鉴");
        }
        tipEl.style.left = Math.min(e.clientX - r.left, Math.max(8, r.width - 200)) + "px";
        tipEl.style.top = (e.clientY - r.top) + "px";
        tipEl.classList.add("on");
      } else if (tipEl) tipEl.classList.remove("on");
    } else if (h && tipEl) {
      tipEl.style.left = Math.min(e.clientX - r.left, Math.max(8, r.width - 200)) + "px";
      tipEl.style.top = (e.clientY - r.top) + "px";
    }
    if (h) return;

    /* 观景模式：轻微视差 */
    if (mode !== "view") return;
    parallax.tx = ((e.clientX - r.left) / r.width - 0.5) * 0.34;
    parallax.ty = ((e.clientY - r.top) / r.height - 0.5) * 0.16;
  });

  function up(e) {
    if (drag && drag.pointer === e.pointerId) {
      /* 拖完洛特：动过就存位置，没动就是点她说话 */
      if (drag.lotte) {
        var movedL = Boolean(downAt && downAt.moved);
        drag = null;
        downAt = null;
        cv.style.cursor = "grab";
        if (movedL) { if (cb.onLotteMove) cb.onLotteMove(lottePos.x, lottePos.z); }
        else if (cb.onLotte) cb.onLotte();
        else if (window.Agent) window.Agent.open();
        return;
      }
      /* 转完手柄：把新朝向交回去存盘 */
      if (drag.rotate) {
        var rEntry = drag.entry;
        drag = null;
        downAt = null;
        cv.style.cursor = "grab";
        if (cb.onTurn) cb.onTurn(rEntry.item.key, rEntry.item.turn);
        refreshSelectionRing();
        dirty = true;
        return;
      }
      var it = drag.entry.item;
      drag = null;
      cv.style.cursor = "grab";
      if (cb.onMove) cb.onMove(it.key, it.x, it.z, it.place, it.y);
      refreshSelectionRing();
      dirty = true;
      return;
    }
    if (downAt && !downAt.moved) {
      var hit2 = pickAt();
      if (hit2 && hit2.lotte) {
        if (cb.onLotte) cb.onLotte();
        else if (window.Agent) window.Agent.open();
        downAt = null;
        return;
      }
      if (mode === "view") {
        var hit = hit2;
        if (hit && cb.onPick) cb.onPick(hit.item, e);
        else if (cb.onEmpty) cb.onEmpty();
      }
    }
    downAt = null;
  }
  ["pointerup", "pointercancel"].forEach(function (t) { cv.addEventListener(t, up); });
  /* setPointerCapture 之后浏览器可能立刻抛 lostpointercapture，
     此时手指还按着，不能当成抬手——真正的收尾交给 pointerup。 */

  cv.addEventListener("pointerleave", function () {
    if (tipEl) tipEl.classList.remove("on");
    hover = null;
    if (lotteHot) setLotteHot(false);
  });

  if (window.ResizeObserver) {
    new ResizeObserver(function () { resize(); }).observe(host);
  } else {
    window.addEventListener("resize", resize);
  }
}

function resize() {
  if (!renderer || !host) return;
  var w = host.clientWidth || 1, h = host.clientHeight || 1;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  fitCamera(w / h);
  camera.updateProjectionMatrix();
  faceCamera(true);
  touchShadows();
  dirty = true;
}

/* 房间 6.4 m 宽，按视口比例把相机拉到刚好装下 */
function fitCamera(aspect) {
  var vfov = camera.fov * Math.PI / 180;
  var tan = Math.tan(vfov / 2);
  var needH = (W + 0.7) / (2 * tan * Math.max(aspect, 0.6));
  var needV = (H + 0.55) / (2 * tan);
  var dist = Math.max(needH, needV, 6.4);
  camera.position.set(0, 1.52, WALL_Z + dist);
  camera.lookAt(camTarget);
  cameraCached = camera.position.clone();
}

function animate() {
  requestAnimationFrame(animate);
  if (!ready) return;
  if (!host || !host.offsetParent) return;

  parallax.x += (parallax.tx - parallax.x) * 0.08;
  parallax.y += (parallax.ty - parallax.y) * 0.08;
  if (Math.abs(parallax.x - parallax.tx) > 0.0005 || Math.abs(parallax.y - parallax.ty) > 0.0005) dirty = true;

  var base = cameraBase();
  camera.position.x = base.x + parallax.x;
  camera.position.y = base.y - parallax.y;
  camera.lookAt(camTarget);

  /* 洛特：站在场景里，朝镜头（相机固定，只在角度偏差超过阈值时才转） */
  if (lotteReady) faceCamera(false);

  if (dirty) { renderer.render(scene, camera); dirty = false; }
}

var cameraCached = null;
function cameraBase() {
  if (!cameraCached) cameraCached = camera.position.clone();
  return cameraCached;
}

/* ---------------- 对外 ---------------- */
window.Room3D = {
  mount: mount,
  syncItems: syncItems,
  setMode: function (m) { mode = m === "build" ? "build" : "view"; dirty = true; },
  setPlacement: function (p) { placement = p || "auto"; },
  setSelected: function (k) { selected = k; refreshSelectionRing(); dirty = true; },
  setPalette: setPalette,
  getPalette: function () { return { wall: PALETTE.wall, side: PALETTE.side, floor: PALETTE.floor, ceiling: PALETTE.ceiling }; },
  setLotte: setLotte,
  getLotte: function () { return { x: lottePos.x, z: lottePos.z }; },
  /* 诊断用：这个屏幕点是否落在选中物的旋转环带上 */
  ringHit: function (cx, cy) {
    var e = entries.find(function (x) { return x.key === selected; });
    if (!e) return null;
    var r = renderer.domElement.getBoundingClientRect();
    pointer.x = ((cx - r.left) / r.width) * 2 - 1;
    pointer.y = -((cy - r.top) / r.height) * 2 + 1;
    var y = e.place === "table" ? TABLE.top : 0;
    var plane = e.place === "wall"
      ? new THREE.Plane(new THREE.Vector3(0, 0, 1), -WALL_Z)
      : new THREE.Plane(new THREE.Vector3(0, 1, 0), -y);
    var pt = planePointOn(plane);
    var a = handleAngleAt(pt, e);
    return { on: a != null, angle: a, r: handleR };
  },
  /* 诊断用：在屏幕坐标上打一条射线，看命中了什么 */
  probe: function (cx, cy) {    var r = renderer.domElement.getBoundingClientRect();
    pointer.x = ((cx - r.left) / r.width) * 2 - 1;
    pointer.y = -((cy - r.top) / r.height) * 2 + 1;
    raycaster.setFromCamera(pointer, camera);
    var objs = entries.map(function (e) { return e.obj; });
    if (lotteRoot) objs.push(lotteRoot);
    var hits = raycaster.intersectObjects(objs, true);
    return hits.slice(0, 4).map(function (h) {
      return {
        name: h.object.name || h.object.type,
        dist: Math.round(h.distance * 100) / 100,
        lotte: underLotte(h.object),
        key: (function (n) { while (n && !n.userData.key) n = n.parent; return n ? n.userData.key : null; })(h.object)
      };
    });
  },
  isReady: function () { return ready; },
  hasModel: function (id) { return !!(window.MODEL_DATA && window.MODEL_DATA[id]) || !!(window.MODEL_MAP && window.MODEL_MAP[id]); },
  resolvePlace: function (id) {
    var w = workOf(id);
    return isWallWork(w) ? "wall" : isTableWork(w) ? "table" : "floor";
  },
  wallSize: function () { return { w: W, d: D, h: H }; },
  refresh: function () { dirty = true; },
  resize: resize,
  debug: function () {
    return entries.map(function (e) {
      return {
        id: e.id, place: e.place,
        pos: [e.obj.position.x, e.obj.position.y, e.obj.position.z],
        dims: e.dims, loaded: true
      };
    });
  },
  lotteScreen: function () {
    if (!lotteRoot) return null;
    var v = new THREE.Vector3();
    v.setFromMatrixPosition(lotteRoot.matrixWorld);
    v.y += 0.9;
    v.project(camera);
    return { x: v.x * 0.5 + 0.5, y: -v.y * 0.5 + 0.5 };
  },
  projectKey: function (key) {
    var e = entries.find(function (x) { return x.key === key; });
    if (!e) return null;
    var v = new THREE.Vector3();
    e.obj.getWorldPosition(v);
    v.project(camera);
    return { x: v.x * 0.5 + 0.5, y: -v.y * 0.5 + 0.5 };
  }
};
window.ROOM3D_BUILD = "v1129";
window.dispatchEvent(new Event("room3d-module-ready"));
