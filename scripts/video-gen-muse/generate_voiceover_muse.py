import json
import os
import subprocess
import time

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
AUDIO_DIR = os.path.join(BASE_DIR, "audio_muse")
os.makedirs(AUDIO_DIR, exist_ok=True)

VOICE = "vi-VN-NamMinhNeural"
RATE = "+10%"

SCENES = [
    {
        "id": "scene1",
        "title": "Hook - Hết token giữa chừng",
        "text": "Đang tạo ảnh bằng Muse AI mà tài khoản hết sạch token? Đừng lo, đã có CapyGo!",
    },
    {
        "id": "scene2",
        "title": "Key 1 & 2 - Có sẵn Acc 1B-30B & Nạp từ 4K",
        "text": "Có sẵn tài khoản cấp sẵn một tỷ và ba mươi tỷ token dùng ngay. Hoặc nạp trực tiếp vào tài khoản của bạn từ một đến ba mươi tỷ token giá chỉ từ bốn nghìn đồng!",
    },
    {
        "id": "scene3",
        "title": "Key 3 & Bảo mật - Tạo Acc A-Z & Chỉ cần mã mời",
        "text": "Chưa có tài khoản? CapyGo hỗ trợ tạo mới từ A đến Z! Nạp cực nhanh chỉ bằng mã mời, không cần mật khẩu, an toàn tuyệt đối một trăm phần trăm!",
    },
    {
        "id": "scene4",
        "title": "Bảo hành & Kích hoạt tự động",
        "text": "Hệ thống tự động kích hoạt sau một phút, bảo hành trọn vẹn đủ số lượng token uy tín và minh bạch!",
    },
    {
        "id": "scene5",
        "title": "CTA Chốt đơn",
        "text": "Truy cập website CapyGo chấm i-dê chấm vờ-nờ để nhận ưu đãi!",
    },
]

def main():
    results = []
    temp_txt = os.path.join(AUDIO_DIR, "voice_input.txt")

    for idx, sc in enumerate(SCENES, 1):
        mp3_out = os.path.join(AUDIO_DIR, f"{sc['id']}.mp3")
        
        if os.path.exists(mp3_out) and os.path.getsize(mp3_out) > 5000:
            print(f"File {sc['id']}.mp3 already exists and is valid ({os.path.getsize(mp3_out)} bytes). Skipping generation.")
            success = True
        else:
            with open(temp_txt, "w", encoding="utf-8") as f:
                f.write(sc["text"])
                f.flush()
                os.fsync(f.fileno())

            time.sleep(0.3)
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
        time.sleep(0.5)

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
