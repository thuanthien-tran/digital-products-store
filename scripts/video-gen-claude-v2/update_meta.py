import os
import json
import subprocess

AUDIO_DIR = r"c:\Users\thuan\Downloads\WEB PROJECT\accgiare-clone\scripts\video-gen-claude-v2\audio_claude_v2"

scenes = [
    {
        "id": "scene1",
        "title": "Hook - Tốn hơn 500k mỗi tháng",
        "text": "Bạn có đang tốn hơn năm trăm nghìn mỗi tháng? Đã có giải pháp mới!"
    },
    {
        "id": "scene2",
        "title": "Problem - Hết sạch lượt dùng vẫn mất tiền & chặn 5h",
        "text": "Chưa hết tháng đã hết sạch lượt dùng mà vẫn mất tiền, lại còn bị chặn năm tiếng!"
    },
    {
        "id": "scene3",
        "title": "Solution - Dùng bao nhiêu trả bấy nhiêu tiết kiệm 80%",
        "text": "Dùng bao nhiêu trả bấy nhiêu, không lo hết hạn tháng, tiết kiệm đến tám mươi phần trăm!"
    },
    {
        "id": "scene4",
        "title": "Pricing & Compatibility - Giá chỉ từ 29K",
        "text": "Đầy đủ các gói tài nguyên từ nhỏ đến lớn, giá chỉ từ hai mươi chín nghìn đồng!"
    },
    {
        "id": "scene5",
        "title": "CTA - Tự động 1 phút CapyGo",
        "text": "Hệ thống tự động kích hoạt sau một phút tại website CapyGo chấm i-dê chấm vờ-nờ!"
    }
]

meta = {}
for s in scenes:
    mp3_path = os.path.join(AUDIO_DIR, f"{s['id']}.mp3")
    cmd = [
        "ffprobe", "-v", "error",
        "-show_entries", "format=duration",
        "-of", "default=noprint_wrappers=1:nokey=1",
        mp3_path
    ]
    dur = float(subprocess.check_output(cmd).decode().strip())
    print(f"{s['id']}: {dur:.2f}s | {s['text']}")
    meta[s["id"]] = {
        "title": s["title"],
        "text": s["text"],
        "duration": dur,
        "file": f"{s['id']}.mp3"
    }

with open(os.path.join(AUDIO_DIR, "scenes_meta.json"), "w", encoding="utf-8") as f:
    json.dump(meta, f, indent=2, ensure_ascii=False)
print("Updated scenes_meta.json!")
