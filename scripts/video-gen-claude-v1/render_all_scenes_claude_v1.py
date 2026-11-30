import base64
import json
import os
import shutil
import subprocess
import time
from playwright.sync_api import sync_playwright

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
PUBLIC_DIR = os.path.abspath(os.path.join(BASE_DIR, "../../public"))
AUDIO_DIR = os.path.join(BASE_DIR, "audio_claude_v1")
CLIPS_DIR = os.path.join(BASE_DIR, "clips_claude_v1")
RECORD_TMP = os.path.join(BASE_DIR, "tmp_recordings_claude_v1")

os.makedirs(CLIPS_DIR, exist_ok=True)
os.makedirs(RECORD_TMP, exist_ok=True)

with open(os.path.join(AUDIO_DIR, "scenes_meta.json"), "r", encoding="utf-8") as f:
    scenes_meta = json.load(f)

def get_base64_img(rel_path):
    full_path = os.path.join(PUBLIC_DIR, rel_path.replace("/", os.sep))
    if os.path.exists(full_path):
        with open(full_path, "rb") as f:
            b64 = base64.b64encode(f.read()).decode()
            ext = os.path.splitext(full_path)[1].lower().replace(".", "")
            if ext == "jpg": ext = "jpeg"
            return f"data:image/{ext};base64,{b64}"
    return ""

AVATAR_B64 = get_base64_img("brand/capygo-avatar-v1.png")
CLAUDE_IMG_B64 = get_base64_img("claude-capygo-v1.png")

COMMON_CSS_CLAUDE_V1 = """
@import url('https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;600;700;800;900&family=JetBrains+Mono:wght@600;700;800&family=Orbitron:wght@700;900&display=swap');

* { box-sizing: border-box; margin: 0; padding: 0; }
body {
  width: 1080px;
  height: 1920px;
  background: #080b12;
  color: #ffffff;
  font-family: 'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, sans-serif;
  position: relative;
  overflow: hidden;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
}

/* Cyber Terminal Ambient Background */
.bg-glow-amber {
  position: absolute;
  width: 900px;
  height: 900px;
  border-radius: 50%;
  background: radial-gradient(circle, rgba(217, 119, 6, 0.3) 0%, transparent 70%);
  top: 18%;
  left: 50%;
  transform: translate(-50%, -50%);
  z-index: 0;
  filter: blur(90px);
  animation: pulseAmber 4s infinite alternate ease-in-out;
}

.bg-glow-green {
  position: absolute;
  width: 850px;
  height: 850px;
  border-radius: 50%;
  background: radial-gradient(circle, rgba(16, 185, 129, 0.25) 0%, transparent 70%);
  bottom: 18%;
  right: -50px;
  z-index: 0;
  filter: blur(85px);
  animation: pulseGreen 5s infinite alternate ease-in-out;
}

.bg-terminal-grid {
  position: absolute;
  inset: 0;
  background-image: 
    linear-gradient(rgba(16, 185, 129, 0.06) 1px, transparent 1px),
    linear-gradient(90deg, rgba(16, 185, 129, 0.06) 1px, transparent 1px);
  background-size: 50px 50px;
  z-index: 1;
  pointer-events: none;
}

@keyframes pulseAmber {
  0% { transform: translate(-50%, -50%) scale(0.9); opacity: 0.8; }
  100% { transform: translate(-50%, -50%) scale(1.15); opacity: 1; }
}

@keyframes pulseGreen {
  0% { transform: scale(0.85); opacity: 0.7; }
  100% { transform: scale(1.2); opacity: 1; }
}

/* Header bar */
.header-bar {
  position: relative;
  z-index: 30;
  padding: 60px 50px 15px;
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.brand-pill {
  display: flex;
  align-items: center;
  gap: 16px;
  background: rgba(255, 255, 255, 0.08);
  backdrop-filter: blur(16px);
  padding: 10px 26px 10px 14px;
  border-radius: 50px;
  border: 1px solid rgba(217, 119, 6, 0.4);
}

.brand-avatar {
  width: 52px;
  height: 52px;
  border-radius: 50%;
  border: 2px solid #d97706;
  object-fit: cover;
}

.brand-name {
  font-size: 26px;
  font-weight: 900;
  letter-spacing: -0.5px;
  background: linear-gradient(135deg, #ffffff 40%, #fbbf24 100%);
  -webkit-background-clip: text;
  -webkit-text-fill-color: transparent;
}

.brand-sub {
  font-size: 14px;
  color: #fbbf24;
  font-weight: 800;
  letter-spacing: 0.5px;
}

.header-tag {
  background: rgba(16, 185, 129, 0.15);
  border: 1px solid #10b981;
  color: #34d399;
  padding: 10px 22px;
  border-radius: 40px;
  font-size: 17px;
  font-weight: 800;
  font-family: 'JetBrains Mono', monospace;
}

/* Footer Subtitles */
.footer-caption-box {
  position: relative;
  z-index: 30;
  padding: 15px 50px 75px;
  text-align: center;
}

.caption-pill {
  display: inline-block;
  background: rgba(10, 14, 23, 0.92);
  backdrop-filter: blur(20px);
  border: 2px solid rgba(217, 119, 6, 0.5);
  padding: 20px 36px;
  border-radius: 30px;
  font-size: 28px;
  font-weight: 800;
  line-height: 1.45;
  color: #ffffff;
  box-shadow: 0 15px 45px rgba(0, 0, 0, 0.7);
  max-width: 980px;
}

.caption-amber {
  color: #fbbf24;
  font-weight: 900;
  text-shadow: 0 0 16px rgba(251, 191, 36, 0.6);
}

.caption-green {
  color: #34d399;
  font-weight: 900;
  text-shadow: 0 0 16px rgba(52, 211, 153, 0.6);
}

.caption-red {
  color: #f87171;
  font-weight: 900;
}
"""

