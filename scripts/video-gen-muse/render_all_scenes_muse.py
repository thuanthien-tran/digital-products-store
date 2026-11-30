import base64
import json
import os
import shutil
import subprocess
import time
from playwright.sync_api import sync_playwright

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
PUBLIC_DIR = os.path.abspath(os.path.join(BASE_DIR, "../../public"))
AUDIO_DIR = os.path.join(BASE_DIR, "audio_muse")
CLIPS_DIR = os.path.join(BASE_DIR, "clips_muse")
RECORD_TMP = os.path.join(BASE_DIR, "tmp_recordings_muse")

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
MUSE_IMG_B64 = get_base64_img("muse-ai-capygo-v1.png")

COMMON_CSS_MUSE = """
@import url('https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;600;700;800;900&family=JetBrains+Mono:wght@700;800&family=Orbitron:wght@700;900&display=swap');

* { box-sizing: border-box; margin: 0; padding: 0; }
body {
  width: 1080px;
  height: 1920px;
  background: #080612;
  color: #ffffff;
  font-family: 'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, sans-serif;
  position: relative;
  overflow: hidden;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
}

/* Ambient glow orbs in Cyber Purple and Neon Cyan */
.bg-glow-purple {
  position: absolute;
  width: 900px;
  height: 900px;
  border-radius: 50%;
  background: radial-gradient(circle, rgba(168, 85, 247, 0.32) 0%, transparent 70%);
  top: 15%;
  left: 50%;
  transform: translate(-50%, -50%);
  z-index: 0;
  filter: blur(90px);
  animation: pulsePurple 4s infinite alternate ease-in-out;
}

.bg-glow-cyan {
  position: absolute;
  width: 800px;
  height: 800px;
  border-radius: 50%;
  background: radial-gradient(circle, rgba(6, 182, 212, 0.28) 0%, transparent 70%);
  bottom: 20%;
  right: -50px;
  z-index: 0;
  filter: blur(80px);
  animation: pulseCyan 5s infinite alternate ease-in-out;
}

.bg-grid {
  position: absolute;
  inset: 0;
  background-image: 
    linear-gradient(rgba(168, 85, 247, 0.07) 1px, transparent 1px),
    linear-gradient(90deg, rgba(168, 85, 247, 0.07) 1px, transparent 1px);
  background-size: 60px 60px;
  z-index: 1;
  pointer-events: none;
}

@keyframes pulsePurple {
  0% { transform: translate(-50%, -50%) scale(0.9); opacity: 0.8; }
  100% { transform: translate(-50%, -50%) scale(1.15); opacity: 1; }
}

@keyframes pulseCyan {
  0% { transform: scale(0.85); opacity: 0.7; }
  100% { transform: scale(1.2); opacity: 1; }
}

/* Header bar */
.header-bar {
  position: relative;
  z-index: 20;
  padding: 65px 60px 20px;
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
  border: 1px solid rgba(168, 85, 247, 0.3);
}

.brand-avatar {
  width: 52px;
  height: 52px;
  border-radius: 50%;
  border: 2px solid #a855f7;
  object-fit: cover;
}

.brand-name {
  font-size: 26px;
  font-weight: 800;
  letter-spacing: -0.5px;
  background: linear-gradient(135deg, #ffffff 30%, #c084fc 100%);
  -webkit-background-clip: text;
  -webkit-text-fill-color: transparent;
}

.brand-sub {
  font-size: 14px;
  color: #a855f7;
  font-weight: 700;
  letter-spacing: 0.5px;
}

.verified-badge {
  display: flex;
  align-items: center;
  gap: 8px;
  background: rgba(6, 182, 212, 0.15);
  border: 1px solid rgba(6, 182, 212, 0.4);
  color: #22d3ee;
  padding: 10px 22px;
  border-radius: 40px;
  font-size: 17px;
  font-weight: 700;
  letter-spacing: 0.5px;
}

/* Footer subtitles */
.footer-caption-box {
  position: relative;
  z-index: 20;
  padding: 20px 60px 80px;
  text-align: center;
}

.caption-pill {
  display: inline-block;
  background: rgba(10, 8, 22, 0.88);
  backdrop-filter: blur(20px);
  border: 1px solid rgba(168, 85, 247, 0.4);
  padding: 20px 38px;
  border-radius: 30px;
  font-size: 28px;
  font-weight: 700;
  line-height: 1.45;
  color: #f3f4f6;
  box-shadow: 0 15px 40px rgba(0, 0, 0, 0.6);
  max-width: 960px;
}

.caption-highlight {
  color: #fbbf24;
  font-weight: 900;
  text-shadow: 0 0 16px rgba(251, 191, 36, 0.5);
}

.caption-cyan {
  color: #22d3ee;
  font-weight: 800;
  text-shadow: 0 0 16px rgba(34, 211, 238, 0.5);
}
"""

