import json
import os
import shutil
import subprocess

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
CLIPS_DIR = os.path.join(BASE_DIR, "clips_muse_v3")
AUDIO_DIR = os.path.join(BASE_DIR, "audio_muse_v3")
BUILD_DIR = os.path.join(BASE_DIR, "build_muse_v3")
os.makedirs(BUILD_DIR, exist_ok=True)

OUT_PUBLIC = os.path.abspath(os.path.join(BASE_DIR, "../../public/videos/muse-ai-promo-v3-capygo.mp4"))
OUT_ROOT = os.path.abspath(os.path.join(BASE_DIR, "../../../muse-ai-promo-v3-capygo.mp4"))

with open(os.path.join(AUDIO_DIR, "scenes_meta.json"), "r", encoding="utf-8") as f:
    scenes_meta = json.load(f)

TRANSITION_DUR = 0.4
TRANSITIONS = [
    "slideleft",  # scene1 -> scene2
    "circleopen", # scene2 -> scene3
    "smoothleft", # scene3 -> scene4
    "wipeleft",   # scene4 -> scene5
]

def get_duration(filepath):
    cmd = [
        "ffprobe", "-v", "error",
        "-show_entries", "format=duration",
        "-of", "default=noprint_wrappers=1:nokey=1",
        filepath
    ]
    return float(subprocess.check_output(cmd).decode().strip())

def assemble():
    print("=== Step 1: Muxing each scene with padded voiceover (Version 3) ===")
    scene_clips = []

    for sc in scenes_meta:
        sc_id = sc["id"]
        video_in = os.path.join(CLIPS_DIR, f"{sc_id}.mp4")
        voice_in = os.path.join(AUDIO_DIR, f"{sc_id}.mp3")

        vid_dur = get_duration(video_in)
        muxed_clip = os.path.join(BUILD_DIR, f"{sc_id}_muxed.mp4")

        print(f"Preparing {sc_id} (video: {vid_dur:.2f}s, voice: {sc['duration']:.2f}s)...")

        af_expr = f"adelay=150|150,apad=whole_dur={vid_dur}"
        cmd_mux = [
            "ffmpeg", "-y",
            "-i", video_in,
            "-i", voice_in,
            "-filter_complex", f"[1:a]{af_expr}[aout]",
            "-map", "0:v",
            "-map", "[aout]",
            "-c:v", "copy",
            "-c:a", "aac", "-b:a", "192k",
            "-t", str(vid_dur),
            muxed_clip
        ]
        subprocess.run(cmd_mux, check=True)
        dur = get_duration(muxed_clip)
        print(f"  ✓ Muxed: {muxed_clip} ({dur:.2f}s)")
        scene_clips.append((muxed_clip, dur))

    print("\n=== Step 2: Building FFmpeg xfade filter complex for cinematic transitions ===")
    inputs_args = []
    for c_path, _ in scene_clips:
        inputs_args.extend(["-i", c_path])

    v_filter_parts = []
    a_filter_parts = []

    current_offset = scene_clips[0][1] - TRANSITION_DUR
    prev_v = "0:v"
    prev_a = "0:a"

    for i in range(1, len(scene_clips)):
        curr_clip_path, curr_dur = scene_clips[i]
        trans_name = TRANSITIONS[i - 1]
        out_v = f"v{i}"
        out_a = f"a{i}"

        v_filter_parts.append(
            f"[{prev_v}][{i}:v]xfade=transition={trans_name}:duration={TRANSITION_DUR}:offset={current_offset:.3f}[{out_v}]"
        )
        a_filter_parts.append(
            f"[{prev_a}][{i}:a]acrossfade=d={TRANSITION_DUR}:c1=tri:c2=tri[{out_a}]"
        )

        current_offset = current_offset + curr_dur - TRANSITION_DUR
        prev_v = out_v
        prev_a = out_a

    final_v = prev_v
    final_a = prev_a
    filter_complex_str = ";".join(v_filter_parts + a_filter_parts)

    trans_mp4 = os.path.join(BUILD_DIR, "video_transitions.mp4")
    cmd_trans = [
        "ffmpeg", "-y",
        *inputs_args,
        "-filter_complex", filter_complex_str,
        "-map", f"[{final_v}]",
        "-map", f"[{final_a}]",
        "-c:v", "libx264", "-preset", "fast", "-crf", "18",
        "-pix_fmt", "yuv420p",
        "-c:a", "aac", "-b:a", "192k",
        trans_mp4
    ]
    print(f"Executing transition render ({len(scene_clips)} scenes)...")
    subprocess.run(cmd_trans, check=True)
    trans_dur = get_duration(trans_mp4)
    print(f"  ✓ Transitions rendered: {trans_mp4} ({trans_dur:.2f}s)")

    print("\n=== Step 3: Mixing Background Music (Cyberpunk Synth Beat) ===")
    bgm_wav = os.path.join(AUDIO_DIR, "bgm_muse.wav")

    final_temp = os.path.join(BUILD_DIR, "final_master.mp4")

    # Duck BGM to 0.12, voice at 1.15, fade out audio at end
    fade_start = max(0, trans_dur - 1.5)
    amix_filter = (
        f"[1:a]volume=0.12,afade=t=out:st={fade_start:.2f}:d=1.5[bgm];"
        f"[0:a]volume=1.15[voice];"
        f"[voice][bgm]amix=inputs=2:duration=first:dropout_transition=2[aout]"
    )

    cmd_mix = [
        "ffmpeg", "-y",
        "-i", trans_mp4,
        "-i", bgm_wav,
        "-filter_complex", amix_filter,
        "-map", "0:v",
        "-map", "[aout]",
        "-c:v", "copy",
        "-c:a", "aac", "-b:a", "192k",
        "-shortest",
        final_temp
    ]
    subprocess.run(cmd_mix, check=True)
    final_dur = get_duration(final_temp)
    print(f"  ✓ Master video created: {final_temp} ({final_dur:.2f}s)")

    print("\n=== Step 4: Exporting to Public and Root locations ===")
    os.makedirs(os.path.dirname(OUT_PUBLIC), exist_ok=True)
    shutil.copyfile(final_temp, OUT_PUBLIC)
    print(f"  ✓ Saved to Web Public: {OUT_PUBLIC} ({os.path.getsize(OUT_PUBLIC)} bytes)")

    shutil.copyfile(final_temp, OUT_ROOT)
    print(f"  ✓ Saved to Project Root: {OUT_ROOT} ({os.path.getsize(OUT_ROOT)} bytes)")

    print("\n🎉 Promo video for Muse AI (Version 3) completed successfully!")

if __name__ == "__main__":
    assemble()