def get_html_scene_1():
    return f"""<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<style>
{COMMON_CSS_CLAUDE_V1}

.scene-container {{
  position: relative;
  z-index: 10;
  padding: 10px 50px;
  display: flex;
  flex-direction: column;
  align-items: center;
  flex: 1;
  justify-content: center;
}}

.alert-badge {{
  background: #ef4444;
  color: #ffffff;
  font-family: 'JetBrains Mono', monospace;
  font-size: 19px;
  font-weight: 800;
  padding: 10px 28px;
  border-radius: 30px;
  margin-bottom: 20px;
  box-shadow: 0 0 30px rgba(239, 68, 68, 0.6);
  animation: flashRed 1s infinite alternate;
}}

@keyframes flashRed {{
  0% {{ transform: scale(0.97); opacity: 0.85; }}
  100% {{ transform: scale(1.03); opacity: 1; }}
}}

.headline-text {{
  font-size: 52px;
  font-weight: 900;
  text-align: center;
  line-height: 1.15;
  letter-spacing: -1.5px;
  margin-bottom: 25px;
}}

.headline-red {{
  background: linear-gradient(135deg, #f87171, #ef4444);
  -webkit-background-clip: text;
  -webkit-text-fill-color: transparent;
  display: block;
}}

/* IDE Window Mockup */
.ide-window {{
  width: 100%;
  max-width: 940px;
  background: #0d121f;
  border: 2px solid #ef4444;
  border-radius: 24px;
  overflow: hidden;
  box-shadow: 0 20px 50px rgba(0, 0, 0, 0.8), 0 0 35px rgba(239, 68, 68, 0.25);
  margin-bottom: 25px;
}}

.ide-header {{
  background: #151b2c;
  padding: 14px 20px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  border-bottom: 1px solid rgba(255, 255, 255, 0.1);
}}

.ide-dots {{
  display: flex;
  gap: 8px;
}}

.dot {{ width: 12px; height: 12px; border-radius: 50%; }}
.dot-red {{ background: #ef4444; }}
.dot-yellow {{ background: #f59e0b; }}
.dot-green {{ background: #10b981; }}

.ide-tab {{
  font-family: 'JetBrains Mono', monospace;
  font-size: 15px;
  color: #94a3b8;
  background: #0d121f;
  padding: 6px 18px;
  border-radius: 8px;
  border-bottom: 2px solid #38bdf8;
}}

.ide-body {{
  padding: 24px 28px;
  display: flex;
  flex-direction: column;
  gap: 16px;
}}

.code-mock {{
  font-family: 'JetBrains Mono', monospace;
  font-size: 18px;
  line-height: 1.6;
  color: #94a3b8;
}}

.code-keyword {{ color: #c084fc; font-weight: 700; }}
.code-func {{ color: #38bdf8; }}
.code-str {{ color: #4ade80; }}

/* Red Error Banner inside IDE */
.error-box {{
  background: rgba(239, 68, 68, 0.2);
  border: 2px solid #ef4444;
  border-radius: 16px;
  padding: 18px 24px;
  display: flex;
  align-items: center;
  gap: 18px;
  animation: glitchShake 0.4s 1.5s ease-in-out infinite alternate;
}}

@keyframes glitchShake {{
  0% {{ transform: translateX(-3px); }}
  100% {{ transform: translateX(3px); }}
}}

.error-icon {{ font-size: 38px; }}

.error-title {{
  font-size: 22px;
  font-weight: 900;
  color: #fca5a5;
  font-family: 'JetBrains Mono', monospace;
}}

.error-desc {{
  font-size: 16px;
  color: #fecaca;
  margin-top: 4px;
}}

/* Character Reaction Stage */
.coder-stage {{
  display: flex;
  align-items: center;
  gap: 20px;
  width: 100%;
  max-width: 940px;
  background: rgba(255, 255, 255, 0.06);
  border: 1px solid rgba(255, 255, 255, 0.15);
  border-radius: 20px;
  padding: 16px 24px;
}}

.coder-avatar {{
  width: 70px;
  height: 70px;
  border-radius: 50%;
  border: 2px solid #fbbf24;
  object-fit: cover;
}}

.coder-speech {{
  font-size: 20px;
  font-weight: 800;
  color: #fde68a;
}}
</style>
</head>
<body>
  <div class="bg-glow-amber"></div>
  <div class="bg-glow-green"></div>
  <div class="bg-terminal-grid"></div>

  <div class="header-bar">
    <div class="brand-pill">
      <img src="{AVATAR_B64}" class="brand-avatar">
      <div>
        <div class="brand-name">CapyGo</div>
        <div class="brand-sub">capygo.id.vn</div>
      </div>
    </div>
    <div class="header-tag">&gt; CLAUDE_API_SOLUTIONS</div>
  </div>

  <div class="scene-container">
    <div class="alert-badge">
      ⚠️ ERROR 429: RATE LIMIT EXCEEDED
    </div>

    <h1 class="headline-text">
      ĐANG CÀY DEADLINE GẤP GÁP
      <span class="headline-red">BỖNG BỊ KHÓA CHỜ 5 TIẾNG?!</span>
    </h1>

    <div class="ide-window">
      <div class="ide-header">
        <div class="ide-dots">
          <div class="dot dot-red"></div>
          <div class="dot dot-yellow"></div>
          <div class="dot dot-green"></div>
        </div>
        <div class="ide-tab">cursor_agent.ts • Claude 3.5 Sonnet</div>
        <div style="font-family:'JetBrains Mono'; font-size:13px; color:#ef4444">PAUSED</div>
      </div>

      <div class="ide-body">
        <div class="code-mock">
          <span class="code-keyword">async function</span> <span class="code-func">generateFullStackApp</span>() {{<br>
          &nbsp;&nbsp;<span class="code-keyword">const</span> ai = <span class="code-keyword">new</span> <span class="code-func">ClaudeModel</span>({{ rateLimit: <span class="code-str">"exhausted"</span> }});
        </div>

        <div class="error-box">
          <div class="error-icon">🛑</div>
          <div>
            <div class="error-title">CLAUDE PRO 5-HOUR LIMIT REACHED</div>
            <div class="error-desc">Vui lòng chờ 4 giờ 59 phút nữa để tiếp tục chat!</div>
          </div>
        </div>
      </div>
    </div>

    <div class="coder-stage">
      <img src="{AVATAR_B64}" class="coder-avatar">
      <div class="coder-speech">
        Hết cứu rồi! Đang chạy deadline gấp mà bị chặn 5 tiếng? ĐÃ CÓ CAPYGO! 🚀
      </div>
    </div>
  </div>

  <div class="footer-caption-box">
    <div class="caption-pill">
      "Đang làm việc gấp mà bị chặn <span class="caption-red">năm tiếng đồng hồ</span>? Đừng lo, đã có <span class="caption-amber">CapyGo</span>!"
    </div>
  </div>
</body>
</html>"""

