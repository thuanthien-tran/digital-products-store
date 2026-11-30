import asyncio
import edge_tts
import os
import subprocess
import shutil

SCRIPT_DIR = r"c:\Users\thuan\Downloads\WEB PROJECT\accgiare-clone\scripts\video-gen-claude-v3"
AUDIO_DIR = os.path.join(SCRIPT_DIR, "audio_claude_v3")
os.makedirs(AUDIO_DIR, exist_ok=True)

candidate_phrases = {
    "scene1": [
        "Bạn muốn sở hữu siêu trí tuệ nhân tạo để làm việc siêu tốc? Đã có CapyGo!",
        "Muốn nâng tầm năng suất làm việc gấp mười lần? Đã có CapyGo!",
        "Bạn đang cần giải pháp làm việc thông minh và siêu tốc? Đã có CapyGo!"
    ],
    "scene2": [
        "Cắm trực tiếp vào phần mềm lập trình, viết code và sửa lỗi mượt mà không lo gián đoạn!",
        "Hỗ trợ viết code và sửa lỗi siêu tốc trên mọi công cụ lập trình chuyên nghiệp!",
        "Lập trình thần tốc, xử lý dự án mượt mà mà không lo bị nghẽn gián đoạn!"
    ],
    "scene3": [
        "Kết nối dễ dàng để viết nội dung và phân tích tài liệu dài bất tận!",
        "Sáng tạo nội dung đỉnh cao, tóm tắt và xử lý tài liệu dài hàng triệu từ!",
        "Hỗ trợ viết nội dung và nghiên cứu tài liệu thông minh trong tích tắc!"
    ],
    "scene4": [
        "Đầy đủ các gói tài nguyên từ nhỏ đến lớn, giá chỉ từ hai mươi chín nghìn đồng!",
        "Có sẵn các gói từ mười triệu đến một trăm triệu token, giá chỉ từ hai mươi chín nghìn!",
        "Giá siêu rẻ chỉ từ hai mươi chín nghìn đồng, đầy đủ các gói tài nguyên lớn nhỏ!"
    ],
    "scene5": [
        "Hệ thống tự động kích hoạt sau một phút, truy cập ngay website CapyGo chấm i-dê chấm vờ-nờ!",
        "Kích hoạt tự động sau một phút tại website CapyGo chấm i-dê chấm vờ-nờ!",
        "Truy cập website CapyGo chấm i-dê chấm vờ-nờ để nhận ưu đãi ngay hôm nay!"
    ]
}

async def generate_and_master():
    print("Generating TTS for Claude V3 with energetic mastering...")
    meta = {}
    
    for sc_id, cand_list in candidate_phrases.items():
        raw_mp3 = os.path.join(AUDIO_DIR, f"{sc_id}_raw.mp3")
        final_mp3 = os.path.join(AUDIO_DIR, f"{sc_id}.mp3")
        
        passed_text = None
        for text in cand_list:
            try:
                c = edge_tts.Communicate(text, voice="vi-VN-NamMinhNeural")
                await c.save(raw_mp3)
                print(f"  ✓ Raw TTS passed for {sc_id}: '{text}'")
                passed_text = text
                break
            except Exception as e:
                pass
                
        if not passed_text:
            raise RuntimeError(f"All candidates failed for {sc_id}")
            
        # Apply FFmpeg Audio Mastering: +20% tempo, +4% pitch, high-end 3.2kHz boost, 250Hz cut, broadcast compression
        filter_chain = (
            "asetrate=24000*1.04,aresample=24000,atempo=1.20/1.04,"
            "equalizer=f=3200:t=q:w=1.2:g=4,equalizer=f=250:t=q:w=1:g=-3,"
            "acompressor=threshold=-14dB:ratio=3.5:attack=5:release=50"
        )
        cmd = [
            "ffmpeg", "-y",
            "-i", raw_mp3,
            "-filter_complex", f"[0:a]{filter_chain}[aout]",
            "-map", "[aout]",
            "-c:a", "libmp3lame", "-b:a", "192k",
            final_mp3
        ]
        subprocess.run(cmd, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
        
        # Probe mastered duration
        probe_cmd = [
            "ffprobe", "-v", "error",
            "-show_entries", "format=duration",
            "-of", "default=noprint_wrappers=1:nokey=1",
            final_mp3
        ]
        dur = float(subprocess.check_output(probe_cmd).decode().strip())
        print(f"  ⚡ Mastered {sc_id}.mp3: {dur:.2f}s | Size: {os.path.getsize(final_mp3)} bytes")
        
        meta[sc_id] = {
            "title": sc_id,
            "text": passed_text,
            "duration": dur,
            "file": f"{sc_id}.mp3"
        }
        
    with open(os.path.join(AUDIO_DIR, "scenes_meta.json"), "w", encoding="utf-8") as f:
        json.dump(meta, f, indent=2, ensure_ascii=False)
        
    # Copy BGM
    bgm_src = r"c:\Users\thuan\Downloads\WEB PROJECT\accgiare-clone\scripts\video-gen-claude-v1\audio_claude_v1\bgm_claude.wav"
    bgm_dst = os.path.join(AUDIO_DIR, "bgm_claude.wav")
    shutil.copy2(bgm_src, bgm_dst)
    print("\nAudio generation & mastering complete!")

if __name__ == "__main__":
    asyncio.run(generate_and_master())
