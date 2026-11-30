import os
import json
import subprocess
import shutil

BASE_DIR = r"c:\Users\thuan\Downloads\WEB PROJECT"
SCRIPT_DIR = os.path.join(BASE_DIR, "accgiare-clone", "scripts", "video-gen-claude-v1")
CLIPS_DIR = os.path.join(SCRIPT_DIR, "clips_claude_v1")
AUDIO_DIR = os.path.join(SCRIPT_DIR, "audio_claude_v1")
OUT_DIR = os.path.join(BASE_DIR, "Video")
PUBLIC_VIDEOS_DIR = os.path.join(BASE_DIR, "accgiare-clone", "public", "videos")

FINAL_VIDEO_FILENAME = "claude-api-promo-v1-capygo.mp4"
FINAL_VIDEO_PATH = os.path.join(OUT_DIR, FINAL_VIDEO_FILENAME)
PUBLIC_FINAL_PATH = os.path.join(PUBLIC_VIDEOS_DIR, FINAL_VIDEO_FILENAME)

TRANSITION_DURATION = 0.5

def get_clip_duration(filepath):
    cmd = [
        "ffprobe", "-v", "error",
        "-show_entries", "format=duration",
        "-of", "default=noprint_wrappers=1:nokey=1",
        filepath
    ]
    res = subprocess.run(cmd, capture_output=True, text=True, check=True)
    return float(res.stdout.strip())

def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    os.makedirs(PUBLIC_VIDEOS_DIR, exist_ok=True)
    
    with open(os.path.join(AUDIO_DIR, "scenes_meta.json"), "r", encoding="utf-8") as f:
        scenes_meta = json.load(f)
        
    scene_keys = ["scene1", "scene2", "scene3", "scene4", "scene5"]
    
    # 1. First mux each scene clip with its corresponding voiceover
    muxed_clips = []
    clip_durations = []
    
    for key in scene_keys:
        vid_path = os.path.join(CLIPS_DIR, f"{key}.mp4")
        aud_path = os.path.join(AUDIO_DIR, f"{key}.mp3")
        muxed_path = os.path.join(CLIPS_DIR, f"{key}_muxed.mp4")
        
        vid_dur = get_clip_duration(vid_path)
        print(f"Muxing {key}: video duration = {vid_dur:.2f}s")
        
        # Voiceover delayed by 150ms and padded to match video duration
        cmd = [
            "ffmpeg", "-y",
            "-i", vid_path,
            "-i", aud_path,
            "-filter_complex",
            f"[1:a]adelay=150|150,apad=whole_dur={vid_dur:.3f}[aout]",
            "-map", "0:v",
            "-map", "[aout]",
            "-c:v", "copy",
            "-c:a", "aac", "-b:a", "192k",
            "-shortest",
            muxed_path
        ]
        subprocess.run(cmd, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
        
        muxed_clips.append(muxed_path)
        actual_dur = get_clip_duration(muxed_path)
        clip_durations.append(actual_dur)
        print(f"  ✓ {key}_muxed.mp4 duration: {actual_dur:.2f}s")
        
    # Transitions between 5 clips:
    # 1 -> 2: slideleft
    # 2 -> 3: circleopen
    # 3 -> 4: smoothleft
    # 4 -> 5: wipeleft
    transitions = ["slideleft", "circleopen", "smoothleft", "wipeleft"]
    
    print("\n--- Building FFmpeg filtergraph for crossfade transitions ---")
    d1, d2, d3, d4, d5 = clip_durations
    t = TRANSITION_DURATION
    
    offset1 = d1 - t
    offset2 = offset1 + d2 - t
    offset3 = offset2 + d3 - t
    offset4 = offset3 + d4 - t
    total_expected = offset4 + d5
    print(f"Calculated transition offsets: {offset1:.2f}s, {offset2:.2f}s, {offset3:.2f}s, {offset4:.2f}s")
    print(f"Total stitched duration: ~{total_expected:.2f}s")
    
    # Complex filter for video xfade + audio acrossfade
    # v0 + v1 -> [v01]
    # [v01] + v2 -> [v02]
    # [v02] + v3 -> [v03]
    # [v03] + v4 -> [vfinal]
    # a0 + a1 -> [a01]
    # [a01] + a2 -> [a02]
    # [a02] + a3 -> [a03]
    # [a03] + a4 -> [avoice]
    
    filter_complex = (
        f"[0:v][1:v]xfade=transition=slideleft:duration={t}:offset={offset1:.3f}[v01];"
        f"[v01][2:v]xfade=transition=circleopen:duration={t}:offset={offset2:.3f}[v02];"
        f"[v02][3:v]xfade=transition=smoothleft:duration={t}:offset={offset3:.3f}[v03];"
        f"[v03][4:v]xfade=transition=wipeleft:duration={t}:offset={offset4:.3f}[vtrans];"
        f"[0:a][1:a]acrossfade=d={t}:c1=tri:c2=tri[a01];"
        f"[a01][2:a]acrossfade=d={t}:c1=tri:c2=tri[a02];"
        f"[a02][3:a]acrossfade=d={t}:c1=tri:c2=tri[a03];"
        f"[a03][4:a]acrossfade=d={t}:c1=tri:c2=tri[avoice];"
        # BGM mixing: volume ducking to 0.12, voice at 1.15
        f"[5:a]volume=0.12,afade=t=out:st={total_expected-1.5:.2f}:d=1.5[abgm];"
        f"[avoice]volume=1.15[aspeech];"
        f"[aspeech][abgm]amix=inputs=2:duration=first:dropout_transition=2[afinal]"
    )
    
    bgm_path = os.path.join(AUDIO_DIR, "bgm_claude.wav")
    temp_stitched = os.path.join(SCRIPT_DIR, "temp_stitched.mp4")
    
    cmd_stitch = [
        "ffmpeg", "-y",
        "-i", muxed_clips[0],
        "-i", muxed_clips[1],
        "-i", muxed_clips[2],
        "-i", muxed_clips[3],
        "-i", muxed_clips[4],
        "-i", bgm_path,
        "-filter_complex", filter_complex,
        "-map", "[vtrans]",
        "-map", "[afinal]",
        "-c:v", "libx264", "-preset", "fast", "-crf", "18", "-pix_fmt", "yuv420p",
        "-c:a", "aac", "-b:a", "192k",
        "-t", f"{total_expected:.2f}",
        temp_stitched
    ]
    
    print("Executing final stitch...")
    res = subprocess.run(cmd_stitch, capture_output=True, text=True)
    if res.returncode != 0:
        print("FFmpeg error:", res.stderr)
        raise RuntimeError("Stitching failed")
        
    print(f"Stitch completed! Copying to final outputs...")
    shutil.copy2(temp_stitched, FINAL_VIDEO_PATH)
    shutil.copy2(temp_stitched, PUBLIC_FINAL_PATH)
    
    final_dur = get_clip_duration(FINAL_VIDEO_PATH)
    final_size = os.path.getsize(FINAL_VIDEO_PATH)
    print(f"\n==========================================")
    print(f"SUCCESS! Video created successfully!")
    print(f"Output 1: {FINAL_VIDEO_PATH}")
    print(f"Output 2: {PUBLIC_FINAL_PATH}")
    print(f"Duration: {final_dur:.2f}s | Size: {final_size / (1024*1024):.2f} MB")
    print(f"==========================================")

if __name__ == "__main__":
    main()
