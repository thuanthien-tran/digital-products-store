import os
import json
import subprocess
from playwright.sync_api import sync_playwright

BASE_DIR = r"c:\Users\thuan\Downloads\WEB PROJECT"
SCRIPT_DIR = os.path.join(BASE_DIR, "accgiare-clone", "scripts", "video-gen-claude-v2")
AUDIO_DIR = os.path.join(SCRIPT_DIR, "audio_claude_v2")
CLIPS_DIR = os.path.join(SCRIPT_DIR, "clips_claude_v2")
TMP_RECORDINGS = os.path.join(SCRIPT_DIR, "tmp_recordings_claude_v2")

os.makedirs(CLIPS_DIR, exist_ok=True)
os.makedirs(TMP_RECORDINGS, exist_ok=True)

HTML_SCENES = {
    "scene1": """<!DOCTYPE html>
<html lang="vi">
<head>
<meta charset="UTF-8">
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
  body {
    width: 1080px; height: 1920px; background: radial-gradient(circle at 50% 20%, #1e1b4b 0%, #0f172a 60%, #020617 100%);
    color: #fff; overflow: hidden; position: relative; display: flex; flex-direction: column; align-items: center; justify-content: space-between;
    padding: 100px 50px 120px;
  }
  
  /* Background grid */
  .grid-bg {
    position: absolute; inset: 0;
    background-image: linear-gradient(rgba(255,255,255,0.03) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.03) 1px, transparent 1px);
    background-size: 60px 60px; z-index: 1;
  }
  
  .header {
    z-index: 10; text-align: center;
    animation: fadeInDown 0.8s ease-out forwards;
  }
  .tag {
    display: inline-block; padding: 12px 30px; background: rgba(239, 68, 68, 0.2); border: 2px solid #ef4444;
    border-radius: 50px; font-size: 28px; font-weight: 800; color: #fca5a5; letter-spacing: 2px; text-transform: uppercase;
    box-shadow: 0 0 30px rgba(239, 68, 68, 0.4); margin-bottom: 25px;
  }
  .title {
    font-size: 68px; font-weight: 900; line-height: 1.2;
    background: linear-gradient(180deg, #ffffff 0%, #cbd5e1 100%);
    -webkit-background-clip: text; -webkit-text-fill-color: transparent;
  }
  .title span { color: #f59e0b; -webkit-text-fill-color: #f59e0b; text-shadow: 0 0 30px rgba(245, 158, 11, 0.5); }
  
  /* VS Arena */
  .arena {
    z-index: 10; width: 100%; display: flex; align-items: center; justify-content: space-between; position: relative;
    margin: 40px 0;
  }
  
  .card-left {
    width: 440px; height: 750px; border-radius: 36px; padding: 40px 30px;
    background: linear-gradient(160deg, rgba(30, 20, 25, 0.9) 0%, rgba(15, 10, 15, 0.95) 100%);
    border: 3px solid rgba(239, 68, 68, 0.5); box-shadow: 0 20px 50px rgba(239, 68, 68, 0.2);
    display: flex; flex-direction: column; align-items: center; justify-content: space-between;
    animation: slideInLeft 0.9s cubic-bezier(0.16, 1, 0.3, 1) forwards;
  }
  
  .card-right {
    width: 440px; height: 750px; border-radius: 36px; padding: 40px 30px;
    background: linear-gradient(160deg, rgba(16, 50, 35, 0.9) 0%, rgba(8, 28, 20, 0.95) 100%);
    border: 3px solid rgba(16, 185, 129, 0.7); box-shadow: 0 20px 60px rgba(16, 185, 129, 0.35);
    display: flex; flex-direction: column; align-items: center; justify-content: space-between;
    animation: slideInRight 0.9s cubic-bezier(0.16, 1, 0.3, 1) forwards;
  }
  
  .card-badge {
    padding: 8px 20px; border-radius: 20px; font-size: 22px; font-weight: 800; text-transform: uppercase;
  }
  .badge-red { background: rgba(239,68,68,0.25); color: #f87171; border: 1px solid #ef4444; }
  .badge-green { background: rgba(16,185,129,0.25); color: #34d399; border: 1px solid #10b981; }
  
  .card-name { font-size: 38px; font-weight: 900; margin-top: 15px; text-align: center; }
  .card-price { font-size: 56px; font-weight: 900; margin: 20px 0; text-align: center; }
  .price-red { color: #f87171; text-shadow: 0 0 20px rgba(239,68,68,0.5); }
  .price-green { color: #34d399; text-shadow: 0 0 20px rgba(16,185,129,0.5); }
  
  .card-list { width: 100%; display: flex; flex-direction: column; gap: 18px; }
  .list-item { font-size: 24px; font-weight: 600; display: flex; align-items: center; gap: 12px; }
  .item-bad { color: #fca5a5; }
  .item-good { color: #a7f3d0; }
  
  /* VS Badge Center */
  .vs-badge {
    position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%);
    width: 140px; height: 140px; border-radius: 50%;
    background: linear-gradient(135deg, #f59e0b, #d97706);
    border: 6px solid #0f172a; box-shadow: 0 0 50px rgba(245, 158, 11, 0.8);
    display: flex; align-items: center; justify-content: center;
    font-size: 48px; font-weight: 900; color: #fff; z-index: 20;
    animation: pulseGlow 1.5s infinite alternate;
  }
  
  /* Bottom Question Callout */
  .bottom-banner {
    z-index: 10; width: 100%; border-radius: 28px; padding: 35px 40px;
    background: rgba(15, 23, 42, 0.85); backdrop-filter: blur(20px);
    border: 2px solid rgba(255,255,255,0.15); text-align: center;
    box-shadow: 0 20px 50px rgba(0,0,0,0.5);
    animation: fadeInUp 0.8s ease-out 0.3s both;
  }
  .banner-text { font-size: 38px; font-weight: 800; color: #f8fafc; }
  .banner-sub { font-size: 28px; color: #94a3b8; margin-top: 10px; font-weight: 500; }
  
  @keyframes fadeInDown { from { opacity: 0; transform: translateY(-40px); } to { opacity: 1; transform: translateY(0); } }
  @keyframes fadeInUp { from { opacity: 0; transform: translateY(40px); } to { opacity: 1; transform: translateY(0); } }
  @keyframes slideInLeft { from { opacity: 0; transform: translateX(-60px); } to { opacity: 1; transform: translateX(0); } }
  @keyframes slideInRight { from { opacity: 0; transform: translateX(60px); } to { opacity: 1; transform: translateX(0); } }
  @keyframes pulseGlow { 0% { transform: translate(-50%, -50%) scale(1); filter: brightness(1); } 100% { transform: translate(-50%, -50%) scale(1.1); filter: brightness(1.2) drop-shadow(0 0 30px #f59e0b); } }
</style>
</head>
<body>
  <div class="grid-bg"></div>
  
  <div class="header">
    <div class="tag">⚠️ CẢNH BÁO LÃNG PHÍ</div>
    <div class="title">ĐỪNG MUA <span>CLAUDE PRO</span><br>KHI CHƯA BIẾT ĐIỀU NÀY!</div>
  </div>
  
  <div class="arena">
    <!-- Left: Claude Pro -->
    <div class="card-left">
      <div class="card-badge badge-red">ĐẮT ĐỎ & BỊ GIỚI HẠN</div>
      <div class="card-name">Claude Pro</div>
      <div class="card-price price-red">$20<span style="font-size:26px;color:#94a3b8">/tháng</span><br><span style="font-size:28px;font-weight:700">~520.000đ</span></div>
      <div class="card-list">
        <div class="list-item item-bad">❌ Phí cố định mỗi tháng</div>
        <div class="list-item item-bad">❌ Không dùng vẫn mất</div>
        <div class="list-item item-bad">❌ Chặn tin nhắn mỗi 5h</div>
        <div class="list-item item-bad">❌ Không hỗ trợ Cursor</div>
      </div>
    </div>
    
    <!-- VS Center -->
    <div class="vs-badge">VS</div>
    
    <!-- Right: Claude API Token -->
    <div class="card-right">
      <div class="card-badge badge-green">TIẾT KIỆM 80%</div>
      <div class="card-name">Claude API Token</div>
      <div class="card-price price-green">29.000đ<br><span style="font-size:26px;color:#6ee7b7">Dùng bao nhiêu trả bấy nhiêu</span></div>
      <div class="card-list">
        <div class="list-item item-good">✅ Không thời hạn tháng</div>
        <div class="list-item item-good">✅ Dùng đến đâu trừ đến đó</div>
        <div class="list-item item-good">✅ Không giới hạn 5 tiếng</div>
        <div class="list-item item-good">✅ Cắm mọi IDE làm việc</div>
      </div>
    </div>
  </div>
  
  <div class="bottom-banner">
    <div class="banner-text">Tại sao phải trả 520K/tháng trong khi chỉ cần 29K?</div>
    <div class="banner-sub">Giải pháp tối ưu ngân sách cực kỳ thông minh</div>
  </div>
</body>
</html>""",

    "scene2": """<!DOCTYPE html>
<html lang="vi">
<head>
<meta charset="UTF-8">
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
  body {
    width: 1080px; height: 1920px; background: radial-gradient(circle at 50% 15%, #2b0b14 0%, #0f0a12 60%, #050207 100%);
    color: #fff; overflow: hidden; position: relative; display: flex; flex-direction: column; align-items: center; justify-content: space-between;
    padding: 100px 50px 120px;
  }
  
  .glow-red {
    position: absolute; width: 600px; height: 600px; border-radius: 50%;
    background: radial-gradient(circle, rgba(239, 68, 68, 0.25) 0%, transparent 70%);
    top: 20%; left: 50%; transform: translateX(-50%); z-index: 1; filter: blur(50px);
  }
  
  .header { z-index: 10; text-align: center; }
  .badge-warning {
    display: inline-block; padding: 12px 32px; background: rgba(239, 68, 68, 0.25);
    border: 2px solid #ef4444; border-radius: 50px; font-size: 26px; font-weight: 800;
    color: #fca5a5; letter-spacing: 2px; text-transform: uppercase; margin-bottom: 25px;
  }
  .title {
    font-size: 64px; font-weight: 900; line-height: 1.25;
    background: linear-gradient(180deg, #ffffff 0%, #fca5a5 100%);
    -webkit-background-clip: text; -webkit-text-fill-color: transparent;
  }
  
  /* Money Burn Infographic */
  .burn-box {
    z-index: 10; width: 100%; border-radius: 36px; padding: 45px 40px;
    background: rgba(30, 15, 20, 0.85); border: 2px solid rgba(239, 68, 68, 0.4);
    box-shadow: 0 25px 60px rgba(239, 68, 68, 0.25); text-align: center;
    margin: 30px 0; animation: pulseBorder 2s infinite alternate;
  }
  .burn-icon { font-size: 90px; margin-bottom: 10px; }
  .burn-num { font-size: 80px; font-weight: 900; color: #ef4444; text-shadow: 0 0 30px rgba(239,68,68,0.7); }
  .burn-desc { font-size: 32px; color: #fca5a5; font-weight: 600; margin-top: 10px; }
  
  /* Pain Points Stack */
  .pain-stack { z-index: 10; width: 100%; display: flex; flex-direction: column; gap: 24px; }
  .pain-item {
    background: rgba(20, 10, 15, 0.9); border: 2px solid rgba(239, 68, 68, 0.3);
    border-radius: 28px; padding: 30px 35px; display: flex; align-items: center; gap: 25px;
    box-shadow: 0 10px 30px rgba(0,0,0,0.4);
    animation: fadeInLeft 0.6s ease-out forwards;
  }
  .pain-item:nth-child(2) { animation-delay: 0.2s; }
  .pain-item:nth-child(3) { animation-delay: 0.4s; }
  
  .pain-icon {
    width: 75px; height: 75px; border-radius: 20px; background: rgba(239,68,68,0.2);
    border: 2px solid #ef4444; display: flex; align-items: center; justify-content: center;
    font-size: 40px; flex-shrink: 0;
  }
  .pain-text { display: flex; flex-direction: column; gap: 6px; }
  .pain-title { font-size: 32px; font-weight: 800; color: #fee2e2; }
  .pain-sub { font-size: 24px; color: #f87171; font-weight: 500; }
  
  @keyframes fadeInLeft { from { opacity: 0; transform: translateX(-40px); } to { opacity: 1; transform: translateX(0); } }
  @keyframes pulseBorder { 0% { border-color: rgba(239, 68, 68, 0.4); } 100% { border-color: rgba(239, 68, 68, 0.9); box-shadow: 0 25px 70px rgba(239, 68, 68, 0.45); } }
</style>
</head>
<body>
  <div class="glow-red"></div>
  
  <div class="header">
    <div class="badge-warning">3 ĐIỂM NGHẼN LỚN NHẤT</div>
    <div class="title">TÀI KHOẢN CLAUDE PRO<br>ĐANG LÀM BẠN MẤT TIỀN</div>
  </div>
  
  <div class="burn-box">
    <div class="burn-icon">💸🔥</div>
    <div class="burn-num">520.000đ / THÁNG</div>
    <div class="burn-desc">Dùng ít hay dùng nhiều vẫn phải trả trọn gói!</div>
  </div>
  
  <div class="pain-stack">
    <div class="pain-item">
      <div class="pain-icon">⏳</div>
      <div class="pain-text">
        <div class="pain-title">Hết tháng là mất sạch</div>
        <div class="pain-sub">Bận rộn cả tháng không dùng hết? Tiền vẫn ra đi!</div>
      </div>
    </div>
    
    <div class="pain-item">
      <div class="pain-icon">🚫</div>
      <div class="pain-text">
        <div class="pain-title">Bị chặn tin nhắn 5 tiếng</div>
        <div class="pain-sub">Đang giải quyết việc gấp thì bị limit, bắt chờ đợi</div>
      </div>
    </div>
    
    <div class="pain-item">
      <div class="pain-icon">🔒</div>
      <div class="pain-text">
        <div class="pain-title">Không cắm được vào Cursor</div>
        <div class="pain-sub">Bị bó buộc trên trình duyệt web, không hỗ trợ công cụ ngoài</div>
      </div>
    </div>
  </div>
</body>
</html>""",

    "scene3": """<!DOCTYPE html>
<html lang="vi">
<head>
<meta charset="UTF-8">
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
  body {
    width: 1080px; height: 1920px; background: radial-gradient(circle at 50% 20%, #064e3b 0%, #022c22 45%, #02120e 100%);
    color: #fff; overflow: hidden; position: relative; display: flex; flex-direction: column; align-items: center; justify-content: space-between;
    padding: 100px 50px 120px;
  }
  
  .glow-green {
    position: absolute; width: 700px; height: 700px; border-radius: 50%;
    background: radial-gradient(circle, rgba(16, 185, 129, 0.25) 0%, transparent 70%);
    top: 25%; left: 50%; transform: translateX(-50%); z-index: 1; filter: blur(60px);
  }
  
  .header { z-index: 10; text-align: center; }
  .badge-sol {
    display: inline-block; padding: 12px 36px; background: rgba(16, 185, 129, 0.25);
    border: 2px solid #10b981; border-radius: 50px; font-size: 26px; font-weight: 800;
    color: #6ee7b7; letter-spacing: 2px; text-transform: uppercase; margin-bottom: 25px;
    box-shadow: 0 0 30px rgba(16, 185, 129, 0.4);
  }
  .title {
    font-size: 66px; font-weight: 900; line-height: 1.25;
    background: linear-gradient(180deg, #ffffff 0%, #a7f3d0 100%);
    -webkit-background-clip: text; -webkit-text-fill-color: transparent;
  }
  .title span { color: #f59e0b; -webkit-text-fill-color: #f59e0b; text-shadow: 0 0 30px rgba(245, 158, 11, 0.6); }
  
  /* Savings Highlight Showcase */
  .save-card {
    z-index: 10; width: 100%; border-radius: 40px; padding: 45px 40px;
    background: linear-gradient(160deg, rgba(6, 78, 59, 0.8) 0%, rgba(2, 44, 34, 0.95) 100%);
    border: 3px solid #10b981; box-shadow: 0 30px 80px rgba(16, 185, 129, 0.35);
    display: flex; flex-direction: column; align-items: center; text-align: center;
    margin: 30px 0;
  }
  .save-label { font-size: 30px; font-weight: 800; color: #a7f3d0; text-transform: uppercase; letter-spacing: 2px; }
  .save-big {
    font-size: 110px; font-weight: 900; color: #34d399; margin: 10px 0;
    text-shadow: 0 0 40px rgba(52, 211, 153, 0.8);
    display: flex; align-items: baseline; justify-content: center; gap: 10px;
  }
  .save-big span { font-size: 55px; color: #f59e0b; }
  .save-sub { font-size: 32px; font-weight: 700; color: #ffffff; }
  
  /* Feature Benefits Stack */
  .feat-stack { z-index: 10; width: 100%; display: flex; flex-direction: column; gap: 24px; }
  .feat-item {
    background: rgba(6, 44, 35, 0.85); border: 2px solid rgba(16, 185, 129, 0.35);
    border-radius: 28px; padding: 28px 35px; display: flex; align-items: center; gap: 25px;
    box-shadow: 0 10px 30px rgba(0,0,0,0.3);
    animation: fadeInRight 0.6s ease-out forwards;
  }
  .feat-item:nth-child(2) { animation-delay: 0.2s; }
  .feat-item:nth-child(3) { animation-delay: 0.4s; }
  
  .feat-icon {
    width: 75px; height: 75px; border-radius: 22px; background: rgba(16,185,129,0.25);
    border: 2px solid #10b981; display: flex; align-items: center; justify-content: center;
    font-size: 38px; flex-shrink: 0;
  }
  .feat-text { display: flex; flex-direction: column; gap: 6px; }
  .feat-title { font-size: 32px; font-weight: 800; color: #ffffff; }
  .feat-desc { font-size: 24px; color: #a7f3d0; font-weight: 500; }
  
  @keyframes fadeInRight { from { opacity: 0; transform: translateX(40px); } to { opacity: 1; transform: translateX(0); } }
</style>
</head>
<body>
  <div class="glow-green"></div>
  
  <div class="header">
    <div class="badge-sol">💡 GIẢI PHÁP THÔNG MINH</div>
    <div class="title">CHUYỂN SANG DÙNG<br><span>CLAUDE API KEY</span></div>
  </div>
  
  <div class="save-card">
    <div class="save-label">Mô hình tính phí Pay-As-You-Go</div>
    <div class="save-big">TIẾT KIỆM <span>80%</span></div>
    <div class="save-sub">DÙNG BAO NHIÊU - TRỪ BẤY NHIÊU</div>
  </div>
  
  <div class="feat-stack">
    <div class="feat-item">
      <div class="feat-icon">💎</div>
      <div class="feat-text">
        <div class="feat-title">Token không có hạn sử dụng</div>
        <div class="feat-desc">Dùng 1 tháng hay 1 năm đều nguyên vẹn, không lo mất tiền</div>
      </div>
    </div>
    
    <div class="feat-item">
      <div class="feat-icon">⚡</div>
      <div class="feat-text">
        <div class="feat-title">Tốc độ tối đa, không bị chặn</div>
        <div class="feat-desc">Chạy trực tiếp trên API server chính hãng, không nghẽn 5 tiếng</div>
      </div>
    </div>
    
    <div class="feat-item">
      <div class="feat-icon">🎯</div>
      <div class="feat-text">
        <div class="feat-title">Linh hoạt mọi mức ngân sách</div>
        <div class="feat-desc">Mua gói nhỏ 29K hay gói lớn 139K đều được kích hoạt lập tức</div>
      </div>
    </div>
  </div>
</body>
</html>""",

    "scene4": """<!DOCTYPE html>
<html lang="vi">
<head>
<meta charset="UTF-8">
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
  body {
    width: 1080px; height: 1920px; background: radial-gradient(circle at 50% 15%, #1e1b4b 0%, #0b0f19 55%, #030712 100%);
    color: #fff; overflow: hidden; position: relative; display: flex; flex-direction: column; align-items: center; justify-content: space-between;
    padding: 100px 45px 120px;
  }
  
  .header { z-index: 10; text-align: center; }
  .badge-tag {
    display: inline-block; padding: 12px 36px; background: rgba(245, 158, 11, 0.2);
    border: 2px solid #f59e0b; border-radius: 50px; font-size: 26px; font-weight: 800;
    color: #fbbf24; letter-spacing: 2px; text-transform: uppercase; margin-bottom: 25px;
  }
  .title {
    font-size: 64px; font-weight: 900; line-height: 1.25;
    background: linear-gradient(180deg, #ffffff 0%, #cbd5e1 100%);
    -webkit-background-clip: text; -webkit-text-fill-color: transparent;
  }
  .title span { color: #10b981; -webkit-text-fill-color: #10b981; }
  
  /* 3 Pricing Cards Row/Stack */
  .pricing-row { z-index: 10; width: 100%; display: flex; flex-direction: column; gap: 22px; margin: 25px 0; }
  
  .plan-card {
    border-radius: 28px; padding: 26px 35px; display: flex; align-items: center; justify-content: space-between;
    background: rgba(17, 24, 39, 0.85); border: 2px solid rgba(255, 255, 255, 0.12);
    box-shadow: 0 15px 35px rgba(0,0,0,0.4);
    animation: fadeInUp 0.6s ease-out forwards;
  }
  .plan-card.hot {
    background: linear-gradient(135deg, rgba(16, 185, 129, 0.2) 0%, rgba(6, 78, 59, 0.5) 100%);
    border: 3px solid #10b981; box-shadow: 0 20px 50px rgba(16, 185, 129, 0.35);
    transform: scale(1.03);
  }
  
  .plan-left { display: flex; align-items: center; gap: 20px; }
  .plan-icon {
    width: 70px; height: 70px; border-radius: 20px; background: rgba(255,255,255,0.08);
    display: flex; align-items: center; justify-content: center; font-size: 34px;
  }
  .plan-info { display: flex; flex-direction: column; gap: 5px; }
  .plan-tokens { font-size: 34px; font-weight: 900; color: #ffffff; }
  .plan-desc { font-size: 22px; color: #94a3b8; font-weight: 500; }
  
  .plan-right { text-align: right; }
  .plan-price { font-size: 44px; font-weight: 900; color: #34d399; }
  .plan-card.hot .plan-price { color: #f59e0b; font-size: 48px; text-shadow: 0 0 20px rgba(245,158,11,0.5); }
  .hot-pill {
    display: inline-block; padding: 4px 14px; background: #f59e0b; color: #000;
    font-size: 18px; font-weight: 900; border-radius: 12px; margin-bottom: 5px;
  }
  
  /* Integrations Dock */
  .tools-dock {
    z-index: 10; width: 100%; border-radius: 32px; padding: 35px;
    background: rgba(15, 23, 42, 0.9); border: 2px solid rgba(255,255,255,0.15);
    display: flex; flex-direction: column; align-items: center; gap: 20px;
  }
  .dock-title { font-size: 26px; font-weight: 800; color: #cbd5e1; text-transform: uppercase; letter-spacing: 1.5px; }
  .tools-list { display: flex; justify-content: center; gap: 25px; flex-wrap: wrap; }
  .tool-tag {
    padding: 12px 24px; border-radius: 18px; font-size: 24px; font-weight: 700;
    background: rgba(255,255,255,0.08); border: 1px solid rgba(255,255,255,0.2);
    display: flex; align-items: center; gap: 10px;
  }
  
  @keyframes fadeInUp { from { opacity: 0; transform: translateY(30px); } to { opacity: 1; transform: translateY(0); } }
</style>
</head>
<body>
  <div class="header">
    <div class="badge-tag">BẢNG GIÁ SIÊU RẺ</div>
    <div class="title">ĐẦY ĐỦ CÁC GÓI TOKEN<br>CHỈ TỪ <span>29.000Đ</span></div>
  </div>
  
  <div class="pricing-row">
    <!-- 10M -->
    <div class="plan-card">
      <div class="plan-left">
        <div class="plan-icon">🌱</div>
        <div class="plan-info">
          <div class="plan-tokens">Gói 10 Triệu Token</div>
          <div class="plan-desc">Phù hợp học tập, test code, viết lách</div>
        </div>
      </div>
      <div class="plan-right">
        <div class="plan-price">29.000đ</div>
      </div>
    </div>
    
    <!-- 50M Hot -->
    <div class="plan-card hot">
      <div class="plan-left">
        <div class="plan-icon">🔥</div>
        <div class="plan-info">
          <div class="plan-tokens">Gói 50 Triệu Token</div>
          <div class="plan-desc">Best Seller - Lựa chọn phổ biến nhất</div>
        </div>
      </div>
      <div class="plan-right">
        <div><span class="hot-pill">BÁN CHẠY NHẤT</span></div>
        <div class="plan-price">89.000đ</div>
      </div>
    </div>
    
    <!-- 100M -->
    <div class="plan-card">
      <div class="plan-left">
        <div class="plan-icon">👑</div>
        <div class="plan-info">
          <div class="plan-tokens">Gói 100 Triệu Token</div>
          <div class="plan-desc">Dành cho Pro Devs cày dự án lớn</div>
        </div>
      </div>
      <div class="plan-right">
        <div class="plan-price">139.000đ</div>
      </div>
    </div>
  </div>
  
  <div class="tools-dock">
    <div class="dock-title">Hỗ trợ 100% công cụ & IDE</div>
    <div class="tools-list">
      <div class="tool-tag">⚡ Cursor IDE</div>
      <div class="tool-tag">🤖 Cline</div>
      <div class="tool-tag">💻 VS Code</div>
      <div class="tool-tag">💬 NextChat</div>
      <div class="tool-tag">🌐 LibreChat</div>
    </div>
  </div>
</body>
</html>""",

    "scene5": """<!DOCTYPE html>
<html lang="vi">
<head>
<meta charset="UTF-8">
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
  body {
    width: 1080px; height: 1920px; background: radial-gradient(circle at 50% 30%, #1e1b4b 0%, #0f172a 50%, #030712 100%);
    color: #fff; overflow: hidden; position: relative; display: flex; flex-direction: column; align-items: center; justify-content: space-between;
    padding: 110px 50px 130px;
  }
  
  .glow-cta {
    position: absolute; width: 750px; height: 750px; border-radius: 50%;
    background: radial-gradient(circle, rgba(16, 185, 129, 0.3) 0%, transparent 70%);
    top: 30%; left: 50%; transform: translateX(-50%); z-index: 1; filter: blur(70px);
  }
  
  .header { z-index: 10; text-align: center; }
  .logo-box {
    width: 160px; height: 160px; border-radius: 40px; margin: 0 auto 30px;
    background: linear-gradient(135deg, #10b981 0%, #059669 100%);
    border: 4px solid rgba(255,255,255,0.4); box-shadow: 0 0 60px rgba(16, 185, 129, 0.7);
    display: flex; align-items: center; justify-content: center; font-size: 85px;
    animation: floatMascot 2.5s ease-in-out infinite alternate;
  }
  .brand-name { font-size: 72px; font-weight: 900; letter-spacing: 2px; }
  .brand-name span { color: #34d399; }
  .brand-tag { font-size: 32px; color: #94a3b8; font-weight: 600; margin-top: 12px; }
  
  /* Trust Badges */
  .trust-row { z-index: 10; width: 100%; display: flex; flex-direction: column; gap: 20px; margin: 40px 0; }
  .trust-item {
    background: rgba(15, 23, 42, 0.85); border: 2px solid rgba(16, 185, 129, 0.4);
    border-radius: 26px; padding: 25px 35px; display: flex; align-items: center; gap: 22px;
    box-shadow: 0 15px 40px rgba(0,0,0,0.4);
  }
  .trust-icon { font-size: 45px; }
  .trust-text { font-size: 30px; font-weight: 800; color: #f1f5f9; }
  
  /* CTA Box */
  .cta-card {
    z-index: 10; width: 100%; border-radius: 36px; padding: 45px 40px;
    background: linear-gradient(135deg, #f59e0b 0%, #d97706 100%);
    box-shadow: 0 25px 80px rgba(245, 158, 11, 0.6); text-align: center;
    border: 3px solid #fef3c7;
    animation: pulseCta 1.8s infinite alternate;
  }
  .cta-title { font-size: 36px; font-weight: 900; color: #000; text-transform: uppercase; letter-spacing: 2px; }
  .cta-domain {
    font-size: 68px; font-weight: 900; color: #ffffff; margin: 12px 0 8px;
    text-shadow: 0 4px 20px rgba(0,0,0,0.5); letter-spacing: 1px;
  }
  .cta-sub { font-size: 26px; font-weight: 800; color: #1e1b4b; }
  
  @keyframes floatMascot { 0% { transform: translateY(0); } 100% { transform: translateY(-20px); } }
  @keyframes pulseCta { 0% { transform: scale(1); filter: brightness(1); } 100% { transform: scale(1.03); filter: brightness(1.15); box-shadow: 0 30px 90px rgba(245, 158, 11, 0.8); } }
</style>
</head>
<body>
  <div class="glow-cta"></div>
  
  <div class="header">
    <div class="logo-box">🦫</div>
    <div class="brand-name">Capy<span>Go</span></div>
    <div class="brand-tag">Kho Tài Nguyên & API Key Uy Tín</div>
  </div>
  
  <div class="trust-row">
    <div class="trust-item">
      <div class="trust-icon">⚡</div>
      <div class="trust-text">Kích hoạt tự động sau 60 giây</div>
    </div>
    <div class="trust-item">
      <div class="trust-icon">🛡️</div>
      <div class="trust-text">Bảo hành trọn vẹn đủ token uy tín</div>
    </div>
    <div class="trust-item">
      <div class="trust-icon">💰</div>
      <div class="trust-text">Giá rẻ chỉ từ 29.000đ - Tiết kiệm 80%</div>
    </div>
  </div>
  
  <div class="cta-card">
    <div class="cta-title">NHẬN ƯU ĐÃI NGAY TẠI</div>
    <div class="cta-domain">capygo.id.vn</div>
    <div class="cta-sub">Bấm vào link bên dưới để đặt mua ngay hôm nay!</div>
  </div>
</body>
</html>"""
}