def get_html_scene_2():
    return f"""<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<style>
{COMMON_CSS_CLAUDE_V1}

.scene-container {{
  position: relative;
  z-index: 10;
  padding: 10px 50px;
  display: flex;
  flex-direction: column;
  align-items: center;
  flex: 1;
  justify-content: center;
}}

.solution-tag {{
  background: linear-gradient(90deg, #10b981, #06b6d4);
  color: #080b12;
  font-family: 'JetBrains Mono', monospace;
  font-size: 19px;
  font-weight: 900;
  padding: 10px 28px;
  border-radius: 30px;
  margin-bottom: 20px;
  box-shadow: 0 0 30px rgba(16, 185, 129, 0.6);
}}

.headline-text {{
  font-size: 50px;
  font-weight: 900;
  text-align: center;
  line-height: 1.15;
  letter-spacing: -1.5px;
  margin-bottom: 25px;
}}

.headline-green {{
  background: linear-gradient(135deg, #34d399, #10b981);
  -webkit-background-clip: text;
  -webkit-text-fill-color: transparent;
  display: block;
}}

/* Token Gauge Card */
.token-gauge-card {{
  width: 100%;
  max-width: 940px;
  background: rgba(13, 18, 31, 0.92);
  border: 2px solid #10b981;
  border-radius: 28px;
  padding: 28px 36px;
  box-shadow: 0 20px 60px rgba(0, 0, 0, 0.8), 0 0 40px rgba(16, 185, 129, 0.25);
  margin-bottom: 24px;
}}

.gauge-header {{
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 18px;
}}

.gauge-title {{
  font-size: 22px;
  font-weight: 900;
  color: #ffffff;
  display: flex;
  align-items: center;
  gap: 10px;
}}

.api-key-pill {{
  background: rgba(251, 191, 36, 0.15);
  border: 1px solid #fbbf24;
  color: #fbbf24;
  font-family: 'JetBrains Mono', monospace;
  font-size: 16px;
  font-weight: 800;
  padding: 6px 16px;
  border-radius: 20px;
}}

/* Big Token Counter Display */
.token-big-display {{
  background: #080b12;
  border: 2px solid rgba(16, 185, 129, 0.5);
  border-radius: 20px;
  padding: 22px;
  text-align: center;
  margin-bottom: 20px;
}}

.token-digits {{
  font-family: 'Orbitron', monospace;
  font-size: 54px;
  font-weight: 900;
  color: #34d399;
  text-shadow: 0 0 25px rgba(52, 211, 153, 0.8);
  letter-spacing: 2px;
}}

.token-sub {{
  font-size: 16px;
  color: #94a3b8;
  font-weight: 700;
  margin-top: 6px;
}}

/* IDE Compatibility row */
.ide-compat-row {{
  display: flex;
  align-items: center;
  justify-content: space-around;
  background: rgba(255, 255, 255, 0.05);
  border-radius: 16px;
  padding: 14px;
}}

.compat-item {{
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 18px;
  font-weight: 800;
  color: #cbd5e1;
}}

.compat-icon {{ color: #10b981; font-weight: 900; }}
</style>
</head>
<body>
  <div class="bg-glow-amber"></div>
  <div class="bg-glow-green"></div>
  <div class="bg-terminal-grid"></div>

  <div class="header-bar">
    <div class="brand-pill">
      <img src="{AVATAR_B64}" class="brand-avatar">
      <div>
        <div class="brand-name">CapyGo</div>
        <div class="brand-sub">capygo.id.vn</div>
      </div>
    </div>
    <div class="header-tag">&gt; UNLIMITED_TOKENS</div>
  </div>

  <div class="scene-container">
    <div class="solution-tag">
      ⚡ GIẢI PHÁP API KEY CLAUDE CHÍNH HÃNG
    </div>

    <h1 class="headline-text">
      SỞ HỮU TỪ 10M ĐẾN 100M TOKEN
      <span class="headline-green">CÀY CODE XUYÊN ĐÊM KHÔNG LO BỊ CHẶN!</span>
    </h1>

    <div class="token-gauge-card">
      <div class="gauge-header">
        <div class="gauge-title">
          <span>🔑</span> KHÓA API CLAUDE MIRAI
        </div>
        <div class="api-key-pill">sk-ant-api03...</div>
      </div>

      <div class="token-big-display">
        <div class="token-digits">100.000.000</div>
        <div class="token-sub">DUNG LƯỢNG TOKEN CỰC ĐẠI CHO LẬP TRÌNH VIÊN</div>
      </div>

      <div class="ide-compat-row">
        <div class="compat-item"><span class="compat-icon">✓</span> Cursor IDE</div>
        <div class="compat-item"><span class="compat-icon">✓</span> VS Code (Cline)</div>
        <div class="compat-item"><span class="compat-icon">✓</span> Cherry Studio</div>
        <div class="compat-item"><span class="compat-icon">✓</span> NextChat</div>
      </div>
    </div>
  </div>

  <div class="footer-caption-box">
    <div class="caption-pill">
      "Tại <span class="caption-amber">CapyGo</span>, có sẵn từ <span class="caption-green">mười triệu đến một trăm triệu token</span> dùng ngay!"
    </div>
  </div>
</body>
</html>"""

