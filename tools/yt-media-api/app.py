"""AutoMedia standalone API: allowed single YouTube/Zing links -> MP3/MP4 files.

Run behind HTTPS and a reverse proxy with rate limiting. Intended for material
the user owns or has explicit permission to download. No DRM/cookie bypass.
"""
from __future__ import annotations

from collections import defaultdict, deque
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from pathlib import Path
from threading import RLock
from time import time
from typing import Literal
from urllib.parse import parse_qs, urlsplit
import asyncio
import logging
import os
from importlib.metadata import PackageNotFoundError, version as package_version
import re
import secrets
import shutil
import tempfile

import yt_dlp
from fastapi import FastAPI, HTTPException, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

LOG = logging.getLogger("automedia")
MAX_DURATION = int(os.getenv("MAX_DURATION_SECONDS", "7200"))
MAX_BYTES = int(os.getenv("MAX_FILE_MB", "500")) * 1024 * 1024
MAX_WORKERS = max(1, min(2, int(os.getenv("MAX_WORKERS", "2"))))
FILE_TTL = int(os.getenv("FILE_TTL_SECONDS", "1800"))
ROOT = Path(os.getenv("MEDIA_TEMP_DIR", "/tmp/automedia-jobs")).resolve()
ROOT.mkdir(parents=True, exist_ok=True)
ORIGINS = [s.strip().rstrip("/") for s in os.getenv(
    "ALLOWED_ORIGINS",
    "https://tracuuhoadon.top,https://tracuuhoadon.pages.dev,http://localhost:8000,http://127.0.0.1:8000"
).split(",") if s.strip()]
HOSTS = {
    "youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com",
    "youtu.be", "www.youtu.be",
    "zingmp3.vn", "www.zingmp3.vn", "m.zingmp3.vn", "mp3.zing.vn",
}
AUDIO = {128, 192, 320}
VIDEO = {144, 240, 360, 480, 720, 1080, 1440, 2160}

def installed_ejs_version() -> str | None:
    try:
        return package_version("yt-dlp-ejs")
    except PackageNotFoundError:
        return None

EXTRACTOR_VERSION = yt_dlp.version.__version__
EJS_VERSION = installed_ejs_version()
NODE_AVAILABLE = bool(shutil.which("node"))
FFMPEG_AVAILABLE = bool(shutil.which("ffmpeg"))

app = FastAPI(title="AutoMedia API", version="1.0.0", docs_url=None, redoc_url=None)
app.add_middleware(
    CORSMiddleware, allow_origins=ORIGINS, allow_credentials=False,
    allow_methods=["GET", "POST"], allow_headers=["Content-Type"],
)
executor = ThreadPoolExecutor(max_workers=MAX_WORKERS, thread_name_prefix="media")
guard = RLock()
info_slots = asyncio.Semaphore(2)
requests_by_client: dict[str, deque[float]] = defaultdict(deque)


@dataclass
class Job:
    id: str
    kind: str
    quality: int
    workdir: Path
    url: str
    status: str = "queued"
    percent: float = 0
    message: str = "Đang xếp hàng xử lý"
    created: float = field(default_factory=time)
    finished: float | None = None
    output: Path | None = None
    name: str = ""


jobs: dict[str, Job] = {}


class LinkInput(BaseModel):
    url: str = Field(min_length=12, max_length=2048)


class DownloadInput(LinkInput):
    kind: Literal["mp3", "mp4"]
    quality: int


def validate_link(raw: str) -> str:
    """Reject local/unknown hosts, credentials, ports and playlists."""
    if not isinstance(raw, str) or len(raw) > 2048:
        raise HTTPException(422, "Đường dẫn quá dài hoặc không hợp lệ.")
    try:
        p = urlsplit(raw.strip())
        host = (p.hostname or "").lower()
        port = p.port
    except ValueError:
        raise HTTPException(422, "Đường dẫn không hợp lệ.") from None
    if p.scheme != "https" or p.username or p.password or port is not None or host not in HOSTS:
        raise HTTPException(422, "Chỉ chấp nhận liên kết HTTPS thuộc YouTube hoặc Zing MP3.")
    path = p.path or "/"
    if host.endswith("youtu.be"):
        if not re.fullmatch(r"/[A-Za-z0-9_-]{11}/?", path):
            raise HTTPException(422, "Liên kết YouTube rút gọn phải trỏ đến một video.")
    elif "youtube.com" in host:
        allowed = path == "/watch" and bool(parse_qs(p.query).get("v")) or bool(
            re.match(r"^/(shorts|live|embed)/[A-Za-z0-9_-]{11}/?$", path)
        )
        if not allowed:
            raise HTTPException(422, "Chỉ hỗ trợ video/Shorts YouTube đơn lẻ, không hỗ trợ danh sách phát.")
    elif not path.startswith(("/bai-hat/", "/video-clip/", "/podcast/", "/episode/")):
        raise HTTPException(422, "Chỉ hỗ trợ bài hát/video/podcast riêng lẻ trên Zing MP3.")
    return raw.strip()


