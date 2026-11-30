import asyncio
import os
import json
import shutil
import edge_tts
import subprocess

SCRIPT_DIR = r"c:\Users\thuan\Downloads\WEB PROJECT\accgiare-clone\scripts\video-gen-claude-v2"
AUDIO_DIR = os.path.join(SCRIPT_DIR, "audio_claude_v2")
os.makedirs(AUDIO_DIR, exist_ok=True)

# Select voice: vi-VN-NamMinhNeural (warm, persuasive, dynamic male voice)
VOICE = "vi-VN-NamMinhNeural"

SCENES = {
    "scene1": {
        "text": "Bạn có đang lãng phí hơn năm trăm nghìn mỗi tháng cho tài khoản cứng nhắc?",
        "desc": "Hook: Split comparison question - Wasting 520k/month on rigid Pro subscription?"
    },
    "scene2": {
        "text": "Trả tiền triệu mỗi tháng nhưng dùng không hết vẫn mất, lại còn bị giới hạn tin nhắn!",
        "desc": "Problem: Subscriptions expire, unused tokens are lost, strict rate limits every 5 hours"
    },
    "scene3": {
        "text": "Chuyển ngay sang dùng token, dùng bao nhiêu trả bấy nhiêu, tiết kiệm đến tám mươi phần trăm!",
        "desc": "Solution: Pay as you go token model, save up to 80%, zero waste"
    },
    "scene4": {
        "text": "Chỉ từ hai mươi chín nghìn đồng, tích hợp mượt mà mọi ứng dụng làm việc và lập trình!",
        "desc": "Pricing & Compatibility: 10M-29k, 50M-89k, 100M-139k, works with Cursor, VS Code, NextChat"
    },
    "scene5": {
        "text": "Mua token giá rẻ, kích hoạt tự động uy tín tại website CapyGo chấm i-dê chấm vờ-nờ!",
        "desc": "CTA: Instant auto delivery, full warranty, visit capygo.id.vn"
    }
}

async def generate_speech():
    print(f"Generating TTS audio using voice: {VOICE}")
    meta = {}
    for key, data in SCENES.items():
        out_path = os.path.join(AUDIO_DIR, f"{key}.mp3")
        print(f"Generating {key}: '{data['text']}'...")
        comm = edge_tts.Communicate(data["text"], voice=VOICE, rate="+5%")
        await comm.save(out_path)
        
        # Probe duration using ffprobe
        cmd = [
            "ffprobe", "-v", "error",
            "-show_entries", "format=duration",
            "-of", "default=noprint_wrappers=1:nokey=1",
            out_path
        ]
        res = subprocess.run(cmd, capture_output=True, text=True, check=True)
        dur = float(res.stdout.strip())
        size = os.path.getsize(out_path)
        print(f"  ✓ {key}.mp3 created: {dur:.2f}s, {size} bytes")
        meta[key] = {
            "text": data["text"],
            "desc": data["desc"],
            "duration": dur,
            "file": f"{key}.mp3"
        }
        
    with open(os.path.join(AUDIO_DIR, "scenes_meta.json"), "w", encoding="utf-8") as f:
        json.dump(meta, f, indent=2, ensure_ascii=False)
        
    # Copy BGM
    bgm_src = r"c:\Users\thuan\Downloads\WEB PROJECT\accgiare-clone\scripts\video-gen-claude-v1\audio_claude_v1\bgm_claude.wav"
    bgm_dst = os.path.join(AUDIO_DIR, "bgm_claude.wav")
    shutil.copy2(bgm_src, bgm_dst)
    print(f"BGM copied to: {bgm_dst}")

if __name__ == "__main__":
    asyncio.run(generate_speech())
