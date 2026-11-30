import os
import json
import subprocess
from playwright.sync_api import sync_playwright

BASE_DIR = r"c:\Users\thuan\Downloads\WEB PROJECT"
SCRIPT_DIR = os.path.join(BASE_DIR, "accgiare-clone", "scripts", "video-gen-claude-v3")
AUDIO_DIR = os.path.join(SCRIPT_DIR, "audio_claude_v3")
CLIPS_DIR = os.path.join(SCRIPT_DIR, "clips_claude_v3")
TMP_RECORDINGS = os.path.join(SCRIPT_DIR, "tmp_recordings_claude_v3")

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
    width: 1080px; height: 1920px; background: radial-gradient(circle at 50% 25%, #4c1d95 0%, #1e1b4b 45%, #09090b 100%);
    color: #fff; overflow: hidden; position: relative; display: flex; flex-direction: column; align-items: center; justify-content: space-between;
    padding: 100px 50px 120px;
  }
  
  /* Radial ambient glow */
  .glow-orb {
    position: absolute; width: 650px; height: 650px; border-radius: 50%;
    background: radial-gradient(circle, rgba(168, 85, 247, 0.35) 0%, transparent 70%);
    top: 25%; left: 50%; transform: translateX(-50%); z-index: 1; filter: blur(60px);
  }
  
  .header { z-index: 10; text-align: center; }
  .badge-super {
    display: inline-block; padding: 12px 36px; background: rgba(168, 85, 247, 0.25);
    border: 2px solid #a855f7; border-radius: 50px; font-size: 26px; font-weight: 800;
    color: #e9d5ff; letter-spacing: 2px; text-transform: uppercase; margin-bottom: 25px;
    box-shadow: 0 0 35px rgba(168, 85, 247, 0.5);
  }
  .title {
    font-size: 68px; font-weight: 900; line-height: 1.25;
    background: linear-gradient(180deg, #ffffff 0%, #e9d5ff 100%);
    -webkit-background-clip: text; -webkit-text-fill-color: transparent;
  }
  .title span { color: #f59e0b; -webkit-text-fill-color: #f59e0b; text-shadow: 0 0 30px rgba(245, 158, 11, 0.6); }
  
  /* 3D Claude Showcase Card */
  .showcase-card {
    z-index: 10; width: 100%; border-radius: 40px; padding: 50px 40px;
    background: linear-gradient(145deg, rgba(88, 28, 135, 0.7) 0%, rgba(30, 27, 75, 0.9) 100%);
    border: 3px solid rgba(192, 132, 252, 0.6); box-shadow: 0 30px 80px rgba(168, 85, 247, 0.4);
    display: flex; flex-direction: column; align-items: center; text-align: center;
    margin: 30px 0;
  }
  .claude-logo {
    width: 150px; height: 150px; border-radius: 38px;
    background: linear-gradient(135deg, #d97706 0%, #f59e0b 100%);
    display: flex; align-items: center; justify-content: center; font-size: 80px;
    box-shadow: 0 15px 50px rgba(245, 158, 11, 0.6); margin-bottom: 25px;
    border: 4px solid #fef3c7; animation: floatLogo 2.5s infinite alternate ease-in-out;
  }
  .model-name { font-size: 46px; font-weight: 900; color: #ffffff; letter-spacing: 1px; }
  .model-badge {
    display: inline-block; padding: 6px 20px; background: rgba(52, 211, 153, 0.25);
    border: 1px solid #10b981; border-radius: 20px; font-size: 22px; font-weight: 800;
    color: #34d399; margin: 12px 0 18px;
  }
  .model-desc { font-size: 28px; color: #e2e8f0; font-weight: 600; line-height: 1.4; }
  
  /* Feature Badges Row */
  .features-grid {
    z-index: 10; width: 100%; display: grid; grid-template-columns: 1fr 1fr; gap: 20px;
  }
  .feat-box {
    background: rgba(15, 23, 42, 0.85); border: 2px solid rgba(168, 85, 247, 0.3);
    border-radius: 26px; padding: 25px 20px; display: flex; align-items: center; gap: 18px;
    box-shadow: 0 15px 35px rgba(0,0,0,0.3);
  }
  .feat-icon { font-size: 40px; }
  .feat-text { display: flex; flex-direction: column; gap: 4px; }
  .feat-title { font-size: 28px; font-weight: 800; color: #ffffff; }
  .feat-sub { font-size: 20px; color: #cbd5e1; font-weight: 500; }
  
  /* Bottom Callout */
  .bottom-box {
    z-index: 10; width: 100%; border-radius: 28px; padding: 30px 40px;
    background: rgba(15, 23, 42, 0.9); border: 2px solid rgba(255,255,255,0.15);
    text-align: center;
  }
  .bottom-title { font-size: 34px; font-weight: 800; color: #fbbf24; }
  
  @keyframes floatLogo { 0% { transform: translateY(0); } 100% { transform: translateY(-16px); } }
</style>
</head>
<body>
  <div class="glow-orb"></div>
  
  <div class="header">
    <div class="badge-super">🚀 TRỢ LÝ AI MẠNH NHẤT THẾ GIỚI</div>
    <div class="title">BẠN CẦN TÀI NGUYÊN<br>CÀY DỰ ÁN? <span>ĐÃ CÓ CAPYGO!</span></div>
  </div>
  
  <div class="showcase-card">
    <div class="claude-logo">⚡</div>
    <div class="model-name">Claude 3.5 Sonnet</div>
    <div class="model-badge">API KEY CHÍNH HÃNG</div>
    <div class="model-desc">Mô hình AI viết code & sáng tạo nội dung hàng đầu hiện nay</div>
  </div>
  
  <div class="features-grid">
    <div class="feat-box">
      <div class="feat-icon">⚡</div>
      <div class="feat-text">
        <div class="feat-title">Tốc Độ Siêu Tốc</div>
        <div class="feat-sub">Không độ trễ, không chờ</div>
      </div>
    </div>
    <div class="feat-box">
      <div class="feat-icon">🧠</div>
      <div class="feat-text">
        <div class="feat-title">200K Context</div>
        <div class="feat-sub">Xử lý tài liệu triệu từ</div>
      </div>
    </div>
    <div class="feat-box">
      <div class="feat-icon">💻</div>
      <div class="feat-text">
        <div class="feat-title">Chuẩn Lập Trình</div>
        <div class="feat-sub">Hỗ trợ Cursor, VS Code</div>
      </div>
    </div>
    <div class="feat-box">
      <div class="feat-icon">🛡️</div>
      <div class="feat-text">
        <div class="feat-title">Bảo Hành Đủ</div>
        <div class="feat-sub">Đủ token 100% uy tín</div>
      </div>
    </div>
  </div>
  
  <div class="bottom-box">
    <div class="bottom-title">Sẵn sàng nâng tầm hiệu suất làm việc của bạn!</div>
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
    width: 1080px; height: 1920px; background: radial-gradient(circle at 50% 20%, #064e3b 0%, #092e24 45%, #03140f 100%);
    color: #fff; overflow: hidden; position: relative; display: flex; flex-direction: column; align-items: center; justify-content: space-between;
    padding: 100px 50px 120px;
  }
  
  .glow-green {
    position: absolute; width: 650px; height: 650px; border-radius: 50%;
    background: radial-gradient(circle, rgba(16, 185, 129, 0.3) 0%, transparent 70%);
    top: 20%; left: 50%; transform: translateX(-50%); z-index: 1; filter: blur(60px);
  }
  
  .header { z-index: 10; text-align: center; }
  .badge-dev {
    display: inline-block; padding: 12px 36px; background: rgba(16, 185, 129, 0.25);
    border: 2px solid #10b981; border-radius: 50px; font-size: 26px; font-weight: 800;
    color: #6ee7b7; letter-spacing: 2px; text-transform: uppercase; margin-bottom: 25px;
    box-shadow: 0 0 35px rgba(16, 185, 129, 0.5);
  }
  .title {
    font-size: 64px; font-weight: 900; line-height: 1.25;
    background: linear-gradient(180deg, #ffffff 0%, #a7f3d0 100%);
    -webkit-background-clip: text; -webkit-text-fill-color: transparent;
  }
  .title span { color: #f59e0b; -webkit-text-fill-color: #f59e0b; }
  
  /* Developer IDE Mockup Window */
  .ide-window {
    z-index: 10; width: 100%; border-radius: 32px; overflow: hidden;
    background: #0f172a; border: 3px solid rgba(16, 185, 129, 0.5);
    box-shadow: 0 25px 70px rgba(0, 0, 0, 0.6);
    margin: 25px 0;
  }
  .ide-topbar {
    background: #1e293b; padding: 18px 25px; display: flex; align-items: center; justify-content: space-between;
    border-bottom: 1px solid rgba(255,255,255,0.1);
  }
  .window-dots { display: flex; gap: 10px; }
  .dot { width: 16px; height: 16px; border-radius: 50%; }
  .dot-red { background: #ef4444; } .dot-yellow { background: #f59e0b; } .dot-green { background: #10b981; }
  .ide-title { font-size: 22px; font-weight: 700; color: #94a3b8; }
  .ide-status {
    padding: 6px 14px; background: rgba(16,185,129,0.2); border: 1px solid #10b981;
    border-radius: 12px; font-size: 18px; font-weight: 800; color: #34d399;
  }
  
  .ide-code {
    padding: 35px; font-family: "Fira Code", monospace; font-size: 26px; line-height: 1.6;
    background: #0a0f1d; color: #e2e8f0; display: flex; flex-direction: column; gap: 12px;
  }
  .code-kw { color: #f43f5e; font-weight: 700; }
  .code-fn { color: #38bdf8; font-weight: 700; }
  .code-str { color: #34d399; }
  .code-comment { color: #64748b; font-style: italic; }
  .code-highlight {
    background: rgba(16, 185, 129, 0.15); border-left: 4px solid #10b981;
    padding: 8px 12px; border-radius: 6px;
  }
  
  /* Compatibility Strip */
  .tools-strip {
    z-index: 10; width: 100%; display: flex; justify-content: space-between; gap: 15px;
  }
  .tool-item {
    flex: 1; background: rgba(15, 23, 42, 0.85); border: 2px solid rgba(16, 185, 129, 0.35);
    border-radius: 22px; padding: 20px 10px; text-align: center;
    box-shadow: 0 10px 25px rgba(0,0,0,0.3);
  }
  .tool-item-icon { font-size: 34px; margin-bottom: 6px; }
  .tool-item-name { font-size: 22px; font-weight: 800; color: #ffffff; }
  
  /* Bottom Statement */
  .bottom-box {
    z-index: 10; width: 100%; border-radius: 28px; padding: 30px 40px;
    background: rgba(15, 23, 42, 0.9); border: 2px solid rgba(16, 185, 129, 0.4);
    text-align: center;
  }
  .bottom-text { font-size: 32px; font-weight: 800; color: #34d399; }
</style>
</head>
<body>
  <div class="glow-green"></div>
  
  <div class="header">
    <div class="badge-dev">💻 DÀNH CHO DEVELOPERS</div>
    <div class="title">VIẾT VÀ SỬA CODE MƯỢT MÀ<br><span>KHÔNG LO BỊ GIÁN ĐOẠN!</span></div>
  </div>
  
  <div class="ide-window">
    <div class="ide-topbar">
      <div class="window-dots">
        <div class="dot dot-red"></div><div class="dot dot-yellow"></div><div class="dot dot-green"></div>
      </div>
      <div class="ide-title">Cursor IDE &bull; Claude-3.5-Sonnet</div>
      <div class="ide-status">CONNECTED &bull; 45ms</div>
    </div>
    <div class="ide-code">
      <div><span class="code-comment">// Tự động hoàn thành code và fix bug trong nháy mắt</span></div>
      <div><span class="code-kw">import</span> { ClaudeAPI } <span class="code-kw">from</span> <span class="code-str">"@anthropic/sdk"</span>;</div>
      <div class="code-highlight">
        <span class="code-kw">const</span> ai = <span class="code-kw">new</span> <span class="code-fn">ClaudeAPI</span>({ apiKey: <span class="code-str">"sk-ant-capygo..."</span> });
      </div>
      <div><span class="code-kw">const</span> feature = <span class="code-kw">await</span> ai.<span class="code-fn">generateFeature</span>(prompt);</div>
      <div style="color:#10b981;font-weight:800;">✓ Done! Feature implemented in 1.2s</div>
    </div>
  </div>
  
  <div class="tools-strip">
    <div class="tool-item">
      <div class="tool-item-icon">⚡</div>
      <div class="tool-item-name">Cursor IDE</div>
    </div>
    <div class="tool-item">
      <div class="tool-item-icon">🤖</div>
      <div class="tool-item-name">Cline</div>
    </div>
    <div class="tool-item">
      <div class="tool-item-icon">💻</div>
      <div class="tool-item-name">VS Code</div>
    </div>
    <div class="tool-item">
      <div class="tool-item-icon">🚀</div>
      <div class="tool-item-name">Aider</div>
    </div>
  </div>
  
  <div class="bottom-box">
    <div class="bottom-text">Cắm API key trực tiếp - Tốc độ code thần tốc x10!</div>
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
    width: 1080px; height: 1920px; background: radial-gradient(circle at 50% 20%, #581c87 0%, #2e1065 45%, #09090b 100%);
    color: #fff; overflow: hidden; position: relative; display: flex; flex-direction: column; align-items: center; justify-content: space-between;
    padding: 100px 50px 120px;
  }
  
  .glow-purple {
    position: absolute; width: 650px; height: 650px; border-radius: 50%;
    background: radial-gradient(circle, rgba(168, 85, 247, 0.3) 0%, transparent 70%);
    top: 25%; left: 50%; transform: translateX(-50%); z-index: 1; filter: blur(60px);
  }
  
  .header { z-index: 10; text-align: center; }
  .badge-content {
    display: inline-block; padding: 12px 36px; background: rgba(168, 85, 247, 0.25);
    border: 2px solid #a855f7; border-radius: 50px; font-size: 26px; font-weight: 800;
    color: #e9d5ff; letter-spacing: 2px; text-transform: uppercase; margin-bottom: 25px;
    box-shadow: 0 0 35px rgba(168, 85, 247, 0.5);
  }
  .title {
    font-size: 64px; font-weight: 900; line-height: 1.25;
    background: linear-gradient(180deg, #ffffff 0%, #e9d5ff 100%);
    -webkit-background-clip: text; -webkit-text-fill-color: transparent;
  }
  .title span { color: #f59e0b; -webkit-text-fill-color: #f59e0b; }
  
  /* Chat Interface Mockup */
  .chat-mockup {
    z-index: 10; width: 100%; border-radius: 36px; padding: 40px;
    background: rgba(15, 23, 42, 0.85); border: 2px solid rgba(168, 85, 247, 0.4);
    box-shadow: 0 25px 70px rgba(0,0,0,0.5); display: flex; flex-direction: column; gap: 24px;
    margin: 25px 0;
  }
  
  .chat-msg {
    border-radius: 24px; padding: 25px 30px; display: flex; gap: 20px; align-items: flex-start;
  }
  .msg-user {
    background: rgba(255, 255, 255, 0.08); border: 1px solid rgba(255,255,255,0.15);
    margin-left: 40px;
  }
  .msg-ai {
    background: linear-gradient(135deg, rgba(88, 28, 135, 0.5) 0%, rgba(59, 7, 100, 0.7) 100%);
    border: 2px solid #a855f7; margin-right: 40px;
  }
  .msg-avatar {
    width: 60px; height: 60px; border-radius: 18px; display: flex; align-items: center; justify-content: center;
    font-size: 32px; flex-shrink: 0;
  }
  .avatar-user { background: rgba(255,255,255,0.15); }
  .avatar-ai { background: linear-gradient(135deg, #d97706, #f59e0b); }
  
  .msg-body { display: flex; flex-direction: column; gap: 8px; }
  .msg-name { font-size: 22px; font-weight: 800; color: #cbd5e1; }
  .msg-text { font-size: 26px; font-weight: 600; line-height: 1.4; color: #ffffff; }
  
  /* Feature Badges */
  .pills-row {
    z-index: 10; width: 100%; display: flex; justify-content: center; gap: 15px; flex-wrap: wrap;
  }
  .pill {
    padding: 14px 28px; border-radius: 20px; font-size: 24px; font-weight: 800;
    background: rgba(255,255,255,0.08); border: 2px solid rgba(168, 85, 247, 0.35);
    color: #f1f5f9; display: flex; align-items: center; gap: 10px;
  }
  
  .bottom-box {
    z-index: 10; width: 100%; border-radius: 28px; padding: 30px 40px;
    background: rgba(15, 23, 42, 0.9); border: 2px solid rgba(168, 85, 247, 0.4);
    text-align: center;
  }
  .bottom-title { font-size: 32px; font-weight: 800; color: #c084fc; }
</style>
</head>
<body>
  <div class="glow-purple"></div>
  
  <div class="header">
    <div class="badge-content">✍️ CONTENT & RESEARCH</div>
    <div class="title">VIẾT BÀI SÁNG TẠO<br>&amp; <span>NGHIÊN CỨU SIÊU TIỆN LỢI!</span></div>
  </div>
  
  <div class="chat-mockup">
    <div class="chat-msg msg-user">
      <div class="msg-avatar avatar-user">👤</div>
      <div class="msg-body">
        <div class="msg-name">Bạn</div>
        <div class="msg-text">Hãy tóm tắt và phân tích báo cáo 100 trang này, sau đó viết bài truyền thông hoàn chỉnh!</div>
      </div>
    </div>
    
    <div class="chat-msg msg-ai">
      <div class="msg-avatar avatar-ai">⚡</div>
      <div class="msg-body">
        <div class="msg-name">Claude 3.5 Sonnet</div>
        <div class="msg-text">✓ Đã đọc toàn bộ 100 trang trong 2 giây! Dưới đây là tóm tắt chiến lược và 5 bài viết tối ưu...</div>
      </div>
    </div>
  </div>
  
  <div class="pills-row">
    <div class="pill">📑 Phân tích tài liệu PDF</div>
    <div class="pill">🎯 Viết kịch bản Viral</div>
    <div class="pill">🌐 Dịch thuật chuẩn 100%</div>
  </div>
  
  <div class="bottom-box">
    <div class="bottom-title">Xử lý tài liệu triệu từ mà không sợ giới hạn!</div>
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
    display: inline-block; padding: 12px 36px; background: rgba(245, 158, 11, 0.25);
    border: 2px solid #f59e0b; border-radius: 50px; font-size: 26px; font-weight: 800;
    color: #fbbf24; letter-spacing: 2px; text-transform: uppercase; margin-bottom: 25px;
    box-shadow: 0 0 35px rgba(245, 158, 11, 0.4);
  }
  .title {
    font-size: 64px; font-weight: 900; line-height: 1.25;
    background: linear-gradient(180deg, #ffffff 0%, #cbd5e1 100%);
    -webkit-background-clip: text; -webkit-text-fill-color: transparent;
  }
  .title span { color: #10b981; -webkit-text-fill-color: #10b981; }
  
  /* 3 Pricing Cards Row/Stack */
  .pricing-row { z-index: 10; width: 100%; display: flex; flex-direction: column; gap: 24px; margin: 25px 0; }
  
  .plan-card {
    border-radius: 28px; padding: 28px 35px; display: flex; align-items: center; justify-content: space-between;
    background: rgba(17, 24, 39, 0.85); border: 2px solid rgba(255, 255, 255, 0.12);
    box-shadow: 0 15px 35px rgba(0,0,0,0.4);
  }
  .plan-card.hot {
    background: linear-gradient(135deg, rgba(16, 185, 129, 0.25) 0%, rgba(6, 78, 59, 0.6) 100%);
    border: 3px solid #10b981; box-shadow: 0 20px 50px rgba(16, 185, 129, 0.35);
    transform: scale(1.03);
  }
  
  .plan-left { display: flex; align-items: center; gap: 20px; }
  .plan-icon {
    width: 75px; height: 75px; border-radius: 22px; background: rgba(255,255,255,0.08);
    display: flex; align-items: center; justify-content: center; font-size: 38px;
  }
  .plan-info { display: flex; flex-direction: column; gap: 5px; }
  .plan-tokens { font-size: 34px; font-weight: 900; color: #ffffff; }
  .plan-desc { font-size: 22px; color: #94a3b8; font-weight: 500; }
  
  .plan-right { text-align: right; }
  .plan-price { font-size: 46px; font-weight: 900; color: #34d399; }
  .plan-card.hot .plan-price { color: #f59e0b; font-size: 50px; text-shadow: 0 0 20px rgba(245,158,11,0.5); }
  .hot-pill {
    display: inline-block; padding: 4px 14px; background: #f59e0b; color: #000;
    font-size: 18px; font-weight: 900; border-radius: 12px; margin-bottom: 5px;
  }
  
  .benefit-card {
    z-index: 10; width: 100%; border-radius: 30px; padding: 30px;
    background: rgba(15, 23, 42, 0.9); border: 2px solid rgba(255,255,255,0.15);
    text-align: center;
  }
  .benefit-title { font-size: 30px; font-weight: 800; color: #f8fafc; }
  .benefit-sub { font-size: 24px; color: #94a3b8; margin-top: 6px; }
</style>
</head>
<body>
  <div class="header">
    <div class="badge-tag">BẢNG GIÁ SIÊU HỜI</div>
    <div class="title">ĐẦY ĐỦ CÁC GÓI TOKEN<br>CHỈ TỪ <span>29.000Đ</span></div>
  </div>
  
  <div class="pricing-row">
    <!-- 10M -->
    <div class="plan-card">
      <div class="plan-left">
        <div class="plan-icon">🌱</div>
        <div class="plan-info">
          <div class="plan-tokens">Gói 10 Triệu Token</div>
          <div class="plan-desc">Phù hợp học tập, test thử nghiệm</div>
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
          <div class="plan-desc">Best Seller - Được Devs chọn nhiều nhất</div>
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
          <div class="plan-desc">Dành cho Pro Devs &amp; dự án lớn</div>
        </div>
      </div>
      <div class="plan-right">
        <div class="plan-price">139.000đ</div>
      </div>
    </div>
  </div>
  
  <div class="benefit-card">
    <div class="benefit-title">Dùng bao nhiêu trừ bấy nhiêu &bull; Không thời hạn tháng</div>
    <div class="benefit-sub">Tiết kiệm chi phí tối đa so với mua gói Pro cứng nhắc</div>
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
    width: 1080px; height: 1920px; background: radial-gradient(circle at 50% 30%, #4c1d95 0%, #1e1b4b 50%, #030712 100%);
    color: #fff; overflow: hidden; position: relative; display: flex; flex-direction: column; align-items: center; justify-content: space-between;
    padding: 110px 50px 130px;
  }
  
  .glow-cta {
    position: absolute; width: 750px; height: 750px; border-radius: 50%;
    background: radial-gradient(circle, rgba(168, 85, 247, 0.35) 0%, transparent 70%);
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
  .brand-tag { font-size: 32px; color: #e9d5ff; font-weight: 600; margin-top: 12px; }
  
  /* Trust Badges */
  .trust-row { z-index: 10; width: 100%; display: flex; flex-direction: column; gap: 20px; margin: 40px 0; }
  .trust-item {
    background: rgba(15, 23, 42, 0.85); border: 2px solid rgba(168, 85, 247, 0.4);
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
    <div class="brand-tag">Kho Tài Nguyên &amp; API Key Uy Tín</div>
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
      <div class="trust-icon">💎</div>
      <div class="trust-text">Giá siêu rẻ chỉ từ 29.000đ</div>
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
    print("Starting Playwright video render for 5 Claude API scenes (Kịch bản 3)...")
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
            
            page.wait_for_timeout(int(target_dur * 1000))
            
            context.close()
            
            rec_files = [os.path.join(rec_dir, f) for f in os.listdir(rec_dir) if f.endswith(".webm")]
            if not rec_files:
                raise RuntimeError(f"No recording found for {key}")
            webm_path = rec_files[0]
            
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
    print("\nAll 5 Claude API Kịch bản 3 scenes rendered successfully!")

if __name__ == "__main__":
    main()