def get_html_scene_1():
    return f"""<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<style>
{COMMON_CSS_MUSE}

.scene-container {{
  position: relative;
  z-index: 10;
  padding: 20px 60px;
  display: flex;
  flex-direction: column;
  align-items: center;
  flex: 1;
  justify-content: center;
}}

.hook-tag {{
  background: linear-gradient(90deg, #ef4444, #dc2626);
  color: #ffffff;
  font-size: 20px;
  font-weight: 800;
  letter-spacing: 2px;
  text-transform: uppercase;
  padding: 10px 28px;
  border-radius: 30px;
  margin-bottom: 24px;
  box-shadow: 0 0 25px rgba(239, 68, 68, 0.6);
  animation: flashAlert 1.2s infinite alternate;
}}

@keyframes flashAlert {{
  0% {{ transform: scale(0.96); opacity: 0.85; }}
  100% {{ transform: scale(1.04); opacity: 1; box-shadow: 0 0 40px rgba(239, 68, 68, 0.9); }}
}}

.headline-text {{
  font-size: 58px;
  font-weight: 900;
  text-align: center;
  line-height: 1.15;
  letter-spacing: -1.5px;
  margin-bottom: 35px;
}}

.headline-highlight {{
  background: linear-gradient(135deg, #f87171, #ef4444);
  -webkit-background-clip: text;
  -webkit-text-fill-color: transparent;
  display: block;
}}

/* Muse AI Mock Interface Window */
.terminal-window {{
  width: 100%;
  max-width: 940px;
  background: rgba(18, 14, 38, 0.9);
  backdrop-filter: blur(24px);
  border: 2px solid rgba(239, 68, 68, 0.5);
  border-radius: 28px;
  overflow: hidden;
  box-shadow: 0 25px 60px rgba(0, 0, 0, 0.8), 0 0 40px rgba(239, 68, 68, 0.2);
  margin-bottom: 35px;
}}

.window-header {{
  background: rgba(255, 255, 255, 0.06);
  padding: 16px 24px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  border-bottom: 1px solid rgba(255, 255, 255, 0.08);
}}

.window-dots {{
  display: flex;
  gap: 10px;
}}

.dot {{
  width: 14px;
  height: 14px;
  border-radius: 50%;
}}
.dot-red {{ background: #ef4444; }}
.dot-yellow {{ background: #f59e0b; }}
.dot-green {{ background: #10b981; }}

.window-title {{
  font-size: 16px;
  color: #94a3b8;
  font-family: 'JetBrains Mono', monospace;
  font-weight: 700;
}}

.window-body {{
  padding: 30px;
  display: flex;
  flex-direction: column;
  gap: 20px;
}}

.prompt-bar {{
  background: rgba(0, 0, 0, 0.4);
  border: 1px solid rgba(168, 85, 247, 0.3);
  border-radius: 16px;
  padding: 18px 22px;
  font-family: 'JetBrains Mono', monospace;
  font-size: 20px;
  color: #cbd5e1;
}}

.prompt-typing {{
  color: #c084fc;
  border-right: 2px solid #c084fc;
  animation: blinkCursor 0.8s infinite;
}}

@keyframes blinkCursor {{
  50% {{ border-color: transparent; }}
}}

.progress-section {{
  display: flex;
  flex-direction: column;
  gap: 10px;
}}

.progress-bar-bg {{
  height: 20px;
  background: rgba(255, 255, 255, 0.1);
  border-radius: 10px;
  overflow: hidden;
  position: relative;
}}

.progress-bar-fill {{
  height: 100%;
  width: 88%;
  background: linear-gradient(90deg, #7c3aed, #ef4444);
  border-radius: 10px;
  animation: progressStall 3s forwards ease-out;
}}

.error-banner {{
  background: rgba(239, 68, 68, 0.2);
  border: 2px solid #ef4444;
  border-radius: 18px;
  padding: 22px;
  display: flex;
  align-items: center;
  gap: 18px;
  animation: glitchShake 0.4s 2.2s ease-in-out infinite alternate;
}}

.error-icon {{
  font-size: 44px;
}}

.error-title {{
  font-size: 26px;
  font-weight: 900;
  color: #fca5a5;
}}

.error-sub {{
  font-size: 18px;
  color: #fecaca;
  margin-top: 4px;
}}

.token-balance-badge {{
  margin-left: auto;
  background: #dc2626;
  color: #ffffff;
  padding: 10px 20px;
  border-radius: 14px;
  font-family: 'Orbitron', monospace;
  font-size: 22px;
  font-weight: 900;
}}

/* Solution card popping up at 3.5s */
.solution-reveal {{
  width: 100%;
  max-width: 940px;
  background: linear-gradient(135deg, rgba(168, 85, 247, 0.25), rgba(6, 182, 212, 0.2));
  border: 2px solid #a855f7;
  backdrop-filter: blur(20px);
  border-radius: 24px;
  padding: 24px 35px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  box-shadow: 0 0 50px rgba(168, 85, 247, 0.4);
  animation: slideUpSolution 0.8s 3.2s both cubic-bezier(0.16, 1, 0.3, 1);
}}

@keyframes slideUpSolution {{
  from {{ transform: translateY(80px); opacity: 0; }}
  to {{ transform: translateY(0); opacity: 1; }}
}}

.solution-left {{
  display: flex;
  align-items: center;
  gap: 18px;
}}

.solution-badge {{
  background: #a855f7;
  color: #ffffff;
  font-weight: 900;
  font-size: 20px;
  padding: 8px 18px;
  border-radius: 12px;
}}

.solution-text {{
  font-size: 24px;
  font-weight: 800;
  color: #ffffff;
}}

.solution-btn {{
  background: #22d3ee;
  color: #080612;
  font-weight: 900;
  font-size: 20px;
  padding: 14px 28px;
  border-radius: 50px;
  box-shadow: 0 0 25px rgba(34, 211, 238, 0.6);
}}
</style>
</head>
<body>
  <div class="bg-glow-purple"></div>
  <div class="bg-glow-cyan"></div>
  <div class="bg-grid"></div>

  <div class="header-bar">
    <div class="brand-pill">
      <img src="{AVATAR_B64}" class="brand-avatar">
      <div>
        <div class="brand-name">CapyGo</div>
        <div class="brand-sub">capygo.id.vn</div>
      </div>
    </div>
    <div class="verified-badge">⚡ Dịch Vụ AI Uy Tín</div>
  </div>

  <div class="scene-container">
    <div class="hook-tag">
      ⚠️ SỰ CỐ TẠO ẢNH AI PHỔ BIẾN
    </div>

    <h1 class="headline-text">
      ĐANG TẠO ẢNH PROMPT ĐỈNH CAO
      <span class="headline-highlight">BỖNG DƯNG HẾT SẠCH TOKEN?!</span>
    </h1>

    <div class="terminal-window">
      <div class="window-header">
        <div class="window-dots">
          <div class="dot dot-red"></div>
          <div class="dot dot-yellow"></div>
          <div class="dot dot-green"></div>
        </div>
        <div class="window-title">Muse AI Studio • Generation Error #402</div>
      </div>
      <div class="window-body">
        <div class="prompt-bar">
          <span>&gt; Prompt: </span>
          <span class="prompt-typing">Cyberpunk warrior portrait, 8K ultra detail...</span>
        </div>
        
        <div class="error-banner">
          <div class="error-icon">❌</div>
          <div>
            <div class="error-title">GENERATION FAILED: OUT OF TOKENS!</div>
            <div class="error-sub">Tài khoản của bạn đã hết số dư Token để tiếp tục!</div>
          </div>
          <div class="token-balance-badge">BALANCE: 0</div>
        </div>
      </div>
    </div>

    <div class="solution-reveal">
      <div class="solution-left">
        <div class="solution-badge">GIẢI PHÁP</div>
        <div class="solution-text">Đừng lo! Đã có giải pháp Token Muse AI tại <span style="color:#22d3ee">CapyGo</span>!</div>
      </div>
      <div class="solution-btn">CỨU NGUY NGAY ⚡</div>
    </div>
  </div>

  <div class="footer-caption-box">
    <div class="caption-pill">
      "Đang tạo ảnh bằng Muse AI mà tài khoản <span class="caption-highlight">hết sạch token</span>? Đừng lo, đã có <span class="caption-cyan">CapyGo</span>!"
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
{COMMON_CSS_MUSE}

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

.promo-badge {{
  background: linear-gradient(90deg, #a855f7, #06b6d4);
  color: #ffffff;
  font-size: 20px;
  font-weight: 900;
  letter-spacing: 2px;
  padding: 10px 28px;
  border-radius: 30px;
  margin-bottom: 20px;
  box-shadow: 0 0 30px rgba(168, 85, 247, 0.5);
}}

.headline-text {{
  font-size: 52px;
  font-weight: 900;
  text-align: center;
  line-height: 1.15;
  letter-spacing: -1px;
  margin-bottom: 30px;
}}

.headline-gold {{
  background: linear-gradient(135deg, #fbbf24, #f59e0b);
  -webkit-background-clip: text;
  -webkit-text-fill-color: transparent;
}}

/* Account Cards Grid */
.cards-grid {{
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 24px;
  width: 100%;
  max-width: 980px;
  margin-bottom: 28px;
}}

.acc-card {{
  background: rgba(18, 14, 38, 0.85);
  border: 2px solid rgba(168, 85, 247, 0.4);
  border-radius: 28px;
  padding: 28px 24px;
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  box-shadow: 0 20px 45px rgba(0, 0, 0, 0.6);
  position: relative;
  overflow: hidden;
  transition: transform 0.3s;
}}

.acc-card-vip {{
  border-color: #fbbf24;
  box-shadow: 0 20px 50px rgba(251, 191, 36, 0.25);
}}

.card-top-tag {{
  position: absolute;
  top: 14px;
  right: 16px;
  background: #a855f7;
  color: #fff;
  font-size: 13px;
  font-weight: 800;
  padding: 4px 12px;
  border-radius: 12px;
}}

.card-top-tag.gold {{
  background: #f59e0b;
  color: #000;
}}

.acc-icon {{
  font-size: 50px;
  margin-bottom: 12px;
}}

.acc-title {{
  font-size: 26px;
  font-weight: 900;
  color: #ffffff;
  margin-bottom: 8px;
}}

.token-big {{
  font-family: 'Orbitron', monospace;
  font-size: 38px;
  font-weight: 900;
  color: #22d3ee;
  text-shadow: 0 0 20px rgba(34, 211, 238, 0.6);
  margin-bottom: 12px;
}}

.token-big.gold {{
  color: #fbbf24;
  text-shadow: 0 0 20px rgba(251, 191, 36, 0.6);
}}

.acc-desc {{
  font-size: 16px;
  color: #cbd5e1;
  line-height: 1.4;
  margin-bottom: 16px;
}}

.price-pill {{
  background: rgba(255, 255, 255, 0.08);
  border: 1px solid rgba(255, 255, 255, 0.2);
  padding: 8px 20px;
  border-radius: 20px;
  font-size: 20px;
  font-weight: 800;
  color: #ffffff;
}}

/* Direct Top-up Banner */
.topup-banner {{
  width: 100%;
  max-width: 980px;
  background: linear-gradient(135deg, rgba(6, 182, 212, 0.15), rgba(168, 85, 247, 0.2));
  border: 2px solid #06b6d4;
  border-radius: 28px;
  padding: 24px 32px;
  box-shadow: 0 0 45px rgba(6, 182, 212, 0.3);
  display: flex;
  flex-direction: column;
  gap: 16px;
}}

.topup-header {{
  display: flex;
  align-items: center;
  justify-content: space-between;
}}

.topup-title {{
  font-size: 26px;
  font-weight: 900;
  color: #ffffff;
}}

.topup-badge {{
  background: #fbbf24;
  color: #080612;
  font-weight: 900;
  font-size: 20px;
  padding: 8px 22px;
  border-radius: 30px;
  box-shadow: 0 0 20px rgba(251, 191, 36, 0.8);
  animation: pulseGold 1.5s infinite alternate;
}}

@keyframes pulseGold {{
  0% {{ transform: scale(0.96); }}
  100% {{ transform: scale(1.06); }}
}}

.token-steps {{
  display: flex;
  justify-content: space-between;
  background: rgba(0, 0, 0, 0.35);
  padding: 14px 20px;
  border-radius: 18px;
  border: 1px solid rgba(255, 255, 255, 0.1);
}}

.step-item {{
  text-align: center;
}}

.step-amount {{
  font-family: 'Orbitron', monospace;
  font-size: 20px;
  font-weight: 800;
  color: #22d3ee;
}}

.step-price {{
  font-size: 15px;
  color: #fbbf24;
  font-weight: 700;
  margin-top: 4px;
}}
</style>
</head>
<body>
  <div class="bg-glow-purple"></div>
  <div class="bg-glow-cyan"></div>
  <div class="bg-grid"></div>

  <div class="header-bar">
    <div class="brand-pill">
      <img src="{AVATAR_B64}" class="brand-avatar">
      <div>
        <div class="brand-name">CapyGo</div>
        <div class="brand-sub">capygo.id.vn</div>
      </div>
    </div>
    <div class="verified-badge">💎 Tổng Kho Token Muse AI</div>
  </div>

  <div class="scene-container">
    <div class="promo-badge">
      ⚡ CÓ SẴN TÀI KHOẢN & NẠP TRỰC TIẾP
    </div>

    <h1 class="headline-text">
      SỞ HỮU TOKEN MUSE AI
      <span class="headline-gold">TỪ 1 TỶ ĐẾN 30 TỶ TOKEN!</span>
    </h1>

    <div class="cards-grid">
      <!-- Card 1B -->
      <div class="acc-card">
        <div class="card-top-tag">DÙNG NGAY</div>
        <div class="acc-icon">⚡</div>
        <div class="acc-title">ACC SẴN 1B</div>
        <div class="token-big">1 TỶ TOKEN</div>
        <div class="acc-desc">Cấp sẵn tài khoản riêng biệt, đăng nhập sáng tạo lập tức!</div>
        <div class="price-pill">Chỉ 19.000đ</div>
      </div>

      <!-- Card 30B -->
      <div class="acc-card acc-card-vip">
        <div class="card-top-tag gold">SIÊU KHỦNG VIP</div>
        <div class="acc-icon">💎</div>
        <div class="acc-title">ACC SẴN 30B</div>
        <div class="token-big gold">30 TỶ TOKEN</div>
        <div class="acc-desc">Kho token khổng lồ cho Creator & Studio vẽ thả ga!</div>
        <div class="price-pill" style="color:#fbbf24; border-color:#fbbf24">Giá Cực Ưu Đãi</div>
      </div>
    </div>

    <!-- Direct Topup -->
    <div class="topup-banner">
      <div class="topup-header">
        <div class="topup-title">🔥 NẠP TOKEN VÀO ACC CỦA BẠN</div>
        <div class="topup-badge">GIÁ CHỈ TỪ 4.000Đ</div>
      </div>
      <div class="token-steps">
        <div class="step-item">
          <div class="step-amount">1 TỶ</div>
          <div class="step-price">5.000đ</div>
        </div>
        <div class="step-item">
          <div class="step-amount">5 TỶ</div>
          <div class="step-price">11.000đ</div>
        </div>
        <div class="step-item">
          <div class="step-amount">10 TỶ</div>
          <div class="step-price">35.000đ</div>
        </div>
        <div class="step-item">
          <div class="step-amount">20 TỶ</div>
          <div class="step-price">55.000đ</div>
        </div>
        <div class="step-item">
          <div class="step-amount">30 TỶ</div>
          <div class="step-price">75.000đ</div>
        </div>
      </div>
    </div>
  </div>

  <div class="footer-caption-box">
    <div class="caption-pill">
      "Có sẵn tài khoản cấp sẵn <span class="caption-cyan">1 Tỷ và 30 Tỷ token</span>. Hoặc nạp trực tiếp vào tài khoản từ 1B đến 30B giá <span class="caption-highlight">chỉ từ 4.000đ</span>!"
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
{COMMON_CSS_MUSE}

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

.security-tag {{
  background: linear-gradient(90deg, #10b981, #06b6d4);
  color: #ffffff;
  font-size: 20px;
  font-weight: 900;
  letter-spacing: 2px;
  padding: 10px 28px;
  border-radius: 30px;
  margin-bottom: 20px;
  box-shadow: 0 0 30px rgba(16, 185, 129, 0.5);
}}

.headline-text {{
  font-size: 50px;
  font-weight: 900;
  text-align: center;
  line-height: 1.18;
  letter-spacing: -1px;
  margin-bottom: 30px;
}}

.headline-green {{
  background: linear-gradient(135deg, #34d399, #10b981);
  -webkit-background-clip: text;
  -webkit-text-fill-color: transparent;
}}

/* Two Feature Big Columns */
.feature-box {{
  width: 100%;
  max-width: 960px;
  background: rgba(18, 14, 38, 0.9);
  border: 2px solid rgba(16, 185, 129, 0.4);
  border-radius: 28px;
  padding: 28px 36px;
  margin-bottom: 24px;
  box-shadow: 0 20px 50px rgba(0, 0, 0, 0.7);
  display: flex;
  align-items: center;
  gap: 28px;
}}

.feature-icon-circle {{
  width: 90px;
  height: 90px;
  border-radius: 50%;
  background: rgba(16, 185, 129, 0.15);
  border: 2px solid #10b981;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 42px;
  flex-shrink: 0;
}}

.feature-info {{
  flex: 1;
}}

.feature-badge-small {{
  display: inline-block;
  background: #10b981;
  color: #080612;
  font-weight: 900;
  font-size: 14px;
  padding: 4px 14px;
  border-radius: 12px;
  margin-bottom: 8px;
}}

.feature-title {{
  font-size: 26px;
  font-weight: 900;
  color: #ffffff;
  margin-bottom: 6px;
}}

.feature-desc {{
  font-size: 18px;
  color: #cbd5e1;
  line-height: 1.4;
}}

/* Mock Invite Code Box */
.invite-ui-box {{
  width: 100%;
  max-width: 960px;
  background: rgba(10, 8, 24, 0.95);
  border: 2px solid #a855f7;
  border-radius: 28px;
  padding: 26px 36px;
  box-shadow: 0 0 45px rgba(168, 85, 247, 0.35);
}}

.invite-header {{
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 16px;
}}

.invite-title {{
  font-size: 22px;
  font-weight: 800;
  color: #c084fc;
}}

.shield-pill {{
  background: rgba(16, 185, 129, 0.2);
  border: 1px solid #10b981;
  color: #34d399;
  font-size: 15px;
  font-weight: 800;
  padding: 6px 16px;
  border-radius: 20px;
}}

.invite-input-row {{
  display: flex;
  gap: 16px;
  align-items: center;
}}

.invite-code-input {{
  flex: 1;
  background: rgba(255, 255, 255, 0.06);
  border: 1px solid rgba(168, 85, 247, 0.5);
  border-radius: 16px;
  padding: 16px 24px;
  font-family: 'JetBrains Mono', monospace;
  font-size: 24px;
  color: #22d3ee;
  font-weight: 800;
  letter-spacing: 2px;
}}

.invite-confirm-btn {{
  background: linear-gradient(135deg, #a855f7, #7c3aed);
  color: #ffffff;
  font-weight: 900;
  font-size: 20px;
  padding: 16px 30px;
  border-radius: 16px;
  box-shadow: 0 0 25px rgba(168, 85, 247, 0.6);
}}

.security-reassurance {{
  margin-top: 14px;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 12px;
  font-size: 16px;
  color: #94a3b8;
  font-weight: 700;
}}
</style>
</head>
<body>
  <div class="bg-glow-purple"></div>
  <div class="bg-glow-cyan"></div>
  <div class="bg-grid"></div>

  <div class="header-bar">
    <div class="brand-pill">
      <img src="{AVATAR_B64}" class="brand-avatar">
      <div>
        <div class="brand-name">CapyGo</div>
        <div class="brand-sub">capygo.id.vn</div>
      </div>
    </div>
    <div class="verified-badge">🛡️ Bảo Mật 100% Tuyệt Đối</div>
  </div>

  <div class="scene-container">
    <div class="security-tag">
      ✨ TIỆN LỢI TOÀN DIỆN · AN TÂM SÁNG TẠO
    </div>

    <h1 class="headline-text">
      CHƯA CÓ NICK? HỖ TRỢ TẠO MỚI A-Z
      <span class="headline-green">NẠP QUA MÃ MỜI KHÔNG CẦN PASS!</span>
    </h1>

    <!-- Feature 1: Tao nick A-Z -->
    <div class="feature-box">
      <div class="feature-icon-circle">🤖</div>
      <div class="feature-info">
        <div class="feature-badge-small">DÀNH CHO NGƯỜI MỚI</div>
        <div class="feature-title">Hỗ Trợ Tạo Tài Khoản Muse AI Từ A-Z</div>
        <div class="feature-desc">Bạn chưa biết cách tạo nick? Đội ngũ CapyGo setup trọn gói sẵn sàng sử dụng chỉ sau vài phút!</div>
      </div>
    </div>

    <!-- Feature 2: Nap ma moi ko can pass -->
    <div class="invite-ui-box">
      <div class="invite-header">
        <div class="invite-title">⚡ Nạp Token Qua Mã Mời (Invite Code)</div>
        <div class="shield-pill">🔒 100% Không Cần Mật Khẩu</div>
      </div>
      <div class="invite-input-row">
        <div class="invite-code-input">INVITE: MUSE-CAPYGO-888</div>
        <div class="invite-confirm-btn">CỘNG TOKEN ⚡</div>
      </div>
      <div class="security-reassurance">
        <span>✓ An toàn tuyệt đối</span>
        <span>•</span>
        <span>✓ Không sợ lộ thông tin cá nhân</span>
        <span>•</span>
        <span>✓ Nhận token ngay tức thì</span>
      </div>
    </div>
  </div>

  <div class="footer-caption-box">
    <div class="caption-pill">
      "Chưa có tài khoản? CapyGo <span class="caption-cyan">hỗ trợ tạo mới A-Z</span>! Nạp cực nhanh bằng mã mời, <span class="caption-highlight">không cần mật khẩu</span>, an toàn 100%!"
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
{COMMON_CSS_MUSE}

.scene-container {{
  position: relative;
  z-index: 10;
  padding: 20px 60px;
  display: flex;
  flex-direction: column;
  align-items: center;
  flex: 1;
  justify-content: center;
}}

.speed-tag {{
  background: linear-gradient(90deg, #f59e0b, #ef4444);
  color: #ffffff;
  font-size: 20px;
  font-weight: 900;
  letter-spacing: 2px;
  padding: 10px 28px;
  border-radius: 30px;
  margin-bottom: 24px;
  box-shadow: 0 0 30px rgba(245, 158, 11, 0.5);
}}

.headline-text {{
  font-size: 54px;
  font-weight: 900;
  text-align: center;
  line-height: 1.15;
  letter-spacing: -1.5px;
  margin-bottom: 35px;
}}

.headline-gold {{
  background: linear-gradient(135deg, #fbbf24, #f59e0b);
  -webkit-background-clip: text;
  -webkit-text-fill-color: transparent;
}}

/* Countdown speed box */
.speed-clock-card {{
  width: 100%;
  max-width: 900px;
  background: rgba(18, 14, 38, 0.88);
  border: 2px solid rgba(251, 191, 36, 0.5);
  border-radius: 32px;
  padding: 35px;
  display: flex;
  align-items: center;
  justify-content: space-around;
  box-shadow: 0 25px 60px rgba(0, 0, 0, 0.7), 0 0 40px rgba(251, 191, 36, 0.2);
  margin-bottom: 30px;
}}

.clock-timer {{
  text-align: center;
}}

.timer-digits {{
  font-family: 'Orbitron', monospace;
  font-size: 72px;
  font-weight: 900;
  color: #fbbf24;
  text-shadow: 0 0 30px rgba(251, 191, 36, 0.8);
  line-height: 1;
}}

.timer-label {{
  font-size: 18px;
  color: #cbd5e1;
  font-weight: 700;
  margin-top: 10px;
}}

.clock-divider {{
  width: 2px;
  height: 100px;
  background: rgba(255, 255, 255, 0.15);
}}

.speed-perks {{
  display: flex;
  flex-direction: column;
  gap: 16px;
}}

.perk-item {{
  display: flex;
  align-items: center;
  gap: 16px;
  font-size: 22px;
  font-weight: 800;
  color: #ffffff;
}}

.perk-icon {{
  font-size: 28px;
}}

/* Warranty Badge */
.warranty-banner {{
  width: 100%;
  max-width: 900px;
  background: linear-gradient(135deg, rgba(16, 185, 129, 0.18), rgba(6, 182, 212, 0.15));
  border: 2px solid #10b981;
  border-radius: 24px;
  padding: 22px 35px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  box-shadow: 0 0 35px rgba(16, 185, 129, 0.3);
}}

.warranty-left {{
  display: flex;
  align-items: center;
  gap: 18px;
}}

.warranty-icon {{
  font-size: 40px;
}}

.warranty-title {{
  font-size: 24px;
  font-weight: 900;
  color: #ffffff;
}}

.warranty-sub {{
  font-size: 16px;
  color: #34d399;
  font-weight: 700;
}}

.warranty-seal {{
  background: #10b981;
  color: #080612;
  font-weight: 900;
  font-size: 18px;
  padding: 8px 20px;
  border-radius: 30px;
}}
</style>
</head>
<body>
  <div class="bg-glow-purple"></div>
  <div class="bg-glow-cyan"></div>
  <div class="bg-grid"></div>

  <div class="header-bar">
    <div class="brand-pill">
      <img src="{AVATAR_B64}" class="brand-avatar">
      <div>
        <div class="brand-name">CapyGo</div>
        <div class="brand-sub">capygo.id.vn</div>
      </div>
    </div>
    <div class="verified-badge">⚡ Kích Hoạt Tự Động 24/7</div>
  </div>

  <div class="scene-container">
    <div class="speed-tag">
      ⚡ SIÊU TỐC · UY TÍN HÀNG ĐẦU
    </div>

    <h1 class="headline-text">
      KÍCH HOẠT TỰ ĐỘNG SAU 1 PHÚT
      <span class="headline-gold">BẢO HÀNH TRỌN VẸN ĐỦ TOKEN!</span>
    </h1>

    <div class="speed-clock-card">
      <div class="clock-timer">
        <div class="timer-digits">01:00</div>
        <div class="timer-label">⚡ XỬ LÝ SIÊU TỐC</div>
      </div>

      <div class="clock-divider"></div>

      <div class="speed-perks">
        <div class="perk-item">
          <span class="perk-icon">🤖</span>
          <span>Hệ thống API tự động 24/7</span>
        </div>
        <div class="perk-item">
          <span class="perk-icon">💎</span>
          <span>Bảo hành đủ số lượng token</span>
        </div>
        <div class="perk-item">
          <span class="perk-icon">⭐</span>
          <span>Hỗ trợ kỹ thuật tận tâm</span>
        </div>
      </div>
    </div>

    <div class="warranty-banner">
      <div class="warranty-left">
        <div class="warranty-icon">🛡️</div>
        <div>
          <div class="warranty-title">Cam Kết Token Chuẩn Chính Hãng</div>
          <div class="warranty-sub">Đảm bảo đủ 100% token - Minh bạch và an toàn tuyệt đối</div>
        </div>
      </div>
      <div class="warranty-seal">✓ BẢO HÀNH VIP</div>
    </div>
  </div>

  <div class="footer-caption-box">
    <div class="caption-pill">
      "Hệ thống tự động <span class="caption-highlight">kích hoạt sau 1 phút</span>, bảo hành trọn vẹn <span class="caption-cyan">đủ số lượng token</span> uy tín và minh bạch!"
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
{COMMON_CSS_MUSE}

.scene-container {{
  position: relative;
  z-index: 10;
  padding: 10px 60px;
  display: flex;
  flex-direction: column;
  align-items: center;
  flex: 1;
  justify-content: center;
}}

.cta-tag {{
  background: linear-gradient(90deg, #a855f7, #ec4899);
  color: #ffffff;
  font-size: 20px;
  font-weight: 900;
  letter-spacing: 2px;
  padding: 10px 28px;
  border-radius: 30px;
  margin-bottom: 24px;
  box-shadow: 0 0 35px rgba(168, 85, 247, 0.6);
  animation: pulsePink 1.4s infinite alternate;
}}

@keyframes pulsePink {{
  0% {{ transform: scale(0.97); }}
  100% {{ transform: scale(1.04); }}
}}

.headline-text {{
  font-size: 58px;
  font-weight: 900;
  text-align: center;
  line-height: 1.15;
  letter-spacing: -1.5px;
  margin-bottom: 30px;
}}

.headline-gold {{
  background: linear-gradient(135deg, #fbbf24, #f59e0b);
  -webkit-background-clip: text;
  -webkit-text-fill-color: transparent;
  display: block;
}}

/* Main Action Box */
.action-box {{
  width: 100%;
  max-width: 900px;
  background: rgba(18, 14, 38, 0.92);
  border: 2px solid #a855f7;
  border-radius: 32px;
  padding: 38px 40px;
  display: flex;
  flex-direction: column;
  align-items: center;
  box-shadow: 0 25px 70px rgba(0, 0, 0, 0.8), 0 0 50px rgba(168, 85, 247, 0.35);
  margin-bottom: 25px;
}}

.domain-pill {{
  background: rgba(6, 182, 212, 0.15);
  border: 1px solid rgba(6, 182, 212, 0.5);
  padding: 10px 30px;
  border-radius: 40px;
  font-size: 32px;
  font-weight: 900;
  color: #22d3ee;
  letter-spacing: 1px;
  margin-bottom: 24px;
  box-shadow: 0 0 30px rgba(6, 182, 212, 0.4);
}}

.cta-button {{
  width: 100%;
  max-width: 650px;
  background: linear-gradient(135deg, #a855f7 0%, #7c3aed 100%);
  color: #ffffff;
  font-size: 32px;
  font-weight: 900;
  text-align: center;
  padding: 24px;
  border-radius: 60px;
  box-shadow: 0 15px 45px rgba(168, 85, 247, 0.7);
  letter-spacing: 0.5px;
  margin-bottom: 22px;
  animation: pulseButton 1.2s infinite alternate ease-in-out;
}}

@keyframes pulseButton {{
  0% {{ transform: scale(0.98); box-shadow: 0 10px 30px rgba(168, 85, 247, 0.6); }}
  100% {{ transform: scale(1.03); box-shadow: 0 20px 55px rgba(168, 85, 247, 0.9); }}
}}

.feature-summary-row {{
  display: flex;
  gap: 16px;
  justify-content: center;
  flex-wrap: wrap;
}}

.summary-pill {{
  background: rgba(255, 255, 255, 0.08);
  border: 1px solid rgba(255, 255, 255, 0.15);
  padding: 8px 18px;
  border-radius: 20px;
  font-size: 17px;
  font-weight: 800;
  color: #cbd5e1;
}}
</style>
</head>
<body>
  <div class="bg-glow-purple"></div>
  <div class="bg-glow-cyan"></div>
  <div class="bg-grid"></div>

  <div class="header-bar">
    <div class="brand-pill">
      <img src="{AVATAR_B64}" class="brand-avatar">
      <div>
        <div class="brand-name">CapyGo</div>
        <div class="brand-sub">capygo.id.vn</div>
      </div>
    </div>
    <div class="verified-badge">⚡ Nhận Ưu Đãi Ngay</div>
  </div>

  <div class="scene-container">
    <div class="cta-tag">
      🔥 SỐ LƯỢNG TOKEN CÓ HẠN · MUA NGAY
    </div>

    <h1 class="headline-text">
      NẠP TOKEN MUSE AI NGAY
      <span class="headline-gold">GIÁ CHỈ TỪ 4.000Đ!</span>
    </h1>

    <div class="action-box">
      <div class="domain-pill">
        🌐 capygo.id.vn
      </div>

      <div class="cta-button">
        ⚡ SỞ HỮU TOKEN NGAY ⚡
      </div>

      <div class="feature-summary-row">
        <div class="summary-pill">✓ Acc Sẵn 1B & 30B</div>
        <div class="summary-pill">✓ Nạp từ 4.000đ</div>
        <div class="summary-pill">✓ Hỗ trợ tạo Acc A-Z</div>
        <div class="summary-pill">✓ Bảo mật 100%</div>
      </div>
    </div>
  </div>

  <div class="footer-caption-box">
    <div class="caption-pill">
      "Truy cập website <span class="caption-cyan">CapyGo chấm id chấm vn</span> để nhận ưu đãi hôm nay!"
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
    print(f"Starting Playwright video render for {len(SCENE_GENERATORS)} Muse AI scenes...")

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
    print("\nAll 5 Muse AI scenes rendered successfully!")

if __name__ == "__main__":
    render_all()
