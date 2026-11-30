import base64
import json
import os
import shutil
import subprocess
import time
from playwright.sync_api import sync_playwright

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
PUBLIC_DIR = os.path.abspath(os.path.join(BASE_DIR, "../../public"))
AUDIO_DIR = os.path.join(BASE_DIR, "audio_muse_v2")
CLIPS_DIR = os.path.join(BASE_DIR, "clips_muse_v2")
RECORD_TMP = os.path.join(BASE_DIR, "tmp_recordings_muse_v2")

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

COMMON_CSS_MUSE_V2 = """
@import url('https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;600;700;800;900&family=JetBrains+Mono:wght@700;800&family=Orbitron:wght@700;900&display=swap');

* { box-sizing: border-box; margin: 0; padding: 0; }
body {
  width: 1080px;
  height: 1920px;
  background: #090614;
  color: #ffffff;
  font-family: 'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, sans-serif;
  position: relative;
  overflow: hidden;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
}

/* Ambient glow orbs in Electric Pink / Magenta and Neon Cyan */
.bg-glow-pink {
  position: absolute;
  width: 900px;
  height: 900px;
  border-radius: 50%;
  background: radial-gradient(circle, rgba(236, 72, 153, 0.3) 0%, transparent 70%);
  top: 15%;
  left: 50%;
  transform: translate(-50%, -50%);
  z-index: 0;
  filter: blur(90px);
  animation: pulsePink 4s infinite alternate ease-in-out;
}

.bg-glow-cyan {
  position: absolute;
  width: 850px;
  height: 850px;
  border-radius: 50%;
  background: radial-gradient(circle, rgba(6, 182, 212, 0.3) 0%, transparent 70%);
  bottom: 18%;
  right: -50px;
  z-index: 0;
  filter: blur(85px);
  animation: pulseCyan 5s infinite alternate ease-in-out;
}

.bg-grid {
  position: absolute;
  inset: 0;
  background-image: 
    linear-gradient(rgba(168, 85, 247, 0.08) 1px, transparent 1px),
    linear-gradient(90deg, rgba(168, 85, 247, 0.08) 1px, transparent 1px);
  background-size: 55px 55px;
  z-index: 1;
  pointer-events: none;
}

@keyframes pulsePink {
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
  border: 1px solid rgba(236, 72, 153, 0.35);
}

.brand-avatar {
  width: 52px;
  height: 52px;
  border-radius: 50%;
  border: 2px solid #ec4899;
  object-fit: cover;
}

.brand-name {
  font-size: 26px;
  font-weight: 800;
  letter-spacing: -0.5px;
  background: linear-gradient(135deg, #ffffff 30%, #f472b6 100%);
  -webkit-background-clip: text;
  -webkit-text-fill-color: transparent;
}

.brand-sub {
  font-size: 14px;
  color: #ec4899;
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
  background: rgba(12, 9, 26, 0.9);
  backdrop-filter: blur(20px);
  border: 1px solid rgba(236, 72, 153, 0.4);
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

.caption-pink {
  color: #f472b6;
  font-weight: 900;
  text-shadow: 0 0 16px rgba(244, 114, 182, 0.5);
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
{COMMON_CSS_MUSE_V2}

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

.hook-tag {{
  background: linear-gradient(90deg, #ec4899, #8b5cf6);
  color: #ffffff;
  font-size: 20px;
  font-weight: 900;
  letter-spacing: 2px;
  padding: 10px 28px;
  border-radius: 30px;
  margin-bottom: 22px;
  box-shadow: 0 0 30px rgba(236, 72, 153, 0.6);
}}

.headline-text {{
  font-size: 54px;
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

/* VS Battle Grid */
.duel-wrapper {{
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 20px;
  width: 100%;
  max-width: 980px;
  position: relative;
}}

.duel-card {{
  flex: 1;
  background: rgba(18, 14, 38, 0.85);
  border-radius: 28px;
  padding: 30px 24px;
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  box-shadow: 0 20px 45px rgba(0, 0, 0, 0.7);
  position: relative;
  overflow: hidden;
}}

.card-candy {{
  border: 2px solid rgba(148, 163, 184, 0.3);
  filter: grayscale(0.2);
}}

.card-token {{
  border: 2px solid #22d3ee;
  background: linear-gradient(135deg, rgba(168, 85, 247, 0.2), rgba(6, 182, 212, 0.25));
  box-shadow: 0 0 50px rgba(6, 182, 212, 0.4);
  transform: scale(1.05);
  animation: pulseCard 2s infinite alternate ease-in-out;
}}

@keyframes pulseCard {{
  0% {{ transform: scale(1.03); }}
  100% {{ transform: scale(1.08); box-shadow: 0 0 60px rgba(34, 211, 238, 0.6); }}
}}

.duel-icon {{
  font-size: 65px;
  margin-bottom: 15px;
}}

.duel-card-title {{
  font-size: 24px;
  font-weight: 800;
  color: #94a3b8;
  margin-bottom: 8px;
}}

.duel-price {{
  font-family: 'Orbitron', monospace;
  font-size: 34px;
  font-weight: 900;
  color: #ffffff;
  margin-bottom: 14px;
}}

.duel-desc {{
  font-size: 16px;
  color: #cbd5e1;
  line-height: 1.4;
}}

.card-token .duel-card-title {{
  color: #f472b6;
}}

.card-token .duel-price {{
  color: #fbbf24;
  text-shadow: 0 0 20px rgba(251, 191, 36, 0.7);
}}

.token-big-badge {{
  background: #22d3ee;
  color: #090614;
  font-weight: 900;
  font-size: 22px;
  padding: 8px 20px;
  border-radius: 14px;
  margin-top: 15px;
  letter-spacing: 0.5px;
}}

.vs-circle {{
  position: absolute;
  width: 75px;
  height: 75px;
  border-radius: 50%;
  background: linear-gradient(135deg, #ef4444, #f59e0b);
  border: 4px solid #090614;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 26px;
  font-weight: 900;
  color: #ffffff;
  z-index: 10;
  box-shadow: 0 0 30px rgba(239, 68, 68, 0.8);
  animation: rotateVS 3s infinite ease-in-out;
}}

@keyframes rotateVS {{
  0%, 100% {{ transform: rotate(-5deg) scale(1); }}
  50% {{ transform: rotate(5deg) scale(1.1); }}
}}

.spark-tag {{
  margin-top: 28px;
  background: rgba(251, 191, 36, 0.15);
  border: 1px solid rgba(251, 191, 36, 0.4);
  color: #fbbf24;
  font-size: 20px;
  font-weight: 800;
  padding: 10px 30px;
  border-radius: 30px;
}}
</style>
</head>
<body>
  <div class="bg-glow-pink"></div>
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
    <div class="verified-badge">⚡ Deal Sốc Token AI</div>
  </div>

  <div class="scene-container">
    <div class="hook-tag">
      🤔 BÀI TOÁN KINH TẾ GEN Z
    </div>

    <h1 class="headline-text">
      4.000Đ BÂY GIỜ MUA ĐƯỢC GÌ?
      <span class="headline-gold">KẸO CAO SU HAY 1 TỶ TOKEN MUSE AI?!</span>
    </h1>

    <div class="duel-wrapper">
      <div class="vs-circle">VS</div>

      <!-- Left Card: Keo 4k -->
      <div class="duel-card card-candy">
        <div class="duel-icon">🍬</div>
        <div class="duel-card-title">1 QUE KẸO CAO SU</div>
        <div class="duel-price">4.000Đ</div>
        <div class="duel-desc">Nhai 3 phút là hết vị ngọt, không đọng lại gì!</div>
      </div>

      <!-- Right Card: 1B Token -->
      <div class="duel-card card-token">
        <div class="duel-icon">🚀</div>
        <div class="duel-card-title">1 TỶ TOKEN MUSE AI</div>
        <div class="duel-price">CHỈ TỪ 4K!</div>
        <div class="duel-desc">Tạo hàng trăm bức ảnh 8K siêu nét cực đỉnh!</div>
        <div class="token-big-badge">⚡ 1.000.000.000 TOKEN</div>
      </div>
    </div>

    <div class="spark-tag">
      ✨ LỰA CHỌN THÔNG MINH CHO DÂN SÁNG TẠO NỘI DUNG!
    </div>
  </div>

  <div class="footer-caption-box">
    <div class="caption-pill">
      "Bốn nghìn đồng bây giờ mua được gì? Một que kẹo, hay là <span class="caption-highlight">một tỷ token</span> tạo ảnh Muse AI <span class="caption-cyan">siêu đỉnh</span>?!"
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
{COMMON_CSS_MUSE_V2}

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

.buff-badge {{
  background: linear-gradient(90deg, #06b6d4, #3b82f6);
  color: #ffffff;
  font-size: 20px;
  font-weight: 900;
  letter-spacing: 2px;
  padding: 10px 28px;
  border-radius: 30px;
  margin-bottom: 20px;
  box-shadow: 0 0 30px rgba(6, 182, 212, 0.6);
}}

.headline-text {{
  font-size: 52px;
  font-weight: 900;
  text-align: center;
  line-height: 1.15;
  letter-spacing: -1px;
  margin-bottom: 28px;
}}

.headline-cyan {{
  background: linear-gradient(135deg, #22d3ee, #06b6d4);
  -webkit-background-clip: text;
  -webkit-text-fill-color: transparent;
  display: block;
}}

/* Dynamic Battery / Power Level Bar */
.power-level-card {{
  width: 100%;
  max-width: 960px;
  background: rgba(18, 14, 38, 0.9);
  border: 2px solid #06b6d4;
  border-radius: 30px;
  padding: 30px 36px;
  box-shadow: 0 20px 60px rgba(0, 0, 0, 0.7), 0 0 45px rgba(6, 182, 212, 0.25);
  margin-bottom: 25px;
}}

.battery-header {{
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 20px;
}}

.battery-title {{
  font-size: 24px;
  font-weight: 900;
  color: #ffffff;
}}

.battery-status {{
  background: rgba(34, 211, 238, 0.2);
  border: 1px solid #22d3ee;
  color: #22d3ee;
  font-family: 'Orbitron', monospace;
  font-size: 18px;
  font-weight: 800;
  padding: 6px 16px;
  border-radius: 20px;
}}

/* 5 Tier Price Cards */
.tiers-grid {{
  display: grid;
  grid-template-columns: repeat(5, 1fr);
  gap: 14px;
  margin-bottom: 20px;
}}

.tier-item {{
  background: rgba(0, 0, 0, 0.4);
  border: 1px solid rgba(255, 255, 255, 0.12);
  border-radius: 18px;
  padding: 18px 10px;
  text-align: center;
  transition: all 0.3s;
}}

.tier-item.active {{
  border-color: #fbbf24;
  background: rgba(251, 191, 36, 0.12);
  transform: translateY(-4px);
}}

.tier-amount {{
  font-family: 'Orbitron', monospace;
  font-size: 22px;
  font-weight: 900;
  color: #22d3ee;
}}

.tier-price {{
  font-size: 18px;
  font-weight: 900;
  color: #fbbf24;
  margin-top: 8px;
}}

.tier-unit {{
  font-size: 12px;
  color: #94a3b8;
  margin-top: 2px;
}}

/* Direct Buff Highlights */
.buff-perks {{
  display: flex;
  align-items: center;
  justify-content: space-around;
  background: rgba(255, 255, 255, 0.05);
  border-radius: 18px;
  padding: 16px;
}}

.buff-perk-item {{
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 18px;
  font-weight: 800;
  color: #e2e8f0;
}}

.price-hero-tag {{
  background: linear-gradient(135deg, #fbbf24, #f59e0b);
  color: #090614;
  font-weight: 900;
  font-size: 24px;
  padding: 14px 40px;
  border-radius: 50px;
  box-shadow: 0 0 35px rgba(251, 191, 36, 0.7);
  animation: pulseGold 1.5s infinite alternate;
}}

@keyframes pulseGold {{
  0% {{ transform: scale(0.97); }}
  100% {{ transform: scale(1.04); }}
}}
</style>
</head>
<body>
  <div class="bg-glow-pink"></div>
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
    <div class="verified-badge">💎 Nạp Token Chính Chủ</div>
  </div>

  <div class="scene-container">
    <div class="buff-badge">
      ⚡ NẠP TRỰC TIẾP VÀO TÀI KHOẢN
    </div>

    <h1 class="headline-text">
      NẠP TỪ 1 TỶ ĐẾN 30 TỶ TOKEN
      <span class="headline-cyan">GIÁ CỰC SỐC CHỈ TỪ 4.000Đ!</span>
    </h1>

    <div class="power-level-card">
      <div class="battery-header">
        <div class="battery-title">⚡ BẢNG GIÁ BUFF TOKEN MUSE AI</div>
        <div class="battery-status">STATUS: ONLINE 24/7</div>
      </div>

      <div class="tiers-grid">
        <div class="tier-item active">
          <div class="tier-amount">1B</div>
          <div class="tier-price">5K</div>
          <div class="tier-unit">1 Tỷ Token</div>
        </div>
        <div class="tier-item active">
          <div class="tier-amount">5B</div>
          <div class="tier-price">11K</div>
          <div class="tier-unit">5 Tỷ Token</div>
        </div>
        <div class="tier-item active">
          <div class="tier-amount">10B</div>
          <div class="tier-price">35K</div>
          <div class="tier-unit">10 Tỷ Token</div>
        </div>
        <div class="tier-item active">
          <div class="tier-amount">20B</div>
          <div class="tier-price">55K</div>
          <div class="tier-unit">20 Tỷ Token</div>
        </div>
        <div class="tier-item active" style="border-color:#ec4899">
          <div class="tier-amount" style="color:#f472b6">30B</div>
          <div class="tier-price">75K</div>
          <div class="tier-unit">MAX VIP</div>
        </div>
      </div>

      <div class="buff-perks">
        <div class="buff-perk-item">
          <span>⚡</span>
          <span>Nạp trực tiếp vào nick</span>
        </div>
        <div class="buff-perk-item">
          <span>🛡️</span>
          <span>Bảo hành đủ số lượng</span>
        </div>
        <div class="buff-perk-item">
          <span>🤖</span>
          <span>Kích hoạt siêu tốc</span>
        </div>
      </div>
    </div>

    <div class="price-hero-tag">
      💰 GIÁ HỜI NHẤT THỊ TRƯỜNG CHỈ TỪ 4.000Đ!
    </div>
  </div>

  <div class="footer-caption-box">
    <div class="caption-pill">
      "Tại CapyGo, <span class="caption-cyan">nạp trực tiếp từ 1 đến 30 Tỷ token</span>, giá chỉ <span class="caption-highlight">từ bốn nghìn đồng</span>!"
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
{COMMON_CSS_MUSE_V2}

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

.ready-tag {{
  background: linear-gradient(90deg, #ec4899, #f59e0b);
  color: #ffffff;
  font-size: 20px;
  font-weight: 900;
  letter-spacing: 2px;
  padding: 10px 28px;
  border-radius: 30px;
  margin-bottom: 20px;
  box-shadow: 0 0 30px rgba(236, 72, 153, 0.5);
}}

.headline-text {{
  font-size: 50px;
  font-weight: 900;
  text-align: center;
  line-height: 1.18;
  letter-spacing: -1px;
  margin-bottom: 28px;
}}

.headline-pink {{
  background: linear-gradient(135deg, #f472b6, #ec4899);
  -webkit-background-clip: text;
  -webkit-text-fill-color: transparent;
}}

/* Account Cards Grid */
.acc-grid {{
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 22px;
  width: 100%;
  max-width: 960px;
  margin-bottom: 24px;
}}

.acc-card {{
  background: rgba(18, 14, 38, 0.88);
  border: 2px solid rgba(236, 72, 153, 0.4);
  border-radius: 26px;
  padding: 26px 20px;
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  box-shadow: 0 15px 40px rgba(0, 0, 0, 0.6);
  position: relative;
}}

.acc-card.vip {{
  border-color: #fbbf24;
  box-shadow: 0 15px 45px rgba(251, 191, 36, 0.25);
}}

.card-top-tag {{
  position: absolute;
  top: 12px;
  right: 14px;
  background: #ec4899;
  color: #fff;
  font-size: 13px;
  font-weight: 800;
  padding: 4px 12px;
  border-radius: 12px;
}}

.card-top-tag.gold {{
  background: #fbbf24;
  color: #090614;
}}

.acc-icon {{
  font-size: 46px;
  margin-bottom: 10px;
}}

.acc-name {{
  font-size: 22px;
  font-weight: 900;
  color: #ffffff;
  margin-bottom: 6px;
}}

.token-big {{
  font-family: 'Orbitron', monospace;
  font-size: 34px;
  font-weight: 900;
  color: #22d3ee;
  margin-bottom: 10px;
}}

.token-big.gold {{
  color: #fbbf24;
}}

.acc-sub {{
  font-size: 15px;
  color: #cbd5e1;
}}

/* Setup A-Z Banner */
.setup-banner {{
  width: 100%;
  max-width: 960px;
  background: linear-gradient(135deg, rgba(16, 185, 129, 0.2), rgba(6, 182, 212, 0.18));
  border: 2px solid #10b981;
  border-radius: 26px;
  padding: 22px 30px;
  display: flex;
  align-items: center;
  gap: 22px;
  box-shadow: 0 0 35px rgba(16, 185, 129, 0.3);
}}

.setup-icon {{
  width: 80px;
  height: 80px;
  border-radius: 50%;
  background: rgba(16, 185, 129, 0.15);
  border: 2px solid #10b981;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 38px;
  flex-shrink: 0;
}}

.setup-title {{
  font-size: 24px;
  font-weight: 900;
  color: #ffffff;
  margin-bottom: 6px;
}}

.setup-desc {{
  font-size: 17px;
  color: #cbd5e1;
  line-height: 1.4;
}}
</style>
</head>
<body>
  <div class="bg-glow-pink"></div>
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
    <div class="verified-badge">🎁 Sẵn Tài Khoản & Tạo Mới</div>
  </div>

  <div class="scene-container">
    <div class="ready-tag">
      ✨ CHƯA CÓ NICK? ĐỪNG LO LẮNG!
    </div>

    <h1 class="headline-text">
      CÓ SẴN ACC 1B VÀ 30B TOKEN
      <span class="headline-pink">HỖ TRỢ TẠO TÀI KHOẢN MỚI TỪ A-Z!</span>
    </h1>

    <div class="acc-grid">
      <div class="acc-card">
        <div class="card-top-tag">NHẬN NGAY</div>
        <div class="acc-icon">⚡</div>
        <div class="acc-name">ACC SẴN 1 TỶ</div>
        <div class="token-big">1B TOKENS</div>
        <div class="acc-sub">Cấp riêng tài khoản, vào là sáng tạo ngay!</div>
      </div>

      <div class="acc-card vip">
        <div class="card-top-tag gold">SIÊU VIP</div>
        <div class="acc-icon">💎</div>
        <div class="acc-name">ACC SẴN 30 TỶ</div>
        <div class="token-big gold">30B TOKENS</div>
        <div class="acc-sub">Dung lượng cực khủng cho Creator & Studio!</div>
      </div>
    </div>

    <div class="setup-banner">
      <div class="setup-icon">🤖</div>
      <div>
        <div class="setup-title">Hỗ Trợ Tạo Acc Muse AI Mới Từ A-Z</div>
        <div class="setup-desc">Bạn là người mới? CapyGo hỗ trợ tạo tài khoản hoàn chỉnh, có ngay nick dùng lập tức!</div>
      </div>
    </div>
  </div>

  <div class="footer-caption-box">
    <div class="caption-pill">
      "Chưa có tài khoản? Có ngay <span class="caption-cyan">acc 1 Tỷ và 30 Tỷ cấp sẵn</span>, hoặc được <span class="caption-highlight">hỗ trợ tạo mới từ A đến Z</span>!"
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
{COMMON_CSS_MUSE_V2}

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

.safe-tag {{
  background: linear-gradient(90deg, #10b981, #06b6d4);
  color: #ffffff;
  font-size: 20px;
  font-weight: 900;
  letter-spacing: 2px;
  padding: 10px 28px;
  border-radius: 30px;
  margin-bottom: 24px;
  box-shadow: 0 0 30px rgba(16, 185, 129, 0.5);
}}

.headline-text {{
  font-size: 54px;
  font-weight: 900;
  text-align: center;
  line-height: 1.15;
  letter-spacing: -1.5px;
  margin-bottom: 35px;
}}

.headline-green {{
  background: linear-gradient(135deg, #34d399, #10b981);
  -webkit-background-clip: text;
  -webkit-text-fill-color: transparent;
}}

/* Security Shield Box */
.security-card {{
  width: 100%;
  max-width: 900px;
  background: rgba(18, 14, 38, 0.9);
  border: 2px solid #10b981;
  border-radius: 32px;
  padding: 38px 40px;
  display: flex;
  align-items: center;
  justify-content: space-around;
  box-shadow: 0 25px 60px rgba(0, 0, 0, 0.7), 0 0 45px rgba(16, 185, 129, 0.25);
  margin-bottom: 30px;
}}

.shield-graphic {{
  text-align: center;
}}

.shield-icon-big {{
  font-size: 80px;
  filter: drop-shadow(0 0 25px rgba(16, 185, 129, 0.8));
}}

.shield-label {{
  font-size: 18px;
  color: #34d399;
  font-weight: 800;
  margin-top: 8px;
}}

.security-divider {{
  width: 2px;
  height: 110px;
  background: rgba(255, 255, 255, 0.15);
}}

.security-list {{
  display: flex;
  flex-direction: column;
  gap: 16px;
}}

.sec-item {{
  display: flex;
  align-items: center;
  gap: 16px;
  font-size: 22px;
  font-weight: 800;
  color: #ffffff;
}}

.sec-check {{
  color: #10b981;
  font-size: 26px;
}}

.fast-banner {{
  width: 100%;
  max-width: 900px;
  background: rgba(251, 191, 36, 0.15);
  border: 1px solid rgba(251, 191, 36, 0.4);
  border-radius: 20px;
  padding: 16px 28px;
  display: flex;
  align-items: center;
  justify-content: space-between;
}}

.fast-text {{
  font-size: 20px;
  font-weight: 800;
  color: #fbbf24;
}}

.fast-badge {{
  background: #fbbf24;
  color: #090614;
  font-weight: 900;
  font-size: 16px;
  padding: 6px 16px;
  border-radius: 20px;
}}
</style>
</head>
<body>
  <div class="bg-glow-pink"></div>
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
    <div class="verified-badge">🛡️ Bảo Mật Tuyệt Đối</div>
  </div>

  <div class="scene-container">
    <div class="safe-tag">
      🔒 AN TOÀN · TIỆN LỢI · TỰ ĐỘNG
    </div>

    <h1 class="headline-text">
      NẠP QUA MÃ MỜI SIÊU AN TOÀN
      <span class="headline-green">KHÔNG CẦN CUNG CẤP MẬT KHẨU!</span>
    </h1>

    <div class="security-card">
      <div class="shield-graphic">
        <div class="shield-icon-big">🛡️</div>
        <div class="shield-label">100% SECURE</div>
      </div>

      <div class="security-divider"></div>

      <div class="security-list">
        <div class="sec-item">
          <span class="sec-check">✓</span>
          <span>Chỉ cần gửi Invite Code</span>
        </div>
        <div class="sec-item">
          <span class="sec-check">✓</span>
          <span>Không cần mật khẩu nick</span>
        </div>
        <div class="sec-item">
          <span class="sec-check">✓</span>
          <span>Kích hoạt tự động sau 1 phút</span>
        </div>
      </div>
    </div>

    <div class="fast-banner">
      <div class="fast-text">⚡ Hệ thống xử lý tự động 24/7 - Không chờ đợi</div>
      <div class="fast-badge">SIÊU TỐC 60S</div>
    </div>
  </div>

  <div class="footer-caption-box">
    <div class="caption-pill">
      "Nạp siêu an toàn bằng mã mời, <span class="caption-highlight">không cần mật khẩu</span>, kích hoạt <span class="caption-cyan">tự động sau một phút</span>!"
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
{COMMON_CSS_MUSE_V2}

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
  background: linear-gradient(90deg, #ec4899, #8b5cf6);
  color: #ffffff;
  font-size: 20px;
  font-weight: 900;
  letter-spacing: 2px;
  padding: 10px 28px;
  border-radius: 30px;
  margin-bottom: 24px;
  box-shadow: 0 0 35px rgba(236, 72, 153, 0.6);
  animation: pulsePink 1.4s infinite alternate;
}}

@keyframes pulsePink {{
  0% {{ transform: scale(0.97); }}
  100% {{ transform: scale(1.04); }}
}}

.headline-text {{
  font-size: 56px;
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
  border: 2px solid #ec4899;
  border-radius: 32px;
  padding: 38px 40px;
  display: flex;
  flex-direction: column;
  align-items: center;
  box-shadow: 0 25px 70px rgba(0, 0, 0, 0.8), 0 0 50px rgba(236, 72, 153, 0.35);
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
  background: linear-gradient(135deg, #ec4899 0%, #a855f7 100%);
  color: #ffffff;
  font-size: 32px;
  font-weight: 900;
  text-align: center;
  padding: 24px;
  border-radius: 60px;
  box-shadow: 0 15px 45px rgba(236, 72, 153, 0.7);
  letter-spacing: 0.5px;
  margin-bottom: 22px;
  animation: pulseButton 1.2s infinite alternate ease-in-out;
}}

@keyframes pulseButton {{
  0% {{ transform: scale(0.98); box-shadow: 0 10px 30px rgba(236, 72, 153, 0.6); }}
  100% {{ transform: scale(1.03); box-shadow: 0 20px 55px rgba(236, 72, 153, 0.9); }}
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
  <div class="bg-glow-pink"></div>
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
      🔥 CƠ HỘI SỞ HỮU TOKEN GIÁ TỐT NHẤT
    </div>

    <h1 class="headline-text">
      SÁNG TẠO THẢ GA KHÔNG LO CẠN VÍ
      <span class="headline-gold">NẠP TOKEN MUSE AI NGAY HÔM NAY!</span>
    </h1>

    <div class="action-box">
      <div class="domain-pill">
        🌐 capygo.id.vn
      </div>

      <div class="cta-button">
        ⚡ SỞ HỮU TOKEN NGAY ⚡
      </div>

      <div class="feature-summary-row">
        <div class="summary-pill">✓ Giá Chỉ Từ 4K</div>
        <div class="summary-pill">✓ Nạp 1B Đến 30B</div>
        <div class="summary-pill">✓ Acc Sẵn 1B & 30B</div>
        <div class="summary-pill">✓ Hỗ trợ tạo Acc A-Z</div>
      </div>
    </div>
  </div>

  <div class="footer-caption-box">
    <div class="caption-pill">
      "Sáng tạo thả ga không lo cạn ví! Ghé ngay website <span class="caption-cyan">CapyGo</span> để nhận ưu đãi hôm nay!"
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
    print(f"Starting Playwright video render for {len(SCENE_GENERATORS)} Muse AI scenes (Version 2)...")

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
    print("\nAll 5 Muse AI Version 2 scenes rendered successfully!")

if __name__ == "__main__":
    render_all()
