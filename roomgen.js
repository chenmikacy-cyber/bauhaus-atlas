/* ===========================================================
   roomgen.js — 用一句话搭客厅
   -----------------------------------------------------------
   · 纯本地解析：名词表 + 场景模板 + 松弛求解，离线可用、瞬时出结果
   · 接在线模型时由 agent-cloud.js 的 plan() 先给一份「场景 + 物件」草稿，
     再回到这里求解——模型只决定"要什么"，位置永远由本地算，不会把客厅搞崩
   · 只出数据：items = [{id,x,z,turn,place,y?}]，交给 app.js 的 RoomLayout.apply 落地
   =========================================================== */
(function () {
  "use strict";

  /* 房间尺度（米），与 room3d.js 保持一致 */
  var BOUND = { minX: -2.76, maxX: 2.76, minZ: -1.98, maxZ: 1.26 };
  var TABLE = { x: 0, z: -0.4, r: 0.62 };
  var LOTTE = { x: -1.62, z: 1.02, r: 0.58 };
  var MAX_FLOOR = 6, MAX_WALL = 5, MAX_TABLE = 4;

  /* 家具占地半径（米），用于松排 */
  var FOOT = {
    F001: 0.44, F002: 0.5, F003: 0.64, F005: 0.42, F011: 0.46,
    F016: 0.46, F017: 0.46, F018: 0.5, O006: 0.54,
    F009: 0.52, F010: 0.58, F015: 0.46, F019: 0.66
  };

  var NAME = {
    F001: "瓦西里椅", F002: "巴塞罗那椅", F003: "B35 躺椅", F005: "塞斯卡椅",
    F011: "MR20 悬臂椅", F016: "图根哈特椅", F017: "MR10 悬臂椅", F018: "布尔诺椅",
    F009: "B54 茶车", F010: "巴塞罗那桌", F015: "嵌套桌", F019: "MR 躺椅",
    O006: "婴儿摇篮", L001: "瓦根菲尔德台灯", M001: "布兰特茶壶", M007: "奶壶",
    M008: "糖罐", G015: "包豪斯棋具", G001: "模板字体", G002: "包豪斯展览海报",
    G003: "《橙色》", G006: "《电话图画》", G008: "《通用字体》", G009: "《黄·红·蓝》",
    G010: "《Senecio 老人头像》", G011: "《构成第八号》", G012: "《鸣叫的机器》",
    G013: "《包豪斯场景》", G014: "《大教堂》木刻", G016: "物影照片", G017: "《楼梯间》",
    G018: "《几个圆》", G019: "《色彩球》", T002: "悬挂式空间隔断", T003: "斯米尔纳地毯",
    T005: "《黑白灰》挂毯", T006: "提花织物设计", T007: "墙挂", T008: "《红绿》挂毯"
  };

  /* ---------------- 词表 ---------------- */
  /* 长词在前，避免 "b3" 抢走 "b35"、"构成" 抢走 "构成第八号" */
  var SYN = [
    [/黄\s*[·・.]?\s*红\s*[·・.]?\s*蓝/, "G009"],
    [/瓦西里|wassily|b3(?!\d)/i, "F001"],
    [/巴塞罗那桌|巴塞罗那茶几|玻璃茶几|barcelona table/i, "F010"],
    [/巴塞罗那|barcelona/i, "F002"],
    [/茶车|推车|餐车|b54/i, "F009"],
    [/嵌套桌|嵌套|套叠桌|nesting/i, "F015"],
    [/mr\s*躺椅|mr\s*chaise|mr\s*recliner/i, "F019"],
    [/b35|躺椅|长躺椅/i, "F003"],
    [/塞斯卡|cesca|b32/i, "F005"],
    [/mr\s*20/i, "F011"],
    [/图根哈特椅|mr\s*70/i, "F016"],
    [/mr\s*10|魏森霍夫/i, "F017"],
    [/布尔诺|brno/i, "F018"],
    [/摇篮/, "O006"],
    [/台灯|落地灯|灯具|灯/, "L001"],
    [/茶壶/, "M001"],
    [/奶壶/, "M007"],
    [/糖罐/, "M008"],
    [/棋/, "G015"],
    [/构成/, "G011"],
    [/几个圆|圆圈|圆点/, "G018"],
    [/色彩球|色彩星/, "G019"],
    [/楼梯间|楼梯/, "G017"],
    [/大教堂|木刻/, "G014"],
    [/老人|头像|senecio/i, "G010"],
    [/电话/, "G006"],
    [/海报|招贴/, "G002"],
    [/通用字体|字体/, "G001"],
    [/物影|蓝晒|摄影/, "G016"],
    [/鸣叫|机器鸟/, "G012"],
    [/戴面具|图德/, "G013"],
    [/黑白灰/, "T005"],
    [/红绿/, "T008"],
    [/地毯|斯米尔纳/, "T003"],
    [/隔断|屏风/, "T002"],
    [/提花/, "T006"],
    [/墙挂|挂布/, "T007"]
  ];

  /* 泛指的"画"：没点到具体作品时，按调子从这几件里挑 */
  var ART_BY_TONE = {
    warm: ["G009", "G010", "G019"],
    cool: ["G011", "G018", "G017"],
    vivid: ["G009", "G011", "T008"],
    mono: ["T005", "G014", "G016"],
    any: ["G009", "G010", "T008"]
  };

  var SCENE = [
    [/围|坐一圈|待客|客人|会客|朋友|聊天|喝茶|茶会|谈话|接待|团聚/, "salon"],
    [/工作|写字|画图|绘图|打样|做东西|干活|书桌|办公/, "work"],
    [/看书|阅读|读书|独处|发呆|角落/, "reading"],
    [/展览|陈列|展厅|看画|画廊|展陈|布展|展墙/, "gallery"],
    [/躺|休息|小憩|睡/, "lounge"],
    [/极简|简单|空一点|少一点|只要|只放|就一件|空着|清空/, "single"]
  ];

  var TONE = [
    [/暖|黄|阳光|午后|温和|橙/, "warm"],
    [/冷|蓝|灰|清冷|沉静/, "cool"],
    [/鲜艳|浓烈|强烈|热|红|撞色|大胆/, "vivid"],
    [/黑白|素|朴素|安静|克制/, "mono"]
  ];

  var SCENE_TITLE = {
    salon: "围坐", reading: "阅读角", work: "工作角",
    gallery: "陈列", lounge: "休息角", single: "极简"
  };

  var SCENE_WHY = {
    salon: "椅子斜对着圆桌摆成一圈，中间留出走动的空档——坐着说话，膝盖不打架。",
    reading: "椅子侧着靠墙，灯摆在桌上，光从左边过来，看书不晃眼。",
    work: "桌面朝里，椅子往后拉出一点，坐下去肘子有地方放。",
    gallery: "中间这条路我特意空出来了，画沿墙一字排开、高低错开，不用仰脖子。",
    lounge: "躺椅斜着放，正对着空墙，躺下去正好能看画。",
    single: "只留一件，其余都空着。东西少了，眼睛才不累。"
  };

  /* 各场景的地面落位（x, z），顺序即优先级 */
  var SLOTS = {
    salon: [[-1.15, 0.62], [1.15, 0.62], [1.98, -1.02], [-1.98, -1.02], [0, 0.98], [0, -1.76]],
    reading: [[-1.62, 0.62], [1.62, 0.02], [-2.35, -1.15], [0.55, 0.95], [2.35, -1.3], [-0.5, -1.0]],
    work: [[1.15, 0.35], [-1.5, 0.6], [2.1, -1.2], [-0.2, 1.0], [1.9, -0.6], [-2.2, -0.6]],
    gallery: [[-2.3, 0.1], [2.3, 0.1], [-2.3, -1.5], [2.3, -1.5], [1.2, 1.0], [-1.2, 1.0]],
    lounge: [[-1.55, -1.0], [1.7, 0.35], [0.3, 1.0], [-2.3, 0.6], [2.2, -1.3], [-0.9, 0.8]],
    single: [[-0.85, 0.2], [1.4, -0.6], [-2.2, -1.0], [1.0, 0.8], [0.0, -1.4], [2.2, 0.6]]
  };

  var DEFAULT_WANT = {
    salon: [{ id: "F001", qty: 2 }, { id: "M001", qty: 1 }, { id: "G009", qty: 1 }],
    reading: [{ id: "F016", qty: 1 }, { id: "L001", qty: 1 }, { id: "M007", qty: 1 }, { id: "G018", qty: 1 }],
    work: [{ id: "F005", qty: 1 }, { id: "L001", qty: 1 }, { id: "M001", qty: 1 }, { id: "T005", qty: 1 }],
    gallery: [{ id: "F001", qty: 1 }, { id: "F002", qty: 1 }, { id: "G009", qty: 1 }, { id: "T008", qty: 1 }, { id: "G010", qty: 1 }],
    lounge: [{ id: "F003", qty: 1 }, { id: "L001", qty: 1 }, { id: "G010", qty: 1 }],
    single: [{ id: "F002", qty: 1 }, { id: "G009", qty: 1 }]
  };

  var TURN_JIT = [0, 0.1, -0.08, 0.14, -0.12, 0.06];

  /* ---------------- 小工具 ---------------- */
  function esc(s) {
    return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }
  function hasModel(id) {
    if (window.Room3D && window.Room3D.hasModel) return window.Room3D.hasModel(id);
    var ok = false;
    if (window.MODEL_DATA && window.MODEL_DATA[id]) ok = true;
    if (window.MODEL_MAP && window.MODEL_MAP[id]) ok = true;
    return ok;
  }
  function wname(id) {
    var db = (window.DB && window.DB.works) || [];
    for (var i = 0; i < db.length; i++) if (db[i].id === id) return db[i].name || db[i].title || id;
    return NAME[id] || id;
  }
  /* 说话时用的短名：去掉书名号和并列别名，外面统一补《》 */
  function niceName(id) {
    var n = String(wname(id) || id).replace(/[《》]/g, "");
    n = n.split(/\s*[\/／]\s*/)[0].trim();
    return n;
  }
  function placeOf(id) {
    if (window.Room3D && window.Room3D.resolvePlace) {
      try { return window.Room3D.resolvePlace(id); } catch (e) { /* 落到下面 */ }
    }
    if (id === "G015") return "table";
    if (/^(G|T)\d/.test(id)) return "wall";
    if (/^(M\d|L001)/.test(id)) return "table";
    return "floor";
  }
  function foot(id) { return FOOT[id] || 0.48; }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

  function cnNum(s) {
    var map = { "一": 1, "二": 2, "两": 2, "俩": 2, "三": 3, "四": 4, "五": 5, "六": 6, "七": 7, "八": 8, "九": 9, "十": 10 };
    if (/^\d+$/.test(s)) return parseInt(s, 10);
    if (s === "十来" || s === "十几") return 3;
    if (s.length === 1) return map[s] || 1;
    if (s.length === 2 && s[0] === "十") return 10 + (map[s[1]] || 0);
    if (s.length === 2 && s[1] === "十") return (map[s[0]] || 1) * 10;
    return map[s[0]] || 1;
  }

  /* 名词前面 6 个字里找数量 */
  function qtyBefore(t, idx) {
    var seg = t.slice(Math.max(0, idx - 6), idx);
    var m = seg.match(/([一二两俩三四五六七八九十]+|\d+)\s*(把|张|幅|件|组|只|个|台|条|对|双)?\s*$/);
    if (!m) return 1;
    return clamp(cnNum(m[1]), 1, 4);
  }

  /* ---------------- 判断"这是不是让我搭客厅" ---------------- */
  function hasNoun(t) {
    for (var i = 0; i < SYN.length; i++) if (SYN[i][0].test(t)) return true;
    return /画|作品|沙发|桌子|柜子/.test(t);
  }
  function detectScene(t) {
    for (var i = 0; i < SCENE.length; i++) if (SCENE[i][0].test(t)) return SCENE[i][1];
    return null;
  }
  function isRoomRequest(t) {
    if (/(清空|都拿走|全拿走|恢复原样|重置|空着吧)/.test(t)) return true;
    if (/(布置|摆设|摆放|摆一摆|摆一下|重新摆|换个摆法|搭一个|搭个|搭一下|装修|陈设|收拾一下|帮我搭|换个客厅)/.test(t)) return true;

    var sc = detectScene(t);
    var noun = hasNoun(t);
    var verb = /(放|摆|挂|铺|搁|加|添)/.test(t);
    var roomWord = /(客厅|房间|屋子|这儿|这里|墙|桌上|角落|中间|旁边|靠窗|门边)/.test(t);
    var lead = /^(摆|放|挂|铺|搁|加|添|来|要|给我|帮我|把|我想要|我想|我要)/.test(t);

    if (verb && noun && (roomWord || lead)) return true;
    if (sc && (verb || roomWord) && /(一个|一角|角落|一点|客厅|房间|空间|地方|氛围|感觉|就|只|想要|帮我)/.test(t)) return true;
    return false;
  }

  var SCENES = ["salon", "reading", "work", "gallery", "lounge", "single"];

  /* 场景缺件时补上背景物件，让客厅不至于空 */
  function fill(scene, want) {
    var list = want.slice();
    if (!list.length) return DEFAULT_WANT[scene].slice();
    var hasFloor = list.some(function (w) { return placeOf(w.id) === "floor"; });
    var hasWall = list.some(function (w) { return placeOf(w.id) === "wall"; });
    if (!hasFloor) {
      var chair = DEFAULT_WANT[scene].find(function (w) { return placeOf(w.id) === "floor"; });
      if (chair) list.push({ id: chair.id, qty: 1 });
    }
    if (!hasWall) {
      var art = DEFAULT_WANT[scene].find(function (w) { return placeOf(w.id) === "wall"; });
      if (art) list.push({ id: art.id, qty: 1 });
    }
    return list;
  }

  function idsOf(items) {
    var ids = [];
    items.forEach(function (a) { if (ids.indexOf(a.id) < 0) ids.push(a.id); });
    return ids;
  }

  /* 在线模型给的是名字，这里翻回作品 id */
  function matchName(name) {
    var t = String(name || "").trim();
    if (!t) return null;
    for (var i = 0; i < SYN.length; i++) if (SYN[i][0].test(t)) return SYN[i][1];
    for (var id in NAME) if (NAME[id].replace(/[《》\s]/g, "") === t.replace(/[《》\s]/g, "")) return id;
    return null;
  }

  /* ---------------- 解析 ---------------- */
  function parse(t) {
    var text = String(t || "");
    var want = [], seen = {};
    var explicitScene = detectScene(text);
    var tone = "any";
    for (var k = 0; k < TONE.length; k++) if (TONE[k][0].test(text)) { tone = TONE[k][1]; break; }

    /* 点名要的东西：命中过的片段用空格盖掉，长度不变，
       这样后面的短词（巴塞罗那 / 躺椅）不会重复命中「巴塞罗那桌」「MR 躺椅」 */
    var rest = text;
    SYN.forEach(function (pair) {
      var m = rest.match(pair[0]);
      if (!m) return;
      var at = m.index;
      rest = rest.slice(0, at) + new Array(m[0].length + 1).join(" ") + rest.slice(at + m[0].length);
      var id = pair[1];
      if (seen[id] || !hasModel(id)) return;
      seen[id] = true;
      want.push({ id: id, qty: qtyBefore(text, at) });
    });

    /* 只说"椅子"没说什么椅子：用本场景的默认椅，数量照前头的"两把/三把" */
    var gm = text.match(/椅子|座椅|座位/);
    if (gm && !want.some(function (w) { return placeOf(w.id) === "floor"; })) {
      var gq = clamp(qtyBefore(text, gm.index), 1, 3);
      var gc = (DEFAULT_WANT[scene] || DEFAULT_WANT.salon).find(function (w) { return placeOf(w.id) === "floor"; });
      if (gc) want.push({ id: gc.id, qty: gq });
    }

    /* 只说"画"没说哪幅：按调子挑几幅，数量跟前头的"两幅/三张"走 */
    if (!want.some(function (w) { return /^(G|T)\d/.test(w.id); }) && /画|挂画|作品|图片/.test(text)) {
      var am = text.match(/画|挂画|作品|图片/);
      var aq = clamp(qtyBefore(text, am ? am.index : 0), 1, 4);
      var pool = (ART_BY_TONE[tone] || ART_BY_TONE.any).filter(hasModel);
      for (var ai = 0; ai < aq && pool.length; ai++) {
        var pick = pool[(text.length + ai) % pool.length];
        if (!seen[pick]) { seen[pick] = true; want.push({ id: pick, qty: 1 }); }
      }
    }

    var scene = explicitScene;
    if (!scene) {
      /* 没给场景就用物件自己推：椅子多 → 围坐，只有一件 → 极简 */
      var chairs = want.filter(function (w) { return placeOf(w.id) === "floor"; }).length;
      if (!want.length) scene = "salon";
      else if (chairs >= 2) scene = "salon";
      else if (chairs === 1) scene = "single";
      else scene = "gallery";
    }

    want = fill(scene, want);
    var dropped = [];
    /* 落不到模型的点名件，记下来在回话里说明 */
    SYN.forEach(function (pair) {
      if (text.match(pair[0]) && !hasModel(pair[1])) dropped.push(NAME[pair[1]] || pair[1]);
    });
    dropped = dropped.filter(function (v, i, a) { return a.indexOf(v) === i; });

    return { scene: scene, tone: tone, want: want, dropped: dropped, clear: /(清空|都拿走|全拿走|恢复原样)/.test(text) };
  }

  /* ---------------- 求解位置 ---------------- */
  function seatPos(scene, i, n) {
    var slots = SLOTS[scene] || SLOTS.salon;
    var s = slots[i % slots.length];
    var focus = scene === "gallery" ? { x: 0, z: 1.5 } : TABLE;
    /* 朝桌子转 7 成、留 3 成给镜头——纯朝桌子只能看见椅背，纯朝镜头又不像在聊天 */
    var aim = Math.atan2(focus.x - s[0], focus.z - s[1]) * 0.7;
    return { x: s[0], z: s[1], turn: aim + TURN_JIT[i % TURN_JIT.length] };
  }

  function relax(items) {
    var floor = items.filter(function (a) { return a.place === "floor"; });
    for (var iter = 0; iter < 90; iter++) {
      var moved = false;
      for (var i = 0; i < floor.length; i++) {
        var a = floor[i], ra = foot(a.id);

        /* 展陈桌占位 */
        var dx = a.x - TABLE.x, dz = a.z - TABLE.z, d = Math.sqrt(dx * dx + dz * dz), min = TABLE.r + ra * 0.82;
        if (d < min) {
          if (d < 1e-4) { dx = 0; dz = 1; d = 1; }
          a.x = TABLE.x + dx / d * min; a.z = TABLE.z + dz / d * min; moved = true;
        }

        /* 别站到洛特身上 */
        var lx = a.x - LOTTE.x, lz = a.z - LOTTE.z, ld = Math.sqrt(lx * lx + lz * lz), lmin = LOTTE.r + ra;
        if (ld < lmin) {
          if (ld < 1e-4) { lx = 1; lz = 0; ld = 1; }
          a.x = LOTTE.x + lx / ld * lmin; a.z = LOTTE.z + lz / ld * lmin; moved = true;
        }

        /* 家具之间 */
        for (var j = i + 1; j < floor.length; j++) {
          var b = floor[j], rb = foot(b.id);
          var ex = b.x - a.x, ez = b.z - a.z, ed = Math.sqrt(ex * ex + ez * ez), emin = ra + rb + 0.1;
          if (ed < emin) {
            if (ed < 1e-4) { ex = 0.02 * (j + 1); ez = 0.01; ed = Math.sqrt(ex * ex + ez * ez); }
            var push = (emin - ed) / 2;
            a.x -= ex / ed * push; a.z -= ez / ed * push;
            b.x += ex / ed * push; b.z += ez / ed * push;
            moved = true;
          }
        }
      }
      for (var k = 0; k < floor.length; k++) {
        var f = floor[k];
        var nx = clamp(f.x, BOUND.minX, BOUND.maxX), nz = clamp(f.z, BOUND.minZ, BOUND.maxZ);
        if (nx !== f.x || nz !== f.z) { f.x = nx; f.z = nz; moved = true; }
      }
      if (!moved) break;
    }
  }

  function layout(spec) {
    var floorIds = [], wallIds = [], tableIds = [];
    spec.want.forEach(function (w) {
      var place = placeOf(w.id);
      for (var i = 0; i < Math.min(w.qty, 4); i++) {
        if (place === "wall") wallIds.push(w.id);
        else if (place === "table") tableIds.push(w.id);
        else floorIds.push(w.id);
      }
    });
    /* 同款最多留三把，再多就腻了 */
    var bag = {};
    floorIds = floorIds.filter(function (v) {
      bag[v] = (bag[v] || 0) + 1;
      return bag[v] <= 3;
    }).slice(0, MAX_FLOOR);
    wallIds = wallIds.slice(0, MAX_WALL);
    tableIds = tableIds.slice(0, MAX_TABLE);

    var items = [];

    floorIds.forEach(function (id, i) {
      var p = seatPos(spec.scene, i, floorIds.length);
      items.push({ id: id, x: p.x, z: p.z, turn: p.turn, place: "floor" });
    });

    var wallY = [1.44, 1.28, 1.5, 1.34, 1.46];
    wallIds.forEach(function (id, i) {
      var n = wallIds.length;
      var x = n === 1 ? -0.4 : -2.15 + (4.3 * i) / (n - 1);
      items.push({ id: id, x: x, z: -2.24, turn: 0, place: "wall", y: wallY[i % wallY.length] });
    });

    tableIds.forEach(function (id, i) {
      var n = tableIds.length;
      var a = -Math.PI / 2 + (Math.PI * 2 * i) / Math.max(n, 1) + 0.4;
      var r = n === 1 ? 0 : 0.3;
      items.push({
        id: id,
        x: TABLE.x + Math.cos(a) * r,
        z: TABLE.z + Math.sin(a) * r,
        turn: a + Math.PI / 2,
        place: "table"
      });
    });

    relax(items);
    return items;
  }

  /* ---------------- 回话 ---------------- */
  function describe(items, spec) {
    if (!items.length) {
      return "<p>都收起来了。桌面留着，地也空出来了——您想从哪一件开始？</p>";
    }
    var floorN = items.filter(function (a) { return a.place === "floor"; }).length;
    var wallN = items.filter(function (a) { return a.place === "wall"; }).length;
    var tableN = items.filter(function (a) { return a.place === "table"; }).length;

    var names = [];
    items.forEach(function (a) {
      var n = niceName(a.id);
      if (names.indexOf(n) < 0) names.push(n);
    });
    var list = names.map(function (n) { return "《" + esc(n) + "》"; }).join("、");

    var html = "<p>按您说的，我摆了一个" + esc(SCENE_TITLE[spec.scene] || "客厅") +
      "：落地 " + floorN + " 件、上墙 " + wallN + " 件" + (tableN ? "、桌面 " + tableN + " 件" : "") + "。" +
      (list ? "用的是" + list + "。" : "") + "</p>";
    html += "<p>" + esc(SCENE_WHY[spec.scene] || "") + "</p>";
    if (spec.dropped && spec.dropped.length) {
      html += "<p>您提到的" + spec.dropped.map(function (d) { return "《" + esc(d) + "》"; }).join("、") +
        "只有图纸、没有立体件，就先留在图鉴里了。</p>";
    }
    html += "<p>不满意可以接着跟我说——「把躺椅挪到窗边」「再挂两幅画」都行，或者直接在屋里拖。</p>";
    return html;
  }

  /* ---------------- 对外 ---------------- */
  function handle(text) {
    var t = String(text || "").trim();
    if (!t || !isRoomRequest(t)) return null;
    var spec = parse(t);
    var items = spec.clear ? [] : layout(spec);
    return { items: items, html: describe(items, spec), ids: idsOf(items), scene: spec.scene, spec: spec };
  }

  /* 在线草稿：只取 scene 与 items（名字），位置照样由本地求解 */
  function fromPlan(plan) {
    var scene = (plan && SCENES.indexOf(plan.scene) >= 0) ? plan.scene : (detectScene(String((plan && plan.note) || "")) || "salon");
    var counts = {}, want = [];
    ((plan && plan.items) || []).forEach(function (n) {
      var id = matchName(n);
      if (!id || !hasModel(id)) return;
      counts[id] = (counts[id] || 0) + 1;
    });
    Object.keys(counts).forEach(function (id) { want.push({ id: id, qty: Math.min(counts[id], 3) }); });
    var spec = { scene: scene, tone: "any", want: fill(scene, want), dropped: [], clear: false };
    var items = layout(spec);
    return { items: items, html: describe(items, spec), ids: idsOf(items), scene: scene, spec: spec };
  }

  window.RoomGen = {
    handle: handle,
    fromPlan: fromPlan,
    matchName: matchName,
    parse: parse,
    layout: layout,
    describe: describe,
    isRoomRequest: isRoomRequest,
    detectScene: detectScene
  };
})();
