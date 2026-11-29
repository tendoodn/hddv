// AutoTax QA13 engine port — source 83a7859e; Web-specific transport, quota, signed metadata and local/Cloud fences retained.
// Mọi URL + tham số API của hoadondientu.gdt.gov.vn nằm ở đây.
// Khi Tổng cục Thuế đổi API, chỉ cần sửa file này.
(() => {
  const SCRIPT_BASE = (() => {
    try { return new URL('./', document.currentScript?.src || location.href); }
    catch { return null; }
  })();
  let captchaLoader = null;
  function loadLocalScript(name) {
    if (name.startsWith('captcha-svg-templates') && globalThis.SVG_CAPTCHA_TEMPLATES) return Promise.resolve();
    if (name.startsWith('captcha-svg.js') && globalThis.SvgCaptcha?.solve) return Promise.resolve();
    const src = SCRIPT_BASE ? new URL(name, SCRIPT_BASE).href : name;
    const existing = [...document.scripts].find((script) => script.src === src);
    if (existing?.dataset.autotaxLoaded === '1' ||
        (name.startsWith('captcha-svg-templates') && globalThis.SVG_CAPTCHA_TEMPLATES) ||
        (name.startsWith('captcha-svg.js') && globalThis.SvgCaptcha?.solve)) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const script = existing || document.createElement('script');
      const done = () => { script.dataset.autotaxLoaded = '1'; resolve(); };
      const fail = () => { script.dataset.autotaxFailed = '1'; reject(new Error('Không tải được bộ giải CAPTCHA cục bộ.')); };
      script.addEventListener('load', done, { once: true });
      script.addEventListener('error', fail, { once: true });
      if (!existing) {
        script.src = src;
        script.async = true;
        document.head.append(script);
      }
    });
  }
  async function ensureCaptchaSolver() {
    if (globalThis.SvgCaptcha?.solve) return globalThis.SvgCaptcha;
    if (!captchaLoader) captchaLoader = (async () => {
      await loadLocalScript('captcha-svg-templates.js?v=123captcha3');
      await loadLocalScript('captcha-svg.js?v=20261120-local029');
      if (!globalThis.SvgCaptcha?.solve) throw new Error('Bộ giải CAPTCHA chưa khởi tạo.');
      return globalThis.SvgCaptcha;
    })().catch((error) => { captchaLoader = null; throw error; });
    return captchaLoader;
  }
  // Không thao tác giao diện của cổng: mọi việc đi qua fetch tới API của cổng, kèm đúng các header
  // mà axios của cổng tự gắn (Authorization, request-id, Action, End-Point). Thiếu header → 403
  // "Hệ thống phát hiện hành vi không hợp lệ".
  const API = 'https://hoadondientu.gdt.gov.vn/api';
  const URL_PROFILE = `${API}/security-taxpayer/profile`;
  const URL_CAPTCHA = `${API}/captcha`; // → { key, content: "<svg …>" } (svg-captcha)
  const URL_SEARCH = (ep, path, search, state) =>
    `${API}/${ep}/invoices/${path}?sort=tdlap:desc&size=${PAGE_SIZE}${state ? `&state=${encodeURIComponent(state)}` : ''}&search=${search}`;
  const invParams = (inv) => new URLSearchParams({ nbmst: inv.nbmst, khhdon: inv.khhdon, shdon: inv.shdon, khmshdon: inv.khmshdon });
  const URL_XML = (ep, inv) => `${API}/${ep}/invoices/export-xml?${invParams(inv)}`;
  const URL_DETAIL = (ep, inv) => `${API}/${ep}/invoices/detail?${invParams(inv)}`;
  const END_POINT = '/tra-cuu/tra-cuu-hoa-don';
  // Danh sách công khai "Người mua / người bán sử dụng hóa đơn không hợp pháp" (trang /nguoi-su-dung-hoa-don-bat-hop-phap
  // của cổng, không cần đăng nhập). Lấy từ JS của cổng 26/10/2026: search kiểu RSQL như tra cứu hóa đơn, mst=in=(a,b,…)
  // tra nhiều MST trong 1 request; bản ghi { id, mst, nbten, loai (1 người bán, 2 người mua), cqt, ldo, nckhai, ncnhat }.
  // DS hóa đơn của 1 bản ghi: findByNNT/{id}/{mst} ở invoice (HĐĐT) và mtt-invoice (máy tính tiền), trả mảng hóa đơn.
  const URL_BHP = (search, state, size) => `${API}/invoice/nbhdbhp/guest?sort=ncnhat:desc&size=${size}${state ? `&state=${encodeURIComponent(state)}` : ''}&search=${search}`;
  const URL_BHP_INV = (ep, rec) => `${API}/${ep}/hdbhp/guest/findByNNT/${rec.id}/${rec.mst}?byNmua=${rec.loai !== 1}`;
  const BHP_END_POINT = '/nguoi-su-dung-hoa-don-bat-hop-phap';

  // Cổng tra cứu của nhà cung cấp HĐĐT (theo MSTTCGP – MST tổ chức cung cấp giải pháp) để người dùng TỰ mở và tải
  // PDF gốc khi cần. Extension không gọi các cổng này (đa số có captcha) – chỉ ghi link vào Excel / PDF.
  // Khảo sát 24/10/2026 (docs/FINDINGS.md). Link trong XML (TTKhac, vd PortalLink) được ưu tiên hơn link ở đây.
  const PROVIDERS = {
    '0101243150': { name: 'MISA meInvoice', url: 'https://www.meinvoice.vn/tra-cuu/' },
    '0105987432': { name: 'EasyInvoice', url: 'https://tracuu.easyinvoice.vn/Search/Index' },
    '0101300842': { name: 'Thái Sơn E-invoice', url: 'https://hoadon.thaison.vn/' },
    '0100109106': { name: 'Viettel SInvoice', url: 'https://vinvoice.viettel.vn/utilities/invoice-search' },
    '0100727825': { name: 'FAST e-Invoice', url: 'https://einvoice.fast.com.vn/' },
    '0106713804': { name: 'Hilo', url: 'https://tracuuhddt78.hilo.com.vn/' },
    '0100684378': { name: 'VNPT Invoice' },
    '0101360697': { name: 'BKAV eHoaDon', url: 'https://tchd.ehoadon.vn/TCHD' },
    '0104128565': { name: 'FPT eInvoice', url: 'https://tracuuhoadon.fpt.com.vn/' },
  };

  // Loại hóa đơn (mua vào / bán ra) × hình thức (tab trên trang tra cứu của cổng).
  const KINDS = {
    purchase: { path: 'purchase', label: 'Mua vào', folder: 'MuaVao', act: 'mua vào' },
    sold: { path: 'sold', label: 'Bán ra', folder: 'BanRa', act: 'bán ra' },
  };
  // query không lọc ttxly = có mã (5) + không mã (6) (kiểm chứng 14/10/2026: 154 = 95 + 59).
  // Máy tính tiền mua vào: cổng luôn gửi ttxly==8; bán ra: mặc định "Tất cả" (không lọc).
  const FORMS = {
    hddt: { ep: 'query', label: 'Hóa đơn điện tử', name: 'hóa đơn điện tử', act: 'hóa đơn', filter: { purchase: '', sold: '' } },
    // sco-query chậm hơn hẳn: 22/10/2026 mỗi lần tra ~46–49 s (kể cả 1 ngày, 0 kết quả), query ~0,3 s.
    // Từ bản cổng 26/10/2026 mỗi lần tra sco-query (cả lật trang) cần 1 captcha mới (ckey + cvalue ở query string và header).
    // V3 cố định đoạn tra cứu MTT tối đa 10 ngày; không phụ thuộc cấu hình cũ trong storage.
    mtt: { ep: 'sco-query', label: 'Máy tính tiền', name: 'hóa đơn máy tính tiền', act: 'hóa đơn máy tính tiền', filter: { purchase: ';ttxly==8', sold: '' }, timeout: 90000, retries: 0, captcha: true, days: 30 },
  };
  const action = (verb, row) => `${verb} (${FORMS[row.form].act} ${KINDS[row.kind].act})`;

  // Nhãn lấy từ JS của cổng
  const TTHAI = { 1: 'Hóa đơn mới', 2: 'Hóa đơn thay thế', 3: 'Hóa đơn điều chỉnh', 4: 'Hóa đơn đã bị thay thế', 5: 'Hóa đơn đã bị điều chỉnh', 6: 'Hóa đơn đã bị hủy' };
  const TTXLY = { 0: 'Cục Thuế đã nhận', 5: 'Đã cấp mã hóa đơn', 6: 'Cục Thuế đã nhận không mã', 8: 'Có mã khởi tạo từ máy tính tiền' };
  const TCHAT = { 1: 'Hàng hóa, dịch vụ', 2: 'Khuyến mại', 3: 'Chiết khấu thương mại', 4: 'Ghi chú, diễn giải' };

  // Máy chủ chặn khoảng > 1 tháng ("Khoảng thời gian tìm kiếm không được lớn hơn 1 tháng."), cả tra cứu
  // lẫn xuất Excel → tự chia khoảng người dùng chọn thành từng tháng dương lịch.
  const PAGE_SIZE = 50;    // size=100 → HTTP 500 (kiểm chứng 14/10/2026)
  const DELAY = 2000;      // nghỉ giữa 2 request (cả khi thử lại), không gửi song song – 1 s hay bị 429
  const TIMEOUT = 20000;   // mặc định; FORMS[…].timeout ghi đè cho nguồn chậm
  const RETRIES = 3;       // lỗi 500 tạm thời / 429 / mạng / hết giờ
  // Lỗi 500 mang thông báo này là lỗi cố định (vd. hóa đơn không mã không có XML gốc) → không thử lại
  const PERMANENT = /không tồn tại|không có quyền|không tìm thấy|chưa có thông tin/i;
  // Captcha giải sai → lấy captcha mới, tối đa ngần ấy lần cho 1 request. Cổng báo sai captcha thế nào chưa kiểm chứng
  // (26/10/2026): coi là sai captcha khi thông báo nhắc tới captcha / mã xác nhận, hoặc mã 400.
  const CAPTCHA_TRIES = 3;
  const CAPTCHA_ERR = /captcha|mã xác nhận|mã kiểm tra|cvalue|ckey/i;

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  // Chờ được ngắt bằng Dừng (kiểm tra mỗi giây); onSec(giây còn lại) để giao diện đếm ngược
  async function pause(ms, shouldStop = () => false, onSec) {
    for (let left = Math.ceil(ms / 1000); left > 0; left--) {
      if (shouldStop()) throw new Error(STOPPED);
      onSec?.(left);
      await sleep(1000);
    }
  }

  // 429 Too Many Requests: cổng giới hạn tần suất theo phiên (cả /api/captcha). Mọi request đi qua get() cách nhau
  // ≥ gap; mỗi lần 429 thì gap tăng gấp đôi (tối đa MAX_GAP), sau mỗi RECOVER request thành công liền thì giảm một nửa
  // (không dưới DELAY). Chờ Retry-After (không có: RATE_WAITS) rồi thử lại – tối đa RATE_RETRIES lần, kể cả nguồn không
  // thử lại lỗi khác (máy tính tiền). 26/10/2026: lúc tải chi tiết, 429 lác đác (~1/10 request) và gọi lại ngay là được
  // → lần đầu chỉ chờ ngắn; không giữ gap 8 s cho cả job (400 hóa đơn sẽ mất gần 1 giờ).
  const RATE_RETRIES = 3;
  const RATE_WAITS = [5000, 30000, 60000];
  const MAX_GAP = 8000;
  const RECOVER = 20;
  let gap = DELAY, lastAt = 0, okRun = 0;
  const slowDown = () => { gap = Math.min(gap * 2, MAX_GAP); okRun = 0; };
  const recovered = () => { if (++okRun >= RECOVER && gap > DELAY) { gap = Math.max(DELAY, gap / 2); okRun = 0; } };
  const rateWait = (e, n) => Math.max(1000, e.retryAfter ? e.retryAfter * 1000 : RATE_WAITS[Math.min(n, RATE_WAITS.length) - 1]);
  const pad = (n) => String(n).padStart(2, '0');
  const vn = (d) => `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
  const ym = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
  const parseVN = (s) => { const [d, m, y] = s.split('/').map(Number); return new Date(y, m - 1, d); };

  // Token đăng nhập: cổng tự lưu trong cookie "jwt" và gửi dạng Bearer. Đọc lại mỗi lần gọi, không lưu.
  function token() {
    // Web session lives only in JavaScript memory, never in cookies or localStorage.
    return window.WebTaxState?.token || null;
  }
  function tokenInfo() {
    const t = token();
    if (!t) return null;
    try {
      const p = JSON.parse(atob(t.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
      return { mst: p.sub, exp: p.exp ? p.exp * 1000 : null };
    } catch { return null; }
  }

  // Như axios của cổng: GET /api/captcha không kèm Authorization / Accept-Language; sco-query thêm ckey, cvalue
  const headers = (act = '', { auth = true, extra = {}, endPoint = END_POINT } = {}) => ({
    ...(auth ? { Authorization: `Bearer ${token()}`, 'Accept-Language': 'vi' } : {}),
    'request-id': crypto.randomUUID(),
    Action: encodeURIComponent(act),
    'End-Point': endPoint,
    ...extra,
  });

  class HttpError extends Error {
    constructor(message, status, raw = '') { super(message); this.status = status; this.raw = raw; }
  }
  // 503 = cổng đang bảo trì: trang của cổng báo ngay "Hệ thống đang bảo trì. Xin vui lòng thử lại sau." (errorStrict
  // trong _app.js) → không thử lại, báo ngay như cổng.
  const retryable = (e) => !(e instanceof HttpError) || ((e.status === 500 || e.status === 429 || e.status >= 502) && e.status !== 503 && !PERMANENT.test(e.message));
  // Thông báo cho người dùng: chỉ giữ thông báo tiếng Việt của cổng (vd "Không tồn tại hồ sơ gốc…");
  // câu mặc định tiếng Anh của máy chủ ("Internal Server Error"…) đổi thành câu dễ hiểu theo mã lỗi.
  const VIET = /[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/i;
  const statusText = (s) =>
    s === 429 ? 'Cổng thuế đang giới hạn số lần tra cứu'
      : s === 403 ? 'Cổng thuế từ chối yêu cầu'
        : s === 503 ? 'Cổng thuế đang bảo trì'
          : s >= 500 ? 'Cổng thuế đang gặp sự cố hoặc quá tải'
            : `Cổng thuế báo lỗi (mã ${s})`;
  // Cổng (hoặc tường lửa phía trước) có lúc trả trang HTML kèm mã 200 thay cho JSON (22/10/2026: detail
  // "Unexpected token '<'", gọi lại vài phút sau thì bình thường) → coi là lỗi tạm thời, thử lại.
  const HTML_PAGE = 'Cổng thuế trả về trang lỗi thay vì dữ liệu (có thể đang quá tải hoặc bảo trì)';
  const json = async (res) => { try { return await res.json(); } catch { throw new Error(HTML_PAGE); } };
  async function errorOf(res) {
    if (res.status === 401) return new HttpError('Phiên đăng nhập đã hết hạn – hãy đăng nhập lại hoadondientu', 401);
    let msg = '';
    try { const j = JSON.parse(await res.text()); msg = j.message || j.error || ''; } catch { /* không phải JSON */ }
    const e = new HttpError(res.status !== 503 && VIET.test(msg) ? msg : statusText(res.status), res.status, msg);
    const rawRetry = res.headers.get('retry-after');
    const seconds = rawRetry && /^\d+$/.test(rawRetry.trim()) ? Number(rawRetry) :
      rawRetry ? Math.ceil((Date.parse(rawRetry) - Date.now()) / 1000) : 0;
    e.retryAfter = Number.isFinite(seconds) ? Math.max(0, seconds) : 0;
    return e;
  }

  // GET kèm header của cổng; tự thử lại khi lỗi tạm thời. Lỗi cố định (4xx, "không tồn tại"…) ném ngay.
  // Hết giờ chỉ thử lại 1 lần: với timeout dài (sco-query 90 s), thử lại 3 lần là treo ~6 phút mỗi tháng.
  // Nguồn hay lỗi (FORMS[…].retries, máy tính tiền = 0) lỗi là báo ngay, không thử lại. Trong lúc chờ: onWait({ secs, attempt, max }) mỗi giây
  // để giao diện đếm giây; onRetry({ err, attempt, max }) ngay khi 1 lần thất bại (báo sớm, không đợi hết lượt).
  // Bấm Dừng (shouldStop) hủy luôn request đang chờ thay vì đợi hết timeout.
  const STOPPED = 'Đã dừng theo yêu cầu';
  // 429 có lượt thử lại riêng (RATE_RETRIES); request kèm captcha (extra) thì ném ngay để searchGet chờ rồi lấy captcha mới.
  // v0.2.9 request scheduling; AutoTax Web gateway and auth are preserved.
  // QA13 runs Tax reads sequentially. Keep the shared gap/retry state inside
  // one FIFO for this document, including backoff. Do not queue credentials
  // from a previous Tax session into a newer one.
  let taxRequestTail = Promise.resolve();
  function get(url, act, options = {}) {
    const requestedToken = token();
    const shouldStop = () => options.shouldStop?.() || token() !== requestedToken;
    const run = taxRequestTail.then(() => {
      if (shouldStop()) throw new Error(STOPPED);
      return getSerial(url, act, { ...options, shouldStop });
    });
    taxRequestTail = run.then(() => undefined, () => undefined);
    return run;
  }
  async function getSerial(url, act, { shouldStop = () => false, timeout = TIMEOUT, retries = RETRIES, onWait, onRetry, auth, extra, endPoint, onXmlTrace } = {}) {
    for (let i = 0, rated = 0; ; i++) {
      if (shouldStop()) throw new Error(STOPPED);
      if (auth !== false && !token()) throw new HttpError('Chưa đăng nhập hoadondientu – hãy đăng nhập rồi bấm ↻', 401);
      const wait = lastAt + gap - Date.now();
      if(wait>0)await sleep(wait);
      if (shouldStop()) throw new Error(STOPPED);
      lastAt = Date.now();
      let err, timedOut = false, secs = 0;
      const max = 1 + Math.min(retries, RETRIES), ctrl = new AbortController();
      const tick = setInterval(() => {
        secs++;
        if (shouldStop()) ctrl.abort(new DOMException(STOPPED, 'AbortError'));
        else if (secs * 1000 >= timeout) ctrl.abort(new DOMException('', 'TimeoutError'));
        else if (secs >= 5) onWait?.({ secs, attempt: i + 1, max });
      }, 1000);
      try {
        const res = await window.WebTaxTransport(url, { headers: headers(act, { auth, extra, endPoint }), signal: ctrl.signal, onXmlTrace });
        if (shouldStop()) { void res.body?.cancel().catch(() => {}); throw new Error(STOPPED); }
        if (res.ok && !/text\/html/i.test(res.headers.get('content-type') || '')) { recovered(); return res; }
        err = res.ok ? new Error(HTML_PAGE) : await errorOf(res);
      } catch (e) {
        if (shouldStop()) throw new Error(STOPPED);
        timedOut = e.name === 'TimeoutError' || ctrl.signal.reason?.name === 'TimeoutError';
        err = new Error(timedOut ? 'Cổng thuế phản hồi quá chậm (hết thời gian chờ)' : 'Không kết nối được tới cổng thuế – hãy kiểm tra mạng');
      } finally {
        clearInterval(tick);
        lastAt = Date.now();
      }
      if (err.status === 429) {
        slowDown();
        if (extra || rated >= RATE_RETRIES || shouldStop() || err.retryAfter > 120) throw err;
        const ms = rateWait(err, ++rated);
        onRetry?.({ err: new Error(`${err.message} – chờ ${Math.round(ms / 1000)} giây`), attempt: rated + 1, max: RATE_RETRIES + 1 });
        await pause(ms, shouldStop, (left) => onWait?.({ secs: left, rate: true, attempt: rated + 1, max: RATE_RETRIES + 1 }));
        i--; // không tính vào lượt thử lại lỗi khác
        continue;
      }
      const last = Math.min(timedOut ? 1 : RETRIES, retries);
      if (!retryable(err) || i >= last || shouldStop()) throw err;
      onRetry?.({ err, attempt: i + 2, max: last + 1 });
      await sleep(DELAY * 2 ** i);
    }
  }

  let profile = null; // { mst, company } – chỉ trong bộ nhớ
  async function getSessionInfo() {
    const info = tokenInfo();
    if (!info || (info.exp && info.exp < Date.now())) { profile = null; return { ready: false }; }
    if (profile?.mst !== info.mst) {
      const p = await json(await get(URL_PROFILE, ''));
      profile = { mst: p.username || info.mst, company: p.name || p.fullName || null };
    }
    return { ready: true, ...profile };
  }

  // Chia [from, to] thành các đoạn trong cùng 1 tháng dương lịch (máy chủ chỉ nhận ≤ 1 tháng).
  function parseRange(tuNgay, denNgay) {
    const from = parseVN(tuNgay), to = parseVN(denNgay);
    if (from > to) throw new Error('Từ ngày không được sau Đến ngày');
    return { from, to };
  }
  function splitMonths(tuNgay, denNgay) {
    const { from, to } = parseRange(tuNgay, denNgay);
    const out = [];
    for (let a = from; a <= to; a = new Date(a.getFullYear(), a.getMonth() + 1, 1)) {
      const end = new Date(a.getFullYear(), a.getMonth() + 1, 0);
      out.push({ month: ym(a), tuNgay: vn(a), denNgay: vn(end < to ? end : to) });
    }
    return out;
  }
  // Chia [from, to] thành các đoạn liên tiếp tối đa `days` ngày (tính cả 2 đầu), đoạn sau bắt đầu ngay ngày kế tiếp;
  // được vắt qua tháng / năm. month: null → tháng của từng hóa đơn lấy theo ngày lập (pick).
  function splitDays(tuNgay, denNgay, days) {
    const { from, to } = parseRange(tuNgay, denNgay);
    const out = [];
    for (let a = from; a <= to; a = new Date(a.getFullYear(), a.getMonth(), a.getDate() + days)) {
      const end = new Date(a.getFullYear(), a.getMonth(), a.getDate() + days - 1);
      out.push({ month: null, tuNgay: vn(a), denNgay: vn(end < to ? end : to) });
    }
    return out;
  }
  const splitFor = (form, tuNgay, denNgay) => (FORMS[form].days ? splitDays(tuNgay, denNgay, FORMS[form].days) : splitMonths(tuNgay, denNgay));
  const chunkLabel = (c) => (c.month ? `tháng ${c.month}` : `${c.tuNgay.slice(0, 5)}–${c.denNgay}`);

  const MST_RE = /^(?:\d{10}(?:-\d{3}|\d{3})?|\d{12})$/;
  function searchString(kind, form, chunk, { nbmst, nmmst } = {}) {
    let s = `tdlap=ge=${chunk.tuNgay}T00:00:00;tdlap=le=${chunk.denNgay}T23:59:59${FORMS[form].filter[kind]}`;
    if (nbmst && MST_RE.test(nbmst)) s += `;nbmst==${nbmst}`;
    if (nmmst && MST_RE.test(nmmst)) s += `;nmmst==${nmmst}`;
    return s;
  }

  const num = (v) => (v === null || v === undefined || v === '' ? null : Number(v));
  // Chỉ giữ các trường cần cho bảng kê + xuất XML (giữ ít để đỡ tốn bộ nhớ)
  const pick = (d, kind, form, month) => ({
    key: `${kind}:${FORMS[form].ep}:${d.id??JSON.stringify([d.nbmst,d.khmshdon,d.khhdon,d.shdon])}`,
    kind, form, month, id: d.id,
    nbmst: d.nbmst, nbten: d.nbten, nmmst: d.nmmst, nmten: d.nmten || d.nmtnmua,
    khmshdon: d.khmshdon, khhdon: d.khhdon, shdon: d.shdon, tdlap: d.tdlap,
    nky: d.nky ?? d.ngayKy ?? d.ngayky ?? '',
    // tgtphi: phí, lệ phí ngoài hàng hóa (XML: TToan/DSLPhi) – đã nằm trong tgtttbso nhưng không trong tgtcthue
    tgtcthue: num(d.tgtcthue), tgtthue: num(d.tgtthue), tgtphi: num(d.tgtphi), tgtttbso: num(d.tgtttbso), dvtte: d.dvtte || 'VND', tgia: num(d.tgia),
    tthai: d.tthai, ttxly: d.ttxly,
    rates: (d.thttltsuat || []).map((r) => ({ tsuat: r.tsuat, thtien: num(r.thtien), tthue: num(r.tthue) })),
    goc: d.khhdgoc ? `${d.khmshdgoc || ''}${d.khhdgoc}-${d.shdgoc || ''}` : '',
    // Hóa đơn gốc của HĐ thay thế / điều chỉnh: cùng người bán → đủ tham số để tải XML của hóa đơn gốc
    gocRef: d.khhdgoc && d.shdgoc ? { nbmst: d.nbmst, khmshdon: d.khmshdgoc, khhdon: d.khhdgoc, shdon: d.shdgoc } : null,
    // Hình thức thanh toán (TM, CK, TM/CK…) – có ở danh sách của cổng; XML (HTTToan) ghi đè khi tải chi tiết
    httt: d.thtttoan || null,
    msttcgp: d.msttcgp || '',
    ...issuerFields(d),
  });

  // 1 captcha mới của cổng, giải ngay trên máy (captcha-svg.js). Giữ nguyên hoa/thường như kết quả giải.
  async function solveCaptcha(shouldStop) {
    const c = await json(await get(URL_CAPTCHA, '', { shouldStop, auth: false }));
    if (!c?.key || !c?.content) throw new Error('Cổng thuế không trả captcha');
    // Như người gõ captcha: chờ ngẫu nhiên 2, 3 hoặc 4 giây rồi mới gửi
    await sleep(1000 * (2 + Math.floor(Math.random() * 3)));
    const solver = await ensureCaptchaSolver();
    return { ckey: c.key, cvalue: solver.solve(c.content).text };
  }
  const captchaError = (e) => e instanceof HttpError && (e.status === 400 || CAPTCHA_ERR.test(`${e.raw} ${e.message}`));

  // GET 1 trang danh sách. Nguồn cần captcha (sco-query): mỗi lần gọi 1 captcha mới, gửi ckey + cvalue ở cả query string
  // lẫn header như trang của cổng; giải sai thì lấy captcha khác, tối đa CAPTCHA_TRIES lần. 429: captcha có thể đã bị dùng
  // → chờ như get() rồi lấy captcha mới (lượt riêng, không tính vào lượt giải sai).
  async function searchGet(form, url, act, opts) {
    if (!FORMS[form].captcha) return get(url, act, opts);
    for (let i = 1, rated = 0; ; i++) {
      const c = await solveCaptcha(opts.shouldStop);
      try {
        return await get(`${url}&${new URLSearchParams(c)}`, act, { ...opts, extra: c });
      } catch (e) {
        if (e.status === 429 && rated < RATE_RETRIES && !opts.shouldStop() && !(e.retryAfter > 120)) {
          const ms = rateWait(e, ++rated);
          opts.onRetry?.({ err: new Error(`${e.message} – chờ ${Math.round(ms / 1000)} giây`), attempt: rated + 1, max: RATE_RETRIES + 1 });
          await pause(ms, opts.shouldStop, (left) => opts.onWait?.({ secs: left, rate: true, attempt: rated + 1, max: RATE_RETRIES + 1 }));
          i--;
          continue;
        }
        if (e.status === 429 || !captchaError(e) || opts.shouldStop()) throw e;
        if (i >= CAPTCHA_TRIES) throw new HttpError(`Không qua được captcha của cổng sau ${CAPTCHA_TRIES} lần thử (${e.message.replace(/\.+$/, '')})`, e.status, e.raw);
        opts.onRetry?.({ err: new Error('Giải captcha sai'), attempt: i + 1, max: CAPTCHA_TRIES });
      }
    }
  }

  // Đọc các trang theo state của máy chủ. Tổng số là chỉ báo chứ không phải điều kiện dừng.
  // v0.2.9: traverse all cursor states and retry underreported page totals; AutoTax keeps onBatch.
  async function readMonth(kind, form, chunk, filters, { onPage, onBatch=()=>{}, shouldStop, onWait, onRetry }) {
    const search=searchString(kind,form,chunk,filters),ep=FORMS[form].ep,map=new Map();
    const act='Tìm kiếm ('+FORMS[form].act+' '+KINDS[kind].act+')';
    const monthOf=d=>chunk.month||ym(d.tdlap?new Date(d.tdlap):parseVN(chunk.tuNgay));
    let total=0,listComplete=false;
    for(let attempt=0;attempt<=3;attempt++){
      let state='',pageCount=0;
      let reportedTotal=null,consistent=true;
      const seen=new Set(),seenInvoices=new Set();
      listComplete=false;
      do{
        if(shouldStop())return {rows:[...map.values()],total,stopped:true};
        const response=await json(await searchGet(form,URL_SEARCH(ep,KINDS[kind].path,search,state),act,{
          shouldStop,timeout:FORMS[form].timeout,retries:FORMS[form].retries,onWait,onRetry
        }));
        const suppliedPage=Array.isArray(response?.datas)?response.datas:response?.data;
        const page=Array.isArray(suppliedPage)?suppliedPage:[];
        if(!Array.isArray(suppliedPage))consistent=false;
        if(response?.total!==undefined){
          const raw=response.total,count=Number(raw);
          if(!(typeof raw==='number'||(typeof raw==='string'&&/^\d+$/.test(raw)))||
             !Number.isSafeInteger(count)||count<0||(reportedTotal!==null&&count!==reportedTotal))consistent=false;
          else reportedTotal=count;
        }
        if(Number.isFinite(Number(response?.total)))total=Math.max(total,Number(response.total));
        const newRows=[];
        for(const entry of page){
          if(!entry||typeof entry!=='object'){consistent=false;continue;}
          const item=pick(entry,kind,form,monthOf(entry));
          if(Array.isArray(entry)||!item.khhdon||!item.nbmst||!/^\d{1,8}$/.test(String(item.shdon??''))||
             seenInvoices.has(item.key))consistent=false;
          seenInvoices.add(item.key);
          if(!map.has(item.key))newRows.push(item);
          map.set(item.key,item);
        }
        if(newRows.length)onBatch(newRows);
        onPage(map.size);
        pageCount++;
        if(response?.free_quota_limited===true)return {rows:[...map.values()],total,freeQuotaLimited:true};
        const next=typeof response?.state==='object'?(response.state&&JSON.stringify(response.state)):response?.state;
        if(!next){
          listComplete=consistent&&reportedTotal!==null&&seenInvoices.size===reportedTotal&&map.size===reportedTotal;
          break;
        }
        if(!page.length||seen.has(String(next)))break;
        seen.add(String(next));state=next;
        if(pageCount>2000)throw Error('Dừng phân trang quá lớn để tránh lặp API.');
        await sleep(DELAY);
      }while(state);
      if(map.size>=total||attempt===3)break;
      await sleep(DELAY);
    }
    return {rows:[...map.values()],total,listComplete};
  }
  // Tra cứu tuần tự từng loại × hình thức × đoạn ngày (hóa đơn điện tử: tháng; máy tính tiền: đoạn tối đa 10 ngày).
  async function search({ tuNgay, denNgay, kinds, forms, filters = {}, onProgress = () => {}, onBatch = () => {}, onWarn = () => {}, onWait = () => {}, shouldStop = () => false }) {
    kinds = kinds.filter((k) => KINDS[k]); forms = forms.filter((f) => FORMS[f]);
    if (!kinds.length) throw new Error('Hãy chọn loại hóa đơn (mua vào / bán ra)');
    if (!forms.length) throw new Error('Hãy chọn hình thức hóa đơn');
    const rows = [];
    // sco-query (máy tính tiền) có lúc treo cả phút (22/10/2026: > 30 s mọi tháng, query vẫn ~0,3 s) và hay lỗi → 1 nguồn
    // lỗi không được làm hỏng cả job: bỏ qua nguồn đó cho mọi tháng/loại còn lại, vẫn lưu phần đã tra được.
    // Tra hết hóa đơn điện tử (nhanh) của mọi loại trước, máy tính tiền sau cùng; lỗi đầu tiên báo ngay vào nhật ký.
    // A failure must not disable every other direction or date segment.
    // In particular: failing machine-cashier purchase must not suppress sold.
    const skipped = [];
    let listComplete=true,sources=0;
    for (const form of forms) for (const kind of kinds) for (const chunk of splitFor(form, tuNgay, denNgay)) {
      sources++;
      const label = `${KINDS[kind].label} · ${FORMS[form].label} · ${chunkLabel(chunk)}`;
      const base = rows.length;
      let r;
      try {
        r = await readMonth(kind, form, chunk, filters, { shouldStop,
          onPage: (n) => onProgress({ label, count: base + n }),
          onBatch: (batch) => onBatch(batch, {label,kind,form,chunk}),
          onWait: (w) => onWait({ label, slow: !!FORMS[form].timeout, ...w }),
          onRetry: ({ err, attempt, max }) => onWarn(`${label}: ${err.message.replace(/\.+$/, '')} – đang thử lại (lần ${attempt}/${max})…`) });
      } catch (e) {
        if (shouldStop()) return { rows, stopped: true };
        if (e.status === 401 || e.status === 429) throw e;
        listComplete=false;
        const why=String(e?.message||e||'Lỗi không xác định').replace(/\.+$/,'');
        skipped.push(label+': '+why);
        onWarn('Không tải được '+label+' ('+why+'). Các loại hóa đơn và khoảng ngày khác vẫn tiếp tục.');
        continue;
      }
      rows.push(...r.rows);
      if (r.stopped) return { rows, stopped: true };
      listComplete=listComplete&&r.listComplete===true;
      if(r.freeQuotaLimited){const warning='Gói Free giới hạn 20 hóa đơn/tháng (giờ Việt Nam).';if(!skipped.includes(warning)){skipped.push(warning);onWarn(warning);}continue;}
      if (r.rows.length < r.total){
        const warning=label+': Cổng Thuế báo '+r.total+' hóa đơn nhưng mới đọc '+r.rows.length;
        onWarn(warning);skipped.push(warning);
      }
    }
    // Keep a precise incomplete-source report for Excel/tax summaries and QA.
    return { rows, skipped, listComplete:listComplete&&sources>0 };
  }

  // Dòng hàng hóa chuẩn hóa từ XML (HHDVu) hoặc JSON detail (hdhhdvu).
  // Dòng chiết khấu thương mại (TChat 3) ghi số dương trong hóa đơn nhưng làm giảm tổng → đổi đơn giá, thành tiền,
  // tiền thuế sang số âm để cộng các dòng ra đúng tiền chưa thuế của hóa đơn.
  // tthueTinh: tiền thuế tự tính (thành tiền × thuế suất, làm tròn) khi hóa đơn không ghi → có thể lệch 1 đồng.
  const rateOf = (s) => { const m = /^(\d+(?:[.,]\d+)?)%$/.exec(String(s || '').trim()); return m ? Number(m[1].replace(',', '.')) / 100 : null; };
  const signed = (tchat, v) => (String(tchat) === '3' && v !== null ? -Math.abs(v) : v);
  // Phần đầu hóa đơn trong XML (TT78): người bán / mua, tổng tiền, hình thức thanh toán, hóa đơn liên quan,
  // mã + link tra cứu (TTKhac) và chữ ký số (DSCKS). Thẻ chữ ký có tiền tố "ds:" → tìm theo tên cục bộ.
  const byName = (el, tag) => (el ? [...el.getElementsByTagNameNS('*', tag)] : []);
  const kid = (el, tag) => (el ? [...el.children].find((c) => c.localName === tag) : undefined);
  const txt = (el) => el?.textContent?.trim() ?? '';
  // Tên trường theo nhà cung cấp (khảo sát 24/10/2026): Thái Sơn "Mã TC" + "DC TC", FAST "KeySearch", Viettel "Mã số bí mật"
  const LOOKUP = /tra\s*c[ứu]u|tracuu|searchkey|keysearch|lookup|reservation|fkey|transaction|portal|website|url|link|^m[ãa]\s*tc$|^dc\s*tc$|bí mật|bảo mật|bao mat|ma nhan hoa don|mã nhận hóa đơn|mabaomat|mabimat|secret/i;
  function lookupOf(doc) {
    // TTKhac varies by provider: Fkey, Mã tra cứu, mã bí mật, PortalLink etc.
    // Never invent a lookup code. Only use URLs from the invoice's own XML.
    let code = '', link = '', secretCode = '';
    const normalized=value=>String(value||'').normalize('NFD')
      .replace(/[\u0300-\u036f]/g,'').replace(/[đĐ]/g,'d')
      .toLowerCase().replace(/[^a-z0-9]/g,'');
    const linkValue = (value) => {
      let v = String(value || '').trim();
      if(/^https?%3a%2f%2f/i.test(v))try{v=decodeURIComponent(v)}catch{}
      const embedded=v.match(/https?:\/\/[^\s<>"']+/i);
      const raw=(embedded?embedded[0]:v).replace(/[),.;]+$/,'');
      const candidate = /^https?:\/\//i.test(raw) ? raw :
        /^(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/\S*)?$/i.test(raw) ? 'https://' + raw : '';
      try {
        if (!candidate) return '';
        const u = new URL(candidate);
        return u.protocol === 'https:' && !u.username && !u.password && u.href.length<=2048 ? u.href : '';
      } catch { return ''; }
    };
    for (const tin of byName(doc, 'TTin')) {
      if (tin.closest('HHDVu, NBan, NMua, DSCKS')) continue;
      const k = txt(kid(tin, 'TTruong')), v = txt(kid(tin, 'DLieu'));
      if (!v) continue;
      if (LOOKUP.test(k) || LOOKUP.test(normalized(k))) {
        if (/link|url|website|portal|^dc\s*tc$/i.test(k)) link ||= linkValue(v);
        else if (/^https?:\/\//i.test(v)) link ||= linkValue(v);
        else if (v.length <= 150){
          if(/bimat|baomat|secret|security/.test(normalized(k)))secretCode ||= v;
          else code ||= v;
        }
      }
    }
    for (const tag of ['Fkey', 'FKey', 'LookupCode', 'MaTraCuu',
      'MTCuu', 'MTC', 'KeySearch', 'VerificationCode', 'MaNhanHoaDon',
      'MaBaoMat', 'MaBiMat', 'SecretCode', 'SecurityCode', 'SearchKey']) {
      const v = txt(byName(doc, tag)[0]);
      if (v && v.length <= 150 && !/^https?:\/\//i.test(v)){
        if(/bimat|baomat|secret|security/i.test(normalized(tag)))secretCode ||= v;
        else code ||= v;
      }
    }
    for (const tag of ['PortalLink', 'LookupUrl', 'TraCuuURL',
      'SearchUrl', 'URLTraCuu', 'LinkTraCuu', 'DiaChiTraCuu', 'DCTC', 'TraCuuLink']) {
      link ||= linkValue(txt(byName(doc, tag)[0]));
    }
    // Some issuers include the lookup code in a signed URL query (?mtc=...).
    // Extract only recognized keys; never fabricate codes or use auth tokens.
    return { code: code || secretCode || lookupCodeInUrl(link), link, secretCode };
  }
  function lookupCodeInUrl(value) {
    try {
      const url=new URL(String(value||''));
      if(url.protocol!=='https:')return '';
      const names=new Set(['mtc','ma_tra_cuu','matracuu','lookupcode',
        'searchkey','fkey','mabimat','securitycode','invoicecode']);
      for(const [key,value] of url.searchParams){
        if(names.has(key.toLowerCase())&&value.length>0&&value.length<=300)return value;
      }
    } catch {}
    return '';
  }
  function issuerFields(source) {
    const rawLink = String(source.linkTraCuu || source.linktracuu || source.lookupUrl || source.portalLink || '').trim();
    let link = '';
    try {
      const url = new URL(rawLink);
      if (url.protocol === 'https:' && !url.username && !url.password && url.href.length <= 2048)
        link = url.href;
    } catch {}
    const secretCode = String(source.maBaoMat || source.mabimat || source.secretCode || '').trim().slice(0, 150);
    const code = String(source.maTraCuu || source.matracuu || source.lookupCode || source.fkey || '').trim().slice(0, 150) ||
      secretCode || lookupCodeInUrl(link);
    const providerInvoiceId = String(source.providerInvoiceId || source.supplierInvoiceId || source.invoiceGuid || source.invids || '').trim().slice(0, 160);
    const ngcnhat = String(source.ngcnhat || source.NgcNhat || '').trim().slice(0, 120);
    const qrCode = String(source.qrCode || source.qrcode || source.dlqrcode || '').trim().slice(0, 750);
    return {
      ...(link || code ? { lookup: { code, link, secretCode } } : {}),
      ...(providerInvoiceId ? { providerInvoiceId } : {}),
      ...(ngcnhat ? { ngcnhat } : {}),
      ...(qrCode ? { qrCode } : {}),
    };
  }
  // Chữ ký số: tên đơn vị ký (CN, hoặc O), MST trong chứng thư (UID=MST:…), thời điểm ký (SigningTime)
  function signerOf(box) {
    const sig = byName(box, 'Signature')[0];
    if (!sig) return null;
    const subject = txt(byName(sig, 'X509SubjectName')[0]);
    const cn = /(?:^|,)\s*CN=([^,]+)/.exec(subject)?.[1] || /(?:^|,)\s*O=([^,]+)/.exec(subject)?.[1] || '';
    return { subject, name: cn.trim(), mst: /MST:\s*(\d{10}(?:-\d{3}|\d{3})?|\d{12})/i.exec(subject)?.[1] || '',
      time: txt(byName(sig, 'SigningTime')[0])||
        txt(byName(sig, 'TgKy')[0])||txt(byName(sig, 'NgayKy')[0]),
      hasCert: !!byName(sig, 'X509Certificate')[0] };
  }
  function headFromXml(doc) {
    if(doc.documentElement?.localName==='BLai'){
      const root=doc.documentElement,dl=kid(root,'DLBLai'),tc=kid(dl,'TTChung'),nd=kid(dl,'NDBLai'),nb=kid(nd,'TCTPhi'),nm=kid(nd,'TCNBLai'),tt=kid(nd,'TToan'),ck=kid(root,'DSCKS');
      const v=(el,tag)=>txt(kid(el,tag)),seller=signerOf(kid(ck,'TCTPhi'));
      const providerInvoiceId=(dl?.getAttribute('Id')||'').trim();
      return {receipt:true,khmshdon:v(tc,'KHSCTu'),khhdon:v(tc,'KHCTu'),shdon:v(tc,'SCTu'),nlap:v(tc,'NLap'),
        dvtte:v(tc,'DVTTe'),tgia:num(v(tc,'TGia')),httt:v(tc,'HTTToan'),nbmst:v(nb,'MST'),nbten:v(nb,'TTCThu'),nbdchi:v(nb,'DChi'),nmmst:v(nm,'MST'),nmten:v(nm,'TNNop'),nmdchi:v(nm,'DChi'),tgtttbso:num(v(tt,'STien')),
        seller,signatureTime:seller?.time||'',hasSignBox:!!ck,lookup:lookupOf(tc),
        ...(/^[A-Z0-9_.\/-]{6,160}$/i.test(providerInvoiceId)?{providerInvoiceId}:{})};
    }
    const tc = byName(doc, 'TTChung')[0], nb = byName(doc, 'NBan')[0], nm = byName(doc, 'NMua')[0], tt = byName(doc, 'TToan')[0];
    const ck = byName(doc, 'DSCKS')[0], lq = kid(tc, 'TTHDLQuan');
    const signedInfo=byName(kid(ck,'NBan'),'SignedInfo')[0];
    const signatureXml=signedInfo&&typeof XMLSerializer==='function'
      ?Array.from(signedInfo.children||[]).map(node=>new XMLSerializer().serializeToString(node)).join('').slice(0,32767)
      :'';
    const v = (el, tag) => txt(kid(el, tag));
    const providerInvoiceId = (byName(doc, 'DLHDon')[0]?.getAttribute('Id') || '').trim();
    return {
      khmshdon: v(tc, 'KHMSHDon'), khhdon: v(tc, 'KHHDon'), shdon: v(tc, 'SHDon'), nlap: v(tc, 'NLap'),
      dvtte: v(tc, 'DVTTe') || 'VND', tgia: num(v(tc, 'TGia')), httt: v(tc, 'HTTToan'),
      nbmst: v(nb, 'MST'), nbten: v(nb, 'Ten'), nbdchi: v(nb, 'DChi'), nmmst: v(nm, 'MST'), nmten: v(nm, 'Ten') || v(nm, 'HVTNMHang'), nmdchi: v(nm, 'DChi'),
      tgtcthue: num(v(tt, 'TgTCThue')), tgtthue: num(v(tt, 'TgTThue')), tgtttbso: num(v(tt, 'TgTTTBSo')), ttcktmai: num(v(tt, 'TTCKTMai')),
      // TCHDon: 1 thay thế, 2 điều chỉnh; GChu: lý do (nhiều phần mềm ghi "Điều chỉnh cho hóa đơn …")
      related: lq ? { tchdon: v(lq, 'TCHDon'), khmshdon: v(lq, 'KHMSHDCLQuan'), khhdon: v(lq, 'KHHDCLQuan'), shdon: v(lq, 'SHDCLQuan'), nlap: v(lq, 'NLHDCLQuan'), gchu: v(lq, 'GChu') } : null,
      mccqt: txt(byName(doc, 'MCCQT')[0]),
      signatureXml,
      seller: signerOf(kid(ck, 'NBan')), cqtSigned: !!signerOf(kid(ck, 'CQT')), hasSignBox: !!ck,
      // Never infer a signature date from the invoice issue date.
      signatureTime: txt(byName(kid(ck, 'NBan'), 'SigningTime')[0])||
        txt(byName(kid(ck, 'NBan'), 'TgKy')[0])||
        txt(byName(kid(ck, 'NBan'), 'NgayKy')[0]),
      lookup: lookupOf(doc), msttcgp: v(tc, 'MSTTCGP'),
      ...(/^[A-Z0-9_.\/-]{6,160}$/i.test(providerInvoiceId) ? { providerInvoiceId } : {}),
      ngcnhat: txt(byName(doc, 'NgcNhat')[0]).slice(0, 120),
      qrCode: txt(byName(doc, 'QRCode')[0] || byName(doc, 'DLQRCode')[0]).slice(0, 750),
    };
  }
  // Cùng các trường từ JSON chi tiết (hóa đơn không mã): tên trường như danh sách của cổng
  function headFromDetail(d) {
    return {
      khmshdon: String(d.khmshdon ?? ''), khhdon: d.khhdon || '', shdon: String(d.shdon ?? ''), nlap: d.tdlap || '',
      dvtte: d.dvtte || 'VND', tgia: num(d.tgia), httt: d.thtttoan || '',
      nbmst: d.nbmst || '', nbten: d.nbten || '', nbdchi: d.nbdchi || '', nmmst: d.nmmst || '', nmten: d.nmten || d.nmtnmua || '', nmdchi: d.nmdchi || '',
      tgtcthue: num(d.tgtcthue), tgtthue: num(d.tgtthue), tgtttbso: num(d.tgtttbso), ttcktmai: num(d.ttcktmai),
      related: null, mccqt: d.mhdon || '', seller: null,
      signatureTime: String(d.nky??d.ngayKy??d.ngayky??'').trim(),
      cqtSigned: false, hasSignBox: false,
      lookup: { code: '', link: '', secretCode: '' }, ...issuerFields(d),
      msttcgp: d.msttcgp || '',
    };
  }

  // Decode text according to the XML byte-order mark or declaration, but
  // keep the downloaded Uint8Array untouched for signature-safe XML export.
  function decodeXmlBytes(bytes){
    const b=bytes instanceof Uint8Array?bytes:new Uint8Array(bytes);
    let charset='utf-8';
    if(b[0]===0xff&&b[1]===0xfe)charset='utf-16le';
    else if(b[0]===0xfe&&b[1]===0xff)charset='utf-16be';
    else{
      // UTF-16 without a BOM has interleaved zero bytes. Detect the opening
      // XML markup before reading its encoding declaration as ASCII. Scan
      // only a bounded prefix of XML whitespace; do not mutate the source.
      const startsUtf16=(little)=>{
        const limit=Math.min(b.length-1,512);
        const unit=i=>little?(b[i]|(b[i+1]<<8)):((b[i]<<8)|b[i+1]);
        for(let i=0;i<limit;i+=2){
          const c=unit(i);
          if(c===9||c===10||c===13||c===32)continue;
          return c===60&&i+3<b.length&&unit(i+2)!==0;
        }
        return false;
      };
      if(startsUtf16(true))charset='utf-16le';
      else if(startsUtf16(false))charset='utf-16be';
      else{
        const header=new TextDecoder('ascii').decode(b.subarray(0,180));
        const declared=/^\s*<\?xml[^>]*encoding=["']([^"']+)["']/i.exec(header)?.[1];
        if(declared&&/^(?:utf-8|utf8|utf-16(?:le|be)?|windows-1258|iso-8859-1)$/i.test(declared))
          charset=declared.replace(/^utf8$/i,'utf-8');
      }
    }
    try{return new TextDecoder(charset).decode(b)}
    catch{return new TextDecoder('utf-8').decode(b)}
  }
  // Bảng XML đầy đủ: một đường dẫn lá (kể cả giá trị rỗng) = một cột.
  // Chỉ đánh chỉ số các phần tử cùng tên để không làm mất dòng hàng lặp.
  // Tách văn bản dài thành nhiều cột vì mỗi ô Excel tối đa 32.767 ký tự.
  function flattenXmlFields(doc){
    const fields=Object.create(null);
    const put=(key,value)=>{
      const text=String(value??'').trim(),step=32760;
      fields[key]=text.slice(0,step);
      for(let n=1;n*step<text.length;n++)
        fields[key+' / Phần '+(n+1)]=text.slice(n*step,(n+1)*step);
    };
    const walk=(node,path)=>{
      if(!node||node.nodeType!==1)return;
      for(const attr of Array.from(node.attributes||[]))
        put(path+' / @'+attr.name,attr.value);
      const children=Array.from(node.children||[]);
      if(!children.length){put(path,node.textContent??'');return}
      const groups=new Map();
      for(const child of children){
        const name=child.nodeName||child.localName;
        // Consumers match by local name, regardless of namespace prefix.
        // Keep the qualified path but count siblings in their original order.
        const group=child.localName||name;
        const next=(groups.get(group)||0)+1;groups.set(group,next);
        walk(child,path+' / '+name+'['+next+']');
      }
    };
    const root=doc.documentElement;
    if(root)walk(root,(root.nodeName||root.localName)+'[1]');
    return fields;
  }
  function invoiceFromXml(xml) {
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    if(doc.querySelector('parsererror'))throw Error('XML hóa đơn không hợp lệ; thử dữ liệu chi tiết JSON.');
    // Use localName so <ns:HHDVu>/<ns:MHHDVu> work as well as unprefixed XML.
    const t = (el, tag) => el ? (Array.from(el.children).find(child=>child.localName===tag)?.textContent?.trim()??'') : '';
    // Thông tin khác của dòng (TTKhac/TTin): nhiều phần mềm hóa đơn ghi tiền thuế từng dòng ở "VATAmount"
    const extra = (h, re) => {
      const tin = byName(h, 'TTin').find((x) => re.test(t(x, 'TTruong')));
      return tin ? num(t(tin, 'DLieu')) : null;
    };
    // MHHDVu is optional. Many publishers place SKU/product identifiers in
    // alternative tags or in line-level TTKhac/TTin entries.
    const productCodeOf=h=>{
      const aliases=['MHHDVu','MaHangHoa','MaHang','MaSanPham','MaSP',
        'MaVatTu','MVT','SKU','ItemCode','ProductCode','GoodsCode','MaterialCode','MaHH'];
      for(const name of aliases){
        const value=t(h,name);
        if(value&&value.length<=180)return value;
      }
      const norm=value=>String(value||'').normalize('NFD')
        .replace(/[\u0300-\u036f]/g,'').replace(/[đĐ]/g,'d')
        .toLowerCase().replace(/[^a-z0-9]/g,'');
      for(const info of byName(h,'TTin')){
        const label=norm(t(info,'TTruong')||t(info,'TenTruong'));
        if(!/^(mahang|mahanghoa|mahh|mahanghoadichvu|masanpham|masp|mavattu|mvt|sku|itemcode|productcode|goodscode|materialcode|mhhdvu)$/.test(label))continue;
        const code=t(info,'DLieu')||t(info,'GiaTri');
        if(code&&code.length<=180)return code;
      }
      return '';
    };
    const lines = byName(doc, 'HHDVu').map((h) => {
      const tc = t(h, 'TChat'), thtien = signed(tc, num(t(h, 'ThTien'))), tsuat = t(h, 'TSuat'), r = rateOf(tsuat);
      const tinh = r !== null && thtien !== null ? Math.round(thtien * r) : null;
      // Keep explicit line tax (including zero); only estimate when absent.
      // Invoice-level totals remain independent, never allocated to this row.
      const directTax = ['TThue', 'VATAmount', 'TienThue'].map(tag=>num(t(h,tag))).find(n=>n!==null&&Number.isFinite(n));
      const recordedTax = directTax ?? extra(h, /^(VATAmount|TThue|TienThue)$/i);
      const ghi = signed(tc, Number.isFinite(recordedTax)?recordedTax:null);
      return { tchat: TCHAT[tc] || tc, ma: productCodeOf(h), ten: t(h, 'THHDVu'), dvt: t(h, 'DVTinh'),
        sl: num(t(h, 'SLuong')), dgia: signed(tc, num(t(h, 'DGia'))), ck: num(t(h, 'STCKhau')), thtien, tsuat,
        tthue: ghi ?? tinh, tthueTinh: ghi === null && tinh !== null };
    });
    if(doc.documentElement?.localName==='BLai'&&!lines.length){
      const nd=kid(kid(doc.documentElement,'DLBLai'),'NDBLai'),fees=kid(nd,'DSTPhi');
      for(const p of Array.from(fees?.children||[]).filter(x=>x.localName==='TPhi')){
        const ten=t(p,'TLPhi'),thtien=num(t(p,'TPhi'));
        if(ten&&thtien!==null)lines.push({tchat:'',ma:'',ten,dvt:'',sl:null,dgia:null,ck:null,thtien,tsuat:'',tthue:null,tthueTinh:false});
      }
    }
    // Phí, lệ phí ngoài hàng hóa (vd lệ phí đăng kiểm, thuế/phí khác của vé máy bay)
    const fees = byName(doc, 'LPhi')
      .map((p) => ({ ten: t(p, 'TLPhi'), tien: num(t(p, 'TPhi')) }))
      .filter((p) => p.tien);
    return { lines, fees, head: headFromXml(doc), xmlFields: flattenXmlFields(doc) };
  }
  function linesFromDetail(det) {
    // The tax portal's JSON envelope varies by invoice type/version.
    // An empty outer array must not mask a populated nested detail array.
    const sources=[det,det?.data,det?.ndhdon,det?.data?.ndhdon,det?.hdon,det?.data?.hdon];
    const arrays=sources.flatMap(v=>v&&typeof v==='object'?
      [v.hdhhdvu,v.hhdvu,v.dshhdvu]:[]);
    const items=arrays.find(v=>Array.isArray(v)&&v.length>0)||[];
    return items.filter(h=>h&&typeof h==='object').map((h) => ({
      tchat: TCHAT[h.tchat] || h.tchat || '',
      ma: String(h.mhhdvu||h.maHangHoa||h.mahanghoa||h.maHang||h.sku||h.itemCode||h.productCode||'').trim(),
      ten: h.ten??h.thhdvu??h.tenhh??h.tenHangHoa??'',
      dvt: h.dvtinh??h.dvt??h.donvitinh??'',
      sl: num(h.sluong??h.sl),
      dgia: signed(h.tchat,num(h.dgia??h.dongia)),
      ck: num(h.stckhau??h.chietkhau),
      thtien: signed(h.tchat,num(h.thtien??h.thanhTien)),
      tsuat: h.ltsuat || (h.tsuat==null?'':(()=>{
        const raw=String(h.tsuat).trim(),value=Number(raw);
        return !raw?'':raw.includes('%')||!Number.isFinite(value)?raw:
          `${Math.round((value>0&&value<1?value*100:value)*100)/100}%`;
      })()),
      tthue: signed(h.tchat,num(h.tthue??h.tienThue)), tthueTinh: false,
    }));
  }

  function xmlMatchesRow(head,row) {
    if(!head||!head.shdon||!row?.shdon)return false;
    const number=v=>String(v??'').trim().replace(/^0+(?=\d)/,'');
    const code=v=>String(v??'').trim().toUpperCase();
    const mst=v=>String(v??'').replace(/\D/g,'');
    if(head.receipt===true){
      // Receipt identity is exact; never guess a numeric invoice form from KHSCTu.
      return !!head.khmshdon&&!!head.khhdon&&!!head.nbmst&&!!row.khmshdon&&!!row.khhdon&&!!row.nbmst&&
        number(head.shdon)===number(row.shdon)&&code(head.khhdon)===code(row.khhdon)&&code(head.khmshdon)===code(row.khmshdon)&&mst(head.nbmst)===mst(row.nbmst)&&mst(head.nmmst)===mst(row.nmmst);
    }
    return number(head.shdon)===number(row.shdon)&&
      (!head.khhdon||!row.khhdon||code(head.khhdon)===code(row.khhdon))&&
      (!head.khmshdon||!row.khmshdon||number(head.khmshdon)===number(row.khmshdon))&&
      (!head.nbmst||!row.nbmst||mst(head.nbmst)===mst(row.nbmst));
  }

  function mergeInvoiceHeads(jsonHead,xmlHead){
   const out={...jsonHead};
   for(const [key,value] of Object.entries(xmlHead||{})){
    if(value===null||value===undefined||value==='')continue;
    if(key==='lookup'&&value&&typeof value==='object'){
     const lookup={...(jsonHead.lookup||{})};
     for(const [k,v] of Object.entries(value))if(v!==null&&v!==undefined&&v!=='')lookup[k]=v;
     out.lookup=lookup;
    }else out[key]=value;
   }
   return out;
  }

  const MAX_TAX_ARCHIVE_BYTES = 24 * 1024 * 1024;
  const MAX_TAX_PDF_BYTES = 12 * 1024 * 1024;
  const isPdf = (data) => data instanceof Uint8Array && data.length >= 5 &&
    data[0] === 37 && data[1] === 80 && data[2] === 68 && data[3] === 70 && data[4] === 45;

  // `files` must come from the selected invoice's authenticated CQT export.
  // A single PDF beside matched XML is sufficient. Other cases need an exact
  // match on the series and a distinct number token in the PDF filename.
  function sourcePdfFromInvoiceFiles(files, row, { matchedXml = true } = {}) {
    const candidates = Object.entries(files || {}).flatMap(([name, data]) => {
      const basename = name.split(/[\\/]/).pop();
      if (!/\.pdf$/i.test(basename) || /(?:^|\/)__MACOSX\//i.test(name) || basename.startsWith('._')) return [];
      const stem = basename.slice(0, -4).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
      const compact = stem.replace(/[^a-z0-9]/g, '');
      if (/huongdan|ultraview|teamview|readme|tailieu|dinhkem|attachment/.test(compact)) return [];
      const bytes = data instanceof ArrayBuffer ? new Uint8Array(data) : data;
      return isPdf(bytes) && bytes.length <= MAX_TAX_PDF_BYTES ? [{ stem, bytes }] : [];
    });
    if (matchedXml && candidates.length === 1) return candidates[0].bytes;
    const series = String(row?.khhdon || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    const number = String(row?.shdon ?? '').trim().replace(/^0+(?=\d)/, '');
    if (!series || !/^\d+$/.test(number)) return null;
    // Remove the series before matching digits so a short invoice number
    // cannot accidentally match digits from the series itself.
    const matches = candidates.filter(({ stem }) => stem.includes(series) &&
      (stem.replace(series, ' ').match(/\d+/g) || []).some((part) => part.replace(/^0+(?=\d)/, '') === number));
    return matches.length === 1 ? matches[0].bytes : null;
  }

  async function readTaxArchive(response) {
    if (Number(response.headers.get('content-length')) > MAX_TAX_ARCHIVE_BYTES)
      throw Error('Gói dữ liệu từ cổng Thuế vượt 24 MB.');
    if (!response.body) {
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (bytes.length > MAX_TAX_ARCHIVE_BYTES) throw Error('Gói dữ liệu từ cổng Thuế vượt 24 MB.');
      return bytes;
    }
    const reader = response.body.getReader(), parts = [];
    let size = 0;
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > MAX_TAX_ARCHIVE_BYTES) {
          await reader.cancel();
          throw Error('Gói dữ liệu từ cổng Thuế vượt 24 MB.');
        }
        parts.push(value);
      }
    } finally { reader.releaseLock(); }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const part of parts) { bytes.set(part, offset); offset += part.byteLength; }
    return bytes;
  }

  // Lấy dữ liệu gốc của 1 hóa đơn: zip "Xuất xml" (invoice.xml + invoice.html) nếu cổng có hồ sơ gốc;
  // hóa đơn không mã (ttxly 6) không có XML gốc ("Không tồn tại hồ sơ gốc của hóa đơn.") → dùng API chi tiết (JSON).
  async function fetchInvoiceRemote(row, shouldStop = () => false, onWait, { metadataOnly = false, localXml = null, localScope = null, onXmlTrace = null } = {}) {
    const trace=(stage,data)=>{try{onXmlTrace?.(stage,data)}catch{}};
    const ep = FORMS[row.form].ep;
    let xmlFallback = null, taxPdf = null;
    let xmlState = Number(row.ttxly) === 6 ? 'not_applicable' : 'not_received';
    const pdfFallback = () => ({ source: 'tax-pdf', taxPdf, head: {}, lines: [], fees: [] });
    // Reparse the selected original, never re-download it for line enrichment.
    // The caller must pass an already authorized, scoped original.
    if (localXml) {
      if (shouldStop()) throw new Error(STOPPED);
      if (!(localXml.xml instanceof Uint8Array) || !localXml.xml.length || xmlState === 'not_applicable')
        throw new Error('XML cục bộ không hợp lệ.');
      const parsed = invoiceFromXml(decodeXmlBytes(localXml.xml));
      if (!window.AutoTaxManualXml?.matches(localScope,row,parsed.head))
        throw new Error('XML cục bộ không khớp định danh hóa đơn.');
      xmlFallback = {...localXml,...parsed,xml:localXml.xml};
      taxPdf = localXml.taxPdf || null;
      xmlState = localXml.diagnostics?.xml || 'local_empty_lines';
      if (metadataOnly || parsed.lines.length) return xmlFallback;
    }
    if (xmlState !== 'not_applicable' && !localXml) {
      try {
        const response = await get(URL_XML(ep, row), action('Xuất xml', row), {
          shouldStop, timeout: FORMS[row.form].timeout, retries: FORMS[row.form].retries, onWait, onXmlTrace:trace,
        });
        const contentType=String(response.headers.get('content-type')||'').toLowerCase();
        const type=/zip/.test(contentType)?'zip':/xml/.test(contentType)?'xml':/pdf/.test(contentType)?'pdf':/json/.test(contentType)?'json':/html/.test(contentType)?'html':'other';
        trace('tax_response',{status:response.status,type});
        const buf = await readTaxArchive(response);
        trace('tax_archive',{bytes:buf.length,type:isPdf(buf)?'pdf':buf[0]===0x50&&buf[1]===0x4b?'zip':'other'});
        if (shouldStop()) throw new Error(STOPPED);
        // Portal deployments may deliver signed source XML directly instead
        // of ZIP. Inspect bytes, never re-encode original bytes for export.
        if (isPdf(buf)) {
          taxPdf = buf.length <= MAX_TAX_PDF_BYTES ? buf : null;
          xmlState = taxPdf ? 'pdf_only' : 'oversized_pdf';
        } else if (buf[0] !== 0x50 || buf[1] !== 0x4b) {
          const rawXml=decodeXmlBytes(buf).replace(/^\uFEFF/,'').trim();
          if(!/^<(?:\?xml\b|(?:[\w-]+:)?(?:HDon|BLai)\b)/i.test(rawXml))
            throw new Error('Cổng không trả ZIP hoặc XML hóa đơn hợp lệ');
          const parsed={source:'xml',xml:buf,files:{'invoice.xml':buf},...invoiceFromXml(rawXml)};
          if(!xmlMatchesRow(parsed.head,row)){trace('tax_xml_mismatch');throw new Error('XML không khớp hóa đơn đang chọn');}
          trace('tax_xml_match');
          xmlFallback = parsed;
        } else {
          const files = await Zip.readZip(buf, { maxEntries: 150, maxTotalBytes: 48 * 1024 * 1024 });
          trace('tax_zip',{entries:Object.keys(files).length});
          const xmlNames = Object.keys(files).filter((name) => /\.xml$/i.test(name));
          const preferred = xmlNames.find((name) => /(?:^|\/)(?:invoice|hoadon|hddt|h_don)[^/]*\.xml$/i.test(name));
          const candidates = preferred ? [preferred, ...xmlNames.filter((name) => name !== preferred)] : xmlNames;
          let otherInvoice = false;
          const hasPdf = Object.keys(files).some((name) => /\.pdf$/i.test(name));
          for (const name of candidates.slice(0, 24)) {
            try {
              // Keep signed XML bytes intact for export. Decode a copy for metadata.
              const parsed = { source: 'xml', xml: files[name], files,
                ...invoiceFromXml(decodeXmlBytes(files[name])) };
              if (!xmlMatchesRow(parsed.head, row)) {
                trace('tax_xml_mismatch');
                otherInvoice ||= Boolean(parsed.head.shdon);
                continue;
              }
              trace('tax_xml_match');
              if (!xmlFallback || (!xmlFallback.lines.length && parsed.lines.length)) xmlFallback = parsed;
              if (!hasPdf && (metadataOnly || xmlFallback.lines.length)) break;
            } catch { trace('tax_parse_error'); /* A separate XML file may only contain export metadata. */ }
          }
          if (hasPdf && (xmlFallback || !otherInvoice)) {
            taxPdf = sourcePdfFromInvoiceFiles(files, row, { matchedXml: Boolean(xmlFallback) && !otherInvoice && candidates.length <= 24 });
          }
          if (!xmlFallback) xmlState = taxPdf ? 'pdf_only' : 'no_matching_invoice_xml';
        }
        if (xmlFallback) {
          xmlFallback.taxPdf = taxPdf;
          xmlState = xmlFallback.lines.length ? 'lines' : metadataOnly ? 'metadata_only' : 'empty_lines';
          if (metadataOnly || xmlFallback.lines.length)
            return { ...xmlFallback, diagnostics: { xml: xmlState, detail: 'not_requested' } };
        }
        if (metadataOnly && taxPdf)
          return { ...pdfFallback(), diagnostics: { xml: xmlState, detail: 'not_requested' } };
      } catch (e) {
        trace('tax_request_error',{status:e.status});
        if (shouldStop() || e.status === 401 || e.status === 429) throw e;
        xmlState=e.status?('HTTP_'+Number(e.status)):'xml_transport_or_parse_error';
        // không có hồ sơ gốc / lỗi khác sau khi đã thử lại → thử API chi tiết
      }
      // The next GET is already rate-limited; no duplicate idle delay.
    }
    let det;
    try{
      det=await json(await get(URL_DETAIL(ep,row),action('Xem hóa đơn',row),
        {shouldStop,timeout:FORMS[row.form].timeout,retries:FORMS[row.form].retries,onWait}));
      if (shouldStop()) throw new Error(STOPPED);
      if (localXml && !window.AutoTaxManualXml?.matches(localScope,row,headFromDetail(det||{}))) throw new Error('Chi tiết Thuế không khớp định danh hóa đơn.');
    }catch(error){
      if ((xmlFallback || taxPdf) && !shouldStop() && error.status !== 401)
        return { ...(xmlFallback || pdfFallback()), diagnostics: { ...localXml?.diagnostics, xml: xmlState,
          detail: error.status ? 'HTTP_' + Number(error.status) : 'transport_error' } };
      error.xmlState=xmlState;
      throw error;
    }
    const lines=linesFromDetail(det);
    if(!lines.length&&xmlFallback)
      return {...xmlFallback,diagnostics:{...localXml?.diagnostics,xml:xmlState,detail:'empty_lines'}};
    // Preserve original signed XML if its detail needed JSON fallback.
    return {source:'detail',json:det,lines,fees:localXml?xmlFallback.fees||[]:[],
      diagnostics:{...localXml?.diagnostics,xml:xmlState,detail:lines.length?'lines':'empty_lines'},
      head:mergeInvoiceHeads(headFromDetail(det||{}),xmlFallback?.head),
      taxPdf,
      ...(xmlFallback?{xml:xmlFallback.xml,files:xmlFallback.files,
        xmlFields:xmlFallback.xmlFields}:{})};
  }

  // QA13 detail reader: check both sessions, then prefer the verified local original.
  // Web's existing caller owns persistence and Cloud revision fences.
  async function fetchInvoice(row, shouldStop = () => false, onWait, options = {}) {
    const platform=window.AutoTaxQA13Platform;
    const {scope=platform?.scope(), metadataOnly=false, requireXml=false, requireHtml=false,
      cacheOnly=false, cachePolicy='network-only', onSource, onXmlTrace, localXml:providedLocal=null, localScope=scope}=options;
    const cache=window.AutoTaxInvoiceCache;
    const owner=String(scope?.mst||'').replace(/-/g,'');
    const taxToken=token();
    const stop=()=>shouldStop()||token()!==taxToken||!platform?.current(scope);
    const check=async()=>{
      if(stop())throw Error(STOPPED);
      const session=await platform.session();
      const info=tokenInfo();
      if(!scope?.userId||session?.user?.id!==scope.userId||!session?.access_token||
         !taxToken||token()!==taxToken||!info||!Number.isFinite(info.exp)||info.exp<=Date.now()||
         String(info.mst||'').replace(/-/g,'')!==owner)
        throw new HttpError('Phiên AutoTax/MST đã thay đổi hoặc hết hạn. Hãy quét lại.',401);
      if(stop())throw Error(STOPPED);
    };
    await check();
    let localXml=providedLocal;
    if((cachePolicy==='local-first'||cacheOnly)&&!providedLocal){
      const lookup=await cache?.lookupXml?.(scope,row);
      await check();
      if(lookup?.state==='ambiguous')throw Object.assign(Error('Có nhiều bản XML cục bộ cho cùng hóa đơn.'),{xmlState:'local_ambiguous'});
      const cached=lookup?.state==='found'?lookup.detail:await cache?.get?.(scope,row);
      await check();
      const signed=cached?.xml instanceof Uint8Array&&cached.xml.length>0;
      const sufficient=cached&&!cached.error&&cached.head&&
        (!signed||window.AutoTaxManualXml?.matches(scope,row,cached.head))&&
        (!requireXml||Number(row.ttxly)===6||signed)&&
        (!requireHtml||Object.keys(cached.files||{}).some(n=>/\.html?$/i.test(n)))&&
        (metadataOnly||cached.lines?.length>0);
      if(sufficient){onSource?.('local');return cached;}
      if(cacheOnly)return null;
      if(signed&&!requireHtml&&window.AutoTaxManualXml?.matches(scope,row,cached.head))localXml=cached;
    }
    if(cacheOnly)return null;
    const started=Date.now();
    try{
      const result=await fetchInvoiceRemote(row,stop,onWait,{metadataOnly,localXml,localScope,onXmlTrace});
      await check();
      return result;
    }finally{onSource?.('tax',Date.now()-started);}
  }

  // Hóa đơn gốc có thể thuộc hình thức khác với HĐ thay thế/điều chỉnh.
  // Thử endpoint của hình thức hiện tại trước, nếu không tìm thấy mới thử endpoint còn lại; khóa MST + mẫu + ký hiệu + số giữ nguyên.
  async function fetchOriginal(row, shouldStop, onWait) {
    const forms = [row.form, ...Object.keys(FORMS).filter((form) => form !== row.form)];
    let lastError;
    for (const form of forms) {
      if (shouldStop()) throw new Error(STOPPED);
      try {
        return await fetchInvoice({ ...row.gocRef, kind: row.kind, form, ttxly: null }, shouldStop, onWait);
      } catch (e) {
        if (shouldStop() || e.status === 401) throw e;
        // Chỉ đổi endpoint khi cổng xác nhận không có hóa đơn ở nguồn hiện tại; lỗi mạng/429/5xx không được nhân đôi request.
        if (!(e.status === 404 || /không tồn tại|không tìm thấy|chưa có thông tin|not found/i.test(e.message || ''))) throw e;
        lastError = e;
      }
    }
    throw lastError || new Error('Không tìm thấy hóa đơn gốc ở các hình thức tra cứu');
  }

  // Tra cứu hóa đơn gốc (PDF của nhà cung cấp) để người dùng tự tải: { name, link, code } – cột Excel (khi chọn PDF) và chân trang PDF
  function originalLookup(row, head) {
    const mst = head?.msttcgp || row.msttcgp || '', p = PROVIDERS[mst] || {};
    const link=head?.lookup?.link||row.lookup?.link||p.url||'';
    const code=head?.lookup?.code||row.lookup?.code||lookupCodeInUrl(link)||'';
    return { name: p.name || (mst ? `MST ${mst}` : ''), link, code,
      secretCode: head?.lookup?.secretCode || row.lookup?.secretCode || '' };
  }

  // ---- Đối chiếu MST với DS công khai sử dụng hóa đơn không hợp pháp ----
  // CQT cập nhật danh sách thưa → cache trên máy (chrome.storage.local: chỉ MST + bản ghi công khai của cổng, không có hóa đơn
  // của người dùng). Mỗi lần chạy (quá BHP_FRESH kể từ lần kiểm trước): 1 request lấy bản ghi mới cập nhật nhất + tổng số làm
  // "chữ ký" của danh sách; khác lần trước → bỏ cache. MST chưa có trong cache tra gộp BHP_BATCH MST / request.
  // MST có trong danh sách → tải thêm DS hóa đơn không hợp pháp của MST đó (để biết đúng hóa đơn nào bị nêu tên).
  let publicBhpCache = null;
  const BHP_KEY = 'bhp', BHP_BATCH = 40, BHP_FRESH = 24 * 3600e3, BHP_MAX = 5000;
  const bhpGet = async (url, act, shouldStop) => json(await get(url, act, { shouldStop, auth: false, endPoint: BHP_END_POINT }));
  async function illegalCheck(msts, { shouldStop = () => false, onStatus = () => {} } = {}) {
    msts = [...new Set(msts)].filter((m) => MST_RE.test(m));
    const store = publicBhpCache || { sig: '', checkedAt: 0, msts: {} };
    try {
      if (Date.now() - store.checkedAt > BHP_FRESH) {
        onStatus('Kiểm tra danh sách công khai hóa đơn không hợp pháp có cập nhật mới…');
        const j = await bhpGet(URL_BHP('', null, 1), 'Tìm kiếm', shouldStop);
        const top = j.datas?.[0] || {};
        const sig = `${j.total || 0}|${top.ncnhat || ''}|${top.id || ''}`;
        if (sig !== store.sig) store.msts = {};
        Object.assign(store, { sig, checkedAt: Date.now() });
        await sleep(DELAY);
      }
      const todo = msts.filter((m) => !store.msts[m]);
      for (let i = 0; i < todo.length && !shouldStop(); i += BHP_BATCH) {
        const part = todo.slice(i, i + BHP_BATCH), found = Object.fromEntries(part.map((m) => [m, []]));
        onStatus(`Đối chiếu danh sách công khai hóa đơn không hợp pháp: ${Math.min(i + BHP_BATCH, todo.length)}/${todo.length} MST`);
        let state = null, read = 0, total = 0;
        do {
          const j = await bhpGet(URL_BHP(`mst=in=(${part.join(',')})`, state, PAGE_SIZE), 'Tìm kiếm', shouldStop);
          for (const d of j.datas || []) {
            (found[d.mst] ||= []).push({ id: d.id, loai: Number(d.loai), ten: d.nbten || '', ldo: d.ldo || '', nckhai: d.nckhai || '', cqt: d.cqt || '' });
          }
          read += (j.datas || []).length; total = j.total || 0; state = j.state;
          await sleep(DELAY);
        } while (state && read < total && !shouldStop());
        if (read < total) break; // dừng giữa chừng → không ghi kết quả thiếu vào cache
        for (const [m, recs] of Object.entries(found)) store.msts[m] = { recs };
      }
      // Hóa đơn bị nêu tên của các MST có trong danh sách (HĐ điện tử + máy tính tiền); lỗi → để lần sau tải lại
      for (const m of msts) {
        const e = store.msts[m];
        if (!e?.recs.length || e.invs || shouldStop()) continue;
        onStatus(`Tải danh sách hóa đơn không hợp pháp của MST ${m}`);
        const invs = [];
        try {
          for (const r of e.recs) for (const ep of ['invoice', 'mtt-invoice']) {
            const list = await bhpGet(URL_BHP_INV(ep, { ...r, mst: m }), 'Xem chi tiết', shouldStop);
            for (const x of Array.isArray(list) ? list : []) invs.push({ khmshdon: x.khmshdon, khhdon: x.khhdon, shdon: x.shdon });
            await sleep(DELAY);
          }
          e.invs = invs;
        } catch (err) {
          if (err.status === 401 || shouldStop()) throw err;
        }
      }
    } finally {
      const keys = Object.keys(store.msts);
      for (const k of keys.slice(0, Math.max(0, keys.length - BHP_MAX))) delete store.msts[k];
      publicBhpCache = store;
    }
    // { mst: { recs: [...], invs?: [...] } } – MST chưa tra được (dừng giữa chừng) không có trong kết quả
    return Object.fromEntries(msts.filter((m) => store.msts[m]).map((m) => [m, store.msts[m]]));
  }

  window.HDDT = { KINDS, FORMS, TTHAI, TTXLY, DELAY, originalLookup, getSessionInfo, splitMonths, splitDays, splitFor, search, fetchInvoice, fetchOriginal, decodeXmlBytes, invoiceFromXml, sourcePdfFromInvoiceFiles, illegalCheck, sleep, ensureCaptchaSolver };
})();
