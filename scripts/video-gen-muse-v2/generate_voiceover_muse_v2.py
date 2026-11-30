import json
import os
import subprocess
import time

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
AUDIO_DIR = os.path.join(BASE_DIR, "audio_muse_v2")
os.makedirs(AUDIO_DIR, exist_ok=True)

VOICE = "vi-VN-NamMinhNeural"
RATE = "+10%"

SCENES = [
    {
        "id": "scene1",
        "title": "Hook - So sánh 4K mua được gì",
        "text": "Bốn nghìn đồng bây giờ mua được gì? Một que kẹo, hay là một tỷ token tạo ảnh Muse AI siêu đỉnh?!",
    },
    {
        "id": "scene2",
        "title": "Key 2 - Nạp token trực tiếp từ 1B đến 30B",
        "text": "Tại CapyGo, nạp trực tiếp từ một đến ba mươi tỷ token, giá chỉ từ bốn nghìn đồng!",
    },
    {
        "id": "scene3",
        "title": "Key 1 & 3 - Có sẵn Acc 1B & 30B + Hỗ trợ tạo mới A-Z",
        "text": "Chưa có tài khoản? Có ngay acc một tỷ và ba mươi tỷ cấp sẵn, hoặc được hỗ trợ tạo mới từ A đến Z!",
    },
    {
        "id": "scene4",
        "title": "An toàn & Tự động - Mã mời không pass",
        "text": "Nạp siêu an toàn bằng mã mời, không cần mật khẩu, kích hoạt tự động sau một phút!",
    },
    {
        "id": "scene5",
        "title": "CTA Chốt đơn",
        "text": "Sáng tạo thả ga không lo cạn ví! Ghé ngay website CapyGo để nhận ưu đãi hôm nay!",
    },
]

def main():
    results = []

    for idx, sc in enumerate(SCENES, 1):
        mp3_out = os.path.join(AUDIO_DIR, f"{sc['id']}.mp3")
        print(f"Generating voice for {sc['id']}...")
        
        # Clean any previous 0-byte file
        if os.path.exists(mp3_out) and os.path.getsize(mp3_out) < 5000:
            os.remove(mp3_out)

        if not (os.path.exists(mp3_out) and os.path.getsize(mp3_out) > 5000):
            cmd = [
                "edge-tts",
                "--voice", VOICE,
                f"--rate={RATE}",
                "--text", sc["text"],
                "--write-media", mp3_out
            ]
            subprocess.run(cmd, check=True)
            time.sleep(0.5)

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

    meta_file = os.path.join(AUDIO_DIR, "scenes_meta.json")
    with open(meta_file, "w", encoding="utf-8") as f:
        json.dump(results, f, ensure_ascii=False, indent=2)

    total_dur = sum(r["duration"] for r in results)
    print(f"\nAll {len(results)} scenes generated! Total speech time: {total_dur:.2f}s")
    print(f"Saved metadata to: {meta_file}")

if __name__ == "__main__":
    main()