def get_html_scene_3():
    return f"""<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<style>
{COMMON_CSS_CLAUDE_V1}

.scene-container {{
  position: relative;
  z-index: 10;
  padding: 10px 50px;
  display: flex;
  flex-direction: column;
  align-items: center;
  flex: 1;
  justify-content: center;
}}

.package-tag {{
  background: linear-gradient(90deg, #d97706, #fbbf24);
  color: #080b12;
  font-family: 'JetBrains Mono', monospace;
  font-size: 19px;
  font-weight: 900;
  padding: 10px 28px;
  border-radius: 30px;
  margin-bottom: 20px;
}}

.headline-text {{
  font-size: 50px;
  font-weight: 900;
  text-align: center;
  line-height: 1.15;
  letter-spacing: -1.5px;
  margin-bottom: 25px;
}}

.headline-amber {{
  background: linear-gradient(135deg, #fbbf24, #f59e0b);
  -webkit-background-clip: text;
  -webkit-text-fill-color: transparent;
  display: block;
}}

/* 3 Package Cards */
.cards-row {{
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 16px;
  width: 100%;
  max-width: 960px;
  margin-bottom: 24px;
}}

.pkg-card {{
  background: rgba(13, 18, 31, 0.9);
  border: 2px solid rgba(255, 255, 255, 0.15);
  border-radius: 22px;
  padding: 24px 16px;
  text-align: center;
  display: flex;
  flex-direction: column;
  align-items: center;
  box-shadow: 0 15px 35px rgba(0, 0, 0, 0.6);
  position: relative;
}}

.pkg-card.highlight {{
  border-color: #fbbf24;
  background: rgba(217, 119, 6, 0.15);
  transform: scale(1.04);
  box-shadow: 0 20px 45px rgba(251, 191, 36, 0.25);
}}

.pkg-tag {{
  position: absolute;
  top: 10px;
  right: 12px;
  background: #fbbf24;
  color: #080b12;
  font-size: 11px;
  font-weight: 900;
  padding: 3px 8px;
  border-radius: 8px;
}}

.pkg-icon {{ font-size: 38px; margin-bottom: 8px; }}

.pkg-tokens {{
  font-family: 'Orbitron', monospace;
  font-size: 26px;
  font-weight: 900;
  color: #ffffff;
  margin-bottom: 4px;
}}

.pkg-time {{
  font-size: 14px;
  color: #94a3b8;
  margin-bottom: 14px;
}}

.pkg-price {{
  font-family: 'JetBrains Mono', monospace;
  font-size: 28px;
  font-weight: 900;
  color: #fbbf24;
}}

/* Model Support Banner */
.models-banner {{
  width: 100%;
  max-width: 960px;
  background: rgba(16, 185, 129, 0.12);
  border: 1px solid #10b981;
  border-radius: 20px;
  padding: 16px 26px;
  display: flex;
  align-items: center;
  justify-content: space-between;
}}

.model-pill {{
  background: rgba(0, 0, 0, 0.4);
  border: 1px solid rgba(255, 255, 255, 0.2);
  padding: 6px 16px;
  border-radius: 12px;
  font-family: 'JetBrains Mono', monospace;
  font-size: 15px;
  font-weight: 800;
  color: #34d399;
}}
</style>
</head>
<body>
  <div class="bg-glow-amber"></div>
  <div class="bg-glow-green"></div>
  <div class="bg-terminal-grid"></div>

  <div class="header-bar">
    <div class="brand-pill">
      <img src="{AVATAR_B64}" class="brand-avatar">
      <div>
        <div class="brand-name">CapyGo</div>
        <div class="brand-sub">capygo.id.vn</div>
      </div>
    </div>
    <div class="header-tag">&gt; FLEXIBLE_PRICING</div>
  </div>

  <div class="scene-container">
    <div class="package-tag">
      💰 CÁC GÓI TOKEN CLAUDE SIÊU TIẾT KIỆM
    </div>

    <h1 class="headline-text">
      ĐA DẠNG CÁC GÓI LINH HOẠT
      <span class="headline-amber">GIÁ SIÊU HỜI CHỈ TỪ 29.000Đ!</span>
    </h1>

    <div class="cards-row">
      <!-- 10M -->
      <div class="pkg-card highlight">
        <div class="pkg-tag">PHỔ BIẾN</div>
        <div class="pkg-icon">⚡</div>
        <div class="pkg-tokens">10M TOKEN</div>
        <div class="pkg-time">Thời hạn: 1 Ngày</div>
        <div class="pkg-price">29.000đ</div>
      </div>

      <!-- 50M -->
      <div class="pkg-card">
        <div class="pkg-icon">🚀</div>
        <div class="pkg-tokens">50M TOKEN</div>
        <div class="pkg-time">Thời hạn: 2 Ngày</div>
        <div class="pkg-price">89.000đ</div>
      </div>

      <!-- 100M -->
      <div class="pkg-card">
        <div class="pkg-icon">👑</div>
        <div class="pkg-tokens">100M TOKEN</div>
        <div class="pkg-time">Thời hạn: 3 Ngày</div>
        <div class="pkg-price">139.000đ</div>
      </div>
    </div>

    <div class="models-banner">
      <div style="font-weight:800; font-size:18px">Model hỗ trợ:</div>
      <div class="model-pill">⚡ claude-sonnet-5</div>
      <div class="model-pill">👑 claude-opus-5</div>
      <div class="model-pill">🚀 claude-fable-5</div>
    </div>
  </div>

  <div class="footer-caption-box">
    <div class="caption-pill">
      "Đầy đủ các gói tài nguyên từ nhỏ đến lớn, giá chỉ <span class="caption-amber">từ 29.000đ</span>!"
    </div>
  </div>
</body>
</html>"""

