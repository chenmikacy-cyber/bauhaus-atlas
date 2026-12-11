/* ===========================================================
   agent.js — 洛特·贝格（Lotte Berg）
   虚构角色 · 1926 年入学 · 纺织工坊
   本地检索底座（离线可用）+ 在线增强开关（需发布上线）
   =========================================================== */
(function () {
  "use strict";

  var C = window.Core;
  var DB = window.DB;

  var panel, logEl, inputEl, quickEl;
  var ctxWork = null;      // 当前浏览的作品 id
  var ctxStory = null;     // 当前浏览的故事 id
  var ctxFrame = null;     // 当前故事分镜
  var lastEntity = null;   // 上一轮谈到的实体（多轮追问用）
  var mode = "local";      // local | online
  var inited = false;

  /* =========================================================
     别名表 —— 已按 db.json 全表核对（修正了原表的 4 处错 ID）
     ========================================================= */
  var ALIAS = {
    /* 建筑 */
    "德绍校舍":"A001","包豪斯校舍":"A001","德绍":"A001","bauhaus building":"A001",
    "号角屋":"A003","大师住宅":"A004","大师之家":"A004",
    "德国馆":"A005","巴塞罗那馆":"A005","barcelona pavilion":"A005",
    "图根哈特住宅":"A006","图根哈特":"A006",
    /* 家具 */
    "瓦西里椅":"F001","b3":"F001","wassily":"F001",
    "巴塞罗那椅":"F002","barcelona chair":"F002",
    "b35":"F003","躺椅":"F003","木条椅":"F004",
    "塞斯卡椅":"F005","cesca":"F005","b32":"F005",
    "b33":"F006","悬臂椅":"F006","b9":"F007","套叠桌":"F007",
    "茶车":"F009","b54":"F009","mr20":"F011","mr 20":"F011",
    "嵌套桌":"F015","三件套":"F015","nesting tables":"F015",
    "图根哈特椅":"F016","mr70":"F016","mr10":"F017","魏森霍夫椅":"F017",
    "布尔诺椅":"F018","brno":"F018","非洲椅":"O002",
    "摇篮":"O006","婴儿摇篮":"O006","wiege":"O006",
    /* 平面 */
    "海报":"G002","展览海报":"G002","字体组合":"G001","模板字体":"G001","通用字体":"G008",
    "黄红蓝":"G009","构成第八号":"G011","构成8号":"G011",
    "鸣叫的机器":"G012","鸟鸣机":"G012","包豪斯场景":"G013","戴面具":"G013","戴面具的图德":"G013",
    "大教堂":"G014","棋具":"G015","国际象棋":"G015","chess":"G015",
    "物影照片":"G016","photogram":"G016","楼梯间":"G017","几个圆":"G018","色彩球":"G019",
    /* 灯具 / 金属 / 纺织 */
    "台灯":"L001","瓦根菲尔德台灯":"L001","吊灯":"L003","床头灯":"L004","坎德姆":"L004",
    "茶壶":"M001","teapot":"M001","热水壶":"M002","果盘":"M005","茶杯":"M006",
    "奶壶":"M007","milk jug":"M007","糖罐":"M008","sugar bowl":"M008",
    "隔断":"T002","地毯":"T003","斯米尔纳":"T003","挂毯":"T005","黑白灰":"T005",
    "提花":"T006","墙挂":"T007","红绿":"T008",
    /* 人物（原表此处有错，已按 db.json 修正） */
    "格罗皮乌斯":"P001","gropius":"P001","迈耶":"P002","密斯":"P003","mies":"P003",
    "伊顿":"P004","itten":"P004","费宁格":"P005","马尔克斯":"P006",
    "克利":"P008","klee":"P008","施莱默":"P009","schlemmer":"P009",
    "康定斯基":"P010","kandinsky":"P010","莫霍利":"P011","moholy":"P011",
    "阿尔伯斯":"P012","albers":"P012","布劳耶":"P013","breuer":"P013",
    "拜耶":"P014","bayer":"P014","冈塔":"P015","施托尔茨":"P015",
    "安妮":"P016","布兰特":"P017","brandt":"P017","瓦根菲尔德":"P018","wagenfeld":"P018",
    "赖希":"P019","康斯穆勒":"P033",
    /* 主题 */
    "基础课":"T01","基础课程":"T01","色彩理论":"T11","色彩":"T11",
    "材料":"T12","材料研究":"T12","钢管":"T12","新排版":"T15",
    "少即是多":"T05","形式追随功能":"T04","性别与纺织":"T18","新女性":"T24","总体艺术":"T03",
    /* 工坊 */
    "木工":"W01","金属":"W02","纺织":"W03","陶瓷":"W04","舞台":"W09","摄影":"W10","建筑系":"W11",
    /* 故事 */
    "自行车把手":"S01","电话订单":"S02","色彩大师":"S03","织布女生":"S05",
    "荷兰人":"S06","对门画家":"S07","政治解职":"S08"
  };
  var ALIAS_KEYS = Object.keys(ALIAS).sort(function (a, b) { return b.length - a.length; });

  /* =========================================================
     工具
     ========================================================= */
  function P(t) { return "<p>" + t + "</p>"; }
  function HL(t) { return '<span class="hl">' + t + "</span>"; }
  function nm(id) {
    var f = C.find(id);
    if (!f) return id;
    return f.o.name || f.o.title || id;
  }
  function link(id, label, sub) {
    return { id: id, label: label || nm(id), sub: sub || "" };
  }
  function shuffle(a) { return a.slice().sort(function () { return Math.random() - 0.5; }); }

  /* =========================================================
     实体匹配：编号 → 别名 → 名称/英文名（最长优先）
     ========================================================= */
  function matchEntity(text) {
    var t = String(text || "").toLowerCase().replace(/[《》「」"'\s]/g, "");

    // 1) 直接输入编号，如 F001 / P013
    var code = String(text || "").trim().toUpperCase().match(/^[A-Z]\d{2,3}$/);
    if (code && C.find(code[0])) return { id: code[0] };

    // 2) 别名（长键优先，避免「色彩」抢「色彩球」）
    for (var i = 0; i < ALIAS_KEYS.length; i++) {
      var k = ALIAS_KEYS[i];
      if (k.length >= 2 && t.indexOf(k.toLowerCase()) >= 0) return { id: ALIAS[k] };
    }

    // 3) 名称 / 英文名
    var best = null, bestLen = 0;
    var pools = [
      ["works", DB.works], ["people", DB.people],
      ["themes", DB.themes], ["stories", DB.stories],
      ["workshops", DB.workshops], ["places", DB.places]
    ];
    pools.forEach(function (p) {
      p[1].forEach(function (o) {
        var names = [o.name, o.title, o.en].filter(Boolean);
        names.forEach(function (n) {
          var s = String(n).replace(/[（(].*?[)）]/g, "").replace(/\s/g, "").toLowerCase();
          s = s.replace(/[《》「」]/g, "");
          if (s.length < 2) return;
          if (t.indexOf(s) >= 0 && s.length > bestLen) {
            bestLen = s.length; best = { k: p[0], id: o.id };
          }
        });
      });
    });
    return best;
  }

  /* 从一句话里揪出所有实体（用于对比）——按它们在句中的位置排序 */
  function allEntities(text) {
    var t = String(text || "").toLowerCase().replace(/[《》「」"'\s]/g, "");
    var found = [];
    ALIAS_KEYS.forEach(function (k) {
      if (k.length >= 2 && idsIndexOf(found, ALIAS[k]) < 0) {
        var pos = t.indexOf(k.toLowerCase());
        if (pos >= 0) found.push({ id: ALIAS[k], pos: pos });
      }
    });
    found.sort(function (a, b) { return a.pos - b.pos; });
    return found.map(function (x) { return x.id; }).filter(function (id) { return !!C.find(id); });
  }
  function idsIndexOf(arr, id) {
    for (var i = 0; i < arr.length; i++) if (arr[i].id === id) return i;
    return -1;
  }

  /* 模糊兜底：按文本与关键词/概念的重叠度找最相关的实体 */
  function fuzzyEntities(text) {
    var t = String(text || "").toLowerCase().replace(/[《》「」"'\s，。、？?]/g, "");
    if (t.length < 2) return [];
    var pool = DB.works.map(function (w) {
      return { id: w.id, name: w.name, kind: "作品 · " + (w.cat || ""),
               hay: String((w.name || "") + (w.en || "") + (w.keywords || "") + (w.concept || "")).toLowerCase() };
    });
    var scored = [];
    pool.forEach(function (o) {
      var sc = 0;
      for (var i = 0; i < t.length - 1; i++) {
        var g = t.substr(i, 2);
        if (o.hay.indexOf(g) >= 0) sc++;
      }
      if (sc > 0) scored.push({ id: o.id, name: o.name, kind: o.kind, sc: sc });
    });
    return scored.sort(function (a, b) { return b.sc - a.sc; }).slice(0, 4);
  }

  /* =========================================================
     各类实体的回答（原文案完整保留）
     ========================================================= */
  function aboutWork(w) {
    var who = C.ids(w.did).map(nm).join("、") || C.shortName(w.designer);
    var cards = [];
    var parts = [];

    parts.push("《" + w.name + "》。" + (who ? who + "，" : "") + (w.year || "") + "。");

    var mat = (w.material || "").split(/[、,，]/)[0];
    if (mat) parts.push("材料是" + mat + "。");

    if (w.concept) parts.push(w.concept);

    var st = DB.stories.filter(function (s) {
      return C.ids(s.wid).indexOf(w.id) >= 0;
    })[0];
    if (st) {
      var body = String(st.body || "");
      var first = body.split(/(?<=。)/)[0] || body.slice(0, 60);
      parts.push("顺带说个事——" + first.replace(/^[，,]\s*/, ""));
      cards.push(link(st.id, st.title, "故事 · " + (st.time || "")));
    }

    if (w.keywords) parts.push("记住这几个词就够了：" + w.keywords + "。");

    var sib = DB.works.filter(function (x) {
      return x.id !== w.id && C.ids(x.workshop)[0] && C.ids(x.workshop)[0] === C.ids(w.workshop)[0];
    })[0];
    if (sib) {
      parts.push("同一间工坊里还有《" + sib.name + "》，可以连着看。");
      cards.push(link(sib.id, sib.name, "同工坊 · " + (sib.year || "")));
    }
    C.ids(w.did).slice(0, 1).forEach(function (p) {
      cards.push(link(p, nm(p), "设计师"));
    });
    C.ids(w.themes).slice(0, 2).forEach(function (t) {
      cards.push(link(t, nm(t), "主题"));
    });

    return { html: parts.map(P).join(""), cards: cards.slice(0, 4) };
  }

  function aboutPerson(p) {
    var parts = [], cards = [];
    parts.push(p.name + (p.en ? "（" + p.en + "）" : "") + "，" + (p.life || "") + "，" + (p.nation || "") + "。");
    if (p.role) parts.push("身份是" + p.role + "。");
    if (p.bh) parts.push("在包豪斯：" + p.bh + "。");
    if (p.bio) {
      var bio = String(p.bio);
      parts.push(bio.length > 150 ? bio.slice(0, 148) + "……" : bio);
    }
    if (p.thought) parts.push("他自己的说法是——" + p.thought);

    C.ids(p.wid).slice(0, 3).forEach(function (w) {
      cards.push(link(w, nm(w), "代表作"));
    });
    var rel = DB.relations.filter(function (r) { return r.a === p.id || r.b === p.id; })[0];
    if (rel) {
      var other = rel.a === p.id ? rel.b : rel.a;
      parts.push("他和" + nm(other) + "的关系是「" + rel.type + "」" +
        (rel.period ? "（" + rel.period + "）" : "") + "。");
      cards.push(link(other, nm(other), rel.type));
    }
    return { html: parts.map(P).join(""), cards: cards.slice(0, 4) };
  }

  function aboutTheme(t) {
    var parts = [], cards = [];
    parts.push("「" + t.name + "」" + (t.de ? "（" + t.de + "）" : "") + "。");
    if (t.def) parts.push(t.def);
    if (t.manifest) parts.push("具体怎么做的：" + t.manifest);
    if (t.misread) parts.push("不过有一点常被搞错——" + t.misread);

    DB.works.filter(function (w) { return C.ids(w.themes).indexOf(t.id) >= 0; })
      .slice(0, 3).forEach(function (w) { cards.push(link(w.id, w.name, "相关作品")); });
    return { html: parts.map(P).join(""), cards: cards.slice(0, 3) };
  }

  function aboutStory(s) {
    var parts = [], cards = [];
    var body = String(s.body || "");
    var sents = body.split(/(?<=。)/).filter(function (x) { return x.trim(); });
    parts.push("「" + s.title + "」——" + (s.time || "") + "，" + (s.place || "") + "。");
    parts.push(sents.slice(0, 3).join(""));
    if (s.basis) parts.push("这段不是我编的：" + s.basis);
    if (s.cred === "中" || s.cred === "低") {
      parts.push("不过可信度只到「" + s.cred + "」——当事人回忆和后来转述之间，总会走样。");
    }
    C.ids(s.wid).slice(0, 2).forEach(function (w) { cards.push(link(w, nm(w), "故事里的作品")); });
    return { html: parts.map(P).join(""), cards: cards.slice(0, 3) };
  }

  function aboutWorkshop(k) {
    var parts = [], cards = [];
    parts.push(k.name + (k.de ? "（" + k.de + "）" : "") + "，" + (k.period || "") + "，" + (k.place || "") + "。");
    if (k.art) parts.push("师傅：" + k.art + "。");
    if (k.course) parts.push("怎么教：" + k.course);
    if (k.style) parts.push(k.style);
    C.ids(k.wid).slice(0, 3).forEach(function (w) { cards.push(link(w, nm(w), "工坊出品")); });
    return { html: parts.map(P).join(""), cards: cards.slice(0, 3) };
  }

  function aboutPlace(b) {
    var parts = [], cards = [];
    parts.push(b.name + (b.de ? "（" + b.de + "）" : "") + "，" + (b.city || "") + "。");
    if (b.year) parts.push(b.year + "。");
    if (b.arch) parts.push("建筑师：" + b.arch + "。");
    if (b.feature) parts.push(b.feature);
    if (b.now) parts.push("现在：" + b.now);
    return { html: parts.map(P).join(""), cards: cards.slice(0, 2) };
  }

  /* 时间轴上的单条事件：年月 + 类别 + 地点 → 发生了什么 → 它后来牵出了什么 */
  var EV_LEADS = [
    "后来的影响——",
    "它真正动到的地方——",
    "这一条改了什么——",
    "再往深一层看——",
    "余波是——",
    "往后看才明白——"
  ];
  function evLead(id) {
    var s = String(id || ""), h = 0, i;
    for (i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 9973;
    return EV_LEADS[h % EV_LEADS.length];
  }

  function aboutEvent(e) {
    var parts = [], cards = [];
    var head = e.date || (e.year ? e.year + "年" : "");
    var meta = [e.cat, e.place].filter(function (x) { return x; }).join(" · ");
    parts.push("「" + e.title + "」" + (head ? "——" + head : "") + (meta ? "，" + meta : "") + "。");
    if (e.desc) parts.push(e.desc);
    if (e.meaning) parts.push(evLead(e.id) + e.meaning);

    C.ids(e.pid).slice(0, 3).forEach(function (p) { cards.push(link(p, nm(p), "当事人")); });
    C.ids(e.plid).slice(0, 2).forEach(function (b) { cards.push(link(b, nm(b), "地点")); });

    var same = DB.timeline.filter(function (x) { return x.year === e.year && x.id !== e.id; });
    if (same.length) {
      parts.push("同年还记着 " + same.length + " 件，往下翻能看到。");
    }
    return { html: parts.map(P).join(""), cards: cards.slice(0, 3) };
  }

  function aboutAny(id) {
    var f = C.find(id);
    if (!f) return { html: P("我没找到这一条。"), cards: [] };
    var r;
    if (f.k === "works") r = aboutWork(f.o);
    else if (f.k === "people") r = aboutPerson(f.o);
    else if (f.k === "themes") r = aboutTheme(f.o);
    else if (f.k === "stories") r = aboutStory(f.o);
    else if (f.k === "workshops") r = aboutWorkshop(f.o);
    else if (f.k === "places") r = aboutPlace(f.o);
    else if (f.k === "timeline") r = aboutEvent(f.o);
    else return { html: P("这条我还没整理好。"), cards: [] };
    r.tag = "data";
    r.cred = f.o.cred || "";
    r.src = C.KINDLABEL[f.k] || "";
    return r;
  }

  /* =========================================================
     新增能力：对比 / 谁设计 / 年份
     ========================================================= */
  function compareTwo(idA, idB) {
    var fa = C.find(idA), fb = C.find(idB);
    if (!fa || !fb || idA === idB) return null;
    var A = fa.o, B = fb.o;
    var na = A.name || A.title, nb = B.name || B.title;
    var rows = [];
    if (fa.k === "works" && fb.k === "works") {
      if (A.year || B.year) rows.push("年代——《" + na + "》" + (A.year || "未详") + "；《" + nb + "》" + (B.year || "未详") + "。");
      var pa = C.ids(A.did).map(nm).join("、"), pb = C.ids(B.did).map(nm).join("、");
      if (pa || pb) rows.push("作者——" + (pa || "未详") + " / " + (pb || "未详") + "。");
      if (A.material || B.material) {
        rows.push("材料——" + (A.material || "未详").split(/[、,，]/)[0] + " / " + (B.material || "未详").split(/[、,，]/)[0] + "。");
      }
      if (A.concept) rows.push("《" + na + "》的思路是：" + A.concept);
      if (B.concept) rows.push("《" + nb + "》则是：" + B.concept);
    } else {
      rows.push(na + "：" + (A.concept || A.bio || A.role || A.def || A.bh || ""));
      rows.push(nb + "：" + (B.concept || B.bio || B.role || B.def || B.bh || ""));
    }
    return {
      html: P("您把" + HL(na) + "和" + HL(nb) + "放一块儿了——正好能看出两条不同的路。") + rows.map(P).join(""),
      cards: [link(idA, na, C.KINDLABEL[fa.k]), link(idB, nb, C.KINDLABEL[fb.k])],
      tag: "data"
    };
  }

  function resolveTarget() {
    var hit = matchEntity(lastEntity || "") || (lastEntity && C.find(lastEntity));
    if (hit) return hit.id;
    if (ctxWork && C.find(ctxWork)) return ctxWork;
    return null;
  }

  /* =========================================================
     意图（原文案完整保留 + 新分支）
     ========================================================= */
  function reply(text) {
    var t = String(text || "").trim();
    if (!t) return { html: P("您说？"), cards: [] };
    var lower = t.toLowerCase();

    /* --- 自我介绍 --- */
    if (/你是谁|你叫什么|介绍一下你自己|你是干什么/.test(t)) {
      return {
        html: P("洛特·贝格，这个图鉴里的讲解角色。") +
          P("图鉴里每件作品都有条目：谁在什么年代做的、用什么材料、解决什么问题、当时有过什么争议。您问哪一件，我就把那几条讲清楚。") +
          P("「1926 年在德绍念书」是给讲解用的角色设定；讲的内容来自档案和公开资料，能对着条目核。"),
        cards: [link("F001", "瓦西里椅", "从这儿开始"), link("T01", "基础课程", "主题")]
      };
    }

    if (/谢谢|多谢|感谢/.test(t)) {
      return { html: P("不客气。还有想看的，随时说作品名就行。"), cards: [] };
    }

    /* --- 对比（新增） --- */
    if (/区别|不同|对比|比较|哪个更|有什么不一样/.test(t)) {
      var ids = allEntities(t);
      if (ids.length >= 2) {
        var r = compareTwo(ids[0], ids[1]);
        if (r) return r;
      }
    }

    /* --- 谁设计 / 作者（新增） --- */
    if (/谁设计|谁做|设计者|作者是谁|是谁设计的|设计师是谁/.test(t)) {
      var tid = resolveTarget();
      var f = tid && C.find(tid);
      if (f && f.k === "works") {
        var who = C.ids(f.o.did).map(nm).join("、") || C.shortName(f.o.designer || "");
        return {
          html: P("《" + f.o.name + "》是" + HL(who || "图鉴里没写具体人名") + "做的" +
            (f.o.year ? "，时间记的是" + f.o.year : "") + "。"),
          cards: C.ids(f.o.did).map(function (p) { return link(p, nm(p), "设计师"); }),
          tag: "data"
        };
      }
    }

    /* --- 年份 / 时间（新增） --- */
    if (/哪一年|哪年|什么时候|何时|年代|年份/.test(t)) {
      var tid2 = resolveTarget();
      var f2 = tid2 && C.find(tid2);
      if (f2) {
        var yr = f2.o.year || f2.o.time || f2.o.period || "图鉴里没写明确的年份";
        return { html: P((f2.o.name || "") + "对应的时间是" + HL(yr) + "。"), cards: [], tag: "data" };
      }
    }

    /* --- 明确的实体 --- */
    var hit = matchEntity(t);
    /* 「钢管」在别名表里挂在材料研究（T12）下，但访客问的通常是材料本身，
       这时让下面的钢管分支接住，别拿主题条目糊过去 */
    if (hit && hit.id === "T12" && /钢管|弯管|一根管子/.test(t)) hit = null;
    if (hit) {
      lastEntity = hit.id;
      var base = aboutAny(hit.id);
      var tail = "";
      var hk = hit.k || (C.find(hit.id) || {}).k;
      if (hk === "works") tail = "要不要我讲讲它和" + nm(C.ids(C.find(hit.id).o.themes)[0] || "T12") + "的关系？";
      else if (hk === "people") tail = "他做的那些东西，您想先看哪一件？";
      else if (hk === "themes") tail = "这个题目底下还挂着几件作品，我列给您了。";
      if (tail) base.html += P('<span style="color:#8C8A83;font-size:11.5px">' + tail + "</span>");
      return base;
    }

    /* --- 材料 / 钢管 --- */
    if (/材料|钢管|钢|弯管|金属/.test(t)) {
      var steel = DB.works.filter(function (w) {
        return /钢管|钢/.test((w.material || "") + (w.keywords || "") + (w.name || ""));
      }).slice(0, 4);
      return {
        html: P("钢管这件事，1925 年之后才真正被我们当回事。") +
          P("在那之前，椅子腿一定是木头的——因为" + HL("木头能承重") + "。可自行车把手早就在用弯钢管了：一根管子，比四条实木腿更硬，还更轻。") +
          P("布劳耶把这个念头搬进工坊，做出第一把没有后腿的椅子。密斯后来把它推到了极致——悬臂、连续、一根管子到底。") +
          P("代价是：那几年的钢管家具，坐上去会" + HL("微微发颤") + "。我们当时觉得那是缺点。"),
        cards: steel.map(function (w) { return link(w.id, w.name, "钢管"); })
      };
    }

    /* --- 色彩 --- */
    if (/颜色|色彩|红黄蓝|配色|色/.test(t)) {
      return {
        html: P("我们被要求先忘掉" + HL("「好看的颜色」") + "，只处理三件事：色相、明度、纯度。") +
          P("康定斯基在墙上贴满色卡，让人闭着眼睛去" + HL("听") + "颜色——他说黄色是尖锐的，蓝色是下沉的。克利就在旁边笑。") +
          P("这套训练的结果，您在今天任何一张包豪斯海报上都看得到：三原色 + 黑 + 白，绝不多加一种。"),
        cards: [link("T11", "色彩理论", "主题"), link("G009", "《黄·红·蓝》", "作品"), link("G010", "《Senecio》", "作品")]
      };
    }

    /* --- 光 / 灯 --- */
    if (/灯|光|照明/.test(t)) {
      var lamps = DB.works.filter(function (w) { return /灯/.test(w.cat || ""); });
      return {
        html: P("灯是包豪斯最" + HL("诚实") + "的一类东西——它没法装饰，只能解决「光从哪儿来」。") +
          P("瓦根菲尔德的台灯把这件事说得很清楚：圆盘底座、一根杆、一个半球罩。没有一处是多余的，也没有一处是可以省的。") +
          P("莫霍利-纳吉更进一步，把光本身当材料，做了那个会转的「光-空间调制器」。"),
        cards: lamps.slice(0, 4).map(function (w) { return link(w.id, w.name, w.year || ""); })
      };
    }

    /* --- 建筑 --- */
    if (/建筑|房子|校舍|住宅/.test(t)) {
      var arch = DB.works.filter(function (w) { return /建筑/.test(w.cat || ""); });
      return {
        html: P("德绍那栋校舍，1926 年 12 月启用。第一次走进去，我注意的是" + HL("玻璃") + "——整面墙都是玻璃，工坊里的人从街上就能看见。") +
          P("格罗皮乌斯要的就是这个：让" + HL("做工这件事被看见") + "。") +
          P("体块按功能咬合，三个翼各干各的，转角那个玻璃楼梯塔是唯一「抒情」的地方。"),
        cards: arch.slice(0, 4).map(function (w) { return link(w.id, w.name, w.year || ""); })
      };
    }

    /* --- 纺织 --- */
    if (/纺织|织物|挂毯|地毯|布/.test(t)) {
      return {
        html: P("纺织工坊是唯一一个" + HL("女性占多数") + "的工坊，也是当年最不被当回事的工坊。") +
          P("可它教的东西最实在：经线、纬线、张力。一根线绷不紧，整块布就废了。") +
          P("冈塔·施特尔茨把抽象画的语言搬进了织机——她说，一幅挂毯和一个色块构成，是同一件事的两种材料。"),
        cards: [link("W03", "纺织工坊", "工坊"), link("T005", "挂毯《黑-白-灰》", "作品"), link("T008", "挂毯《红绿》", "作品")]
      };
    }

    /* --- 故事 --- */
    if (/故事|趣闻|八卦|轶事|有什么好玩的/.test(t)) {
      var pool = DB.stories.filter(function (s) {
        return !ctxWork || C.ids(s.wid).indexOf(ctxWork) >= 0;
      });
      if (!pool.length) pool = DB.stories;
      var s = shuffle(pool)[0];
      lastEntity = s.id;
      var r = aboutStory(s);
      r.html = P('<span style="color:#8C8A83;font-size:11.5px">那我讲一个。</span>') + r.html;
      r.tag = "voice";
      r.based = !!s.basis;
      return r;
    }

    /* --- 推荐 / 探索 --- */
    if (/推荐|还有什么|看看|探索|下一步|不知道看什么|从哪/.test(t)) {
      var target = ctxWork || (lastEntity && C.find(lastEntity) && C.find(lastEntity).k === "works" ? lastEntity : null);
      if (target) {
        var w = DB.works.filter(function (x) { return x.id === target; })[0];
        if (w) {
          var rel = C.relatedGroups(w);
          return {
            html: P("从《" + w.name + "》往外走，有几条路：") +
              P("· 往" + HL("人") + "走——做它的人是怎么想的；<br>· 往" + HL("工坊") + "走——它是被怎么做出来的；<br>· 往" + HL("理念") + "走——它到底在回应什么问题。") +
              P("我把最近的几个入口放在下面了。点一下就能跳过去。"),
            cards: rel.slice(0, 4).map(function (x) { return link(x.id, x.title, x.sub); })
          };
        }
      }
      return {
        html: P("如果从零开始，" + HL("瓦西里椅") + "是最合适的入口——材料、工艺、争议三样都齐。") +
          P("看完椅子，往" + HL("德绍校舍") + "走，您会明白那些椅子是被放在什么样的房子里。") +
          P("要是想快一点，直接去「关联星图」，从那件东西往外拽。"),
        cards: [link("F001", "瓦西里椅", "起点"), link("A001", "包豪斯德绍校舍", "建筑"), link("S01", "一根自行车把手", "故事")]
      };
    }

    /* --- 时间 / 历史 --- */
    if (/时间|哪一年|年表|历史|年代|什么时候/.test(t)) {
      var tl = DB.timeline.slice(0, 5);
      return {
        html: P("包豪斯只有十四年，1925 年从魏玛搬到德绍，1932 年又被赶到柏林，1933 年关门。") +
          P("真正属于「包豪斯」的时间，短得像一个学期。") +
          P("我把开头几年列在下面——您看，从建校到第一次大展，只隔了四年。"),
        cards: tl.map(function (e) { return link(e.id, e.date + " " + e.title, e.cat); })
      };
    }

    /* --- 追问「为什么 / 怎么」→ 结合上下文 --- */
    if (/为什么|怎么|如何|凭什么/.test(t)) {
      var tid3 = resolveTarget();
      var cw = tid3 && C.find(tid3);
      if (cw && cw.k === "works") {
        return {
          html: P("您问的是《" + cw.o.name + "》。") +
            P("它要解决的问题是：" + (cw.o.rel || cw.o.concept || "")) +
            P("做法上——" + (cw.o.concept || "")) +
            (cw.o.keywords ? P("形式上的关键词：" + cw.o.keywords + "。") : ""),
          cards: C.ids(cw.o.themes).slice(0, 2).map(function (x) { return link(x, nm(x), "背后的理念"); })
        };
      }
    }

    /* --- 上下文兜底：它 / 这个 --- */
    var tid4 = resolveTarget();
    if (tid4 && /它|这个|这件|这椅子|这灯/.test(t)) {
      var hit4 = C.find(tid4);
      if (hit4) return aboutAny(tid4);
    }

    /* --- 模糊兜底（新增）：给最相关的几件，而不是干巴巴的不懂 --- */
    var fuzzy = fuzzyEntities(t);
    if (fuzzy.length) {
      return {
        html: P("我不太确定您指的是哪一件。按您说的这几个字，最挨得上的大概是下面这些——") +
          P('<span style="color:#8C8A83;font-size:11.5px">点一下我就展开讲。</span>'),
        cards: fuzzy.map(function (h) { return link(h.id, h.name, h.kind); }),
        tag: "data"
      };
    }

    /* --- 完全兜底 --- */
    return {
      html: P("这句我没接住。") +
        P("我能讲的是图鉴里的条目：" + HL("作品") + "（年代、材料、工艺、争议）、" + HL("人物") + "（生平与在包豪斯做过什么）、" + HL("工坊") + "（怎么教、怎么产）、" + HL("故事") + "。") +
        P("直接说一件东西的名字最省事，比如「瓦西里椅」「嵌套桌」「B54 茶车」「德绍校舍」；也可以问「钢管为什么重要」「嵌套桌为什么省空间」。"),
      cards: [link("F001", "瓦西里椅", "试试这个"), link("F015", "嵌套桌", "试试这个"), link("T12", "材料研究", "主题")]
    };
  }

  /* =========================================================
     档案片段：把图鉴里的真实数据喂给大模型，让它有据可依、不瞎编
     ========================================================= */
  function brief(id) {
    var f = C.find(id);
    if (!f) return "";
    var o = f.o;
    var label = C.KINDLABEL[f.k] || f.k;
    var s = "【" + label + "·" + id + "】" + (o.name || o.title || id);
    if (o.en) s += "（" + o.en + "）";
    if (o.year) s += "　年份：" + o.year;
    if (o.designer) s += "　设计者：" + C.shortName(o.designer);
    if (o.arch) s += "　建筑师：" + o.arch;
    if (o.role) s += "　身份：" + o.role;
    if (o.life) s += "　生卒：" + o.life;
    if (o.material) s += "　材料：" + o.material;
    if (o.concept) s += "　理念：" + o.concept;
    if (o.def) s += "　定义：" + o.def;
    if (o.bio) s += "　生平：" + String(o.bio).slice(0, 150);
    if (o.bh) s += "　在包豪斯：" + o.bh;
    if (o.feature) s += "　特点：" + o.feature;
    if (o.keywords) s += "　关键词：" + o.keywords;
    if (o.cred) s += "　（可信度：" + o.cred + "）";
    return s.slice(0, 460);
  }

  function collectBriefs(text) {
    var ids = [];
    function add(id) { if (id && C.find(id) && ids.indexOf(id) < 0 && ids.length < 6) ids.push(id); }
    var m = matchEntity(text);
    if (m) add(m.id);
    allEntities(text).forEach(add);
    if (ctxWork) add(ctxWork);
    if (lastEntity) add(lastEntity);
    return ids.map(brief);
  }

  /* =========================================================
     在线增强接口 —— 有 Key 即可用，失败自动降级回本地
     ========================================================= */
  function cloudReady() {
    return !!(window.AgentCloud && window.AgentCloud.available && window.AgentCloud.available());
  }
  /* 站内已替访客备好通道：云服务托管 或 构建时内置 Key */
  function siteReady() {
    if (!window.AgentCloud) return false;
    return !!(window.AgentCloud.cloud && window.AgentCloud.cloud()) ||
      !!(window.AgentCloud.builtin && window.AgentCloud.builtin());
  }
  function setMode(m) {
    if (m === "online" && !cloudReady()) {
      pushMsg("bot", P('<span style="color:#8C8A83;font-size:11.5px">在线要先有一把千问 API Key——点顶栏的「连接洛特」填进去就行。先给您切回本地，本地回答照常。</span>'));
      m = "local";
    }
    mode = (m === "online") ? "online" : "local";
    var b = document.getElementById("agMode");
    if (b) {
      b.textContent = mode === "online" ? "在线" : "本地";
      b.classList.toggle("on", mode === "online");
      b.title = mode === "online" ? "当前：千问在线（点此切回本地）" : (cloudReady() ? "当前：本地（点此切到千问在线）" : "当前：本地（点此设置千问 API Key）");
    }
    return mode;
  }
  function toggleMode() {
    if (mode === "local" && !cloudReady()) { openSetup(); return; }
    setMode(mode === "local" ? "online" : "local");
  }

  /* ---------- 千问 Key 设置面板 ---------- */
  function syncSetupBtn() {
    var b = document.getElementById("agSetupBtn");
    if (!b) return;
    var cloud = !!(window.AgentCloud && AgentCloud.cloud && AgentCloud.cloud());
    var site = siteReady();
    var ready = cloudReady();
    b.classList.toggle("need", !ready);
    b.textContent = site ? "站内已接通" : (ready ? "在线已连接" : "连接洛特");
    b.title = site
      ? "本站已内置模型通道，访客打开即用，不用填 Key（点此看详情）"
      : (ready ? "千问在线已连接（点此换 Key 或改模型）" : "填入千问 API Key，让洛特真正开口回答");
  }
  function openSetup() {
    var box = document.getElementById("agSetup");
    if (!box) return;
    var inp = document.getElementById("agKey");
    var sel = document.getElementById("agModel");
    var cloud = !!(window.AgentCloud && AgentCloud.cloud && AgentCloud.cloud());
    var site = siteReady();
    if (window.AgentCloud) {
      if (inp) inp.value = site ? "" : window.AgentCloud.getKey();
      if (sel) sel.value = window.AgentCloud.getModel();
    }
    var lead = document.getElementById("agSetupLead");
    if (lead) {
      lead.innerHTML = cloud
        ? "本站已经<b>内置了模型通道</b>，访客打开就能和洛特直接聊，不用填任何 Key。<br>这一栏只用来确认通道是否正常；Key 不在网页里，也不在访客的浏览器里。"
        : (site
          ? "本站已经<b>替所有访客备好了 Key</b>，打开就能和洛特直接聊，谁都不用填。<br>这一栏只用来确认通道是否正常——网站额度由站长承担。"
          : "填上你自己的<b>千问 API Key</b>，洛特就不背条目了——她会用 1926 年那个纺织工坊女生的口吻，现想现答，还会顶嘴。");
    }
    var card = box.querySelector(".ag-setup-card");
    if (card) card.classList.toggle("cloud-mode", site);
    var st = document.getElementById("agKeyState");
    if (st) {
      st.style.color = "";
      if (site) {
        st.style.color = "#3A6B35";
        st.textContent = cloud
          ? "站内通道已连接 · 访客无需配置，提问走的是网站自己的额度"
          : "站内 Key 已内置 · 访客无需配置，提问走的是站长的额度";
      } else {
        var saved = window.AgentCloud && window.AgentCloud.getKey();
        st.textContent = saved
          ? "已保存 Key（" + window.AgentCloud.maskKey(saved) + "，只存在这台设备的浏览器里）"
          : "未配置 Key — 填好后洛特才能开口说话";
      }
    }
    box.classList.add("on");
    setTimeout(function () { if (inp) inp.focus(); }, 200);
  }
  function closeSetup() {
    var box = document.getElementById("agSetup");
    if (box) box.classList.remove("on");
  }
  function saveKey() {
    if (!window.AgentCloud) return;
    var inp = document.getElementById("agKey");
    var sel = document.getElementById("agModel");
    var k = window.AgentCloud.cleanKey(inp ? inp.value : "");
    if (k.length <= 10) {
      var st0 = document.getElementById("agKeyState");
      if (st0) { st0.style.color = "var(--red)"; st0.textContent = "Key 看起来太短了，检查有没有复制全（一般以 sk- 开头，四十多位）"; }
      return;
    }
    window.AgentCloud.setKey(k);
    if (sel) window.AgentCloud.setModel(sel.value);
    closeSetup();
    setMode("online");
    syncSetupBtn();
    pushMsg("bot", P("好，连上了。" ) + P('<span style="color:#8C8A83;font-size:11.5px">现在走的是千问在线，我的话是现想的、不是背条目。史实我还是照着图鉴说——您随时可以点回「本地」，断网也能聊。要是第一句就报错，点顶栏「连接洛特」里的「测试连接」，它会直接告诉是 Key、额度还是地域的问题。</span>'));
  }
  function clearKey() {
    if (!window.AgentCloud) return;
    window.AgentCloud.setKey("");
    setMode("local");
    var inp = document.getElementById("agKey");
    if (inp) inp.value = "";
    var st = document.getElementById("agKeyState");
    if (st) { st.style.color = ""; st.textContent = "已清除 Key — 回到本地模式"; }
    syncSetupBtn();
  }
  function testKey() {
    if (!window.AgentCloud) return;
    var inp = document.getElementById("agKey");
    var sel = document.getElementById("agModel");
    var k = inp ? inp.value.trim() : "";
    if (k.length > 10) window.AgentCloud.setKey(k);
    if (sel) window.AgentCloud.setModel(sel.value);
    var st = document.getElementById("agKeyState");
    var btn = document.getElementById("agSetupTest");
    if (st) st.textContent = "正在测试连接…";
    if (btn) { btn.disabled = true; btn.textContent = "测试中"; }
    window.AgentCloud.test(function (r) {
      if (btn) { btn.disabled = false; btn.textContent = "测试连接"; }
      if (st) {
        st.textContent = r.message;
        st.style.color = r.ok ? "#3A6B35" : "var(--red)";
      }
      /* 通了就直接换档，省得用户再点一次 */
      if (r.ok) { setMode("online"); syncSetupBtn(); }
    });
  }

  function contextPayload(text) {
    return {
      ctxWork: ctxWork,
      ctxStory: ctxStory,
      ctxFrame: ctxFrame,
      lastEntity: lastEntity,
      briefs: collectBriefs(text || ""),
      recent: logEl ? Array.prototype.slice.call(logEl.querySelectorAll(".msg")).slice(-6).map(function (m) {
        return { who: m.classList.contains("me") ? "me" : "bot", text: (m.querySelector(".bubble") || m).textContent.slice(0, 240) };
      }) : []
    };
  }

  /* =========================================================
     界面（原文案完整保留）
     ========================================================= */
  function bubble(role, html) {
    var m = C.el("div", "msg" + (role === "me" ? " me" : ""));
    m.innerHTML = '<div class="av' + (role === "me" ? "" : " av-portrait") + '">' + (role === "me" ? "我" : "") + "</div>" +
      '<div class="bubble">' + html + "</div>";
    return m;
  }

  function pushMsg(role, html) {
    var m = bubble(role, html);
    logEl.appendChild(m);
    logEl.scrollTop = logEl.scrollHeight;
    return m;
  }

  /* 在线回答里的年份跟档案核一遍。
     只看「这句话里只有一个年份」的情形：把句子里带 .year 的实体（作品/地点/事件）找出来，
     取离这个年份最近的一个，如果它的档案年份里没有这个数字，就追加一行灰字提醒。
     宁漏不误——只提醒，不改写模型的话。人物不算，生卒年不是主张年份。 */
  function yearCheck(text) {
    var warns = [];
    String(text || "").split(/[。！？；\n]/).forEach(function (s) {
      var yrs = String(s).match(/1[89]\d{2}/g);
      if (!yrs) return;
      var uniq = [];
      yrs.forEach(function (y) { if (uniq.indexOf(y) < 0) uniq.push(y); });
      if (uniq.length !== 1) return;
      var yAt = s.indexOf(uniq[0]);
      var best = null, bestD = 1e9;
      allEntities(s).forEach(function (id) {
        var f = C.find(id);
        if (!f || !f.o || !f.o.year) return;
        var own = String(f.o.year).match(/1[89]\d{2}/g);
        if (!own) return;
        var name = String(nm(id) || "").split(" / ")[0];
        var at = s.indexOf(name);
        if (at < 0) return;
        var d = Math.abs(at - yAt);
        if (d < bestD) { bestD = d; best = { name: name, own: own }; }
      });
      if (!best || best.own.indexOf(uniq[0]) >= 0) return;
      /* 只在「把年代说错」时提醒：年份落在档案年份附近（±12 年）或更早；
         晚很多年的多是「后来被重新生产」这类正当说法，不打扰。 */
      var say = Number(uniq[0]);
      var nums = best.own.map(Number);
      var near = nums.some(function (n) { return Math.abs(n - say) <= 12; });
      if (!near && !(say < Math.min.apply(null, nums))) return;
      warns.push({ said: uniq[0], name: best.name, own: best.own[0] });
    });
    if (!warns.length) return "";
    var w = warns[0];
    return '<div class="msg-note">条目里「' + C.esc(w.name) + '」记的是 ' + w.own +
      ' 年；上面那个 ' + w.said + ' 年是我说岔了，以条目为准。</div>';
  }

  function pushAnswer(res) {
    var tag = "";
    if (res.tag === "data") {
      tag = '<div class="msg-tag data">图 鉴 数 据' +
        (res.src ? " · " + res.src : "") +
        (res.cred ? " · 可 信 度 " + res.cred : "") + "</div>";
    } else if (res.tag === "voice") {
      tag = res.based
        ? '<div class="msg-tag voice based">讲 解 · 有 图 鉴 依 据</div>'
        : '<div class="msg-tag voice">讲 解 · 含 背 景 补 充</div>';
    } else if (res.tag === "cloud") {
      tag = '<div class="msg-tag data" title="这条是模型当场生成的，不是档案条目；年份、人名、件数可能有出入。">在 线 增 强</div>';
    }
    var html = tag + res.html + (res.note || "");
    var m = pushMsg("bot", html);
    if (res.cards && res.cards.length) {
      var b = m.querySelector(".bubble");
      res.cards.forEach(function (c) {
        var n = C.el("div", "cardlink", C.esc(c.label) + (c.sub ? "<small>" + C.esc(c.sub) + "</small>" : ""));
        n.onclick = function () {
          var f = C.find(c.id);
          if (!f) return;
          if (f.k === "works") C.go("#/catalog/" + c.id);
          else sayAbout(c.id);
        };
        b.appendChild(n);
      });
      logEl.scrollTop = logEl.scrollHeight;
    }
  }

  function typing() {
    var m = C.el("div", "msg");
    m.innerHTML = '<div class="av av-portrait"></div><div class="bubble"><div class="typing"><i></i><i></i><i></i></div></div>';
    logEl.appendChild(m);
    logEl.scrollTop = logEl.scrollHeight;
    return m;
  }

  /* 客厅里描述"怎么摆" → 交给 roomgen.js 重搭一套，洛特再回一段解释。
     只有 3D 客厅真的挂起来了才接管，WebGL 不可用时仍然走普通问答。 */
  function buildRoom(gen, text) {
    var tp = typing();
    var finish = function (g) {
      tp.remove();
      if (window.RoomLayout) window.RoomLayout.apply(g.items);
      var cards = (g.ids || []).slice(0, 3).map(function (id) {
        var f = C.find(id);
        return link(id, nm(id), f ? (C.KINDLABEL[f.k] || "") : "");
      });
      pushAnswer({ html: g.html, cards: cards, tag: "voice" });
    };
    /* 配了 Key 就先让模型读懂抽象描述，位置照样由本地求解 */
    if (mode === "online" && cloudReady() && window.AgentCloud && AgentCloud.plan) {
      AgentCloud.plan(text, function (ok, plan) {
        var g = null;
        if (ok) { try { g = window.RoomGen.fromPlan(plan); } catch (e) { g = null; } }
        finish(g || gen);
      });
      return;
    }
    setTimeout(function () { finish(gen); }, 460 + Math.random() * 240);
  }

  function ask(text) {
    if (!text.trim()) return;
    pushMsg("me", C.esc(text));
    inputEl.value = "";

    if (window.App && App.view === "home" && window.RoomGen && window.RoomLayout && window.RoomLayout.ready()) {
      var gen = null;
      try { gen = window.RoomGen.handle(text); } catch (e) { gen = null; }
      if (gen) { buildRoom(gen, text); return; }
    }

    var tp = typing();

    if (mode === "online" && cloudReady()) {
      window.AgentCloud.ask(text, contextPayload(text), function (ok, res) {
        tp.remove();
        if (ok && res && res.text) {
          /* 把纯文本回答分段，并自动挂上回答里提到的实体卡片（不靠模型输出格式） */
          var paras = String(res.text).split(/\n{1,}/).filter(function (x) { return x.trim(); });
          var html = paras.map(function (x) { return P(C.esc(x)); }).join("");
          var ids = allEntities(res.text);
          if (!ids.length) { var hm = matchEntity(res.text); if (hm) ids.push(hm.id); }
          var cards = ids.slice(0, 4).map(function (id) {
            var f = C.find(id);
            return link(id, nm(id), f ? (C.KINDLABEL[f.k] || "") : "");
          });
          pushAnswer({ html: html, cards: cards, tag: "cloud", note: yearCheck(res.text) });
          /* 记住回答里谈到的实体，供下一轮追问 */
          if (ids.length) lastEntity = ids[0];
        } else {
          var local = reply(text);
          if (!local.tag) local.tag = "voice";
          pushAnswer(local);
          pushMsg("bot", P('<span style="color:#8C8A83;font-size:11.5px">在线没连上' + ((res && res.error) ? "（" + C.esc(res.error) + "）" : "") + '，先用本地回答顶上。点顶栏「连接洛特」可以重填 Key，并用「测试连接」直接看到原因。</span>'));
        }
      });
      return;
    }

    var res = reply(text);
    if (!res.tag) res.tag = "voice";
    setTimeout(function () {
      tp.remove();
      pushAnswer(res);
    }, 420 + Math.random() * 320);
  }

  function sayAbout(id) {
    var res = aboutAny(id);
    pushAnswer(res);
  }

  function setQuick() {
    quickEl.innerHTML = "";
    var inRoom = !!(window.App && App.view === "home");
    if (inputEl) inputEl.placeholder = inRoom ? "说说您想要什么样的客厅，我来摆…" : "问她点什么…";
    var qs = inRoom
      ? ["帮我布置一个阅读角", "摆两把瓦西里椅，围着一张圆桌", "布置成展厅，墙上挂三幅画", "清空客厅"]
      : ctxWork
        ? ["它为什么这么设计", "设计师是谁", "讲个相关的故事", "还有什么相关的"]
        : ["你是谁", "钢管为什么重要", "讲个故事", "从哪儿开始看"];
    qs.forEach(function (q) {
      var b = C.el("button", null, q);
      b.onclick = function () { ask(q); };
      quickEl.appendChild(b);
    });
  }

  function mount(host) {
    if (!panel || !host) return;
    if (panel.parentNode !== host) host.appendChild(panel);
    panel.classList.remove("agent-parking");
  }
  function park() {
    if (!panel) return;
    panel.classList.remove("on");
    panel.classList.add("agent-parking");
  }
  function open() {
    if (!panel) return;
    if (window.App && window.App.mountSideAgent) window.App.mountSideAgent(panel);
    panel.classList.remove("agent-parking");
    panel.classList.add("on");
    setTimeout(function () { inputEl.focus(); }, 300);
  }
  function close() {
    park();
    if (window.App && window.App.releaseSideAgent) window.App.releaseSideAgent(panel);
  }
  function toggle() { panel.classList.contains("on") ? close() : open(); }

  function init() {
    if (inited) return;
    inited = true;
    panel = document.getElementById("agent");
    if (panel) panel.classList.add("agent-parking");
    logEl = document.getElementById("agLog");
    inputEl = document.getElementById("agInput");
    quickEl = document.getElementById("agQuick");

    document.getElementById("agClose").onclick = close;
    document.getElementById("agSend").onclick = function () { ask(inputEl.value); };
    var modeBtn = document.getElementById("agMode");
    if (modeBtn) modeBtn.onclick = toggleMode;
    var setupClose = document.getElementById("agSetupClose");
    if (setupClose) setupClose.onclick = closeSetup;
    var setupSave = document.getElementById("agSetupSave");
    if (setupSave) setupSave.onclick = saveKey;
    var setupClear = document.getElementById("agKeyClear");
    if (setupClear) setupClear.onclick = clearKey;
    var setupTest = document.getElementById("agSetupTest");
    if (setupTest) setupTest.onclick = testKey;
    var keyInp = document.getElementById("agKey");
    if (keyInp) keyInp.addEventListener("keydown", function (e) {
      if (e.key === "Enter") saveKey();
      if (e.key === "Escape") closeSetup();
    });
    inputEl.addEventListener("keydown", function (e) {
      if (e.key === "Enter") ask(inputEl.value);
    });

    /* 已存过 Key 就直接进在线模式 */
    if (cloudReady() && window.AgentCloud) {
      var savedModel = window.AgentCloud.getModel();
      var sel = document.getElementById("agModel");
      if (sel) sel.value = savedModel;
      mode = "online";
      if (modeBtn) {
        modeBtn.textContent = "在线";
        modeBtn.classList.add("on");
        modeBtn.title = "当前：千问在线（点此切回本地）";
      }
    }

    // 欢迎语
    var isCloud = siteReady();
    pushMsg("bot",
      P("我是" + HL("洛特·贝格") + "，这个图鉴的讲解角色。") +
      P("可以问作品的年代、材料、工艺和争议，也可以让我按一句话给您重摆客厅。") +
      P('<span style="color:#8C8A83;font-size:11.5px">' +
        (isCloud
          ? "本站已经把说话通道接好了：您不用填 Key、不用登录，直接问就行。"
          : cloudReady()
            ? "现在是在线模式：我的话是现想出来的，不是背好的条目。史实仍照图鉴说。"
            : "点顶栏的「连接洛特」填一把千问 API Key，我就真正开口跟您聊；不填也能用，只是回答偏预设。") +
        "标「图鉴数据」的是查过档案的条目；标「讲解」的会把档案与背景知识一起讲；标「在线增强」的是我当场生成的，年份和人名可能记岔，条目里记得更准。遇到有争议的地方我会点出来。答得不准，直接说，我改。</span>")
    );
    syncSetupBtn();
    setQuick();
  }

  window.Agent = {
    init: init,
    refreshQuick: function () { if (inited) setQuick(); },
    open: function () { if (!inited) init(); if (window.InfoPanel) window.InfoPanel.close(); open(); },
    close: close,
    toggle: function () { if (!inited) init(); toggle(); },
    ask: function (t) { if (!inited) init(); ask(t); },
    sayAbout: function (id) { if (!inited) init(); sayAbout(id); },
    setMode: setMode,
    getMode: function () { return mode; },
    openSetup: function () { if (!inited) init(); openSetup(); },
    closeSetup: closeSetup,
    _yearCheck: yearCheck,
    setContext: function (w, story, frame) {
      var id = w && w.id ? w.id : w;
      var sid = story && story.id ? story.id : story;
      var fid = frame && frame.index != null ? frame.index : frame;
      var changed = id !== ctxWork || sid !== ctxStory || fid !== ctxFrame;
      ctxWork = id || null;
      ctxStory = sid || null;
      ctxFrame = frame && typeof frame === "object" ? frame : (fid == null ? null : { index: fid });
      if (changed && inited) setQuick();
    }
  };
})();
