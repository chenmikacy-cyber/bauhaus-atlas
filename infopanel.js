/* ===========================================================
   infopanel.js — 图鉴信息面板（右侧抽屉）
   星图里双击节点时打开，与「洛特」抽屉互斥。
   =========================================================== */
(function () {
  "use strict";

  var C = window.Core;
  var DB = window.DB;

  var panel, body;
  var inited = false;
  var curId = null;

  var COLOR = {
    works: "#C9342B", people: "#245C8C", themes: "#E0A92E",
    stories: "#1A1A1A", workshops: "#7A8B5E", places: "#7A8B5E", timeline: "#8C8A83"
  };
  var REL = {
    design: "设计", made: "制作", about: "相关", story: "故事",
    peer: "同事", teach: "任教", at: "位于", when: "发生于"
  };
  var CRED_DESC = {
    "高": "多个独立来源一致，可直接引用",
    "中": "主要来源一致，细节仍待核实",
    "低": "来源单一或存在争议，引用需谨慎"
  };

  function esc(s) { return C.esc(s); }
  function nm(id) { var f = C.find(id); return f ? (f.o.name || f.o.title || id) : id; }
  function joinNames(v) { return C.ids(v).map(nm).filter(Boolean).join("、"); }

  /* ---------- 小组件 ---------- */
  function table(rows) {
    var html = rows.filter(function (r) { return r && r[1]; }).map(function (r) {
      return '<div class="if-row"><span>' + esc(r[0]) + "</span><b>" + esc(r[1]) + "</b></div>";
    }).join("");
    return html ? '<div class="if-table">' + html + "</div>" : "";
  }

  function sec(title, content) {
    if (!content) return "";
    return '<div class="if-sec"><h4>' + title + "</h4>" + content + "</div>";
  }

  function para(t) {
    if (!t) return "";
    return "<p>" + esc(t) + "</p>";
  }

  function tags(s) {
    if (!s) return "";
    var arr = String(s).split(/[／\/、;；|]/).map(function (x) { return x.trim(); })
      .filter(function (x) { return x; });
    if (!arr.length) return "";
    return '<div class="if-tags">' + arr.map(function (x) {
      return '<span class="if-tag">' + esc(x) + "</span>";
    }).join("") + "</div>";
  }

  function cred(o) {
    if (!o.cred && !o.note) return "";
    var c = o.cred || "未标注";
    return '<div class="if-cred">' +
      '<div class="if-cred-h"><i class="if-dot" data-c="' + esc(o.cred || "") + '"></i>' +
      "资料可信度 · " + esc(c) + "<em>" + esc(CRED_DESC[o.cred] || "未评级") + "</em></div>" +
      (o.note ? '<p class="if-cred-n">' + esc(o.note) + "</p>" : "") +
      "</div>";
  }

  function links(id) {
    var adj = (C.ADJ[id] || []).slice(0, 12);
    if (!adj.length) return "";
    var html = adj.map(function (e) {
      var f = C.find(e.id);
      if (!f) return "";
      var name = f.o.name || f.o.title || e.id;
      return '<button class="if-link" data-id="' + e.id + '">' +
        '<span class="if-lk" data-k="' + f.k + '">' + C.KINDLABEL[f.k] + "</span>" +
        '<span class="if-ln">' + esc(name) + "</span>" +
        '<span class="if-lr">' + esc(REL[e.kind] || e.kind) + "</span></button>";
    }).join("");
    return '<div class="if-sec"><h4>关 联</h4><div class="if-links">' + html + "</div></div>";
  }

  /* ---------- 按类型组装 ---------- */
  function render(f) {
    var o = f.o, k = f.k;
    var kicker, title, sub = "", rows = [], secs = "", acts = "", heroImg = "";

    if (k === "works") {
      kicker = "作品 · " + (o.cat || "") + " · NO." + o.id;
      title = o.name;
      sub = o.en || "";
      heroImg = C.thumb(o, 96);
      rows = [
        ["设计师", o.designer || joinNames(o.did)],
        ["年代", o.year],
        ["材料", o.material],
        ["工坊", joinNames(o.workshop)],
        ["收藏", o.collection],
        ["关系", o.rel]
      ];
      secs += sec("设 计 理 念", para(o.concept));
      secs += sec("设 计 特 点", tags(o.keywords));
      secs += sec("影 响", para(o.influence));

    } else if (k === "people") {
      kicker = "人物 · " + (o.role || "");
      title = o.name;
      sub = o.en || "";
      rows = [
        ["生卒", o.life],
        ["国籍", o.nation],
        ["身份", o.role],
        ["在包豪斯", o.bh],
        ["时间", o.period],
        ["部门", o.dept]
      ];
      secs += sec("生 平", para(o.bio));
      secs += sec("他 的 说 法", para(o.thought));

    } else if (k === "workshops") {
      kicker = "工坊 · " + (o.place || "");
      title = o.name;
      sub = o.de || "";
      rows = [
        ["时期", o.period],
        ["地点", o.place],
        ["形式大师", o.art],
        ["材料", o.material],
        ["风格", o.style],
        ["代表作品", o.rep]
      ];
      secs += sec("课 程 与 训 练", para(o.course));

    } else if (k === "themes") {
      kicker = "主题 · " + (o.cat || "");
      title = o.name;
      sub = o.de || "";
      rows = [
        ["时间", o.time],
        ["关键人物", o.key]
      ];
      secs += sec("定 义", para(o.def));
      secs += sec("具 体 表 现", para(o.manifest));
      secs += sec("常 见 误 读", para(o.misread));

    } else if (k === "stories") {
      kicker = "故事 · " + (o.type || "");
      title = o.title;
      sub = "";
      rows = [
        ["时间", o.time],
        ["地点", o.place],
        ["人物", o.people]
      ];
      secs += sec("正 文", para(o.body));
      secs += sec("出 处", para(o.basis));

    } else if (k === "places") {
      kicker = "地点 · " + (o.type || "");
      title = o.name;
      sub = o.de || "";
      rows = [
        ["城市", o.city],
        ["年代", o.year],
        ["建筑师", o.arch]
      ];
      secs += sec("特 征", para(o.feature));
      secs += sec("现 状", para(o.now));
      secs += sec("相 关 事 件", para(o.event));

    } else if (k === "timeline") {
      kicker = "时间线 · " + (o.cat || "");
      title = o.title;
      sub = o.date || (o.year ? o.year + " 年" : "");
      rows = [
        ["日期", o.date],
        ["地点", o.place]
      ];
      secs += sec("经 过", para(o.desc));
      secs += sec("意 义", para(o.meaning));
    }

    /* 有 glb 的条目，直接嵌一块 3D 舞台。
       这里只查数据、不查渲染器 —— 面板可能比 three.js 先就绪 */
    if (hasModelData(o.id)) {
      secs = '<div class="if-sec if-3d">' +
        "<h4>三 维 模 型</h4>" +
        '<div class="if-stage" id="ifStage">' +
          '<div class="if-stage-msg">模型加载中…</div>' +
        "</div>" +
        '<div class="if-3d-hint">拖拽旋转 · 滚轮缩放 · 双击复位</div>' +
        "</div>" + secs;
    }

    /* 底部动作 */
    if (k === "works") {
      acts += '<button class="if-go" data-go="#/catalog/' + o.id + '">查 看 完 整 图 鉴 →</button>';
    } else if (k === "timeline" && o.year) {
      acts += '<button class="if-go" data-go="#/era/' + o.year + '">在 时 间 线 中 查 看 ' + o.year + " 年 →</button>";
    }
    if (k !== "timeline") {
      acts += '<button class="if-ghost" data-graph="' + o.id + '">在 星 图 中 展 开</button>';
    }
    acts += '<button class="if-ghost" data-ask="' + o.id + '">就 这 个 问 洛 特</button>';

    var html =
      '<div class="if-hero' + (heroImg ? " has-img" : "") + '">' +
        '<div class="if-hero-txt">' +
          '<div class="if-kicker">' + esc(kicker) + "</div>" +
          '<h2 class="if-title">' + esc(title) + "</h2>" +
          (sub ? '<div class="if-sub">' + esc(sub) + "</div>" : "") +
        "</div>" +
        (heroImg ? '<div class="if-hero-img"><img src="' + heroImg + '" alt=""></div>' : "") +
      "</div>" +
      table(rows) +
      secs +
      cred(o) +
      links(o.id) +
      '<div class="if-acts">' + acts + "</div>";

    return { html: html, color: COLOR[k] || "#1A1A1A" };
  }

  /* ---------- 面板里的 3D 舞台 ---------- */
  var curStage = null;

  /* 服务版看 MODEL_MAP（外部 .glb），单文件版看 MODEL_DATA（内嵌 base64） */
  function hasModelData(id) {
    return !!((window.MODEL_MAP || {})[id] || (window.MODEL_DATA || {})[id]);
  }

  function mountModel(id) {
    curStage = null;
    var st = body.querySelector("#ifStage");
    if (!st || !hasModelData(id)) return;
    curStage = st;
    var msg = st.querySelector(".if-stage-msg");
    var V = window.Viewer3D;

    if (!V || !V.isReady()) {
      if (msg) msg.textContent = "3D 渲染器未就绪";
      return;
    }

    V.mount(st);
    V.loadModel(id, function () {
      if (msg && msg.parentNode) msg.parentNode.removeChild(msg);
    }, function () {
      if (msg) msg.textContent = "模型加载失败：" + id;
    });
  }

  /* ---------- 对外 ---------- */
  function init() {
    if (inited) return;
    inited = true;
    panel = document.getElementById("info");
    body = document.getElementById("ifBody");
    document.getElementById("ifClose").onclick = close;
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && panel.classList.contains("on")) close();
    });
  }

  function bind() {
    body.querySelectorAll(".if-link").forEach(function (n) {
      n.onclick = function () { open(n.getAttribute("data-id")); };
    });
    body.querySelectorAll("[data-go]").forEach(function (n) {
      n.onclick = function () { var h = n.getAttribute("data-go"); close(); C.go(h); };
    });
    body.querySelectorAll("[data-graph]").forEach(function (n) {
      n.onclick = function () { var id = n.getAttribute("data-graph"); close(); C.go("#/graph/" + id); };
    });
    body.querySelectorAll("[data-ask]").forEach(function (n) {
      n.onclick = function () {
        var id = n.getAttribute("data-ask");
        close();
        if (window.Agent) { window.Agent.open(); window.Agent.sayAbout(id); }
      };
    });
  }

  function open(id) {
    if (!inited) init();
    var f = C.find(id);
    if (!f) return;
    curId = id;
    if (window.Agent && window.Agent.close) window.Agent.close();
    var r = render(f);
    panel.style.setProperty("--kc", r.color);
    body.innerHTML = r.html;
    body.scrollTop = 0;
    bind();
    panel.classList.add("on");
    mountModel(id);
  }

  function close() {
    if (!panel) return;
    panel.classList.remove("on");
    if (window.Viewer3D && window.Viewer3D.release) window.Viewer3D.release(curStage);
    curStage = null;
    curId = null;
  }

  window.InfoPanel = {
    open: open,
    close: close,
    isOpen: function () { return !!(panel && panel.classList.contains("on")); },
    current: function () { return curId; }
  };
})();
