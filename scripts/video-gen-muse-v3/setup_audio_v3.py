import json
import os
import shutil
import subprocess

AUDIO_DIR = "accgiare-clone/scripts/video-gen-muse-v3/audio_muse_v3"
os.makedirs(AUDIO_DIR, exist_ok=True)

# Copy files
shutil.copyfile(os.path.join(AUDIO_DIR, "s1_v1.mp3"), os.path.join(AUDIO_DIR, "scene1.mp3"))
# scene2.mp3 is already in AUDIO_DIR
shutil.copyfile(os.path.join(AUDIO_DIR, "s3_test1.mp3"), os.path.join(AUDIO_DIR, "scene3.mp3"))
shutil.copyfile("accgiare-clone/scripts/video-gen-muse-v2/audio_muse_v2/scene4.mp3", os.path.join(AUDIO_DIR, "scene4.mp3"))
shutil.copyfile(os.path.join(AUDIO_DIR, "s5_test1.mp3"), os.path.join(AUDIO_DIR, "scene5.mp3"))

# Copy BGM
shutil.copyfile("accgiare-clone/scripts/video-gen-muse/audio_muse/bgm_muse.wav", os.path.join(AUDIO_DIR, "bgm_muse.wav"))

scenes = [
    {
        "id": "scene1",
        "title": "Hook - Bé Capy chỉ bí kíp",
        "text": "Đang tạo ảnh bằng Muse AI mà hết sạch token? Để Capy chỉ cho bạn bí kíp này nhé!",
    },
    {
        "id": "scene2",
        "title": "Key 1 & 2 - Acc sẵn 1B-30B & Nạp từ 4K",
        "text": "Có sẵn tài khoản một tỷ và ba mươi tỷ token dùng ngay! Hoặc nạp trực tiếp vào nick giá chỉ từ bốn nghìn đồng!",
    },
    {
        "id": "scene3",
        "title": "Key 3 - Tạo tài khoản A-Z",
        "text": "Chưa có tài khoản? CapyGo hỗ trợ tạo mới từ A đến Z!",
    },
    {
        "id": "scene4",
        "title": "An toàn & Kích hoạt tự động",
        "text": "Nạp siêu an toàn bằng mã mời, không cần mật khẩu, kích hoạt tự động sau một phút!",
    },
    {
        "id": "scene5",
        "title": "CTA Chốt đơn",
        "text": "Sáng tạo thả ga không lo cạn ví! Ghé ngay website CapyGo để nhận ưu đãi hôm nay!",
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
