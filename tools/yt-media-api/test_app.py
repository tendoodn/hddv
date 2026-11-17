"""Pure unit tests: no network requests or actual downloads."""
import unittest
from unittest.mock import patch

from fastapi import HTTPException

import app as media


class SourceValidationTests(unittest.TestCase):
    def test_valid_urls(self):
        allowed = [
            "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
            "https://youtu.be/dQw4w9WgXcQ",
            "https://www.youtube.com/shorts/dQw4w9WgXcQ",
            "https://zingmp3.vn/bai-hat/test/ABCD.html",
        ]
        for url in allowed:
            with self.subTest(url=url):
                self.assertEqual(media.validate_link(url), url)

    def test_reject_host_and_internal_address(self):
        bad = [
            "http://youtube.com/watch?v=dQw4w9WgXcQ",
            "https://youtube.com.evil.example/watch?v=dQw4w9WgXcQ",
            "https://127.0.0.1/internal",
            "https://localhost/private",
            "https://evil.example@127.0.0.1/private",
            "https://www.youtube.com:8443/watch?v=dQw4w9WgXcQ",
            "https://www.youtube.com/playlist?list=test",
            "https://zingmp3.vn/album/unknown",
        ]
        for url in bad:
            with self.subTest(url=url):
                with self.assertRaises(HTTPException):
                    media.validate_link(url)

    def test_sanitized_output_name(self):
        self.assertEqual(media.safe_name('a/b:c*? | test'), "abc  test")


class MetadataTests(unittest.TestCase):
    def mocked(self, result):
        class FakeYDL:
            def __init__(self, options):
                self.options = options

            def __enter__(self):
                return self

            def __exit__(self, *args):
                return False

            def extract_info(self, url, download=False):
                return result
        return patch.object(media.yt_dlp, "YoutubeDL", FakeYDL)

    def test_retry_player_response_uses_android_client_once(self):
        entry = {
            "title": "YouTube public test", "duration": 60,
            "formats": [
                {"height": 360, "vcodec": "avc1", "acodec": "none"},
                {"ext": "m4a", "vcodec": "none", "acodec": "mp4a"},
            ],
        }
        calls = []
        class RetryYDL:
            def __init__(self, options):
                self.options = options
                calls.append(options)
            def __enter__(self): return self
            def __exit__(self, *args): return False
            def extract_info(self, url, download=False):
                if "extractor_args" not in self.options:
                    raise RuntimeError("Failed to extract any player response")
                return entry
        with patch.object(media.yt_dlp, "YoutubeDL", RetryYDL):
            result = media.inspect("https://youtu.be/dQw4w9WgXcQ")
        self.assertEqual(result["extractor_client"], "android")
        self.assertEqual(len(calls), 2)
        self.assertEqual(calls[1]["extractor_args"]["youtube"]["player_client"], ["android"])

    def test_non_player_error_does_not_retry(self):
        calls = []
        class DeniedYDL:
            def __init__(self, options): calls.append(options)
            def __enter__(self): return self
            def __exit__(self, *args): return False
            def extract_info(self, url, download=False): raise RuntimeError("HTTP Error 403")
        with patch.object(media.yt_dlp, "YoutubeDL", DeniedYDL):
            with self.assertRaisesRegex(RuntimeError, "403"):
                media.inspect("https://youtu.be/dQw4w9WgXcQ")
        self.assertEqual(len(calls), 1)

    def test_player_response_failure_message_explains_root_issue(self):
        message = media.friendly_error(RuntimeError("Failed to extract any player response"))
        self.assertIn("YouTube", message)
        self.assertIn("yt-dlp", message)

    def test_youtube_has_mp3_and_mp4(self):
        entry = {
            "title": "Demo", "duration": 100, "thumbnail": "https://example.org/thumb.jpg",
            "formats": [
                {"height": 1080, "vcodec": "avc1.4", "acodec": "none"},
                {"height": 720, "vcodec": "avc1.4", "acodec": "none"},
                {"vcodec": "none", "acodec": "mp4a.40", "ext": "m4a"},
            ],
        }
        with self.mocked(entry):
            result = media.inspect("https://youtu.be/dQw4w9WgXcQ")
        self.assertEqual(result["video_options"], [1080, 720])
        self.assertEqual(result["audio_options"], [128, 192, 320])

    def test_audio_only_zing(self):
        entry = {"title": "Nhac", "duration": 250, "formats": [
            {"vcodec": "none", "acodec": "mp3", "ext": "mp3"}
        ]}
        with self.mocked(entry):
            result = media.inspect("https://zingmp3.vn/bai-hat/demo/ABC.html")
        self.assertEqual(result["provider"], "Zing MP3")
        self.assertEqual(result["video_options"], [])

    def test_reject_live_and_playlist(self):
        for entry in ({"is_live": True, "formats": [{"acodec": "mp3"}]}, {"_type": "playlist"}):
            with self.mocked(entry):
                with self.assertRaises(ValueError):
                    media.inspect("https://youtu.be/dQw4w9WgXcQ")


if __name__ == "__main__":
    unittest.main()
