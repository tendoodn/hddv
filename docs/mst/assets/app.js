/* ==========================================================================
   AutoTax · Tra cứu MST — ứng dụng web độc lập
   --------------------------------------------------------------------------
   · Nguồn dữ liệu: AutoTax Edge broker (được cấp phép) + Cổng Thuế (CAPTCHA
     do cổng cấp và cổng xác minh — giữ nguyên cơ chế xác minh).
   · Một MST trả về nhiều nhóm: Nguồn API / Cổng DN / Cổng TNCN. Không nhóm nào
     ghi đè nhóm nào.
   · OCR chạy trong Web Worker, tài nguyên nằm trong Cache Storage.
   · Không lưu thông tin cá nhân lâu dài: kết quả chỉ nằm trong bộ nhớ tab.
   ========================================================================== */
(function () {
  "use strict";

  const CFG = Object.assign(
    {
      version: "1.0.0",
      apiBase: "/mst/api",
      brokerUrl: "",
      maxBatch: 50,
      maxTries: 6,
      requestTimeout: 30000,
      portalGapMs: 1500,
      rateLimitWaitMs: 8000,
      historyLimit: 10,
    },
    window.AUTOTAX_MST_CONFIG || {}
  );

  const LS_OPTS = "autotax.mst.opts.v1";
  const LS_THEME = "autotax.mst.theme.v1";
  const SS_HISTORY = "autotax.mst.history.v1";
  const OCR_WORKER_URL = "/mst/assets/worker/ocr.worker.js";

  const $ = (id) => document.getElementById(id);

  const PORTALS = {
    business: { key: "business", label: "Cổng DN", long: "Cổng người nộp thuế", tag: "dn" },
    personal: { key: "personal", label: "Cổng TNCN", long: "Cổng TNCN", tag: "tncn" },
  };

  const ERR_TEXT = {
    captcha_invalid: "Mã xác nhận chưa đúng",
    official_session_required: "Phiên CAPTCHA đã hết",
    official_captcha_unavailable: "Cổng Thuế chưa trả ảnh CAPTCHA",
    official_captcha_invalid_type: "Ảnh CAPTCHA không hợp lệ",
    official_response_unrecognized: "Cổng Thuế trả trang không nhận diện được",
    official_lookup_rate_limited: "Cổng Thuế đang giới hạn lượt",
    official_page_http_429: "Cổng Thuế đang giới hạn lượt (429)",
    official_captcha_http_429: "Cổng Thuế đang giới hạn lượt (429)",
    official_captcha_rate_limited: "Cổng Thuế đang giới hạn lượt",
    rate_limited: "Nguồn đang giới hạn lượt",
    invalid_tax_code: "MST không đúng định dạng",
    upstream_unavailable: "Nguồn tạm thời không phản hồi",
    captcha_required: "Thiếu CAPTCHA",
    op_not_allowed: "Thao tác không được phép",
    no_result: "Không có dữ liệu",
    captcha_failed: "Không đọc được CAPTCHA",
    timeout: "Nguồn phản hồi quá lâu",
    network: "Không kết nối được nguồn",
  };

  const ui = {
    input: $("mstInput"),
    inputCount: $("inputCount"),
    go: $("goBtn"),
    stop: $("stopBtn"),
    paste: $("pasteBtn"),
    clear: $("clearBtn"),
    optPortal: $("optPortal"),
    optOcr: $("optOcr"),
    optStop: $("optStop"),
    progressCard: $("progressCard"),
    bar: $("bar"),
    barFill: $("barFill"),
    progNum: $("progNum"),
    spinner: $("spinner"),
    statusText: $("statusText"),
    statusPhase: $("statusPhase"),
    alertBox: $("alertBox"),
    manualCard: $("manualCard"),
    manualContext: $("manualContext"),
    capimg: $("capimg"),
    capinput: $("capinput"),
    capsubmit: $("capsubmit"),
    manualSkip: $("manualSkip"),
    resultsCard: $("resultsCard"),
    tbody: $("tbody"),
    emptyState: $("emptyState"),
    emptyText: $("emptyText"),
    countLabel: $("countLabel"),
    filterSeg: $("filterSeg"),
    tableWrap: $("tableWrap"),
    historyCard: $("historyCard"),
    historyList: $("historyList"),
    historyClear: $("historyClear"),
    statTotal: $("statTotal"),
    statOk: $("statOk"),
    statFail: $("statFail"),
    statNnt: $("statNnt"),
    statTncn: $("statTncn"),
    statTime: $("statTime"),
    themeBtn: $("themeBtn"),
    themeIcon: $("themeIcon"),
    themeLabel: $("themeLabel"),
    installBtn: $("installBtn"),
    settingsBtn: $("settingsBtn"),
    settingsDialog: $("settingsDialog"),
    detailDialog: $("detailDialog"),
    detailKv: $("detailKv"),
    setTheme: $("setTheme"),
    setTransport: $("setTransport"),
    setOcr: $("setOcr"),
    setCache: $("setCache"),
    setVersion: $("setVersion"),
    verLabel: $("verLabel"),
    clearCacheBtn: $("clearCacheBtn"),
    clearDataBtn: $("clearDataBtn"),
    toastWrap: $("toastWrap"),
    maxLabel: $("maxLabel"),
  };

  /* ------------------------------- tiện ích ------------------------------- */

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  function bytesLabel(n) {
    if (!n && n !== 0) return "—";
    const u = ["B", "KB", "MB", "GB"];
    let i = 0;
    let v = n;
    while (v >= 1024 && i < u.length - 1) {
      v /= 1024;
      i++;
    }
    return (v >= 10 || i === 0 ? Math.round(v) : v.toFixed(1)) + " " + u[i];
  }

  function stamp() {
    const d = new Date();
    const p = (n) => String(n).padStart(2, "0");
    return (
      d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()) + "_" + p(d.getHours()) + p(d.getMinutes())
    );
  }

  function duration(ms) {
    const s = Math.round(ms / 1000);
    if (s < 60) return s + "s";
    const m = Math.floor(s / 60);
    return m + "m" + String(s % 60).padStart(2, "0");
  }

  function normalizeMst(raw) {
    const s = String(raw == null ? "" : raw).trim();
    if (!/^\d{10}(?:-?\d{3})?$|^\d{12}$/.test(s)) return null;
    const digits = s.replace(/\D/g, "");
    if (![10, 12, 13].includes(digits.length)) return null;
    const kind = digits.length === 12 ? "personal" : digits.length === 13 ? "branch" : "business";
    const display = digits.length === 13 ? digits.slice(0, 10) + "-" + digits.slice(10) : digits;
    return {
      digits,
      display,
      kind,
      lookupDigits: digits.length === 13 ? digits.slice(0, 10) : digits,
    };
  }

  function parseList(raw) {
    const valid = [];
    const invalid = [];
    const seen = new Set();
    for (const tok of String(raw || "").split(/[\s,;|]+/)) {
      if (!tok) continue;
      const n = normalizeMst(tok);
      if (!n) {
        invalid.push(tok);
        continue;
      }
      if (seen.has(n.digits)) continue;
      seen.add(n.digits);
      valid.push(n);
    }
    return { valid, invalid };
  }

  /* --------------------------------- toast -------------------------------- */

  function toast(text, kind) {
    const el = document.createElement("div");
    el.className = "toast" + (kind ? " " + kind : "");
    el.textContent = text;
    ui.toastWrap.appendChild(el);
    setTimeout(() => {
      el.style.opacity = "0";
      el.style.transition = "opacity .2s";
      setTimeout(() => el.remove(), 220);
    }, 2600);
  }

  /* --------------------------------- alert -------------------------------- */

  function setAlert(kind, text, actions) {
    ui.alertBox.innerHTML = "";
    if (!kind) {
      ui.alertBox.hidden = true;
      return;
    }
    const box = document.createElement("div");
    box.className = "alert " + kind;
    const ic = document.createElement("span");
    ic.className = "ic";
    ic.textContent = kind === "error" ? "!" : kind === "warn" ? "!" : kind === "ok" ? "✓" : "i";
    const body = document.createElement("div");
    body.className = "body";
    body.textContent = text;
    if (actions && actions.length) {
      const row = document.createElement("div");
      row.style.marginTop = "7px";
      row.style.display = "flex";
      row.style.gap = "8px";
      row.style.flexWrap = "wrap";
      for (const a of actions) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "btn btn-sm";
        b.textContent = a.label;
        b.addEventListener("click", a.onClick);
        row.appendChild(b);
      }
      body.appendChild(row);
    }
    box.append(ic, body);
    ui.alertBox.appendChild(box);
    ui.alertBox.hidden = false;
  }

  /* ------------------------------- tuỳ chọn -------------------------------- */

  const opts = { portal: "auto", ocr: true, stop: true };

  function loadOpts() {
    try {
      const saved = JSON.parse(localStorage.getItem(LS_OPTS) || "{}");
      if (saved && typeof saved === "object") {
        if (["auto", "primary", "off"].includes(saved.portal)) opts.portal = saved.portal;
        if (typeof saved.ocr === "boolean") opts.ocr = saved.ocr;
        if (typeof saved.stop === "boolean") opts.stop = saved.stop;
      }
    } catch (e) {
      /* ignore */
    }
    ui.optPortal.value = opts.portal;
    ui.optOcr.checked = opts.ocr;
    ui.optStop.checked = opts.stop;
  }

  function saveOpts() {
    try {
      localStorage.setItem(LS_OPTS, JSON.stringify(opts));
    } catch (e) {
      /* ignore */
    }
  }

  /* --------------------------------- theme -------------------------------- */

  const THEMES = ["system", "light", "dark"];
  let theme = "system";

  function applyTheme(next) {
    theme = THEMES.includes(next) ? next : "system";
    const dark =
      theme === "dark" || (theme === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
    document.documentElement.setAttribute("data-theme", dark ? "dark" : "light");
    ui.themeIcon.textContent = dark ? "☀" : "☾";
    ui.themeLabel.textContent = dark ? "Sáng" : "Tối";
    ui.setTheme.value = theme;
    try {
      localStorage.setItem(LS_THEME, theme);
    } catch (e) {
      /* ignore */
    }
  }

  ui.themeBtn.addEventListener("click", () => {
    const dark = document.documentElement.getAttribute("data-theme") === "dark";
    applyTheme(dark ? "light" : "dark");
  });

  ui.setTheme.addEventListener("change", () => applyTheme(ui.setTheme.value));

  window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
    if (theme === "system") applyTheme("system");
  });

  /* ------------------------------- transport ------------------------------- */

  const transport = { mode: "unknown", detail: "Đang kiểm tra…" };

  function apiUrl(path) {
    const base = String(CFG.apiBase || "").replace(/\/+$/, "");
    return base + path;
  }

  async function pingProxy() {
    if (!CFG.apiBase) return false;
    try {
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), 4000);
      const res = await fetch(apiUrl("/health"), { cache: "no-store", signal: ctl.signal });
      clearTimeout(timer);
      if (!res.ok) return false;
      const data = await res.json().catch(() => null);
      return !!(data && data.ok);
    } catch (e) {
      return false;
    }
  }

  async function ensureTransport() {
    if (transport.mode !== "unknown") return transport;
    const ok = await pingProxy();
    transport.mode = ok ? "proxy" : "direct";
    transport.detail = ok
      ? "Proxy cùng gốc " + apiUrl("")
      : "Gọi trực tiếp AutoTax Edge (không qua proxy)";
    updateSettingsView();
    return transport;
  }

  class ApiError extends Error {
    constructor(code, extra) {
      super(code);
      this.code = code;
      this.extra = extra || {};
    }
  }

  class RateLimitError extends Error {
    constructor(source) {
      super("rate_limited");
      this.code = "rate_limited";
      this.source = source || "upstream";
    }
  }

  class AbortError extends Error {
    constructor() {
      super("aborted");
      this.code = "aborted";
    }
  }

  function isRateLimit(err) {
    const code = String((err && (err.code || err.message)) || "");
    return /rate_limited|429/i.test(code);
  }

  function errText(code) {
    return ERR_TEXT[code] || String(code || "Lỗi không xác định");
  }

  async function rpc(payload, timeout) {
    let lastErr = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        return await rpcOnce(payload, timeout);
      } catch (e) {
        lastErr = e;
        // Lỗi vặt từ nguồn (kết nối bị đóng, upstream chập chờn) -> thử lại 1 lần.
        if (attempt === 0 && !isRateLimit(e) && /network|timeout|body from connection|upstream|fetch failed|http_5/i.test(String(e.code || e.message))) {
          await sleep(500);
          continue;
        }
        throw e;
      }
    }
    throw lastErr;
  }

  async function rpcOnce(payload, timeout) {
    const tr = await ensureTransport();
    const url =
      tr.mode === "proxy" ? apiUrl("/rpc") : CFG.brokerUrl + "?forceFunctionRegion=ap-southeast-1";

    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeout || CFG.requestTimeout);
    let res;
    try {
      res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        cache: "no-store",
        signal: ctl.signal,
      });
    } catch (e) {
      clearTimeout(timer);
      if (e && e.name === "AbortError") throw new ApiError("timeout");
      throw new ApiError("network");
    }
    clearTimeout(timer);

    const data = await res.json().catch(() => null);
    if (res.status === 429) throw new RateLimitError("rate");
    if (!res.ok) throw new ApiError((data && data.error) || "http_" + res.status, { status: res.status });
    if (!data) throw new ApiError("invalid_response");
    if (data.error) {
      if (/rate_limited/i.test(String(data.error))) throw new RateLimitError("upstream");
      throw new ApiError(String(data.error), { data });
    }
    return data;
  }

  /* ---------------------------------- OCR --------------------------------- */

  const ocr = {
    worker: null,
    seq: 1,
    pending: new Map(),
    initPromise: null,
    state: "idle",
    error: "",
    cache: null,

    init() {
      if (this.initPromise) return this.initPromise;
      this.state = "loading";
      updateSettingsView();
      this.initPromise = new Promise((resolve, reject) => {
        if (typeof Worker === "undefined") {
          this.state = "failed";
          this.error = "Trình duyệt không hỗ trợ Web Worker";
          reject(new Error(this.error));
          return;
        }
        let w;
        try {
          w = new Worker(OCR_WORKER_URL);
        } catch (e) {
          this.state = "failed";
          this.error = "Không tạo được Web Worker";
          reject(new Error(this.error));
          return;
        }
        this.worker = w;
        const timer = setTimeout(() => {
          this.state = "failed";
          this.error = "Hết thời gian nạp model";
          reject(new Error(this.error));
        }, 90000);

        w.addEventListener("message", (ev) => {
          const msg = ev.data || {};
          if (msg.t === "ready") {
            clearTimeout(timer);
            this.state = "ready";
            this.cache = msg.cached || null;
            updateSettingsView();
            resolve(true);
            return;
          }
          if (msg.t === "fatal") {
            clearTimeout(timer);
            this.state = "failed";
            this.error = String(msg.error || "Lỗi model");
            updateSettingsView();
            reject(new Error(this.error));
            return;
          }
          if (msg.t === "result") {
            const p = this.pending.get(msg.id);
            if (!p) return;
            this.pending.delete(msg.id);
            if (msg.error) this.error = String(msg.error);
            p.resolve(msg.code || null);
          }
        });
        w.addEventListener("error", (e) => {
          clearTimeout(timer);
          this.state = "failed";
          this.error = (e && e.message) || "Worker lỗi";
          updateSettingsView();
          reject(new Error(this.error));
        });
        w.postMessage({ t: "init" });
      });
      return this.initPromise;
    },

    async solve(dataUrl) {
      try {
        await this.init();
      } catch (e) {
        return null;
      }
      const bytes = dataUrlToBytes(dataUrl);
      if (!bytes) return null;
      const id = this.seq++;
      const buffer = bytes.buffer;
      return new Promise((resolve) => {
        const timer = setTimeout(() => {
          this.pending.delete(id);
          resolve(null);
        }, 25000);
        this.pending.set(id, {
          resolve: (v) => {
            clearTimeout(timer);
            resolve(v);
          },
        });
        this.worker.postMessage({ t: "ocr", id, buffer }, [buffer]);
      });
    },
  };

  function dataUrlToBytes(dataUrl) {
    const s = String(dataUrl || "");
    const comma = s.indexOf(",");
    if (comma < 0) return null;
    const meta = s.slice(0, comma);
    const body = s.slice(comma + 1);
    if (!/base64/i.test(meta)) return null;
    try {
      const bin = atob(body);
      const out = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
      return out;
    } catch (e) {
      return null;
    }
  }

  /* --------------------------- CAPTCHA nhập tay --------------------------- */

  let manualResolver = null;
  let manualCtx = null;

  function closeManual(result) {
    ui.manualCard.classList.add("hidden");
    ui.capimg.removeAttribute("src");
    ui.capinput.value = "";
    const r = manualResolver;
    manualResolver = null;
    manualCtx = null;
    if (r) r(result);
  }

  function askManual(portal, rec, cap) {
    manualCtx = { portal, rec, session: cap.session };
    ui.manualContext.textContent =
      "CAPTCHA " + PORTALS[portal].long + " chưa đọc được — nhập giúp một lần cho MST " + rec.mst + ":";
    ui.manualCard.classList.remove("hidden");
    ui.capimg.src = cap.image;
    ui.capinput.value = "";
    ui.capinput.focus();
    ui.manualCard.scrollIntoView({ block: "nearest", behavior: "smooth" });
    return new Promise((resolve) => {
      // Không để cả lượt tra bị treo nếu người dùng không nhập.
      const timer = setTimeout(() => {
        if (manualResolver) closeManual(null);
      }, 120000);
      manualResolver = (v) => {
        clearTimeout(timer);
        resolve(v);
      };
    });
  }

  ui.capsubmit.addEventListener("click", () => {
    const code = ui.capinput.value.trim().toLowerCase();
    if (!code || !manualCtx) return;
    const ctx = manualCtx;
    closeManual({ code, session: ctx.session });
  });

  ui.capinput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      ui.capsubmit.click();
    }
  });

  ui.manualSkip.addEventListener("click", () => closeManual(null));

  ui.capimg.addEventListener("click", async () => {
    if (!manualCtx) return;
    const portal = manualCtx.portal;
    ui.manualContext.textContent = "Đang lấy mã CAPTCHA khác…";
    try {
      const cap = await rpc({ op: "official_captcha", kind: portal });
      if (!manualCtx) return;
      manualCtx.session = cap.session;
      ui.capimg.src = cap.image;
      ui.manualContext.textContent = "CAPTCHA " + PORTALS[portal].long + " — nhập mã mới trong hình:";
      ui.capinput.value = "";
      ui.capinput.focus();
    } catch (e) {
      ui.manualContext.textContent = "Không lấy được mã mới: " + errText(e.code || e.message);
    }
  });

  /* --------------------------------- state -------------------------------- */

  const state = {
    running: false,
    aborted: false,
    paused: null,
    records: [],
    filter: "all",
    startedAt: 0,
    finishedAt: 0,
    unitsDone: 0,
    unitsTotal: 0,
  };

  function createRecord(item) {
    return {
      mst: item.display,
      digits: item.digits,
      kind: item.kind,
      lookupDigits: item.lookupDigits,
      groups: {},
      errors: {},
      busy: {},
      attempts: {},
      noData: false,
    };
  }

  function groupLabel(key) {
    if (key === "api") return "Nguồn API";
    return PORTALS[key] ? PORTALS[key].label : key;
  }

  function groupTagClass(key) {
    if (key === "api") return "api";
    return PORTALS[key] ? PORTALS[key].tag : "api";
  }

  function portalOrder(rec) {
    return rec.kind === "personal" ? ["personal", "business"] : ["business", "personal"];
  }

  function requestedPortals(rec) {
    if (opts.portal === "off") return [];
    if (opts.portal === "primary") return [portalOrder(rec)[0]];
    return portalOrder(rec);
  }

  function recordRows(rec) {
    const out = [];
    for (const key of ["api", ...portalOrder(rec)]) {
      const g = rec.groups[key];
      if (!g) continue;
      for (const row of g.rows || []) out.push({ key, row });
    }
    return out;
  }

  /* -------------------------------- render -------------------------------- */

  let renderQueued = false;
  function render() {
    if (renderQueued) return;
    renderQueued = true;
    requestAnimationFrame(() => {
      renderQueued = false;
      renderTable();
      renderStats();
    });
  }

  function statusTag(text) {
    const el = document.createElement("span");
    const t = String(text || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase();
    let cls = "state-na";
    if (/dang hoat dong|dang lam viec|hoat dong/.test(t)) cls = "state-ok";
    else if (/ngung|khong|cham dut/.test(t)) cls = "state-bad";
    el.className = "tag " + cls;
    el.textContent = text || "—";
    return el;
  }

  function sourceTag(key) {
    const el = document.createElement("span");
    el.className = "tag " + groupTagClass(key);
    el.textContent = groupLabel(key);
    return el;
  }

  function cell(label, node, cls) {
    const td = document.createElement("td");
    if (cls) td.className = cls;
    td.dataset.label = label;
    if (typeof node === "string") td.textContent = node;
    else if (node) td.appendChild(node);
    return td;
  }

  function groupChip(rec, key) {
    const chip = document.createElement("span");
    const g = rec.groups[key];
    const err = rec.errors[key];
    if (rec.busy[key]) {
      chip.className = "chip busy";
      chip.textContent = groupLabel(key) + ": đang tra…";
      return chip;
    }
    if (g) {
      const n = (g.rows || []).length;
      chip.className = "chip " + (n ? "ok" : "warn");
      chip.textContent = groupLabel(key) + ": " + (n ? n + " dòng" : "không có dữ liệu");
      return chip;
    }
    if (err) {
      chip.className = "chip bad";
      chip.textContent = groupLabel(key) + ": " + errText(err.code);
      return chip;
    }
    chip.className = "chip";
    chip.textContent = groupLabel(key) + ": chưa tra";
    return chip;
  }

  function renderTable() {
    const records = state.records;
    const frag = document.createDocumentFragment();
    let rowIndex = 0;
    let visible = 0;

    for (const rec of records) {
      const rows = recordRows(rec);
      const failed = Object.keys(rec.errors).length > 0 && !rows.length;
      const passing =
        state.filter === "all" ||
        (state.filter === "api" && rec.groups.api && (rec.groups.api.rows || []).length) ||
        (state.filter === "portal" &&
          ((rec.groups.business && (rec.groups.business.rows || []).length) ||
            (rec.groups.personal && (rec.groups.personal.rows || []).length))) ||
        (state.filter === "fail" && failed);

      if (!passing) continue;
      visible++;

      const head = document.createElement("tr");
      head.className = "group";
      const htd = document.createElement("td");
      htd.colSpan = 8;
      const wrap = document.createElement("div");
      wrap.className = "group-in";

      const mstEl = document.createElement("span");
      mstEl.className = "mst";
      mstEl.textContent = "MST " + rec.mst;
      wrap.appendChild(mstEl);

      for (const key of ["api", ...portalOrder(rec)]) {
        if (key === "api" || rec.groups[key] || rec.errors[key] || rec.busy[key] || requestedPortals(rec).includes(key)) {
          wrap.appendChild(groupChip(rec, key));
        }
      }

      const act = document.createElement("div");
      act.className = "act";
      const refresh = document.createElement("button");
      refresh.type = "button";
      refresh.className = "btn btn-sm";
      refresh.textContent = "Tra lại";
      refresh.addEventListener("click", () => {
        if (state.running) return toast("Đang tra, chờ chút.");
        requery(rec);
      });
      act.appendChild(refresh);

      if (opts.portal !== "off" && !state.running) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "btn btn-sm";
        b.textContent = "Đối chiếu Cổng Thuế";
        b.addEventListener("click", () => requeryPortal(rec));
        act.appendChild(b);
      }
      wrap.appendChild(act);
      htd.appendChild(wrap);
      head.appendChild(htd);
      frag.appendChild(head);

      if (rows.length) {
        for (const { key, row } of rows) {
          rowIndex++;
          const tr = document.createElement("tr");
          tr.className = "row";
          tr.appendChild(cell("STT", String(rowIndex), "c-stt"));
          tr.appendChild(cell("Nguồn", sourceTag(key), "c-src"));
          tr.appendChild(cell("MST", row.mst || rec.mst, "c-mst"));
          tr.appendChild(cell("Tên", row.name || "—", "c-name"));
          tr.appendChild(cell("Địa chỉ", row.address || "—", "c-addr"));
          tr.appendChild(cell("Cơ quan thuế", row.office || "—", "c-office"));
          tr.appendChild(cell("Trạng thái", statusTag(row.status), "c-status"));
          const actionTd = document.createElement("td");
          actionTd.className = "c-act";
          actionTd.dataset.label = "";
          const detail = document.createElement("button");
          detail.type = "button";
          detail.className = "btn btn-sm";
          detail.textContent = "Chi tiết";
          detail.addEventListener("click", () => showDetail(rec, key, row));
          actionTd.appendChild(detail);
          tr.appendChild(actionTd);
          frag.appendChild(tr);
        }
      } else {
        rowIndex++;
        const tr = document.createElement("tr");
        tr.className = "row";
        tr.appendChild(cell("STT", String(rowIndex), "c-stt"));
        const td = document.createElement("td");
        td.colSpan = 7;
        const errKeys = Object.keys(rec.errors);
        td.className = errKeys.length ? "mst-err" : "mst-empty";
        td.dataset.label = "Kết quả";
        if (rec.busy && Object.keys(rec.busy).length) td.textContent = "Đang tra…";
        else if (errKeys.length)
          td.textContent = errKeys
            .map((k) => groupLabel(k) + ": " + errText(rec.errors[k].code))
            .join(" · ");
        else if (rec.noData) td.textContent = "Không tìm thấy người nộp thuế phù hợp.";
        else td.textContent = "Chưa có dữ liệu.";
        tr.appendChild(td);
        frag.appendChild(tr);
      }
    }

    ui.tbody.innerHTML = "";
    ui.tbody.appendChild(frag);
    ui.resultsCard.hidden = !state.records.length;
    ui.emptyState.hidden = visible > 0;
    if (!visible && state.records.length) {
      ui.emptyText.textContent =
        state.filter === "fail" ? "Không có MST nào lỗi." : "Không có dòng nào theo bộ lọc này.";
    }
    ui.countLabel.textContent = visible + " / " + state.records.length + " MST";
  }

  function renderStats() {
    const records = state.records;
    let ok = 0;
    let fail = 0;
    let nnt = 0;
    let tncn = 0;
    for (const rec of records) {
      const rows = recordRows(rec);
      if (rows.length) ok++;
      else if (!rec.busy || !Object.keys(rec.busy).length) fail++;
      nnt += rec.groups.business ? (rec.groups.business.rows || []).length : 0;
      tncn += rec.groups.personal ? (rec.groups.personal.rows || []).length : 0;
    }
    ui.statTotal.textContent = String(records.length);
    ui.statOk.textContent = String(ok);
    ui.statFail.textContent = String(fail);
    ui.statNnt.textContent = String(nnt);
    ui.statTncn.textContent = String(tncn);
    ui.statTime.textContent = state.startedAt
      ? duration((state.finishedAt || Date.now()) - state.startedAt)
      : "—";
  }

  function setProgress(done, total, text, phase) {
    ui.progressCard.hidden = !total && !text;
    const pct = total ? Math.min(100, Math.round((done / total) * 100)) : 0;
    ui.barFill.style.width = pct + "%";
    ui.progNum.textContent = total ? done + "/" + total : "";
    ui.statusText.textContent = text || "";
    ui.statusPhase.textContent = phase || "";
    ui.spinner.hidden = !state.running;
  }

  function updateSettingsView() {
    ui.setTransport.textContent = transport.detail || "Đang kiểm tra…";
    if (ocr.state === "ready") {
      const c = ocr.cache || {};
      const parts = [c.model ? "model: đã cache" : "model: tải mỗi lần", c.wasm ? "wasm: đã cache" : "wasm: tải mỗi lần"];
      ui.setOcr.textContent = "Sẵn sàng · " + parts.join(" · ");
    } else if (ocr.state === "loading") {
      ui.setOcr.textContent = "Đang nạp model…";
    } else if (ocr.state === "failed") {
      ui.setOcr.textContent = "Không dùng được (" + (ocr.error || "lỗi") + ")";
    } else {
      ui.setOcr.textContent = "Chưa khởi động (khởi động khi cần)";
    }
    ui.setVersion.textContent = CFG.version;
    ui.verLabel.textContent = "v" + CFG.version;
  }

  async function updateCacheView() {
    try {
      if (!("caches" in window)) {
        ui.setCache.textContent = "Trình duyệt không hỗ trợ";
        return;
      }
      const keys = await caches.keys();
      let count = 0;
      let bytes = 0;
      for (const k of keys) {
        if (!/autotax-mst/i.test(k)) continue;
        const cache = await caches.open(k);
        count += (await cache.keys()).length;
      }
      if (navigator.storage && navigator.storage.estimate) {
        const est = await navigator.storage.estimate();
        bytes = est.usage || 0;
      }
      ui.setCache.textContent = count
        ? count + " tài nguyên · khoảng " + bytesLabel(bytes)
        : "Chưa có (tải khi dùng OCR lần đầu)";
    } catch (e) {
      ui.setCache.textContent = "Không đọc được";
    }
  }

  /* -------------------------------- detail -------------------------------- */

  function showDetail(rec, key, row) {
    ui.detailKv.innerHTML = "";
    const items = [
      ["MST đã tra", rec.mst],
      ["Nguồn", groupLabel(key)],
      ["Tên", row.name || "—"],
      ["Địa chỉ", row.address || "—"],
      ["Cơ quan thuế", row.office || "—"],
      ["Trạng thái", row.status || "—"],
      ["Thời điểm", row.at ? new Date(row.at).toLocaleString("vi-VN") : "—"],
    ];
    for (const [k, v] of items) {
      const dt = document.createElement("dt");
      dt.textContent = k;
      const dd = document.createElement("dd");
      dd.textContent = v;
      ui.detailKv.append(dt, dd);
    }
    ui.detailDialog.showModal();
  }

  /* -------------------------------- lookup -------------------------------- */

  function mapApiRecord(rec, item) {
    const row = {
      mst: item.mst || rec.mst,
      name: item.name || "",
      address: item.address || "",
      office: item.office || "",
      status: item.status || "",
      source: item.source || "AutoTax Edge",
      at: Date.now(),
    };
    rec.groups.api = {
      rows: row.name ? [row] : [],
      empty: !row.name,
      at: Date.now(),
      related: Array.isArray(item.relatedRecords) ? item.relatedRecords : [],
    };
  }

  function matchApi(items, arr) {
    return items.map((it) => {
      const want = it.digits;
      const found = arr.find((r) => {
        const d = String((r && r.mst) || "").replace(/\D/g, "");
        if (!d) return false;
        if (d === want) return true;
        if (want.length === 13 && d === want.slice(0, 10)) return true;
        if (d.length === 13 && d.slice(0, 10) === want) return true;
        return false;
      });
      return found || null;
    });
  }

  async function apiLookupChunk(chunk) {
    const codes = chunk.map((r) => r.mst);
    const data = await rpc({ codes });
    const arr = Array.isArray(data.data) ? data.data : [];
    const matched = matchApi(chunk, arr);
    chunk.forEach((rec, i) => {
      const item = matched[i];
      if (item) {
        mapApiRecord(rec, item);
        if (item.error && !item.name) rec.errors.api = { code: item.error };
      } else {
        rec.errors.api = { code: "no_result" };
      }
    });
  }

  function checkAbort() {
    if (state.aborted) throw new AbortError();
  }

  let lastCaptchaAt = 0;

  async function gapBeforeCaptcha() {
    const wait = Math.max(0, CFG.portalGapMs - (Date.now() - lastCaptchaAt));
    if (wait) await sleep(wait);
    lastCaptchaAt = Date.now();
  }

  /**
   * Đối chiếu một MST trên một cổng của Cục Thuế.
   * "Dừng khi có kết quả": cổng trả về dữ liệu (kể cả rỗng) là dừng ngay,
   * không đọc thêm CAPTCHA, không thử lại.
   */
  async function verifyPortal(rec, portal) {
    const meta = PORTALS[portal];
    const key = portal;
    if (rec.groups[key]) return;
    rec.busy[key] = true;
    delete rec.errors[key];
    render();

    const maxAttempts = opts.stop ? 2 : CFG.maxTries;
    let lastError = null;

    try {
      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        checkAbort();
        if (state.paused) return;
        rec.attempts[key] = attempt;
        setProgress(
          state.unitsDone,
          state.unitsTotal,
          "Đang đối chiếu " + meta.long + " · " + rec.mst,
          "lần " + attempt + "/" + maxAttempts
        );

        await gapBeforeCaptcha();
        checkAbort();

        let cap;
        try {
          cap = await rpc({ op: "official_captcha", kind: portal });
        } catch (e) {
          if (isRateLimit(e)) {
            // Cổng dùng chung IP nên hay báo 429: chờ rồi thử lại trong hạn mức,
            // hết hạn mức mới báo lỗi cho lượt này.
            lastError = new RateLimitError("captcha");
            if (attempt < maxAttempts) {
              setProgress(state.unitsDone, state.unitsTotal, "Cổng Thuế đang giới hạn lượt — chờ chút…", meta.label);
              await sleep(CFG.rateLimitWaitMs * attempt);
              continue;
            }
            throw lastError;
          }
          lastError = e;
          break;
        }
        if (!cap || !cap.image || !cap.session) {
          lastError = new ApiError("official_captcha_unavailable");
          break;
        }

        let code = null;
        if (opts.ocr) {
          setProgress(state.unitsDone, state.unitsTotal, "Đang đọc CAPTCHA · " + rec.mst, meta.label + " · lần " + attempt);
          code = await ocr.solve(cap.image);
        }

        if (!code) {
          setProgress(state.unitsDone, state.unitsTotal, "Cần nhập CAPTCHA · " + rec.mst, meta.label);
          const manual = await askManual(portal, rec, cap);
          if (!manual) {
            lastError = new ApiError("captcha_failed");
            break;
          }
          code = manual.code;
          cap.session = manual.session || cap.session;
        }

        checkAbort();
        setProgress(state.unitsDone, state.unitsTotal, "Đang tra trên " + meta.long + " · " + rec.mst, "CAPTCHA " + code);

        let data;
        try {
          data = await rpc({
            op: "official_lookup",
            kind: portal,
            identifier: rec.lookupDigits,
            captcha: code,
            session: cap.session,
          });
        } catch (e) {
          if (isRateLimit(e)) {
            lastError = new RateLimitError("lookup");
            if (attempt < maxAttempts) {
              setProgress(state.unitsDone, state.unitsTotal, "Cổng Thuế đang giới hạn lượt — chờ chút…", meta.label);
              await sleep(CFG.rateLimitWaitMs * attempt);
              continue;
            }
            throw lastError;
          }
          if (e.code === "captcha_invalid" || e.code === "official_session_required") {
            lastError = e;
            continue;
          }
          lastError = e;
          break;
        }

        const row = data && data.record ? data.record : null;
        rec.groups[key] = {
          rows: row && row.name
            ? [
                {
                  mst: rec.mst,
                  name: row.name || "",
                  address: row.address || "",
                  office: row.office || "",
                  status: row.status || "",
                  source: meta.long,
                  at: Date.now(),
                },
              ]
            : [],
          empty: !(row && row.name),
          at: Date.now(),
        };
        delete rec.errors[key];
        return; // có kết quả -> dừng
      }

      if (lastError) rec.errors[key] = { code: lastError.code || "error" };
    } finally {
      delete rec.busy[key];
      render();
    }
  }

  async function runLookup(list) {
    if (state.running) return;
    state.running = true;
    state.aborted = false;
    state.paused = null;
    state.records = list.map(createRecord);
    state.startedAt = Date.now();
    state.finishedAt = 0;
    state.unitsDone = 0;
    state.unitsTotal = 0;
    state.filter = "all";
    setFilterButtons();

    ui.go.disabled = true;
    ui.go.textContent = "Đang tra…";
    ui.stop.hidden = false;
    ui.resultsCard.hidden = false;
    setAlert(null);
    render();

    const portalCount = opts.portal === "off" ? 0 : opts.portal === "primary" ? 1 : 2;
    state.unitsTotal = list.length * (1 + portalCount);
    setProgress(0, state.unitsTotal, "Đang kết nối nguồn dữ liệu…", "");

    saveHistory(list.map((x) => x.display));

    try {
      /* giai đoạn 1: nguồn API */
      const chunks = [];
      for (let i = 0; i < list.length; i += 4) chunks.push(state.records.slice(i, i + 4));
      let next = 0;
      const concurrency = Math.min(2, chunks.length);

      setProgress(0, state.unitsTotal, "Đang tra nguồn dữ liệu được cấp phép…", "API");

      const workers = Array.from({ length: concurrency }, async () => {
        for (;;) {
          const idx = next++;
          if (idx >= chunks.length) return;
          checkAbort();
          if (state.paused) return;
          const chunk = chunks[idx];
          chunk.forEach((r) => (r.busy.api = true));
          render();
          try {
            await apiLookupChunk(chunk);
          } catch (e) {
            chunk.forEach((r) => {
              r.errors.api = { code: e.code || "network" };
            });
            if (isRateLimit(e)) state.paused = { reason: "rate", stage: "api" };
          } finally {
            chunk.forEach((r) => delete r.busy.api);
            state.unitsDone += chunk.length;
            render();
            setProgress(
              state.unitsDone,
              state.unitsTotal,
              "Đang tra nguồn dữ liệu được cấp phép…",
              Math.min(state.unitsDone, state.unitsTotal) + "/" + state.unitsTotal
            );
          }
          if (state.paused) return;
        }
      });
      await Promise.all(workers);

      /* giai đoạn 2: đối chiếu cổng thuế */
      let rateStreak = 0;
      if (!state.aborted && !state.paused && opts.portal !== "off") {
        for (const rec of state.records) {
          if (state.aborted || state.paused) break;
          for (const portal of requestedPortals(rec)) {
            if (state.aborted || state.paused) break;
            state.unitsDone += 1;
            try {
              await verifyPortal(rec, portal);
            } catch (e) {
              if (e.code === "aborted") {
                state.aborted = true;
                break;
              }
              if (e.code === "rate_limited") {
                rec.errors[portal] = { code: "rate_limited" };
                rateStreak++;
                // 3 lần liên tiếp bị giới hạn -> dừng cả lượt để không bị chặn thêm.
                if (rateStreak >= 3) {
                  state.paused = { reason: "rate", stage: portal };
                  break;
                }
              } else {
                rateStreak = 0;
                rec.errors[portal] = { code: e.code || "error" };
                delete rec.busy[portal];
              }
            }
            if (!rec.errors[portal]) rateStreak = 0;
            render();
            setProgress(state.unitsDone, state.unitsTotal, "Đang đối chiếu Cổng Thuế…", rec.mst);
          }
        }
      }

      state.finishedAt = Date.now();
      finishRun();
    } catch (e) {
      if (e.code === "aborted") {
        setAlert("warn", "Đã dừng theo yêu cầu. Kết quả tra được vẫn giữ nguyên bên dưới.");
      } else {
        setAlert("error", "Có lỗi khi tra cứu: " + errText(e.code || e.message));
      }
    } finally {
      state.running = false;
      ui.go.disabled = false;
      ui.go.textContent = "Tra cứu";
      ui.stop.hidden = true;
      ui.spinner.hidden = true;
      ui.manualCard.classList.add("hidden");
      renderStats();
      render();
    }
  }

  function finishRun() {
    const total = state.records.length;
    let ok = 0;
    let miss = 0;
    for (const rec of state.records) {
      const has = recordRows(rec).length > 0;
      if (has) ok++;
      else miss++;
      rec.noData = !has;
    }
    render();

    if (state.paused && state.paused.reason === "rate") {
      setAlert(
        "warn",
        "Nguồn đang giới hạn lượt nên đã tự dừng để tránh bị chặn thêm. Kết quả đã tra được giữ nguyên. Chờ vài phút rồi bấm Tiếp tục.",
        [
          { label: "Tiếp tục", onClick: () => resumeRun() },
          { label: "Đóng", onClick: () => setAlert(null) },
        ]
      );
      return;
    }
    if (state.aborted) {
      setAlert("warn", "Đã dừng. Kết quả đã tra được giữ nguyên.");
      return;
    }
    const portalPending = state.records.filter((rec) =>
      Object.keys(rec.errors).some((k) => k !== "api")
    ).length;

    if (miss) {
      setAlert(
        "info",
        "Đã tra xong " +
          total +
          " MST: " +
          ok +
          " có dữ liệu, " +
          miss +
          " chưa có. MST chưa có dữ liệu có thể bấm “Đối chiếu Cổng Thuế” để kiểm tra lại."
      );
    } else if (portalPending) {
      setAlert(
        "warn",
        "Đã tra xong " +
          total +
          " MST. " +
          portalPending +
          " mã có dữ liệu nhưng chưa đối chiếu xong Cổng Thuế (cổng đang giới hạn lượt) — bấm “Đối chiếu Cổng Thuế” trên từng mã để thử lại sau vài phút."
      );
    } else {
      setAlert("ok", "Đã tra xong " + total + " MST, tất cả đều có dữ liệu.");
    }
  }

  async function resumeRun() {
    if (state.running) return;
    const pending = state.records.filter((rec) => {
      const needApi = !rec.groups.api && !rec.errors.api;
      const needPortal = requestedPortals(rec).some((p) => !rec.groups[p] && !rec.errors[p]);
      return needApi || needPortal;
    });
    if (!pending.length) {
      setAlert("ok", "Không còn MST nào cần tra thêm.");
      return;
    }
    state.running = true;
    state.aborted = false;
    state.paused = null;
    setAlert(null);
    ui.go.disabled = true;
    ui.stop.hidden = false;
    state.startedAt = Date.now();
    state.unitsDone = 0;
    state.unitsTotal = pending.length * (1 + (opts.portal === "off" ? 0 : 2));

    try {
      const todo = pending.filter((r) => !r.groups.api && !r.errors.api);
      for (let i = 0; i < todo.length; i += 4) {
        checkAbort();
        if (state.paused) break;
        todo.slice(i, i + 4).forEach((r) => (r.busy.api = true));
        try {
          await apiLookupChunk(todo.slice(i, i + 4));
        } catch (e) {
          if (isRateLimit(e)) state.paused = { reason: "rate", stage: "api" };
        } finally {
          todo.slice(i, i + 4).forEach((r) => delete r.busy.api);
        }
        state.unitsDone += Math.min(4, todo.length - i);
        render();
      }
      for (const rec of pending) {
        if (state.aborted || state.paused) break;
        for (const portal of requestedPortals(rec)) {
          if (rec.groups[portal]) continue;
          state.unitsDone++;
          try {
            await verifyPortal(rec, portal);
          } catch (e) {
            if (e.code === "rate_limited") {
              state.paused = { reason: "rate", stage: portal };
              break;
            }
            rec.errors[portal] = { code: e.code || "error" };
          }
          render();
        }
      }
      state.finishedAt = Date.now();
      finishRun();
    } catch (e) {
      if (e.code !== "aborted") setAlert("error", "Có lỗi: " + errText(e.code || e.message));
    } finally {
      state.running = false;
      ui.go.disabled = false;
      ui.stop.hidden = true;
      ui.spinner.hidden = true;
      render();
    }
  }

  async function requery(rec) {
    if (state.running) return;
    rec.groups = {};
    rec.errors = {};
    const item = normalizeMst(rec.mst);
    state.records = state.records.filter((r) => r !== rec);
    await runLookup([item]);
  }

  async function requeryPortal(rec) {
    if (state.running) return;
    const portals = requestedPortals(rec);
    if (!portals.length) {
      toast("Đang tắt đối chiếu Cổng Thuế trong tuỳ chọn.");
      return;
    }
    state.running = true;
    ui.go.disabled = true;
    ui.stop.hidden = false;
    setAlert(null);
    state.unitsTotal = portals.length;
    state.unitsDone = 0;
    try {
      for (const portal of portals) {
        if (rec.groups[portal] && !rec.errors[portal]) {
          state.unitsDone++;
          continue;
        }
        delete rec.errors[portal];
        try {
          await verifyPortal(rec, portal);
        } catch (e) {
          if (e.code === "rate_limited") {
            rec.errors[portal] = { code: "rate_limited" };
            state.paused = { reason: "rate", stage: portal };
            break;
          }
          rec.errors[portal] = { code: e.code || "error" };
        }
        state.unitsDone++;
        render();
      }
      state.finishedAt = Date.now();
      finishRun();
    } finally {
      state.running = false;
      ui.go.disabled = false;
      ui.stop.hidden = true;
      ui.spinner.hidden = true;
      render();
    }
  }

  /* ------------------------------- xuất file ------------------------------ */

  const EXPORT_HEAD = [
    "STT",
    "Nguồn",
    "MST",
    "Tên người nộp thuế",
    "Địa chỉ",
    "Cơ quan thuế quản lý",
    "Trạng thái",
    "MST đã tra",
  ];

  function buildAoa() {
    const aoa = [EXPORT_HEAD.slice()];
    let idx = 0;
    for (const rec of state.records) {
      const rows = recordRows(rec);
      if (rows.length) {
        for (const { key, row } of rows) {
          idx++;
          aoa.push([
            idx,
            groupLabel(key),
            row.mst || rec.mst,
            row.name || "",
            row.address || "",
            row.office || "",
            row.status || "",
            rec.mst,
          ]);
        }
      } else {
        idx++;
        const errKeys = Object.keys(rec.errors);
        const note = errKeys.length
          ? errKeys.map((k) => groupLabel(k) + ": " + errText(rec.errors[k].code)).join(" · ")
          : rec.noData
          ? "Không tìm thấy"
          : "Chưa tra";
        aoa.push([idx, "", rec.mst, "", "", "", note, rec.mst]);
      }
    }
    return aoa;
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }

  async function loadXlsx() {
    if (window.XLSX) return window.XLSX;
    await new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = "/mst/assets/lib/xlsx.full.min.js";
      s.async = true;
      s.onload = resolve;
      s.onerror = () => reject(new Error("Không nạp được thư viện Excel"));
      document.head.appendChild(s);
    });
    return window.XLSX;
  }

  async function exportXlsx() {
    if (!state.records.length) return;
    try {
      const XLSX = await loadXlsx();
      const aoa = buildAoa();
      const ws = XLSX.utils.aoa_to_sheet(aoa);
      ws["!cols"] = [
        { wch: 5 },
        { wch: 14 },
        { wch: 16 },
        { wch: 42 },
        { wch: 48 },
        { wch: 26 },
        { wch: 22 },
        { wch: 16 },
      ];
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, "MST");
      const buf = XLSX.write(wb, { bookType: "xlsx", type: "array" });
      downloadBlob(
        new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }),
        "AutoTax_MST_" + stamp() + ".xlsx"
      );
      toast("Đã xuất Excel", "ok");
    } catch (e) {
      toast("Không xuất được Excel: " + (e.message || e), "err");
    }
  }

  function toCsv(aoa) {
    return aoa
      .map((row) =>
        row
          .map((cellVal) => {
            const s = cellVal == null ? "" : String(cellVal);
            return /["\n;,]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
          })
          .join(",")
      )
      .join("\r\n");
  }

  function exportCsv() {
    if (!state.records.length) return;
    const csv = toCsv(buildAoa());
    downloadBlob(
      new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" }),
      "AutoTax_MST_" + stamp() + ".csv"
    );
    toast("Đã xuất CSV", "ok");
  }

  async function copyTable() {
    if (!state.records.length) return;
    const tsv = buildAoa()
      .map((r) => r.map((c) => String(c == null ? "" : c).replace(/\t/g, " ")).join("\t"))
      .join("\n");
    try {
      await navigator.clipboard.writeText(tsv);
      toast("Đã sao chép bảng", "ok");
    } catch (e) {
      const ta = document.createElement("textarea");
      ta.value = tsv;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand("copy");
        toast("Đã sao chép bảng", "ok");
      } catch (err) {
        toast("Trình duyệt không cho sao chép — bôi đen bảng rồi Ctrl+C", "err");
      }
      ta.remove();
    }
  }

  /* ------------------------------- nút xuất ------------------------------- */

  $("xlsxBtn").addEventListener("click", exportXlsx);
  $("csvBtn").addEventListener("click", exportCsv);
  $("copyBtn").addEventListener("click", copyTable);
  $("printBtn").addEventListener("click", () => window.print());

  /* -------------------------------- filters ------------------------------- */

  function setFilterButtons() {
    for (const b of ui.filterSeg.querySelectorAll("button")) {
      b.setAttribute("aria-pressed", b.dataset.filter === state.filter ? "true" : "false");
    }
  }

  ui.filterSeg.addEventListener("click", (e) => {
    const b = e.target.closest("button[data-filter]");
    if (!b) return;
    state.filter = b.dataset.filter;
    setFilterButtons();
    render();
  });

  /* -------------------------------- history ------------------------------- */

  function readHistory() {
    try {
      const raw = sessionStorage.getItem(SS_HISTORY);
      const arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr.filter((x) => typeof x === "string").slice(0, CFG.historyLimit) : [];
    } catch (e) {
      return [];
    }
  }

  function saveHistory(codes) {
    try {
      const prev = readHistory().filter((c) => !codes.includes(c));
      const next = [...codes, ...prev].slice(0, CFG.historyLimit);
      sessionStorage.setItem(SS_HISTORY, JSON.stringify(next));
      renderHistory(next);
    } catch (e) {
      /* ignore */
    }
  }

  function renderHistory(codes) {
    const list = codes || readHistory();
    ui.historyList.innerHTML = "";
    if (!list.length) {
      ui.historyCard.hidden = true;
      return;
    }
    for (const code of list) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "chip-btn";
      b.textContent = code;
      b.addEventListener("click", () => {
        ui.input.value = code;
        updateInputCount();
        runLookup([normalizeMst(code)].filter(Boolean));
      });
      ui.historyList.appendChild(b);
    }
    ui.historyCard.hidden = false;
  }

  ui.historyClear.addEventListener("click", () => {
    try {
      sessionStorage.removeItem(SS_HISTORY);
    } catch (e) {
      /* ignore */
    }
    renderHistory([]);
  });

  /* ------------------------------ input events ---------------------------- */

  function updateInputCount() {
    const { valid } = parseList(ui.input.value);
    ui.inputCount.textContent = valid.length + " mã";
  }

  ui.input.addEventListener("input", () => {
    setAlert(null);
    updateInputCount();
  });

  ui.input.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      startFromInput();
    }
  });

  ui.paste.addEventListener("click", async () => {
    try {
      const text = await navigator.clipboard.readText();
      ui.input.value = text;
      updateInputCount();
      ui.input.focus();
    } catch (e) {
      toast("Trình duyệt chặn đọc clipboard — dán bằng Ctrl+V", "err");
    }
  });

  ui.clear.addEventListener("click", () => {
    ui.input.value = "";
    updateInputCount();
    setAlert(null);
    ui.input.focus();
  });

  for (const b of document.querySelectorAll("#examples .chip-btn")) {
    b.addEventListener("click", () => {
      const code = b.dataset.code;
      const cur = ui.input.value.trim();
      if (!cur) ui.input.value = code;
      else if (!cur.split(/[\s,;|]+/).includes(code)) ui.input.value = cur + "\n" + code;
      updateInputCount();
      ui.input.focus();
    });
  }

  function startFromInput() {
    if (state.running) {
      toast("Đang tra, chờ chút hoặc bấm Dừng.");
      return;
    }
    const { valid, invalid } = parseList(ui.input.value);
    if (!valid.length) {
      setAlert(
        "error",
        "Chưa có MST hợp lệ. Nhập 10 số (doanh nghiệp), 12 số (định danh cá nhân) hoặc 10 số + 3 số chi nhánh."
      );
      ui.input.focus();
      return;
    }
    let list = valid;
    if (valid.length > CFG.maxBatch) {
      list = valid.slice(0, CFG.maxBatch);
      setAlert("warn", "Chỉ tra " + CFG.maxBatch + " MST mỗi lượt — đã lấy " + CFG.maxBatch + " mã đầu tiên.");
    } else {
      setAlert(null);
    }
    if (invalid.length) toast("Bỏ qua " + invalid.length + " mã sai định dạng");
    runLookup(list);
  }

  ui.go.addEventListener("click", startFromInput);

  ui.stop.addEventListener("click", () => {
    state.aborted = true;
    closeManual(null);
    setProgress(state.unitsDone, state.unitsTotal, "Đang dừng…", "");
  });

  ui.optPortal.addEventListener("change", () => {
    opts.portal = ui.optPortal.value;
    saveOpts();
  });
  ui.optOcr.addEventListener("change", () => {
    opts.ocr = ui.optOcr.checked;
    saveOpts();
    if (opts.ocr) ocr.init().catch(() => {});
  });
  ui.optStop.addEventListener("change", () => {
    opts.stop = ui.optStop.checked;
    saveOpts();
  });

  /* -------------------------------- settings ------------------------------ */

  ui.settingsBtn.addEventListener("click", () => {
    updateSettingsView();
    updateCacheView();
    ui.settingsDialog.showModal();
  });

  ui.clearCacheBtn.addEventListener("click", async () => {
    try {
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => /autotax-mst/i.test(k)).map((k) => caches.delete(k)));
      toast("Đã xoá bộ nhớ đệm tài nguyên", "ok");
      updateCacheView();
    } catch (e) {
      toast("Không xoá được: " + (e.message || e), "err");
    }
  });

  ui.clearDataBtn.addEventListener("click", () => {
    state.records = [];
    state.filter = "all";
    setFilterButtons();
    render();
    try {
      sessionStorage.removeItem(SS_HISTORY);
    } catch (e) {
      /* ignore */
    }
    renderHistory([]);
    setAlert(null);
    ui.resultsCard.hidden = true;
    toast("Đã xoá dữ liệu tra cứu", "ok");
  });

  for (const el of document.querySelectorAll("[data-close]")) {
    el.addEventListener("click", () => el.closest("dialog").close());
  }

  /* ---------------------------------- PWA --------------------------------- */

  let installPrompt = null;
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    installPrompt = e;
    ui.installBtn.hidden = false;
  });

  ui.installBtn.addEventListener("click", async () => {
    if (!installPrompt) return;
    installPrompt.prompt();
    try {
      await installPrompt.userChoice;
    } catch (e) {
      /* ignore */
    }
    installPrompt = null;
    ui.installBtn.hidden = true;
  });

  window.addEventListener("appinstalled", () => {
    ui.installBtn.hidden = true;
    toast("Đã cài AutoTax lên thiết bị", "ok");
  });

  if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => {
      // Đường dẫn chuẩn là /mst: cần scope "/mst" (kèm header Service-Worker-Allowed).
      // Khi đang ở /mst/ thì để mặc định cho khỏi tranh chấp scope.
      const atRoot = location.pathname === "/mst";
      const options = atRoot ? { scope: "/mst" } : undefined;
      const register = (opts) =>
        navigator.serviceWorker.register("/mst/sw.js", opts).catch(() => {
          if (opts) return navigator.serviceWorker.register("/mst/sw.js");
          return null;
        });
      register(options).catch(() => {});
    });
  }

  /* -------------------------------- khởi tạo ------------------------------ */

  function init() {
    ui.maxLabel.textContent = String(CFG.maxBatch);
    applyTheme(localStorage.getItem(LS_THEME) || "system");
    loadOpts();
    updateInputCount();
    updateSettingsView();
    render();
    renderHistory();
    ensureTransport().catch(() => {});

    if (opts.ocr && "requestIdleCallback" in window) {
      requestIdleCallback(() => ocr.init().catch(() => {}), { timeout: 6000 });
    }
  }

  init();
})();
