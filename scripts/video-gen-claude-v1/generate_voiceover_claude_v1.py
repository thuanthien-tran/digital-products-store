import json
import os
import subprocess
import time

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
AUDIO_DIR = os.path.join(BASE_DIR, "audio_claude_v1")
os.makedirs(AUDIO_DIR, exist_ok=True)

VOICE = "vi-VN-NamMinhNeural"
RATE = "+8%"

SCENES = [
    {
        "id": "scene1",
        "title": "Hook - Bị giới hạn 5 tiếng khi đang cày code",
        "text": "Đang cày code bằng Claude mà dính ngay cảnh báo chờ năm tiếng? Bực mình không chịu nổi!",
    },
    {
        "id": "scene2",
        "title": "Solution - API Claude 10M-100M Token",
        "text": "Chuyển ngay sang API Claude tại CapyGo! Cấp mười triệu đến một trăm triệu token, cày code xuyên đêm!",
    },
    {
        "id": "scene3",
        "title": "Models & Price - Sonnet và Opus từ 29K",
        "text": "Đầy đủ các model Sonnet và Opus đỉnh nhất, giá chỉ từ hai mươi chín nghìn đồng!",
    },
    {
        "id": "scene4",
        "title": "Trust & Speed - Kích hoạt 1 phút & Bảo hành",
        "text": "Hệ thống tự động kích hoạt sau một phút, bảo hành trọn vẹn đủ số lượng token uy tín!",
    },
    {
        "id": "scene5",
        "title": "CTA Chốt đơn",
        "text": "Truy cập ngay website CapyGo chấm i-dê chấm vờ-nờ để nhận ưu đãi hôm nay!",
    },
]

def main():
    results = []
    temp_txt = os.path.join(AUDIO_DIR, "voice_input.txt")

    for idx, sc in enumerate(SCENES, 1):
        mp3_out = os.path.join(AUDIO_DIR, f"{sc['id']}.mp3")

        if os.path.exists(mp3_out) and os.path.getsize(mp3_out) > 5000:
            print(f"File {sc['id']}.mp3 already exists and is valid. Skipping.")
            success = True
        else:
            with open(temp_txt, "w", encoding="utf-8") as f:
                f.write(sc["text"])
                f.flush()
                os.fsync(f.fileno())

            time.sleep(0.5)
            print(f"Generating voice for {sc['id']}...")
            success = False
            for attempt in range(1, 5):
                try:
                    if os.path.exists(mp3_out):
                        try: os.remove(mp3_out)
                        except Exception: pass

                    cmd = [
                        "edge-tts",
                        "--voice", VOICE,
                        f"--rate={RATE}",
                        "-f", "voice_input.txt",
                        "--write-media", f"{sc['id']}.mp3"
                    ]
                    subprocess.run(cmd, cwd=AUDIO_DIR, check=True)
                    if os.path.exists(mp3_out) and os.path.getsize(mp3_out) > 5000:
                        success = True
                        break
                except Exception as e:
                    print(f"  Attempt {attempt} failed: {e}. Retrying in 1.5s...")
                    time.sleep(1.5)

        if not success:
            raise RuntimeError(f"Failed to generate voice for {sc['id']}")

        probe_cmd = [
            "ffprobe", "-v", "error",
            "-show_entries", "format=duration",
            "-of", "default=noprint_wrappers=1:nokey=1",
            mp3_out
        ]
        dur = float(subprocess.check_output(probe_cmd).decode().strip())
        results.append({
            "index": idx,
            "id": sc["id"],
            "title": sc["title"],
            "text": sc["text"],
            "file": os.path.abspath(mp3_out),
            "duration": round(dur, 2)
        })
        print(f"  ✓ {sc['id']}: {dur:.2f}s ({os.path.getsize(mp3_out)} bytes)")
        time.sleep(1.0)

    if os.path.exists(temp_txt):
        os.remove(temp_txt)

    meta_file = os.path.join(AUDIO_DIR, "scenes_meta.json")
    with open(meta_file, "w", encoding="utf-8") as f:
        json.dump(results, f, ensure_ascii=False, indent=2)

    total_dur = sum(r["duration"] for r in results)
    print(f"\nAll {len(results)} scenes generated! Total speech time: {total_dur:.2f}s")
    print(f"Saved metadata to: {meta_file}")

if __name__ == "__main__":
    main()
