import os
import json
import shutil
import subprocess

SCRIPT_DIR = r"c:\Users\thuan\Downloads\WEB PROJECT\accgiare-clone\scripts\video-gen-claude-v2"
AUDIO_DIR = os.path.join(SCRIPT_DIR, "audio_claude_v2")
os.makedirs(AUDIO_DIR, exist_ok=True)

meta = {}
scenes = [
    {
        "id": "scene1",
        "title": "Hook - So sánh Claude Pro 500k/tháng",
        "text": "Bạn có đang lãng phí hơn năm trăm nghìn mỗi tháng để mua Claude Pro?",
        "src": "test_multi_s1.mp3"
    },
    {
        "id": "scene2",
        "title": "Problem - Dùng không hết vẫn mất tiền & bị nghẽn",
        "text": "Dùng không hết vẫn mất tiền, lại còn liên tục bị giới hạn tin nhắn mỗi năm tiếng!",
        "src": "test_multi_s2.mp3"
    },
    {
        "id": "scene3",
        "title": "Solution - Claude API Token tiết kiệm 80%",
        "text": "Chuyển ngay sang dùng Claude API Key, dùng bao nhiêu tính bấy nhiêu, tiết kiệm tới tám mươi phần trăm!",
        "src": "test_multi_s3.mp3"
    },
    {
        "id": "scene4",
        "title": "Pricing & Compatibility - Từ 29k, tích hợp Cursor/Cline",
        "text": "Chỉ từ hai mươi chín nghìn đồng, tích hợp siêu mượt trên Cursor, Cline và VS Code!",
        "src": "test_multi_s4.mp3"
    },
    {
        "id": "scene5",
        "title": "CTA - Tự động 1 phút tại CapyGo",
        "text": "Nhận ngay API Key tự động sau một phút tại website CapyGo chấm i-dê chấm vờ-nờ!",
        "src": "test_multi_s5.mp3"
    }
]

for s in scenes:
    dst = os.path.join(AUDIO_DIR, f"{s['id']}.mp3")
    shutil.copy2(s["src"], dst)
    
    cmd = [
        "ffprobe", "-v", "error",
        "-show_entries", "format=duration",
        "-of", "default=noprint_wrappers=1:nokey=1",
        dst
    ]
    res = subprocess.run(cmd, capture_output=True, text=True, check=True)
    dur = float(res.stdout.strip())
    print(f"{s['id']}: {dur:.2f}s ({os.path.getsize(dst)} bytes)")
    
    meta[s["id"]] = {
        "title": s["title"],
        "text": s["text"],
        "duration": dur,
        "file": f"{s['id']}.mp3"
    }

with open(os.path.join(AUDIO_DIR, "scenes_meta.json"), "w", encoding="utf-8") as f:
    json.dump(meta, f, indent=2, ensure_ascii=False)

# Copy BGM
bgm_src = r"c:\Users\thuan\Downloads\WEB PROJECT\accgiare-clone\scripts\video-gen-claude-v1\audio_claude_v1\bgm_claude.wav"
bgm_dst = os.path.join(AUDIO_DIR, "bgm_claude.wav")
shutil.copy2(bgm_src, bgm_dst)
print("Audio setup completed successfully!")
