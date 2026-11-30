import base64
import json
import os
import shutil
import subprocess
import time
from playwright.sync_api import sync_playwright

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
PUBLIC_DIR = os.path.abspath(os.path.join(BASE_DIR, "../../public"))
AUDIO_DIR = os.path.join(BASE_DIR, "audio_muse_v3")
CLIPS_DIR = os.path.join(BASE_DIR, "clips_muse_v3")
RECORD_TMP = os.path.join(BASE_DIR, "tmp_recordings_muse_v3")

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

COMMON_CSS_V3 = """
@import url('https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;600;700;800;900&family=JetBrains+Mono:wght@700;800&family=Orbitron:wght@700;900&display=swap');

* { box-sizing: border-box; margin: 0; padding: 0; }
body {
  width: 1080px;
  height: 1920px;
  background: #0b071a;
  color: #ffffff;
  font-family: 'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, sans-serif;
  position: relative;
  overflow: hidden;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
}

/* Ambient glow & cyber comic background */
.bg-glow-main {
  position: absolute;
  width: 950px;
  height: 950px;
  border-radius: 50%;
  background: radial-gradient(circle, rgba(168, 85, 247, 0.35) 0%, transparent 70%);
  top: 20%;
  left: 50%;
  transform: translate(-50%, -50%);
  z-index: 0;
  filter: blur(90px);
  animation: pulseGlow 4s infinite alternate ease-in-out;
}

.bg-glow-secondary {
  position: absolute;
  width: 850px;
  height: 850px;
  border-radius: 50%;
  background: radial-gradient(circle, rgba(6, 182, 212, 0.3) 0%, transparent 70%);
  bottom: 15%;
  right: -50px;
  z-index: 0;
  filter: blur(85px);
  animation: pulseGlow2 5s infinite alternate ease-in-out;
}

.bg-dots {
  position: absolute;
  inset: 0;
  background-image: radial-gradient(rgba(255, 255, 255, 0.12) 1.5px, transparent 1.5px);
  background-size: 36px 36px;
  z-index: 1;
  pointer-events: none;
}

@keyframes pulseGlow {
  0% { transform: translate(-50%, -50%) scale(0.9); }
  100% { transform: translate(-50%, -50%) scale(1.18); }
}

@keyframes pulseGlow2 {
  0% { transform: scale(0.85); }
  100% { transform: scale(1.2); }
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
  background: rgba(255, 255, 255, 0.1);
  backdrop-filter: blur(20px);
  padding: 10px 26px 10px 14px;
  border-radius: 50px;
  border: 2px solid rgba(255, 255, 255, 0.25);
  box-shadow: 0 10px 25px rgba(0, 0, 0, 0.5);
}

.brand-avatar {
  width: 52px;
  height: 52px;
  border-radius: 50%;
  border: 2px solid #fbbf24;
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
  background: linear-gradient(135deg, #a855f7, #6366f1);
  border: 2px solid rgba(255, 255, 255, 0.3);
  color: #ffffff;
  padding: 10px 22px;
  border-radius: 40px;
  font-size: 17px;
  font-weight: 800;
  box-shadow: 0 10px 25px rgba(168, 85, 247, 0.4);
}

/* Comic Sticker Base Style */
.comic-sticker {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  border: 3.5px solid #ffffff;
  border-radius: 20px;
  font-weight: 900;
  box-shadow: 0 12px 0 rgba(0, 0, 0, 0.6), 0 0 25px rgba(0,0,0,0.3);
  transform-origin: center center;
  animation: stickerWobble 3s infinite ease-in-out;
}

@keyframes stickerWobble {
  0%, 100% { transform: rotate(-2.5deg); }
  50% { transform: rotate(2.5deg); }
}

/* Character Hero Stage */
.character-stage {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  margin-bottom: 25px;
}

.character-avatar-wrap {
  position: relative;
  width: 250px;
  height: 250px;
  border-radius: 50%;
  padding: 8px;
  background: linear-gradient(135deg, #fbbf24, #a855f7, #06b6d4);
  box-shadow: 0 20px 50px rgba(0, 0, 0, 0.7), 0 0 45px rgba(168, 85, 247, 0.5);
  animation: floatChar 3.5s infinite alternate ease-in-out;
}

@keyframes floatChar {
  0% { transform: translateY(0px) scale(1); }
  100% { transform: translateY(-16px) scale(1.03); }
}

.character-img {
  width: 100%;
  height: 100%;
  border-radius: 50%;
  object-fit: cover;
  border: 4px solid #ffffff;
}

/* Comic Speech Bubble */
.speech-bubble {
  position: absolute;
  top: -45px;
  right: -130px;
  background: #ffffff;
  color: #0b071a;
  padding: 14px 26px;
  border-radius: 28px;
  border: 4px solid #0b071a;
  box-shadow: 0 10px 0 rgba(0, 0, 0, 0.5);
  font-weight: 900;
  font-size: 20px;
  max-width: 320px;
  line-height: 1.35;
  z-index: 20;
  animation: bubblePop 0.6s cubic-bezier(0.34, 1.56, 0.64, 1) both;
}

.speech-bubble::after {
  content: '';
  position: absolute;
  bottom: -16px;
  left: 30px;
  border-width: 16px 14px 0 0;
  border-style: solid;
  border-color: #ffffff transparent;
  display: block;
  width: 0;
}

@keyframes bubblePop {
  0% { transform: scale(0) rotate(-15deg); opacity: 0; }
  100% { transform: scale(1) rotate(0deg); opacity: 1; }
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
  background: rgba(11, 7, 26, 0.92);
  backdrop-filter: blur(20px);
  border: 2px solid rgba(251, 191, 36, 0.6);
  padding: 20px 36px;
  border-radius: 30px;
  font-size: 28px;
  font-weight: 800;
  line-height: 1.45;
  color: #ffffff;
  box-shadow: 0 15px 45px rgba(0, 0, 0, 0.7);
  max-width: 980px;
}

.caption-gold {
  color: #fbbf24;
  font-weight: 900;
  text-shadow: 0 0 16px rgba(251, 191, 36, 0.6);
}

.caption-cyan {
  color: #22d3ee;
  font-weight: 900;
  text-shadow: 0 0 16px rgba(34, 211, 238, 0.6);
}

.caption-pink {
  color: #f472b6;
  font-weight: 900;
  text-shadow: 0 0 16px rgba(244, 114, 182, 0.6);
}
"""

