import math
import struct
import wave
import os

SAMPLE_RATE = 44100

def create_drum_hit(kind, duration=0.2):
    num_samples = int(SAMPLE_RATE * duration)
    samples = []
    for i in range(num_samples):
        t = i / SAMPLE_RATE
        if kind == "kick":
            env = math.exp(-t * 35)
            pitch = 130 * math.exp(-t * 38) + 48
            val = math.sin(2 * math.pi * pitch * t) * env * 0.9
        elif kind == "snare":
            env = math.exp(-t * 28)
            noise = (math.sin(i * 1234.567) % 2 - 1) * 0.6
            snap = math.sin(2 * math.pi * 200 * t) * 0.4
            val = (noise + snap) * env * 0.65
        elif kind == "hat":
            env = math.exp(-t * 85)
            noise = (math.sin(i * 9876.543) % 2 - 1)
            val = noise * env * 0.28
        else:
            val = 0
        samples.append(val)
    return samples

def generate_bgm_muse(total_duration=45.0, output_path="audio_muse/bgm_muse.wav"):
    total_samples = int(SAMPLE_RATE * total_duration)
    mix = [0.0] * total_samples

    bpm = 124
    beat_sec = 60.0 / bpm
    bar_sec = beat_sec * 4

    # Tech chords: Em9, Cmaj7, G, Dadd9
    # Em9: E3, G3, B3, D4, F#4
    # Cmaj7: C3, E3, G3, B3
    # G: G2, D3, G3, B3
    # D: D3, A3, D4, F#4
    chord_prog = [
        [164.81, 196.00, 246.94, 293.66, 369.99],
        [130.81, 164.81, 196.00, 246.94],
        [98.00, 146.83, 196.00, 246.94],
        [146.83, 220.00, 293.66, 369.99],
    ]
    bass_notes = [82.41, 65.41, 49.00, 73.42] # E2, C2, G1, D2

    num_bars = int(math.ceil(total_duration / bar_sec))

    kick = create_drum_hit("kick", 0.22)
    snare = create_drum_hit("snare", 0.22)
    hat = create_drum_hit("hat", 0.08)

    for bar in range(num_bars):
        bar_start = int(bar * bar_sec * SAMPLE_RATE)
        chord = chord_prog[bar % len(chord_prog)]
        bass_freq = bass_notes[bar % len(bass_notes)]

        # Synths / Arp / Pads
        for f in chord:
            for i in range(int(bar_sec * SAMPLE_RATE)):
                idx = bar_start + i
                if idx >= total_samples:
                    break
                t = i / SAMPLE_RATE
                # Electronic sidechain pumping effect (duck on each beat)
                beat_phase = (t % beat_sec) / beat_sec
                pump = min(1.0, 0.3 + 0.7 * math.pow(beat_phase, 0.7))
                env = min(1.0, t * 8.0) * min(1.0, (bar_sec - t) * 8.0)
                # Soft saw/sine blend
                val = (math.sin(2 * math.pi * f * t) * 0.7 + math.sin(4 * math.pi * f * t) * 0.2) * 0.04 * env * pump
                mix[idx] += val

        # Arpeggio accent (16th notes)
        for step in range(16):
            arp_note = chord[step % len(chord)] * 2
            step_start = bar_start + int(step * (beat_sec / 4) * SAMPLE_RATE)
            step_len = int((beat_sec / 4) * 0.7 * SAMPLE_RATE)
            for i in range(step_len):
                idx = step_start + i
                if idx >= total_samples:
                    break
                t = i / SAMPLE_RATE
                arp_env = math.exp(-t * 22)
                val = math.sin(2 * math.pi * arp_note * t) * 0.02 * arp_env
                mix[idx] += val

        # Bass line (driving 8th notes)
        for b_step in range(8):
            b_start = bar_start + int(b_step * (beat_sec / 2) * SAMPLE_RATE)
            b_len = int((beat_sec / 2) * 0.85 * SAMPLE_RATE)
            for i in range(b_len):
                idx = b_start + i
                if idx >= total_samples:
                    break
                t = i / SAMPLE_RATE
                b_env = math.exp(-t * 8)
                val = (math.sin(2 * math.pi * bass_freq * t) + 0.4 * math.sin(4 * math.pi * bass_freq * t)) * 0.10 * b_env
                mix[idx] += val

        # Drums: 4-on-the-floor kick, snare on 2 & 4, 16th hats
        for beat in range(4):
            # Kick
            k_start = bar_start + int(beat * beat_sec * SAMPLE_RATE)
            for i, s in enumerate(kick):
                if k_start + i < total_samples:
                    mix[k_start + i] += s

            # Snare on 2 and 4 (beat indices 1 and 3)
            if beat in (1, 3):
                s_start = bar_start + int(beat * beat_sec * SAMPLE_RATE)
                for i, s in enumerate(snare):
                    if s_start + i < total_samples:
                        mix[s_start + i] += s

            # Hats on 16th
            for h in range(4):
                h_start = bar_start + int((beat + h * 0.25) * beat_sec * SAMPLE_RATE)
                h_vol = 1.0 if h % 2 == 1 else 0.7
                for i, s in enumerate(hat):
                    if h_start + i < total_samples:
                        mix[h_start + i] += s * h_vol

    # Master normalize and fade out last 2 seconds
    fade_len = int(2.0 * SAMPLE_RATE)
    for i in range(fade_len):
        idx = total_samples - fade_len + i
        if 0 <= idx < total_samples:
            mix[idx] *= (fade_len - i) / fade_len

    max_val = max(abs(s) for s in mix)
    norm = 0.85 / (max_val if max_val > 0 else 1.0)
    int_samples = [int(max(-32768, min(32767, s * norm * 32767))) for s in mix]

    os.makedirs(os.path.dirname(output_path), exist_ok=True)
    with wave.open(output_path, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(SAMPLE_RATE)
        data = struct.pack(f"<{len(int_samples)}h", *int_samples)
        wf.writeframes(data)
    print(f"Generated BGM: {output_path} ({total_duration:.1f}s, {len(data)} bytes)")

if __name__ == "__main__":
    generate_bgm_muse(45.0, "accgiare-clone/scripts/video-gen-muse/audio_muse/bgm_muse.wav")
