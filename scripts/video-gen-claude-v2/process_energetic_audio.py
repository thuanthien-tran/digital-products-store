import os
import json
import subprocess
import shutil

AUDIO_DIR = r"c:\Users\thuan\Downloads\WEB PROJECT\accgiare-clone\scripts\video-gen-claude-v2\audio_claude_v2"
os.makedirs(AUDIO_DIR, exist_ok=True)

raw_scenes = {
    "scene1": {
        "title": "Hook - Tốn hơn 500k mỗi tháng",
        "text": "Bạn có đang tốn hơn năm trăm nghìn mỗi tháng? Đã có giải pháp mới!",
        "src": "test_cand_scene1.mp3"
    },
    "scene2": {
        "title": "Problem - Hết sạch lượt dùng vẫn mất tiền",
        "text": "Chưa hết tháng đã hết sạch lượt dùng mà vẫn mất tiền?",
        "src": "test_s2_1.mp3"
    },
    "scene3": {
        "title": "Solution - Dùng bao nhiêu trả bấy nhiêu tiết kiệm 80%",
        "text": "Dùng bao nhiêu trả bấy nhiêu, không lo hết hạn tháng, tiết kiệm đến tám mươi phần trăm!",
        "src": "test_cand_scene3.mp3"
    },
    "scene4": {
        "title": "Pricing & Compatibility - Giá chỉ từ 29K",
        "text": "Đầy đủ các gói tài nguyên từ nhỏ đến lớn, giá chỉ từ hai mươi chín nghìn đồng!",
        "src": "test_cand_scene4.mp3"
    },
    "scene5": {
        "title": "CTA - Tự động 1 phút CapyGo",
        "text": "Hệ thống tự động kích hoạt sau một phút tại website CapyGo chấm i-dê chấm vờ-nờ!",
        "src": "test_cand_scene5.mp3"
    }
}

meta = {}
for sc_id, data in raw_scenes.items():
    raw_path = data["src"]
    out_path = os.path.join(AUDIO_DIR, f"{sc_id}.mp3")
    
    # Apply FFmpeg audio mastering: speed up by 20%, brighten pitch by 4%, vocal air EQ, broadcast compressor
    filter_chain = (
        "asetrate=24000*1.04,aresample=24000,atempo=1.20/1.04,"
        "equalizer=f=3200:t=q:w=1.2:g=4,equalizer=f=250:t=q:w=1:g=-3,"
        "acompressor=threshold=-14dB:ratio=3.5:attack=5:release=50"
    )
    cmd = [
        "ffmpeg", "-y",
        "-i", raw_path,
        "-filter_complex", f"[0:a]{filter_chain}[aout]",
        "-map", "[aout]",
        "-c:a", "libmp3lame", "-b:a", "192k",
        out_path
    ]
    subprocess.run(cmd, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
    
    # Check duration
    probe_cmd = [
        "ffprobe", "-v", "error",
        "-show_entries", "format=duration",
        "-of", "default=noprint_wrappers=1:nokey=1",
        out_path
    ]
    dur = float(subprocess.check_output(probe_cmd).decode().strip())
    print(f"{sc_id}: {dur:.2f}s ({data['text']})")
    
    meta[sc_id] = {
        "title": data["title"],
        "text": data["text"],
        "duration": dur,
        "file": f"{sc_id}.mp3"
    }

with open(os.path.join(AUDIO_DIR, "scenes_meta.json"), "w", encoding="utf-8") as f:
    json.dump(meta, f, indent=2, ensure_ascii=False)

print("\nAll audio processed and scenes_meta.json updated successfully!")