def get_html_scene_1():
    return f"""<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<style>
{COMMON_CSS_V3}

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

.tag-alert {{
  background: #ef4444;
  color: #ffffff;
  font-size: 20px;
  padding: 10px 28px;
  margin-bottom: 20px;
  animation: shakeAlert 1s infinite alternate ease-in-out;
}}

@keyframes shakeAlert {{
  0% {{ transform: rotate(-3deg) scale(0.98); }}
  100% {{ transform: rotate(3deg) scale(1.03); }}
}}

.headline-text {{
  font-size: 52px;
  font-weight: 900;
  text-align: center;
  line-height: 1.15;
  letter-spacing: -1.5px;
  margin-bottom: 30px;
}}

.headline-red {{
  background: linear-gradient(135deg, #f87171, #ef4444);
  -webkit-background-clip: text;
  -webkit-text-fill-color: transparent;
  display: block;
}}

/* Character with sweat drops & alert */
.character-stage-s1 {{
  position: relative;
  margin-bottom: 30px;
}}

.cry-drop {{
  position: absolute;
  font-size: 44px;
  animation: dropRain 1.5s infinite ease-in;
}}

.drop-left {{ top: 40px; left: -25px; }}
.drop-right {{ top: 50px; right: -25px; animation-delay: 0.7s; }}

@keyframes dropRain {{
  0% {{ transform: translateY(0) scale(0.8); opacity: 0; }}
  40% {{ opacity: 1; }}
  100% {{ transform: translateY(50px) scale(1.1); opacity: 0; }}
}}

.sticker-zero-token {{
  position: absolute;
  bottom: -20px;
  background: #ef4444;
  color: #ffffff;
  font-size: 22px;
  padding: 10px 24px;
  z-index: 25;
  box-shadow: 0 10px 0 #991b1b, 0 0 30px rgba(239, 68, 68, 0.8);
}}

/* Rescue comic box */
.rescue-card {{
  width: 100%;
  max-width: 940px;
  background: linear-gradient(135deg, rgba(168, 85, 247, 0.25), rgba(251, 191, 36, 0.2));
  border: 3px solid #fbbf24;
  border-radius: 30px;
  padding: 24px 35px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  box-shadow: 0 15px 45px rgba(0, 0, 0, 0.7), 0 0 35px rgba(251, 191, 36, 0.3);
  animation: popBounce 0.8s 2s both cubic-bezier(0.34, 1.56, 0.64, 1);
}}

@keyframes popBounce {{
  0% {{ transform: scale(0.6) translateY(50px); opacity: 0; }}
  100% {{ transform: scale(1) translateY(0); opacity: 1; }}
}}

.rescue-left {{
  display: flex;
  align-items: center;
  gap: 18px;
}}

.rescue-icon {{
  font-size: 45px;
}}

.rescue-title {{
  font-size: 26px;
  font-weight: 900;
  color: #ffffff;
}}

.rescue-sub {{
  font-size: 17px;
  color: #fde68a;
  margin-top: 4px;
}}

.rescue-badge {{
  background: #fbbf24;
  color: #0b071a;
  font-size: 20px;
  padding: 12px 24px;
}}
</style>
</head>
<body>
  <div class="bg-glow-main"></div>
  <div class="bg-glow-secondary"></div>
  <div class="bg-dots"></div>

  <div class="header-bar">
    <div class="brand-pill">
      <img src="{AVATAR_B64}" class="brand-avatar">
      <div>
        <div class="brand-name">CapyGo</div>
        <div class="brand-sub">capygo.id.vn</div>
      </div>
    </div>
    <div class="header-tag">✨ Bé Capy Cứu Nguy</div>
  </div>

  <div class="scene-container">
    <div class="comic-sticker tag-alert">
      <span>😱</span> CẢNH BÁO CẠN KIỆT TOKEN
    </div>

    <h1 class="headline-text">
      ĐANG TẠO ẢNH MUSE AI CỰC CUỐN
      <span class="headline-red">BỖNG DƯNG HẾT SẠCH TOKEN?!</span>
    </h1>

    <div class="character-stage character-stage-s1">
      <div class="cry-drop drop-left">💧</div>
      <div class="cry-drop drop-right">💧</div>

      <div class="character-avatar-wrap">
        <img src="{AVATAR_B64}" class="character-img">
      </div>

      <div class="speech-bubble">
        Huhu, đang vẽ dở mà cạn token rồi! Cứu Capy với! 😭
      </div>

      <div class="comic-sticker sticker-zero-token">
        <span>⚠️</span> BALANCE: 0 TOKEN!
      </div>
    </div>

    <div class="rescue-card">
      <div class="rescue-left">
        <div class="rescue-icon">💡</div>
        <div>
          <div class="rescue-title">BÉ CAPY CHỈ BÍ KÍP CHO BẠN!</div>
          <div class="rescue-sub">Kho Token Muse AI giá rẻ siêu tốc đã có tại CapyGo!</div>
        </div>
      </div>
      <div class="comic-sticker rescue-badge">
        <span>⚡</span> BẬT MÍ NGAY
      </div>
    </div>
  </div>

  <div class="footer-caption-box">
    <div class="caption-pill">
      "Đang tạo ảnh bằng Muse AI mà <span class="caption-gold">hết sạch token</span>? Để <span class="caption-pink">Bé Capy</span> chỉ cho bạn bí kíp này nhé!"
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
{COMMON_CSS_V3}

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

.tag-vip {{
  background: linear-gradient(90deg, #ec4899, #fbbf24);
  color: #0b071a;
  font-size: 20px;
  padding: 10px 28px;
  margin-bottom: 20px;
}}

.headline-text {{
  font-size: 52px;
  font-weight: 900;
  text-align: center;
  line-height: 1.15;
  letter-spacing: -1.5px;
  margin-bottom: 28px;
}}

.headline-gold {{
  background: linear-gradient(135deg, #fbbf24, #f59e0b);
  -webkit-background-clip: text;
  -webkit-text-fill-color: transparent;
  display: block;
}}

/* Center stage: Capy with sunglasses holding chests */
.center-deck {{
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 24px;
  width: 100%;
  max-width: 980px;
  margin-bottom: 25px;
}}

.side-chest {{
  flex: 1;
  background: rgba(18, 14, 38, 0.9);
  border: 3px solid #a855f7;
  border-radius: 28px;
  padding: 24px 18px;
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  box-shadow: 0 15px 40px rgba(0, 0, 0, 0.7);
  position: relative;
}}

.chest-vip {{
  border-color: #fbbf24;
  box-shadow: 0 15px 45px rgba(251, 191, 36, 0.3);
}}

.chest-icon {{
  font-size: 46px;
  margin-bottom: 8px;
}}

.chest-title {{
  font-size: 22px;
  font-weight: 900;
  color: #ffffff;
  margin-bottom: 6px;
}}

.chest-amount {{
  font-family: 'Orbitron', monospace;
  font-size: 32px;
  font-weight: 900;
  color: #22d3ee;
  margin-bottom: 8px;
}}

.chest-vip .chest-amount {{
  color: #fbbf24;
}}

.chest-desc {{
  font-size: 15px;
  color: #cbd5e1;
}}

/* Mini Character In Center */
.mini-char-wrap {{
  width: 150px;
  height: 150px;
  border-radius: 50%;
  padding: 6px;
  background: linear-gradient(135deg, #fbbf24, #ec4899);
  box-shadow: 0 0 35px rgba(251, 191, 36, 0.5);
  flex-shrink: 0;
  position: relative;
}}

.mini-char-img {{
  width: 100%;
  height: 100%;
  border-radius: 50%;
  object-fit: cover;
  border: 3px solid #ffffff;
}}

.glasses-overlay {{
  position: absolute;
  top: 42px;
  left: 25px;
  font-size: 40px;
  filter: drop-shadow(0 4px 6px rgba(0,0,0,0.6));
}}

/* 4K Super Tag Banner */
.super-buff-bar {{
  width: 100%;
  max-width: 980px;
  background: linear-gradient(135deg, rgba(6, 182, 212, 0.2), rgba(168, 85, 247, 0.25));
  border: 3px solid #22d3ee;
  border-radius: 28px;
  padding: 22px 30px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  box-shadow: 0 0 45px rgba(6, 182, 212, 0.35);
}}

.buff-left {{
  display: flex;
  flex-direction: column;
  gap: 4px;
}}

.buff-title {{
  font-size: 24px;
  font-weight: 900;
  color: #ffffff;
}}

.buff-sub {{
  font-size: 16px;
  color: #a5f3fc;
  font-weight: 700;
}}

.sticker-4k {{
  background: #fbbf24;
  color: #0b071a;
  font-size: 22px;
  padding: 12px 26px;
  box-shadow: 0 10px 0 #b45309;
  animation: pulse4K 1.3s infinite alternate;
}}

@keyframes pulse4K {{
  0% {{ transform: scale(0.96) rotate(-2deg); }}
  100% {{ transform: scale(1.05) rotate(2deg); }}
}}
</style>
</head>
<body>
  <div class="bg-glow-main"></div>
  <div class="bg-glow-secondary"></div>
  <div class="bg-dots"></div>

  <div class="header-bar">
    <div class="brand-pill">
      <img src="{AVATAR_B64}" class="brand-avatar">
      <div>
        <div class="brand-name">CapyGo</div>
        <div class="brand-sub">capygo.id.vn</div>
      </div>
    </div>
    <div class="header-tag">💎 Tổng Kho Token Muse AI</div>
  </div>

  <div class="scene-container">
    <div class="comic-sticker tag-vip">
      <span>🔥</span> KHO ACC SẴN & BUFF TOKEN
    </div>

    <h1 class="headline-text">
      CÓ SẴN ACC 1 TỶ & 30 TỶ TOKEN
      <span class="headline-gold">NẠP VÀO NICK GIÁ CHỈ TỪ 4.000Đ!</span>
    </h1>

    <div class="center-deck">
      <!-- 1B Chest -->
      <div class="side-chest">
        <div class="chest-icon">⚡</div>
        <div class="chest-title">ACC SẴN 1B</div>
        <div class="chest-amount">1 TỶ TOKEN</div>
        <div class="chest-desc">Cấp nick riêng, nhận dùng ngay!</div>
      </div>

      <!-- Center Capy -->
      <div class="mini-char-wrap">
        <img src="{AVATAR_B64}" class="mini-char-img">
        <div class="glasses-overlay">😎</div>
      </div>

      <!-- 30B Chest -->
      <div class="side-chest chest-vip">
        <div class="chest-icon">💎</div>
        <div class="chest-title">ACC SẴN 30B</div>
        <div class="chest-amount">30 TỶ TOKEN</div>
        <div class="chest-desc">Kho cực đại cho Creator & Studio!</div>
      </div>
    </div>

    <!-- 4K Buff Banner -->
    <div class="super-buff-bar">
      <div class="buff-left">
        <div class="buff-title">⚡ HOẶC NẠP TRỰC TIẾP VÀO TÀI KHOẢN BẠN</div>
        <div class="buff-sub">Đa dạng gói 1B • 5B • 10B • 20B • 30B Token</div>
      </div>
      <div class="comic-sticker sticker-4k">
        <span>💰</span> CHỈ TỪ 4.000Đ!
      </div>
    </div>
  </div>

  <div class="footer-caption-box">
    <div class="caption-pill">
      "Có sẵn tài khoản <span class="caption-cyan">1 Tỷ và 30 Tỷ token</span> dùng ngay! Hoặc nạp trực tiếp vào nick giá <span class="caption-gold">chỉ từ 4.000đ</span>!"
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
{COMMON_CSS_V3}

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

.tag-support {{
  background: linear-gradient(90deg, #10b981, #06b6d4);
  color: #0b071a;
  font-size: 20px;
  padding: 10px 28px;
  margin-bottom: 20px;
}}

.headline-text {{
  font-size: 52px;
  font-weight: 900;
  text-align: center;
  line-height: 1.15;
  letter-spacing: -1.5px;
  margin-bottom: 30px;
}}

.headline-green {{
  background: linear-gradient(135deg, #34d399, #10b981);
  -webkit-background-clip: text;
  -webkit-text-fill-color: transparent;
  display: block;
}}

/* Character with wrench & toolbox */
.char-tech-stage {{
  position: relative;
  margin-bottom: 30px;
}}

.wrench-prop {{
  position: absolute;
  top: 10px;
  right: -30px;
  font-size: 55px;
  animation: toolSwing 2s infinite ease-in-out;
}}

@keyframes toolSwing {{
  0%, 100% {{ transform: rotate(-15deg); }}
  50% {{ transform: rotate(20deg); }}
}}

.speech-bubble-s3 {{
  top: -45px;
  right: -140px;
}}

/* Setup Steps Card */
.support-steps-card {{
  width: 100%;
  max-width: 940px;
  background: rgba(18, 14, 38, 0.9);
  border: 3px solid #10b981;
  border-radius: 30px;
  padding: 26px 36px;
  box-shadow: 0 15px 45px rgba(0, 0, 0, 0.7), 0 0 35px rgba(16, 185, 129, 0.3);
  display: flex;
  flex-direction: column;
  gap: 16px;
}}

.steps-row {{
  display: flex;
  align-items: center;
  justify-content: space-around;
}}

.step-box {{
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  text-align: center;
}}

.step-num {{
  width: 44px;
  height: 44px;
  border-radius: 50%;
  background: #10b981;
  color: #0b071a;
  font-size: 22px;
  font-weight: 900;
  display: flex;
  align-items: center;
  justify-content: center;
}}

.step-text {{
  font-size: 18px;
  font-weight: 800;
  color: #ffffff;
}}

.step-arrow {{
  font-size: 28px;
  color: #34d399;
}}
</style>
</head>
<body>
  <div class="bg-glow-main"></div>
  <div class="bg-glow-secondary"></div>
  <div class="bg-dots"></div>

  <div class="header-bar">
    <div class="brand-pill">
      <img src="{AVATAR_B64}" class="brand-avatar">
      <div>
        <div class="brand-name">CapyGo</div>
        <div class="brand-sub">capygo.id.vn</div>
      </div>
    </div>
    <div class="header-tag">🤖 Hỗ Trợ Tận Tâm 24/7</div>
  </div>

  <div class="scene-container">
    <div class="comic-sticker tag-support">
      <span>✨</span> DỊCH VỤ TRỌN GÓI CHO NGƯỜI MỚI
    </div>

    <h1 class="headline-text">
      CHƯA CÓ TÀI KHOẢN MUSE AI?
      <span class="headline-green">CAPYGO HỖ TRỢ TẠO MỚI TỪ A-Z!</span>
    </h1>

    <div class="character-stage char-tech-stage">
      <div class="wrench-prop">🔧</div>

      <div class="character-avatar-wrap" style="background: linear-gradient(135deg, #10b981, #22d3ee);">
        <img src="{AVATAR_B64}" class="character-img">
      </div>

      <div class="speech-bubble speech-bubble-s3">
        Đừng lo, Capy setup nick từ A-Z dùng liền nha! 😉
      </div>

      <div class="comic-sticker" style="position:absolute; bottom:-18px; background:#10b981; color:#0b071a; font-size:20px; padding:8px 22px;">
        <span>✓</span> SETUP NHANH TRONG 1 PHÚT
      </div>
    </div>

    <div class="support-steps-card">
      <div class="steps-row">
        <div class="step-box">
          <div class="step-num">1</div>
          <div class="step-text">Ghé CapyGo</div>
        </div>
        <div class="step-arrow">➔</div>
        <div class="step-box">
          <div class="step-num">2</div>
          <div class="step-text">Chọn Tạo Acc Mới</div>
        </div>
        <div class="step-arrow">➔</div>
        <div class="step-box">
          <div class="step-num">3</div>
          <div class="step-text">Nhận Nick Dùng Ngay!</div>
        </div>
      </div>
    </div>
  </div>

  <div class="footer-caption-box">
    <div class="caption-pill">
      "Chưa có tài khoản? Đừng lo, <span class="caption-cyan">CapyGo hỗ trợ tạo mới</span> từ <span class="caption-gold">A đến Z</span>!"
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
{COMMON_CSS_V3}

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

.tag-shield {{
  background: #10b981;
  color: #ffffff;
  font-size: 20px;
  padding: 10px 28px;
  margin-bottom: 20px;
}}

.headline-text {{
  font-size: 52px;
  font-weight: 900;
  text-align: center;
  line-height: 1.15;
  letter-spacing: -1.5px;
  margin-bottom: 30px;
}}

.headline-cyan {{
  background: linear-gradient(135deg, #22d3ee, #06b6d4);
  -webkit-background-clip: text;
  -webkit-text-fill-color: transparent;
  display: block;
}}

/* Character holding glowing shield */
.char-shield-stage {{
  position: relative;
  margin-bottom: 25px;
}}

.shield-prop {{
  position: absolute;
  top: -10px;
  left: -40px;
  font-size: 70px;
  filter: drop-shadow(0 0 25px rgba(16, 185, 129, 0.8));
  animation: shieldPulse 2s infinite alternate;
}}

@keyframes shieldPulse {{
  0% {{ transform: scale(0.95); }}
  100% {{ transform: scale(1.1); filter: drop-shadow(0 0 35px rgba(16, 185, 129, 1)); }}
}}

.speech-bubble-s4 {{
  top: -45px;
  right: -130px;
}}

/* Security features grid */
.sec-grid {{
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 20px;
  width: 100%;
  max-width: 940px;
}}

.sec-card {{
  background: rgba(18, 14, 38, 0.9);
  border: 2px solid rgba(255, 255, 255, 0.15);
  border-radius: 24px;
  padding: 22px 24px;
  display: flex;
  align-items: center;
  gap: 16px;
  box-shadow: 0 10px 30px rgba(0, 0, 0, 0.6);
}}

.sec-card.highlight {{
  border-color: #22d3ee;
  background: rgba(6, 182, 212, 0.15);
}}

.sec-icon {{
  font-size: 40px;
  flex-shrink: 0;
}}

.sec-title {{
  font-size: 20px;
  font-weight: 900;
  color: #ffffff;
}}

.sec-desc {{
  font-size: 15px;
  color: #cbd5e1;
  margin-top: 2px;
}}
</style>
</head>
<body>
  <div class="bg-glow-main"></div>
  <div class="bg-glow-secondary"></div>
  <div class="bg-dots"></div>

  <div class="header-bar">
    <div class="brand-pill">
      <img src="{AVATAR_B64}" class="brand-avatar">
      <div>
        <div class="brand-name">CapyGo</div>
        <div class="brand-sub">capygo.id.vn</div>
      </div>
    </div>
    <div class="header-tag">🛡️ An Toàn Tuyệt Đối</div>
  </div>

  <div class="scene-container">
    <div class="comic-sticker tag-shield">
      <span>🔒</span> BẢO MẬT 100% TUYỆT ĐỐI
    </div>

    <h1 class="headline-text">
      NẠP SIÊU AN TOÀN BẰNG MÃ MỜI
      <span class="headline-cyan">KHÔNG CẦN CUNG CẤP MẬT KHẨU!</span>
    </h1>

    <div class="character-stage char-shield-stage">
      <div class="shield-prop">🛡️</div>

      <div class="character-avatar-wrap" style="background: linear-gradient(135deg, #10b981, #06b6d4);">
        <img src="{AVATAR_B64}" class="character-img">
      </div>

      <div class="speech-bubble speech-bubble-s4">
        Chỉ cần Invite Code! Nick của bạn an toàn 100%! 🔒
      </div>

      <div class="comic-sticker" style="position:absolute; bottom:-18px; background:#22d3ee; color:#0b071a; font-size:20px; padding:8px 22px;">
        <span>⚡</span> TỰ ĐỘNG SAU 1 PHÚT
      </div>
    </div>

    <div class="sec-grid">
      <div class="sec-card highlight">
        <div class="sec-icon">🔑</div>
        <div>
          <div class="sec-title">Chỉ Cần Mã Mời</div>
          <div class="sec-desc">Không chạm mật khẩu hay thông tin riêng tư</div>
        </div>
      </div>

      <div class="sec-card highlight">
        <div class="sec-icon">💎</div>
        <div>
          <div class="sec-title">Bảo Hành Đủ Token</div>
          <div class="sec-desc">Cam kết trọn vẹn số dư, hỗ trợ chu đáo</div>
        </div>
      </div>
    </div>
  </div>

  <div class="footer-caption-box">
    <div class="caption-pill">
      "Nạp siêu an toàn bằng mã mời, <span class="caption-cyan">không cần mật khẩu</span>, kích hoạt <span class="caption-gold">tự động sau một phút</span>!"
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
{COMMON_CSS_V3}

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

.tag-cta {{
  background: linear-gradient(90deg, #ec4899, #fbbf24);
  color: #0b071a;
  font-size: 20px;
  padding: 10px 28px;
  margin-bottom: 20px;
}}

.headline-text {{
  font-size: 54px;
  font-weight: 900;
  text-align: center;
  line-height: 1.15;
  letter-spacing: -1.5px;
  margin-bottom: 25px;
}}

.headline-gold {{
  background: linear-gradient(135deg, #fbbf24, #f59e0b);
  -webkit-background-clip: text;
  -webkit-text-fill-color: transparent;
  display: block;
}}

/* Character waving with heart particles */
.char-waving-stage {{
  position: relative;
  margin-bottom: 25px;
}}

.heart-particle {{
  position: absolute;
  font-size: 40px;
  animation: floatHeart 2s infinite ease-out;
}}

.heart-1 {{ top: 10px; left: -30px; }}
.heart-2 {{ top: 0px; right: -30px; animation-delay: 0.8s; }}

@keyframes floatHeart {{
  0% {{ transform: translateY(0) scale(0.6); opacity: 0; }}
  50% {{ opacity: 1; }}
  100% {{ transform: translateY(-40px) scale(1.1); opacity: 0; }}
}}

.speech-bubble-s5 {{
  top: -45px;
  right: -140px;
}}

/* Action Box */
.action-box {{
  width: 100%;
  max-width: 920px;
  background: rgba(18, 14, 38, 0.92);
  border: 3px solid #fbbf24;
  border-radius: 32px;
  padding: 30px 40px;
  display: flex;
  flex-direction: column;
  align-items: center;
  box-shadow: 0 20px 60px rgba(0, 0, 0, 0.8), 0 0 45px rgba(251, 191, 36, 0.35);
}}

.domain-pill {{
  background: rgba(6, 182, 212, 0.15);
  border: 2px solid #22d3ee;
  padding: 10px 32px;
  border-radius: 40px;
  font-size: 32px;
  font-weight: 900;
  color: #22d3ee;
  letter-spacing: 1px;
  margin-bottom: 18px;
  box-shadow: 0 0 30px rgba(6, 182, 212, 0.4);
}}

.cta-button {{
  width: 100%;
  max-width: 650px;
  background: linear-gradient(135deg, #fbbf24 0%, #f59e0b 100%);
  color: #0b071a;
  font-size: 32px;
  font-weight: 900;
  text-align: center;
  padding: 22px;
  border-radius: 60px;
  box-shadow: 0 15px 45px rgba(251, 191, 36, 0.7);
  letter-spacing: 0.5px;
  margin-bottom: 18px;
  animation: pulseButton 1.2s infinite alternate ease-in-out;
}}

@keyframes pulseButton {{
  0% {{ transform: scale(0.98); box-shadow: 0 10px 30px rgba(251, 191, 36, 0.6); }}
  100% {{ transform: scale(1.03); box-shadow: 0 20px 55px rgba(251, 191, 36, 0.9); }}
}}

.stickers-summary {{
  display: flex;
  gap: 14px;
  justify-content: center;
  flex-wrap: wrap;
}}

.sticker-pill {{
  background: rgba(255, 255, 255, 0.1);
  border: 2px solid rgba(255, 255, 255, 0.3);
  padding: 6px 18px;
  border-radius: 20px;
  font-size: 16px;
  font-weight: 800;
  color: #ffffff;
}}
</style>
</head>
<body>
  <div class="bg-glow-main"></div>
  <div class="bg-glow-secondary"></div>
  <div class="bg-dots"></div>

  <div class="header-bar">
    <div class="brand-pill">
      <img src="{AVATAR_B64}" class="brand-avatar">
      <div>
        <div class="brand-name">CapyGo</div>
        <div class="brand-sub">capygo.id.vn</div>
      </div>
    </div>
    <div class="header-tag">⚡ Nhận Ưu Đãi Hôm Nay</div>
  </div>

  <div class="scene-container">
    <div class="comic-sticker tag-cta">
      <span>🎉</span> SẮM TOKEN GIÁ HỜI NGAY
    </div>

    <h1 class="headline-text">
      SÁNG TẠO THẢ GA KHÔNG LO CẠN VÍ
      <span class="headline-gold">LÊN NGAY CAPYGO NHẬN TOKEN!</span>
    </h1>

    <div class="character-stage char-waving-stage">
      <div class="heart-particle heart-1">💕</div>
      <div class="heart-particle heart-2">✨</div>

      <div class="character-avatar-wrap" style="background: linear-gradient(135deg, #fbbf24, #ec4899);">
        <img src="{AVATAR_B64}" class="character-img">
      </div>

      <div class="speech-bubble speech-bubble-s5">
        Lên CapyGo ngay hôm nay nha cả nhà! 💕
      </div>

      <div class="comic-sticker" style="position:absolute; bottom:-18px; background:#fbbf24; color:#0b071a; font-size:20px; padding:8px 22px;">
        <span>🔥</span> GIÁ CHỈ TỪ 4K
      </div>
    </div>

    <div class="action-box">
      <div class="domain-pill">
        🌐 capygo.id.vn
      </div>

      <div class="cta-button">
        ⚡ SỞ HỮU TOKEN NGAY ⚡
      </div>

      <div class="stickers-summary">
        <div class="sticker-pill">✓ Giá từ 4.000đ</div>
        <div class="sticker-pill">✓ Acc 1B & 30B</div>
        <div class="sticker-pill">✓ Tạo Acc A-Z</div>
        <div class="sticker-pill">✓ Tự Động 24/7</div>
      </div>
    </div>
  </div>

  <div class="footer-caption-box">
    <div class="caption-pill">
      "Sáng tạo thả ga không lo cạn ví! Ghé ngay website <span class="caption-cyan">CapyGo</span> để <span class="caption-gold">nhận ưu đãi hôm nay</span>!"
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
    print(f"Starting Playwright video render for {len(SCENE_GENERATORS)} Muse AI scenes (Version 3 - Character & Comic)...")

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
    print("\nAll 5 Muse AI Version 3 scenes rendered successfully!")

if __name__ == "__main__":
    render_all()
