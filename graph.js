/* ===========================================================
   graph.js — 关联星图（力导向 · 可无限跳转）
   =========================================================== */
(function () {
  "use strict";

  var C = window.Core;
  var DB = window.DB;

  var cv, ctx, W = 0, H = 0;
  var nodes = [], links = [];
  var cam = { x: 0, y: 0, z: 1 };
  var hover = null, dragging = false, dragMoved = false;
  var last = { x: 0, y: 0 };
  var rootId = null, trail = [];
  var alpha = 0;
  var clickTimer = null, lastHitId = null;   /* 单击延时，给双击让路 */
  var tipEl, trailEl;

  /* full = 全图（进来就是这张），focus = 以某点为圆心展开 */
  var mode = "full";
  var autoFit = false;        /* 全图刚铺开时自动缩放取景，用户一动就交还控制权 */
  var NMAP = {};              /* id → node，物理与绘制每帧都要查，别每次遍历 */
  var needDraw = true;        /* 图静下来就不重绘，别拿 60fps 空转烧 CPU */
  var lastW = 0, lastH = 0;

  var COLOR = {
    works: "#C9342B", people: "#245C8C", themes: "#E0A92E",
    stories: "#1A1A1A", workshops: "#7A8B5E", places: "#7A8B5E", timeline: "#8C8A83"
  };
  var RAD = { works: 23, people: 19, themes: 16, stories: 14, workshops: 16, places: 16, timeline: 12 };

  /* 两种模式的物理参数：全图节点多、要挤，圆心视图要松 */
  var PHYS = {
    full:  { center: 0.002, repel: 40, repelK: 0.12, rest: 52, springK: 0.0035, decay: 0.988 },
    focus: { center: 0.09,  repel: 56, repelK: 0.075, rest: 88, springK: 0.009, decay: 0.991 }
  };

  /* 连线上的字：把关系类型翻译成人话 */
  var EDGE_TEXT = {
    design: "设计", made: "制作", about: "相关",
    story: "故事", peer: "同事", teach: "任教",
    at: "位于", when: "发生于"
  };

  function typeOf(id) { var f = C.find(id); return f ? f.k : "works"; }
  function labelOf(id) {
    var f = C.find(id); if (!f) return id;
    return f.o.name || f.o.title || id;
  }
  function subOf(id) {
    var f = C.find(id); if (!f) return "";
    var o = f.o;
    if (f.k === "works") return o.cat || "";
    if (f.k === "people") return o.role || "";
    if (f.k === "themes") return o.cat || "";
    if (f.k === "stories") return o.type || "";
    if (f.k === "workshops") return "工坊";
    return o.type || "";
  }

  function indexNodes() {
    NMAP = {};
    for (var i = 0; i < nodes.length; i++) NMAP[nodes[i].id] = nodes[i];
  }

  /* ---------- 全图：一进来就是整张知识图谱 ----------
     节点 = 所有有关系的实体（作品 / 人物 / 工坊 / 主题 / 故事 / 地点 / 时间线事件），
     连线 = 全部关系。先按黄金角螺旋铺成圆盘，再跑一轮力导向，
     同类的东西会自己聚成一团，跨类的桥接会拉出长线。 */
  function fullGraph() {
    mode = "full";
    rootId = null;

    var all = [];
    var kindOf = {};
    C.EDGES.forEach(function (e) {
      if (!kindOf[e.a]) kindOf[e.a] = typeOf(e.a);
      if (!kindOf[e.b]) kindOf[e.b] = typeOf(e.b);
    });
    ["works", "people", "workshops", "themes", "stories", "places", "timeline"].forEach(function (k) {
      DB[k].forEach(function (o) { if (kindOf[o.id]) all.push({ id: o.id, k: kindOf[o.id] }); });
    });

    var N = all.length || 1;
    var ga = Math.PI * (3 - Math.sqrt(5));     /* 黄金角，铺得均匀 */
    var R = 30 * Math.sqrt(N);

    nodes = all.map(function (o, i) {
      var rr = R * Math.sqrt((i + 0.6) / N);
      var a = i * ga;
      var base = RAD[o.k] || 16;
      return {
        id: o.id, k: o.k, d: 0, dim: false,
        x: Math.cos(a) * rr, y: Math.sin(a) * rr,
        tx: 0, ty: 0, vx: 0, vy: 0,
        r: base * 0.40,
        c: COLOR[o.k] || "#666",
        label: labelOf(o.id),
        sub: subOf(o.id),
        deg: (C.ADJ[o.id] || []).length
      };
    });
    indexNodes();

    links = C.EDGES.slice();
    trail = [];

    /* 先静跑一段，进来就是基本落定的图，不用盯着它抖 */
    alpha = 1;
    for (var it = 0; it < 220; it++) tick();
    alpha = 0.3;

    cam.x = 0; cam.y = 0;
    autoFit = true;
    fitCam();
    renderTrail();
  }

  /* 左上角说明面板占住一块，图整体往右让一点，视觉上才落在空处正中。
     全图取景与圆心视图共用同一个偏移，点节点时画面不会横向跳一下 */
  function freeCx() {
    var pb = document.querySelector(".graph-ui");
    return pb ? (pb.offsetLeft + pb.offsetWidth) / 2 : 0;
  }

  /* 按节点包络自动取景。用 88 分位而不是最大值：
     几个飘远的孤点不该把整张图压小 */
  function fitCam() {
    if (!nodes.length || !cv) return;
    if (cv.clientWidth) W = cv.clientWidth;
    if (cv.clientHeight) H = cv.clientHeight;
    if (!W || !H) return;
    var ds = [];
    /* 圆心视图只按「实色节点」取景：压暗的二级邻居是上下文，
       让它们自然溢出画面，主体才不会被挤小 */
    var pool = nodes;
    if (mode === "focus") {
      var bright = nodes.filter(function (n) { return !n.dim; });
      if (bright.length >= 3) pool = bright;
    }
    for (var i = 0; i < pool.length; i++) {
      ds.push(Math.hypot(pool[i].x, pool[i].y) + pool[i].r);
    }
    ds.sort(function (a, b) { return a - b; });
    var R = ds[Math.floor(ds.length * 0.88)] || ds[ds.length - 1] || 1;
    /* 圆心钉在画布正中，上下各只有 H/2 可用，缩放上限得按这个卡，
       否则最外圈节点会被裁到屏幕外 */
    var split = cv.closest('#view-graph').classList.contains('side-agent-open');
    var offset = freeCx();
    if (split) offset = Math.min(offset, W * 0.20);
    var lim = mode === "focus"
      ? Math.min(W * 0.42, H * 0.46)
      : Math.min(W, H) * 0.50;
    if (split) lim = Math.min(lim, W / 2 - offset - W * 0.04);
    var z = lim / R;
    cam.z = mode === "focus"
      ? Math.max(split ? 0.14 : 0.55, Math.min(1.9, z))
      : Math.max(0.16, Math.min(1.15, z));
    cam.x = offset;
    cam.y = 0;
  }

  /* 两节点之间的直接关系类型 */
  function edgeKind(a, b) {
    var list = C.EDGES;
    for (var i = 0; i < list.length; i++) {
      var e = list[i];
      if ((e.a === a && e.b === b) || (e.a === b && e.b === a)) return e.kind;
    }
    return null;
  }

  /* ---------- 展开 ---------- */
  function expand(root) {
    var f = C.find(root);
    if (!f) return;
    rootId = root;
    mode = "focus";
    autoFit = false;

    var order = [], seen = {}, parent = {};
    seen[root] = 1;
    order.push({ id: root, d: 0 });

    var n1 = (C.ADJ[root] || []).slice(0, 15);
    n1.forEach(function (e) {
      if (seen[e.id]) return;
      seen[e.id] = 1; parent[e.id] = root;
      order.push({ id: e.id, d: 1 });
    });

    var n2 = [];
    n1.forEach(function (e) {
      (C.ADJ[e.id] || []).forEach(function (e2) {
        if (!seen[e2.id]) n2.push({ id: e2.id, p: e.id });
      });
    });
    var used = {};
    for (var i = 0; i < n2.length && order.length < 23; i++) {
      var x = n2[i];
      if (used[x.id] || seen[x.id]) continue;
      used[x.id] = 1; seen[x.id] = 1; parent[x.id] = x.p;
      order.push({ id: x.id, d: 2 });
    }

    // 径向布局
    var d1 = order.filter(function (o) { return o.d === 1; });
    var d2 = order.filter(function (o) { return o.d === 2; });
    var pos = {};
    pos[root] = { x: 0, y: 0 };
    d1.forEach(function (o, i) {
      var a = Math.PI * 2 * i / Math.max(d1.length, 1) - Math.PI / 2;
      pos[o.id] = { x: Math.cos(a) * 196, y: Math.sin(a) * 196 };
    });
    var cnt = {};
    d2.forEach(function (o) {
      var p = pos[parent[o.id]] || { x: 0, y: 0 };
      var base = Math.atan2(p.y, p.x);
      cnt[parent[o.id]] = (cnt[parent[o.id]] || 0) + 1;
      var off = (cnt[parent[o.id]] - 1) * 0.34 - 0.17;
      var a = base + off;
      pos[o.id] = { x: p.x + Math.cos(a) * 138, y: p.y + Math.sin(a) * 138 };
    });

    nodes = order.map(function (o) {
      var k = typeOf(o.id);
      var p = pos[o.id] || { x: 0, y: 0 };
      return {
        id: o.id, k: k, d: o.d,
        dim: o.d === 2,                    // 二级邻居默认压暗，让直接关联更突出
        x: p.x * 0.3, y: p.y * 0.3,        // 从中心弹出
        tx: p.x, ty: p.y,
        vx: 0, vy: 0,
        r: RAD[k] || 16,
        c: COLOR[k] || "#666",
        label: labelOf(o.id),
        sub: subOf(o.id)
      };
    });

    var set = {};
    nodes.forEach(function (n) { set[n.id] = 1; });
    links = C.EDGES.filter(function (e) { return set[e.a] && set[e.b]; });
    indexNodes();

    // trail
    if (trail[trail.length - 1] !== root) {
      trail.push(root);
      if (trail.length > 7) trail.shift();
    }
    renderTrail();
    /* 同样先静跑落定，再按这批节点的包络取景：点进去就填满画面 */
    alpha = 1;
    for (var s = 0; s < 110; s++) tick();
    alpha = 0.35;
    autoFit = false;
    fitCam();
  }

  /* ---------- 物理 ---------- */
  function tick() {
    if (alpha <= 0.001) return;
    var i, j, a, b, dx, dy, d, f;
    var P = PHYS[mode] || PHYS.focus;

    // 向目标位置收敛（圆心视图是径向骨架，全图是往中心轻轻收）
    for (i = 0; i < nodes.length; i++) {
      var n = nodes[i];
      n.vx += (n.tx - n.x) * P.center;
      n.vy += (n.ty - n.y) * P.center;
    }
    // 斥力
    for (i = 0; i < nodes.length; i++) {
      for (j = i + 1; j < nodes.length; j++) {
        a = nodes[i]; b = nodes[j];
        dx = b.x - a.x; dy = b.y - a.y;
        d = Math.hypot(dx, dy) || 0.01;
        var min = (a.r + b.r) + P.repel;
        if (d < min * 2.3) {
          f = (min * 2.3 - d) / d * P.repelK;
          a.vx -= dx * f; a.vy -= dy * f;
          b.vx += dx * f; b.vy += dy * f;
        }
      }
    }
    // 弹簧
    for (i = 0; i < links.length; i++) {
      var e = links[i];
      a = byId(e.a); b = byId(e.b);
      if (!a || !b) continue;
      dx = b.x - a.x; dy = b.y - a.y;
      d = Math.hypot(dx, dy) || 0.01;
      var rest = (a.r + b.r) + P.rest;
      f = (d - rest) / d * P.springK;
      a.vx += dx * f; a.vy += dy * f;
      b.vx -= dx * f; b.vy -= dy * f;
    }

    var cx0 = 0, cy0 = 0;
    for (i = 0; i < nodes.length; i++) {
      var m = nodes[i];
      m.vx *= 0.82; m.vy *= 0.82;
      m.x += m.vx * alpha;
      m.y += m.vy * alpha;
      cx0 += m.x; cy0 += m.y;
    }
    if (nodes.length) {
      if (mode === "focus" && NMAP[rootId]) {
        /* 圆心视图以根节点为锚：按质心归零会让圆心慢慢漂到一边 */
        var rt = NMAP[rootId], ox = rt.x, oy = rt.y;
        for (i = 0; i < nodes.length; i++) { nodes[i].x -= ox; nodes[i].y -= oy; }
      } else {
        cx0 /= nodes.length; cy0 /= nodes.length;
        for (i = 0; i < nodes.length; i++) { nodes[i].x -= cx0; nodes[i].y -= cy0; }
      }
    }
    alpha *= P.decay;
  }
  function byId(id) {
    if (NMAP[id]) return NMAP[id];
    for (var i = 0; i < nodes.length; i++) if (nodes[i].id === id) return nodes[i];
    return null;
  }

  /* ---------- 绘制 ---------- */
  function draw() {
    if (!ctx) return;
    var dpr = window.devicePixelRatio || 1;
    W = cv.clientWidth; H = cv.clientHeight;
    if (cv.width !== W * dpr || cv.height !== H * dpr) {
      cv.width = W * dpr; cv.height = H * dpr;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);

    /* 背景点阵交给 body 那层 CSS 网格，画布里不再逐点 fillRect */

    /* 全图刚铺开时自动取景；用户一缩放/拖动就交还控制权 */
    if (autoFit && mode === "full") {
      if (alpha > 0.02) fitCam();
      else autoFit = false;
    }

    ctx.save();
    ctx.translate(W / 2 + cam.x, H / 2 + cam.y);
    ctx.scale(cam.z, cam.z);

    /* 焦点：悬停优先，否则以圆心为准 */
    var focusId = hover ? hover.id : rootId;
    var nb = {};
    if (focusId) (C.ADJ[focusId] || []).forEach(function (e) { nb[e.id] = 1; });

    function alphaOf(n) {
      if (hover) return (n.id === hover.id || nb[n.id]) ? 1 : 0.18;
      if (rootId) return n.dim ? 0.4 : 1;
      return 1;
    }

    // 连线：几百条关系合成一条路径，一次 stroke 画完
    var baseLinkAlpha = mode === "full" ? 0.07 : 0.11;
    var hotLinks = [], midLinks = [], hasBase = false;
    ctx.beginPath();
    for (var i = 0; i < links.length; i++) {
      var e = links[i];
      var a = byId(e.a), b = byId(e.b);
      if (!a || !b) continue;
      if (hover && (hover.id === e.a || hover.id === e.b)) { hotLinks.push(e); continue; }
      if (rootId && (rootId === e.a || rootId === e.b)) { midLinks.push(e); continue; }
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      hasBase = true;
    }
    ctx.strokeStyle = "#1A1A1A";
    ctx.lineWidth = 1;
    if (hasBase) {
      ctx.globalAlpha = hover ? 0.05 : baseLinkAlpha;
      ctx.stroke();
    }
    if (midLinks.length) {
      ctx.beginPath();
      for (i = 0; i < midLinks.length; i++) {
        var m1 = byId(midLinks[i].a), m2 = byId(midLinks[i].b);
        if (!m1 || !m2) continue;
        ctx.moveTo(m1.x, m1.y); ctx.lineTo(m2.x, m2.y);
      }
      ctx.strokeStyle = "#8E4B3C";
      ctx.lineWidth = 1.2;
      ctx.globalAlpha = hover ? 0.16 : 0.34;
      ctx.stroke();
    }
    if (hotLinks.length) {
      ctx.strokeStyle = "#8E4B3C";
      ctx.lineWidth = 1.8;
      ctx.globalAlpha = 1;
      ctx.beginPath();
      for (i = 0; i < hotLinks.length; i++) {
        var h1 = byId(hotLinks[i].a), h2 = byId(hotLinks[i].b);
        if (!h1 || !h2) continue;
        ctx.moveTo(h1.x, h1.y); ctx.lineTo(h2.x, h2.y);
      }
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // 节点
    for (i = 0; i < nodes.length; i++) {
      var n = nodes[i];
      var hov = hover && hover.id === n.id;
      var isRoot = n.id === rootId;
      var r = n.r * (hov ? 1.12 : 1);

      ctx.globalAlpha = alphaOf(n);

      // 阴影
      ctx.beginPath();
      ctx.arc(n.x + 2, n.y + 3, r, 0, 7);
      ctx.fillStyle = "rgba(26,26,26,.10)";
      ctx.fill();

      ctx.beginPath();
      ctx.arc(n.x, n.y, r, 0, 7);
      ctx.fillStyle = n.c;
      ctx.fill();

      if (isRoot) {
        ctx.beginPath();
        ctx.arc(n.x, n.y, r + 6, 0, 7);
        ctx.strokeStyle = "#1A1A1A";
        ctx.lineWidth = 2;
        ctx.stroke();
      }
      // 悬停时给直接关联的邻居加一圈细环
      if (hover && nb[n.id]) {
        ctx.beginPath();
        ctx.arc(n.x, n.y, r + 4, 0, 7);
        ctx.strokeStyle = "rgba(142,75,60,.75)";
        ctx.lineWidth = 1.4;
        ctx.stroke();
      }
      if (hov) {
        ctx.beginPath();
        ctx.arc(n.x, n.y, r + 4, 0, 7);
        ctx.strokeStyle = "rgba(26,26,26,.5)";
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }

      // 节点内文字：编号。全图缩得小的时候编号看不清，干脆不画，留点干净
      var showCode = mode === "focus" || hov || (cam.z > 0.85);
      if (showCode) {
        ctx.fillStyle = (n.k === "themes") ? "#1A1A1A" : "#F7F5EF";
        ctx.font = "600 " + Math.max(9, r * 0.44) + "px Futura, 'Century Gothic', Arial";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(n.id, n.x, n.y + 0.5);
      }

    }
    ctx.globalAlpha = 1;

    /* 标签（带避让）
       全图 200 多个节点，全标会糊成一片：平时只标连接最多的那几十个，
       悬停时只留焦点和它的直接邻居。字号按缩放反算，屏幕上始终 11px。 */
    var showLabel = {};
    if (hover) {
      showLabel[hover.id] = 1;
      Object.keys(nb).forEach(function (id) { showLabel[id] = 1; });
    } else if (mode === "full") {
      /* 全图：按连接数挑，但同屏只留彼此隔开的那些，免得挤成一坨字 */
      var cand = nodes.slice().sort(function (a, b) { return (b.deg || 0) - (a.deg || 0); });
      var picked = [];
      for (var ci = 0; ci < cand.length && picked.length < 26; ci++) {
        var cn = cand[ci];
        if ((cn.deg || 0) < 3) break;
        var far = true;
        for (var pj = 0; pj < picked.length; pj++) {
          if (Math.hypot(cn.x - picked[pj].x, cn.y - picked[pj].y) * cam.z < 62) { far = false; break; }
        }
        if (far) picked.push(cn);
      }
      picked.forEach(function (n) { showLabel[n.id] = 1; });
    } else {
      nodes.forEach(function (n) { showLabel[n.id] = 1; });
    }

    var kz = 1 / cam.z;                     /* 屏幕像素 → 世界坐标 */
    var lh = 13 * kz, gapY = 6 * kz;
    var placed = [];
    var order = nodes.slice().sort(function (a, b) { return a.y - b.y; });
    ctx.font = "500 " + (11 * kz) + "px 'PingFang SC','Microsoft YaHei',sans-serif";
    ctx.textBaseline = "top";
    for (i = 0; i < order.length; i++) {
      var n2 = order[i];
      if (!showLabel[n2.id]) continue;
      var lb = n2.label.length > 11 ? n2.label.slice(0, 10) + "…" : n2.label;
      var tw = ctx.measureText(lb).width;
      var tx = n2.x - tw / 2, ty = n2.y + n2.r + gapY;
      for (var pass = 0; pass < 6; pass++) {
        var hitBox = false;
        for (var pk = 0; pk < placed.length; pk++) {
          var pbox = placed[pk];
          if (tx < pbox.x1 && tx + tw > pbox.x0 && ty < pbox.y1 && ty + lh > pbox.y0) {
            hitBox = true; ty = pbox.y1 + 1.5 * kz; break;
          }
        }
        if (!hitBox) break;
      }
      placed.push({ x0: tx, y0: ty, x1: tx + tw, y1: ty + lh });
      ctx.globalAlpha = alphaOf(n2);
      ctx.lineWidth = 3.2 * kz;
      ctx.strokeStyle = "rgba(247,245,239,.94)";
      ctx.lineJoin = "round";
      ctx.strokeText(lb, tx, ty);
      ctx.fillStyle = (n2.id === rootId || (hover && n2.id === hover.id)) ? "#C9342B" : "#1A1A1A";
      ctx.fillText(lb, tx, ty);
      ctx.globalAlpha = 1;
    }

    // 悬停时把连线关系写在线的中点
    if (hover) {
      ctx.font = "500 " + (9.5 * kz) + "px 'PingFang SC','Microsoft YaHei',sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      for (i = 0; i < links.length; i++) {
        var e2 = links[i];
        if (e2.a !== hover.id && e2.b !== hover.id) continue;
        var na = byId(e2.a), nb2 = byId(e2.b);
        if (!na || !nb2) continue;
        var t = EDGE_TEXT[e2.kind] || e2.kind;
        var mx = (na.x + nb2.x) / 2, my = (na.y + nb2.y) / 2;
        var twd = ctx.measureText(t).width;
        ctx.fillStyle = "rgba(247,245,239,.95)";
        ctx.fillRect(mx - twd / 2 - 4 * kz, my - 7.5 * kz, twd + 8 * kz, 15 * kz);
        ctx.fillStyle = "#8E4B3C";
        ctx.fillText(t, mx, my + 0.5);
      }
    }

    ctx.restore();
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
  }

  /* ---------- 循环 ---------- */
  function loop() {
    if (document.getElementById("view-graph").classList.contains("on")) {
      if (cv.clientWidth !== lastW || cv.clientHeight !== lastH) {
        lastW = cv.clientWidth; lastH = cv.clientHeight;
        needDraw = true;
      }
      if (alpha > 0.001) { tick(); needDraw = true; }
      if (needDraw) { draw(); needDraw = false; }
    }
    requestAnimationFrame(loop);
  }

  /* ---------- 交互 ---------- */
  function toWorld(cx, cy) {
    return {
      x: (cx - W / 2 - cam.x) / cam.z,
      y: (cy - H / 2 - cam.y) / cam.z
    };
  }
  function pick(cx, cy) {
    var p = toWorld(cx, cy), best = null, bd = 1e9;
    for (var i = 0; i < nodes.length; i++) {
      var n = nodes[i];
      var d = Math.hypot(n.x - p.x, n.y - p.y);
      if (d < n.r + 8 && d < bd) { bd = d; best = n; }
    }
    return best;
  }

  function bind() {
    cv.addEventListener("mousedown", function (e) {
      dragging = true; dragMoved = false;
      autoFit = false;
      last.x = e.clientX; last.y = e.clientY;
      cv.style.cursor = "grabbing";
    });
    window.addEventListener("mousemove", function (e) {
      if (!dragging) return;
      var dx = e.clientX - last.x, dy = e.clientY - last.y;
      if (Math.abs(dx) + Math.abs(dy) > 3) dragMoved = true;
      cam.x += dx; cam.y += dy;
      needDraw = true;
      last.x = e.clientX; last.y = e.clientY;
    });
    window.addEventListener("mouseup", function () {
      dragging = false;
      cv.style.cursor = "grab";
    });

    cv.addEventListener("mousemove", function (e) {
      if (dragging) return;
      var r = cv.getBoundingClientRect();
      var n = pick(e.clientX - r.left, e.clientY - r.top);
      if (n !== hover) needDraw = true;
      hover = n;
      cv.style.cursor = n ? "pointer" : "grab";
      if (n) {
        tipEl.classList.add("on");
        tipEl.style.left = (e.clientX - r.left + 16) + "px";
        tipEl.style.top = (e.clientY - r.top + 14) + "px";
        var relLine = "";
        if (rootId && n.id !== rootId) {
          var rk = edgeKind(n.id, rootId);
          if (rk) relLine = "<br><span class='tip-rel'>与「" + C.esc(labelOf(rootId)) +
            "」：" + C.esc(EDGE_TEXT[rk] || rk) + "</span>";
        } else if (n.id === rootId) {
          relLine = "<br><span class='tip-rel'>当前圆心</span>";
        }
        tipEl.innerHTML = "<b>" + C.esc(n.label) + "</b><br><span style='opacity:.7'>" +
          C.esc(C.KINDLABEL[n.k]) + (n.sub ? " · " + C.esc(n.sub) : "") + "</span>" + relLine;
      } else tipEl.classList.remove("on");
    });

    cv.addEventListener("mouseleave", function () {
      if (hover) needDraw = true;
      hover = null; tipEl.classList.remove("on");
    });

    /* 单击延时 200ms 再换圆心：双击时节点位置不变，pick 才能命中同一个点 */
    cv.addEventListener("click", function (e) {
      if (dragMoved) return;
      var r = cv.getBoundingClientRect();
      var n = pick(e.clientX - r.left, e.clientY - r.top);
      if (!n) return;
      lastHitId = n.id;
      var id = n.id, k = n.k;
      clearTimeout(clickTimer);
      clickTimer = setTimeout(function () {
        clickTimer = null;
        expand(id);
        if (window.Agent) window.Agent.setContext(k === "works" ? id : null);
      }, 200);
    });

    cv.addEventListener("dblclick", function (e) {
      clearTimeout(clickTimer);
      clickTimer = null;
      var r = cv.getBoundingClientRect();
      var n = pick(e.clientX - r.left, e.clientY - r.top);
      var id = (n && n.id) || lastHitId;
      if (!id) return;
      if (window.InfoPanel) window.InfoPanel.open(id);
      else if (window.Agent) { window.Agent.open(); window.Agent.sayAbout(id); }
    });

    cv.addEventListener("wheel", function (e) {
      e.preventDefault();
      autoFit = false;
      var r = cv.getBoundingClientRect();
      var mx = e.clientX - r.left, my = e.clientY - r.top;
      var before = toWorld(mx, my);
      cam.z = Math.max(0.14, Math.min(2.6, cam.z * (e.deltaY > 0 ? 0.9 : 1.1)));
      var after = toWorld(mx, my);
      cam.x += (after.x - before.x) * cam.z;
      cam.y += (after.y - before.y) * cam.z;
      needDraw = true;
    }, { passive: false });
  }

  function renderTrail() {
    trailEl.innerHTML = "";

    /* 全图状态：不放路径，只报一句体量，顺便告诉人怎么用 */
    if (!rootId) {
      var hint = C.el("div", "t-hint",
        "全 图 · " + nodes.length + " 个节点 / " + links.length + " 条关系 · 单击任意节点收拢成它的关系网");
      trailEl.appendChild(hint);
      return;
    }

    var back = C.el("div", "t-item t-back", "← 上一级");
    back.onclick = function () {
      if (trail.length > 1) {
        trail.pop();
        expand(trail[trail.length - 1]);
      } else {
        fullGraph();          /* 已经是第一层，退回全图 */
      }
    };
    trailEl.appendChild(back);

    trail.forEach(function (id, i) {
      if (i > 0) trailEl.appendChild(C.el("span", "t-sep", "→"));
      var n = C.el("div", "t-item" + (i === trail.length - 1 ? " cur" : ""), C.esc(labelOf(id)));
      n.onclick = function () {
        trail = trail.slice(0, i + 1);
        expand(id);
      };
      trailEl.appendChild(n);
    });
    var reset = C.el("div", "t-item t-reset", "⌂ 全 图");
    reset.onclick = function () { fullGraph(); };
    trailEl.appendChild(reset);
  }

  /* ---------- 对外 ---------- */
  window.Graph = {
    init: function () {
      if (cv) return;
      cv = document.getElementById("graphCanvas");
      ctx = cv.getContext("2d");
      tipEl = document.getElementById("graphTip");
      trailEl = document.getElementById("graphTrail");
      var gb = document.getElementById("guBack");
      if (gb) gb.onclick = function () { C.go("#/home"); };
      bind();
      loop();
    },
    reframe: function () {
      if (!cv) return;
      tipEl.classList.remove("on");
      fitCam();
      needDraw = true;
    },
    enter: function (id) {
      if (!cv) this.init();
      if (id) { expand(id); return; }
      fullGraph();               /* 不给入口选择：进来就是整张图 */
    },
    start: function () {
      if (!cv) this.init();
      fullGraph();
    }
  };
})();
