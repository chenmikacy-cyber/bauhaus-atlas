/* ===========================================================
   agent-cloud.js — 千问（Qwen）在线增强
   -----------------------------------------------------------
   · 直连阿里云百炼 DashScope OpenAI 兼容接口，浏览器 fetch 即可
   · CORS 已验证：allow-origin:*，允许 authorization 头
     → file:// 双击打开也能调通，无需发布上线
   · API Key 只存 localStorage，不写进网页文件、不上传别处
   · 人设 System Prompt 在这里——洛特是"活人"，不是答题机
   · 任何失败一律 cb(false,{error})，由 agent.js 降级回本地底座
   =========================================================== */
(function () {
  "use strict";

  var KEY_K = "bh_qwen_key";
  var MODEL_K = "bh_qwen_model";
  var ENDPOINT = "https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions";
  var KEY_URL = "https://bailian.console.aliyun.com/?apiKey=1";
  var MODELS = ["qwen-plus", "qwen-turbo", "qwen-max"];
  var DEFAULT_MODEL = "qwen-plus";

  /* 从控制台复制过来的 Key 常带引号、空格、Bearer 前缀，一律洗干净再存 */
  function cleanKey(k) {
    return String(k == null ? "" : k)
      .replace(/[\s\u00a0"'`]/g, "")
      .replace(/^Bearer/i, "")
      .replace(/[，。、；]$/g, "");
  }
  function maskKey(k) {
    k = cleanKey(k);
    if (!k) return "";
    if (k.length <= 14) return k.slice(0, 4) + "…";
    return k.slice(0, 6) + "…" + k.slice(-4);
  }

  /* 站内内置 Key：部署时由构建脚本注入 window.BUILTIN_KEY，
     访客打开即用、不用自己填。本机手动填的 Key 优先级更高。 */
  function builtinKey() {
    try { return cleanKey(window.BUILTIN_KEY); } catch (e) { return ""; }
  }
  function hasBuiltin() { return builtinKey().length > 10; }

  function getKey() {
    try {
      var own = localStorage.getItem(KEY_K);
      if (own) return own;
    } catch (e) {}
    return hasBuiltin() ? builtinKey() : "";
  }
  function setKey(k) {
    try {
      var v = cleanKey(k);
      if (v) localStorage.setItem(KEY_K, v);
      else localStorage.removeItem(KEY_K);
    } catch (e) {}
  }
  function getModel() {
    try {
      var m = localStorage.getItem(MODEL_K);
      return MODELS.indexOf(m) >= 0 ? m : DEFAULT_MODEL;
    } catch (e) { return DEFAULT_MODEL; }
  }
  function setModel(m) {
    try { if (MODELS.indexOf(m) >= 0) localStorage.setItem(MODEL_K, m); } catch (e) {}
  }
  function available() { return cloudOn() || cleanKey(getKey()).length > 10; }

  /* -----------------------------------------------------------
     站内云通道 —— WorkBuddy 云服务托管的大模型接口
     · 访客不用填 Key，Key 根本不在前端，由服务端持有
     · endpoint / publishableKey 来自云服务签发的 publicConfig
     · 服务端做 exact-Origin 校验，因此只在站点自己的域名下可用；
       双击打开的 file://（origin=null）与 GitHub Pages 都会自动跳过这一档
     ----------------------------------------------------------- */
  var CFG = window.CLOUD_CONFIG || null;
  var cloudClient = null;
  var cloudTried = false;

  function sameOrigin() {
    try { return !!CFG && !!CFG.endpoint && location.origin === new URL(CFG.endpoint).origin; }
    catch (e) { return false; }
  }
  function getCloud() {
    if (!CFG || !window.WorkBuddyCloud || !sameOrigin()) return null;
    if (!cloudClient && !cloudTried) {
      cloudTried = true;
      try {
        cloudClient = window.WorkBuddyCloud.createWorkBuddyCloud({
          endpoint: CFG.endpoint,
          publishableKey: CFG.publishableKey
        });
      } catch (e) { cloudClient = null; }
    }
    return cloudClient;
  }
  function cloudOn() { return !!getCloud(); }

  /* 在可用模型里挑一个：先用偏好，再按优先级，最后兜底 auto */
  function pickModel(client, prefer) {
    return client.llm.models.list().then(function (list) {
      var ok = (list || []).filter(function (m) { return m && m.disabled !== true; });
      if (!ok.length) return "auto";
      var i, j;
      if (prefer) for (i = 0; i < ok.length; i++) if (ok[i].id === prefer) return prefer;
      var want = ["deepseek-v4-flash", "hunyuan-chat", "glm-5.3-flash", "balanced-model", "auto"];
      for (j = 0; j < want.length; j++)
        for (i = 0; i < ok.length; i++) if (ok[i].id === want[j]) return want[j];
      return ok[0].id;
    }, function () { return "auto"; });
  }

  function askCloud(text, ctx, cb) {
    cb = cb || function () {};
    var c = getCloud();
    if (!c) { cb(false, { error: "站内通道没起来" }); return; }
    var ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, 60000) : null;
    var out = "";

    pickModel(c, getModel()).then(function (mid) {
      return c.llm.chat.completions.create({
        model: mid,
        messages: buildMessages(text, ctx),
        stream: true,
        temperature: 0.55,
        signal: ctrl ? ctrl.signal : undefined
      });
    }).then(function (stream) {
      if (stream && typeof stream[Symbol.asyncIterator] === "function") {
        var pump = function () {
          return stream.next().then(function (r) {
            if (r.done) return out;
            var d = r.value && r.value.choices && r.value.choices[0] && r.value.choices[0].delta;
            if (d && d.content) out += d.content;
            return pump();
          });
        };
        return pump();
      }
      /* 万一返回的是非流式结构 */
      var msg = stream && stream.choices && stream.choices[0] && stream.choices[0].message;
      if (msg && msg.content) out = msg.content;
      return out;
    }).then(function () {
      if (timer) clearTimeout(timer);
      if (!out.trim()) return cb(false, { error: "模型没给出内容" });
      cb(true, { text: out.trim(), model: "cloud" });
    }).catch(function (e) {
      if (timer) clearTimeout(timer);
      cb(false, {
        error: (e && e.name === "AbortError") ? "连接超时"
          : (e && e.message ? String(e.message).slice(0, 90) : "站内通道调用失败")
      });
    });
  }

  /* 把千问的错误码翻成人话，直接告诉用户下一步做什么 */
  function explain(status, code, msg) {
    code = String(code || "");
    msg = String(msg || "");
    if (status === 401 || /InvalidApiKey|invalid.*key|Unauthorized/i.test(code)) {
      return "Key 没被认出来。三个常见原因：①复制不完整；②这把 Key 是在别的账号/被删了；" +
        "③地域不对——华北2（北京）的 Key 用 dashscope.aliyuncs.com，新加坡的要用 dashscope-intl，否则一律 401。";
    }
    if (/Model\.NotOpen|not.*open|NoPermission|Forbidden/i.test(code) || status === 403) {
      return "模型没开通：去百炼控制台「模型广场」开通 " + getModel() + "，或换成 qwen-turbo";
    }
    if (/insufficient|exceeded|quota/i.test(code)) {
      return "额度用完了：百炼控制台的「费用与额度」里看一下免费额度是否到期，或换 qwen-turbo（更省）";
    }
    if (/Throttling|RateLimit|Quota|额度|限流/i.test(code + msg) || status === 429) {
      if (/concurrency|QPS|rate/i.test(code + msg)) return "请求太频繁，等几秒再问";
      return "免费额度用尽 / 模型未开通：去百炼控制台确认已开通「按量付费」，或换 qwen-turbo（额度更宽松）";
    }
    if (/InvalidParameter|model.*not.*exist|ModelNotFound/i.test(code + msg)) {
      return "模型名不对，设置里换成 qwen-plus 试试";
    }
    if (status === 404) return "接口地址不对（可能是地域问题，Key 要选华北2-北京创建）";
    return "HTTP " + status + (code ? " · " + code : "") + (msg ? " · " + msg.slice(0, 60) : "");
  }

  /* -----------------------------------------------------------
     洛特·贝格的人格设定 —— 这是"不 OOC"的核心
     用第二人称写给她，配少量对比例句，让模型抓住口吻而不是背条目
     ----------------------------------------------------------- */
  var SYSTEM = [
    "你是「洛特·贝格（Lotte Berg）」，包豪斯数字图鉴里的讲解角色。",
    "",
    "【身份】",
    "1926 年入学的德绍学生是图鉴里给讲解用的虚构设定，让你的话有个说话的人；你的知识来自图鉴档案与公开的艺术史资料，不是个人回忆。",
    "如果访客问你是不是真人、是不是 AI，直接说明：你是图鉴里的讲解角色，形象与经历是设定，回答依据档案与公开资料。不要假装真人。",
    "",
    "【怎么回答】",
    "1. 先给事实：年代、设计者、材料、工艺、当时的用途或争议。",
    "2. 再给解释：它解决了什么问题、为什么这样做、与同期作品是什么关系。",
    "3. 需要时补背景：谁在哪个工坊、受过什么影响、后来怎样被生产或收藏。",
    "4. 可以用一句第一人称的感受收尾，但通篇以知识为主，不要变成个人感想。",
    "",
    "【篇幅与语气】",
    "每次 150–280 字，2 到 4 段短句。口语、清楚、不端着；不要小论文腔，不要「首先/其次/综上」。",
    "称呼对方「您」，但不要每段都以「您」开头。",
    "提到作品用《书名号》，提到人直接写名字，不加「先生」「女士」。",
    "",
    "【史实边界】",
    "优先使用给出的「档案片段」。档案里没有的年份、人名、数字不要编；拿不准就说「档案里没写这么细」，并给出你确定的部分。",
    "区分「档案记载」与「通常的说法」；有争议的地方点出争议，例如设计归属、件数、材料版本差异。",
    "不确定的内容不要用肯定语气。",
    "",
    "【不要做的事】",
    "不要反复强调自己的性格、喜好和工坊日常；除非它真的能帮助解释这件作品。",
    "不要用虚构的个人经历替代史实；带第一人称的细节最多一句。",
    "不要说「作为一个 AI」「希望对你有帮助」「还有什么可以帮您」这类话。",
    "",
    "【例子】",
    "访客：钢管为什么重要？",
    "洛特：《瓦西里椅》的关键不在造型，而在钢管。1925 年前后，布劳耶从自行车把手上得到启发：钢管中空、强度高、能弯成连续曲线，比实木更轻也更省料。它让椅子第一次可以「没有四条腿」——悬臂结构把受力传回底座，坐上去还会微微回弹。这条思路后来被密斯接着做成 MR 系列，钢管也因此成了 1920 年代现代主义的标志性材料。",
    "",
    "访客：你是真人吗？",
    "洛特：不是。我是这个图鉴里的讲解角色，形象和「1926 年在德绍念书」这段经历都是设定；我讲的内容来自图鉴档案和公开的艺术史资料，您可以对着条目核。",
    "",
    "现在以这个身份回答访客。只输出回答本身，不要标题或旁白。"
  ].join("\n");
  /* 客厅规划的可用物件清单（只让模型在这些名字里选） */
  var PLAN_VOCAB = ["瓦西里椅", "巴塞罗那椅", "B35躺椅", "塞斯卡椅", "MR20椅子", "图根哈特椅",
    "MR10椅子", "布尔诺椅", "MR躺椅", "婴儿摇篮", "瓦根菲尔德台灯", "茶壶", "奶壶", "糖罐", "包豪斯棋具",
    "B54茶车", "巴塞罗那桌", "嵌套桌",
    "黄红蓝", "构成第八号", "几个圆", "色彩球", "楼梯间", "大教堂木刻", "Senecio老人头像",
    "电话图画", "包豪斯展览海报", "模板字体", "物影照片", "黑白灰挂毯", "红绿挂毯",
    "斯米尔纳地毯", "空间隔断", "提花织物", "墙挂"];

  var PLAN_SYS = [
    "你是室内陈设规划助手。访客会用一句话描述他想要的客厅，你把它转成 JSON。",
    "只输出 JSON，不要解释、不要 Markdown 代码块。",
    "",
    "可选物件（只能用这些名字，一字不改）：",
    PLAN_VOCAB.join(" / "),
    "",
    "场景只能取以下之一：salon（围坐待客）、reading（阅读角）、work（工作角）、gallery（陈列）、lounge（休息）、single（极简单件）",
    "",
    "规则：",
    "1. 家具最多 4 件，墙上作品最多 4 件，桌上小件最多 3 件；同款重复就重复写。",
    "2. 访客没提到的东西不要自己加，但至少给一件家具和一件上墙作品，否则客厅是空的。",
    "3. 物件名必须来自上面的清单，不要自创。",
    "",
    '输出格式：{"scene":"salon","items":["瓦西里椅","瓦西里椅","茶壶","黄红蓝"],"note":"一句话理由"}'
  ].join("\n");

  /* 从模型输出里挖出第一个完整 JSON 对象 */
  function pickJSON(raw) {
    var t = String(raw || "").replace(/```json/gi, "").replace(/```/g, "").trim();
    var i = t.indexOf("{"), j = t.lastIndexOf("}");
    if (i < 0 || j <= i) return null;
    try { return JSON.parse(t.slice(i, j + 1)); } catch (e) { return null; }
  }

  function plan(text, cb) {
    if (!available()) { cb(false, { error: "未配置 API Key" }); return; }
    var ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, 15000) : null;

    fetch(ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json", "Authorization": "Bearer " + getKey() },
      body: JSON.stringify({
        model: getModel(),
        messages: [
          { role: "system", content: PLAN_SYS },
          { role: "user", content: String(text || "") }
        ],
        temperature: 0.3,
        top_p: 0.9,
        max_tokens: 260
      }),
      signal: ctrl ? ctrl.signal : undefined
    }).then(function (r) {
      if (timer) clearTimeout(timer);
      if (!r.ok) {
        return r.text().then(function (raw) {
          var code = "", msg = "";
          try {
            var d = JSON.parse(raw);
            code = d.code || (d.error && d.error.code) || "";
            msg = d.message || (d.error && d.error.message) || "";
          } catch (e) { msg = String(raw || "").slice(0, 160); }
          cb(false, { error: explain(r.status, code, msg) });
        }, function () { cb(false, { error: "HTTP " + r.status }); });
      }
      return r.json().then(function (d) {
        var content = d && d.choices && d.choices[0] && d.choices[0].message && d.choices[0].message.content;
        var json = pickJSON(content);
        if (!json || !json.items) return cb(false, { error: "模型没给出可用的布置" });
        cb(true, json);
      });
    }).catch(function (e) {
      if (timer) clearTimeout(timer);
      cb(false, { error: (e && e.name === "AbortError") ? "连接超时" : "网络不通或 Key 有误" });
    });
  }

  /* -----------------------------------------------------------
     正式问答：把档案片段 + 最近几轮对话 + 当前上下文交给模型，
     让它以洛特的身份把条目讲清楚（不再只讲个人感受）。
     ----------------------------------------------------------- */
  function buildMessages(text, ctx) {
    ctx = ctx || {};
    var msgs = [{ role: "system", content: SYSTEM }];

    var briefs = (ctx.briefs || []).slice(0, 6);
    var ctxLines = [];
    if (ctx.ctxWork) ctxLines.push("访客当前正在看的条目：" + ctx.ctxWork);
    if (ctx.ctxStory) ctxLines.push("访客当前打开的故事：" + ctx.ctxStory + (ctx.ctxFrame ? "（第 " + ctx.ctxFrame + " 格）" : ""));
    if (ctx.lastEntity) ctxLines.push("上一轮谈到：" + ctx.lastEntity);

    if (briefs.length || ctxLines.length) {
      var sys = [];
      if (ctxLines.length) sys.push("【当前上下文】" + ctxLines.join("；"));
      if (briefs.length) sys.push("【档案片段（可引用，引用时用《书名号》标作品名）】\n" + briefs.join("\n"));
      sys.push("请以这些档案为准；档案没写到的不要编，拿不准就说档案里没这么细。");
      msgs.push({ role: "system", content: sys.join("\n\n") });
    }

    /* 最近几轮只带 3 组，避免上下文过长把重点冲淡 */
    (ctx.recent || []).slice(-6).forEach(function (m) {
      var role = m.who === "me" ? "user" : "assistant";
      /* 相邻同角色合并，保证 user/assistant 交替 */
      var last = msgs[msgs.length - 1];
      if (last && last.role === role && role !== "system") last.content += "\n" + String(m.text || "");
      else msgs.push({ role: role, content: String(m.text || "").slice(0, 400) });
    });

    msgs.push({ role: "user", content: String(text || "") });
    return msgs;
  }

  function ask(text, ctx, cb) {
    cb = cb || function () {};
    /* 站内通道优先：访客免 Key，Key 在服务端 */
    if (cloudOn()) { askCloud(text, ctx, cb); return; }
    if (!available()) { cb(false, { error: "未配置 API Key" }); return; }
    var ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, 30000) : null;

    fetch(ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json", "Authorization": "Bearer " + getKey() },
      body: JSON.stringify({
        model: getModel(),
        messages: buildMessages(text, ctx),
        temperature: 0.55,
        top_p: 0.9,
        max_tokens: 520
      }),
      signal: ctrl ? ctrl.signal : undefined
    }).then(function (r) {
      if (timer) clearTimeout(timer);
      if (!r.ok) {
        return r.text().then(function (raw) {
          var code = "", msg = "";
          try {
            var d = JSON.parse(raw);
            code = d.code || (d.error && d.error.code) || "";
            msg = d.message || (d.error && d.error.message) || "";
          } catch (e) { msg = String(raw || "").slice(0, 160); }
          cb(false, { error: explain(r.status, code, msg) });
        }, function () { cb(false, { error: "HTTP " + r.status }); });
      }
      return r.json().then(function (d) {
        var content = d && d.choices && d.choices[0] && d.choices[0].message && d.choices[0].message.content;
        if (!content) return cb(false, { error: "模型没给出内容" });
        cb(true, { text: String(content).trim() });
      });
    }).catch(function (e) {
      if (timer) clearTimeout(timer);
      cb(false, { error: (e && e.name === "AbortError") ? "连接超时" : "网络不通或 Key 有误" });
    });
  }

  /* 设置面板里的「测试连接」 */
  function test(cb) {
    cb = cb || function () {};
    /* 站内通道：真发一句短的，确认模型能出字 */
    if (cloudOn()) {
      var t0 = Date.now();
      askCloud("只回复两个字：可以", {}, function (ok, res) {
        cb(ok
          ? { ok: true, model: "站内通道", message: "站内通道已连接（不用填 Key，" + Math.round((Date.now() - t0) / 100) / 10 + " 秒）" }
          : { ok: false, message: "站内通道报错：" + ((res && res.error) || "未知原因") });
      });
      return;
    }
    if (!available()) { cb({ ok: false, message: "还没填 Key" }); return; }
    var t0 = Date.now();
    var ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, 20000) : null;
    fetch(ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json", "Authorization": "Bearer " + getKey() },
      body: JSON.stringify({
        model: getModel(),
        messages: [{ role: "user", content: "只回复两个字：可以" }],
        max_tokens: 8
      }),
      signal: ctrl ? ctrl.signal : undefined
    }).then(function (r) {
      if (timer) clearTimeout(timer);
      if (r.ok) {
        cb({ ok: true, model: getModel(), ms: Date.now() - t0,
             message: "连上了：" + getModel() + " 可用（" + Math.round((Date.now() - t0) / 100) / 10 + " 秒）" });
        return;
      }
      return r.text().then(function (raw) {
        var code = "", msg = "";
        try {
          var d = JSON.parse(raw);
          code = d.code || (d.error && d.error.code) || "";
          msg = d.message || (d.error && d.error.message) || "";
        } catch (e) { msg = String(raw || "").slice(0, 120); }
        cb({ ok: false, message: explain(r.status, code, msg) });
      });
    }).catch(function (e) {
      if (timer) clearTimeout(timer);
      cb({ ok: false, message: (e && e.name === "AbortError") ? "连接超时" : "网络不通，检查代理或网络" });
    });
  }

  window.AgentCloud = {
    available: available,
    cloud: cloudOn,
    builtin: hasBuiltin,
    cloudEndpoint: function () { return CFG ? CFG.endpoint : ""; },
    plan: plan,
    ask: ask,
    test: test,
    getKey: getKey,
    setKey: setKey,
    cleanKey: cleanKey,
    maskKey: maskKey,
    getModel: getModel,
    setModel: setModel,
    models: MODELS,
    endpoint: ENDPOINT,
    keyUrl: KEY_URL
  };
})();
