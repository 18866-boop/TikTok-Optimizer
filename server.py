#!/usr/bin/env python3
import os
import sys
import json
import uuid
import shutil
import threading
import subprocess
from urllib.parse import urlparse, parse_qs
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

APP_DIR = os.path.dirname(os.path.abspath(__file__))
JOBS_DIR = os.path.join(APP_DIR, "jobs")
OUTPUT_DIR = os.path.join(os.path.expanduser("~"), "Downloads")
os.makedirs(JOBS_DIR, exist_ok=True)
os.makedirs(OUTPUT_DIR, exist_ok=True)

# In-memory jobs tracking
jobs = {}

def get_video_info(video_path):
    cmd = [
        "ffprobe",
        "-v", "error",
        "-select_streams", "v:0",
        "-show_entries", "stream=r_frame_rate,width,height,codec_name",
        "-of", "default=noprint_wrappers=1:nokey=1",
        video_path
    ]
    try:
        out = subprocess.check_output(cmd, stderr=subprocess.DEVNULL).decode('utf-8').strip().split('\n')
        codec = out[0] if len(out) > 0 else 'unknown'
        width = int(out[1]) if len(out) > 1 and out[1].isdigit() else 0
        height = int(out[2]) if len(out) > 2 and out[2].isdigit() else 0
        fps_str = out[3] if len(out) > 3 else '60/1'
        if '/' in fps_str:
            num, den = map(int, fps_str.split('/'))
            fps = round(num / den, 2) if den else 60.0
        else:
            fps = float(fps_str)
        return {'codec': codec, 'width': width, 'height': height, 'fps': fps}
    except Exception:
        return {'codec': 'unknown', 'width': 0, 'height': 0, 'fps': 60.0}

def patch_atom(atom_name, data, scale_factor):
    count = 0
    start = 0
    atom_bytes = atom_name.encode("utf-8")

    while True:
        found = data.find(atom_bytes, start)
        if found == -1:
            break

        header_offset = found - 4
        if header_offset < 0:
            start = found + 4
            continue

        box_size = int.from_bytes(data[header_offset : header_offset + 4], "big")
        if box_size < 8:
            start = found + 4
            continue

        version = data[header_offset + 8]

        if version == 0:
            timescale_offset = header_offset + 20
            duration_offset = header_offset + 24
            if duration_offset + 4 > header_offset + box_size:
                start = found + 4
                continue

            old_timescale = int.from_bytes(data[timescale_offset : timescale_offset + 4], "big")
            if old_timescale > 0:
                new_timescale = max(1, int(old_timescale * scale_factor))
                data[timescale_offset : timescale_offset + 4] = new_timescale.to_bytes(4, "big")
                count += 1

        elif version == 1:
            timescale_offset = header_offset + 28
            duration_offset = header_offset + 32
            if duration_offset + 8 > header_offset + box_size:
                start = found + 4
                continue

            old_timescale = int.from_bytes(data[timescale_offset : timescale_offset + 4], "big")
            if old_timescale > 0:
                new_timescale = max(1, int(old_timescale * scale_factor))
                data[timescale_offset : timescale_offset + 4] = new_timescale.to_bytes(4, "big")
                count += 1

        start = found + 4
    return count

def run_job_process(job_id):
    job = jobs.get(job_id)
    if not job:
        return
    job['state'] = 'working'
    raw_path = job['raw_path']
    mode = job['mode']
    orig_name = job.get('name', 'video.mp4')
    base_name, _ = os.path.splitext(orig_name)
    suffix = "_patchedHQ.mp4" if mode == 'hq' else "_patched720p.mp4"
    final_filename = base_name + suffix
    out_path = os.path.join(job['dir'], final_filename)
    dest_download_path = os.path.join(OUTPUT_DIR, final_filename)

    try:
        info = get_video_info(raw_path)
        actual_fps = info['fps'] if info['fps'] > 0 else 60.0
        temp_enc = os.path.join(job['dir'], "temp_enc.mp4")

        if mode == '720':
            cmd = [
                "ffmpeg", "-y", "-i", raw_path,
                "-vf", "scale=-2:1280",
                "-r", "60",
                "-c:v", "libx264", "-preset", "slow", "-crf", "18",
                "-pix_fmt", "yuv420p",
                "-c:a", "aac", "-b:a", "192k",
                "-movflags", "+faststart",
                temp_enc
            ]
            subprocess.run(cmd, check=True)
            source_for_patch = temp_enc
            actual_fps = 60.0
        else:
            # HQ mode
            if info['codec'].lower() in ['h264', 'avc1'] and raw_path.lower().endswith('.mp4'):
                source_for_patch = raw_path
            else:
                cmd = [
                    "ffmpeg", "-y", "-i", raw_path,
                    "-c:v", "libx264", "-preset", "slow", "-crf", "16",
                    "-pix_fmt", "yuv420p",
                    "-c:a", "aac", "-b:a", "256k",
                    "-movflags", "+faststart",
                    temp_enc
                ]
                subprocess.run(cmd, check=True)
                source_for_patch = temp_enc

        # Calculate timescale factor
        scale_factor = 30.0 / actual_fps if actual_fps > 30.0 else 0.5
        with open(source_for_patch, "rb") as f:
            data = bytearray(f.read())

        patch_atom("mvhd", data, scale_factor)
        patch_atom("mdhd", data, scale_factor)

        with open(out_path, "wb") as f:
            f.write(data)

        # Also copy directly to user Downloads for instant access
        try:
            shutil.copyfile(out_path, dest_download_path)
            job['saved_download_path'] = dest_download_path
        except:
            job['saved_download_path'] = out_path

        if os.path.exists(temp_enc):
            try:
                os.remove(temp_enc)
            except:
                pass

        job['out_path'] = out_path
        job['filename'] = final_filename
        job['state'] = 'ready'
    except Exception as e:
        job['state'] = 'error'
        job['error'] = str(e)

class AppHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=APP_DIR, **kwargs)

    def end_headers(self):
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
        self.send_header('Access-Control-Allow-Headers', 'Content-Type, Range')
        super().end_headers()

    def do_OPTIONS(self):
        self.send_response(200)
        self.end_headers()

    def do_GET(self):
        url = urlparse(self.path)
        path = url.path

        if path == "/api/state":
            self.send_json({"user": {"name": "Offline User"}, "downloads": 88})
            return
        elif path == "/api/access":
            self.send_json({"available": True, "discord": True, "admin": True})
            return
        elif path == "/api/upload/access":
            self.send_json({
                "status": "eligible",
                "allowed": True,
                "tier": "premium",
                "remaining": None,
                "reset": "2026-11-30T07:00:00Z",
                "plans": {
                    "member": {"mb": 100, "resolution": 1080, "fps": 60, "daily": 3},
                    "booster": {"mb": 200, "resolution": 1440, "fps": 60, "daily": 5},
                    "premium": {"mb": 9999, "resolution": 4320, "fps": 240, "daily": None}
                }
            })
            return
        elif path.startswith("/api/upload/jobs/"):
            parts = path.strip("/").split("/")
            job_id = parts[3]
            job = jobs.get(job_id)
            if not job:
                self.send_error(404, "Job not found")
                return

            if len(parts) == 4:
                # GET /api/upload/jobs/<id>
                self.send_json({
                    "state": job["state"],
                    "error": job.get("error", None)
                })
                return
            elif len(parts) == 5 and parts[4] == "result":
                # GET /api/upload/jobs/<id>/result
                out_path = job.get("out_path")
                if not out_path or not os.path.exists(out_path):
                    self.send_error(404, "Result file not found")
                    return
                filename = job.get("filename", "optimized.mp4")
                size = os.path.getsize(out_path)
                self.send_response(200)
                self.send_header("Content-Type", "video/mp4")
                self.send_header("Content-Length", str(size))
                self.send_header("Content-Disposition", f'attachment; filename="{filename}"')
                self.end_headers()
                with open(out_path, "rb") as f:
                    shutil.copyfileobj(f, self.wfile)
                return

        return super().do_GET()

    def do_POST(self):
        url = urlparse(self.path)
        path = url.path
        length = int(self.headers.get('Content-Length', 0))

        if path == "/api/upload/jobs":
            body = json.loads(self.rfile.read(length).decode('utf-8'))
            job_id = str(uuid.uuid4())
            job_dir = os.path.join(JOBS_DIR, job_id)
            os.makedirs(job_dir, exist_ok=True)
            raw_path = os.path.join(job_dir, "raw_video.mp4")
            # Open file to prepare writing
            open(raw_path, "wb").close()
            jobs[job_id] = {
                "id": job_id,
                "dir": job_dir,
                "raw_path": raw_path,
                "mode": body.get("mode", "hq"),
                "size": body.get("size", 0),
                "name": body.get("name", "video.mp4"),
                "state": "uploading"
            }
            self.send_json({"id": job_id, "chunkSize": 5242880})
            return

        elif path.startswith("/api/upload/jobs/"):
            parts = path.strip("/").split("/")
            job_id = parts[3]
            job = jobs.get(job_id)
            if not job:
                self.send_error(404, "Job not found")
                return

            if len(parts) == 5 and parts[4] == "chunk":
                qs = parse_qs(url.query)
                offset = int(qs.get('offset', [0])[0])
                chunk = self.rfile.read(length)
                with open(job['raw_path'], "r+b") as f:
                    f.seek(offset)
                    f.write(chunk)
                self.send_json({"ok": True})
                return

            elif len(parts) == 5 and parts[4] == "finish":
                if length > 0:
                    try:
                        data = json.loads(self.rfile.read(length).decode('utf-8'))
                        if data.get("name"):
                            job["name"] = data["name"]
                    except:
                        pass
                thread = threading.Thread(target=run_job_process, args=(job_id,))
                thread.daemon = True
                thread.start()
                self.send_json({"ok": True})
                return

            elif len(parts) == 5 and parts[4] == "discard":
                if length > 0:
                    self.rfile.read(length)
                job['state'] = 'discarded'
                self.send_json({"ok": True})
                return

        elif path == "/api/open_folder":
            qs = parse_qs(url.query)
            job_id = qs.get('id', [None])[0]
            target_path = OUTPUT_DIR
            if job_id and job_id in jobs and jobs[job_id].get('saved_download_path'):
                target_path = jobs[job_id]['saved_download_path']
            if os.path.exists(target_path):
                subprocess.run(f'explorer.exe /select,"{target_path}"', shell=True)
            else:
                subprocess.run(f'explorer.exe "{OUTPUT_DIR}"', shell=True)
            self.send_json({"ok": True})
            return

        elif path == "/api/logout":
            if length > 0:
                self.rfile.read(length)
            self.send_json({"ok": True})
            return

        self.send_error(404, "Not found")

    def send_json(self, data):
        res = json.dumps(data).encode('utf-8')
        self.send_response(200)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(res)))
        self.end_headers()
        self.wfile.write(res)

if __name__ == "__main__":
    port = 8765
    server = ThreadingHTTPServer(('127.0.0.1', port), AppHandler)
    print(f"TikTok Optimizer Server running at http://127.0.0.1:{port}")
    server.serve_forever()
