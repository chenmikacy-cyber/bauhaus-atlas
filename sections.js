/* ===========================================================
   sections.js — 一级板块页（作品库 / 工坊 / 人物 / 故事）
   一级入口在顶栏；作品库内部再分门类（二级）。
   =========================================================== */
(function () {
  "use strict";

  var DB = window.DB;
  var C = window.Core;
  var esc = C.esc, ids = C.ids, thumb = C.thumb, idx = C.idx;

  var scrollMemo = {};
  var storyCleanup = null;

  /* ---------------------------------------------------------
     小工具
     --------------------------------------------------------- */
  function el(tag, cls, html) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (html !== undefined) n.innerHTML = html;
    return n;
  }

  function head(o) {
    return '<header class="sec-head">' +
      '<div class="sec-kicker">' + o.kicker + "</div>" +
      "<h1>" + o.title + "</h1>" +
      '<p class="sec-lead">' + o.lead + "</p>" +
      '<div class="sec-stat">' + o.stat + "</div>" +
      "</header>";
  }

  /* 统一的一排筛选按钮 */
  function chipRow(items, active, onPick) {
    var box = el("div", "sec-chips");
    items.forEach(function (it) {
      var b = el("button", "sec-chip" + (it[0] === active ? " on" : ""));
      b.innerHTML = esc(it[1]) + '<em>' + it[2] + "</em>";
      b.onclick = function () { onPick(it[0]); };
      box.appendChild(b);
    });
    return box;
  }

  function tally(arr, fn) {
    var m = {};
    arr.forEach(function (o) { var k = fn(o); m[k] = (m[k] || 0) + 1; });
    return m;
  }

  function setDetailMode(root, detail) {
    var view = root.parentElement;
    if (view.classList.contains('sec-detail') === detail) return;
    if (detail) scrollMemo[view.id.slice(5)] = root.scrollTop;
    var chat = view.querySelector('#agent');
    if (chat && window.Agent) window.Agent.close();
    view.classList.toggle('sec-detail', detail);
    view.classList.remove('inline-agent-open');
    var inlineHost = view.querySelector('.agent-inline-host');
    if (inlineHost) inlineHost.remove();
  }

  /* ---------------------------------------------------------
     一、作品库（二级：门类）
     --------------------------------------------------------- */
  function renderLibrary(root) {
    var counts = C.catCounts();
    var cur = C.getCat();
    var all = C.sortedWorks(DB.works);
    var list = cur === "全部" ? all : all.filter(function (w) { return C.catOf(w) === cur; });
    var nCat = C.CAT_ORDER.filter(function (k) { return counts[k]; }).length;

    root.innerHTML =
      '<div class="sec">' +
        head({
          kicker: "一 级 板 块 · 作 品 库",
          title: "作 品 库",
          lead: "从一把椅子到一栋校舍。先按门类缩小范围，点开任意一件，看它的三维模型与完整图鉴。",
          stat: "<b>" + DB.works.length + "</b> 件 · <b>" + nCat + "</b> 个门类 · 按年代排序"
        }) +
        '<div id="libChips"></div>' +
        '<div class="lib-grid" id="libGrid"></div>' +
      "</div>";

    var items = [["全部", "全部", DB.works.length]];
    C.CAT_ORDER.forEach(function (k) {
      if (counts[k]) items.push([k, C.CAT_LABEL[k] || k, counts[k]]);
    });
    root.querySelector("#libChips").appendChild(chipRow(items, cur, function (k) {
      C.setCat(k);
      renderLibrary(root);
    }));

    var grid = root.querySelector("#libGrid");
    if (!list.length) {
      grid.innerHTML = '<p class="sec-empty">这个门类下暂时没有收录作品。</p>';
      return;
    }
    list.forEach(function (w) {
      var who = ids(w.did).map(C.personName).join("、") || C.shortName(w.designer) || "";
      var y = (String(w.year || "").match(/1[89]\d{2}|20\d{2}/) || [""])[0];
      var card = el("a", "lib-card");
      card.href = "#/catalog/" + w.id;
      card.innerHTML =
        '<span class="lc-img"><img src="' + thumb(w, 260) + '" alt="">' +
          '<span class="lc-no">' + esc(w.id) + "</span></span>" +
        '<span class="lc-n">' + esc(w.name) + "</span>" +
        '<span class="lc-s">' + esc(who) + (y ? " · " + y : "") + "</span>" +
        '<span class="lc-tag">' + esc(w.cat || "") + "</span>";
      grid.appendChild(card);
    });
  }

  /* ---------------------------------------------------------
     二、工坊
     --------------------------------------------------------- */
  var WK_BUCKET = {
    W01: "造物", W02: "造物", W03: "造物", W04: "造物", W05: "造物",
    W06: "视觉", W07: "视觉", W08: "视觉", W10: "视觉",
    W09: "舞台", W11: "教学", W12: "教学"
  };
  var WK_ORDER = ["造物", "视觉", "舞台", "教学"];
  var WK_COLOR = { 造物: "#C9342B", 视觉: "#245C8C", 舞台: "#E0A92E", 教学: "#3E4B3A" };
  var WK_LIGHT = { 舞台: 1 };

  function wkWorks(k) {
    var set = {};
    ids(k.wid).forEach(function (id) { set[id] = 1; });
    DB.works.forEach(function (w) {
      if (ids(w.workshop).indexOf(k.id) >= 0) set[w.id] = 1;
    });
    return Object.keys(set).filter(function (id) { return idx.works[id]; });
  }

  function plateHTML(k, color, light, tag) {
    return '<div class="wk-plate' + (light ? " light" : "") + '" style="--pc:' + color + '">' +
      '<span class="wp-lab"><b>' + esc(k.name || tag) + "</b></span>" +
      '<i class="wp-sh"></i>' +
      "</div>";
  }

  function renderWorkshops(root) {
    var selected = root.getAttribute("data-selected");
    if (selected) {
      var chosen = idx.workshops[selected];
      if (chosen) { renderEntity(root, chosen, "workshops", function () { root.removeAttribute("data-selected"); renderWorkshops(root); }); return; }
      root.removeAttribute("data-selected");
    }
    setDetailMode(root, false);
    var active = root.getAttribute("data-cat") || "全部";
    var buckets = tally(DB.workshops, function (k) { return WK_BUCKET[k.id] || "其他"; });
    var list = DB.workshops.filter(function (k) {
      return active === "全部" || (WK_BUCKET[k.id] || "其他") === active;
    });

    root.innerHTML =
      '<div class="sec">' +
        head({
          kicker: "一 级 板 块 · 工 坊",
          title: "工 坊",
          lead: "包豪斯没有「系」，只有工坊。学生一进校就进工坊，跟一位形式大师学形式、跟一位工场师傅学手艺；建筑系与基础课程也按工坊的规矩办。",
          stat: "<b>" + DB.workshops.length + "</b> 个 · 造物 / 视觉 / 舞台 / 教学四类"
        }) +
        '<div id="wkChips"></div>' +
        '<div class="wk-grid" id="wkGrid"></div>' +
      "</div>";

    var items = [["全部", "全部", DB.workshops.length]];
    WK_ORDER.forEach(function (k) { if (buckets[k]) items.push([k, k + "工坊", buckets[k]]); });
    root.querySelector("#wkChips").appendChild(chipRow(items, active, function (k) {
      root.setAttribute("data-cat", k);
      renderWorkshops(root);
    }));

    var grid = root.querySelector("#wkGrid");
    list.forEach(function (k) {
      var b = WK_BUCKET[k.id] || "其他";
      var ws = wkWorks(k);
      var card = el("div", "wk-card");
      card.innerHTML =
        plateHTML(k, WK_COLOR[b] || "#55534E", WK_LIGHT[b], b + "工坊") +
        '<div class="wk-body">' +
          '<div class="wk-de">' + esc(k.de || "") + "</div>" +
          '<div class="wk-meta">' + esc(k.period || "") + " · " + esc(k.place || "") + "</div>" +
          '<div class="wk-row"><span>形式大师</span><b>' + esc(C.shortName(k.art || "—")) + "</b></div>" +
          '<div class="wk-row"><span>材　料</span><b>' + esc(k.material || "—") + "</b></div>" +
          '<div class="wk-foot">' + ws.length + " 件作品 · " + ids(k.pid).length + " 位相关人物</div>" +
        "</div>";
      card.onclick = function () { root.setAttribute("data-selected", k.id); renderWorkshops(root); root.scrollTop = 0; };
      grid.appendChild(card);
    });
  }

  /* ---------------------------------------------------------
     三、人物
     --------------------------------------------------------- */
  var PP_ORDER = ["校长", "大师", "工场师傅", "学生", "关联"];
  var PP_COLOR = { 校长: "#C9342B", 大师: "#245C8C", 工场师傅: "#3E4B3A", 学生: "#8C8A83", 关联: "#E0A92E" };
  var PP_NOTE = {
    校长: "执掌学校的三任校长",
    大师: "形式大师与青年大师",
    工场师傅: "Werkmeister · 带徒的手艺人",
    学生: "在校学生与工坊助手",
    关联: "赞助人、合作者与家人"
  };

  function ppBucket(p) {
    var s = p.bh || "";
    if (/校长/.test(s)) return "校长";
    if (/Werkmeister|工艺大师/.test(s)) return "工场师傅";
    if (/形式大师|青年大师/.test(s)) return "大师";
    if (/学生/.test(s)) return "学生";
    return "关联";
  }

  function mono(p) {
    var en = String(p.en || "").trim();
    if (en) {
      var parts = en.split(/\s+/).filter(Boolean);
      var s = parts[0].charAt(0) + (parts.length > 1 ? parts[parts.length - 1].charAt(0) : "");
      return s.toUpperCase();
    }
    return String(p.name || "?").charAt(0);
  }

  /* 卡片上只放身份主干，年份留在 title 里，免得两行都塞不下 */
  function shortBh(s) {
    return String(s || "").replace(/（[^）]*）/g, "").replace(/\([^)]*\)/g, "")
      .replace(/\s+/g, " ").replace(/；$/, "").trim();
  }

  var PORTRAITS = {
    P007: ["img/portraits/P007_avatar.jpg", "https://architectuul.com/architect/adolf-meyer", "阿道夫·迈耶肖像 · 1929 年，摄影者不详 · 柏林包豪斯档案馆 / Architectuul · 仅供本地查阅，未获公开转载授权"],
    P021: ["img/portraits/P021_avatar.jpg", "https://architectuul.com/architect/ludwig-hilberseimer", "路德维希·希尔伯塞默肖像 · 约 1930–1935 年，DEPHOT 摄 · 柏林包豪斯档案馆 / Architectuul · 仅供本地查阅，未获公开转载授权"],
    P029: ["img/portraits/P029.jpg", "https://www.moma.org/collection/works/83832", "奥托·林迪希《镜中自画像》 · 1925–1930 年，MoMA 1767.2001 · 图像经 Encyclopedia Design，未获公开转载授权", null, null, "group"],
    P033: ["img/portraits/P033.jpg", "https://www.getty.edu/art/collection/object/104FA4", "1928 年合影，康斯穆勒位于最左侧 · Herbert Bayer 摄，Getty 85.XP.260.67 · © Herbert Bayer Estate / ARS / VG Bild-Kunst，仅供本地查阅", null, null, "group"],
    P023: ["img/portraits/P023.jpg", "https://api3.cls.cn/share/article/780885?sv=849", "特奥多尔·博格勒 · 图源：袁梦婕《包豪斯瓷器设计的代表人物》，财联社转载 · 摄影者与拍摄日期未注明，仅供本地查阅"],
    P037: ["img/portraits/P037.jpg", "https://artsandculture.google.com/asset/four-intertwined-people-bauhauslers-on-the-terrace-of-the-bauhaus-canteen-with-hermann-sven-gautel-top-and-hin-bredendieck-bottom-erich-krause/7wHhReXmAvJ3JQ", "约 1929 年食堂露台合影，欣·布雷登迪克在最下方 · Erich Krause 摄 · Stiftung Bauhaus Dessau (I 265 F) / Image by Google", null, null, "group"],
    P027: ["img/portraits/P027.jpg", "Max_Krehan.jpg", "马克斯·克雷汉 · 约 1920 年代初 · 摄影者不详 · 维基共享资源引自 Deneen Pottery；其美国公版标记不代表全球状态"],
    P018: ["img/portraits/P018.jpg", "https://germanhistorydocs.org/en/weimar-germany-1918-1933/ghdi:image-4302", "1924–1925 年魏玛包豪斯金工坊合影 · 瓦根菲尔德是莫霍利-纳吉旁叼烟斗的人 · 摄影者不详 · © Bauhaus-Archiv Berlin，GHDI 提供图源", null, null, "group"],
    P019: ["img/portraits/P019.jpg", "https://aaeportal.com/images/222297/portrait-of-lilly-reich", "约 1914 年 · Georg Hermann Engelhardt 摄 · 柏林包豪斯档案馆藏 · 耶鲁大学出版社 A&AePortal 公开低分辨率图", "https://aaeportal.com/?id=-16331", "本地查阅用，未获开放转载授权"],
    P025: ["img/portraits/P025.jpg", "https://germanhistorydocs.org/en/weimar-germany-1918-1933/ghdi:image-4302", "1924–1925 年魏玛包豪斯金工坊合影 · 戴尔站在莫霍利-纳吉身后 · 摄影者不详 · © Bauhaus-Archiv Berlin，GHDI 提供图源", null, null, "group"],
    P016: ["img/portraits/P016.jpg", "Webereiklasse_Webmeister_Kurt_Wanke,_Bauhaus_Dessau.jpg", "约 1928 年德绍包豪斯织造班合影 · 安妮·阿尔伯斯在前排左起第二位 · 经维基共享资源引自《On Weaving》等，摄影归属及公版标记未独立核实", null, null, "group"],
    P017: ["img/portraits/P017.jpg", "Sörensen-Popitz_Brandt.jpg", "1926 年 · 玛丽安娜·布兰特与伊尔姆加德·瑟伦森-波皮茨合影 · 摄影者不详，GRASSI 博物馆图源 · 维基共享资源标作欧盟公有领域，首次发表日期未独立核实", null, null, "group"],
    P014: ["img/portraits/P014.jpg", "https://www.getty.edu/research/exhibitions_events/exhibitions/bauhaus/new_artist/history/masters_apprentices/#deepzoom-1584482870357699132", "赫伯特·拜耶在合影中左起第五。摄影者不详 · 1926 年《Das Illustrierte Blatt》第 50 期第 1131 页 · Jan and Edith Tschichold Papers，盖蒂研究院 930030 · © 2026 J. Paul Getty Trust. All rights reserved.", "https://www.getty.edu/legal/copyright.html", "仅供个人非商业查阅，发布前须确认许可", "group"],
    P004: ["img/portraits/P004.jpg", "Johannes_Itten_(retuschiert).jpg", "Paula Stockmar 摄 / MagentaGreen 修整 · 约 1920 年 · 缩小重编码", "https://creativecommons.org/licenses/by-sa/3.0/", "CC BY-SA 3.0"],
    P005: ["img/portraits/P005.jpg", "Lyonel_Feininger_by_Hugo_Erfurth_1941.jpg", "Hugo Erfurth · 银盐照片 · 图源年代标注不一致"],
    P011: ["img/portraits/P011.jpg", "Laszlo_Moholy-Nagy_-_photography_from_NARA_-_281845.jpg", "佚名 / 美国国家档案馆 · 1938 年 · 入籍申请附照"],
    P012: ["img/portraits/P012.jpg", "Josef_Albers.jpg", "John T. Hill 摄 · 1972 年 · Derkoenig 从合影裁切 · 本站缩小重编码", "https://creativecommons.org/licenses/by-sa/4.0/"],
    P035: ["img/portraits/P035.jpg", "https://mdz-nbn-resolving.de/view:bsb00000144?page=344", "摄影未署名 · 1919 年德国国民议会手册 · 巴伐利亚州立图书馆数字版，本站裁切", "https://creativecommons.org/licenses/by-nc-sa/4.0/", "CC BY-NC-SA 4.0（数字版）"],
    P036: ["img/portraits/P036.jpg", "HansWittwer_HeinrichKoch.jpg", "Heinrich Koch / Stiftung Moritzburg · 1929–1934 年 · Commons 标为来源国公有领域（美国状态未核实）"],
    P038: ["img/portraits/P038.jpg", "Erich_dieckmann.png", "摄影未署名 / 哈雷市档案馆 · 约 1924 年 · Commons 标为公有领域，首次公开日期未核实"],
    P039: ["img/portraits/P039.jpg", "Hartwig_Josef_Portraet_1921.jpg", "Hermann Eckner 摄 · 约 1921 年 · 德国数字图书馆标为公有领域，Commons 的标记只覆盖美国"],
    P022: ["img/portraits/P022.jpg", "Walter_Peterhans_um_1936_by_Genja_Jonas.jpg", "Genja Jonas · 约 1935 年 · 原刊《Das Deutsche Lichtbild》"],
    P030: ["img/portraits/P030.jpg", "Lucia_MET_DP111651.jpg", "László Moholy-Nagy / 大都会艺术博物馆 · 1924–1928 年", "https://creativecommons.org/publicdomain/zero/1.0/", "CC0"],
    P034: ["img/portraits/P034.jpg", "Lothar_Schreyer_1918.jpg", "摄影者未署名 · 1918 年 · 收录于 Nell Walden 著作"],
    P040: ["img/portraits/P040.jpg", "Bundesarchiv_Bild_183-38127-0002,_Weimar,_Professor_Peter_Keler_Universitätssiegel_malend.jpg", "Bundesarchiv, Bild 183-38127-0002 / Wehse · 1956 年工作照 · 缩小重编码", "https://creativecommons.org/licenses/by-sa/3.0/de/", "CC BY-SA 3.0 DE"],
    P041: ["img/portraits/P041.jpg", "Georg_Muche_1916.jpg", "摄影者未署名 · 1916 年 · 收录于 Nell Walden 著作"],
    P001: ["img/portraits/P001.jpg", "WalterGropius-1919.jpg", "Louis Held · 约 1919 年"],
    P002: ["img/portraits/P002.jpg", "Hans_Emil_Meyer_OB.F06496c_cropped.jpg", "佚名 / 奥斯陆博物馆 · 约 1940 年 · 档案裁切版", "https://creativecommons.org/licenses/by-sa/4.0/"],
    P003: ["img/portraits/P003.jpg", "Hugo_Erfurth_-_Portrait_Ludwig_Mies_van_der_Rohe,_1934.jpg", "Hugo Erfurth / 汉堡工艺美术博物馆 · 1934 年"],
    P006: ["img/portraits/P006.jpg", "Gerhard_Marcks_Bundesarchiv_B_145_Bild-F049825-0016,_Bonn,_Kunst_im_Bundeskanzleramt_(cropped).jpg", "Bundesarchiv, B 145 Bild-F049825-0016 / Gräfingholt, Detlef · 1977 年 · 裁切版", "https://creativecommons.org/licenses/by-sa/3.0/de/", "CC BY-SA 3.0 DE"],
    P008: ["img/portraits/P008.jpg", "Paul_Klee_1911.jpg", "Alexander Eliasberg · 1911 年"],
    P009: ["img/portraits/P009.jpg", "Oskar_Schlemmer_by_Hugo_Erfurth,_1920.jpg", "Hugo Erfurth / Museum Folkwang · 1920 年"],
    P010: ["img/portraits/P010.jpg", "Vassily-Kandinsky.jpeg", "佚名 · 约 1913 年或更早"],
    P013: ["img/portraits/P013.jpg", "Marcel_Breuer_(cropped).jpg", "Herbert Behrens / Anefo · 1957 年 · 档案裁切版", "https://creativecommons.org/licenses/by-sa/4.0/"],
    P015: ["img/portraits/P015.jpg", "Stolzl_bauhaus_ausweis_(cropped).jpg", "包豪斯证件照 · 裁切版"],
    P028: ["img/portraits/P028.jpg", "Com_L19-0188-0203A.jpg", "Marcel Vogt / 苏黎世联邦理工学院图书馆图像档案 · 1970 年 · 缩小、重新编码", "https://creativecommons.org/licenses/by-sa/4.0/"],
    P031: ["img/portraits/P031.jpg", "Lotte_Beese_und_Helmut_Schulze_c._1928.png", "佚名 / MoMA · 约 1928 年 · 贝耶在前景"],
    P032: ["img/portraits/P032.jpg", "YoungAlmaMahler.jpg", "佚名 · 约 1902 年"]
  };

  var PORTRAIT_ARCHIVES = {
    P007: ["https://bauhauskooperation.de/en/wissen/das-bauhaus/koepfe/biografien/biografie-detail/person-1442", "Bauhaus Kooperation · 约 1929 年肖像"],
    P016: ["https://www.albersfoundation.org/alberses/biography", "约瑟夫与安妮·阿尔伯斯基金会 · 生平照片"],
    P017: ["https://www.bauhaus.de/en/presse/new-woman-new-vision", "柏林包豪斯档案馆 · 布兰特的摄影自画像"],
    P018: ["https://bauhauskooperation.de/en/wissen/das-bauhaus/koepfe/biografien/biografie-detail/person-1349", "Bauhaus Kooperation · 瓦根菲尔德肖像"],
    P019: ["https://aaeportal.com/images/222297/portrait-of-lilly-reich", "耶鲁大学出版社 · Georg Hermann Engelhardt 摄，约 1914 年"],
    P021: ["https://bauhauskooperation.de/en/wissen/das-bauhaus/koepfe/biografien/biografie-detail/person-520", "Bauhaus Kooperation · DEPHOT 摄影档案"],
    P023: ["https://bauhauskooperation.de/en/wissen/das-bauhaus/koepfe/biografien/biografie-detail/person-113", "Bauhaus Kooperation · 博格勒肖像"],
    P024: ["https://bauhauskooperation.de/en/wissen/das-bauhaus/koepfe/biografien/biografie-detail/person-1439", "Bauhaus Kooperation · Gertrud Arndt 摄，1929 年"],
    P025: ["https://germanhistorydocs.org/en/weimar-germany-1918-1933/ghdi:image-4302", "GHDI · 1924–1925 年金工坊合影，戴尔站在莫霍利-纳吉身后"],
    P027: ["https://bauhauskooperation.de/en/wissen/das-bauhaus/koepfe/biografien/biografie-detail/person-Krehan-Max-686", "Bauhaus Kooperation · 1924 年肖像"],
    P029: ["https://bauhauskooperation.de/en/wissen/das-bauhaus/koepfe/biografien/biografie-detail/person-744", "Bauhaus Kooperation · 1926 年陶艺工坊工作照"],
    P033: ["https://bauhauskooperation.de/en/wissen/das-bauhaus/koepfe/biografien/biografie-detail/person-218", "Bauhaus Kooperation · 约 1924 年肖像"],
    P037: ["https://artsandculture.google.com/asset/four-intertwined-people-bauhauslers-on-the-terrace-of-the-bauhaus-canteen-with-hermann-sven-gautel-top-and-hin-bredendieck-bottom-erich-krause/7wHhReXmAvJ3JQ", "德绍包豪斯基金会 · Erich Krause 摄，布雷登迪克位于合影下方"]
  };

  function portraitArchiveHTML(p) {
    var entry = PORTRAIT_ARCHIVES[p.id];
    if (!entry || PORTRAITS[p.id] || PORTRAIT_AVATARS[p.id]) return "";
    return '<p><a href="' + esc(entry[0]) + '" target="_blank" rel="noopener noreferrer">查看档案照片 ↗</a> · ' + esc(entry[1]) + '（需联网，未内嵌）</p>';
  }

  // Separate avatar sources from the original full-size documentary photos.
  var PORTRAIT_AVATARS = {
    P014: ["img/portraits/P014_avatar.jpg", "https://harvardartmuseums.org/collections/object/225301", "赫伯特·拜耶本人肖像 · Irene Hecht Bayer 摄，1927 年 · Harvard Art Museums / Busch-Reisinger Museum，拜耶捐赠，BR51.273 · 仅供个人非商业查阅"],
    P037: ["img/portraits/P037_avatar.jpg", "https://www.idsa.org/profile/hin-bredendieck", "欣·布雷登迪克本人肖像 · 美国工业设计师协会（IDSA）人物档案，摄影者未注明 · 仅供本地查阅"],
    P024: ["img/portraits/P024_avatar.jpg", "https://www.metalocus.es/en/author/arndt", "阿尔弗雷德·阿恩特 · METALOCUS 人物页传记配图，摄影者未注明 · 仅供本地查阅"],
    P033: ["img/portraits/P033_avatar.jpg", "https://www.getty.edu/art/collection/object/104FA4", "埃里希·康斯穆勒 · 裁自 1928 年合影左起第一位 · Herbert Bayer 摄，Getty 85.XP.260.67 · © Herbert Bayer Estate / ARS / VG Bild-Kunst，仅供本地查阅"],
    P018: ["img/portraits/P018_avatar.jpg", "https://www.german-design-council.de/en/design-perspectives/article-detail/celebrating-wilhelm-wagenfelds-125th-birthday", "威廉·瓦根菲尔德本人肖像 · © Wilhelm Wagenfeld Foundation，经德国设计委员会 · 仅供本地查阅"],
    P025: ["img/portraits/P025_avatar.jpg", "https://fritzhansen.com/zh/pages/designers/christiandell", "克里斯蒂安·戴尔本人肖像 · 裁自 Fritz Hansen 设计师档案，摄影者未注明 · 仅供本地查阅"],
    P016: ["img/portraits/P016_avatar.jpg", "https://www.albersfoundation.org/alberses", "安妮·阿尔伯斯单人照 · 约 1929–1933 年 · 约瑟夫与安妮·阿尔伯斯基金会，1976.19.4459 · 仅供本地查阅，未确认开放转载授权"],
    P017: ["img/portraits/P017_avatar.jpg", "Sörensen-Popitz_Brandt.jpg", "玛丽安娜·布兰特 · 截自 1926 年合影右侧 · 摄影者不详，GRASSI 博物馆图源 · 维基共享资源标作欧盟公有领域，首次发表日期未独立核实"],
    P029: ["img/portraits/P029_avatar.jpg", "https://www.moma.org/collection/works/83832", "奥托·林迪希 · 裁自《镜中自画像》，1925–1930 年 · MoMA 1767.2001 · 仅供本地查阅"]
  };

  function portraitHTML(p, detail, useGroup) {
    var info = PORTRAITS[p.id];
    if (!useGroup && PORTRAIT_AVATARS[p.id]) info = PORTRAIT_AVATARS[p.id];
    if (!info) return "";
    var isGroup = info[5] === 'group';
    if (isGroup !== Boolean(useGroup)) return '';
    var image = '<img src="' + esc(info[0]) + '" alt="' + esc(detail ? (isGroup ? p.name + '所在的历史合影' : p.name + '的历史照片') : '') + '"' + (detail ? '' : ' loading="lazy"') + '>';
    if (!detail) {
      var fit = p.id === 'P007' || p.id === 'P021' ? ' pp-photo-full' : '';
      return '<div class="pp-mono pp-photo' + fit + '">' + image + '</div>';
    }
    var source = info[1].indexOf('https://') === 0 ? info[1] : 'https://commons.wikimedia.org/wiki/File:' + encodeURIComponent(info[1]);
    return '<figure class="entity-portrait' + (isGroup ? ' entity-portrait-group' : '') + '">' + image + '<figcaption><a href="' + esc(source) + '" target="_blank" rel="noopener noreferrer">' + esc(info[2]) + ' · 来源 ↗</a> · ' + (info[3] ? '<a href="' + esc(info[3]) + '" target="_blank" rel="noopener noreferrer">' + esc(info[4] || 'CC BY-SA 4.0') + '</a>' : '授权见来源页') + '</figcaption></figure>';
  }

  function renderPeople(root) {
    var selected = root.getAttribute("data-selected");
    if (selected) {
      var chosen = idx.people[selected];
      if (chosen) { renderEntity(root, chosen, "people", function () { root.removeAttribute("data-selected"); renderPeople(root); }); return; }
      root.removeAttribute("data-selected");
    }
    setDetailMode(root, false);
    var active = root.getAttribute("data-cat") || "全部";
    var buckets = tally(DB.people, ppBucket);
    var list = DB.people.filter(function (p) {
      return active === "全部" || ppBucket(p) === active;
    });

    root.innerHTML =
      '<div class="sec">' +
        head({
          kicker: "一 级 板 块 · 人 物",
          title: "人 物",
          lead: "校长、形式大师、工场师傅、学生，还有校外的合作者与赞助人。点开任一位，看他在包豪斯做了什么、留下了什么说法。",
          stat: "<b>" + DB.people.length + "</b> 位 · 按身份排序"
        }) +
        '<div id="ppChips"></div>' +
        '<div class="pp-grid" id="ppGrid"></div>' +
      "</div>";

    var items = [["全部", "全部", DB.people.length]];
    PP_ORDER.forEach(function (k) { if (buckets[k]) items.push([k, k, buckets[k]]); });
    root.querySelector("#ppChips").appendChild(chipRow(items, active, function (k) {
      root.setAttribute("data-cat", k);
      renderPeople(root);
    }));

    var grid = root.querySelector("#ppGrid");
    list.forEach(function (p) {
      var b = ppBucket(p);
      var card = el("div", "pp-card");
      card.setAttribute("data-b", b);
      card.style.setProperty("--pc", PP_COLOR[b] || "#1A1A1A");
      card.title = (p.name || "") + (p.bh ? " · " + p.bh : "");
      card.innerHTML =
        (portraitHTML(p, false) || '<div class="pp-mono">' + esc(mono(p)) + "</div>") +
        '<div class="pp-txt">' +
          '<div class="pp-n">' + esc(p.name) + "</div>" +
          '<div class="pp-en">' + esc(p.en || "") + "</div>" +
          '<div class="pp-m">' + esc(shortBh(p.bh) || p.role || "") + "</div>" +
        "</div>";
      card.onclick = function () { root.setAttribute("data-selected", p.id); renderPeople(root); root.scrollTop = 0; };
      grid.appendChild(card);
    });
  }

  /* ---------------------------------------------------------
     四、故事
     --------------------------------------------------------- */
  var ST_COLOR = {
    设计幕后: "#C9342B", 人物轶事: "#245C8C", 争议冲突: "#1A1A1A",
    校园生活: "#3E4B3A", 政治事件: "#7E4235"
  };

  function leaveStory() {
    if (storyCleanup) { storyCleanup(); storyCleanup = null; }
  }

  // 故事卡封面：取该故事第 1 / 3 / 5 格作为三联画
  function coverPanels(s) {
    var fr = (s && s.frames) || [];
    var picks = [0, 2, 4];
    var out = "";
    for (var k = 0; k < 3; k++) {
      var f = fr.length ? fr[Math.min(picks[k], fr.length - 1)] : null;
      out += f && f.image
        ? '<i><img src="' + esc(f.image) + '" alt="" loading="lazy" decoding="async"></i>'
        : "<i></i>";
    }
    return out;
  }

  function renderStories(root, chosen) {
    leaveStory();
    var view = root.parentElement;
    var chatWasOpen = Boolean(view.querySelector('#agent.on'));
    var returningToList = !chosen && view.classList.contains('sec-detail');
    setDetailMode(root, Boolean(chosen));
    if (chosen) {
      renderStory(root, chosen, chatWasOpen);
      return;
    }
    var active = root.getAttribute("data-cat") || "全部";
    var buckets = tally(DB.stories, function (s) { return s.type || "其他"; });
    var types = Object.keys(buckets).sort(function (a, b) { return buckets[b] - buckets[a]; });
    var list = DB.stories.filter(function (s) {
      return active === "全部" || (s.type || "其他") === active;
    });

    root.innerHTML =
      '<div class="sec">' +
        head({
          kicker: "一 级 板 块 · 故 事",
          title: "故 事",
          lead: "史料之外，还有一层可讲的东西：一根自行车把手怎么变成一把椅子、谁跟谁吵翻了、哪一年学生把校舍的灯全关了。每则故事都标了出处与可信度。",
          stat: "<b>" + DB.stories.length + "</b> 则 · 每则都标了出处"
        }) +
        '<div id="stChips"></div>' +
        '<div class="st-grid" id="stGrid"></div>' +
      "</div>";

    var items = [["全部", "全部", DB.stories.length]];
    types.forEach(function (k) { items.push([k, k, buckets[k]]); });
    root.querySelector("#stChips").appendChild(chipRow(items, active, function (k) {
      root.setAttribute("data-cat", k);
      renderStories(root);
    }));

    var grid = root.querySelector("#stGrid");
    list.forEach(function (s) {
      var who = String(s.people || "").replace(/（P\d{3}）/g, "").trim();
      var ws = ids(s.wid).map(function (id) { return idx.works[id]; }).filter(Boolean);
      var card = el("button", "st-card");
      card.type = "button";
      card.innerHTML =
        '<span class="st-type" style="background:' + (ST_COLOR[s.type] || "#55534E") + '">' + esc(s.type || "故事") + "</span>" +
        '<span class="st-comic-title">' + esc(s.title) + "</span>" +
        '<span class="st-meta">' + esc([s.time, s.place, who].filter(Boolean).join(" · ")) + "</span>" +
        '<span class="st-comic" aria-hidden="true">' + coverPanels(s) + "</span>" +
        '<span class="st-excerpt">' + esc((s.body || "").slice(0, 150)) + ((s.body || "").length > 150 ? "…" : "") + "</span>" +
        (ws.length ? '<span class="st-foot">相关作品 · ' + ws.map(function (w) {
          return '<span>' + esc(w.name) + "</span>";
        }).join("、") + "</span>" : "") +
        '<span class="st-open">打开故事分镜 →</span>';
      card.onclick = function () { location.hash = "#/stories/" + s.id; };
      grid.appendChild(card);
    });
    if (returningToList && chatWasOpen && window.Agent) window.Agent.open();
  }

  function renderEntity(root, o, kind, onBack) {
    setDetailMode(root, true);
    var name = o.name || o.title || "";
    var sub = o.en || o.de || "";
    var rows = kind === "people"
      ? [["身份", o.role], ["在包豪斯", o.bh], ["生卒", o.life], ["时间", o.period], ["部门", o.dept], ["国籍", o.nation]]
      : [["时期", o.period], ["地点", o.place], ["形式大师", o.art], ["材料", o.material], ["风格", o.style], ["代表作品", o.rep]];
    var related = kind === "people"
      ? DB.works.filter(function (w) { return ids(w.did).indexOf(o.id) >= 0; })
      : wkWorks(o).map(function (id) { return idx.works[id]; }).filter(Boolean);
    var html = '<div class="entity-view"><button class="entity-back" type="button">← 返回' + (kind === "people" ? "人物" : "工坊") + '列表</button>' +
      '<div class="entity-hero"><div><div class="sec-kicker">' + esc(kind === "people" ? (o.role || "包豪斯人物") : (o.de || "包豪斯工坊")) + " · " + esc(o.id) + '</div>' +
      '<h1>' + esc(name) + '</h1>' + (sub ? '<p class="entity-sub">' + esc(sub) + "</p>" : "") + '</div>' +
      ((kind === "people" && portraitHTML(o, true)) || '<div class="entity-mark">' + esc(kind === "people" ? mono(o) : o.id) + "</div>") + "</div>" +
      '<div class="entity-body"><div class="entity-main">' +
      (kind === "people" ? '<h2>人物档案</h2>' + (o.bio ? '<p>' + esc(o.bio) + '</p>' : '<p>目前暂无生平简介。</p>') + portraitHTML(o, true, true) + portraitArchiveHTML(o) +
        (o.thought ? '<h2>设计观念</h2><p>' + esc(o.thought) + '</p>' : "") :
        '<h2>课程与训练</h2><p>' + esc(o.course || "该工坊强调材料、形式与制作实践的结合。") + '</p>' + (o.style ? '<h2>风格与方法</h2><p>' + esc(o.style) + '</p>' : "")) +
      '<h2>关联作品 <small>' + related.length + ' 件</small></h2><div class="entity-works">' + related.slice(0, 12).map(function (w) {
        return '<a href="#/catalog/' + esc(w.id) + '"><img src="' + thumb(w, 220) + '" alt=""><b>' + esc(w.name) + '</b><small>' + esc(w.year || w.id) + '</small></a>';
      }).join("") + '</div></div><aside class="entity-facts">' + rows.filter(function (r) { return r[1]; }).map(function (r) {
        return '<div><span>' + esc(r[0]) + '</span><b>' + esc(r[1]) + '</b></div>';
      }).join("") + '</aside></div></div>';
    root.innerHTML = '<div class="sec entity-sec">' + html + '</div>';
    root.parentElement.scrollTop = 0;
    root.querySelector('.entity-back').onclick = function () {
      onBack();
      root.scrollTop = scrollMemo[root.parentElement.id.slice(5)] || 0;
    };
  }

  function comicSvg(s, f, i) {
    var title = String(s.title || "故事").slice(0, 22);
    var scene = String(f.scene || "包豪斯空间").slice(0, 28);
    var caption = String(f.caption || "").slice(0, 54);
    var colors = ["#C9342B", "#245C8C", "#E0A92E"];
    var accent = colors[i % colors.length];
    function x(t) { return String(t).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\"/g, "&quot;"); }
    var personX = 250 + (i % 2) * 110;
    return "data:image/svg+xml;charset=UTF-8," + encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 900 540">' +
      '<rect width="900" height="540" fill="#F3F0E8"/>' +
      '<rect x="32" y="32" width="836" height="476" fill="#FAF9F4" stroke="#1A1A1A" stroke-width="5"/>' +
      '<path d="M70 392H830M70 392V92H830V392" fill="none" stroke="#B9B2A5" stroke-width="3"/>' +
      '<rect x="100" y="120" width="170" height="142" fill="#DCE6E8" stroke="#1A1A1A" stroke-width="4"/>' +
      '<path d="M185 120V262M100 191H270" stroke="#1A1A1A" stroke-width="3"/>' +
      '<circle cx="720" cy="140" r="50" fill="#E0A92E" stroke="#1A1A1A" stroke-width="4"/>' +
      '<rect x="644" y="190" width="152" height="8" fill="#C9342B"/>' +
      '<path d="M' + personX + ' 392V286M' + personX + ' 312L' + (personX-45) + ' 355M' + personX + ' 312L' + (personX+55) + ' 344M' + personX + ' 392L' + (personX-38) + ' 456M' + personX + ' 392L' + (personX+38) + ' 456" fill="none" stroke="#1A1A1A" stroke-width="12" stroke-linecap="round"/>' +
      '<circle cx="' + personX + '" cy="250" r="37" fill="#F0C4A5" stroke="#1A1A1A" stroke-width="5"/>' +
      '<path d="M' + (personX-35) + ' 244Q' + personX + ' 202 ' + (personX+36) + ' 244" fill="#245C8C" stroke="#1A1A1A" stroke-width="6"/>' +
      '<rect x="460" y="350" width="132" height="42" fill="' + accent + '" stroke="#1A1A1A" stroke-width="4"/>' +
      '<path d="M480 350V304H572V350M500 304V274M552 304V274" fill="none" stroke="#1A1A1A" stroke-width="7"/>' +
      '<path d="M' + (personX+50) + ' 236 Q' + (personX+170) + ' 160 640 220 Q610 270 ' + (personX+50) + ' 275Z" fill="#fff" stroke="#1A1A1A" stroke-width="4"/>' +
      '<text x="' + (personX+90) + '" y="225" font-family="Arial,Microsoft YaHei" font-size="18" fill="#1A1A1A">' + x(i % 2 ? "先做出来。" : "看材料怎么说。") + '</text>' +
      '<rect x="58" y="58" width="250" height="30" fill="#1A1A1A"/>' +
      '<text x="72" y="79" font-family="Arial,Microsoft YaHei" font-size="15" fill="#FAF9F4">' + x(title) + '</text>' +
      '<text x="70" y="470" font-family="Arial,Microsoft YaHei" font-size="17" fill="#1A1A1A">' + x(scene) + '</text>' +
      '<text x="70" y="494" font-family="Arial,Microsoft YaHei" font-size="13" fill="#6B665D">原创重构画面 · 非历史照片 · 分镜 ' + String(i + 1).padStart(2, "0") + '</text>' +
      '<text x="822" y="482" text-anchor="end" font-family="Arial,Microsoft YaHei" font-size="13" fill="#6B665D">' + x(caption.slice(0, 24)) + '</text>' +
      '</svg>'
    );
  }

  function renderStory(root, s, chatWasOpen) {
    /* 记录旧列表的滚动位置：重绘后恢复，避免每次点故事都跳回第一条 */
    var prevIndex = root.querySelector('.story-index');
    var keepScroll = prevIndex ? prevIndex.scrollTop : 0;
    var previousChat = root.querySelector('#agent');
    if (previousChat) document.body.appendChild(previousChat);
    var who = String(s.people || "").replace(/（P\d{3}）/g, "").trim();
    var parts = String(s.body || "").split(/(?<=[。！？；])\s*/).filter(Boolean);
    if (parts.length < 2) parts = [String(s.body || "故事正文暂缺。")];
    var frames = (s.frames && s.frames.length ? s.frames : parts.map(function (text, i) {
      var clean = text.trim();
      return {
        image: "",
        scene: (s.place || "包豪斯工坊") + " · " + (i === 0 ? "空间建立" : i === parts.length - 1 ? "故事收束" : "动作与细节"),
        caption: clean,
        duration: 4
      };
    })).slice(0, 12);
    var ws = ids(s.wid).map(function (id) { return idx.works[id]; }).filter(Boolean);
    var indexItems = DB.stories.map(function (x, i) {
      var thumb = x.image || (x.frames && x.frames[0] && x.frames[0].image);
      return '<button type="button" class="story-index-item' + (x.id === s.id ? " on" : "") + (thumb ? "" : " no-thumb") + '" data-story="' + esc(x.id) + '">' +
        (thumb ? '<span class="story-index-thumb" aria-hidden="true"><img src="' + esc(thumb) + '" alt="" loading="lazy"></span>' : '') +
        '<span><b>' + esc(x.title) + '</b><small>' + esc(x.type || "故事") + ' · ' + esc(String(x.body || "").slice(0, 42)) + '</small></span></button>';
    }).join("");
    root.innerHTML = '<div class="story-layout"><aside class="story-index"><button class="entity-back" type="button">← 返回故事列表</button><div class="story-index-list">' + indexItems + '</div></aside>' +
      '<section class="story-stage"><header class="story-detail-head"><div class="sec-kicker">' + esc(s.type || "故事") + " · " + esc(s.id) + '</div><h1>' + esc(s.title) + '</h1><p>' + esc([s.time, s.place, who].filter(Boolean).join(" · ")) + '</p></header>' +
      '<div class="story-frame"><img class="story-art" alt="故事分镜画面"><div class="story-frame-empty" hidden></div></div><div class="story-art-note">无馆藏图像时显示原创重构画面 · 不作为历史照片</div><p class="story-caption"></p>' +
      '<div class="story-controls"><button type="button" data-act="prev" title="上一格">←</button><button type="button" data-act="play">播放</button><button type="button" data-act="next" title="下一格">→</button><button type="button" data-act="replay">重播</button><input class="story-progress" type="range" min="0" max="100" value="0" aria-label="分镜进度"><span class="story-count"></span></div></section>' +
      '<aside class="story-side"><div class="detail-tabs"><button type="button" class="on" data-tab="content">故事内容</button><button type="button" data-tab="chat">问洛特</button></div><div class="story-side-content" data-panel="content"><h2>故事背景</h2><p>' + esc([s.time, s.place].filter(Boolean).join(" · ") || "背景资料暂缺") + '</p><h2>正文</h2><div class="story-body"></div><h2>人物</h2><p>' + esc(who || "人物资料暂缺") + '</p>' + (ws.length ? '<h2>关联作品</h2><p>' + ws.map(function (w) { return '<a href="#/catalog/' + esc(w.id) + '">' + esc(w.name) + '</a>'; }).join("、") + '</p>' : '') + (s.basis ? '<h2>来源</h2><p>' + esc(s.basis) + '</p>' : '') + '</div><div class="story-chat-host" data-panel="chat"></div></aside></div>';
    root.querySelector(".entity-back").onclick = function () { location.hash = "#/stories"; };

    /* 恢复左侧列表滚动位置；若当前条目不在视野内，只做最小幅度滚动 */
    var indexAside = root.querySelector('.story-index');
    if (indexAside) {
      indexAside.scrollTop = keepScroll;
      var activeItem = indexAside.querySelector('.story-index-item.on');
      if (activeItem) {
        var top = activeItem.offsetTop, bottom = top + activeItem.offsetHeight;
        var viewTop = indexAside.scrollTop, viewBottom = viewTop + indexAside.clientHeight;
        if (top < viewTop + 4) indexAside.scrollTop = Math.max(0, top - 8);
        else if (bottom > viewBottom - 4) indexAside.scrollTop = bottom - indexAside.clientHeight + 8;
      }
    }

    var current = 0, timer = null, started = 0;
    var FRAME_MS = 2000;   /* 一格 2 秒，用户嫌原来 4 秒太拖 */
    var frameBox = root.querySelector(".story-frame"), image = frameBox.querySelector("img"), empty = frameBox.querySelector(".story-frame-empty");
    var caption = root.querySelector(".story-caption"), count = root.querySelector(".story-count"), progress = root.querySelector(".story-progress"), body = root.querySelector(".story-body"), scene = root.querySelector(".story-scene");
    var bodyText = String(s.body || "").trim() || frames.map(function (f) { return f.caption || ""; }).join("");
    var sentences = bodyText.split(/(?<=[。！？；])/).filter(function (t) { return t.trim(); });
    var paragraphs = [];
    for (var pi = 0; pi < sentences.length; pi += 3) paragraphs.push(sentences.slice(pi, pi + 3).join(""));
    body.innerHTML = paragraphs.map(function (t) { return "<p>" + esc(t) + "</p>"; }).join("");
    function updateContext() { if (window.Agent) window.Agent.setContext(s.wid && idx.works[ids(s.wid)[0]], s, { index: current, caption: frames[current].caption, duration: frames[current].duration }); }
    function show(i) { current = (i + frames.length) % frames.length; var f = frames[current]; image.alt = s.title + " · 分镜 " + (current + 1); image.src = f.image || comicSvg(s, f, current); image.style.display = "block"; empty.style.display = "none"; caption.textContent = f.caption || ""; count.textContent = (current + 1) + " / " + frames.length; progress.value = 0; updateContext(); }
    function stop() { if (timer) { clearInterval(timer); timer = null; } root.querySelector('[data-act="play"]').textContent = "播放"; }
    storyCleanup = stop;
    function play() { stop(); started = Date.now(); root.querySelector('[data-act="play"]').textContent = "暂停"; timer = setInterval(function () { var d = FRAME_MS; progress.value = Math.min(100, (Date.now() - started) / d * 100); if (progress.value >= 100) { show(current + 1); started = Date.now(); } }, 100); }
    root.querySelector('[data-act="prev"]').onclick = function () { stop(); show(current - 1); };
    root.querySelector('[data-act="next"]').onclick = function () { stop(); show(current + 1); };
    root.querySelector('[data-act="replay"]').onclick = function () { stop(); show(0); };
    root.querySelector('[data-act="play"]').onclick = function () { timer ? stop() : play(); };
    progress.oninput = function () { started = Date.now() - Number(progress.value) / 100 * FRAME_MS; };
    root.querySelectorAll('.story-index-item').forEach(function (item) {
      item.onclick = function () { location.hash = '#/stories/' + item.getAttribute('data-story'); };
    });
    var side = root.querySelector('.story-side');
    var chatTab = side.querySelector('[data-tab="chat"]');
    var contentTab = side.querySelector('[data-tab="content"]');
    var chatHost = side.querySelector('[data-panel="chat"]');
    var content = side.querySelector('[data-panel="content"]');
    chatTab.onclick = function () {
      chatTab.classList.add('on');
      contentTab.classList.remove('on');
      content.style.display = 'none';
      chatHost.style.display = 'flex';
      chatHost.appendChild(document.getElementById('agent'));
      if (window.Agent) window.Agent.open();
    };
    contentTab.onclick = function () {
      chatTab.classList.remove('on');
      contentTab.classList.add('on');
      chatHost.style.display = 'none';
      content.style.display = 'block';
      if (chatHost.firstElementChild && window.Agent) window.Agent.close();
    };
    show(0);
    if (chatWasOpen) chatTab.click();
  }

  /* ---------------------------------------------------------
     对外
     --------------------------------------------------------- */
  var RENDER = {
    library: renderLibrary,
    workshops: renderWorkshops,
    people: renderPeople,
    stories: renderStories
  };

  function enter(key, id) {
    var view = document.getElementById('view-' + key);
    if (!view || !RENDER[key]) return;
    var root = view.querySelector('.sec-content');
    var story = key === 'stories' && DB.stories.find(function (s) { return s.id === id; });
    if (!story && window.Agent) window.Agent.setContext(null, null);
    RENDER[key](root, story);
    if (!view.classList.contains('sec-detail')) root.scrollTop = scrollMemo[key] || 0;
    else if (story) view.scrollTop = 0;
    root.onscroll = function () {
      if (view.classList.contains('on') && !view.classList.contains('sec-detail')) scrollMemo[key] = root.scrollTop;
    };
  }

  /* 客厅底部的入口条：数字跟数据走，免得改表后对不上 */
  function fillHomeCounts() {
    var n = {
      works: DB.works.length,
      workshops: DB.workshops.length,
      people: DB.people.length,
      stories: DB.stories.length,
      timeline: DB.timeline.length,
      cats: C.CAT_ORDER.filter(function (k) { return C.catCounts()[k]; }).length
    };
    document.querySelectorAll("[data-cnt]").forEach(function (n2) {
      var v = n[n2.getAttribute("data-cnt")];
      if (v != null) n2.textContent = v;
    });
  }

  fillHomeCounts();

  window.Sections = { enter: enter, leaveStory: leaveStory, refresh: fillHomeCounts };
})();