def provider(url: str) -> str:
    return "Zing MP3" if "zing" in (urlsplit(url).hostname or "") else "YouTube"


def ydl_options() -> dict:
    return {
        "quiet": True, "no_warnings": True, "noplaylist": True,
        "js_runtimes": {"node": {}},
        "skip_download": True, "socket_timeout": 15,
        "retries": 2, "extractor_retries": 2, "fragment_retries": 2,
        "ignoreerrors": False, "max_filesize": MAX_BYTES,
        "cachedir": False, "nocheckcertificate": False,
    }


def friendly_error(exc: BaseException) -> str:
    msg = str(exc).lower()
    if "failed to extract any player response" in msg:
        return ("YouTube không trả dữ liệu trình phát cho máy chủ. Đã thử nguồn dự phòng; "
                "vui lòng cập nhật yt-dlp hoặc kiểm tra giới hạn từ YouTube/địa chỉ IP máy chủ.")
    if "http error 403" in msg or "403 forbidden" in msg:
        return "YouTube từ chối yêu cầu tải (HTTP 403). Nguồn có thể giới hạn máy chủ hoặc quyền tải."
    if "private" in msg or "members-only" in msg or "login" in msg or "sign in" in msg:
        return "Nội dung cần đăng nhập hoặc bị giới hạn quyền truy cập."
    if "copyright" in msg or "drm" in msg or "premium" in msg or "vip" in msg:
        return "Nội dung có hạn chế bản quyền/gói dịch vụ, không hỗ trợ tải."
    if "not available" in msg or "unavailable" in msg or "404" in msg:
        return "Không tìm thấy nội dung hoặc nguồn phát không khả dụng."
    if "file is larger" in msg or "maximum" in msg or "max_filesize" in msg:
        return "Tệp vượt giới hạn dung lượng cho phép."
    return "Không thể xử lý nội dung này. Nguồn phát có thể đã thay đổi hoặc không cung cấp luồng tải."


def extract_info(url: str) -> tuple[dict, str]:
    """Try the default YouTube extractor; retry once with a supported public client.

    The fallback is intentionally limited to the exact player-response failure
    observed in Render logs. We never supply credentials/cookies or bypass DRM.
    """
    try:
        with yt_dlp.YoutubeDL(ydl_options()) as ydl:
            return ydl.extract_info(url, download=False), "default"
    except Exception as exc:
        if provider(url) != "YouTube" or "failed to extract any player response" not in str(exc).lower():
            raise
        LOG.warning("YouTube player response unavailable with default client; retrying once with android")
        opts = ydl_options()
        opts["extractor_args"] = {"youtube": {"player_client": ["android"]}}
        with yt_dlp.YoutubeDL(opts) as ydl:
            return ydl.extract_info(url, download=False), "android"


def inspect(url: str) -> dict:
    raw, extractor_client = extract_info(url)
    if not isinstance(raw, dict) or raw.get("_type") in {"playlist", "multi_video"}:
        raise ValueError("Không hỗ trợ danh sách phát. Hãy dùng liên kết một video hoặc bài hát.")
    if raw.get("is_live") or raw.get("live_status") in {"is_live", "is_upcoming"}:
        raise ValueError("Không hỗ trợ livestream hoặc chương trình sắp phát.")
    duration = raw.get("duration")
    if duration and float(duration) > MAX_DURATION:
        raise ValueError("Nội dung quá dài so với giới hạn máy chủ.")
    formats = raw.get("formats") or [raw]
    heights = {
        int(f["height"]) for f in formats
        if isinstance(f, dict) and f.get("height") and f.get("vcodec") != "none"
    }
    quality = sorted(VIDEO.intersection(heights), reverse=True)
    if heights and not quality:
        quality = sorted((h for h in heights if h <= 2160), reverse=True)[:6]
    has_audio = any(
        isinstance(f, dict) and (f.get("acodec") not in ("none", None)
            or f.get("ext") in {"mp3", "m4a", "aac", "ogg", "opus", "wav", "flac"})
        for f in formats
    )
    if not has_audio:
        raise ValueError("Nội dung không có luồng âm thanh khả dụng.")
    return {
        "title": str(raw.get("title") or "Không có tiêu đề")[:250],
        "creator": str(raw.get("uploader") or raw.get("artist") or raw.get("channel") or "")[:160],
        "thumbnail": raw.get("thumbnail") if str(raw.get("thumbnail") or "").startswith("https://") else "",
        "duration": duration if isinstance(duration, (int, float)) else None,
        "provider": provider(url),
        "audio_options": [128, 192, 320],
        "video_options": quality,
        "extractor_client": extractor_client,
    }