def main():
    print("Starting Playwright video render for 5 Claude API scenes (Kịch bản 2)...")
    with open(os.path.join(AUDIO_DIR, "scenes_meta.json"), "r", encoding="utf-8") as f:
        scenes_meta = json.load(f)
        
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        
        for key in ["scene1", "scene2", "scene3", "scene4", "scene5"]:
            speech_dur = scenes_meta[key]["duration"]
            # Target video duration = voice duration + 0.5s padding
            target_dur = speech_dur + 0.5
            print(f"\n--- Rendering {key} (Target duration: {target_dur:.2f}s) ---")
            
            rec_dir = os.path.join(TMP_RECORDINGS, f"rec_{key}")
            os.makedirs(rec_dir, exist_ok=True)
            
            context = browser.new_context(
                viewport={"width": 1080, "height": 1920},
                record_video_dir=rec_dir,
                record_video_size={"width": 1080, "height": 1920}
            )
            
            page = context.new_page()
            html_content = HTML_SCENES[key]
            page.set_content(html_content)
            
            # Record page for target_dur seconds
            page.wait_for_timeout(int(target_dur * 1000))
            
            context.close()
            
            # Find recorded webm file
            rec_files = [os.path.join(rec_dir, f) for f in os.listdir(rec_dir) if f.endswith(".webm")]
            if not rec_files:
                raise RuntimeError(f"No recording found for {key}")
            webm_path = rec_files[0]
            
            # Convert webm to 1080x1920 30fps h264 mp4
            out_clip = os.path.join(CLIPS_DIR, f"{key}.mp4")
            cmd = [
                "ffmpeg", "-y",
                "-i", webm_path,
                "-t", f"{target_dur:.2f}",
                "-r", "30",
                "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "18", "-preset", "fast",
                out_clip
            ]
            subprocess.run(cmd, check=True)
            print(f"  ✓ Created {out_clip} ({os.path.getsize(out_clip)} bytes)")
            
        browser.close()
    print("\nAll 5 Claude API Kịch bản 2 scenes rendered successfully!")

if __name__ == "__main__":
    main()