def get_html_scene_4():
    return f"""<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<style>
{COMMON_CSS_CLAUDE_V1}

.scene-container {{
  position: relative;
  z-index: 10;
  padding: 10px 50px;
  display: flex;
  flex-direction: column;
  align-items: center;
  flex: 1;
  justify-content: center;
}}

.speed-tag {{
  background: linear-gradient(90deg, #10b981, #06b6d4);
  color: #080b12;
  font-family: 'JetBrains Mono', monospace;
  font-size: 19px;
  font-weight: 900;
  padding: 10px 28px;
  border-radius: 30px;
  margin-bottom: 20px;
}}

.headline-text {{
  font-size: 52px;
  font-weight: 900;
  text-align: center;
  line-height: 1.15;
  letter-spacing: -1.5px;
  margin-bottom: 25px;
}}

.headline-green {{
  background: linear-gradient(135deg, #34d399, #10b981);
  -webkit-background-clip: text;
  -webkit-text-fill-color: transparent;
  display: block;
}}

/* Auto speed box */
.speed-box {{
  width: 100%;
  max-width: 920px;
  background: rgba(13, 18, 31, 0.92);
  border: 2px solid #10b981;
  border-radius: 28px;
  padding: 30px 40px;
  display: flex;
  align-items: center;
  justify-content: space-around;
  box-shadow: 0 20px 50px rgba(0, 0, 0, 0.7);
  margin-bottom: 24px;
}}

.speed-timer {{
  text-align: center;
}}

.timer-digits {{
  font-family: 'Orbitron', monospace;
  font-size: 64px;
  font-weight: 900;
  color: #34d399;
  text-shadow: 0 0 25px rgba(52, 211, 153, 0.8);
}}

.timer-sub {{
  font-size: 16px;
  color: #94a3b8;
  font-weight: 700;
  margin-top: 6px;
}}

.divider-vert {{
  width: 2px;
  height: 90px;
  background: rgba(255, 255, 255, 0.15);
}}

.perks-list {{
  display: flex;
  flex-direction: column;
  gap: 14px;
}}

.perk-row {{
  display: flex;
  align-items: center;
  gap: 14px;
  font-size: 20px;
  font-weight: 800;
  color: #ffffff;
}}

.perk-check {{ color: #10b981; font-size: 24px; }}
</style>
</head>
<body>
  <div class="bg-glow-amber"></div>
  <div class="bg-glow-green"></div>
  <div class="bg-terminal-grid"></div>

  <div class="header-bar">
    <div class="brand-pill">
      <img src="{AVATAR_B64}" class="brand-avatar">
      <div>
        <div class="brand-name">CapyGo</div>
        <div class="brand-sub">capygo.id.vn</div>
      </div>
    </div>
    <div class="header-tag">&gt; INSTANT_DELIVERY</div>
  </div>

  <div class="scene-container">
    <div class="speed-tag">
      ⚡ TỰ ĐỘNG HÓA 24/7 · BẢO HÀNH TRỌN GÓI
    </div>

    <h1 class="headline-text">
      KÍCH HOẠT TỰ ĐỘNG SAU 1 PHÚT
      <span class="headline-green">BẢO HÀNH ĐỦ TOKEN UY TÍN 100%!</span>
    </h1>

    <div class="speed-box">
      <div class="speed-timer">
        <div class="timer-digits">01:00</div>
        <div class="timer-sub">⚡ KÍCH HOẠT SIÊU TỐC</div>
      </div>

      <div class="divider-vert"></div>

      <div class="perks-list">
        <div class="perk-row">
          <span class="perk-check">✓</span>
          <span>Thanh toán quét QR tự động</span>
        </div>
        <div class="perk-row">
          <span class="perk-check">✓</span>
          <span>Nhận mã redeem tức thì</span>
        </div>
        <div class="perk-row">
          <span class="perk-check">✓</span>
          <span>Bảo hành đủ số lượng token</span>
        </div>
      </div>
    </div>
  </div>

  <div class="footer-caption-box">
    <div class="caption-pill">
      "Hệ thống tự động kích hoạt sau một phút, bảo hành trọn vẹn <span class="caption-green">đủ số lượng token</span> uy tín!"
    </div>
  </div>
</body>
</html>"""