def apply_rate_limit(request: Request, *, task: str) -> None:
    # A small local safety net only. In production add edge WAF quotas and auth
    # for public traffic; proxy IPs here are not always end-user IPs.
    # Cloudflare Worker overwrites this header before forwarding. Direct Docker
    # deployments must remain on loopback or behind a trusted reverse proxy.
    # Do not trust caller-supplied IP headers when using a public Tunnel.
    ip = request.client.host if request.client else "unknown"
    key = task + ":" + ip
    now = time()
    quota = 18 if task == "info" else 5
    with guard:
        events = requests_by_client[key]
        while events and now - events[0] > 600:
            events.popleft()
        if len(events) >= quota:
            raise HTTPException(429, "Đã gửi quá nhiều yêu cầu. Vui lòng thử lại sau.")
        events.append(now)


def cleanup() -> None:
    now = time()
    with guard:
        expired = [k for k, v in jobs.items() if v.finished and now - v.finished > FILE_TTL]
        for k in expired:
            item = jobs.pop(k)
            shutil.rmtree(item.workdir, ignore_errors=True)
        for key in list(requests_by_client):
            q = requests_by_client[key]
            while q and now - q[0] > 600:
                q.popleft()
            if not q:
                del requests_by_client[key]


def update_job(item: Job, **values) -> None:
    with guard:
        for key, value in values.items():
            setattr(item, key, value)


def progress_hook(item: Job):
    def cb(data: dict) -> None:
        state = data.get("status")
        if state == "downloading":
            size = data.get("total_bytes") or data.get("total_bytes_estimate")
            pct = round(100.0 * data.get("downloaded_bytes", 0) / size, 1) if size else 0.0
            update_job(item, status="downloading", percent=min(99, pct), message="Đang nhận dữ liệu từ nguồn phát")
        elif state == "finished":
            update_job(item, status="processing", percent=95, message="Đang ghép hoặc chuyển đổi định dạng")
    return cb


def safe_name(text: str) -> str:
    text = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "", str(text))
    return (text.strip(" .") or "media")[:115]


def perform(item: Job) -> None:
    try:
        update_job(item, status="running", message="Đang kiểm tra nội dung")
        meta = inspect(item.url)
        if item.kind == "mp4" and not meta["video_options"]:
            raise ValueError("Nguồn phát này không có video MP4.")
        if item.kind == "mp4" and item.quality not in meta["video_options"]:
            raise ValueError("Chất lượng video này không còn khả dụng.")
        opts = ydl_options()
        if meta.get("extractor_client") == "android":
            opts["extractor_args"] = {"youtube": {"player_client": ["android"]}}
        opts["skip_download"] = False
        opts["outtmpl"] = str(item.workdir / "source.%(ext)s")
        opts["progress_hooks"] = [progress_hook(item)]
        opts["overwrites"] = False
        opts["windowsfilenames"] = True
        opts["noprogress"] = True
        if item.kind == "mp3":
            opts["format"] = "bestaudio/best"
            opts["postprocessors"] = [{
                "key": "FFmpegExtractAudio", "preferredcodec": "mp3",
                "preferredquality": str(item.quality),
            }]
        else:
            h = item.quality
            opts["format"] = "bv[height<=" + str(h) + "]+ba/b[height<=" + str(h) + "]"
            opts["merge_output_format"] = "mp4"
            opts["postprocessors"] = [{"key": "FFmpegVideoConvertor", "preferedformat": "mp4"}]
        with yt_dlp.YoutubeDL(opts) as ydl:
            ydl.download([item.url])
        suffix = "." + item.kind
        files = [p for p in item.workdir.iterdir() if p.is_file() and p.suffix.lower() == suffix]
        if not files:
            raise RuntimeError("Không tạo được tệp đầu ra.")
        output = max(files, key=lambda p: p.stat().st_size)
        if output.stat().st_size > MAX_BYTES:
            raise RuntimeError("Tệp xuất ra vượt giới hạn dung lượng máy chủ.")
        update_job(
            item, status="ready", percent=100, message="Sẵn sàng tải về",
            output=output, name=safe_name(meta["title"]) + suffix, finished=time(),
        )
        for p in item.workdir.iterdir():
            if p != output and p.is_file():
                p.unlink(missing_ok=True)
    except Exception as exc:
        LOG.warning("Download task failed: %s", type(exc).__name__)
        readable = str(exc) if isinstance(exc, ValueError) else friendly_error(exc)
        update_job(item, status="error", message=readable, finished=time())
        shutil.rmtree(item.workdir, ignore_errors=True)
        # Do not log user URLs or potentially sensitive upstream page data.


