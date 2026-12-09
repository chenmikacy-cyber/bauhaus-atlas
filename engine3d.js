/* ===========================================================
   engine3d.js — 零依赖 mini 3D 引擎
   · 顶点/面构建器（Geo）
   · 12 类包豪斯器物的参数化几何（Shapes）
   · Canvas2D 渲染器（旋转/透视/双面光照/画家算法）
   单位：厘米。y 轴向上，x 向右，z 朝观察者。
   =========================================================== */
(function () {
  "use strict";

  /* ---------- 颜色工具 ---------- */
  function hex(c) {
    if (Array.isArray(c)) return c;
    var s = c.replace("#", "");
    return [parseInt(s.substr(0, 2), 16), parseInt(s.substr(2, 2), 16), parseInt(s.substr(4, 2), 16)];
  }
  function shade(rgb, k) {
    return "rgb(" + Math.min(255, rgb[0] * k | 0) + "," + Math.min(255, rgb[1] * k | 0) + "," + Math.min(255, rgb[2] * k | 0) + ")";
  }

  /* ---------- 几何构建器 ---------- */
  function Geo() { this.v = []; this.f = []; }

  Geo.prototype.vert = function (x, y, z) { this.v.push([x, y, z]); return this.v.length - 1; };
  Geo.prototype.face = function (idx, c, pri) { this.f.push({ i: idx, c: hex(c), pri: pri || 0 }); };

  // 四点面（自动保证顺序）
  Geo.prototype.quad = function (a, b, c, d, col) {
    var i = this.vert(a[0], a[1], a[2]);
    var j = this.vert(b[0], b[1], b[2]);
    var k = this.vert(c[0], c[1], c[2]);
    var l = this.vert(d[0], d[1], d[2]);
    this.face([i, j, k, l], col);
  };

  // 长方体：中心 (cx,cy,cz)，尺寸 (w,h,d)
  Geo.prototype.box = function (cx, cy, cz, w, h, d, col) {
    var x0 = cx - w / 2, x1 = cx + w / 2;
    var y0 = cy - h / 2, y1 = cy + h / 2;
    var z0 = cz - d / 2, z1 = cz + d / 2;
    var p = [
      [x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1],
      [x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]
    ];
    var idx = p.map(function (q) { return this.vert(q[0], q[1], q[2]); }, this);
    var F = [[0, 1, 2, 3], [7, 6, 5, 4], [0, 4, 5, 1], [1, 5, 6, 2], [2, 6, 7, 3], [3, 7, 4, 0]];
    var self = this;
    F.forEach(function (f) { self.face(f.map(function (n) { return idx[n]; }), col); });
  };

  // 方截面杆：从 p1 到 p2，截面边长 t
  Geo.prototype.beam = function (p1, p2, t, col) {
    var ax = [p2[0] - p1[0], p2[1] - p1[1], p2[2] - p1[2]];
    var len = Math.hypot(ax[0], ax[1], ax[2]) || 1;
    var u = [ax[0] / len, ax[1] / len, ax[2] / len];
    // 任取一个不平行向量做正交基
    var ref = Math.abs(u[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
    var r = [u[1] * ref[2] - u[2] * ref[1], u[2] * ref[0] - u[0] * ref[2], u[0] * ref[1] - u[1] * ref[0]];
    var rl = Math.hypot(r[0], r[1], r[2]) || 1;
    r = [r[0] / rl, r[1] / rl, r[2] / rl];
    var s = [u[1] * r[2] - u[2] * r[1], u[2] * r[0] - u[0] * r[2], u[0] * r[1] - u[1] * r[0]];
    var h = t / 2;
    function off(p, a, b) {
      return [p[0] + r[0] * a * h + s[0] * b * h,
              p[1] + r[1] * a * h + s[1] * b * h,
              p[2] + r[2] * a * h + s[2] * b * h];
    }
    var c1 = [off(p1, -1, -1), off(p1, 1, -1), off(p1, 1, 1), off(p1, -1, 1)];
    var c2 = [off(p2, -1, -1), off(p2, 1, -1), off(p2, 1, 1), off(p2, -1, 1)];
    var a1 = c1.map(function (q) { return this.vert(q[0], q[1], q[2]); }, this);
    var a2 = c2.map(function (q) { return this.vert(q[0], q[1], q[2]); }, this);
    var self = this;
    this.face(a1.slice().reverse(), col);
    this.face(a2, col);
    for (var i = 0; i < 4; i++) {
      var j = (i + 1) % 4;
      self.face([a1[i], a1[j], a2[j], a2[i]], col);
    }
  };

  // 沿折线的管（钢管家具用）
  Geo.prototype.tube = function (pts, t, col) {
    for (var i = 0; i < pts.length - 1; i++) this.beam(pts[i], pts[i + 1], t, col);
  };

  // 圆环/圆柱（axis: 'y' | 'x' | 'z'），cap 是否封口
  Geo.prototype.cyl = function (cx, cy, cz, r, h, col, axis, seg, cap) {
    axis = axis || "y"; seg = seg || 20; cap = cap !== false;
    var top = [], bot = [], i, a, pt;
    for (i = 0; i < seg; i++) {
      a = Math.PI * 2 * i / seg;
      var c = Math.cos(a) * r, s = Math.sin(a) * r;
      if (axis === "y") { pt = [c, 0, s]; }
      else if (axis === "x") { pt = [0, c, s]; }
      else { pt = [c, s, 0]; }
      bot.push([cx + pt[0], cy - h / 2 + pt[1], cz + pt[2]]);
      top.push([cx + pt[0], cy + h / 2 + pt[1], cz + pt[2]]);
    }
    var self = this;
    var bi = bot.map(function (q) { return self.vert(q[0], q[1], q[2]); });
    var ti = top.map(function (q) { return self.vert(q[0], q[1], q[2]); });
    for (i = 0; i < seg; i++) {
      var j = (i + 1) % seg;
      self.face([bi[i], bi[j], ti[j], ti[i]], col);
    }
    if (cap) {
      self.face(bi.slice().reverse(), col);
      self.face(ti, col);
    }
  };

  // 圆盘（薄片）
  Geo.prototype.disc = function (cx, cy, cz, r, thick, col, axis, seg) {
    this.cyl(cx, cy, cz, r, thick, col, axis || "y", seg || 24, true);
  };

  // 半球壳（灯罩）
  Geo.prototype.dome = function (cx, cy, cz, r, col, dir, seg) {
    dir = dir === undefined ? -1 : dir; // -1: 开口朝下
    seg = seg || 20;
    var rings = 6, self = this, grid = [], i, j;
    for (j = 0; j <= rings; j++) {
      var phi = Math.PI / 2 * j / rings; // 0..90°
      var rr = Math.cos(phi) * r, yy = Math.sin(phi) * r * dir;
      var row = [];
      for (i = 0; i < seg; i++) {
        var a = Math.PI * 2 * i / seg;
        row.push(self.vert(cx + Math.cos(a) * rr, cy + yy, cz + Math.sin(a) * rr));
      }
      grid.push(row);
    }
    for (j = 0; j < rings; j++) {
      for (i = 0; i < seg; i++) {
        var k = (i + 1) % seg;
        self.face([grid[j][i], grid[j][k], grid[j + 1][k], grid[j + 1][i]], col);
      }
    }
  };

  /* ---------- 调色板 ---------- */
  var C = {
    steel: "#B9BDC1", steelD: "#8A9095",
    black: "#26262A", wood: "#A9784B", woodD: "#7E5636",
    canvas: "#D9D3C4", leather: "#2F3238", leatherW: "#E3DED3",
    white: "#EFEDE6", glass: "#BFD6DC",
    red: "#C9342B", yellow: "#E0A92E", blue: "#245C8C",
    brass: "#C9A24A", ceramic: "#E4DCCA"
  };

  /* ===========================================================
     几何库：每类器物一个函数，参数控制尺寸/变体
     =========================================================== */
  var Shapes = {};

  /* --- 瓦西里椅 B3 (F001) --- */
  Shapes.wassily = function (o) {
    var g = new Geo(), W = 39, H = 72, D = 32, t = 1.7;
    var seatY = 44, armY = 56;
    [-W, W].forEach(function (x) {
      // 侧框：前脚 → 座前 → 座后 → 靠背顶
      g.tube([[x, 0, D], [x, seatY, D], [x, seatY, -D], [x, H, -D + 8]], t, C.steel);
      // 底杆
      g.tube([[x, 0, D], [x, 0, -D]], t, C.steel);
      // 扶手管
      g.tube([[x, armY, D - 6], [x, armY, -D + 2]], t * 0.8, C.steel);
      g.tube([[x, armY, D - 6], [x, seatY, D]], t * 0.7, C.steel);
    });
    // 横向连接管
    g.tube([[-W, seatY, D], [W, seatY, D]], t * 0.85, C.steel);
    g.tube([[-W, H, -D + 8], [W, H, -D + 8]], t * 0.85, C.steel);
    g.tube([[-W, armY, -D + 2], [W, armY, -D + 2]], t * 0.85, C.steel);
    // 帆布：座面 / 靠背 / 两侧扶手
    g.quad([-W, seatY, D], [W, seatY, D], [W, seatY, -D], [-W, seatY, -D], C.canvas);
    g.quad([-W, seatY, -D], [W, seatY, -D], [W, H, -D + 8], [-W, H, -D + 8], C.canvas);
    [-W, W].forEach(function (x) {
      g.quad([x, armY, D - 6], [x, armY, -D + 2], [x, seatY, -D], [x, seatY, D], C.canvas);
    });
    return g;
  };

  /* --- 巴塞罗那椅 (F002) --- */
  Shapes.barcelona = function (o) {
    var g = new Geo(), W = 37, D = 38;
    [-W, W].forEach(function (x) {
      // 交叉的扁钢带
      g.beam([x, 2, D], [x, 44, -D + 8], 1.6, C.steel);
      g.beam([x, 2, -D], [x, 44, D - 8], 1.6, C.steel);
      g.beam([x, 0, D], [x, 0, -D], 1.4, C.steel);
    });
    g.tube([[-W, 0, D], [W, 0, D]], 1.2, C.steel);
    g.tube([[-W, 0, -D], [W, 0, -D]], 1.2, C.steel);
    // 座垫
    g.box(0, 47, 2, W * 1.82, 11, D * 1.68, C.leatherW);
    // 靠垫：三条横向软垫，微后倾
    for (var i = 0; i < 3; i++) {
      g.box(0, 51 + i * 12.6, -D + 8 + i * 1.2, W * 1.76, 12.4, 10, C.leatherW);
    }
    return g;
  };

  /* --- 悬臂椅 B33 / MR (F006, F011, F017) --- */
  Shapes.cantilever = function (o) {
    var g = new Geo(), W = 22, D = 28, H = 46, t = 1.6;
    var seatY = 45, backH = 78;
    [-W, W].forEach(function (x) {
      // 一根连续钢管：地面 → 前弯 → 座前 → 座后 → 靠背顶
      g.tube([
        [x, 0, -D], [x, 0, D - 4], [x, 4, D], [x, seatY, D - 4],
        [x, seatY, -D + 4], [x, backH, -D + 6]
      ], t, C.steel);
    });
    // 座框横管
    g.tube([[-W, seatY, D - 4], [W, seatY, D - 4]], t * 0.8, C.steel);
    g.tube([[-W, seatY, -D + 4], [W, seatY, -D + 4]], t * 0.8, C.steel);
    g.tube([[-W, backH, -D + 6], [W, backH, -D + 6]], t * 0.8, C.steel);
    // 座面与靠背（布/皮）
    g.quad([-W, seatY, D - 4], [W, seatY, D - 4], [W, seatY, -D + 4], [-W, seatY, -D + 4], C.canvas);
    g.quad([-W, seatY + 2, -D + 4], [W, seatY + 2, -D + 4], [W, backH, -D + 6], [-W, backH, -D + 6], C.canvas);
    return g;
  };

  /* --- 塞斯卡椅 B32 / B64 (F005)：钢管悬臂框 + 藤编座背 ---
     塞斯卡是悬臂椅，不是四条腿的木椅；之前被 /椅/ 规则抓去画成木椅，形态完全错。
     钢管走向与 MR10 同源，区别在座面/靠背是绷紧的藤编，且没有扶手。 */
  Shapes.cesca = function () {
    var g = new Geo(), W = 22.5, D = 27, seatY = 45, backH = 80, t = 1.5;
    var cane = "#F0E2BE", caneS = "#D6C096";
    [-W, W].forEach(function (x) {
      g.tube([
        [x, 0, -D], [x, 0, D - 3], [x, 3, D], [x, seatY, D - 3],
        [x, seatY, -D + 3], [x, backH, -D + 5]
      ], t, C.steel);
    });
    /* 座框与背框横管 */
    g.tube([[-W, seatY, D - 3], [W, seatY, D - 3]], t * 0.75, C.steel);
    g.tube([[-W, seatY, -D + 3], [W, seatY, -D + 3]], t * 0.75, C.steel);
    g.tube([[-W, backH, -D + 5], [W, backH, -D + 5]], t * 0.75, C.steel);
    /* 藤编座面 */
    g.quad([-W + 1.6, seatY - 1.1, D - 4.6], [W - 1.6, seatY - 1.1, D - 4.6],
           [W - 1.6, seatY - 1.1, -D + 4.6], [-W + 1.6, seatY - 1.1, -D + 4.6], cane);
    /* 藤编靠背（略后仰，与两侧立管同斜率）。顶点顺序按“正面朝 +z”给，
       反了的话 canvas 渲染器会按背面算光照，靠背就变成一块暗褐色 */
    g.quad([-W + 1.6, backH - 1, -D + 4.9], [W - 1.6, backH - 1, -D + 4.9],
           [W - 1.6, seatY + 2, -D + 3.6], [-W + 1.6, seatY + 2, -D + 3.6], cane);
    /* 藤编分格：两三道暗色细条，远看能读出"编"的密度 */
    [0.42, 0.62, 0.82].forEach(function (k) {
      var y = seatY + 2 + (backH - 3 - seatY) * k;
      var z = -D + 3.6 + (4.9 - 3.6) * k;
      g.quad([-W + 1.6, y, z], [W - 1.6, y, z], [W - 1.6, y + 1.2, z], [-W + 1.6, y + 1.2, z], caneS);
    });
    return g;
  };

  /* --- 躺椅 B35 (F003) --- */
  Shapes.lounge = function (o) {
    var g = new Geo(), W = 32, t = 1.8;
    [-W, W].forEach(function (x) {
      g.tube([
        [x, 0, -34], [x, 0, 30], [x, 6, 34], [x, 30, 34],
        [x, 34, 6], [x, 62, -18], [x, 66, -34]
      ], t, C.steel);
    });
    // 坐垫与靠垫
    g.quad([-W, 34, 6], [W, 34, 6], [W, 30, 34], [-W, 30, 34], C.leather);
    g.quad([-W, 34, 6], [W, 34, 6], [W, 66, -34], [-W, 66, -34], C.leather);
    // 头枕
    g.box(0, 70, -38, W * 1.9, 14, 8, C.leather);
    return g;
  };

  /* --- 木条椅 / 木框椅 (F004, O002) --- */
  Shapes.woodchair = function (o) {
    var g = new Geo(), W = 21, D = 22, seatY = 44, t = 2.6;
    // 四条腿
    [[-W, D], [W, D], [-W, -D], [W, -D]].forEach(function (p) {
      g.tube([[p[0], 0, p[1]], [p[0], seatY, p[1] * 0.95]], t, C.wood);
    });
    // 座框
    g.tube([[-W, seatY, D], [W, seatY, D]], t, C.wood);
    g.tube([[-W, seatY, -D], [W, seatY, -D]], t, C.wood);
    g.tube([[-W, seatY, D], [-W, seatY, -D]], t * 0.8, C.wood);
    g.tube([[W, seatY, D], [W, seatY, -D]], t * 0.8, C.wood);
    // 座面
    g.quad([-W, seatY + 1, D], [W, seatY + 1, D], [W, seatY + 1, -D], [-W, seatY + 1, -D], C.canvas);
    // 靠背两根立柱 + 横档
    [-W, W].forEach(function (x) { g.tube([[x, seatY, -D], [x, 82, -D - 4]], t * 0.9, C.wood); });
    [70, 78].forEach(function (y) { g.tube([[-W, y, -D - 3], [W, y, -D - 3]], t * 0.7, C.wood); });
    return g;
  };

  /* --- 方桌 / 长桌 (F010, F007, F015) --- */
  Shapes.table = function (o) {
    o = o || {};
    var g = new Geo(), W = o.w || 45, D = o.d || 32, H = o.h || 72, t = o.t || 2.4;
    var round = o.round;
    if (round) {
      g.disc(0, H, 0, W, 3, C.glass, "y", 32);
      for (var i = 0; i < 4; i++) {
        var a = Math.PI / 4 + Math.PI / 2 * i;
        var x = Math.cos(a) * W * 0.62, z = Math.sin(a) * W * 0.62;
        g.tube([[x, 0, z], [x * 0.92, H, z * 0.92]], t * 0.8, C.steel);
      }
    } else {
      g.box(0, H, 0, W * 2, 3, D * 2, o.topColor || C.glass);
      [[-W, D], [W, D], [-W, -D], [W, -D]].forEach(function (p) {
        g.tube([[p[0], 0, p[1]], [p[0] * 0.9, H, p[1] * 0.9]], t, o.legColor || C.steel);
      });
    }
    return g;
  };

  /* --- 嵌套桌 B9 (F007, F015) --- */
  Shapes.nest = function (o) {
    var g = new Geo(), t = 1.8;
    for (var i = 0; i < 3; i++) {
      var s = 1 - i * 0.18;
      var W = 30 * s, D = 24 * s, H = (66 - i * 8);
      var x = -26 + i * 26;
      g.box(x, H, 0, W * 2, 2.6, D * 2, C.wood);
      // L 形单侧腿
      g.tube([[x - W, 0, D], [x - W, H, D]], t, C.steel);
      g.tube([[x + W, 0, -D], [x + W, H, -D]], t, C.steel);
      g.tube([[x - W, 0, D], [x - W, 0, -D]], t, C.steel);
      g.tube([[x + W, 0, -D], [x + W, 0, D]], t, C.steel);
    }
    return g;
  };

  /* --- B54 茶车 (F009) --- */
  Shapes.cart = function (o) {
    var g = new Geo(), W = 34, D = 22, t = 1.8;
    g.box(0, 72, 0, W * 2, 2.6, D * 2, C.glass);
    g.box(0, 40, 0, W * 2, 2.6, D * 2, C.glass);
    [[-W, D], [W, D], [-W, -D], [W, -D]].forEach(function (p) {
      g.tube([[p[0], 6, p[1]], [p[0], 76, p[1]]], t, C.steel);
      g.disc(p[0], 5, p[1], 4.5, 3, C.black, "z", 14);
    });
    g.tube([[-W, 76, -D], [W, 76, -D]], t, C.steel);
    return g;
  };

  /* --- 灯：dome / globe / pendant / bed --- */
  Shapes.lamp = function (o) {
    o = o || {};
    var g = new Geo(), kind = o.kind || "dome";
    if (kind === "dome") {
      g.disc(0, 2, 0, 11, 3.5, C.black, "y", 24);
      g.tube([[0, 4, 0], [0, 40, 0]], 1.6, C.steel);
      g.dome(0, 40, 0, 15, C.white, 1, 24);
      g.cyl(0, 40.5, 0, 4, 1, C.steel, "y", 16);
    } else if (kind === "globe") {
      g.disc(0, 2, 0, 9, 3, C.steel, "y", 24);
      g.tube([[0, 4, 0], [0, 30, 0]], 1.4, C.steel);
      g.cyl(0, 36, 0, 14, 18, C.glass, "y", 28, false);
      g.dome(0, 45, 0, 14, C.glass, 1, 28);
      g.cyl(0, 46, 0, 4, 1.5, C.steel, "y", 16);
    } else if (kind === "pendant") {
      g.tube([[0, 130, 0], [0, 96, 0]], 0.8, C.black);
      for (var i = 0; i < 3; i++) {
        var a = Math.PI * 2 * i / 3;
        var x = Math.cos(a) * 18, z = Math.sin(a) * 18;
        g.tube([[0, 96, 0], [x, 92, z]], 0.6, C.black);
        g.dome(x, 86, z, 11, C.white, 1, 18);
        g.dome(x, 86, z, 11, C.white, 1, 18);
      }
      g.dome(0, 96, 0, 9, C.white, 1, 18);
    } else {
      g.disc(0, 1.5, 0, 7, 3, C.black, "y", 20);
      g.tube([[0, 3, 0], [0, 22, 0]], 1.2, C.steel);
      g.dome(0, 22, 0, 9, C.white, 1, 18);
    }
    return g;
  };

  /* --- 婴儿摇篮 O006（凯勒 1922：木框 + 红蓝侧板 + 黄色摇脚） ---
     原本想用 X_cradle.glb，但 FBX 转出来的几何是个白盒子（还带两圈错位的环），
     不如参数化画一个——反正是几何体量，画出来比错的模型更接近实物。 */
  Shapes.cradle = function (o) {
    o = o || {};
    var g = new Geo(), W = 24, D = 17, H = 62, t = 1.8;
    var R = 42, cy = R + 2, a0 = -0.42, a1 = 0.42;
    var yb = 20;          /* 篮底高度 */
    var yf = 38;          /* 前后木板的高度——只做半高，上面留空才看得出是「篮」 */

    /* 两侧圆形摇脚：沿 z 方向的浅弧，中点触地 */
    [-W, W].forEach(function (x) {
      var pts = [];
      for (var i = 0; i <= 16; i++) {
        var a = a0 + (a1 - a0) * i / 16;
        pts.push([x, cy - R * Math.cos(a), R * Math.sin(a)]);
      }
      g.tube(pts, t * 1.1, C.yellow);
    });

    /* 四根立柱：下端落在摇脚上，不能悬空 */
    [[-W, D], [W, D], [-W, -D], [W, -D]].forEach(function (p) {
      g.tube([[p[0], 4, p[1]], [p[0], H, p[1]]], t, C.wood);
    });

    /* 顶部横档 */
    g.tube([[-W, H, D], [W, H, D]], t * 0.8, C.wood);
    g.tube([[-W, H, -D], [W, H, -D]], t * 0.8, C.wood);
    g.tube([[-W, H, -D], [-W, H, D]], t * 0.8, C.wood);
    g.tube([[W, H, -D], [W, H, D]], t * 0.8, C.wood);

    /* 左右侧板：一整块，一红一蓝——这两块是这件作品的辨识点，必须露出来 */
    g.quad([-W, yb, D], [-W, yb, -D], [-W, H - 2, -D], [-W, H - 2, D], C.red);
    g.quad([W, yb, -D], [W, yb, D], [W, H - 2, D], [W, H - 2, -D], C.blue);

    /* 前后木板：只到 yf，上面用竖栅条 */
    g.quad([-W, yb, -D], [W, yb, -D], [W, yf, -D], [-W, yf, -D], C.wood);
    g.quad([W, yb, D], [-W, yb, D], [-W, yf, D], [W, yf, D], C.wood);

    /* 前后竖栅条（各 5 根），上端顶到横档 */
    [-D, D].forEach(function (z) {
      for (var i = -2; i <= 2; i++) {
        var x = i * (W * 2) / 5.2;
        g.tube([[x, yf, z], [x, H, z]], t * 0.5, C.wood);
      }
    });

    /* 底板 + 藤编床垫（黄） */
    g.box(0, yb, 0, W * 2, 2.2, D * 2, C.wood);
    g.box(0, yb + 3, 0, W * 2 - 5, 3.4, D * 2 - 5, C.yellow);
    return g;
  };

  /* --- 建筑：体块 + 幕墙网格 --- */
  Shapes.building = function (o) {
    o = o || {};
    var g = new Geo();
    var blocks = o.blocks || [
      { x: -18, z: 0, w: 96, h: 38, d: 42, c: C.white },
      { x: 58, z: 8, w: 44, h: 56, d: 52, c: C.white },
      { x: -46, z: 20, w: 34, h: 46, d: 30, c: C.white }
    ];
    blocks.forEach(function (b) {
      g.box(b.x, b.h / 2, b.z, b.w, b.h, b.d, b.c || C.white);
      // 玻璃幕墙：沿正面贴一层薄片 + 竖梃
      if (b.glass !== false) {
        g.quad([b.x - b.w / 2, 2, b.z + b.d / 2 + 0.6], [b.x + b.w / 2, 2, b.z + b.d / 2 + 0.6],
               [b.x + b.w / 2, b.h - 2, b.z + b.d / 2 + 0.6], [b.x - b.w / 2, b.h - 2, b.z + b.d / 2 + 0.6], C.glass);
        var n = Math.max(3, Math.round(b.w / 9));
        for (var i = 1; i < n; i++) {
          var x = b.x - b.w / 2 + b.w * i / n;
          g.tube([[x, 2, b.z + b.d / 2 + 1], [x, b.h - 2, b.z + b.d / 2 + 1]], 0.7, C.black);
        }
      }
    });
    // 玻璃楼梯塔
    g.cyl(4, 26, 26, 8, 52, C.glass, "y", 22, false);
    g.cyl(4, 52.4, 26, 8.4, 1.4, C.white, "y", 22);
    return g;
  };

  /* --- 住宅（号角屋 / 大师住宅） --- */
  Shapes.house = function (o) {
    o = o || {};
    var g = new Geo(), W = 110, D = 70;
    g.box(0, 18, 0, W, 36, D, C.white);
    g.box(0, 37, 0, W + 4, 2.4, D + 4, C.white); // 挑檐
    // 二层
    g.box(-10, 47, 0, 62, 20, 46, C.white);
    g.box(-10, 57.5, 0, 66, 2, 50, C.white);
    // 窗洞
    for (var i = 0; i < 4; i++) {
      var x = -W / 2 + 16 + i * 26;
      g.quad([x, 8, D / 2 + 0.7], [x + 18, 8, D / 2 + 0.7], [x + 18, 30, D / 2 + 0.7], [x, 30, D / 2 + 0.7], C.glass);
    }
    g.quad([-40, 40, 24], [-8, 40, 24], [-8, 54, 24], [-40, 54, 24], C.glass);
    return g;
  };

  /* --- 器皿（旋转体：壶 / 碗 / 杯） ---
     以前一律用 ceramic(#EFEFE8)，跟米色背景几乎同色，白壶白碗看起来像灰模。
     现在按门类给材质：陶瓷=暖白、金属=银、黄铜=金，并补口沿与圈足。 */
  function mul(c, k) {
    var a = hex(c);
    return [Math.min(255, a[0] * k | 0), Math.min(255, a[1] * k | 0), Math.min(255, a[2] * k | 0)];
  }

  Shapes.vessel = function (o) {
    o = o || {};
    var g = new Geo(), kind = o.kind || "pot";
    var mat = o.mat || C.ceramic;
    var rim = mul(mat, 0.62), foot = mul(mat, 0.5);
    if (kind === "pot") {
      g.dome(0, 14, 0, 13, mat, 1, 22);          // 下半球
      g.dome(0, 14, 0, 13, mat, -1, 22);         // 上半球（近似球体）
      g.cyl(0, 27, 0, 8, 2, mat, "y", 22);
      g.cyl(0, 28.1, 0, 7.4, 0.9, rim, "y", 22); // 口沿
      g.tube([[0, 28, 0], [0, 33, 0]], 1.6, mat);
      g.cyl(0, 33.4, 0, 2.2, 1.4, foot, "y", 16);// 盖钮
      // 壶嘴
      g.tube([[10, 20, 0], [22, 26, 0], [26, 31, 0]], 1.8, mat);
      // 把手
      g.tube([[-12, 20, 0], [-22, 22, 0], [-22, 12, 0], [-12, 10, 0]], 1.6, mat);
      g.cyl(0, 1.6, 0, 6.4, 3.2, foot, "y", 20);// 圈足
    } else if (kind === "bowl") {
      var R = 18, rimY = 20;
      g.dome(0, rimY, 0, R, mat, -1, 26);                    // 碗身，开口朝上
      g.cyl(0, rimY, 0, R, 1.2, mat, "y", 26);               // 口沿
      g.cyl(0, rimY - 0.8, 0, R * 0.9, 1.0, rim, "y", 26);   // 内壁压暗，才读得出「碗口」
      g.cyl(0, 1.6, 0, 6.5, 3.2, foot, "y", 20);             // 圈足
    } else {
      g.cyl(0, 6, 0, 7, 12, mat, "y", 22, false);
      g.cyl(0, 11.9, 0, 7, 1.1, rim, "y", 22);
      g.disc(0, 0.4, 0, 7, 0.8, mat, "y", 22);
      g.tube([[9, 6, 0], [14, 8, 0], [14, 4, 0], [9, 3, 0]], 1.1, mat);
    }
    return g;
  };

  /* --- 平面作品（画框 + 构图） --- */
  /* --- 平面作品：按作品 id 生成互不相同的构图 ---
     以前 13 幅绘画 + 8 件织物共用同一张「红圆 + 蓝块 + 黄条」，
     一屏排开像同一张图复制了 20 遍。现在用 id 做种子，每件各画一张。 */
  function hashSeed(s) {
    var h = 2166136261;
    s = String(s);
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return function () {
      h ^= h << 13; h ^= h >>> 17; h ^= h << 5; h >>>= 0;
      return h / 4294967296;
    };
  }

  var PLANAR_STYLE = [
    [/挂毯|地毯|墙挂|织物|桌布|隔断/, "weave"],
    [/字体|样本/, "type"],
    [/摄影|人像/, "photo"],
    [/海报|版画|设计稿/, "poster"]
  ];

  Shapes.planar = function (o) {
    o = o || {};
    var g = new Geo(), W = o.w || 50, H = o.h || 60;
    var rnd = hashSeed(o.seed || "bauhaus");
    var style = o.style || "paint";
    var paper = o.bg || "#EDE8DA";
    if (style === "weave") paper = "#D9CFB8";
    if (style === "photo") paper = "#B7B1A6";
    g.box(0, H / 2, 0, W, H, 2.5, C.white);
    g.quad([-W / 2 + 4, 4, 1.32], [W / 2 - 4, 4, 1.32], [W / 2 - 4, H - 4, 1.32], [-W / 2 + 4, H - 4, 1.32], paper);
    g.f[g.f.length - 1].pri = 1;

    var X0 = -W / 2 + 4, X1 = W / 2 - 4, Y0 = 4, Y1 = H - 4;
    var IW = X1 - X0, IH = Y1 - Y0;
    var PAINT = [C.red, C.blue, C.yellow, "#1A1A1A", "#F4F1E8"];

    function rect(x, y, w, h, col, z) {
      g.quad([x, y, z], [x + w, y, z], [x + w, y + h, z], [x, y + h, z], col);
      g.f[g.f.length - 1].pri = 2;
    }
    function circ(cx, cy, r, col, z) {
      var seg = 30, idx = [];
      for (var i = 0; i < seg; i++) {
        var aa = Math.PI * 2 * i / seg;
        idx.push(g.vert(cx + Math.cos(aa) * r, cy + Math.sin(aa) * r, z));
      }
      g.face(idx, col, 2);
    }
    function tri(a, b, c, col, z) {
      g.face([g.vert(a[0], a[1], z), g.vert(b[0], b[1], z), g.vert(c[0], c[1], z)], col, 2);
    }
    var i, z = 2.0;

    if (style === "weave") {
      /* 织物：横向条带打底 + 竖向经线 + 边饰 */
      var rows = 6 + Math.floor(rnd() * 5);
      for (i = 0; i < rows; i++) {
        var y = Y0 + IH * i / rows, hh = IH / rows;
        var ci = Math.floor(rnd() * 4);
        var band = [C.red, "#8C6A45", C.blue, C.yellow][ci];
        rect(X0, y, IW, hh, band, z + i * 0.01);
      }
      var bars = 2 + Math.floor(rnd() * 3);
      for (i = 0; i < bars; i++) {
        var bx = X0 + IW * (0.12 + rnd() * 0.74);
        rect(bx, Y0, IW * 0.035, IH, "#2B2B2B", z + 0.6 + i * 0.01);
      }
      /* 中央母题 */
      var mr = Math.min(IW, IH) * (0.12 + rnd() * 0.08);
      circ(X0 + IW * (0.32 + rnd() * 0.36), Y0 + IH * (0.4 + rnd() * 0.2), mr, "#F0EADA", z + 0.9);
      /* 边饰 */
      rect(X0, Y0, IW, IH * 0.05, "#3A2E22", z + 1.0);
      rect(X0, Y1 - IH * 0.05, IW, IH * 0.05, "#3A2E22", z + 1.0);

    } else if (style === "type") {
      /* 字体 / 样本：版心「字行」+ 一个红方块 */
      var lines = 4 + Math.floor(rnd() * 4);
      for (i = 0; i < lines; i++) {
        var lw = IW * (0.42 + rnd() * 0.5);
        rect(X0 + IW * 0.08, Y1 - IH * 0.14 - i * IH * 0.105, lw, IH * 0.042, "#1A1A1A", z + i * 0.01);
      }
      var sq = Math.min(IW, IH) * 0.17;
      rect(X0 + IW * 0.08, Y0 + IH * 0.12, sq, sq, C.red, z + 0.5);
      rect(X1 - IW * 0.10, Y0 + IH * 0.12, IW * 0.02, IH * 0.42, C.blue, z + 0.5);

    } else if (style === "photo") {
      /* 摄影：暗底 + 亮椭圆头 + 横过眼部的「面具」带 */
      rect(X0, Y0, IW, IH, "#6F6A61", z);
      var hr = Math.min(IW, IH) * 0.24;
      circ(X0 + IW * 0.5, Y0 + IH * 0.56, hr, "#D9D2C4", z + 0.2);
      rect(X0 + IW * 0.18, Y0, IW * 0.64, IH * 0.30, "#2A2724", z + 0.35);
      rect(X0 + IW * 0.34, Y0 + IH * 0.46, IW * 0.32, IH * 0.06, "#2A2724", z + 0.4);

    } else if (style === "poster") {
      /* 海报 / 版画：斜切色带 + 大圆 + 小块 */
      tri([X0, Y1], [X1, Y1], [X0, Y0 + IH * 0.42], [C.yellow, C.red][Math.floor(rnd() * 2)], z);
      rect(X0, Y0, IW, IH * 0.16, "#1A1A1A", z + 0.3);
      circ(X0 + IW * (0.3 + rnd() * 0.4), Y0 + IH * (0.5 + rnd() * 0.22),
        Math.min(IW, IH) * (0.13 + rnd() * 0.08), C.red, z + 0.5);
      rect(X1 - IW * 0.22, Y0 + IH * 0.24, IW * 0.16, IH * 0.05, "#F4F1E8", z + 0.6);

    } else {
      /* 绘画：2–4 个主形 + 1–3 条线，位置/配色都由 id 决定 */
      var n = 2 + Math.floor(rnd() * 3);
      for (i = 0; i < n; i++) {
        var col = PAINT[Math.floor(rnd() * PAINT.length)];
        var cx = X0 + IW * (0.2 + rnd() * 0.6), cy = Y0 + IH * (0.2 + rnd() * 0.6);
        var t = rnd();
        if (t < 0.42) {
          circ(cx, cy, Math.min(IW, IH) * (0.09 + rnd() * 0.14), col, z + i * 0.05);
        } else if (t < 0.78) {
          var rw = IW * (0.12 + rnd() * 0.26), rh = IH * (0.08 + rnd() * 0.22);
          rect(cx - rw / 2, cy - rh / 2, rw, rh, col, z + i * 0.05);
        } else {
          tri([cx, cy + IH * 0.12], [cx + IW * 0.2, cy - IH * 0.1], [cx - IW * 0.14, cy - IH * 0.08], col, z + i * 0.05);
        }
      }
      var ln = 1 + Math.floor(rnd() * 3);
      for (i = 0; i < ln; i++) {
        var ly = Y0 + IH * (0.12 + rnd() * 0.76);
        rect(X0 + IW * rnd() * 0.3, ly, IW * (0.3 + rnd() * 0.6), IH * 0.012, "#1A1A1A", z + 0.8 + i * 0.01);
      }
    }
    return g;
  };

  /* --- 舞台人偶《三人芭蕾》(S001) --- */
  Shapes.stage = function (o) {
    var g = new Geo();
    [-32, 0, 32].forEach(function (x, i) {
      var c = [C.red, C.blue, C.yellow][i];
      g.disc(x, 1, 0, 18, 2, "#DDD8CC", "y", 20);
      // 身体：球 + 圆柱
      g.cyl(x, 30, 0, 8, 40, c, "y", 14);
      g.dome(x, 54, 0, 9, c, 1, 14);
      g.dome(x, 54, 0, 9, c, -1, 14);
      // 头
      g.cyl(x, 70, 0, 6, 10, "#EFE9DC", "y", 14);
      // 手臂
      g.tube([[x - 8, 46, 0], [x - 22, 52, 0]], 2.4, c);
      g.tube([[x + 8, 46, 0], [x + 22, 40, 0]], 2.4, c);
    });
    return g;
  };

  /* --- 光-空间调制器 (S002) --- */
  Shapes.lightmod = function (o) {
    var g = new Geo();
    g.box(0, 60, 0, 90, 3, 30, C.black);
    g.box(0, 30, 0, 90, 3, 30, C.black);
    [-42, 42].forEach(function (x) {
      g.tube([[x, 0, 12], [x, 60, 12]], 1.6, C.steel);
      g.tube([[x, 0, -12], [x, 60, -12]], 1.6, C.steel);
    });
    // 穿孔金属片
    for (var i = 0; i < 4; i++) {
      var x = -30 + i * 20;
      g.quad([x, 32, 0], [x + 14, 32, 0], [x + 14, 58, 0], [x, 58, 0], i % 2 ? "#8E9296" : "#B6BABD");
    }
    return g;
  };

  /* ---------- 分类 → 几何 映射 ----------
     顺序即优先级。以前把 w.cat 拼进匹配串一起正则，出了两类错：
       「玻璃器皿·茶具」里的"玻璃"被灯具规则抓走 → 茶杯画成玻璃灯罩；
       「校舍展览海报」里的"校舍"被建筑规则抓走 → 海报画成体块。
     现在只用 name 匹配，cat 只在名字认不出来时兜底，且平面/织物永远先认。 */
  var MAP = [
    [/海报|字体|版画|摄影|样本|设计稿|挂毯|地毯|墙挂|桌布|织物|隔断|视觉/, "planar"],
    [/摇篮/, "cradle"],
    [/瓦西里/, "wassily"],
    [/巴塞罗那椅/, "barcelona"],
    [/躺椅|B35/, "lounge"],
    [/塞斯卡|B32|B64/, "cesca"],
    [/悬臂/, "cantilever"],
    [/套叠|嵌套/, "nest"],
    [/茶车/, "cart"],
    [/桌/, "table"],
    [/椅/, "woodchair"],
    [/吊灯/, "lamp:pendant"],
    [/床头/, "lamp:bed"],
    [/MT8/, "lamp:globe"],
    [/灯/, "lamp:dome"],
    [/校舍|德国馆/, "building"],
    [/住宅|号角屋|图根哈特/, "house"],
    [/茶壶|壶|杯|碟|盘|碗|罐|缸|滤茶|茶滤|容器/, "vessel"],
    [/芭蕾/, "stage"],
    [/光-空间|调制器/, "lightmod"]
  ];
  /* 名字认不出来时，退回看分类 */
  var CATMAP = [
    [/椅/, "woodchair"], [/桌/, "table"], [/灯/, "lamp:dome"],
    [/建筑|住宅/, "building"], [/器皿|容器|茶具|陶瓷/, "vessel"],
    [/纺织|织物|地毯|挂毯|平面|绘画|摄影|字体|版画/, "planar"],
    [/舞台/, "stage"], [/装置/, "lightmod"]
  ];

  function match(list, s) {
    for (var i = 0; i < list.length; i++) if (list[i][0].test(s)) return list[i][1];
    return null;
  }

  /* 界面上显示的中文名（以前直接把 kind 打到「示意模型 · woodchair」） */
  var LABEL = {
    planar: "平面作品 · 版式重建",
    wassily: "钢管椅 · 参数化",
    barcelona: "悬臂椅 · 参数化",
    lounge: "躺椅 · 参数化",
    cantilever: "悬臂椅 · 参数化",
    cesca: "钢管悬臂椅 · 藤编 · 参数化",
    nest: "套叠家具 · 参数化",
    cart: "茶车 · 参数化",
    table: "桌 · 参数化",
    woodchair: "木椅 · 参数化",
    "lamp:pendant": "吊灯 · 参数化",
    "lamp:bed": "床头灯 · 参数化",
    "lamp:globe": "球灯 · 参数化",
    "lamp:dome": "灯 · 参数化",
    building: "建筑体块 · 参数化",
    house: "住宅 · 参数化",
    vessel: "器皿 · 参数化",
    cradle: "摇篮 · 参数化",
    stage: "舞台人物 · 参数化",
    lightmod: "光空间调制器 · 参数化"
  };

  /* 依据作品记录生成模型；返回 {geo, label} */
  function forWork(w) {
    var name = w.name || "";
    var kind = match(MAP, name) || match(CATMAP, w.cat || "") || "planar";
    var opt = {};
    var parts = kind.split(":");
    var fn = Shapes[parts[0]] || Shapes.planar;
    if (parts[1]) opt.kind = parts[1];
    // 少量按分类微调
    if (kind === "table") {
      if (/圆|咖啡/.test(name)) { opt.round = true; opt.w = 34; }
      if (/巴塞罗那桌/.test(name)) { opt.w = 50; opt.d = 38; opt.h = 48; opt.topColor = C.black; }
      if (/B10/.test(name)) { opt.w = 55; opt.d = 32; }
    }
    if (kind === "vessel") {
      /* 杯子优先于碟——「茶杯与碟」画杯子才认得出 */
      if (/杯/.test(name)) opt.kind = "cup";
      else if (/罐|碗|果盘|碟|盘|缸/.test(name)) opt.kind = "bowl";
      /* 材质跟着门类走，别一律用同一个白 */
      var cs = name + " " + (w.cat || "");
      if (/黄铜|铜|brass/i.test(cs)) opt.mat = C.brass;
      else if (/陶瓷|瓷/.test(cs)) opt.mat = C.ceramic;
      else opt.mat = C.steel;
    }
    if (kind === "planar") {
      if (/挂毯|地毯|墙挂|桌布|隔断/.test(name)) { opt.w = 44; opt.h = 56; opt.bg = "#DCD6C6"; }
      /* 平面作品的构图按 id 种子生成，每件都不一样 */
      opt.seed = w.id || name;
      var all = name + " " + (w.cat || "");
      opt.style = match(PLANAR_STYLE, all) || "paint";
    }
    try {
      return { geo: fn(opt), label: LABEL[kind] || kind };
    } catch (e) {
      return { geo: Shapes.planar(opt), label: "参数化重建" };
    }
  }

  /* ===========================================================
     渲染器
     =========================================================== */
  function Viewer(canvas) {
    this.cv = canvas;
    this.ctx = canvas.getContext("2d");
    this.yaw = -0.6;
    this.pitch = 0.28;
    this.zoom = 1;
    this.geo = null;
    this.auto = true;
    this.dragging = false;
    this._bind();
    this._loop();
  }

  Viewer.prototype._bind = function () {
    var self = this, cv = this.cv;
    var lx = 0, ly = 0;
    cv.style.touchAction = "none";
    cv.addEventListener("pointerdown", function (e) {
      self.dragging = true; self.auto = false;
      lx = e.clientX; ly = e.clientY;
      cv.setPointerCapture(e.pointerId);
      cv.style.cursor = "grabbing";
    });
    cv.addEventListener("pointermove", function (e) {
      if (!self.dragging) return;
      self.yaw += (e.clientX - lx) * 0.01;
      self.pitch = Math.max(-0.9, Math.min(0.9, self.pitch + (e.clientY - ly) * 0.006));
      lx = e.clientX; ly = e.clientY;
    });
    function up() { self.dragging = false; cv.style.cursor = "grab"; }
    cv.addEventListener("pointerup", up);
    cv.addEventListener("pointercancel", up);
    cv.addEventListener("wheel", function (e) {
      e.preventDefault();
      self.zoom = Math.max(0.45, Math.min(2.6, self.zoom * (e.deltaY > 0 ? 0.92 : 1.08)));
    }, { passive: false });
    cv.addEventListener("dblclick", function () { self.auto = true; self.zoom = 1; });
  };

  Viewer.prototype.set = function (geo) {
    this.geo = geo;
    this.zoom = 1;
  };

  Viewer.prototype._resize = function () {
    var cv = this.cv, dpr = window.devicePixelRatio || 1;
    var w = cv.clientWidth, h = cv.clientHeight;
    if (cv.width !== w * dpr || cv.height !== h * dpr) {
      cv.width = w * dpr; cv.height = h * dpr;
    }
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.W = w; this.H = h;
  };

  Viewer.prototype.draw = function () {
    this._resize();
    var ctx = this.ctx, W = this.W, H = this.H;
    ctx.clearRect(0, 0, W, H);
    if (!this.geo) return;

    if (this.auto && !this.dragging) this.yaw += 0.0035;

    var cy = Math.cos(this.yaw), sy = Math.sin(this.yaw);
    var cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);

    // 包围盒 → 自适应缩放
    var v = this.geo.v, i;
    var mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
    for (i = 0; i < v.length; i++) {
      for (var k = 0; k < 3; k++) {
        if (v[i][k] < mn[k]) mn[k] = v[i][k];
        if (v[i][k] > mx[k]) mx[k] = v[i][k];
      }
    }
    var size = Math.max(mx[0] - mn[0], mx[1] - mn[1], mx[2] - mn[2], 20);
    var cxm = (mn[0] + mx[0]) / 2, cym = (mn[1] + mx[1]) / 2, czm = (mn[2] + mx[2]) / 2;

    var fit = Math.min(W, H) / size * 0.46 * this.zoom;
    var DIST = size * 4.2;

    var P = new Array(v.length);
    for (i = 0; i < v.length; i++) {
      var x = v[i][0] - cxm, y = v[i][1] - cym, z = v[i][2] - czm;
      // yaw around Y
      var x1 = x * cy - z * sy, z1 = x * sy + z * cy;
      // pitch around X
      var y1 = y * cp - z1 * sp, z2 = y * sp + z1 * cp;
      var den = DIST - z2;
      if (den < 1) den = 1;
      var f = (DIST * 0.9) / den;
      P[i] = [W / 2 + x1 * f * fit, H * 0.52 - y1 * f * fit, z2];
    }

    // 光照方向（旋转后固定）
    var L = [-0.42, 0.72, 0.55];
    var ln = Math.hypot(L[0], L[1], L[2]);
    L = [L[0] / ln, L[1] / ln, L[2] / ln];

    // 计算面深度与亮度
    var faces = [];
    for (i = 0; i < this.geo.f.length; i++) {
      var F = this.geo.f[i], idx = F.i;
      var zsum = 0;
      for (var j = 0; j < idx.length; j++) zsum += P[idx[j]][2];
      var zc = zsum / idx.length;

      // 世界法线
      var a = v[idx[0]], b = v[idx[1]], c = v[idx[2]];
      var ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
      var wx = c[0] - a[0], wy = c[1] - a[1], wz = c[2] - a[2];
      var nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
      var nl = Math.hypot(nx, ny, nz) || 1;
      nx /= nl; ny /= nl; nz /= nl;
      // 旋转法线
      var nx1 = nx * cy - nz * sy, nz1 = nx * sy + nz * cy;
      var ny1 = ny * cp - nz1 * sp, nz2 = ny * sp + nz1 * cp;
      var dot = Math.abs(nx1 * L[0] + ny1 * L[1] + nz2 * L[2]);
      var lit = 0.52 + 0.62 * dot;

      faces.push({ idx: idx, z: zc, c: F.c, lit: lit, pri: F.pri || 0 });
    }
    faces.sort(function (p, q) { return p.pri !== q.pri ? p.pri - q.pri : p.z - q.z; });

    for (i = 0; i < faces.length; i++) {
      var fc = faces[i];
      ctx.beginPath();
      ctx.moveTo(P[fc.idx[0]][0], P[fc.idx[0]][1]);
      for (var m = 1; m < fc.idx.length; m++) ctx.lineTo(P[fc.idx[m]][0], P[fc.idx[m]][1]);
      ctx.closePath();
      ctx.fillStyle = shade(fc.c, fc.lit);
      ctx.fill();
      // 描边让轮廓更清晰（包豪斯线感）
      ctx.strokeStyle = shade(fc.c, fc.lit * 0.82);
      ctx.lineWidth = 0.6;
      ctx.stroke();
    }
  };

  Viewer.prototype._loop = function () {
    var self = this;
    function tick() {
      if (self.cv.clientWidth > 0) self.draw();
      requestAnimationFrame(tick);
    }
    tick();
  };

  /* ---------- 静态一次性渲染（缩略图 / 卡片） ---------- */
  function renderStatic(ctx, geo, W, H, opt) {
    opt = opt || {};
    var yaw = opt.yaw === undefined ? -0.6 : opt.yaw;
    var pitch = opt.pitch === undefined ? 0.3 : opt.pitch;
    var pad = opt.pad || 1.1;
    ctx.clearRect(0, 0, W, H);
    if (opt.bg) { ctx.fillStyle = opt.bg; ctx.fillRect(0, 0, W, H); }
    if (!geo || !geo.v.length) return;

    var cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
    var v = geo.v, i, k;
    var mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
    for (i = 0; i < v.length; i++) for (k = 0; k < 3; k++) {
      if (v[i][k] < mn[k]) mn[k] = v[i][k];
      if (v[i][k] > mx[k]) mx[k] = v[i][k];
    }
    var size = Math.max(mx[0] - mn[0], mx[1] - mn[1], mx[2] - mn[2], 12);
    var cxm = (mn[0] + mx[0]) / 2, cym = (mn[1] + mx[1]) / 2, czm = (mn[2] + mx[2]) / 2;
    var fit = Math.min(W, H) / size * 0.62 / pad;
    var DIST = size * 4.2;

    var P = new Array(v.length);
    for (i = 0; i < v.length; i++) {
      var x = v[i][0] - cxm, y = v[i][1] - cym, z = v[i][2] - czm;
      var x1 = x * cy - z * sy, z1 = x * sy + z * cy;
      var y1 = y * cp - z1 * sp, z2 = y * sp + z1 * cp;
      var den = DIST - z2; if (den < 1) den = 1;
      var f = (DIST * 0.9) / den;
      P[i] = [W / 2 + x1 * f * fit, H / 2 - y1 * f * fit + H * 0.03, z2];
    }

    var L = [-0.45, 0.7, 0.55];
    var ln = Math.hypot(L[0], L[1], L[2]); L = [L[0] / ln, L[1] / ln, L[2] / ln];
    var faces = [];
    for (i = 0; i < geo.f.length; i++) {
      var F = geo.f[i], ii = F.i, zs = 0;
      for (k = 0; k < ii.length; k++) zs += P[ii[k]][2];
      var a = v[ii[0]], b = v[ii[1]], c = v[ii[2]];
      var ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
      var wx = c[0] - a[0], wy = c[1] - a[1], wz = c[2] - a[2];
      var nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
      var nl = Math.hypot(nx, ny, nz) || 1; nx /= nl; ny /= nl; nz /= nl;
      var nx1 = nx * cy - nz * sy, nz1 = nx * sy + nz * cy;
      var ny1 = ny * cp - nz1 * sp, nz2 = ny * sp + nz1 * cp;
      var dot = Math.abs(nx1 * L[0] + ny1 * L[1] + nz2 * L[2]);
      faces.push({ ii: ii, z: zs / ii.length, c: F.c, lit: 0.54 + 0.6 * dot, pri: F.pri || 0 });
    }
    faces.sort(function (p, q) { return p.pri !== q.pri ? p.pri - q.pri : p.z - q.z; });

    /* 落地投影：以前参数化缩略图没有影子，跟真模型渲染的卡片摆在一排像两种画风 */
    if (opt.shadow !== false && opt.label !== "planar") {
      var y0 = mn[1], slab = (mx[1] - mn[1]) * 0.14 + 0.6;
      var bx0 = 1e9, bx1 = -1e9, by0 = 1e9, by1 = -1e9, found = false;
      for (i = 0; i < v.length; i++) {
        if (v[i][1] > y0 + slab) continue;
        found = true;
        if (P[i][0] < bx0) bx0 = P[i][0];
        if (P[i][0] > bx1) bx1 = P[i][0];
        if (P[i][1] < by0) by0 = P[i][1];
        if (P[i][1] > by1) by1 = P[i][1];
      }
      if (found) {
        var sxc = (bx0 + bx1) / 2, syc = (by0 + by1) / 2 + (by1 - by0) * 0.12;
        var srx = Math.max((bx1 - bx0) / 2 * 1.16, W * 0.02);
        var sry = Math.max(srx * 0.26, H * 0.012);
        ctx.save();
        ctx.translate(sxc, syc);
        ctx.scale(1, sry / srx);
        var grd = ctx.createRadialGradient(0, 0, srx * 0.12, 0, 0, srx);
        grd.addColorStop(0, "rgba(74,62,48,0.30)");
        grd.addColorStop(0.62, "rgba(74,62,48,0.13)");
        grd.addColorStop(1, "rgba(74,62,48,0)");
        ctx.fillStyle = grd;
        ctx.beginPath(); ctx.arc(0, 0, srx, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      }
    }

    for (i = 0; i < faces.length; i++) {
      var fc = faces[i];
      ctx.beginPath();
      ctx.moveTo(P[fc.ii[0]][0], P[fc.ii[0]][1]);
      for (k = 1; k < fc.ii.length; k++) ctx.lineTo(P[fc.ii[k]][0], P[fc.ii[k]][1]);
      ctx.closePath();
      ctx.fillStyle = shade(fc.c, fc.lit);
      ctx.fill();
      ctx.strokeStyle = shade(fc.c, fc.lit * 0.90);
      ctx.lineWidth = Math.max(0.3, W / 1100);
      ctx.stroke();
    }
  }

  window.Engine3D = { Geo: Geo, Shapes: Shapes, Viewer: Viewer, forWork: forWork, C: C, renderStatic: renderStatic };
})();
