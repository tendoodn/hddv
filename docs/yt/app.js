(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const input = $("media-url"), form = $("link-form"), analyze = $("analyze-btn");
  const notice = $("notice"), result = $("result"), progress = $("progress-panel");
  const serverNote = $("server-note"), download = $("download-btn"), rights = $("rights-checkbox");
  const tabs = { mp3: $("mp3-tab"), mp4: $("mp4-tab") };
  const BASE = String(window.AUTOMEDIA_API_BASE || "").trim().replace(/\/+$/, "");
  let configured = false;
  const AUDIO = [128, 192, 320];
  const ALLOWED = new Set(["youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com",
    "youtu.be", "www.youtu.be", "zingmp3.vn", "www.zingmp3.vn", "mp3.zing.vn", "m.zingmp3.vn"]);
  let current = null, format = "mp3", busy = false, processingJob = false, jobId = null, pollTimer = null;
  const retry = $("retry-health");
  async function checkService() {
    retry.hidden = true;
    serverNote.hidden = false;
    serverNote.textContent = "Đang kết nối dịch vụ xử lý MP3/MP4…";
    serverNote.classList.remove("connected");
    configured = false;
    try {
      const health = await request("/api/health");
      if (health?.status !== "ok" || health?.service !== "AutoMedia") throw Error("Phản hồi không phải dịch vụ AutoMedia.");
      configured = true;
      serverNote.textContent = "✓ Sẵn sàng. Anh dán liên kết để phân tích và tải xuống.";
      serverNote.classList.add("connected");
    } catch (error) {
      serverNote.textContent = "Dịch vụ tải hiện chưa sẵn sàng: " + error.message + " Hãy thử lại sau.";
      retry.hidden = false;
    }
  }
  retry.addEventListener("click", checkService);
  checkService();
  function validate(value) {
    let url;
    try { url = new URL(value.trim()); } catch { throw Error("Anh vui lòng dán một đường dẫn hợp lệ."); }
    if (url.protocol !== "https:" || url.username || url.password || url.port || !ALLOWED.has(url.hostname.toLowerCase())) {
      throw Error("Chỉ hỗ trợ liên kết HTTPS YouTube và Zing MP3.");
    }
    if (url.toString().length > 2048) throw Error("Đường dẫn quá dài.");
    return url.toString();
  }
  function say(message, error = false) {
    notice.textContent = message;
    notice.hidden = !message;
    notice.classList.toggle("error", Boolean(error));
  }
  function setBusy(value) {
    busy = value;
    analyze.disabled = value || processingJob;
    analyze.textContent = value ? "Đang phân tích…" : "✧ Phân tích liên kết →";
    download.disabled = value || processingJob || !current || !rights.checked;
  }
  async function request(path, body) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), path === "/api/health" ? 105000 : path === "/api/info" ? 90000 : 35000);
    try {
      const r = await fetch(BASE + path, {
        method: body === undefined ? "GET" : "POST",
        headers: body === undefined ? {} : { "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
        credentials: "omit", cache: "no-store", signal: ctl.signal
      });
      let data;
      try { data = await r.json(); } catch { throw Error("Máy chủ trả về dữ liệu không hợp lệ."); }
      if (!r.ok) throw Error(typeof data.detail === "string" ? data.detail : "Máy chủ từ chối yêu cầu (" + r.status + ").");
      return data;
    } catch (e) {
      if (e.name === "AbortError") throw Error("Kết nối quá thời gian. Anh thử lại sau.");
      if (e instanceof TypeError) throw Error("Không kết nối được máy chủ xử lý. Kiểm tra trạng thái API hoặc CORS.");
      throw e;
    } finally { clearTimeout(timer); }
  }
  function secondsToTime(value) {
    const n = Math.max(0, Math.floor(Number(value) || 0));
    const h = Math.floor(n / 3600), m = Math.floor(n % 3600 / 60), s = n % 60;
    return (h ? h + ":" + String(m).padStart(2, "0") : String(m)) + ":" + String(s).padStart(2, "0");
  }
  function setTab(next) {
    if (!current) return;
    if (next === "mp4" && !(current.video_options || []).length) return;
    format = next;
    for (const name of ["mp3", "mp4"]) {
      tabs[name].setAttribute("aria-selected", String(name === next));
      tabs[name].tabIndex = name === next ? 0 : -1;
    }
    const list = $("quality-list");
    list.replaceChildren();
    const qualities = next === "mp3" ? AUDIO : current.video_options;
    qualities.forEach((q, index) => {
      const label = document.createElement("label"), radio = document.createElement("input");
      radio.type = "radio"; radio.name = "quality"; radio.value = String(q);
      radio.checked = next === "mp3" ? q === 192 : index === 0;
      label.className = "quality-choice"; label.append(radio, document.createTextNode(String(q) + (next === "mp3" ? " kbps" : "p")));
      list.append(label);
    });
    $("quality-hint").textContent = next === "mp3"
      ? "Đây là bitrate mã hóa tệp MP3 đầu ra. Chọn 320 kbps không thể nâng chất lượng nếu nguồn phát có bitrate thấp."
      : "Chỉ hiển thị mức phân giải có trong luồng nguồn. Hệ thống ghép âm thanh và video thành MP4 bằng FFmpeg.";
    download.textContent = next === "mp3" ? "⬇ Tải âm thanh MP3" : "⬇ Tải video MP4";
  }
  function render(info) {
    current = info;
    $("result-title").textContent = String(info.title || "Không có tiêu đề");
    $("byline").textContent = String(info.creator || "Không rõ tác giả / kênh");
    $("length").textContent = info.duration ? "◷ " + secondsToTime(info.duration) : "Thời lượng chưa xác định";
    $("source-label").textContent = info.provider || "Nguồn phát";
    const thumb = $("thumbnail");
    if (info.thumbnail && /^https:\/\//i.test(info.thumbnail)) { thumb.src = info.thumbnail; thumb.hidden = false; }
    else { thumb.removeAttribute("src"); thumb.hidden = true; }
    const videoAvailable = (info.video_options || []).length > 0;
    tabs.mp4.disabled = !videoAvailable;
    tabs.mp4.title = videoAvailable ? "" : "Nội dung này không có luồng video";
    rights.checked = false;
    result.hidden = false; progress.hidden = true;
    $("file-link").hidden = true;
    setTab("mp3");
    download.disabled = true;
    result.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }
  form.addEventListener("submit", async e => {
    e.preventDefault();
    if (busy) return;
    clearTimeout(pollTimer); jobId = null; current = null;
    result.hidden = true; progress.hidden = true;
    let url;
    try { url = validate(input.value); } catch (err) { say(err.message, true); return; }
    if (!configured) { say("Dịch vụ xử lý chưa sẵn sàng. Anh bấm Thử kết nối lại rồi thử tiếp nhé.", true); retry.hidden = false; return; }
    say("Đang lấy thông tin và các mức chất lượng từ nguồn phát…");
    setBusy(true);
    try { const info = await request("/api/info", { url }); render({ ...info, url }); say(""); }
    catch (err) { say(err.message, true); }
    finally { setBusy(false); }
  });
  $("paste-btn").addEventListener("click", async () => {
    try {
      const clip = await navigator.clipboard.readText();
      input.value = clip.trim();
      input.focus(); say("");
    } catch { input.focus(); say("Trình duyệt chưa cấp quyền đọc clipboard. Anh có thể nhấn giữ và chọn Dán."); }
  });
  tabs.mp3.addEventListener("click", () => setTab("mp3"));
  tabs.mp4.addEventListener("click", () => setTab("mp4"));
  rights.addEventListener("change", () => { download.disabled = busy || !current || !rights.checked; });
  function showProgress(status, pct, text) {
    progress.hidden = false;
    $("progress-title").textContent = status;
    const percent = Math.max(0, Math.min(100, Number(pct) || 0));
    $("progress-number").textContent = Math.round(percent) + "%";
    $("progress-fill").style.width = percent + "%";
    progress.querySelector(".progress-bar").setAttribute("aria-valuenow", String(Math.round(percent)));
    $("progress-text").textContent = text || "";
  }
  async function poll() {
    if (!jobId) return;
    try {
      const j = await request("/api/jobs/" + encodeURIComponent(jobId));
      if (j.status === "ready") {
        processingJob = false; setBusy(false);
        showProgress("Tệp đã sẵn sàng", 100, "Tệp sẽ được lưu về thiết bị khi anh bấm nút tải.");
        const link = $("file-link");
        link.href = BASE + "/api/jobs/" + encodeURIComponent(jobId) + "/file";
        link.hidden = false; link.focus();
        download.disabled = !rights.checked; return;
      }
      if (j.status === "error") throw Error(j.message || "Không thể xử lý liên kết này.");
      const titles = { queued: "Đang xếp hàng…", downloading: "Đang tải dữ liệu…", processing: "Đang chuyển đổi định dạng…", running: "Đang xử lý…" };
      showProgress(titles[j.status] || "Đang xử lý…", j.percent, j.message || "Thời gian tùy thuộc dung lượng tệp và máy chủ.");
      pollTimer = setTimeout(poll, 1600);
    } catch (err) { processingJob = false; setBusy(false); showProgress("Tải không thành công", 0, err.message); say(err.message, true); }
  }
  download.addEventListener("click", async () => {
    if (!current || busy || processingJob || !rights.checked) return;
    const picked = document.querySelector('input[name="quality"]:checked');
    if (!picked) { say("Anh chọn chất lượng cần tải trước nhé.", true); return; }
    processingJob = true; setBusy(true);
    $("file-link").hidden = true;
    showProgress("Đang tạo tác vụ…", 0, "Máy chủ sẽ kiểm tra nguồn rồi chuẩn bị tệp.");
    try {
      const response = await request("/api/jobs", { url: current.url, kind: format, quality: Number(picked.value) });
      jobId = response.id;
      say("");
      await poll();
    } catch (err) { processingJob = false; showProgress("Không thể bắt đầu", 0, err.message); say(err.message, true); }
    finally { setBusy(false); }
  });
})();
