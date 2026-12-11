/* ===========================================================
   app.js — 索引 / 路由 / 客厅场景 / 图鉴 / 详情
   =========================================================== */
(function () {
  "use strict";

  var DB = window.DB;
  var E3 = window.Engine3D;
  var S = E3.Shapes;

  /* 过去 F015 嵌套桌没有本地 GLB，靠 Sketchfab 嵌入；现已接入本地四件套模型，
     不再需要这个兜底。保留空表以免旧路由报错。 */
  var SKETCHFAB = {};

  /* =========================================================
     一、索引与关系图数据
     ========================================================= */
  var idx = {};
  ["works", "people", "workshops", "themes", "stories", "places", "timeline"].forEach(function (k) {
    idx[k] = {};
    DB[k].forEach(function (o) { idx[k][o.id] = o; });
  });

  var KINDLABEL = {
    works: "作品", people: "人物", workshops: "工坊",
    themes: "主题", stories: "故事", places: "地点", timeline: "时间线"
  };
  var KINDCODE = { works: "w", people: "p", workshops: "k", themes: "t", stories: "s", places: "b", timeline: "l" };

  function find(id) {
    if (!id) return null;
    for (var k in idx) if (idx[k][id]) return { k: k, o: idx[k][id] };
    return null;
  }

  /* --- 建边 --- */
  var EDGES = [];
  var seen = {};
  function link(a, b, kind) {
    if (!a || !b || a === b) return;
    var key = a < b ? a + "|" + b + "|" + kind : b + "|" + a + "|" + kind;
    if (seen[key]) return;
    seen[key] = 1;
    EDGES.push({ a: a, b: b, kind: kind });
  }
  function ids(v) { return Array.isArray(v) ? v : (v ? [v] : []); }

  DB.works.forEach(function (w) {
    ids(w.did).forEach(function (p) { link(w.id, p, "design"); });
    ids(w.workshop).forEach(function (k) { link(w.id, k, "made"); });
    ids(w.themes).forEach(function (t) { link(w.id, t, "about"); });
  });
  DB.stories.forEach(function (s) {
    ids(s.wid).forEach(function (w) { link(s.id, w, "story"); });
    ids(s.themes).forEach(function (t) { link(s.id, t, "about"); });
    // 故事正文里出现的人物 ID
    var m = (s.people || "").match(/P\d{3}/g);
    if (m) m.forEach(function (p) { link(s.id, p, "about"); });
  });
  DB.people.forEach(function (p) {
    ids(p.wid).forEach(function (w) { link(p.id, w, "design"); });
    ids(p.pid).forEach(function (q) { link(p.id, q, "peer"); });
    ids(p.themes).forEach(function (t) { link(p.id, t, "about"); });
  });
  DB.workshops.forEach(function (k) {
    ids(k.wid).forEach(function (w) { link(k.id, w, "made"); });
    ids(k.pid).forEach(function (p) { link(k.id, p, "teach"); });
    ids(k.themes).forEach(function (t) { link(k.id, t, "about"); });
  });
  DB.places.forEach(function (b) {
    ids(b.pid).forEach(function (p) { link(b.id, p, "at"); });
    ids(b.wid).forEach(function (w) { link(b.id, w, "at"); });
  });
  DB.timeline.forEach(function (e) {
    ids(e.pid).forEach(function (p) { link(e.id, p, "when"); });
    ids(e.plid).forEach(function (b) { link(e.id, b, "when"); });
  });

  var ADJ = {};
  EDGES.forEach(function (e) {
    (ADJ[e.a] = ADJ[e.a] || []).push({ id: e.b, kind: e.kind });
    (ADJ[e.b] = ADJ[e.b] || []).push({ id: e.a, kind: e.kind });
  });

  /* =========================================================
     二、小工具
     ========================================================= */
  function el(tag, cls, html) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (html !== undefined) n.innerHTML = html;
    return n;
  }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c];
    });
  }
  function personName(id) { return idx.people[id] ? idx.people[id].name : id; }
  function shortName(s) { return String(s || "").replace(/（[^）]*）/g, "").replace(/\([^)]*\)/g, "").trim(); }

  /* 作品缩略图：离屏渲染一次，转 dataURL */
  var thumbCache = {};
  function thumb(work, size) {
    size = size || 80;
    var key = work.id + "@" + size;   /* 尺寸也进缓存键，避免小图被复用到大图 */
    if (thumbCache[key]) return thumbCache[key];
    /* 有真模型的，用离线渲染出来的实拍图，别用 canvas 灰模 */
    var shot = (window.THUMB_MAP || {})[work.id];
    if (shot) { thumbCache[key] = shot; return shot; }
    var cv = document.createElement("canvas");
    var dpr = 2;
    cv.width = size * dpr; cv.height = size * dpr;
    var ctx = cv.getContext("2d");
    var m = E3.forWork(work);
    /* 平面作品（海报 / 挂毯）正面看才看得清内容，斜侧视角只剩一块灰板 */
    var flat = m.label === "planar";
    E3.renderStatic(ctx, m.geo, size * dpr, size * dpr, flat
      ? { yaw: -0.09, pitch: 0.05, pad: 1.04, bg: "#EFEBE1", label: m.label }
      : { yaw: -0.62, pitch: 0.3, pad: 1.16, bg: "#EFEBE1", label: m.label });
    var url = cv.toDataURL("image/png");
    thumbCache[key] = url;
    return url;
  }

  /* =========================================================
     三、路由
     ========================================================= */
  var App = { view: "home", nav: "home", workId: null, graphRoot: null, eraKey: null };
  window.App = App;

  function go(hash) { location.hash = hash; }

  /* 一级板块 —— 顶栏高亮跟着它走。
     作品详情挂在「作品库」下面：从图鉴卡片点进来，算作品库的下一页；
     从时间轴的年页点进来，算时间轴的下一页（selectWork 用 replaceState，不触发重路由）。 */
  var NAV_OF = {
    home: "home", timeline: "timeline", era: "timeline",
    library: "library", catalog: "library",
    workshops: "workshops", people: "people", stories: "stories", graph: "graph"
  };
  var IS_SECTION = { library: 1, workshops: 1, people: 1, stories: 1 };

  function sideAgentHost(view) {
    if (!view) return null;
    if (view.id === 'view-home') return document.getElementById('homeAgent');
    if (view.id === 'view-graph') return document.getElementById('graphAgent');
    if (view.classList.contains('era-view')) return document.getElementById('timelineAgent');
    if (view.classList.contains('sec-view') && !view.classList.contains('sec-detail')) return view.querySelector('.sec-agent');
    return null;
  }

  // 只移动唯一的聊天节点，保留消息、草稿和监听器。
  App.mountSideAgent = function (chat) {
    var view = document.querySelector('.view.on');
    var host = sideAgentHost(view);
    if (!chat || !host) return false;
    if (chat.parentNode !== host) host.appendChild(chat);
    var wasOpen = view.classList.contains('side-agent-open');
    view.classList.add('side-agent-open');
    if (view.id === 'view-graph' && !wasOpen && window.Graph) window.Graph.reframe();
    return true;
  };

  App.releaseSideAgent = function (chat) {
    var host = chat && chat.parentElement;
    if (!host) return;
    if (host.classList.contains('story-chat-host')) {
      document.body.appendChild(chat);
      host.parentElement.querySelector('[data-tab="content"]').click();
      return;
    }
    if (host.classList.contains('agent-inline-host')) {
      /* 详情页里的 × 就是面板头部那个：收起问答，同时把两栏布局还原 */
      var inlineView = host.parentElement;
      host.classList.add('agent-inline-hidden');
      if (inlineView) inlineView.classList.remove('inline-agent-open');
      document.body.appendChild(chat);
      return;
    }
    if (!host.classList.contains('page-agent')) return;
    var view = host.parentElement;
    var wasOpen = view.classList.contains('side-agent-open');
    view.classList.remove('side-agent-open');
    document.body.appendChild(chat);
    if (host.id === 'graphAgent' && wasOpen && view.classList.contains('on') && window.Graph) window.Graph.reframe();
  };

  function route() {
    if (window.InfoPanel) window.InfoPanel.close();
    var h = (location.hash || "#/home").replace(/^#\/?/, "");
    var parts = h.split("/");
    var v = parts[0] || "home";

    if (v === "catalog") { App.view = "catalog"; App.workId = parts[1] || App.workId; App.eraKey = null; }
    else if (v === "timeline") { App.view = "catalog"; App.eraKey = null; App.workId = null; }
    else if (v === "era") { App.view = "catalog"; App.eraKey = parts[1] || null; }
    else if (v === "graph") { App.view = "graph"; App.graphRoot = parts[1] || App.graphRoot; }
    else if (IS_SECTION[v]) { App.view = v; }
    else { App.view = "home"; }
    App.nav = NAV_OF[v] || "home";

    var openChat = document.querySelector('#agent.on');
    var chatView = openChat && openChat.closest('.view');
    if (chatView && (chatView.id !== 'view-' + App.view ||
        (openChat.parentElement.id === 'timelineAgent' && App.nav !== 'timeline'))) {
      if (window.Agent) window.Agent.close();
    }
    if (window.Sections && App.view !== 'stories') window.Sections.leaveStory();

    document.querySelectorAll(".view").forEach(function (n) { n.classList.remove("on"); });
    document.querySelectorAll("#mainnav a").forEach(function (n) {
      n.classList.toggle("on", n.getAttribute("data-view") === App.nav);
    });

    if (App.view === "home") {
      document.getElementById("view-home").classList.add("on");
      closeRoomCard();
    } else if (App.view === "catalog") {
      document.getElementById("view-catalog").classList.add("on");
      if (App.eraKey) {
        var isYear = /^\d{4}$/.test(App.eraKey);
        if (isYear) {
          var ey = Number(App.eraKey);
          var est = stageOfYear(ey);
          openOnlyStage(est ? est.key : null);
          openYear = ey;
          showEra("year", App.eraKey);
        } else if (groupByKey(App.eraKey)) {
          var g = groupByKey(App.eraKey);
          openOnlyStage(g.attach);
          openYear = null;
          showEra("group", App.eraKey);
        } else {
          openOnlyStage(App.eraKey);
          openYear = null;
          showEra("stage", App.eraKey);
        }
      } else if (App.workId) {
        selectWork(App.workId, true);
      } else if (App.nav === "timeline") {
        /* 「时间轴」入口：停在当前（或第一个）时期的概览页 */
        var kt = activeEra ? activeEra.type : "stage";
        var kk = activeEra ? activeEra.key : STAGES[0].key;
        if (kt === "stage") openOnlyStage(kk);
        openYear = kt === "year" ? Number(kk) : null;
        showEra(kt, kk);
      } else if (!currentWork) {
        selectWork(DB.works[0].id, true, true);
      }
      resizeViewer();
    } else if (App.view === "graph") {
      document.getElementById("view-graph").classList.add("on");
      var gr = App.graphRoot;
      App.graphRoot = null;
      if (window.Graph) window.Graph.enter(gr || null);
    } else {
      document.getElementById("view-" + App.view).classList.add("on");
      if (window.Sections) window.Sections.enter(App.view, parts[1]);
    }
    if (window.Agent && !IS_SECTION[App.view]) window.Agent.setContext(currentWork, null);
    if (App.view === "home" && room3dReady && window.Room3D) {
      if (window.Agent && window.Agent.refreshQuick) window.Agent.refreshQuick();
      window.Room3D.refresh();
      window.Room3D.resize && window.Room3D.resize();
    }
  }
  window.addEventListener("hashchange", route);

  /* =========================================================
     四、客厅场景（canvas 2.5D）
     ========================================================= */
  var ROOM = { x: 300, z0: -200, z1: 280, h: 210, eye: 115 };
  var TAPESTRY = (function () {
    var p = [], cols = ["#C9A24A", "#8E4B3C", "#3E4B3A", "#C9342B", "#DCD3BF", "#2B3E52"];
    for (var i = 0; i < 10; i++) p.push({ x: -40, y: 6 + i * 11.4, w: 80, h: 7.6, c: cols[i % 6] });
    return p;
  })();
  var SCENE = [
    { id: "G009", geo: S.planar({ w: 100, h: 122, bg: "#1E3A56", parts: [
        { x: -40, y: 74, w: 26, h: 30, c: "#E0A92E" },
        { x: -16, y: 38, r: 16, c: "#C9342B", round: true },
        { x: 10, y: 8, w: 2.6, h: 104, c: "#1A1A1A" },
        { x: -42, y: 30, w: 78, h: 2.6, c: "#F0EAD8" }
      ] }), pos: [-140, 88, -196] },
    { id: "T008", geo: S.planar({ w: 86, h: 116, bg: "#7E4235", parts: TAPESTRY }), pos: [150, 86, -196] },
    { id: "L003", geo: S.lamp({ kind: "pendant" }), pos: [-40, 66, -72] },
    /* 两把主椅用真 GLB 的离线渲染贴图（透明底），灰模参数化留作兜底 */
    { id: "F001", geo: S.wassily(), pos: [-196, 0, 44], sprite: "wassily", sy: 1.06 },
    { id: "F007", geo: S.nest(), pos: [-22, 0, -42] },
    { id: "M001", geo: S.vessel({ kind: "pot" }), pos: [-22, 67, -42] },
    { id: "F002", geo: S.barcelona(), pos: [96, 0, 50], sprite: "barcelona", sy: 1.12 },
    { id: "F009", geo: S.cart(), pos: [212, 0, -12] },
    { id: "L001", geo: S.lamp({ kind: "dome" }), pos: [212, 74, -12] }
  ];

  /* colors 走二维兜底画布：后墙 / 侧墙 / 天花 / 地面
     palette 走真 3D 房间：墙 / 侧墙 / 地面 / 天花板
     三套预设靠墙与地的冷暖分出性格，不只是换几件家具 */
  var ROOM_LAYOUTS = {
    dessau: {
      title: "一九二六 · 德绍起居室",
      colors: ["#E3DBC8", "#D6CDB6", "#CDC4AC", "#C6B99C"],
      palette: { back: "#E3DBC8", left: "#D9D0B9", right: "#D2C9B1", floor: "#C6B99C", ceiling: "#F2ECDD" }
    },
    salon: {
      title: "钢管会客室 · 镀铬与皮革",
      colors: ["#DDE2E3", "#C4CCCE", "#D2D8D9", "#959C9D"],
      palette: { back: "#DDE2E3", left: "#CBD3D4", right: "#C2CACC", floor: "#8F9797", ceiling: "#EFF3F3" }
    },
    atelier: {
      title: "色彩工作室 · 绘画与织物",
      colors: ["#EBD5A6", "#D8BC80", "#E2CA92", "#B07B45"],
      palette: { back: "#EBD5A6", left: "#E0C88E", right: "#D6BC7E", floor: "#B07B45", ceiling: "#F5E9CE" }
    },
    custom: {
      title: "我的客厅 · 自由搭建",
      colors: ["#EFE9DB", "#DADBD5", "#E7E1CC", "#D5C8AE"],
      palette: { back: "#EFE9DB", left: "#E6E0D0", right: "#DED8C6", floor: "#D5C8AE", ceiling: "#F5F1E6" }
    }
  };

  /* 自定义客厅的墙与地：用户改哪块就存哪块 */
  var ROOM_PALETTE_KEY = "bauhaus-room-palette-v1";
  var customPalette = {
    back: "#EFE9DB", left: "#E6E0D0", right: "#DED8C6", floor: "#D5C8AE", ceiling: "#F5F1E6"
  };

  /* 只有浏览器拿不到 WebGL 时才走二维兜底，用一张示意场景顶上 */
  function sceneForRoom() { return SCENE; }

  /* 三套预设：坐标单位是米，x 左右、z 纵深（后墙 z = -2.3），place 决定落地 / 上墙 / 上桌。
     全部用 models/ 里导入的 GLB 真模型，尺寸按实物高度归一化。 */
  var ROOM3D_PRESETS = {
    dessau: [
      { id: "G009", x: -1.55, z: -2.24, turn: 0, place: "wall" },
      { id: "T008", x: 0.12, z: -2.24, turn: 0, place: "wall" },
      { id: "G011", x: 1.72, z: -2.24, turn: 0, place: "wall" },
      { id: "F001", x: -2.08, z: 0.32, turn: 0.62, place: "floor" },
      { id: "F002", x: 1.32, z: 0.58, turn: -0.44, place: "floor" },
      { id: "F003", x: -1.42, z: -1.42, turn: 0.92, place: "floor" },
      { id: "M001", x: -0.16, z: -0.46, turn: 0.35, place: "table" },
      { id: "M007", x: 0.19, z: -0.32, turn: -0.5, place: "table" },
      { id: "M008", x: 0.03, z: -0.58, turn: 0.2, place: "table" }
    ],
    salon: [
      { id: "G017", x: -1.28, z: -2.24, turn: 0, place: "wall" },
      { id: "G012", x: 0.98, z: -2.24, turn: 0, place: "wall" },
      { id: "F001", x: -2.18, z: 0.58, turn: 0.62, place: "floor" },
      { id: "F005", x: 2.05, z: 0.42, turn: -0.75, place: "floor" },
      { id: "F011", x: 2.28, z: -1.05, turn: 0.92, place: "floor" },
      { id: "L001", x: 0.26, z: -0.58, turn: 0.4, place: "table" },
      { id: "G015", x: -0.14, z: -0.42, turn: 0.3, place: "table" }
    ],
    atelier: [
      { id: "G010", x: -1.5, z: -2.24, turn: 0, place: "wall" },
      { id: "T005", x: 0.05, z: -2.24, turn: 0, place: "wall" },
      { id: "G018", x: 1.55, z: -2.24, turn: 0, place: "wall" },
      { id: "F016", x: -1.95, z: 0.28, turn: 0.55, place: "floor" },
      { id: "O006", x: 1.86, z: 0.46, turn: -0.5, place: "floor" },
      { id: "M001", x: -0.2, z: -0.44, turn: 0.3, place: "table" },
      { id: "M008", x: 0.2, z: -0.36, turn: -0.4, place: "table" }
    ]
  };

  var ROOM_STORAGE = "bauhaus-room-3d-v2";
  var ROOM_LOTTE_KEY = "bauhaus-room-lotte-v1";
  var roomMode = "dessau", customRoom = [], selectedRoom = null, roomSerial = 0, roomDrag = null;
  var room3dReady = false, room3dTried = false, roomSaveFailed = false;
  var lotteSaved = { x: -1.62, z: 1.02 };

  /* ---------------- 房间配色 ---------------- */
  function shadeHex(hex, t) {
    var n = parseInt(String(hex).replace("#", ""), 16);
    if (!Number.isFinite(n)) return hex;
    var f = function (v) { return Math.max(0, Math.min(255, Math.round(v * (1 + t)))); };
    var r = f((n >> 16) & 255), g = f((n >> 8) & 255), b = f(n & 255);
    return "#" + [r, g, b].map(function (v) { return ("0" + v.toString(16)).slice(-2); }).join("");
  }

  function paletteOf(mode) {
    if (mode === "custom") {
      return {
        back: customPalette.back, left: customPalette.left, right: customPalette.right,
        floor: customPalette.floor, ceiling: customPalette.ceiling
      };
    }
    return (ROOM_LAYOUTS[mode] && ROOM_LAYOUTS[mode].palette) || ROOM_LAYOUTS.dessau.palette;
  }

  function applyPalette() {
    if (!room3dReady || !window.Room3D || !window.Room3D.setPalette) return;
    window.Room3D.setPalette(paletteOf(roomMode));
  }

  var PALETTE_FIELDS = [
    ["roomColorBack", "back"], ["roomColorLeft", "left"], ["roomColorRight", "right"],
    ["roomColorCeil", "ceiling"], ["roomColorFloor", "floor"]
  ];
  function syncPaletteInputs() {
    PALETTE_FIELDS.forEach(function (pair) {
      var inp = roomCtl(pair[0]);
      var v = customPalette[pair[1]];
      if (inp && v && String(inp.value).toLowerCase() !== String(v).toLowerCase()) inp.value = v;
    });
  }

  function restorePalette() {
    try {
      var s = JSON.parse(localStorage.getItem(ROOM_PALETTE_KEY) || "null");
      if (s) {
        PALETTE_FIELDS.forEach(function (pair) {
          var k = pair[1];
          var v = s[k] || (k === "back" ? s.wall : k === "left" || k === "right" ? s.side : "");
          if (/^#[0-9a-f]{6}$/i.test(v || "")) customPalette[k] = v;
        });
      }
    } catch (e) { /* 读不到就用默认色 */ }
  }
  function savePalette() {
    try { localStorage.setItem(ROOM_PALETTE_KEY, JSON.stringify(customPalette)); } catch (e) { /* 忽略 */ }
  }

  /* 桌子就是普通家具：用户从作品库加一张「家具·桌」，器物再摆上去 */
  function surfaces() {
    if (room3dReady && window.Room3D && window.Room3D.surfaces) return window.Room3D.surfaces();
    return [];
  }
  function restoreLotte() {
    try {
      var s = JSON.parse(localStorage.getItem(ROOM_LOTTE_KEY) || "null");
      if (s && Number.isFinite(s.x) && Number.isFinite(s.z)) { lotteSaved.x = s.x; lotteSaved.z = s.z; }
    } catch (e) { /* 忽略 */ }
  }
  function saveLotte(x, z) {
    lotteSaved.x = x; lotteSaved.z = z;
    try { localStorage.setItem(ROOM_LOTTE_KEY, JSON.stringify({ x: x, z: z })); } catch (e) { /* 忽略 */ }
  }

  function hasRoomModel(id) {
    if (window.Room3D) return window.Room3D.hasModel(id);
    return !!(window.MODEL_DATA && window.MODEL_DATA[id]) || !!(window.MODEL_MAP && window.MODEL_MAP[id]);
  }
  function autoPlace(id) {
    if (window.Room3D) return window.Room3D.resolvePlace(id);
    var w = idx.works[id];
    return /绘画|平面|纺织|摄影/.test((w && w.cat) || "") ? "wall" : /器皿|茶具|棋具|台灯/.test(((w && w.cat) || "") + (w && w.name)) ? "table" : "floor";
  }
  function clampRoomPos(item) {
    if (item.place === "wall") {
      var side = item.wall === "left" || item.wall === "right" ? item.wall : "back";
      item.wall = side;
      if (side === "back") {
        item.x = Math.max(-2.75, Math.min(2.75, item.x));
        item.z = -2.24;
      } else {
        item.z = Math.max(-1.95, Math.min(1.95, item.z));
        item.x = side === "left" ? -3.2 : 3.2;
      }
    } else {
      item.x = Math.max(-2.2, Math.min(2.2, item.x));
      item.z = Math.max(-1.95, Math.min(1.25, item.z));
    }
  }
  function saveRoom() {
    try {
      localStorage.setItem(ROOM_STORAGE, JSON.stringify(customRoom.map(function (a) {
        return [a.id, a.x, a.z, a.turn, a.place, a.wall || null, a.scale || 1,
          a.host || null, Number.isFinite(a.ox) ? a.ox : null, Number.isFinite(a.oz) ? a.oz : null];
      })));
      roomSaveFailed = false;
    } catch (e) { roomSaveFailed = true; }
  }
  function restoreRoom() {
    try {
      var saved = JSON.parse(localStorage.getItem(ROOM_STORAGE) || "[]");
      if (!Array.isArray(saved)) return;
      saved.slice(0, 18).forEach(function (a) {
        if (!Array.isArray(a) || !idx.works[a[0]] || !hasRoomModel(a[0])) return;
        if (!a.slice(1, 4).every(Number.isFinite) || a.length < 5) return;
        var place = /^(floor|table|wall)$/.test(a[4]) ? a[4] : "floor";
        var wall = a[5] === "left" || a[5] === "right" ? a[5] : "back";
        var sc = Number(a[6]);
        var item = {
          id: a[0], key: String(++roomSerial), x: a[1], z: a[2], turn: a[3], place: place,
          wall: wall, scale: Number.isFinite(sc) ? sc : 1,
          host: typeof a[7] === "string" ? a[7] : null,
          ox: Number.isFinite(a[8]) ? a[8] : 0,
          oz: Number.isFinite(a[9]) ? a[9] : 0
        };
        clampRoomPos(item); customRoom.push(item);
      });
    } catch (e) { /* 本地存储不可访问时仍可使用编辑器。 */ }
  }

  function roomItem() { return customRoom.find(function (a) { return a.key === selectedRoom; }); }
  function roomCtl(id) { return document.getElementById(id); }

  function currentRoomItems() {
    if (roomMode === "custom") return customRoom;
    return (ROOM3D_PRESETS[roomMode] || []).map(function (it, i) {
      return {
        key: "preset-" + roomMode + "-" + i, id: it.id, x: it.x, z: it.z, turn: it.turn,
        place: it.place, wall: it.wall || "back", scale: it.scale || 1
      };
    });
  }
  function syncRoom3D() {
    if (!room3dReady || !window.Room3D) return;
    if (window.Room3D.setTable) window.Room3D.setTable(roomMode !== "custom");
    window.Room3D.syncItems(currentRoomItems());
    window.Room3D.setMode(roomMode === "custom" ? "build" : "view");
    window.Room3D.setSelected(roomMode === "custom" ? selectedRoom : null);
  }

  function refreshPlaced() {
    var placed = roomCtl("roomPlaced"), item = roomItem();
    placed.replaceChildren(new Option("选择已摆作品", ""));
    customRoom.forEach(function (a, i) { placed.add(new Option((i + 1) + " · " + idx.works[a.id].name, a.key)); });
    placed.value = selectedRoom || "";
    placed.disabled = !customRoom.length;
    roomCtl("roomLayoutTools").querySelectorAll("[data-room-move], #roomTurn, #roomRemove, #roomDetails, #roomSmaller, #roomBigger").forEach(function (b) { b.disabled = !item; });
    var sv = roomCtl("roomScaleVal");
    if (sv) {
      sv.textContent = item ? Math.round((Number(item.scale) || 1) * 100) + "%" : "—";
      sv.classList.toggle("is-off", !item);
    }
    var placeName = { floor: "地面", table: "桌面", wall: "墙面" };
    var where = item ? " · " + (placeName[item.place] || "地面") : "";
    roomCtl("roomBuildStatus").textContent = customRoom.length + " / 18 件" + where + (item ? " · 已选 " + idx.works[item.id].name : "") + " · " + (roomSaveFailed ? "此浏览器不允许保存" : "布局保存在当前浏览器");
    roomCtl("roomAdd").disabled = customRoom.length >= 18 || !roomCtl("roomWorkPicker").value;
    syncHostPicker();
  }
  /* 桌面上能摆东西的桌子：作品类别含「桌」，可能有好几张 */
  function syncHostPicker() {
    var sel = roomCtl("roomTableHost"), row = roomCtl("roomHostRow"), hint = roomCtl("roomHostHint");
    if (!sel || !row) return;
    var list = surfaces(), prev = sel.value;
    sel.replaceChildren();
    list.forEach(function (s) {
      var nm = idx.works[s.id] ? idx.works[s.id].name : "桌子";
      var side = s.x < -0.35 ? "左" : s.x > 0.35 ? "右" : "中";
      sel.add(new Option(nm + " · " + side, s.key));
    });
    if (list.some(function (s) { return s.key === prev; })) sel.value = prev;
    row.hidden = !list.length;
    sel.disabled = !list.length;
    if (hint) {
      var onTable = roomCtl("roomPlace") && roomCtl("roomPlace").value === "table";
      hint.textContent = onTable
        ? "新加的器物会摆到这张桌上"
        : (list.length ? "位置选「桌面」时，器物摆到这张桌" : "先从作品库加一张「家具·桌」");
    }
  }
  function refreshRoomPicker() {
    var q = roomCtl("roomWorkSearch").value.trim().toLowerCase(), picker = roomCtl("roomWorkPicker"), prev = picker.value;
    var works = DB.works.filter(function (w) {
      if (!hasRoomModel(w.id) || /^A0|^B0|^B2/.test(w.id)) return false;
      return [w.id, w.name, w.en, w.cat].join(" ").toLowerCase().includes(q);
    });
    picker.replaceChildren(new Option(works.length ? "从作品库选一件（" + works.length + " 件有 3D 模型）" : "没有匹配作品", ""));
    works.forEach(function (w) { picker.add(new Option(w.id + " · " + w.name, w.id)); });
    if (works.some(function (w) { return w.id === prev; })) picker.value = prev;
    else if (q && works.length) picker.selectedIndex = 1;
    refreshPlaced();
  }

  function bindRoomBuilder() {
    restoreRoom();
    restorePalette();
    restoreLotte();
    roomCtl("roomLayoutTools").querySelectorAll("[data-layout]").forEach(function (b) {
      b.onclick = function () {
        if (!room3dReady) {
          roomCtl("roomBuildStatus").textContent = "当前浏览器未能启用 3D（WebGL 不可用），先显示的是二维示意客厅";
          return;
        }
        roomMode = b.dataset.layout;
        selectedRoom = null;
        closeRoomCard();
        roomCtl("roomTitle").textContent = ROOM_LAYOUTS[roomMode].title;
        roomCtl("roomIntro").textContent = roomMode === "custom"
          ? "从作品库选件摆进来：绘画会自动上墙，器物会摆到已有的桌子上；桌子也是普通家具，拖它的时候桌上的东西一起走"
          : "点击器物了解作品 · 陈设用图鉴里的 3D 模型搭成，是对当时趣味的策展式还原";
        roomCtl("roomBuild").hidden = roomMode !== "custom";
        b.parentElement.querySelectorAll("[data-layout]").forEach(function (t) { t.setAttribute("aria-pressed", String(t === b)); });
        applyPalette();
        syncRoom3D();
        refreshPlaced();
        syncPaletteInputs();
      };
    });
    roomCtl("roomWorkSearch").oninput = refreshRoomPicker;
    roomCtl("roomWorkPicker").onchange = refreshPlaced;
    roomCtl("roomPlaced").onchange = function () {
      selectedRoom = this.value || null;
      if (room3dReady && window.Room3D) window.Room3D.setSelected(selectedRoom);
      refreshPlaced();
    };
    if (roomCtl("roomPlace")) roomCtl("roomPlace").onchange = function () {
      if (room3dReady && window.Room3D && window.Room3D.setPlacement) window.Room3D.setPlacement(this.value);
      syncHostPicker();
    };
    /* 换桌面归属时顺手把那张桌选中，画面上有红环，能看清是哪一张 */
    if (roomCtl("roomTableHost")) roomCtl("roomTableHost").onchange = function () {
      var key = this.value;
      if (!key) return;
      selectedRoom = key;
      roomCtl("roomPlaced").value = key;
      if (room3dReady && window.Room3D) window.Room3D.setSelected(key);
      refreshPlaced();
    };
    roomCtl("roomAdd").onclick = function () {
      var id = roomCtl("roomWorkPicker").value;
      if (!idx.works[id] || customRoom.length >= 18 || !hasRoomModel(id)) return;
      var st0 = roomCtl("roomBuildStatus");
      var chosen = roomCtl("roomPlace") ? roomCtl("roomPlace").value : "auto";
      var place = chosen === "auto" ? autoPlace(id) : chosen;
      var isSurface = window.Room3D && window.Room3D.isSurface ? window.Room3D.isSurface(id) : false;
      var surface = null;
      /* 桌子本身不能再摆到另一张桌上 */
      if (isSurface && place === "table") {
        place = "floor";
        if (st0) st0.textContent = "桌子只能落在地上——先把位置改成「地面」或「自动摆放」";
      }
      /* 桌面：壶杯这些要先有一张「家具·桌」，桌面归属下拉里选哪张就摆哪张 */
      if (place === "table") {
        var list = surfaces();
        var want = roomCtl("roomTableHost") ? roomCtl("roomTableHost").value : "";
        surface = list.filter(function (s) { return s.key === want; })[0] || list[0] || null;
        if (!surface) {
          if (chosen !== "auto") {
            if (st0) st0.textContent = "房间还没有桌子——先从作品库摆一张「家具·桌」进来，器物才摆得上桌面";
            return;
          }
          place = "floor";
        }
      }
      var x = 0, z = 0, ox = 0, oz = 0;
      if (place === "wall") {
        x = -2.4 + (customRoom.filter(function (a) { return a.place === "wall"; }).length % 5) * 1.2;
        z = -2.24;
      } else if (place === "table" && surface) {
        /* 桌面上按格排开，避免叠在一起 */
        var n = customRoom.filter(function (a) { return a.place === "table" && a.host === surface.key; }).length;
        ox = (n % 3 - 1) * Math.min(0.18, surface.rx * 0.45);
        oz = (Math.floor(n / 3) - 0.5) * Math.min(0.16, surface.rz * 0.4);
        x = surface.x; z = surface.z;
      } else if (isSurface) {
        /* 桌子默认摆中间偏后，别一上来就挤在角落 */
        var sn = customRoom.filter(function (a) {
          return a.place !== "table" && window.Room3D.isSurface && window.Room3D.isSurface(a.id);
        }).length;
        x = sn ? -0.7 + (sn % 2) * 1.4 : 0;
        z = -0.35;
      } else {
        var m = customRoom.filter(function (a) { return a.place !== "wall"; }).length;
        x = -2.1 + (m % 4) * 1.35;
        z = 0.5 - Math.floor(m / 4) * 1.15;
      }
      var item = {
        id: id, key: String(++roomSerial), x: x, z: z, turn: 0, place: place,
        wall: "back", scale: 1,
        host: place === "table" && surface ? surface.key : null,
        ox: ox, oz: oz
      };
      clampRoomPos(item);
      customRoom.push(item); selectedRoom = item.key; saveRoom(); refreshPlaced(); syncRoom3D();
      if (st0 && isSurface && chosen === "table") {
        st0.textContent = "桌子只能落在地上——它本身就是家具，器物会摆到它的桌面上";
      } else if (st0 && place === "table" && surface) {
        st0.textContent = "已摆到 " + (idx.works[surface.id] ? idx.works[surface.id].name : "桌面") + " 上——拖动桌子，它会跟着走";
      }
    };
    /* 桌面归属：房间里有哪些桌子，器物就摆到哪张上去 */
    roomCtl("roomLayoutTools").querySelectorAll("[data-room-move]").forEach(function (b) {
      b.onclick = function () {
        var a = roomItem(), d = b.dataset.roomMove.split(",").map(Number);
        if (!a) return;
        if (a.place === "table" && a.host) {
          /* 桌上的器物挪的是桌面局部坐标 */
          a.ox += d[0]; a.oz += d[1];
        } else {
          a.x += d[0]; a.z += d[1];
          clampRoomPos(a);
        }
        saveRoom(); refreshPlaced(); syncRoom3D();
      };
    });
    var turnBtn = roomCtl("roomTurn");
    if (turnBtn) turnBtn.onclick = function () {
      var a = roomItem();
      if (!a) return;
      a.turn = (a.turn + Math.PI / 12) % (Math.PI * 2);
      saveRoom(); syncRoom3D();
    };
    /* 自定义客厅：后墙 / 左墙 / 右墙 / 天花板 / 地面各自调色 */
    syncPaletteInputs();
    PALETTE_FIELDS.forEach(function (pair) {
      var inp = roomCtl(pair[0]);
      if (!inp) return;
      inp.oninput = function () {
        customPalette[pair[1]] = this.value;
        savePalette();
        if (roomMode === "custom") applyPalette();
      };
    });
    var pReset = roomCtl("roomColorReset");
    if (pReset) pReset.onclick = function () {
      customPalette = {
        back: "#EFE9DB", left: "#E6E0D0", right: "#DED8C6", floor: "#D5C8AE", ceiling: "#F5F1E6"
      };
      savePalette();
      syncPaletteInputs();
      if (roomMode === "custom") applyPalette();
    };
    /* 桌子是普通家具：桌上有东西时不允许直接移除桌子 */
    /* 缩放：选中哪件就放大缩小，0.55–2.1 倍 */
    [["roomSmaller", -0.12], ["roomBigger", 0.12]].forEach(function (pair) {
      var b = roomCtl(pair[0]);
      if (!b) return;
      b.onclick = function () {
        var a = roomItem();
        if (!a) return;
        var cur = Number(a.scale) || 1;
        a.scale = Math.max(0.55, Math.min(2.1, Math.round((cur + pair[1]) * 100) / 100));
        if (room3dReady && window.Room3D && window.Room3D.setScale) window.Room3D.setScale(a.key, a.scale);
        saveRoom(); refreshPlaced();
      };
    });
    roomCtl("roomRemove").onclick = function () {
      var a = roomItem(), st = roomCtl("roomBuildStatus");
      if (!a) return;
      var onIt = customRoom.filter(function (b) { return b.place === "table" && b.host === a.key; });
      if (onIt.length) {
        if (st) st.textContent = "桌上还摆着 " + onIt.length + " 件器物，先把它们挪到地面或墙上，再移除这张桌子";
        return;
      }
      customRoom = customRoom.filter(function (b) { return b.key !== selectedRoom; });
      selectedRoom = null; saveRoom(); refreshPlaced(); syncRoom3D();
    };
    roomCtl("roomDetails").onclick = function () { var a = roomItem(); if (a) go("#/catalog/" + a.id); };
    refreshRoomPicker();
    refreshPlaced();
  }

  /* ---------------- 洛特搭的客厅落地 ----------------
     roomgen.js 只出数据（id / 坐标 / 朝向 / 摆放面），这里负责写进自定义布局：
     切到「我的客厅」、同步三维、存盘，之后用户照常拖动。 */
  function applyGeneratedRoom(items) {
    if (!room3dReady) return false;
    var list = (items || []).slice(0, 18);
    customRoom = list.map(function (it) {
      if (!idx.works[it.id] || !hasRoomModel(it.id)) return null;
      var place = /^(floor|table|wall)$/.test(it.place) ? it.place : autoPlace(it.id);
      var item = {
        id: it.id, key: String(++roomSerial),
        x: Number(it.x) || 0, z: Number(it.z) || 0,
        turn: Number.isFinite(it.turn) ? it.turn : 0,
        place: place
      };
      clampRoomPos(item);
      if (Number.isFinite(it.y)) item.y = it.y;
      return item;
    }).filter(Boolean);

    /* 洛特摆的器物要摆在桌面上：列表里没有桌子就补一张，再把它们挂上去 */
    var onTable = customRoom.filter(function (a) { return a.place === "table"; });
    if (onTable.length && !customRoom.some(function (a) { return a.id === "F010"; })) {
      customRoom.unshift({
        id: "F010", key: String(++roomSerial), x: 0, z: -0.45, turn: 0,
        place: "floor", wall: "back", scale: 1, host: null, ox: 0, oz: 0
      });
    }
    var hostTable = customRoom.find(function (a) { return a.id === "F010"; });
    if (hostTable) {
      onTable.forEach(function (a) {
        a.host = hostTable.key;
        a.ox = Math.max(-0.36, Math.min(0.36, a.x - hostTable.x));
        a.oz = Math.max(-0.26, Math.min(0.26, a.z - hostTable.z));
      });
    } else {
      onTable.forEach(function (a) { a.place = "floor"; });
    }

    selectedRoom = null;
    roomMode = "custom";
    closeRoomCard();

    var tools = roomCtl("roomLayoutTools");
    if (tools) tools.querySelectorAll("[data-layout]").forEach(function (b) {
      b.setAttribute("aria-pressed", String(b.dataset.layout === "custom"));
    });
    var ti = roomCtl("roomTitle"), intro = roomCtl("roomIntro"), build = roomCtl("roomBuild");
    if (ti) ti.textContent = ROOM_LAYOUTS.custom.title;
    if (intro) intro.textContent = "洛特按您说的摆的：可以接着拖动、旋转、拿掉，布局会存在这台设备上";
    if (build) build.hidden = false;

    saveRoom();
    applyPalette();
    syncRoom3D();
    refreshPlaced();
    syncPaletteInputs();
    return true;
  }

  window.RoomLayout = {
    apply: applyGeneratedRoom,
    ready: function () { return room3dReady; },
    count: function () { return customRoom.length; }
  };

  function openRoomCard3D(item, ev) {
    var w = idx.works[item.id];
    if (!w) return;
    var cardEl = document.getElementById("roomCard");
    var wrap = document.getElementById("room");
    cardEl.querySelector(".rc-no").textContent = "NO. " + w.id;
    cardEl.querySelector(".rc-name").textContent = w.name;
    cardEl.querySelector(".rc-en").textContent = w.en || "";
    var who = ids(w.did).map(personName).join("、") || w.designer || "—";
    cardEl.querySelector(".rc-meta").innerHTML = esc(w.year || "") + "　·　" + esc(shortName(who)) + "<br>" + esc(w.cat || "");
    var desc = String(w.concept || w.rel || "").trim();
    if (desc.length > 62) desc = desc.slice(0, 61) + "…";
    cardEl.querySelector(".rc-desc").textContent = desc;
    var thumb = cardEl.querySelector(".rc-thumb");
    thumb.hidden = true;
    cardEl.classList.add("on", "no-shot");
    var r = wrap.getBoundingClientRect();
    var cw = 264, ch = 240;
    var mx = ev ? ev.clientX - r.left : r.width / 2, my = ev ? ev.clientY - r.top : r.height / 2;
    var left = mx + 20, top = my - ch / 2;
    if (left + cw > wrap.clientWidth - 8) left = mx - cw - 20;
    left = Math.max(8, Math.min(left, wrap.clientWidth - cw - 8));
    top = Math.max(6, Math.min(top, wrap.clientHeight - ch - 6));
    cardEl.style.left = left + "px";
    cardEl.style.top = top + "px";
    cardEl.querySelector(".rc-go").onclick = function () { go("#/catalog/" + w.id); };
    document.getElementById("roomHint").classList.add("on");
  }

  function initRoom3D() {
    if (room3dTried) return;
    if (!window.Room3D) return;
    room3dTried = true;
    var stage = document.getElementById("roomStage");
    if (!stage) return;
    var ok = false;
    try {
      window.__lotteDraw = drawLotte;
      ok = window.Room3D.mount(stage, {
        onPick: function (item, ev) { openRoomCard3D(item, ev); },
        onEmpty: function () { closeRoomCard(); },
        onLotte: function () {
          closeRoomCard();
          if (window.Agent) window.Agent.open();
        },
        onSelect: function (item) {
          selectedRoom = item ? item.key : null;
          if (roomMode === "custom") refreshPlaced();
        },
        onMove: function (key, x, z, place, y, wall, scale, host, ox, oz) {
          var a = customRoom.find(function (b) { return b.key === key; });
          if (!a) return;
          a.x = x; a.z = z; a.place = place;
          if (wall) a.wall = wall;
          if (Number.isFinite(scale)) a.scale = scale;
          a.host = host || null;
          if (Number.isFinite(ox)) a.ox = ox;
          if (Number.isFinite(oz)) a.oz = oz;
          saveRoom(); refreshPlaced();
        },
        onTurn: function (key, turn) {
          var a = customRoom.find(function (b) { return b.key === key; });
          if (!a) return;
          a.turn = turn;
          saveRoom(); refreshPlaced();
        },
        onItems: function () {
          if (roomMode === "custom") syncHostPicker();
        },
        onLotteMove: function (x, z) { saveLotte(x, z); }
      });
    } catch (e) { ok = false; }
    if (!ok) {
      stage.remove();
      if (roomCv) roomCv.style.display = "";
      var tip = document.getElementById("roomBuildStatus");
      if (tip) tip.textContent = "当前浏览器未能启用 3D（WebGL 不可用），先显示二维示意客厅";
      return;
    }
    room3dReady = true;
    stage.classList.add("on");
    if (roomCv) roomCv.style.display = "none";
    document.getElementById("room").classList.add("is-3d");
    if (window.Room3D.resize) window.Room3D.resize();
    var card = document.getElementById("roomCard");
    var thumb = card && card.querySelector(".rc-thumb");
    if (thumb) thumb.hidden = true;
    applyPalette();
    if (window.Room3D.setLotte) window.Room3D.setLotte(lotteSaved.x, lotteSaved.z);
    syncRoom3D();
    refreshPlaced();
  }

  /* 客厅椅子贴图：真模型离线渲染的透明 PNG，随单文件一起内嵌 */
  var LIVING_SPRITES = { wassily: null, barcelona: null };
  function loadLivingSprites() {
    [
      ["wassily", "img/living/wassily.png"],
      ["barcelona", "img/living/barcelona.png"]
    ].forEach(function (pair) {
      var img = new Image();
      img.onload = function () { LIVING_SPRITES[pair[0]] = img; roomDirty = true; };
      img.src = (window.LIVING_IMG && window.LIVING_IMG[pair[0]]) || pair[1];
    });
  }

  var roomCv = null;
  var roomCtx = null;
  var roomCam = { yaw: -0.02, pitch: 0.24, dist: 620, focal: 900, eye: 115 };
  var roomHover = null, roomHits = [];
  var roomDirty = true;

  /* 洛特站的位置（房间坐标：x 左右、y 高度、z 纵深，越靠前 z 越大） */
  var LOTTE_POS = [-118, 0, 96];

  /* 洛特：屏幕空间里画的小人，锚在 3D 点上，只做呼吸和轻微摆动 */
  /* 洛特：1920 年代包豪斯女学生。齐耳波波头 + 三原色拼色裙 + 手持速写本。
     坐标：脚底 y=0，头顶 y≈-101，全部按 s=hh/101 缩放，保留呼吸/摆动。 */
  function drawLotte(ctx, sx, sy, hh, t, hot) {
    var s = hh / 101;
    var breathe = 1 + Math.sin(t / 1700) * 0.010;
    var sway = Math.sin(t / 2300) * 0.8;
    var blink = (Math.sin(t / 900) > 0.985) ? 0.18 : 1;
    var SKIN = "#F0CFB2", SKIN_S = "#DDB08F", HAIR = "#33241C", HAIR_L = "#4A3428";
    var NAVY = "#25405C", NAVY_D = "#1B3049", RED = "#C9342B", YEL = "#E4B23C", CREAM = "#F3EEE0";

    ctx.save();
    ctx.translate(sx, sy);
    ctx.scale(s, s);

    // 地面影子
    ctx.beginPath();
    ctx.ellipse(0, 0, 20, 5.6, 0, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(26,26,26,.17)"; ctx.fill();
    if (hot) {
      ctx.beginPath();
      ctx.ellipse(0, 0, 28, 7.8, 0, 0, Math.PI * 2);
      ctx.strokeStyle = "rgba(201,52,43,.8)"; ctx.lineWidth = 1.9;
      ctx.setLineDash([4, 3]); ctx.stroke(); ctx.setLineDash([]);
    }

    ctx.scale(1, breathe);

    // ---- 腿：肉色长袜 + 深色玛丽珍鞋 ----
    ctx.fillStyle = SKIN_S;
    ctx.fillRect(-6.2, -29, 4.4, 23);
    ctx.fillRect(1.8, -29, 4.4, 23);
    ctx.fillStyle = "#22201E";
    ctx.beginPath(); ctx.roundRect(-7.6, -7, 6.8, 7, 1.6); ctx.fill();
    ctx.beginPath(); ctx.roundRect(0.8, -7, 6.8, 7, 1.6); ctx.fill();
    // 鞋带
    ctx.strokeStyle = "#4A463F"; ctx.lineWidth = 0.7;
    ctx.beginPath(); ctx.moveTo(-6.2, -5.6); ctx.lineTo(-2.2, -5.6); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(2.2, -5.6); ctx.lineTo(6.2, -5.6); ctx.stroke();

    // ---- 连衣裙：A 字裙 + 三原色拼色 ----
    ctx.beginPath();
    ctx.moveTo(-6.8, -63); ctx.lineTo(6.8, -63);
    ctx.lineTo(11.2, -28); ctx.lineTo(-11.2, -28); ctx.closePath();
    ctx.fillStyle = NAVY; ctx.fill();
    // 裙摆红色斜拼块（包豪斯几何）
    ctx.beginPath();
    ctx.moveTo(6.8, -63); ctx.lineTo(11.2, -28); ctx.lineTo(3.4, -28); ctx.lineTo(5.2, -48);
    ctx.closePath(); ctx.fillStyle = RED; ctx.fill();
    // 裙摆黄色小三角
    ctx.beginPath();
    ctx.moveTo(-6.8, -63); ctx.lineTo(-1.6, -47); ctx.lineTo(-9.4, -44);
    ctx.closePath(); ctx.fillStyle = YEL; ctx.fill();
    // 裙褶阴影
    ctx.strokeStyle = "rgba(0,0,0,.18)"; ctx.lineWidth = 0.6;
    ctx.beginPath(); ctx.moveTo(-1.5, -62); ctx.lineTo(-3.6, -29); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(2.4, -62); ctx.lineTo(5.6, -29); ctx.stroke();

    // ---- 上身：合体短上衣 + 拼色 ----
    ctx.beginPath();
    ctx.moveTo(-7.4, -84); ctx.lineTo(7.4, -84);
    ctx.lineTo(6.8, -61); ctx.lineTo(-6.8, -61); ctx.closePath();
    ctx.fillStyle = NAVY_D; ctx.fill();
    // 胸前黄色几何块
    ctx.beginPath();
    ctx.moveTo(-6.4, -70); ctx.lineTo(-0.4, -70); ctx.lineTo(-2.2, -62); ctx.lineTo(-6.8, -62);
    ctx.closePath(); ctx.fillStyle = YEL; ctx.fill();
    // 腰间红色细腰带
    ctx.fillStyle = RED; ctx.fillRect(-6.9, -63.4, 13.8, 2.2);

    // ---- 白色彼得潘领 ----
    ctx.fillStyle = CREAM;
    ctx.beginPath();
    ctx.moveTo(-6.4, -83.6); ctx.quadraticCurveTo(-3.2, -77.4, 0, -80.2);
    ctx.quadraticCurveTo(3.2, -77.4, 6.4, -83.6);
    ctx.lineTo(3.6, -84.6); ctx.quadraticCurveTo(0, -82.2, -3.6, -84.6); ctx.closePath();
    ctx.fill();
    // 领口红点（小胸针）
    ctx.beginPath(); ctx.arc(0, -80.6, 1.15, 0, 7); ctx.fillStyle = RED; ctx.fill();

    // ---- 左臂：夹着速写本 ----
    ctx.strokeStyle = NAVY_D; ctx.lineWidth = 3.6; ctx.lineCap = "round";
    ctx.beginPath(); ctx.moveTo(-7, -81); ctx.quadraticCurveTo(-11.5 + sway, -73, -10.2, -60); ctx.stroke();
    // 速写本（夹在左臂与身体间）
    ctx.save();
    ctx.translate(-9.4, -62); ctx.rotate(-0.14 + sway * 0.02);
    ctx.fillStyle = "#D9CDB4"; ctx.fillRect(-5.2, -8.6, 10.4, 13.6);
    ctx.fillStyle = "#B9A985"; ctx.fillRect(-5.2, -8.6, 1.4, 13.6);
    ctx.strokeStyle = "rgba(60,50,35,.45)"; ctx.lineWidth = 0.5;
    ctx.strokeRect(-5.2, -8.6, 10.4, 13.6);
    ctx.beginPath(); ctx.moveTo(-2.6, -4.6); ctx.lineTo(3.4, -4.6); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-2.6, -1.6); ctx.lineTo(2.2, -1.6); ctx.stroke();
    ctx.restore();
    // 左手
    ctx.fillStyle = SKIN;
    ctx.beginPath(); ctx.arc(-10.2, -59.4, 2.1, 0, 7); ctx.fill();

    // ---- 右臂：自然下垂、微微摆动 ----
    ctx.strokeStyle = NAVY_D; ctx.lineWidth = 3.6;
    ctx.beginPath(); ctx.moveTo(7, -81); ctx.quadraticCurveTo(11 - sway, -72, 9.4, -58); ctx.stroke();
    ctx.fillStyle = SKIN;
    ctx.beginPath(); ctx.arc(9.4, -57.6, 2.1, 0, 7); ctx.fill();

    // ---- 脖子 ----
    ctx.fillStyle = SKIN_S;
    ctx.fillRect(-2.3, -88.4, 4.6, 5.4);

    // ---- 头：脸 ----
    ctx.fillStyle = SKIN;
    ctx.beginPath(); ctx.ellipse(0, -93, 6.9, 7.8, 0, 0, 7); ctx.fill();
    // 耳
    ctx.beginPath(); ctx.ellipse(-6.8, -92.4, 1.5, 2.3, 0, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.ellipse(6.8, -92.4, 1.5, 2.3, 0, 0, 7); ctx.fill();
    // 腮红
    ctx.fillStyle = "rgba(210,110,95,.28)";
    ctx.beginPath(); ctx.ellipse(-3.9, -90.6, 1.9, 1.2, 0, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.ellipse(3.9, -90.6, 1.9, 1.2, 0, 0, 7); ctx.fill();

    // 眉毛
    ctx.strokeStyle = HAIR; ctx.lineWidth = 0.85; ctx.lineCap = "round";
    ctx.beginPath(); ctx.moveTo(-3.6, -96.4); ctx.quadraticCurveTo(-2.3, -97.2, -1.1, -96.5); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(1.1, -96.5); ctx.quadraticCurveTo(2.3, -97.2, 3.6, -96.4); ctx.stroke();
    // 眼睛（含高光，眨眼）
    ctx.fillStyle = "#F7F4EE";
    ctx.beginPath(); ctx.ellipse(-2.35, -94.4, 1.5, 1.15 * blink, 0, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.ellipse(2.35, -94.4, 1.5, 1.15 * blink, 0, 0, 7); ctx.fill();
    ctx.fillStyle = "#3A2B22";
    ctx.beginPath(); ctx.arc(-2.25, -94.4, 0.78 * blink, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.arc(2.45, -94.4, 0.78 * blink, 0, 7); ctx.fill();
    ctx.fillStyle = "#FFF";
    ctx.beginPath(); ctx.arc(-2.5, -94.7, 0.26 * blink, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.arc(2.2, -94.7, 0.26 * blink, 0, 7); ctx.fill();
    // 鼻 + 嘴
    ctx.strokeStyle = SKIN_S; ctx.lineWidth = 0.7;
    ctx.beginPath(); ctx.moveTo(0.1, -93.6); ctx.lineTo(-0.5, -91.9); ctx.lineTo(0.6, -91.9); ctx.stroke();
    ctx.strokeStyle = "#A6514A"; ctx.lineWidth = 0.9;
    ctx.beginPath(); ctx.moveTo(-1.5, -89.8); ctx.quadraticCurveTo(0, -88.7, 1.5, -89.8); ctx.stroke();

    // ---- 波波头（Bubikopf）：包住脸颊的齐耳短发 ----
    ctx.fillStyle = HAIR;
    ctx.beginPath();
    ctx.arc(0, -94.4, 7.7, Math.PI * 1.02, Math.PI * 1.98);
    ctx.lineTo(7.1, -90.2); ctx.lineTo(6.1, -88.4);
    ctx.lineTo(5.6, -94.8);
    ctx.lineTo(-5.6, -94.8);
    ctx.lineTo(-6.1, -88.4); ctx.lineTo(-7.1, -90.2); ctx.closePath();
    ctx.fill();
    // 侧边鬓发
    ctx.beginPath(); ctx.ellipse(-6.7, -92.4, 1.7, 4.1, -0.15, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.ellipse(6.7, -92.4, 1.7, 4.1, 0.15, 0, 7); ctx.fill();
    // 发丝高光
    ctx.strokeStyle = HAIR_L; ctx.lineWidth = 0.7;
    ctx.beginPath(); ctx.arc(-1.5, -96.6, 4.6, Math.PI * 1.12, Math.PI * 1.52); ctx.stroke();
    ctx.beginPath(); ctx.arc(2.6, -99.2, 3.2, Math.PI * 1.05, Math.PI * 1.42); ctx.stroke();

    ctx.restore();
  }

  function project(p, cam, W, H, zoom) {
    var cy = Math.cos(cam.yaw), sy = Math.sin(cam.yaw);
    var cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch);
    var px = p[0], py = p[1] - cam.eye, pz = p[2];
    var x1 = px * cy - pz * sy, z1 = px * sy + pz * cy;
    var y1 = py * cp - z1 * sp, z2 = py * sp + z1 * cp;
    var den = cam.dist - z2;
    if (den < 40) den = 40;
    var f = cam.focal / den * zoom;
    return [W / 2 + x1 * f, H * 0.50 - y1 * f, z2];
  }

  function drawRoom() {
    if (room3dReady) return;
    var cv = roomCv;
    var dpr = window.devicePixelRatio || 1;
    var W = cv.clientWidth, H = cv.clientHeight;
    if (!W || !H) return;
    var pixelW = Math.round(W * dpr), pixelH = Math.round(H * dpr);
    if (cv.width !== pixelW || cv.height !== pixelH) {
      cv.width = pixelW; cv.height = pixelH;
    }
    var ctx = roomCtx;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);

    var cam = roomCam;
    var zoom = Math.min(W / 900, H / 480);
    function P(p) { return project(p, cam, W, H, zoom); }

    var RX = ROOM.x, RZ = ROOM.z0, RB = ROOM.z1, RH = ROOM.h;

    /* 后墙 */
    var wall = [P([-RX, 0, RZ]), P([RX, 0, RZ]), P([RX, RH, RZ]), P([-RX, RH, RZ])];
    ctx.beginPath();
    ctx.moveTo(wall[0][0], wall[0][1]);
    for (var i = 1; i < 4; i++) ctx.lineTo(wall[i][0], wall[i][1]);
    ctx.closePath();
    var colors = ROOM_LAYOUTS[roomMode].colors;
    ctx.fillStyle = colors[0];
    ctx.fill();

    /* 左墙（增加空间感） */
    var lw = [P([-RX, 0, RZ]), P([-RX, 0, RB]), P([-RX, RH, RB]), P([-RX, RH, RZ])];
    ctx.beginPath();
    ctx.moveTo(lw[0][0], lw[0][1]);
    for (i = 1; i < 4; i++) ctx.lineTo(lw[i][0], lw[i][1]);
    ctx.closePath();
    ctx.fillStyle = colors[1];
    ctx.fill();

    /* 右墙 */
    var rw = [P([RX, 0, RZ]), P([RX, 0, RB]), P([RX, RH, RB]), P([RX, RH, RZ])];
    ctx.beginPath();
    ctx.moveTo(rw[0][0], rw[0][1]);
    for (i = 1; i < 4; i++) ctx.lineTo(rw[i][0], rw[i][1]);
    ctx.closePath();
    ctx.fillStyle = colors[2];
    ctx.fill();

    /* 地板 */
    var fl = [P([-RX, 0, RZ]), P([RX, 0, RZ]), P([RX, 0, RB]), P([-RX, 0, RB])];
    ctx.beginPath();
    ctx.moveTo(fl[0][0], fl[0][1]);
    for (i = 1; i < 4; i++) ctx.lineTo(fl[i][0], fl[i][1]);
    ctx.closePath();
    ctx.fillStyle = colors[3];
    ctx.fill();

    /* 地板拼缝 */
    ctx.strokeStyle = "rgba(160,150,128,.45)";
    ctx.lineWidth = 1;
    for (i = -3; i <= 3; i++) {
      var a = P([i * 100, 0, RZ]), b = P([i * 100, 0, RB]);
      ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
    }
    for (i = 0; i < 4; i++) {
      var zz = RZ + i * 130;
      var c1 = P([-RX, 0, zz]), c2 = P([RX, 0, zz]);
      ctx.beginPath(); ctx.moveTo(c1[0], c1[1]); ctx.lineTo(c2[0], c2[1]); ctx.stroke();
    }

    /* 踢脚线 */
    var sk1 = P([-RX, 0, RZ + 1]), sk2 = P([RX, 0, RZ + 1]),
        sk3 = P([RX, 9, RZ + 1]), sk4 = P([-RX, 9, RZ + 1]);
    ctx.beginPath();
    ctx.moveTo(sk1[0], sk1[1]); ctx.lineTo(sk2[0], sk2[1]);
    ctx.lineTo(sk3[0], sk3[1]); ctx.lineTo(sk4[0], sk4[1]);
    ctx.closePath(); ctx.fillStyle = "#D9D1BE"; ctx.fill();

    /* 墙面窗光 */
    var g1 = P([-RX + 20, RH - 20, RZ + 2]), g2 = P([-RX + 170, RH - 20, RZ + 2]),
        g3 = P([-RX + 170, 30, RZ + 2]), g4 = P([-RX + 20, 30, RZ + 2]);
    var grd = ctx.createLinearGradient(g1[0], g1[1], g4[0], g4[1]);
    grd.addColorStop(0, "rgba(255,252,240,.9)");
    grd.addColorStop(1, "rgba(255,252,240,0)");
    ctx.beginPath();
    ctx.moveTo(g1[0], g1[1]); ctx.lineTo(g2[0], g2[1]);
    ctx.lineTo(g3[0], g3[1]); ctx.lineTo(g4[0], g4[1]);
    ctx.closePath(); ctx.fillStyle = grd; ctx.fill();

    /* 收集所有面 */
    var faces = [];
    roomHits = [];
    var cy = Math.cos(cam.yaw), sy = Math.sin(cam.yaw);
    var cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch);
    var L = [-0.45, 0.7, 0.55];
    var ln = Math.hypot(L[0], L[1], L[2]); L = [L[0] / ln, L[1] / ln, L[2] / ln];

    sceneForRoom().forEach(function (item, itemIdx) {
      var g = item.geo, v = g.v, ox = item.pos[0], oy = item.pos[1], oz = item.pos[2];
      var key = item.key || item.id;
      if (item.turn) {
        if (item.meshTurn !== item.turn) {
          var cr = Math.cos(item.turn), sr = Math.sin(item.turn);
          item.rotatedVerts = v.map(function (p) { return [p[0] * cr - p[2] * sr, p[1], p[0] * sr + p[2] * cr]; });
          item.meshTurn = item.turn;
        }
        v = item.rotatedVerts;
      }
      var pv = [], mnx = 1e9, mny = 1e9, mxx = -1e9, mxy = -1e9, zsum = 0;
      for (var j = 0; j < v.length; j++) {
        var p = P([v[j][0] + ox, v[j][1] + oy, v[j][2] + oz]);
        pv.push(p);
        if (p[0] < mnx) mnx = p[0];
        if (p[0] > mxx) mxx = p[0];
        if (p[1] < mny) mny = p[1];
        if (p[1] > mxy) mxy = p[1];
        zsum += p[2];
      }
      var itemDepth = zsum / v.length;
      roomHits.push({ id: item.id, key: key, x0: mnx, y0: mny, x1: mxx, y1: mxy, z: itemDepth, idx: itemIdx });
      var hot = roomHover === key || (roomMode === "custom" && selectedRoom === key);

      /* 真模型贴图：用参数化模型的屏幕包围盒当锚点，贴透明 PNG。
         等比缩放到包围盒宽度，底边对齐包围盒底（= 落地）。 */
      var spr = item.sprite ? LIVING_SPRITES[item.sprite] : null;
      if (spr) {
        var syScale = item.sy || 1;
        var boxH = mxy - mny;
        /* 以参数化模型的屏幕高度为准（比宽度稳）。
           缩小到「适合洛特坐」的展厅尺度：洛特身高约 160px，椅子含靠背约 100-110px
           （到她腰部/胸部），这样才像人坐的椅子，而不是与人等高的模型摆件。 */
        var drawH = boxH * 0.72 * syScale;
        var drawW = drawH * (spr.width / spr.height);
        var cx = (mnx + mxx) / 2;
        faces.push({
          sprite: spr, x: cx, y: mxy, w: drawW, h: drawH,
          z: itemDepth, dep: itemDepth, oi: itemIdx, pri: 0, hot: hot
        });
        return; /* 不再画参数化灰模（forEach 回调里用 return） */
      }

      for (var f = 0; f < g.f.length; f++) {
        var F = g.f[f], ii = F.i, zc = 0, k;
        for (k = 0; k < ii.length; k++) zc += pv[ii[k]][2];
        zc /= ii.length;

        var a = v[ii[0]], b = v[ii[1]], c = v[ii[2]];
        var ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
        var wx = c[0] - a[0], wy = c[1] - a[1], wz = c[2] - a[2];
        var nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
        var nl = Math.hypot(nx, ny, nz) || 1; nx /= nl; ny /= nl; nz /= nl;
        var nx1 = nx * cy - nz * sy, nz1 = nx * sy + nz * cy;
        var ny1 = ny * cp - nz1 * sp, nz2 = ny * sp + nz1 * cp;
        var dot = Math.abs(nx1 * L[0] + ny1 * L[1] + nz2 * L[2]);
        var lit = 0.54 + 0.58 * dot;

        faces.push({ ii: ii, pv: pv, z: zc, c: F.c, lit: lit, hot: hot, dep: itemDepth, pri: F.pri || 0, oi: itemIdx });
      }
    });

    faces.sort(function (p, q) {
      if (p.oi !== q.oi) return p.dep - q.dep;
      if (p.pri !== q.pri) return p.pri - q.pri;
      return p.z - q.z;
    });

    for (i = 0; i < faces.length; i++) {
      var fc = faces[i];
      if (fc.sprite) {
        var ix = fc.x - fc.w / 2, iy = fc.y - fc.h;
        if (fc.hot) {
          ctx.save();
          ctx.shadowColor = "rgba(201,52,43,.5)";
          ctx.shadowBlur = 16;
          ctx.drawImage(fc.sprite, ix, iy, fc.w, fc.h);
          ctx.restore();
        } else {
          ctx.drawImage(fc.sprite, ix, iy, fc.w, fc.h);
        }
        /* 落地软阴影 */
        ctx.save();
        ctx.globalAlpha = 0.16;
        ctx.fillStyle = "#1A1A1A";
        ctx.beginPath();
        ctx.ellipse(fc.x, fc.y + 1, fc.w * 0.38, fc.w * 0.075, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        continue;
      }
      ctx.beginPath();
      ctx.moveTo(fc.pv[fc.ii[0]][0], fc.pv[fc.ii[0]][1]);
      for (var m = 1; m < fc.ii.length; m++) ctx.lineTo(fc.pv[fc.ii[m]][0], fc.pv[fc.ii[m]][1]);
      ctx.closePath();
      var col = fc.c;
      ctx.fillStyle = "rgb(" + Math.min(255, col[0] * fc.lit | 0) + "," + Math.min(255, col[1] * fc.lit | 0) + "," + Math.min(255, col[2] * fc.lit | 0) + ")";
      if (fc.hot) {
        ctx.shadowColor = "rgba(201,52,43,.42)";
        ctx.shadowBlur = 12;
      }
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.shadowColor = "transparent";
      ctx.strokeStyle = "rgba(40,40,40," + (fc.hot ? 0.9 : 0.22) + ")";
      ctx.lineWidth = fc.hot ? 1.1 : 0.55;
      ctx.stroke();
    }

    /* 洛特：站在房间前部的小人（屏幕空间绘制，锚在 3D 点上） */
    var tnow = (window.performance && performance.now) ? performance.now() : Date.now();
    var lp = P([LOTTE_POS[0], 0, LOTTE_POS[2]]);
    var lt = P([LOTTE_POS[0], 113, LOTTE_POS[2]]);
    var lh = Math.abs(lt[1] - lp[1]);
    drawLotte(ctx, lp[0], lp[1], lh, tnow, roomHover === "__lotte");
    roomHits.push({
      id: "__lotte", x0: lp[0] - lh * 0.19, y0: lt[1] - 6,
      x1: lp[0] + lh * 0.19, y1: lp[1] + 4, z: lp[2], idx: 999
    });

    /* hover 标签 */
    if (roomHover) {
      var hit = roomHits.find(function (h) { return (h.key || h.id) === roomHover; });
      if (hit) {
        var cx = (hit.x0 + hit.x1) / 2, cyy = hit.y0 - 16;
        var txt, sub = "";
        if (roomHover === "__lotte") {
          txt = "洛 特 · 贝 格";
          sub = "点 击 和 她 说 话";
        } else {
          var w = idx.works[hit.id];
          if (!w) { hit = null; }
          else { txt = w.name; sub = roomMode === "custom" ? "拖 动 摆 放" : "点 击 翻 开 图 鉴"; }
        }
        if (hit) {
          ctx.font = "600 13px 'PingFang SC','Microsoft YaHei',sans-serif";
          var tw = ctx.measureText(txt).width;
          ctx.font = "500 10px 'PingFang SC','Microsoft YaHei',sans-serif";
          var sw = ctx.measureText(sub).width;
          var bw = Math.max(tw, sw) + 20;
          ctx.fillStyle = "#1A1A1A";
          ctx.fillRect(cx - bw / 2, cyy - 19, bw, 38);
          ctx.fillStyle = "#F7F5EF";
          ctx.textAlign = "center";
          ctx.font = "600 13px 'PingFang SC','Microsoft YaHei',sans-serif";
          ctx.fillText(txt, cx, cyy - 4);
          ctx.fillStyle = "rgba(247,245,239,.62)";
          ctx.font = "500 10px 'PingFang SC','Microsoft YaHei',sans-serif";
          ctx.fillText(sub, cx, cyy + 12);
          ctx.textAlign = "left";
        }
      }
    }
  }

  /* 渲染循环（只在客厅可见时跑） */
  var roomT = 0;
  function roomLoop() {
    if (!room3dReady && App.view === "home") drawRoom();
    requestAnimationFrame(roomLoop);
  }

  /* 鼠标视差 + hover + 点击 */
  function bindRoom() {
    var cv = roomCv;
    var lastX = null, lastY = null;
    cv.style.cursor = "default";

    function hitAt(x, y) {
      return roomHits.reduce(function (hit, h) {
        return x >= h.x0 - 4 && x <= h.x1 + 4 && y >= h.y0 - 4 && y <= h.y1 + 4 && (!hit || h.z > hit.z) ? h : hit;
      }, null);
    }
    function floorAt(x, y, w, h) {
      var cam = roomCam, f = cam.focal * Math.min(w / 900, h / 480);
      if (!f) return null;
      var v = (h * 0.50 - y) / f, cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch);
      if (Math.abs(sp - v * cp) < 0.0001) return null;
      var z = (-cam.eye * cp - v * (cam.dist + cam.eye * sp)) / (sp - v * cp);
      var x1 = (x - w / 2) * (cam.dist + cam.eye * sp - z * cp) / f;
      var cy = Math.cos(cam.yaw), sy = Math.sin(cam.yaw);
      return [x1 * cy + z * sy, z * cy - x1 * sy];
    }
    cv.addEventListener("pointerdown", function (e) {
      if (!room3dReady || roomMode !== "custom" || e.button !== 0 || roomDrag) return;
      var r = cv.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
      var hit = hitAt(x, y);
      if (hit && hit.id === "__lotte") return;
      selectedRoom = hit ? hit.key : null;
      refreshPlaced();
      var a = roomItem();
      if (!a) return;
      var anchor = project(a.pos, roomCam, r.width, r.height, Math.min(r.width / 900, r.height / 480));
      roomDrag = { pointer: e.pointerId, item: a, dx: x - anchor[0], dy: y - anchor[1] };
      cv.setPointerCapture(e.pointerId);
      cv.style.cursor = "grabbing";
    });
    cv.addEventListener("pointermove", function (e) {
      if (!roomDrag || roomDrag.pointer !== e.pointerId) return;
      var r = cv.getBoundingClientRect(), d = roomDrag;
      var p = floorAt(e.clientX - r.left - d.dx, e.clientY - r.top - d.dy, r.width, r.height);
      if (p && p.every(Number.isFinite)) { d.item.pos[0] = p[0]; d.item.pos[2] = p[1]; clampRoomPos(d.item); }
    });
    function endRoomDrag(e) {
      if (!roomDrag || roomDrag.pointer !== e.pointerId) return;
      roomDrag = null; cv.style.cursor = "grab"; saveRoom(); refreshPlaced();
    }
    ["pointerup", "pointercancel", "lostpointercapture"].forEach(function (event) { cv.addEventListener(event, endRoomDrag); });

    cv.addEventListener("mousemove", function (e) {
      if (roomDrag) return;
      var r = cv.getBoundingClientRect();
      var x = e.clientX - r.left, y = e.clientY - r.top;
      // 视差
      if (roomMode !== "custom" && lastX !== null) {
        roomCam.yaw += (x - lastX) * 0.00012;
        roomCam.yaw = Math.max(-0.16, Math.min(0.10, roomCam.yaw));
      }
      lastX = x; lastY = y;
      // hover 检测（按 z 取最靠前）
      var hit = null;
      for (var i = 0; i < roomHits.length; i++) {
        var h = roomHits[i];
        if (x >= h.x0 - 4 && x <= h.x1 + 4 && y >= h.y0 - 4 && y <= h.y1 + 4) {
          if (!hit || h.z > hit.z) hit = h;
        }
      }
      var nid = hit ? (hit.key || hit.id) : null;
      if (nid !== roomHover) { roomHover = nid; }
      cv.style.cursor = nid ? (roomMode === "custom" && hit.key ? "grab" : "pointer") : "default";
    });

    cv.addEventListener("mouseleave", function () {
      roomHover = null; lastX = null;
    });

    cv.addEventListener("click", function (e) {
      var r = cv.getBoundingClientRect();
      var x = e.clientX - r.left, y = e.clientY - r.top;
      var hit = null;
      for (var i = 0; i < roomHits.length; i++) {
        var h = roomHits[i];
        if (x >= h.x0 - 4 && x <= h.x1 + 4 && y >= h.y0 - 4 && y <= h.y1 + 4) {
          if (!hit || h.z > hit.z) hit = h;
        }
      }
      if (hit && hit.id === "__lotte") {
        closeRoomCard();
        if (window.Agent) window.Agent.open();
        return;
      }
      if (roomMode === "custom") return;
      if (hit) openRoomCard(hit.id, x, y);
      else closeRoomCard();
    });
  }

  /* --- 图鉴卡片 --- */
  var cardEl = document.getElementById("roomCard");
  var cardCv = cardEl.querySelector("canvas");
  function openRoomCard(id, mx, my) {
    var w = idx.works[id];
    if (!w) return;
    cardEl.querySelector(".rc-thumb").hidden = false;
    cardEl.classList.remove("no-shot");
    cardEl.querySelector(".rc-no").textContent = "NO. " + w.id;
    cardEl.querySelector(".rc-name").textContent = w.name;
    cardEl.querySelector(".rc-en").textContent = w.en || "";
    var who = ids(w.did).map(personName).join("、") || w.designer || "—";
    cardEl.querySelector(".rc-meta").innerHTML =
      esc(w.year || "") + "　·　" + esc(shortName(who)) + "<br>" + esc(w.cat || "");
    var desc = String(w.concept || w.rel || "").trim();
    if (desc.length > 62) desc = desc.slice(0, 61) + "…";
    cardEl.querySelector(".rc-desc").textContent = desc;
    cardEl.classList.add("on");

    // 位置
    var wrap = document.getElementById("room");
    var cw = cardEl.offsetWidth, ch = cardEl.offsetHeight;
    var left = mx + 22, top = my - ch / 2;
    if (left + cw > wrap.clientWidth - 8) left = mx - cw - 22;
    left = Math.max(8, Math.min(left, wrap.clientWidth - cw - 8));
    top = Math.max(6, Math.min(top, wrap.clientHeight - ch - 6));
    cardEl.style.left = left + "px";
    cardEl.style.top = top + "px";

    // 缩略 3D
    var dpr = 2, cw2 = cardCv.clientWidth || 264, ch2 = 118;
    cardCv.width = cw2 * dpr; cardCv.height = ch2 * dpr;
    var cctx = cardCv.getContext("2d");
    cctx.setTransform(1, 0, 0, 1, 0, 0);
    cctx.fillStyle = "#EFEBE1";
    cctx.fillRect(0, 0, cardCv.width, cardCv.height);
    var m = E3.forWork(w);
    E3.renderStatic(cctx, m.geo, cw2 * dpr, ch2 * dpr, {
      yaw: -0.55, pitch: 0.3, pad: 1.1, bg: "#EFEBE1"
    });

    cardEl.querySelector(".rc-go").onclick = function () {
      go("#/catalog/" + w.id);
    };
    document.getElementById("roomHint").classList.add("on");
  }
  function closeRoomCard() {
    cardEl.classList.remove("on");
    document.getElementById("roomHint").classList.remove("on");
  }

  /* =========================================================
     五、图鉴页
     ========================================================= */
  var currentWork = null;
  var viewer = null;

  /* ---------- 二级分类：15 个原始门类并成 8 组 ----------
     数据库里的 cat 写得很细（家具·椅 / 金属器皿·壶 / 平面艺术·版画…），
     直接拿来当筛选项会碎成一长排。这里按材料与用途归成 8 个门类，
     细分仍留在卡片上（显示原始 cat）。 */
  var CAT_GROUP = {
    "家具": "家具", "纺织": "纺织", "绘画": "绘画", "建筑": "建筑", "灯具": "灯具",
    "金属器皿": "器皿", "玻璃器皿": "器皿", "陶瓷": "器皿", "器皿": "器皿", "器物": "器皿",
    "平面设计": "平面", "平面艺术": "平面", "摄影": "平面",
    "舞台": "实验", "装置": "实验"
  };
  var CAT_ORDER = ["家具", "纺织", "绘画", "建筑", "灯具", "器皿", "平面", "实验"];
  var CAT_LABEL = {
    家具: "家具", 纺织: "纺织", 绘画: "绘画", 建筑: "建筑",
    灯具: "灯具", 器皿: "器皿", 平面: "平面与影像", 实验: "舞台与装置"
  };
  function catOf(w) { return CAT_GROUP[(w.cat || "").split("·")[0]] || "其他"; }

  var activeCat = "全部";

  function catCounts() {
    var m = {};
    DB.works.forEach(function (w) { var g = catOf(w); m[g] = (m[g] || 0) + 1; });
    return m;
  }

  function buildCatChips() {
    var box = document.getElementById("catChips");
    if (!box) return;
    var m = catCounts();
    var arr = ["全部"].concat(CAT_ORDER.filter(function (k) { return m[k]; }));
    box.innerHTML = "";
    var row = el("div", "chiprow");
    arr.forEach(function (c) {
      var n = c === "全部" ? DB.works.length : m[c];
      var b = el("button", "chip" + (c === activeCat ? " on" : ""));
      b.innerHTML = esc(CAT_LABEL[c] || c) + "<em>" + n + "</em>";
      b.onclick = function () {
        if (activeCat === c) return;
        activeCat = c;
        buildCatChips();
        buildWorkList();
      };
      row.appendChild(b);
    });
    box.appendChild(row);
  }

  function filteredWorks() {
    if (activeCat === "全部") return DB.works;
    return DB.works.filter(function (w) { return catOf(w) === activeCat; });
  }

  /* 按年代排，同年的按编号 —— 作品库要能顺着时间读下来 */
  function sortedWorks(list) {
    return list.slice().sort(function (a, b) {
      var ya = anchorYear(a) || 9999, yb = anchorYear(b) || 9999;
      return ya - yb || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
    });
  }

  /* ---------- 时间线：三个时期 → 年份 → 事件 ---------- */
  var openStages = { weimar: true };   /* 默认展开第一个时期 */
  var openYear = null;                 /* 同时只展开一个年份，避免拥挤 */
  var activeEra = null;                /* { type:"stage"|"year"|"group", key } */

  /* 三个一级分类。
     1925 是迁址年（作品多在魏玛完成），归魏玛；1932 是关闭德绍、另开柏林之年，归柏林。
     所以内部归属年各收一格，标题上的区间仍按史学惯例写。 */
  var STAGES = [
    { key: "weimar", name: "魏玛时期", mark: "Ⅰ", label: "1919—1925", note: "建校与转折", lo: 1919, hi: 1925,
      desc: "1919 年建校，格罗皮乌斯把艺术与工艺并置；基础课程与工坊制在此成形，1923 年又转向「艺术与技术——新的统一」。" },
    { key: "dessau", name: "德绍时期", mark: "Ⅱ", label: "1925—1932", note: "盛期", lo: 1926, hi: 1931,
      desc: "迁入自建校舍，钢管家具、新字体与新建筑同时成熟；包豪斯在这里成为一所真正意义上的设计学校。" },
    { key: "berlin", name: "柏林时期", mark: "Ⅲ", label: "1932—1933", note: "关闭与解散", lo: 1932, hi: 1933,
      desc: "失去德绍的公立身份，密斯以私立学校的形式在柏林延续；1933 年遭警方搜查后自行解散。" }
  ];

  /* 两条附线：不占一级分类，分别挂在首尾时期里，各占一行 */
  var GROUPS = {
    pre:  { key: "pre",  name: "前史",     label: "1902—1915", lo: 1900, hi: 1918, attach: "weimar", at: "head" },
    post: { key: "post", name: "关闭之后", label: "1937—2019", lo: 1934, hi: 2100, attach: "berlin", at: "tail" }
  };

  function yearOf(s) {
    var m = String(s || "").match(/(1[89]\d{2}|20\d{2})/);
    return m ? parseInt(m[1], 10) : null;
  }

  function stageByKey(k) {
    for (var i = 0; i < STAGES.length; i++) if (STAGES[i].key === k) return STAGES[i];
    return null;
  }
  function groupByKey(k) { return GROUPS[k] || null; }

  /* 年份归属：先看三个时期，落在区间外的归附线 */
  function spanOfYear(y) {
    for (var i = 0; i < STAGES.length; i++) {
      if (y >= STAGES[i].lo && y <= STAGES[i].hi) return STAGES[i];
    }
    return y < 1919 ? GROUPS.pre : GROUPS.post;
  }

  /* 对外只暴露时期，附线折算到它挂靠的时期 */
  function stageOfYear(y) {
    var s = spanOfYear(y);
    if (!s) return null;
    return s.attach ? stageByKey(s.attach) : s;
  }

  /* 跨时期的作品不能只看年代里的第一个数字：
     德绍校舍写的是 1925–1926，取第一个年份会被塞进魏玛。
     这里手工指定「归属年」，没列到的仍按第一个年份走。
     新增跨期作品时，往这张表里加一行即可。 */
  var WORK_ANCHOR = {
    A001: 1926,   /* 德绍校舍：1925–1926 设计建造，1926 年 12 月启用 → 德绍 */
    A004: 1926,   /* 大师住宅群：1925–1926 → 德绍 */
    F007: 1926    /* B9 套叠桌：1925–1926，德绍工坊首批钢管家具 → 德绍 */
    /* F001 瓦西里椅仍取 1925（设计年），归魏玛 */
  };
  function anchorYear(w) {
    return WORK_ANCHOR[w.id] || yearOf(w.year);
  }
  /* 年代横跨多年的，详情页要标出来 */
  function spanYears(w) {
    var ys = String(w.year || "").match(/1[89]\d{2}|20\d{2}/g) || [];
    if (ys.length < 2) return null;
    var a = parseInt(ys[0], 10), b = parseInt(ys[ys.length - 1], 10);
    return a === b ? null : [a, b];
  }

  var EV_BY_YEAR = {}, W_BY_YEAR = {};
  DB.timeline.forEach(function (e) {
    var y = Number(e.year);
    (EV_BY_YEAR[y] = EV_BY_YEAR[y] || []).push(e);
  });
  DB.works.forEach(function (w) {
    var y = anchorYear(w);
    if (y) (W_BY_YEAR[y] = W_BY_YEAR[y] || []).push(w);
  });

  function yearsIn(lo, hi) {
    var set = {};
    Object.keys(EV_BY_YEAR).forEach(function (y) { set[y] = 1; });
    Object.keys(W_BY_YEAR).forEach(function (y) { set[y] = 1; });
    return Object.keys(set).map(Number).filter(function (y) {
      return y >= lo && y <= hi;
    }).sort(function (a, b) { return a - b; });
  }

  function yearsOfStage(st) { return yearsIn(st.lo, st.hi); }
  function yearsOfGroup(g) { return yearsIn(g.lo, g.hi); }

  function countIn(lo, hi) {
    var ev = 0, wk = 0;
    yearsIn(lo, hi).forEach(function (y) {
      ev += (EV_BY_YEAR[y] || []).length;
      wk += (W_BY_YEAR[y] || []).length;
    });
    return { events: ev, works: wk, years: yearsIn(lo, hi).length };
  }
  function stageStats(st) { return countIn(st.lo, st.hi); }

  /* ---- 左栏渲染 ---- */
  function yearNode(y) {
    var evs = EV_BY_YEAR[y] || [];
    var ws = W_BY_YEAR[y] || [];
    var isOpen = openYear === y;
    var isActive = activeEra && activeEra.type === "year" && Number(activeEra.key) === y;

    var node = el("div", "tl-year" + (isOpen ? " open" : "") + (isActive ? " active" : ""));
    node.setAttribute("data-year", y);

    var lead = evs.length ? evs[0].title
      : (ws.length ? ws[0].name + (ws.length > 1 ? " 等 " + ws.length + " 件" : "") : "—");

    /* 代表作品缩略图：优先取当年第一件，让时间线读起来像一条图录 */
    var rep = ws[0];
    var row = el("button", "tl-year-row");
    row.innerHTML =
      '<span class="tl-thumb' + (rep ? "" : " tl-nothumb") + '">' +
        (rep ? '<img src="' + thumb(rep, 64) + '" alt="">' : "") +
      "</span>" +
      '<span class="tl-y">' + y + "</span>" +
      '<span class="tl-lead">' + esc(lead) + "</span>";
    row.onclick = function () {
      openYear = isOpen ? null : y;
      showEra("year", y);
    };
    node.appendChild(row);

    if (isOpen) {
      var body = el("div", "tl-year-body");
      evs.forEach(function (e) {
        var d = el("div", "tl-ev");
        d.setAttribute("data-ev", e.id);
        d.innerHTML =
          '<span class="tl-ev-t">' + esc(e.title) + "</span>" +
          '<span class="tl-ev-c">' + esc(e.date || e.cat || "") + "</span>";
        d.onclick = function (ev) {
          ev.stopPropagation();
          showEra("year", y);
          focusEvent(e.id);
        };
        body.appendChild(d);
      });
      if (ws.length) {
        var more = el("button", "tl-more", "这一年还有 " + ws.length + " 件作品 →");
        more.onclick = function () { showEra("year", y); };
        body.appendChild(more);
      }
      node.appendChild(body);
    }
    return node;
  }

  /* 附线：一行搞定，不铺开年份，省地方也留了扩展口 */
  function groupRow(g) {
    var c = countIn(g.lo, g.hi);
    var isActive = activeEra && activeEra.type === "group" && activeEra.key === g.key;
    var b = el("button", "tl-group" + (isActive ? " active" : ""));
    b.setAttribute("data-group", g.key);
    b.innerHTML =
      '<span class="tl-thumb tl-nothumb"></span>' +
      '<span class="tl-group-name">' + g.name + "</span>" +
      '<span class="tl-group-range">' + g.label + "</span>" +
      '<span class="tl-group-n">' + c.events + " 件事</span>";
    b.onclick = function () { showEra("group", g.key); };
    return b;
  }

  /* 手风琴：同时只展开一个时期，左栏才不挤 */
  function openOnlyStage(key) {
    Object.keys(openStages).forEach(function (k) { openStages[k] = false; });
    if (key) openStages[key] = true;
  }

  function buildWorkList() {
    var box = document.getElementById("worklist");
    if (!box) return;

    /* 左栏有两种形态：时间轴（时期 → 年份 → 事件）与作品库（一条一作品 + 门类筛选） */
    var libMode = (App.nav === "library" && !activeEra);
    var filter = document.getElementById("catChips");
    if (filter) filter.classList.toggle("off", !libMode);
    var ttl = document.getElementById("wlTitle");
    if (ttl) ttl.textContent = libMode ? "作 品 库" : "时 间 线";
    if (libMode) { buildLibraryList(box); return; }

    var keep = box.scrollTop;
    box.innerHTML = "";
    var cnt = document.getElementById("wlCount");
    if (cnt) cnt.textContent = DB.timeline.length + " 件事";

    STAGES.forEach(function (st) {
      var stats = stageStats(st);
      var open = !!openStages[st.key];
      var isActive = activeEra && activeEra.type === "stage" && activeEra.key === st.key;

      var node = el("div", "tl-stage" + (open ? " open" : "") + (isActive ? " active" : ""));
      node.setAttribute("data-stage", st.key);

      var head = el("button", "tl-stage-head");
      head.innerHTML =
        '<span class="tl-stage-top">' +
          '<span class="tl-stage-mark">' + (st.mark || "") + "</span>" +
          '<span class="tl-stage-name">' + st.name + "</span>" +
          '<span class="tl-stage-range">' + st.label + "</span>" +
          '<span class="tl-stage-caret"></span>' +
        "</span>" +
        '<span class="tl-stage-meta">' + st.note + " · " + stats.years + " 个年份 · " + stats.events + " 件事</span>";

      head.onclick = function () {
        var willOpen = !openStages[st.key];
        openOnlyStage(willOpen ? st.key : null);
        openYear = null;
        if (willOpen) showEra("stage", st.key);
        else buildWorkList();
      };
      node.appendChild(head);

      var body = el("div", "tl-stage-body");
      if (open) {
        if (GROUPS.pre.attach === st.key) body.appendChild(groupRow(GROUPS.pre));
        yearsOfStage(st).forEach(function (y) { body.appendChild(yearNode(y)); });
        if (GROUPS.post.attach === st.key) body.appendChild(groupRow(GROUPS.post));
      }
      node.appendChild(body);
      box.appendChild(node);
    });

    box.scrollTop = keep;
  }

  /* 作品库模式的左栏：一条一件作品，按年代排，不分时期 */
  function buildLibraryList(box) {
    var keep = box.scrollTop;
    box.innerHTML = "";
    var list = sortedWorks(filteredWorks());
    var cnt = document.getElementById("wlCount");
    if (cnt) cnt.textContent = list.length + " 件";

    list.forEach(function (w) {
      var who = ids(w.did).map(personName).join("、") || shortName(w.designer) || "";
      var y = anchorYear(w);
      var item = el("div", "wl-item" + (currentWork && currentWork.id === w.id ? " on" : ""));
      item.innerHTML =
        '<div class="wl-thumb"><img src="' + thumb(w, 80) + '" alt=""></div>' +
        '<div class="wl-txt">' +
          '<div class="wl-name">' + esc(w.name) + "</div>" +
          '<div class="wl-sub">' + esc(who) + (y ? " · " + y : "") + "</div>" +
        "</div>" +
        '<div class="wl-no">' + esc(catOf(w)) + "</div>";
      item.onclick = function () { selectWork(w.id); };
      box.appendChild(item);
    });
    box.scrollTop = keep;
    var on = box.querySelector(".wl-item.on");
    if (on && on.scrollIntoView) on.scrollIntoView({ block: "nearest" });
  }

  /* ---- 时期数据 ---- */
  function eraData(type, key) {
    var evs = [], ws = [], st = null, sp = null, title = "", kicker = "", lead = "";

    if (type === "year") {
      var y = Number(key);
      if (!y) return null;
      sp = spanOfYear(y);
      st = stageOfYear(y);
      evs = EV_BY_YEAR[y] || [];
      ws = W_BY_YEAR[y] || [];
      title = String(y);
      kicker = (st ? st.name : "") + (st ? " · " + st.label : "");
      /* 导语用第一条事件的意义，而不是重复标题 */
      lead = (evs[0] && evs[0].meaning) ? evs[0].meaning : "";
    } else if (type === "group") {
      sp = groupByKey(key);
      if (!sp) return null;
      st = stageByKey(sp.attach);
      yearsOfGroup(sp).forEach(function (y) {
        evs = evs.concat(EV_BY_YEAR[y] || []);
        ws = ws.concat(W_BY_YEAR[y] || []);
      });
      title = sp.name;
      kicker = sp.label + " · " + st.name;
      lead = sp.key === "pre"
        ? "包豪斯成立之前，魏玛的工艺美术学校已在改革中酝酿「工艺与工业结合」的议题。"
        : "学校解散之后，师生流散到美国与欧洲各地，包豪斯的方法被写进现代设计教育，也逐渐成为被反复引用的遗产。";
    } else {
      sp = stageByKey(key);
      if (!sp) return null;
      st = sp;
      yearsOfStage(sp).forEach(function (y) {
        evs = evs.concat(EV_BY_YEAR[y] || []);
        ws = ws.concat(W_BY_YEAR[y] || []);
      });
      title = sp.name;
      kicker = sp.label + " · " + sp.note;
      lead = sp.desc || "";
    }

    /* 人物：作品设计师 + 事件涉及者，按出现次数排序 */
    var pc = {};
    ws.forEach(function (w) {
      ids(w.did).forEach(function (p) { pc[p] = (pc[p] || 0) + 1; });
    });
    evs.forEach(function (e) {
      ids(e.pid).forEach(function (p) { pc[p] = (pc[p] || 0) + 1; });
    });
    var ppl = Object.keys(pc).sort(function (a, b) { return pc[b] - pc[a]; });

    /* 工坊：作品所属工坊，按件数排序 */
    var kc = {};
    ws.forEach(function (w) {
      ids(w.workshop).forEach(function (k) { kc[k] = (kc[k] || 0) + 1; });
    });
    var wks = Object.keys(kc).sort(function (a, b) { return kc[b] - kc[a]; });

    /* 故事：关联到这批作品，或时间落在这个区间 */
    var lo = 0, hi = 9999;
    if (type === "year") { lo = hi = Number(key); }
    else { lo = sp.lo; hi = sp.hi; }

    var wids = {};
    ws.forEach(function (w) { wids[w.id] = 1; });

    var sto = DB.stories.filter(function (s) {
      if (ids(s.wid).some(function (id) { return wids[id]; })) return true;
      var sy = yearOf(s.time);
      return sy && sy >= lo && sy <= hi;
    });

    return {
      type: type, key: String(key), stage: st,
      title: title, kicker: kicker, lead: lead,
      evs: evs, ws: ws, ppl: ppl, wks: wks, sto: sto,
      lo: lo, hi: hi
    };
  }

  function eraEventHTML(d) {
    if (!d.evs.length) return '<p class="era-empty">这一年没有单独记录的事件。</p>';
    var html = "";
    var lastY = null;
    var detail = d.type === "year";   /* 单年才展开描述，阶段视图保持简洁 */
    d.evs.forEach(function (e) {
      var y = Number(e.year);
      var showY = d.type === "stage" && y !== lastY;
      lastY = y;
      html += '<div class="era-ev" data-ev="' + e.id + '">' +
        (showY || !detail ? '<span class="ee-y">' + (showY ? y : "") + "</span>" : "") +
        '<span class="ee-t">' + esc(e.title) +
          (detail && e.desc ? '<em class="ee-d">' + esc(e.desc) + "</em>" : "") +
          (detail && e.meaning ? '<em class="ee-m">' + esc(e.meaning) + "</em>" : "") +
        "</span>" +
        '<span class="ee-c">' + esc(e.cat || "") + "</span>" +
        "</div>";
    });
    return html;
  }

  function eraWorksHTML(d) {
    if (!d.ws.length) return '<p class="era-empty">这一区间没有收录作品。</p>';
    return '<div class="era-works">' + d.ws.map(function (w) {
      var who = ids(w.did).map(function (p) { return personName(p); }).join("、");
      return '<a class="era-work" data-w="' + w.id + '">' +
        '<span class="ew-img"><img src="' + thumb(w, 160) + '" alt=""></span>' +
        '<span class="ew-n">' + esc(w.name) + "</span>" +
        '<span class="ew-s">' + esc(who || shortName(w.designer) || "") + "</span>" +
        "</a>";
    }).join("") + "</div>";
  }

  /* 当年活跃的人：谁在这一年有作品，附他的包豪斯身份 */
  function eraPeopleHTML(d) {
    if (!d.ppl.length) return '<p class="era-empty">这一区间没有记录在案的设计师。</p>';
    var cnt = {};
    d.ws.forEach(function (w) {
      ids(w.did).forEach(function (p) { cnt[p] = (cnt[p] || 0) + 1; });
    });
    return '<div class="era-people">' + d.ppl.slice(0, 12).map(function (p) {
      var o = idx.people[p] || {};
      var n = cnt[p] || 0;
      return '<a class="era-person" data-goto="' + p + '">' +
        '<span class="ep-n">' + esc(o.name || p) + "</span>" +
        '<span class="ep-r">' + esc(o.bh || o.role || "") + "</span>" +
        (n ? '<span class="ep-c">' + n + " 件</span>" : "") +
        "</a>";
    }).join("") + "</div>";
  }

  /* 工坊与理念：哪些工坊在这一年出活，加上作品关键词的频次 */
  function eraWorkshopHTML(d) {
    var kc = {};
    d.ws.forEach(function (w) {
      ids(w.workshop).forEach(function (k) { kc[k] = (kc[k] || 0) + 1; });
    });
    var keys = Object.keys(kc).sort(function (a, b) { return kc[b] - kc[a]; });

    var html = "";
    if (keys.length) {
      html += '<div class="era-wks">' + keys.map(function (k) {
        var o = idx.workshops[k] || {};
        return '<a class="era-wk" data-goto="' + k + '">' +
          esc(o.name || k) + "<b>" + kc[k] + "</b></a>";
      }).join("") + "</div>";
    } else {
      html += '<p class="era-empty">这一区间没有工坊记录。</p>';
    }

    var kw = {};
    d.ws.forEach(function (w) {
      String(w.keywords || "").split(/[／\/、,，]/).forEach(function (t) {
        t = t.trim();
        if (t) kw[t] = (kw[t] || 0) + 1;
      });
    });
    var top = Object.keys(kw).sort(function (a, b) { return kw[b] - kw[a]; }).slice(0, 12);
    if (top.length) {
      html += '<div class="era-kw">' + top.map(function (t) {
        return "<span>" + esc(t) + "</span>";
      }).join("") + "</div>";
    }
    return html;
  }

  function showEra(type, key) {
    var d = eraData(type, key);
    if (!d) return;
    activeEra = { type: type, key: String(key) };
    document.getElementById('view-catalog').classList.add('era-view');

    var mid = document.querySelector(".cat-mid");
    if (mid) mid.classList.add("era");
    hideSketchfab();
    document.getElementById('loading').classList.remove('on');
    document.getElementById("viewer").style.display = "none";
    if (window.Viewer3D) window.Viewer3D.hide();

    var p = document.getElementById("period");
    p.style.display = "block";
    var one = d.type === "year";
    p.innerHTML =
      '<div class="era">' +
        '<div class="era-kicker">' + esc(d.kicker) + "</div>" +
        '<h1 class="era-title">' + esc(d.title) + "</h1>" +
        (d.lead && d.lead !== d.title ? '<p class="era-lead">' + esc(d.lead) + "</p>" : "") +
        '<div class="era-stats"><b>' + d.evs.length + "</b> 件事 · <b>" +
          d.ws.length + "</b> 件作品 · <b>" + d.ppl.length + "</b> 位人物 · <b>" +
          d.wks.length + "</b> 个工坊</div>" +
        '<div class="era-sec"><h3>' + (one ? "这 一 年 的 事" : "事 件") + "</h3>" +
          eraEventHTML(d) + "</div>" +
        '<div class="era-sec"><h3>' + (one ? "当 年 作 品" : "作 品") + "</h3>" +
          eraWorksHTML(d) + "</div>" +
        '<div class="era-sec"><h3>' + (one ? "当 年 活 跃 的 人" : "活 跃 的 人") + "</h3>" +
          eraPeopleHTML(d) + "</div>" +
        '<div class="era-sec"><h3>工 坊 与 理 念</h3>' + eraWorkshopHTML(d) + "</div>" +
      "</div>";
    p.scrollTop = 0;

    p.querySelectorAll("[data-w]").forEach(function (n) {
      n.onclick = function () { go("#/catalog/" + n.getAttribute("data-w")); };
    });
    /* 人物 / 工坊：直接跳对应条目 */
    p.querySelectorAll("[data-goto]").forEach(function (n) {
      n.onclick = function () {
        var id2 = n.getAttribute("data-goto");
        if (idx.works[id2]) go("#/catalog/" + id2);
        else openEntity(id2);
      };
    });
    /* 点中栏的事件 → 让洛特讲讲这件事 */
    p.querySelectorAll(".era-ev").forEach(function (n) {
      n.onclick = function () {
        var ev = idx.timeline[n.getAttribute("data-ev")];
        if (!ev) return;
        if (window.Agent) { window.Agent.open(); window.Agent.sayAbout(ev.id); }
      };
    });

    renderEraDetail(d);
    buildWorkList();
    history.replaceState(null, "", "#/era/" + d.key);
  }

  /* 把中栏滚到某条事件，左栏点事件时用 */
  function focusEvent(evId) {
    var box = document.getElementById("period");
    var n = box && box.querySelector('.era-ev[data-ev="' + evId + '"]');
    if (!n) return;
    box.scrollTo({ top: Math.max(0, n.offsetTop - box.clientHeight / 2), behavior: "smooth" });
  }

  function renderEraDetail(d) {
    var box = document.getElementById("detail");
    var html = "";

    html += '<div class="dt-head">';
    html += '<span class="dt-cat">时 期</span>';
    html += '<div class="dt-name">' + esc(d.title) + "</div>";
    html += '<div class="dt-en">' + esc(d.kicker) + "</div>";
    html += "</div>";

    html += '<div class="dt-sec"><h3>人 物</h3>';
    if (d.ppl.length) {
      html += '<div class="era-ppl">' + d.ppl.slice(0, 14).map(function (p) {
        var o = idx.people[p];
        return '<a data-goto="' + p + '">' + esc(o ? o.name : p) + "</a>";
      }).join("") + "</div>";
      if (d.ppl.length > 14) html += '<p class="era-more">等 ' + d.ppl.length + " 人</p>";
    } else html += "<p>—</p>";
    html += "</div>";

    html += '<div class="dt-sec"><h3>作 品</h3>';
    if (d.ws.length) {
      html += '<div class="rel-grid">' + d.ws.slice(0, 10).map(function (w) {
        return '<div class="rel-item" data-goto="' + w.id + '">' +
          '<span class="rl-bar w"></span>' +
          '<span class="rl-txt"><span class="rl-t">' + esc(w.name) + "</span>" +
          '<span class="rl-s">' + esc(w.year || "") + "</span></span>" +
          '<span class="rl-arrow">→</span></div>';
      }).join("") + "</div>";
      if (d.ws.length > 10) html += '<p class="era-more">另有 ' + (d.ws.length - 10) + " 件，见中间栏</p>";
    } else html += "<p>—</p>";
    html += "</div>";

    html += '<div class="dt-sec"><h3>工 坊</h3><p>';
    html += d.wks.length ? d.wks.map(function (k) {
      var o = idx.workshops[k];
      return '<a data-goto="' + k + '">' + esc(o ? o.name : k) + "</a>";
    }).join("、") : "—";
    html += "</p></div>";

    html += '<div class="dt-sec"><h3>历 史 故 事</h3>';
    if (d.sto.length) {
      html += '<div class="rel-grid">' + d.sto.slice(0, 8).map(function (s) {
        return '<div class="rel-item" data-goto="' + s.id + '">' +
          '<span class="rl-bar s"></span>' +
          '<span class="rl-txt"><span class="rl-t">' + esc(s.title) + "</span>" +
          '<span class="rl-s">' + esc((s.type || "") + " · " + (s.time || "")) + "</span></span>" +
          '<span class="rl-arrow">→</span></div>';
      }).join("") + "</div>";
      if (d.sto.length > 8) html += '<p class="era-more">等 ' + d.sto.length + " 则</p>";
    } else html += "<p>—</p>";
    html += "</div>";

    box.innerHTML = html;
    box.scrollTop = 0;

    box.querySelectorAll("[data-goto]").forEach(function (n) {
      n.onclick = function () {
        var id2 = n.getAttribute("data-goto");
        if (idx.works[id2]) go("#/catalog/" + id2);
        else openEntity(id2);
      };
    });
  }

  function resizeViewer() {
    if (!viewer) return;
    viewer._resize();
  }

  function selectWork(id, fromRoute, keepYearsClosed) {
    var w = idx.works[id];
    if (!w) return;
    currentWork = w;
    if (window.Agent) window.Agent.setContext(w);

    if (!fromRoute) history.replaceState(null, "", "#/catalog/" + id);

    /* 退出时期视图，回到作品视图 */
    activeEra = null;
    var eraChat = document.querySelector('#timelineAgent > #agent');
    if (eraChat && window.Agent) window.Agent.close();
    document.getElementById('view-catalog').classList.remove('era-view');
    var mid = document.querySelector(".cat-mid");
    if (mid) mid.classList.remove("era");
    var p = document.getElementById("period");
    if (p) { p.style.display = "none"; p.innerHTML = ""; }

    /* 时间线：展开当前作品所在时期与年份，方便看到它落在历史哪一格 */
    var wy = yearOf(w.year);
    if (wy) {
      var span = spanOfYear(wy);
      var st = stageOfYear(wy);
      openOnlyStage(st ? st.key : null);
      openYear = (!keepYearsClosed && span && !span.attach) ? wy : null;
    }
    buildWorkList();
    renderDetail(w);

    showModel(w);
  }

  /* ---- 双渲染器：有 glb 走 three.js，没有降级到 canvas ---- */
  function showModel(w) {
    document.getElementById("stName").textContent = w.name;

    /* Sketchfab 嵌入作品（F015 嵌套桌）：用官方交互模型，不走本地渲染通道 */
    if (SKETCHFAB[w.id]) { showSketchfab(w, SKETCHFAB[w.id]); return; }
    hideSketchfab();

    var V = window.Viewer3D;
    var ok3d = !!(V && V.isReady && V.hasModel(w.id));

    if (ok3d) {
      document.getElementById("viewer").style.display = "none";
      document.getElementById("loading").classList.add("on");
      var note = document.getElementById("hintNote");
      /* 画框类：文案按「高清图像 + 可旋转展板」说，不吹实时光照 */
      var isFlat = /^(G001|G002|G003|G006|G008|G009|G010|G012|G013|G014|G017|G018|G019|T002|T003|T005|T006|T007|T008|G016)$/.test(w.id);
      if (note) note.textContent = isFlat
        ? "高清图像 · 3D 画框展示，可拖动旋转"
        : "GLB 实时渲染 · 环境光照 + 实时阴影";
      /* 画布可能被信息面板借走过，先搬回中间栏 */
      V.mount(document.getElementById("viewer3d"));
      V.loadModel(w.id, function () {
        document.getElementById("loading").classList.remove("on");
        var sub = document.getElementById("stSub");
        if (V.isArtFrame && V.isArtFrame()) sub.textContent = "高清图像 · " + w.name + "（可拖动旋转）";
        else sub.textContent = "真实模型 · " + w.name;
      }, function () {
        document.getElementById("loading").classList.remove("on");
        fallbackModel(w);
      });
    } else {
      fallbackModel(w);
    }
  }

  /* 隐藏 Sketchfab 面板，回到普通 3D/canvas 通道 */
  function hideSketchfab() {
    var el = document.getElementById("sketchfab3d");
    if (!el) return;
    el.classList.remove("on");
    el.innerHTML = "";
  }

  /* F015：静态封面 + 点击才加载 Sketchfab iframe（离线也能看封面） */
  function showSketchfab(w, cfg) {
    if (window.Viewer3D && window.Viewer3D.hide) window.Viewer3D.hide();
    var canvas = document.getElementById("viewer");
    if (canvas) canvas.style.display = "none";
    var ld = document.getElementById("loading");
    if (ld) ld.classList.remove("on");

    var el = document.getElementById("sketchfab3d");
    el.classList.add("on");
    el.innerHTML = "";

    var posterSrc = (window.THUMB_MAP && window.THUMB_MAP[w.id]) || "img/thumbs/" + w.id + ".png";
    var img = document.createElement("img");
    img.className = "sf-poster";
    img.src = posterSrc;
    img.alt = w.name;
    el.appendChild(img);

    var btn = document.createElement("button");
    btn.className = "sf-play";
    btn.textContent = "▶ 加载交互 3D 模型";
    btn.addEventListener("click", function () {
      el.innerHTML = "";
      var f = document.createElement("iframe");
      f.src = cfg.embed;
      f.title = w.name;
      f.setAttribute("frameborder", "0");
      f.setAttribute("allowfullscreen", "true");
      f.setAttribute("mozallowfullscreen", "true");
      f.setAttribute("webkitallowfullscreen", "true");
      f.setAttribute("allow", "autoplay; fullscreen; xr-spatial-tracking");
      f.setAttribute("xr-spatial-tracking", "");
      el.appendChild(f);
      var hint = document.createElement("div");
      hint.className = "sf-hint";
      hint.innerHTML = '3D 模型由 Sketchfab 提供 · ' +
        '<a href="' + cfg.link + '" target="_blank" rel="nofollow">' +
        '在 Sketchfab 打开 ↗</a>';
      el.appendChild(hint);
    });
    el.appendChild(btn);

    var tip = document.createElement("div");
    tip.className = "sf-hint";
    tip.textContent = "约瑟夫·阿尔伯斯 1926 · 交互模型需联网加载";
    el.appendChild(tip);

    document.getElementById("stSub").textContent = "交互 3D · Sketchfab（" + cfg.author + "）";
    var note = document.getElementById("hintNote");
    if (note) note.textContent = "点击加载可旋转的 3D 模型 · 需联网";
  }

  function fallbackModel(w) {
    if (window.Viewer3D) window.Viewer3D.hide();
    var ld = document.getElementById("loading");
    if (ld) ld.classList.remove("on");
    document.getElementById("viewer").style.display = "block";
    var note = document.getElementById("hintNote");
    if (note) note.textContent = "当前为参数化示意，后续可替换为实物扫描 glb";

    if (!viewer) viewer = new E3.Viewer(document.getElementById("viewer"));
    var m = E3.forWork(w);
    viewer.set(m.geo);
    viewer.yaw = -0.6; viewer.pitch = 0.28;
    document.getElementById("stSub").textContent = "示意模型 · " + (m.label || "参数化重建");
  }

  function renderDetail(w) {
    var box = document.getElementById("detail");
    var chat = document.getElementById("agent");
    if (chat) chat.classList.add("agent-parking");
    var who = ids(w.did).map(function (p) {
      return '<a data-goto="' + p + '">' + esc(personName(p)) + "</a>";
    }).join("、") || esc(shortName(w.designer) || "—");

    var ws = ids(w.workshop).map(function (k) {
      return '<a data-goto="' + k + '">' + esc(idx.workshops[k] ? idx.workshops[k].name : k) + "</a>";
    }).join("、") || "—";

    var themes = ids(w.themes).map(function (t) {
      return '<a data-goto="' + t + '">' + esc(idx.themes[t] ? idx.themes[t].name : t) + "</a>";
    }).join("、") || "—";

    var cred = w.cred || "—";
    var credColor = cred === "高" ? "#7A8B5E" : cred === "中" ? "#E0A92E" : "#C9342B";

    var html = "";
    html += '<div class="dt-head">';
    html += '<span class="dt-cat">' + esc(w.cat || "") + "</span>";
    html += '<div class="dt-name">' + esc(w.name) + "</div>";
    html += '<div class="dt-en">' + esc(w.en || "") + "</div>";
    html += "</div>";

    /* 年代跨越多时的提示 */
    var span = spanYears(w);
    var anchor = anchorYear(w);
    var stage = anchor ? stageOfYear(anchor) : null;

    html += '<dl class="dt-spec">';
    html += '<div class="spec-row"><dt>设计师</dt><dd>' + who + "</dd></div>";
    html += '<div class="spec-row"><dt>年 代</dt><dd>' + esc(w.year || "—") +
      (span ? '<em class="dt-span">跨 ' + span[0] + "—" + span[1] + " 年</em>" : "") + "</dd></div>";
    html += '<div class="spec-row"><dt>材 料</dt><dd>' + esc(w.material || "—") + "</dd></div>";
    html += '<div class="spec-row"><dt>工 坊</dt><dd>' + ws + "</dd></div>";
    if (w.collection) html += '<div class="spec-row"><dt>现 藏</dt><dd>' + esc(w.collection) + "</dd></div>";
    html += "</dl>";

    /* 可信度与考证说明放在一起，别让等级孤零零挂在表格里 */
    var credDesc = cred === "高" ? "多个独立来源一致，可直接引用"
      : cred === "中" ? "主要来源一致，细节仍有待核实"
      : "来源单一或存在争议，引用时需谨慎";
    html += '<div class="dt-cred">';
    html += '<div class="dc-head"><span class="dc-dot" style="background:' + credColor + '"></span>' +
      "史料可信度 <b>" + esc(cred) + "</b></div>";
    html += '<p class="dc-desc">' + credDesc + "</p>";
    if (w.note) html += '<p class="dc-note">' + esc(w.note) + "</p>";
    html += "</div>";

    html += '<div class="dt-sec"><h3>设 计 理 念</h3><p>' + esc(w.concept || "—") + "</p></div>";

    /* 设计特点：把形式关键词从表格里提出来，单独成块 */
    var kws = String(w.keywords || "").split(/[／\/、,，]/).map(function (t) { return t.trim(); })
      .filter(function (t) { return t; });
    if (kws.length) {
      html += '<div class="dt-sec"><h3>设 计 特 点</h3><div class="dt-kw">' +
        kws.map(function (t) { return "<span>" + esc(t) + "</span>"; }).join("") + "</div>";
      if (w.material) html += '<p class="dt-kw-note">材料：' + esc(w.material) + "</p>";
      html += "</div>";
    }

    if (w.influence) html += '<div class="dt-sec"><h3>历 史 影 响</h3><p>' + esc(w.influence) + "</p></div>";
    if (w.rel) html += '<div class="dt-sec"><h3>在 包 豪 斯 中 的 位 置</h3><p>' + esc(w.rel) + "</p></div>";

    /* 相关历史事件：把作品放回它所属的那一年，并接到左栏时间线 */
    if (anchor) {
      var yevs = EV_BY_YEAR[anchor] || [];
      html += '<div class="dt-sec"><h3>相 关 历 史 事 件</h3>';
      html += '<div class="dt-era-line">' + esc((stage ? stage.name + " · " : "") + anchor + " 年") +
        (span ? "（作品跨 " + span[0] + "—" + span[1] + " 年）" : "") + "</div>";
      if (yevs.length) {
        html += '<div class="dt-evs">' + yevs.slice(0, 4).map(function (e) {
          return '<div class="dt-ev" data-era="' + anchor + '">' +
            '<span class="de-d">' + esc(e.date || "") + "</span>" +
            '<span class="de-t">' + esc(e.title) + "</span></div>";
        }).join("") + "</div>";
      } else {
        html += '<p class="dt-none">这一年没有单独记录的历史事件。</p>';
      }
      html += '<button class="dt-era-go" data-era="' + anchor + '">在 时 间 线 中 查 看 ' + anchor + " 年 →</button>";
      html += "</div>";
    }

    html += '<div class="dt-sec"><h3>关 联 主 题</h3><p>' + themes + "</p></div>";

    /* ---- 关联探索 ---- */
    var rel = relatedGroups(w);
    if (rel.length) {
      html += '<div class="dt-sec"><h3>关 联 探 索</h3><div class="rel-grid">';
      rel.forEach(function (r) {
        html += '<div class="rel-item" data-goto="' + r.id + '">' +
          '<span class="rl-bar ' + r.bar + '"></span>' +
          '<span class="rl-txt"><span class="rl-t">' + esc(r.title) + "</span>" +
          '<span class="rl-s">' + esc(r.sub) + "</span></span>" +
          '<span class="rl-arrow">→</span></div>';
      });
      html += "</div>";
      html += '<div class="dt-acts">' +
        '<button class="rc-go" style="background:#1A1A1A" id="toGraph">在 星 图 中 展 开 →</button>' +
        '<button class="rc-go ghost" id="toRoom">← 回 到 客 厅</button>' +
        "</div>";
      html += "</div>";
    }

    if (w.source) {
      /* 来源常写成「MoMA 藏品记录 ; https://...」这种多条并列，
         以前整串塞进 href，链接是断的。现在逐段拆：URL 段做成链接，其余原样显示。 */
      var srcHtml = String(w.source).split(/\s*;\s*/).filter(Boolean).map(function (seg) {
        var m = seg.match(/https?:\/\/\S+/);
        if (!m) return esc(seg);
        var url = m[0], rest = seg.replace(url, "").replace(/[（(]\s*[)）]/g, "").trim();
        return (rest ? esc(rest) + " " : "") +
          '<a href="' + esc(url) + '" target="_blank" rel="noopener" style="color:inherit;text-decoration:underline">' +
          esc(url.replace(/^https?:\/\//, "")) + "</a>";
      }).join("　·　");
      html += '<div class="dt-sec"><h3>来 源</h3><p style="font-size:11px;word-break:break-all;color:#245C8C">' +
        srcHtml + "</p></div>";
    }

    box.innerHTML = '<div class="detail-tabs"><button type="button" class="on" data-tab="archive">作品档案</button><button type="button" data-tab="chat">问洛特</button></div>' +
      '<div class="detail-tab-body" data-panel="archive">' + html + '</div>' +
      '<div class="detail-tab-body detail-chat" data-panel="chat"></div>';
    var chatHost = box.querySelector('[data-panel="chat"]');
    if (chat && chat.parentNode !== chatHost) chatHost.appendChild(chat);
    if (chat) chat.classList.remove("agent-parking");
    box.scrollTop = 0;
    box.querySelectorAll(".detail-tabs button").forEach(function (tab) {
      tab.onclick = function () {
        var key = tab.getAttribute("data-tab");
        box.querySelectorAll(".detail-tabs button").forEach(function (b) { b.classList.toggle("on", b === tab); });
        box.querySelectorAll(".detail-tab-body").forEach(function (p) { p.style.display = p.getAttribute("data-panel") === key ? (key === "chat" ? "flex" : "block") : "none"; });
        if (chat) chat.classList.toggle("agent-parking", key !== "chat");
        if (key === "chat" && window.Agent) window.Agent.open();
        else if (window.Agent) window.Agent.close();
      };
    });
    box.querySelector('[data-panel="chat"]').style.display = "none";

    box.querySelectorAll("[data-goto]").forEach(function (n) {
      n.onclick = function () {
        var id2 = n.getAttribute("data-goto");
        if (idx.works[id2]) go("#/catalog/" + id2);
        else openEntity(id2);
      };
    });
    box.querySelectorAll("[data-era]").forEach(function (n) {
      n.onclick = function () { go("#/era/" + n.getAttribute("data-era")); };
    });
    var gb = document.getElementById("toGraph");
    if (gb) gb.onclick = function () { go("#/graph/" + w.id); };
    var rb = document.getElementById("toRoom");
    if (rb) rb.onclick = function () { go("#/home"); };
  }

  /* 关联分组：优先"能继续跳"的 */
  function relatedGroups(w) {
    var out = [];
    var used = {};

    // 1. 设计师
    ids(w.did).forEach(function (p) {
      var o = idx.people[p];
      if (!o || used[p]) return; used[p] = 1;
      out.push({ id: p, bar: "p", title: o.name, sub: "设计师 · " + (o.role || "") });
    });

    // 2. 故事
    DB.stories.forEach(function (s) {
      if (ids(s.wid).indexOf(w.id) >= 0 && !used[s.id]) {
        used[s.id] = 1;
        out.push({ id: s.id, bar: "s", title: s.title, sub: "故事 · " + (s.time || "") });
      }
    });

    // 3. 主题
    ids(w.themes).forEach(function (t) {
      var o = idx.themes[t];
      if (!o || used[t]) return; used[t] = 1;
      out.push({ id: t, bar: "t", title: o.name, sub: "主题 · " + (o.cat || "") });
    });

    // 4. 同工坊作品
    var wk = ids(w.workshop)[0];
    if (wk) {
      var o2 = idx.workshops[wk];
      if (o2 && !used[wk]) {
        used[wk] = 1;
        out.push({ id: wk, bar: "b", title: o2.name, sub: "工坊 · " + (o2.period || "") });
      }
      var sib = DB.works.filter(function (x) {
        return x.id !== w.id && ids(x.workshop).indexOf(wk) >= 0;
      }).slice(0, 2);
      sib.forEach(function (x) {
        if (used[x.id]) return; used[x.id] = 1;
        out.push({ id: x.id, bar: "w", title: x.name, sub: "同工坊 · " + (x.year || "") });
      });
    }

    // 5. 同主题作品
    ids(w.themes).slice(0, 2).forEach(function (t) {
      var sib = DB.works.filter(function (x) {
        return x.id !== w.id && !used[x.id] && ids(x.themes).indexOf(t) >= 0;
      }).slice(0, 1);
      sib.forEach(function (x) {
        used[x.id] = 1;
        out.push({ id: x.id, bar: "w", title: x.name, sub: "同主题 · " + (idx.themes[t] ? idx.themes[t].name : "") });
      });
    });

    return out.slice(0, 9);
  }

  /* 人物 / 工坊 / 主题 / 故事 / 地点的详情：统一走右侧图鉴信息面板，
     面板底部有「就这个问洛特」，想听讲述再点那一步。 */
  function openEntity(id) {
    var f = find(id);
    if (!f) return;
    var o = f.o;
    if (f.k === "works") { go("#/catalog/" + id); return; }
    if (window.InfoPanel) { window.InfoPanel.open(id); return; }
    if (window.Agent) { window.Agent.open(); window.Agent.sayAbout(id); }
    else alert(o.name || o.title || id);
  }

  /* =========================================================
     六、搜索
     ========================================================= */
  var searchBox = document.getElementById("search");
  var sugBox = document.getElementById("suggest");
  var sugIdx = -1, sugData = [];

  /* 每张表参与检索的字段 —— 中英文名、身份、材料、关键词、正文都进 haystack */
  var HAY = {
    works: function (w) {
      return [w.id, w.name, w.en, w.designer, w.cat, w.rel, w.year, w.material,
        w.keywords, w.collection, w.concept, w.influence].join(" ");
    },
    people: function (p) {
      return [p.id, p.name, p.en, p.life, p.nation, p.role, p.bh, p.period,
        p.dept, p.bio, p.thought].join(" ");
    },
    workshops: function (k) {
      return [k.id, k.name, k.de, k.period, k.place, k.art, k.craft, k.course,
        k.rep, k.material, k.style].join(" ");
    },
    themes: function (t) {
      return [t.id, t.name, t.de, t.cat, t.key, t.time, t.def, t.manifest,
        t.insight, t.misread].join(" ");
    },
    stories: function (s) {
      return [s.id, s.title, s.type, s.people, s.time, s.place, s.body].join(" ");
    },
    places: function (b) {
      return [b.id, b.name, b.de, b.type, b.city, b.arch, b.feature, b.now, b.event].join(" ");
    },
    timeline: function (e) {
      return [e.id, e.year, e.date, e.title, e.cat, e.place, e.desc, e.meaning].join(" ");
    }
  };

  var TYPE_OF = {
    works: "work", people: "person", workshops: "workshop",
    themes: "theme", stories: "story", places: "place", timeline: "event"
  };

  /* 星图里能定位的实体（时间线事件没有节点，只能跳年份） */
  function canGraph(k) { return k !== "timeline"; }

  /* 副标题压短：去掉括号补充与分号后的细节，避免挤掉名称 */
  function brief(s, n) {
    s = String(s || "").replace(/；.*$/, "").replace(/（[^）]*）/g, "")
      .replace(/\([^)]*\)/g, "").replace(/\s+/g, " ").trim();
    n = n || 15;
    return s.length > n ? s.slice(0, n) + "…" : s;
  }

  function doSearch(raw) {
    var q = String(raw || "").trim().toLowerCase();
    if (!q) return [];
    var terms = q.split(/\s+/).filter(Boolean);
    var out = [];

    function scan(k, list, nameOf, subOf) {
      list.forEach(function (o) {
        var hay = String(HAY[k](o) || "").toLowerCase();
        var sc = 0;
        for (var i = 0; i < terms.length; i++) {
          if (hay.indexOf(terms[i]) < 0) return;      // 多词时要求全部命中
          var nm = String(nameOf(o) || "").toLowerCase();
          var alt = String(o.en || o.de || "").toLowerCase();
          sc += nm === terms[i] ? 100
            : nm.indexOf(terms[i]) === 0 ? 82
            : alt === terms[i] ? 78
            : alt.indexOf(terms[i]) === 0 ? 72
            : nm.indexOf(terms[i]) >= 0 ? 60
            : alt.indexOf(terms[i]) >= 0 ? 52 : 26;
        }
        out.push({
          k: k, id: o.id, t: nameOf(o), s: subOf ? subOf(o) : "",
          type: TYPE_OF[k], score: sc / terms.length, o: o
        });
      });
    }

    scan("works", DB.works, function (w) { return w.name; },
      function (w) { return w.cat + " · " + brief(w.year, 12); });
    scan("people", DB.people, function (p) { return p.name; },
      function (p) { return brief(p.role, 10) + (p.bh ? " · " + brief(p.bh, 10) : ""); });
    scan("workshops", DB.workshops, function (k) { return k.name; },
      function (k) { return brief(k.period, 11) + (k.place ? " · " + brief(k.place, 8) : ""); });
    scan("themes", DB.themes, function (t) { return t.name; },
      function (t) { return t.cat + " · " + brief(t.de, 16); });
    scan("stories", DB.stories, function (s) { return s.title; },
      function (s) { return s.type + " · " + brief(s.time, 12); });
    scan("places", DB.places, function (b) { return b.name; },
      function (b) { return b.type + " · " + brief(String(b.city || "").split(/[，,]/)[0], 8); });
    scan("timeline", DB.timeline, function (e) { return e.title; },
      function (e) { return e.date + " · " + brief(e.cat, 10); });

    out.sort(function (a, b) { return b.score - a.score; });

    /* 输入的是四位年份 → 顶部给一条直达时间线的入口 */
    if (/^(1[89]\d{2}|20\d{2})$/.test(q)) {
      var y = Number(q);
      var evs = DB.timeline.filter(function (e) { return Number(e.year) === y; });
      if (evs.length) {
        var wks = (W_BY_YEAR[y] || []).length;
        out.unshift({
          k: "timeline", id: "Y" + y, t: "在时间线中查看 " + y + " 年",
          s: evs.length + " 件事" + (wks ? " · " + wks + " 件作品" : ""),
          type: "event", score: 999, o: { year: y }, jump: true
        });
      }
    }

    return out.slice(0, 14);
  }

  var SUGGEST_WORDS = ["瓦西里椅", "布劳耶", "钢管", "德绍校舍", "基础课程", "1926"];

  function resultHTML(r) {
    return '<span class="s-type ' + r.type + '">' + KINDLABEL[r.k] + "</span>" +
      '<span class="s-name">' + esc(r.t) + "</span>" +
      '<span class="s-sub">' + esc(r.s || "") + "</span>" +
      (canGraph(r.k) ? '<span class="s-go" title="在星图中查看">⌗</span>' : "");
  }

  /* 统一的结果跳转：作品→详情页，事件→时间线年份，其余→右侧卡片 + 星图根节点 */
  function openResult(r) {
    if (!r) return;
    sugBox.classList.remove("on");
    searchBox.value = "";
    searchBox.blur();
    if (r.k === "works") { go("#/catalog/" + r.id); return; }
    if (r.k === "timeline") { go("#/era/" + r.o.year); return; }
    /* 其余实体：先开图鉴信息面板；同时记成星图圆心，随后点「星图」就从它展开 */
    App.graphRoot = r.id;
    if (window.InfoPanel) { window.InfoPanel.open(r.id); return; }
    if (window.Agent) { window.Agent.open(); window.Agent.sayAbout(r.id); }
    else alert(r.t);
  }

  function renderSuggest(list, q) {
    sugData = list; sugIdx = -1;

    if (!list.length) {
      sugBox.innerHTML =
        '<div class="s-empty">' +
          '<b>没有找到「' + esc(String(q || "").trim()) + '」</b>' +
          '<span>可以试试作品名、设计师、工坊、材料或关键词：</span>' +
          '<div class="s-chips">' +
            SUGGEST_WORDS.map(function (w) {
              return '<button class="s-chip" data-w="' + esc(w) + '">' + esc(w) + "</button>";
            }).join("") +
          "</div>" +
          '<div class="s-empty-foot">' +
            '<button class="s-link" data-go="#/catalog">浏览全部作品</button>' +
            '<button class="s-link" data-go="#/era/weimar">从时间线开始</button>' +
          "</div>" +
        "</div>";
      sugBox.querySelectorAll(".s-chip").forEach(function (b) {
        b.onclick = function () {
          searchBox.value = b.getAttribute("data-w");
          renderSuggest(doSearch(searchBox.value), searchBox.value);
          searchBox.focus();
        };
      });
      sugBox.querySelectorAll(".s-link").forEach(function (b) {
        b.onclick = function () {
          sugBox.classList.remove("on");
          searchBox.value = "";
          go(b.getAttribute("data-go"));
        };
      });
      sugBox.classList.add("on");
      return;
    }

    sugBox.innerHTML = "";
    list.forEach(function (r) {
      var n = el("div", "s-item" + (r.jump ? " jump" : ""));
      n.innerHTML = resultHTML(r);
      n.onclick = function (e) {
        if (e.target.classList.contains("s-go")) {
          e.stopPropagation();
          sugBox.classList.remove("on");
          searchBox.value = "";
          go("#/graph/" + r.id);
          return;
        }
        openResult(r);
      };
      sugBox.appendChild(n);
    });
    var foot = el("div", "s-foot",
      "共 " + list.length + " 条 · ↑↓ 选择 · ↵ 打开" +
      (list.length >= 14 ? " · 只显示前 14 条" : ""));
    sugBox.appendChild(foot);
    sugBox.classList.add("on");
  }

  searchBox.addEventListener("input", function () {
    renderSuggest(doSearch(searchBox.value), searchBox.value);
  });
  searchBox.addEventListener("focus", function () {
    if (searchBox.value.trim()) renderSuggest(doSearch(searchBox.value), searchBox.value);
  });
  searchBox.addEventListener("keydown", function (e) {
    var items = sugBox.querySelectorAll(".s-item");
    if (e.key === "ArrowDown") { sugIdx = Math.min(items.length - 1, sugIdx + 1); }
    else if (e.key === "ArrowUp") { sugIdx = Math.max(0, sugIdx - 1); }
    else if (e.key === "Enter") {
      if (sugIdx >= 0 && sugData[sugIdx]) { openResult(sugData[sugIdx]); return; }
      var r = doSearch(searchBox.value)[0];
      if (r) openResult(r);
      return;
    } else if (e.key === "Escape") { sugBox.classList.remove("on"); searchBox.blur(); return; }
    else return;
    e.preventDefault();
    items.forEach(function (n, i) { n.classList.toggle("hi", i === sugIdx); });
    if (items[sugIdx]) items[sugIdx].scrollIntoView({ block: "nearest" });
  });
  document.addEventListener("click", function (e) {
    if (!document.getElementById("searchwrap").contains(e.target)) sugBox.classList.remove("on");
  });

  /* =========================================================
     七、启动
     ========================================================= */
  function boot() {
    // 客厅 canvas
    roomCv = document.getElementById("roomCanvas");
    roomCtx = roomCv.getContext("2d");
    loadLivingSprites();
    bindRoom();
    bindRoomBuilder();
    roomLoop();
    initRoom3D();
    if (!room3dReady) {
      window.addEventListener("room3d-module-ready", initRoom3D);
      window.addEventListener("room3d-ready", initRoom3D);
    }

    // 图鉴
    buildCatChips();
    buildWorkList();

    // 控制器
    document.getElementById("btnReset").onclick = function () {
      if (window.Viewer3D && window.Viewer3D.isVisible()) window.Viewer3D.reset();
      if (viewer) { viewer.yaw = -0.6; viewer.pitch = 0.28; viewer.zoom = 1; viewer.auto = true; }
    };
    document.getElementById("btnSpin").onclick = function (e) {
      var use3d = window.Viewer3D && window.Viewer3D.isVisible();
      if (use3d) {
        var next = !(window.__auto3d !== false);
        window.__auto3d = next;
        window.Viewer3D.setAuto(next);
        e.target.textContent = next ? "▶" : "❚❚";
        return;
      }
      if (!viewer) return;
      viewer.auto = !viewer.auto;
      e.target.textContent = viewer.auto ? "▶" : "❚❚";
    };

    // 顶栏智能体：嵌入当前可见页面，不跳转到作品库
    document.getElementById("agentBtn").onclick = function () {
      var view = document.querySelector('.view.on');
      if (!view) return;
      if (sideAgentHost(view)) {
        if (window.Agent) window.Agent.open();
        return;
      }
      var tab = view.querySelector('.detail-tabs [data-tab="chat"]:not(.agent-inline-host button)');
      if (tab) { tab.click(); return; }
      var host = view.querySelector('.agent-inline-host');
      if (!host) {
        host = document.createElement("div");
        host.className = "agent-inline-host";
        host.innerHTML = '<div class="detail-tabs"><button type="button" class="on" data-tab="chat">问洛特</button></div>';
        view.appendChild(host);
      }
      host.classList.remove("agent-inline-hidden");
      /* 详情页里洛特占右侧三分之一，正文让到左边 */
      view.classList.add("inline-agent-open");
      var chat = document.getElementById("agent");
      if (chat) { host.appendChild(chat); chat.classList.remove("agent-parking"); }
      if (window.Agent) window.Agent.open();
    };
    // 顶栏「设置 Key」——直接弹面板，不用再翻两层
    var setupBtn = document.getElementById("agSetupBtn");
    if (setupBtn) setupBtn.onclick = function () {
      if (window.Agent) { window.Agent.open(); window.Agent.openSetup(); }
    };

    // three.js 渲染器（异步 module，可能晚于本文件）
    function init3d() {
      if (!window.Viewer3D) return;
      window.Viewer3D.init(document.getElementById("viewer3d"));
      /* 处于时期视图时不抢中间栏 */
      if (currentWork && App.view === "catalog" && !activeEra) showModel(currentWork);
    }
    if (window.Viewer3D) init3d();
    else window.addEventListener("viewer3d-ready", init3d);

    route();
    if (window.Graph) window.Graph.init();
    if (window.Agent) window.Agent.init();

    // 演示快捷入口：?demo=agent / ?demo=story / ?demo=graph
    var demo = (location.search.match(/demo=([a-z]+)/) || [])[1];
    if (demo === "agent" || demo === "story" || demo === "material") {
      setTimeout(function () {
        window.Agent.open();
        if (demo === "agent") window.Agent.ask("瓦西里椅为什么这么设计");
        else if (demo === "story") window.Agent.ask("讲个故事");
        else if (demo === "material") window.Agent.ask("钢管为什么重要");
      }, 700);
    }
    if (demo === "card") {
      setTimeout(function () { openRoomCard("F001", 300, 330); }, 700);
    }
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();

  /* 导出给其他模块 */
  window.Core = {
    idx: idx, ADJ: ADJ, EDGES: EDGES, find: find, go: go,
    ids: ids, esc: esc, el: el, personName: personName, shortName: shortName,
    thumb: thumb, relatedGroups: relatedGroups, openEntity: openEntity,
    getCurrentWork: function () { return currentWork; },
    KINDCODE: KINDCODE, KINDLABEL: KINDLABEL,
    /* 作品库的二级分类：页面与左栏共用同一套口径 */
    CAT_ORDER: CAT_ORDER, CAT_LABEL: CAT_LABEL, catOf: catOf, catCounts: catCounts,
    sortedWorks: sortedWorks,
    getCat: function () { return activeCat; },
    setCat: function (c) { activeCat = c; }
  };
})();
