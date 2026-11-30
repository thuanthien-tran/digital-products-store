import json
import os
import shutil
import subprocess

d = "accgiare-clone/scripts/video-gen-muse-v2/audio_muse_v2"
shutil.copyfile(os.path.join(d, "test_scene1_namminh.mp3"), os.path.join(d, "scene1.mp3"))
shutil.copyfile(os.path.join(d, "check_s2_v1.mp3"), os.path.join(d, "scene2.mp3"))
shutil.copyfile(os.path.join(d, "check_s5_v1.mp3"), os.path.join(d, "scene5.mp3"))

scenes = [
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

results = []
for idx, sc in enumerate(scenes, 1):
    fpath = os.path.join(d, f"{sc['id']}.mp3")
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

meta_file = os.path.join(d, "scenes_meta.json")
with open(meta_file, "w", encoding="utf-8") as f:
    json.dump(results, f, ensure_ascii=False, indent=2)

total_dur = sum(r["duration"] for r in results)
print(f"\nDone! Total speech time: {total_dur:.2f}s")