def get_html_scene_5():
    return f"""<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<style>
{COMMON_CSS_CLAUDE_V1}

.scene-container {{
  position: relative;
  z-index: 10;
  padding: 10px 50px;
  display: flex;
  flex-direction: column;
  align-items: center;
  flex: 1;
  justify-content: center;
}}

.cta-tag {{
  background: linear-gradient(90deg, #d97706, #fbbf24);
  color: #080b12;
  font-family: 'JetBrains Mono', monospace;
  font-size: 19px;
  font-weight: 900;
  padding: 10px 28px;
  border-radius: 30px;
  margin-bottom: 20px;
  animation: pulseAmberBtn 1.3s infinite alternate;
}}

@keyframes pulseAmberBtn {{
  0% {{ transform: scale(0.97); }}
  100% {{ transform: scale(1.04); }}
}}

.headline-text {{
  font-size: 54px;
  font-weight: 900;
  text-align: center;
  line-height: 1.15;
  letter-spacing: -1.5px;
  margin-bottom: 25px;
}}

.headline-amber {{
  background: linear-gradient(135deg, #fbbf24, #f59e0b);
  -webkit-background-clip: text;
  -webkit-text-fill-color: transparent;
  display: block;
}}

/* Action Box */
.action-box {{
  width: 100%;
  max-width: 900px;
  background: rgba(13, 18, 31, 0.94);
  border: 2px solid #fbbf24;
  border-radius: 32px;
  padding: 32px 40px;
  display: flex;
  flex-direction: column;
  align-items: center;
  box-shadow: 0 20px 60px rgba(0, 0, 0, 0.8), 0 0 45px rgba(217, 119, 6, 0.35);
  margin-bottom: 20px;
}}

.domain-pill {{
  background: rgba(16, 185, 129, 0.15);
  border: 2px solid #10b981;
  padding: 10px 32px;
  border-radius: 40px;
  font-size: 32px;
  font-weight: 900;
  color: #34d399;
  letter-spacing: 1px;
  margin-bottom: 20px;
  box-shadow: 0 0 30px rgba(16, 185, 129, 0.4);
}}

.cta-button {{
  width: 100%;
  max-width: 650px;
  background: linear-gradient(135deg, #fbbf24 0%, #d97706 100%);
  color: #080b12;
  font-size: 32px;
  font-weight: 900;
  text-align: center;
  padding: 22px;
  border-radius: 60px;
  box-shadow: 0 15px 45px rgba(217, 119, 6, 0.7);
  letter-spacing: 0.5px;
  margin-bottom: 18px;
}}

.features-row {{
  display: flex;
  gap: 14px;
  justify-content: center;
  flex-wrap: wrap;
}}

.feature-pill {{
  background: rgba(255, 255, 255, 0.08);
  border: 1px solid rgba(255, 255, 255, 0.15);
  padding: 6px 18px;
  border-radius: 20px;
  font-size: 16px;
  font-weight: 800;
  color: #cbd5e1;
}}
</style>
</head>
<body>
  <div class="bg-glow-amber"></div>
  <div class="bg-glow-green"></div>
  <div class="bg-terminal-grid"></div>

  <div class="header-bar">
    <div class="brand-pill">
      <img src="{AVATAR_B64}" class="brand-avatar">
      <div>
        <div class="brand-name">CapyGo</div>
        <div class="brand-sub">capygo.id.vn</div>
      </div>
    </div>
    <div class="header-tag">&gt; GET_STARTED</div>
  </div>

  <div class="scene-container">
    <div class="cta-tag">
      🔥 SỐ LƯỢNG TOKEN CÓ HẠN · MUA NGAY
    </div>

    <h1 class="headline-text">
      CÀY CODE KHÔNG GIỚI HẠN
      <span class="headline-amber">SỞ HỮU API CLAUDE NGAY HÔM NAY!</span>
    </h1>

    <div class="action-box">
      <div class="domain-pill">
        🌐 capygo.id.vn
      </div>

      <div class="cta-button">
        ⚡ SỞ HỮU API CLAUDE NGAY ⚡
      </div>

      <div class="features-row">
        <div class="feature-pill">✓ Giá từ 29.000đ</div>
        <div class="feature-pill">✓ 10M - 100M Token</div>
        <div class="feature-pill">✓ Tích hợp Cursor / VS Code</div>
        <div class="feature-pill">✓ Tự Động 24/7</div>
      </div>
    </div>
  </div>

  <div class="footer-caption-box">
    <div class="caption-pill">
      "Truy cập website <span class="caption-green">CapyGo</span> để <span class="caption-amber">nhận ưu đãi hôm nay</span>!"
    </div>
  </div>
</body>
</html>"""

