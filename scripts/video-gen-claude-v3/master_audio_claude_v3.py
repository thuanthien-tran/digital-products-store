import os
import json
import subprocess
import shutil

BASE_DIR = r"c:\Users\thuan\Downloads\WEB PROJECT"
SCRIPT_DIR = os.path.join(BASE_DIR, "accgiare-clone", "scripts", "video-gen-claude-v3")
AUDIO_DIR = os.path.join(SCRIPT_DIR, "audio_claude_v3")
os.makedirs(AUDIO_DIR, exist_ok=True)

scenes_raw = [
    {
        "id": "scene1",
        "title": "Hook - Cày dự án mỗi ngày",
        "text": "Bạn cần tài nguyên để làm việc và cày dự án mỗi ngày? Đã có CapyGo!",
        "src": "test_pass_s1.mp3"
    },
    {
        "id": "scene2",
        "title": "Workflow 1 - Lập trình & Sửa lỗi",
        "text": "Cắm trực tiếp vào phần mềm, viết và sửa lỗi mượt mà không lo gián đoạn!",
        "src": "test_pass_s2.mp3"
    },
    {
        "id": "scene3",
        "title": "Workflow 2 - Sáng tạo & Nghiên cứu",
        "text": "Viết bài sáng tạo và nghiên cứu thông tin siêu tiện lợi!",
        "src": "test_s3_3.mp3"
    },
    {
        "id": "scene4",
        "title": "Pricing & Options - Từ 29K",
        "text": "Đầy đủ các gói tài nguyên từ nhỏ đến lớn, giá chỉ từ hai mươi chín nghìn đồng!",
        "src": "test_pass_s4.mp3"
    },
    {
        "id": "scene5",
        "title": "CTA - Tự động 1 phút CapyGo",
        "text": "Hệ thống tự động kích hoạt sau một phút tại website CapyGo chấm i-dê chấm vờ-nờ!",
        "src": "test_pass_s5.mp3"
    }
]

meta = {}
filter_chain = (
    "asetrate=24000*1.04,aresample=24000,atempo=1.20/1.04,"
    "equalizer=f=3200:t=q:w=1.2:g=4,equalizer=f=250:t=q:w=1:g=-3,"
    "acompressor=threshold=-14dB:ratio=3.5:attack=5:release=50"
)

for s in scenes_raw:
    raw_path = s["src"]
    out_path = os.path.join(AUDIO_DIR, f"{s['id']}.mp3")
    
    cmd = [
        "ffmpeg", "-y",
        "-i", raw_path,
        "-filter_complex", f"[0:a]{filter_chain}[aout]",
        "-map", "[aout]",
        "-c:a", "libmp3lame", "-b:a", "192k",
        out_path
    ]
    subprocess.run(cmd, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
    
    probe_cmd = [
        "ffprobe", "-v", "error",
        "-show_entries", "format=duration",
        "-of", "default=noprint_wrappers=1:nokey=1",
        out_path
    ]
    dur = float(subprocess.check_output(probe_cmd).decode().strip())
    print(f"Mastered {s['id']}: {dur:.2f}s | {s['text']}")
    meta[s["id"]] = {
        "title": s["title"],
        "text": s["text"],
        "duration": dur,
        "file": f"{s['id']}.mp3"
    }

with open(os.path.join(AUDIO_DIR, "scenes_meta.json"), "w", encoding="utf-8") as f:
    json.dump(meta, f, indent=2, ensure_ascii=False)

# Copy BGM
bgm_src = os.path.join(BASE_DIR, "accgiare-clone", "scripts", "video-gen-claude-v1", "audio_claude_v1", "bgm_claude.wav")
bgm_dst = os.path.join(AUDIO_DIR, "bgm_claude.wav")
shutil.copy2(bgm_src, bgm_dst)
print("\nAudio mastering for Claude V3 completed successfully!")