@app.middleware("http")
async def no_store(request: Request, call_next):
    response = await call_next(request)
    response.headers["Cache-Control"] = "no-store"
    response.headers["X-Content-Type-Options"] = "nosniff"
    return response


@app.get("/api/health")
async def health():
    return {
        "status": "ok", "service": "AutoMedia", "version": "1.0.1",
        "yt_dlp": EXTRACTOR_VERSION, "yt_dlp_ejs": EJS_VERSION,
        "node_available": NODE_AVAILABLE, "ffmpeg_available": FFMPEG_AVAILABLE,
    }


@app.post("/api/info")
async def info(payload: LinkInput, request: Request):
    cleanup()
    url = validate_link(payload.url)
    apply_rate_limit(request, task="info")
    try:
        async with info_slots:
            return await run_in_threadpool(inspect, url)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from None
    except Exception as exc:
        raise HTTPException(422, friendly_error(exc)) from None


@app.post("/api/jobs", status_code=202)
async def create_job(payload: DownloadInput, request: Request):
    cleanup()
    url = validate_link(payload.url)
    if payload.kind == "mp3" and payload.quality not in AUDIO:
        raise HTTPException(422, "Chất lượng MP3 không được hỗ trợ.")
    if payload.kind == "mp4" and not 144 <= payload.quality <= 2160:
        raise HTTPException(422, "Độ phân giải MP4 không được hỗ trợ.")
    apply_rate_limit(request, task="job")
    with guard:
        active = sum(j.status not in {"ready", "error"} for j in jobs.values())
        if active >= MAX_WORKERS:
            raise HTTPException(429, "Máy chủ đang xử lý tối đa tác vụ. Vui lòng thử lại sau.")
        identifier = secrets.token_urlsafe(26)
        folder = Path(tempfile.mkdtemp(prefix="job-", dir=ROOT))
        item = Job(id=identifier, kind=payload.kind, quality=payload.quality, url=url, workdir=folder)
        jobs[identifier] = item
        executor.submit(perform, item)
    return {"id": item.id, "status": item.status}


@app.get("/api/jobs/{job_id}")
async def get_job(job_id: str):
    cleanup()
    with guard:
        job = jobs.get(job_id)
        if not job:
            raise HTTPException(404, "Tác vụ không tồn tại hoặc đã hết hạn.")
        return {
            "id": job.id, "status": job.status,
            "percent": job.percent, "message": job.message,
        }


@app.get("/api/jobs/{job_id}/file")
async def fetch_file(job_id: str):
    cleanup()
    with guard:
        job = jobs.get(job_id)
        if not job or job.status != "ready" or not job.output or not job.output.is_file():
            raise HTTPException(404, "Tệp không còn khả dụng hoặc chưa xử lý xong.")
        path, name = job.output, job.name
    return FileResponse(
        path, filename=name,
        media_type="audio/mpeg" if job.kind == "mp3" else "video/mp4",
        headers={"Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff"},
    )


# Render web service bundles the public web UI at /yt/ with the API at /api/*.
# The standalone Windows/local API intentionally remains API-only.
SITE_DIR = Path(__file__).resolve().parent / "site" / "yt"
if SITE_DIR.is_dir():
    @app.get("/", include_in_schema=False)
    async def homepage():
        return RedirectResponse(url="/yt/", status_code=307)

    app.mount("/yt", StaticFiles(directory=str(SITE_DIR), html=True), name="automedia-ui")