SCENE_GENERATORS = [
    ("scene1", get_html_scene_1),
    ("scene2", get_html_scene_2),
    ("scene3", get_html_scene_3),
    ("scene4", get_html_scene_4),
    ("scene5", get_html_scene_5),
]

def render_all():
    print(f"Starting Playwright video render for {len(SCENE_GENERATORS)} Claude API scenes (Kịch bản 1)...")

    with sync_playwright() as p:
        browser = p.chromium.launch()

        for idx, (sc_id, gen_func) in enumerate(SCENE_GENERATORS):
            meta = next(s for s in scenes_meta if s["id"] == sc_id)
            target_dur = meta["duration"] + 0.5
            if idx == len(SCENE_GENERATORS) - 1:
                target_dur += 0.5

            print(f"\n--- Rendering {sc_id} (Target duration: {target_dur:.2f}s) ---")

            html_content = gen_func()
            html_file = os.path.join(RECORD_TMP, f"{sc_id}.html")
            with open(html_file, "w", encoding="utf-8") as f:
                f.write(html_content)

            tmp_rec_dir = os.path.join(RECORD_TMP, f"rec_{sc_id}")
            os.makedirs(tmp_rec_dir, exist_ok=True)

            context = browser.new_context(
                record_video_dir=tmp_rec_dir,
                record_video_size={"width": 1080, "height": 1920},
                viewport={"width": 1080, "height": 1920}
            )
            page = context.new_page()
            page.goto("file://" + html_file.replace("\\", "/"))
            time.sleep(target_dur)
            context.close()

            webms = [os.path.join(tmp_rec_dir, f) for f in os.listdir(tmp_rec_dir) if f.endswith(".webm")]
            if not webms:
                raise RuntimeError(f"No webm found for {sc_id}")
            latest_webm = max(webms, key=os.path.getmtime)

            out_mp4 = os.path.join(CLIPS_DIR, f"{sc_id}.mp4")
            cmd = [
                "ffmpeg", "-y",
                "-i", latest_webm,
                "-c:v", "libx264", "-preset", "fast", "-crf", "18",
                "-pix_fmt", "yuv420p",
                "-r", "30",
                "-t", str(target_dur),
                out_mp4
            ]
            subprocess.run(cmd, check=True)
            print(f"  ✓ Created {out_mp4} ({os.path.getsize(out_mp4)} bytes)")

        browser.close()
    print("\nAll 5 Claude API Kịch bản 1 scenes rendered successfully!")

if __name__ == "__main__":
    render_all()
