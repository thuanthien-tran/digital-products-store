import json
import os
import shutil
import subprocess

AUDIO_DIR = "accgiare-clone/scripts/video-gen-claude-v1/audio_claude_v1"
os.makedirs(AUDIO_DIR, exist_ok=True)

# Copy files
shutil.copyfile(os.path.join(AUDIO_DIR, "s1.mp3"), os.path.join(AUDIO_DIR, "scene1.mp3"))
shutil.copyfile(os.path.join(AUDIO_DIR, "s2_b.mp3"), os.path.join(AUDIO_DIR, "scene2.mp3"))
shutil.copyfile("cand_s3.mp3", os.path.join(AUDIO_DIR, "scene3.mp3"))
shutil.copyfile("cand_s4.mp3", os.path.join(AUDIO_DIR, "scene4.mp3"))
shutil.copyfile("s5_test.mp3", os.path.join(AUDIO_DIR, "scene5.mp3"))

# Copy BGM
shutil.copyfile("accgiare-clone/scripts/video-gen-muse/audio_muse/bgm_muse.wav", os.path.join(AUDIO_DIR, "bgm_claude.wav"))

scenes = [
    {
        "id": "scene1",
        "title": "Hook - Bị chặn 5 tiếng khi làm việc",
        "text": "Đang làm việc gấp mà bị chặn năm tiếng? Đã có CapyGo!",
    },
    {
        "id": "scene2",
        "title": "Solution - Có sẵn 10M đến 100M token",
        "text": "Tại CapyGo, có sẵn từ mười triệu đến một trăm triệu token!",
    },
    {
        "id": "scene3",
        "title": "Models & Price - Giá chỉ từ 29K",
        "text": "Đầy đủ các gói tài nguyên từ nhỏ đến lớn, giá chỉ từ hai mươi chín nghìn đồng!",
    },
    {
        "id": "scene4",
        "title": "Kích hoạt 1 phút & Bảo hành",
        "text": "Hệ thống tự động kích hoạt sau một phút, bảo hành trọn vẹn đủ số lượng token uy tín!",
    },
    {
        "id": "scene5",
        "title": "CTA Chốt đơn",
        "text": "Truy cập website CapyGo chấm i-dê chấm vờ-nờ để nhận ưu đãi!",
    },
]

results = []
for idx, sc in enumerate(scenes, 1):
    fpath = os.path.join(AUDIO_DIR, f"{sc['id']}.mp3")
    dur = float(
        subprocess.check_output(
            [
                "ffprobe",
                "-v",
                "error",
                "-show_entries",
                "format=duration",
                "-of",
                "default=noprint_wrappers=1:nokey=1",
                fpath,
            ]
        )
        .decode()
        .strip()
    )
    results.append(
        {
            "index": idx,
            "id": sc["id"],
            "title": sc["title"],
            "text": sc["text"],
            "file": os.path.abspath(fpath),
            "duration": round(dur, 2),
        }
    )
    print(f"{sc['id']}: {dur:.2f}s ({os.path.getsize(fpath)} bytes)")

meta_file = os.path.join(AUDIO_DIR, "scenes_meta.json")
with open(meta_file, "w", encoding="utf-8") as f:
    json.dump(results, f, ensure_ascii=False, indent=2)

total_dur = sum(r["duration"] for r in results)
print(f"\nDone! Total speech time: {total_dur:.2f}s")
