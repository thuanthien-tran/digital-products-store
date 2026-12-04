import "dotenv/config"
import fs from "node:fs"
import path from "node:path"
import { spawn } from "node:child_process"
import { fileURLToPath } from "node:url"
import { chromium } from "playwright"

const __dirname = path.dirname(fileURLToPath(import.meta.url))

const BASE_URL = (process.env.CAPYGO_BASE_URL || "http://localhost:3000").replace(/\/+$/, "")
const WORKER_SECRET = process.env.MUSE_WORKER_SECRET || ""
const WORKER_NAME = process.env.WORKER_NAME || "muse-worker-ca"
const HEADLESS = process.env.HEADLESS !== "false"

const DEFAULT_WIREPROXY_BIN = process.platform === "win32" ? "wireproxy.exe" : "wireproxy"
const WIREPROXY_PATH =
  process.env.WIREPROXY_PATH || path.join(__dirname, "tools", DEFAULT_WIREPROXY_BIN)
const VPN_CONF_DIRS = (
  process.env.VPN_CONF_DIR ? [process.env.VPN_CONF_DIR] : [path.join(__dirname, "vpn_ca")]
).filter((dir) => fs.existsSync(dir))

const RUNTIME_DIR = path.join(__dirname, ".runtime")
const WIREPROXY_PORT = Number(process.env.WIREPROXY_PORT || 28901)
const MAX_IP_RETRIES = Math.max(1, Number(process.env.MAX_IP_RETRIES || 10))
const CONCURRENCY = Math.max(1, Math.min(5, Number(process.env.CONCURRENCY || 2)))
const PROTON_PRIVATE_KEY = (process.env.PROTON_PRIVATE_KEY || "").trim()

if (!WORKER_SECRET) {
  console.error("[Worker] Thiếu MUSE_WORKER_SECRET trong .env")
  process.exit(1)
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function apiFetch(apiPath, options = {}) {
  const res = await fetch(`${BASE_URL}${apiPath}`, {
    ...options,
    signal: options.signal || AbortSignal.timeout(15000),
    headers: {
      "Content-Type": "application/json",
      "x-worker-secret": WORKER_SECRET,
      ...(options.headers || {}),
    },
  })
  const text = await res.text()
  let data = null
  try {
    data = text ? JSON.parse(text) : null
  } catch {
    data = { raw: text }
  }
  if (!res.ok) {
    throw new Error(data?.error || `HTTP ${res.status} on ${apiPath}`)
  }
  return data
}

function listCanadaWireguardConfs() {
  const files = []
  for (const dir of VPN_CONF_DIRS) {
    try {
      for (const entry of fs.readdirSync(dir)) {
        if (entry.toLowerCase().endsWith(".conf") && entry.toUpperCase().includes("CA")) {
          files.push(path.join(dir, entry))
        }
      }
    } catch {}
  }
  // Prioritize Proton Plus servers over CA-FREE servers
  files.sort((a, b) => {
    const aFree = path.basename(a).toUpperCase().includes("FREE") ? 1 : 0
    const bFree = path.basename(b).toUpperCase().includes("FREE") ? 1 : 0
    return aFree - bFree
  })
  return files
}

function buildWireproxyRuntimeConfFromText(raw, bindPort, dstConfPath) {
  if (!raw || !raw.includes("[Interface]") || !raw.includes("[Peer]")) return false

  const outLines = []
  let skipSection = false
  let hasKeepalive = false
  let hasDns = false
  let inInterface = false

  for (const ln of raw.split(/\r?\n/)) {
    const s = ln.trim()
    if (s.startsWith("[") && s.endsWith("]")) {
      const secLow = s.toLowerCase()
      inInterface = secLow === "[interface]"
      if (["[http]", "[socks5]", "[tcpclienttunnel]", "[tcpservertunnel]"].includes(secLow)) {
        skipSection = true
        continue
      }
      skipSection = false
    }
    if (skipSection) continue

    const low = s.toLowerCase()
    if (inInterface && PROTON_PRIVATE_KEY && low.startsWith("privatekey") && s.includes("=")) {
      outLines.push(`PrivateKey = ${PROTON_PRIVATE_KEY}`)
      continue
    }
    if (inInterface && low.startsWith("address") && s.includes("=")) {
      const vals = s
        .split("=", 2)[1]
        .split(",")
        .map((v) => v.trim())
        .filter(Boolean)
      const v4 = vals.filter((v) => !v.includes(":"))
      outLines.push(`Address = ${(v4.length ? v4 : vals.slice(0, 1)).join(", ")}`)
      continue
    }
    if (inInterface && low.startsWith("dns") && s.includes("=")) {
      outLines.push("DNS = 1.1.1.1")
      hasDns = true
      continue
    }
    if (low.startsWith("allowedips") && s.includes("=")) {
      outLines.push("AllowedIPs = 0.0.0.0/0")
      continue
    }
    if (low.startsWith("persistentkeepalive") && s.includes("=")) {
      hasKeepalive = true
    }
    outLines.push(ln)
  }

  if (!hasDns) {
    const idx = outLines.findIndex((l) => l.trim().toLowerCase() === "[interface]")
    if (idx >= 0) outLines.splice(idx + 1, 0, "DNS = 1.1.1.1")
  }
  if (!hasKeepalive) {
    outLines.push("PersistentKeepalive = 25")
  }
  outLines.push("", "[http]", `BindAddress = 127.0.0.1:${bindPort}`, "")

  fs.mkdirSync(path.dirname(dstConfPath), { recursive: true })
  fs.writeFileSync(dstConfPath, outLines.join("\n"), "utf-8")
  return true
}

const activeWireproxyProcs = new Set()
let portOffset = 0
const CONF_COOLDOWN_MS = 15 * 60 * 1000 // 15m cooldown before retrying overloaded VPN
const badConfs = new Map() // configId -> expiresAt

function isConfCoolingDown(configId) {
  const exp = badConfs.get(configId)
  if (!exp) return false
  if (Date.now() >= exp) {
    badConfs.delete(configId)
    return false
  }
  return true
}

function markConfCoolingDown(configId) {
  if (!configId) return
  badConfs.set(configId, Date.now() + CONF_COOLDOWN_MS)
}

function stopAllWireproxies() {
  for (const proc of activeWireproxyProcs) {
    try {
      proc.kill("SIGTERM")
    } catch {}
  }
  activeWireproxyProcs.clear()
}

async function fetchAvailableVpnPool() {
  try {
    const data = await apiFetch("/api/worker/muse/configs", { method: "GET" })
    if (Array.isArray(data?.configs) && data.configs.length > 0) {
      return data.configs.map((c) => ({
        id: c.id,
        name: c.name,
        configText: c.configText,
        fromAdmin: true,
      }))
    }
  } catch {}

  // Fallback to local vpn_ca/*.conf files
  return listCanadaWireguardConfs().map((filePath) => ({
    id: filePath,
    name: path.basename(filePath),
    configText: fs.readFileSync(filePath, "utf-8"),
    fromAdmin: false,
  }))
}

async function reportVpnConfigHealth(proxyInfo, status, lastError = null) {
  if (!proxyInfo?.fromAdmin || !proxyInfo?.configId) return
  await apiFetch("/api/worker/muse/configs", {
    method: "POST",
    body: JSON.stringify({ id: proxyInfo.configId, status, lastError }),
  }).catch(() => {})
}

async function startWireproxyForConfig(cfgEntry) {
  if (!fs.existsSync(WIREPROXY_PATH)) {
    console.warn(`[WireProxy] Không tìm thấy ${WIREPROXY_PATH}, sẽ dùng mạng hiện tại của máy.`)
    return null
  }

  const bindPort = WIREPROXY_PORT + (portOffset % 200)
  portOffset += 1
  const runtimeConf = path.join(RUNTIME_DIR, `wireproxy_${bindPort}.conf`)
  if (!buildWireproxyRuntimeConfFromText(cfgEntry.configText, bindPort, runtimeConf)) {
    return null
  }

  console.log(`[WireProxy] Khởi chạy proxy Canada: ${cfgEntry.name} -> http://127.0.0.1:${bindPort}`)
  const proc = spawn(WIREPROXY_PATH, ["-c", runtimeConf], {
    stdio: "ignore",
    windowsHide: true,
  })
  activeWireproxyProcs.add(proc)
  proc.once("exit", () => activeWireproxyProcs.delete(proc))
  await sleep(1800)

  const stop = () => {
    try {
      proc.kill("SIGTERM")
    } catch {}
    activeWireproxyProcs.delete(proc)
  }

  return {
    server: `http://127.0.0.1:${bindPort}`,
    confName: cfgEntry.name,
    configId: cfgEntry.id,
    fromAdmin: cfgEntry.fromAdmin,
    stop,
  }
}

async function checkVpnLocation() {
  const providers = [
    async () => {
      const res = await fetch("https://ipwho.is/", { signal: AbortSignal.timeout(5000) })
      if (!res.ok) return null
      const d = await res.json()
      return d?.country_code ? { country: d.country_code, ip: d.ip || null } : null
    },
    async () => {
      const res = await fetch("https://ipinfo.io/json", { signal: AbortSignal.timeout(5000) })
      if (!res.ok) return null
      const d = await res.json()
      return d?.country ? { country: d.country, ip: d.ip || null } : null
    },
  ]
  for (const fn of providers) {
    try {
      const result = await fn()
      if (result?.country) return result
    } catch {}
  }
  return { country: null, ip: null }
}

function randomAdultDob() {
  const years = ["1996", "1997", "1998", "1999", "2000", "2001", "2002"]
  const monthsEn = [
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December",
  ]
  const mNum = 1 + Math.floor(Math.random() * 12)
  const day = String(1 + Math.floor(Math.random() * 28))
  const year = years[Math.floor(Math.random() * years.length)]
  return {
    mNum,
    mEn: monthsEn[mNum - 1],
    mShort: monthsEn[mNum - 1].slice(0, 3),
    mVi: `Tháng ${mNum}`,
    day,
    year,
  }
}

async function adjustBirthdayOnPage(page) {
  const dob = randomAdultDob()
  const selCount = await page.locator("select:visible").count()
  if (selCount >= 3) {
    const resSel = await page.evaluate((args) => {
      const sels = Array.from(document.querySelectorAll("select")).filter((s) => s.offsetParent !== null)
      if (sels.length < 3) return { ok: false }

      const fire = (el, val) => {
        el.focus()
        const setter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, "value")?.set
        if (setter) setter.call(el, val)
        else el.value = val
        el.dispatchEvent(new Event("input", { bubbles: true }))
        el.dispatchEvent(new Event("change", { bubbles: true }))
        el.blur()
      }

      let yearSel = null
      let daySel = null
      let monthSel = null
      for (const s of sels) {
        const opts = Array.from(s.options).map((o) => ({ val: (o.value || "").trim(), txt: (o.text || "").trim() }))
        if (opts.some((o) => o.val === "2000" || o.txt === "2000")) yearSel = s
        else if (opts.some((o) => o.val === "28" || o.txt === "28")) daySel = s
        else monthSel = s
      }
      if (!yearSel) yearSel = sels[2]
      if (!monthSel) monthSel = sels[0]
      if (!daySel) daySel = sels[1]

      const mOpts = Array.from(monthSel.options)
      const mFound = mOpts.find(
        (o) =>
          o.text.trim().toLowerCase() === args.mEn.toLowerCase() ||
          o.text.trim().toLowerCase().startsWith(args.mShort.toLowerCase()) ||
          o.text.trim().toLowerCase() === args.mVi.toLowerCase() ||
          o.value === String(args.mNum) ||
          o.value === String(args.mNum).padStart(2, "0")
      )
      if (mFound) fire(monthSel, mFound.value)

      const dOpts = Array.from(daySel.options)
      const dFound = dOpts.find(
        (o) => o.value === args.day || o.text.trim() === args.day || o.value === args.day.padStart(2, "0")
      )
      if (dFound) fire(daySel, dFound.value)

      const yOpts = Array.from(yearSel.options)
      const yFound =
        yOpts.find((o) => o.value === args.year || o.text.trim() === args.year) ||
        yOpts.find((o) => o.value === "2000" || o.text.trim() === "2000")
      if (yFound) fire(yearSel, yFound.value)

      return { ok: true, year: yearSel.value }
    }, dob)
    await sleep(350)
    if (resSel?.ok) return true
  }

  // 2. Meta custom React comboboxes (role="combobox" or button[aria-haspopup="listbox"])
  const combos = page.locator('[role="combobox"]:visible, button[aria-haspopup="listbox"]:visible')
  const comboCount = await combos.count()
  if (comboCount >= 3) {
    console.log(`[Birthday Combobox] Đang chọn ${dob.day}/${dob.mNum}/${dob.year}...`)
    for (let idx = 0; idx < Math.min(3, comboCount); idx++) {
      try {
        const cb = combos.nth(idx)
        const cbTxt = (
          (await cb.innerText().catch(() => "")) +
          " " +
          ((await cb.getAttribute("aria-label").catch(() => "")) || "")
        ).toLowerCase()
        await cb.click()
        await sleep(450)
        const optsLoc = page.locator('[role="option"]:visible, li[role="menuitem"]:visible')
        if ((await optsLoc.count()) > 0) {
          const allOptsTxt = await optsLoc.first()
            .evaluate((el) => (el.parentElement ? el.parentElement.innerText : ""))
            .catch(() => "")
          let targetOpt
          if (allOptsTxt.includes("2000") || ["year", "năm", "2026", "2025"].some((k) => cbTxt.includes(k))) {
            targetOpt = page.locator(`[role="option"]:has-text("${dob.year}"):visible`).first()
          } else if (allOptsTxt.includes("28") && !allOptsTxt.includes("2000")) {
            targetOpt = page
              .locator(`[role="option"]:text-is("${dob.day}"):visible, [role="option"]:has-text("${dob.day}"):visible`)
              .first()
          } else {
            targetOpt = page
              .locator(
                `[role="option"]:has-text("${dob.mEn}"):visible, [role="option"]:has-text("${dob.mVi}"):visible, [role="option"]:has-text("${dob.mShort}"):visible`
              )
              .first()
          }
          if (targetOpt && (await targetOpt.count()) > 0) {
            await targetOpt.scrollIntoViewIfNeeded().catch(() => {})
            await targetOpt.click()
            await sleep(350)
          }
        }
      } catch {}
    }
    return true
  }

  return false
}

async function fillNameOnPage(page) {
  const firstNames = ["Alex", "Jordan", "Taylor", "Morgan", "Casey", "Riley"]
  const lastNames = ["Nguyen", "Tran", "Le", "Pham", "Hoang", "Vo"]
  const randFirst = firstNames[Math.floor(Math.random() * firstNames.length)]
  const randLast = lastNames[Math.floor(Math.random() * lastNames.length)]
  let filledAny = false

  const fLoc = page
    .locator(
      'input[placeholder*="First name" i]:visible, input[name*="first" i]:visible, input[aria-label*="First name" i]:visible, input[placeholder*="Tên" i]:visible, input[aria-label*="Tên" i]:visible'
    )
    .first()
  if ((await fLoc.count()) > 0 && (await fLoc.isVisible().catch(() => false))) {
    const cur = await fLoc.inputValue().catch(() => "")
    if (!cur.trim()) {
      await fLoc.click()
      await fLoc.pressSequentially(randFirst, { delay: 20 })
      await sleep(200)
    }
    filledAny = true
  }

  const lLoc = page
    .locator(
      'input[placeholder*="Last name" i]:visible, input[name*="last" i]:visible, input[aria-label*="Last name" i]:visible, input[placeholder*="Họ" i]:visible, input[aria-label*="Họ" i]:visible'
    )
    .first()
  if ((await lLoc.count()) > 0 && (await lLoc.isVisible().catch(() => false))) {
    const cur = await lLoc.inputValue().catch(() => "")
    if (!cur.trim()) {
      await lLoc.click()
      await lLoc.pressSequentially(randLast, { delay: 20 })
      await sleep(200)
    }
    filledAny = true
  }

  if (!filledAny) {
    const fullLoc = page
      .locator('input[placeholder*="Full name" i]:visible, input[name*="name" i]:visible, input[aria-label*="Name" i]:visible')
      .first()
    if ((await fullLoc.count()) > 0 && (await fullLoc.isVisible().catch(() => false))) {
      const cur = await fullLoc.inputValue().catch(() => "")
      if (!cur.trim()) {
        await fullLoc.click()
        await fullLoc.pressSequentially(`${randFirst} ${randLast}`, { delay: 20 })
        await sleep(200)
      }
      filledAny = true
    }
  }

  return filledAny
}

async function extractInviteCodeFromMuse(page, jobId = "", otpCode = "") {
  const INVALID_WORDS = new Set([
    "INVITE", "INVITES", "FRIENDS", "FRIEND", "MUSE", "MUSEAI", "TOKEN", "TOKENS",
    "SETTINGS", "HOURS", "JOINING", "USES", "LEFT", "COPY", "LINK", "CHUNG", "MOI",
    "FREE", "CODE", "CHECK", "CHATS", "STATUS", "BIRTHDAY", "TODAY", "SHARE",
    "REDEEM", "CLICK", "SCRATCH", "REVEAL", "REFERRAL", "HTTPS", "CLOSE", "CANCEL",
  ])

  const logPrefix = jobId ? `[Job ${jobId}] ` : ""

  const inviteBtn = page
    .locator(
      'button:visible:has-text("Invite"), a:visible:has-text("Invite"), [role="button"]:visible:has-text("Invite"), [role="menuitem"]:visible:has-text("Invite"), [aria-label*="Invite" i]:visible, [title*="Invite" i]:visible, a[href*="invite" i]:visible, [data-pel-click*="invite" i]:visible, button:visible:has-text("Mời"), a:visible:has-text("Mời"), [role="button"]:visible:has-text("Mời")'
    )
    .first()

  let btnReady = false
  try {
    await inviteBtn.waitFor({ state: "visible", timeout: 15000 })
    btnReady = true
  } catch {
    btnReady = false
  }

  if (!btnReady) {
    // Try opening collapsed sidebar if present, then re-check Invite
    const sidebarToggle = page
      .locator('[data-sidebar="trigger"]:visible, button[aria-label*="sidebar" i]:visible, button[aria-label*="menu" i]:visible')
      .first()
    if ((await sidebarToggle.count().catch(() => 0)) > 0) {
      await sidebarToggle.click({ force: true }).catch(() => {})
      await sleep(1500)
      try {
        await inviteBtn.waitFor({ state: "visible", timeout: 5000 })
        btnReady = true
      } catch {
        btnReady = false
      }
    }
  }

  if (!btnReady) {
    // Fallback: check for exact/partial Invite text
    const fallbackInvite = page
      .locator('text=/^Invite(\\s+friends)?$/i, text=/^Mời(\\s+bạn\\s+bè)?$/i')
      .locator("visible=true")
      .first()
    try {
      await fallbackInvite.waitFor({ state: "visible", timeout: 3000 })
      await fallbackInvite.click({ force: true })
      btnReady = true
    } catch {
      const visibleBtns = await page
        .evaluate(() =>
          Array.from(document.querySelectorAll("button, a, [role='button']"))
            .map((el) => (el.textContent || el.getAttribute("aria-label") || "").trim())
            .filter(Boolean)
            .slice(0, 15)
        )
        .catch(() => [])
      await page.screenshot({ path: "debug-invite-fail.png", fullPage: false }).catch(() => {})
      const debugReason = `Không thấy nút Invite tại ${page.url()}. Nút: ${visibleBtns.slice(0, 8).join(" | ")}`
      console.warn(`${logPrefix}${debugReason}`)
      return { inviteCode: null, inviteUses: "0/30", debugReason }
    }
  } else {
    await inviteBtn.click({ force: true })
  }

  // Wait for invite modal/dialog or invite content to appear
  await page
    .locator('[role="dialog"], [data-slot="dialog-content"], :text("Scratch to reveal"), :text("Copy referral link"), :text("uses left"), :text("Kéo để hiển thị")')
    .first()
    .waitFor({ state: "visible", timeout: 10000 })
    .catch(() => {})
  await sleep(1500)

  // Prefer the actual Invite card containing "Invite friends" / "Copy referral link"
  const inviteCard = page
    .locator(
      'div:visible:has-text("Invite friends"):has-text("Copy referral link"), div:visible:has-text("Mời bạn bè"):has-text("Sao chép liên kết"), div[role="dialog"]:visible, [data-slot="dialog-content"]:visible, [data-radix-popper-content-wrapper]:visible'
    )
    .last()
  const hasCard = (await inviteCard.count().catch(() => 0)) > 0
  const scope = hasCard ? inviteCard : page

  // Scratch up to 4 rounds until "Scratch to reveal" disappears or Copy referral link becomes enabled
  for (let round = 0; round < 4; round++) {
    const scratchTextEl = scope
      .locator(':text("Scratch to reveal"), :text("Kéo để hiển thị"), :text("Cào để hiển thị")')
      .last()
    const scratchStillVisible = await scratchTextEl.isVisible().catch(() => false)
    if (!scratchStillVisible && round > 0) {
      break
    }

    let scratchBoxRect = null
    const scratchCanvas = scope.locator("canvas:visible").first()
    if ((await scratchCanvas.count().catch(() => 0)) > 0) {
      const cBox = await scratchCanvas.boundingBox().catch(() => null)
      if (cBox && cBox.width >= 60 && cBox.height >= 20) {
        scratchBoxRect = cBox
      }
    }
    if (!scratchBoxRect && (await scratchTextEl.count().catch(() => 0)) > 0) {
      const tBox = await scratchTextEl.boundingBox().catch(() => null)
      const pBox = await scratchTextEl
        .locator("..")
        .boundingBox()
        .catch(() => null)
      if (pBox && pBox.width >= 120 && pBox.width <= 500 && pBox.height >= 24 && pBox.height <= 120) {
        scratchBoxRect = pBox
      } else if (tBox && tBox.width >= 40 && tBox.height >= 16) {
        scratchBoxRect = tBox
      }
    }

    if (!scratchBoxRect) {
      if (round === 0) await sleep(600)
      continue
    }

    console.log(
      `${logPrefix}Đang cào lớp phủ mã mời lần ${round + 1} (${Math.round(scratchBoxRect.width)}x${Math.round(scratchBoxRect.height)})...`
    )
    const startX = scratchBoxRect.x + Math.min(10, scratchBoxRect.width * 0.06)
    const endX = scratchBoxRect.x + scratchBoxRect.width - Math.min(10, scratchBoxRect.width * 0.06)
    const rows = [0.2, 0.35, 0.5, 0.65, 0.8]
    await page.mouse.move(startX, scratchBoxRect.y + scratchBoxRect.height * rows[0])
    await page.mouse.down()
    for (let sweep = 0; sweep < 14; sweep++) {
      const ratio = rows[sweep % rows.length]
      const curY = scratchBoxRect.y + scratchBoxRect.height * ratio
      await page.mouse.move(endX, curY, { steps: 6 })
      await page.mouse.move(startX, curY, { steps: 6 })
    }
    await page.mouse.up()
    await sleep(800)

    const revealedNow = !(await scratchTextEl.isVisible().catch(() => false))
    if (revealedNow) break
  }

  const cleanOtp = String(otpCode || "").trim().toUpperCase()
  const extractCodeFromString = (raw) => {
    if (!raw) return ""
    const patterns = [
      /(?:invite\s*code(?:\s*revealed)?|referral\s*code|mã\s*mời|code|mã)\s*[:=]\s*([A-Za-z0-9]{5,8})/i,
      /(?:[?&](?:code|invite|ref)=|\/(?:invite|r|i)\/)([A-Za-z0-9]{5,8})/i,
    ]
    for (const re of patterns) {
      const m = raw.match(re)
      if (m) {
        const cand = m[1].toUpperCase()
        if (cand && cand !== cleanOtp && !INVALID_WORDS.has(cand) && /[A-Z0-9]{5,8}/.test(cand)) {
          return cand
        }
      }
    }
    return ""
  }

  let code = ""
  let inviteUses = "0/30"
  let dText = ""

  // Poll up to ~8s after scratching so proxy API responses for reveal/copy have time to settle
  for (let attempt = 0; attempt < 8; attempt++) {
    const copyBtn = scope
      .locator(
        'button:visible:has-text("Copy referral link"), button:visible:has-text("Copy link"), button:visible:has-text("Copy code"), button:visible:has-text("Sao chép liên kết"), [role="button"]:visible:has-text("Copy referral link")'
      )
      .first()
    if ((await copyBtn.count().catch(() => 0)) > 0 && (await copyBtn.isEnabled().catch(() => false))) {
      // Clear clipboard first so stale OTP or user clipboard is never misread
      await page.evaluate(() => navigator.clipboard.writeText("")).catch(() => {})
      await copyBtn.click({ force: true }).catch(() => {})
      await sleep(500)
      const clip = (await page.evaluate(() => navigator.clipboard.readText()).catch(() => "")) || ""
      if (clip) {
        console.log(`${logPrefix}Clipboard đọc được: ${clip.slice(0, 80)}`)
        code = extractCodeFromString(clip)
      }
    }

    dText = hasCard
      ? (await inviteCard.innerText().catch(() => "")) || ""
      : (await page.evaluate(() => document.body.innerText).catch(() => "")) || ""

    const mFriends = dText.match(/(\d+)\s*friend[s]?\s*(?:has|have)\s*redeemed/i)
    const mUses = dText.match(/(\d+)\s*uses?\s*left/i)
    const mFraction = dText.match(/(\d+)\s*\/\s*30\b/)
    if (mFriends) {
      inviteUses = `${mFriends[1]}/30`
    } else if (mUses) {
      inviteUses = `${Math.max(0, 30 - Number(mUses[1]))}/30`
    } else if (mFraction) {
      inviteUses = `${mFraction[1]}/30`
    }

    if (!code) {
      code = extractCodeFromString(dText)
    }

    if (!code) {
      const inputVals = await scope
        .locator("input")
        .evaluateAll((els) => els.map((el) => el.value || "").filter(Boolean))
        .catch(() => [])
      for (const val of inputVals) {
        const fromVal = extractCodeFromString(val)
        if (fromVal) {
          code = fromVal
          break
        }
        const up = val.trim().toUpperCase()
        if (/^[A-Z0-9]{5,8}$/.test(up) && up !== cleanOtp && !INVALID_WORDS.has(up)) {
          code = up
          break
        }
      }
    }

    if (!code) {
      for (const rawLine of dText.split(/\r?\n/)) {
        const ln = rawLine.trim().toUpperCase()
        if (/^[A-Z0-9]{5,8}$/.test(ln) && ln !== cleanOtp && !INVALID_WORDS.has(ln)) {
          code = ln
          break
        }
      }
    }

    if (code) break
    await sleep(900)
  }

  let debugReason = null
  if (!code) {
    await page.screenshot({ path: "debug-invite-fail.png", fullPage: false }).catch(() => {})
    debugReason = `Không trích được mã mời (${hasCard ? "card" : "body"} @ ${page.url()}). Text: ${dText.replace(/\s+/g, " ").slice(0, 180)}`
    console.warn(`${logPrefix}${debugReason}`)
  }

  await page.keyboard.press("Escape").catch(() => {})
  return { inviteCode: code || null, inviteUses, debugReason }
}

async function reportJob(jobId, payload) {
  return apiFetch(`/api/worker/muse/jobs/${jobId}`, {
    method: "POST",
    body: JSON.stringify(payload),
  })
}

function detectVerificationOrBlock(bodyLower) {
  if (!bodyLower) return null
  if (
    bodyLower.includes("join the waitlist") ||
    bodyLower.includes("isn’t available in your country") ||
    bodyLower.includes("isn't available in your country") ||
    bodyLower.includes("you don't have access yet") ||
    bodyLower.includes("you don’t have access yet") ||
    bodyLower.includes("access is currently limited")
  ) {
    return "IP hoặc tài khoản bị Waitlist / giới hạn quyền truy cập Muse"
  }
  if (
    bodyLower.includes("verify your age") ||
    bodyLower.includes("confirm your age") ||
    bodyLower.includes("xác minh độ tuổi")
  ) {
    return "Yêu cầu xác minh độ tuổi (Age Verification)"
  }
  if (
    bodyLower.includes("credit card") ||
    bodyLower.includes("debit card") ||
    bodyLower.includes("card number") ||
    bodyLower.includes("payment method") ||
    bodyLower.includes("add a card") ||
    bodyLower.includes("thẻ thanh toán")
  ) {
    return "Yêu cầu xác minh thẻ thanh toán"
  }
  if (bodyLower.includes("not eligible to use muse")) {
    return "Email không đủ điều kiện truy cập Muse (Not eligible)"
  }
  if (
    bodyLower.includes("confirm your identity") ||
    bodyLower.includes("upload your id") ||
    bodyLower.includes("record a video") ||
    bodyLower.includes("take a selfie") ||
    bodyLower.includes("xác minh danh tính") ||
    bodyLower.includes("checkpoint")
  ) {
    return "Yêu cầu xác minh danh tính / Checkpoint"
  }
  if (bodyLower.includes("verify you are human") || bodyLower.includes("access denied")) {
    return "Bị chặn Cloudflare / Bot Check"
  }
  return null
}

async function detectEmailErrorOnPage(page) {
  try {
    const info = await page.evaluate(() => {
      const alertSelectors = [
        '[role="alert"]',
        '[data-slot="form-message"]',
        '[aria-live="assertive"]',
        '[aria-live="polite"]',
        '.text-destructive',
        '.text-red-500',
        '.text-red-400',
        '[class*="error" i]',
      ]
      const alertTexts = []
      for (const sel of alertSelectors) {
        const els = document.querySelectorAll(sel)
        for (const el of els) {
          const style = window.getComputedStyle(el)
          if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") continue
          const txt = (el.textContent || "").replace(/\s+/g, " ").trim()
          if (txt && txt.length >= 4 && txt.length <= 240) {
            alertTexts.push(txt)
          }
        }
      }
      const bodyText = (document.body?.innerText || "").replace(/\s+/g, " ").trim()
      return { alertTexts, bodyText }
    })

    const combined = `${info.alertTexts.join(" | ")} ${info.bodyText.slice(0, 800)}`.toLowerCase()
    if (/too\s+many\s+(requests|attempts)|please\s+wait\s+a\s+few\s+minutes|try\s+again\s+later|rate\s+limit/i.test(combined)) {
      return {
        isEmailError: false,
        isRateLimit: true,
        reason: "Muse/Meta đang giới hạn tần suất gửi mã (Too many requests / Try again later)",
      }
    }
    const patterns = [
      { re: /invalid\s+email|valid\s+email|email\s+(address\s+)?is\s+(not\s+valid|invalid)|email\s+không\s+hợp\s+lệ/i, label: "Email không hợp lệ theo kiểm tra của Muse.ai" },
      { re: /disposable|temporary\s+email|burner\s+email/i, label: "Muse.ai từ chối email tạm thời / mail rác" },
      { re: /domain\s+(is\s+)?not\s+supported|email\s+(provider|domain)\s+not\s+(allowed|supported)|unsupported\s+email/i, label: "Tên miền email này không được Muse.ai hỗ trợ" },
      { re: /not\s+eligible\s+to\s+use\s+muse|cannot\s+use\s+this\s+email|can't\s+use\s+this\s+email/i, label: "Email không đủ điều kiện đăng ký Muse.ai" },
      { re: /unable\s+to\s+send|couldn't\s+send|could\s+not\s+send|failed\s+to\s+send\s+(code|email|otp)/i, label: "Muse.ai không thể gửi mã OTP tới email này" },
      { re: /account\s+(is\s+)?(disabled|suspended|locked|banned)|tài\s+khoản\s+(đã\s+)?bị\s+khóa/i, label: "Email/tài khoản này đã bị khóa hoặc vô hiệu hóa trên Muse/Meta" },
    ]

    for (const p of patterns) {
      if (p.re.test(combined)) {
        const rawAlert = info.alertTexts.find((t) => p.re.test(t)) || ""
        return {
          isEmailError: true,
          reason: rawAlert ? `${p.label} (${rawAlert})` : p.label,
        }
      }
    }

    // If an explicit alert element is visible with an email-related message
    const genericEmailAlert = info.alertTexts.find((t) => /email|mail|address|invalid|error/i.test(t))
    if (genericEmailAlert) {
      return {
        isEmailError: true,
        reason: `Muse.ai báo lỗi email: ${genericEmailAlert}`,
      }
    }

    return null
  } catch {
    return null
  }
}

async function tryOpenMuseAndReachOtp(job, proxyInfo) {
  const launchOpts = {
    headless: HEADLESS,
    ...(proxyInfo ? { proxy: { server: proxyInfo.server } } : {}),
  }
  const browser = await chromium.launch(launchOpts)
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    locale: "en-US",
    timezoneId: "America/Toronto",
    permissions: ["clipboard-read", "clipboard-write"],
  })
  const page = await context.newPage()

  try {
    await page.goto("https://muse.ai/", { waitUntil: "domcontentloaded", timeout: 25000 })

    const emailInput = page
      .locator('input[data-slot="input"], input[placeholder*="email" i], input[autocomplete*="username" i], input[type="email"], input[type="text"]')
      .first()
    const emailVisible = await emailInput.isVisible({ timeout: 12000 }).catch(() => false)
    if (!emailVisible) {
      const bodyEarly = await page.evaluate(() => document.body.innerText.toLowerCase()).catch(() => "")
      const blockReason = detectVerificationOrBlock(bodyEarly)
      return { ok: false, rotateIp: true, reason: blockReason || "Không tải được form email trên Muse.ai", browser, context, page }
    }

    const btnCont = page
      .locator('button[data-pel-click="login_contact_continue_click"], button[data-slot="button"][type="submit"], button[type="submit"]:has-text("Continue"), button[type="submit"]:has-text("Tiếp tục")')
      .first()

    // Fast email fill: type immediately and click Continue the moment React enables it
    await emailInput.click()
    await emailInput.pressSequentially(job.email, { delay: 5 })

    const enableDeadline = Date.now() + 10000
    let lastRetypeAt = Date.now()
    while (Date.now() < enableDeadline) {
      if (await btnCont.isEnabled().catch(() => false)) {
        await btnCont.click()
        break
      }
      // If React just hydrated and ignored pre-hydration keystrokes, re-type once
      if (Date.now() - lastRetypeAt > 900) {
        const curVal = await emailInput.inputValue().catch(() => "")
        if (curVal !== job.email) {
          await emailInput.fill("")
          await emailInput.pressSequentially(job.email, { delay: 5 })
        } else {
          // Trigger React input change by typing space + backspace
          await emailInput.press("End")
          await emailInput.press("Space")
          await emailInput.press("Backspace")
        }
        lastRetypeAt = Date.now()
      }
      await sleep(150)
    }

    if (!(await btnCont.isEnabled().catch(() => false))) {
      await page.keyboard.press("Enter").catch(() => {})
    }

    let otpReady = false
    for (let step = 0; step < 18; step++) {
      const cnt = await page.locator('div[data-slot="pin-digit"], input[autocomplete="one-time-code"]').count()
      if (cnt > 0) {
        otpReady = true
        break
      }
      if (step >= 2) {
        const emailErr = await detectEmailErrorOnPage(page)
        if (emailErr?.isRateLimit) {
          return {
            ok: false,
            rotateIp: true,
            reason: emailErr.reason,
            browser,
            context,
            page,
          }
        }
        if (emailErr?.isEmailError) {
          return {
            ok: false,
            rotateIp: false,
            fatalStep: "invalid_email",
            reason: emailErr.reason,
            browser,
            context,
            page,
          }
        }
      }
      if (step === 5 || step === 10) {
        await page.keyboard.press("Enter").catch(() => {})
      }
      await sleep(500)
    }

    if (!otpReady) {
      const emailErr = await detectEmailErrorOnPage(page)
      if (emailErr?.isRateLimit) {
        return {
          ok: false,
          rotateIp: true,
          reason: emailErr.reason,
          browser,
          context,
          page,
        }
      }
      if (emailErr?.isEmailError) {
        return {
          ok: false,
          rotateIp: false,
          fatalStep: "invalid_email",
          reason: emailErr.reason,
          browser,
          context,
          page,
        }
      }
      const contStillDisabled = !(await btnCont.isEnabled().catch(() => true))
      if (contStillDisabled) {
        return {
          ok: false,
          rotateIp: false,
          fatalStep: "invalid_email",
          reason: "Muse.ai không chấp nhận định dạng email này (nút Continue bị khóa). Vui lòng kiểm tra lại địa chỉ Gmail.",
          browser,
          context,
          page,
        }
      }
      return { ok: false, rotateIp: true, reason: "Không chuyển được sang màn hình OTP (IP có thể bị chặn)", browser, context, page }
    }

    return { ok: true, browser, context, page }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    return { ok: false, rotateIp: true, reason: msg, browser, context, page }
  }
}

const DEFAULT_POLICY = {
  metaLinkedWarningEnabled: true,
  metaLinkedThreshold: 1,
  metaLinkedAction: "warn_stop",
  metaLinkedWarningText:
    "Phát hiện Gmail này đang liên kết với {count} tài khoản Meta (Facebook/Instagram/Threads...). Vui lòng dùng Gmail trắng thông tin chưa liên kết để tránh rủi ro bị khóa tài khoản!",
  blockDisposableEmail: true,
}

async function processJob(job, rawPolicy) {
  const policy = { ...DEFAULT_POLICY, ...(rawPolicy || {}) }
  console.log(`[Job ${job.id}] Bắt đầu xử lý đơn #${job.orderCode} (${job.email})`)

  let activeSession = null
  let currentProxy = null

  try {
    await reportJob(job.id, {
      status: "running",
      step: "opening_muse",
      workerLog: `Đang mở Muse.ai và kiểm tra email ${job.email}...`,
    })

    const vpnPool = await fetchAvailableVpnPool()
    const eligiblePool = vpnPool.filter((c) => !isConfCoolingDown(c.id))
    const activePool = eligiblePool.length > 0 ? eligiblePool : vpnPool
    if (eligiblePool.length === 0) badConfs.clear()

    const maxAttempts = activePool.length > 0 ? Math.min(Math.max(MAX_IP_RETRIES, activePool.length), 20) : 1
    let completed = false
    let cancelled = false
    let fatalStopped = false
    let lastErrorReason = "Không hoàn tất được trên các IP hiện có."

    // Outer IP-rotation loop: keeps switching IP if an IP hits Waitlist, Cloudflare, or Verification/Card prompt
    for (let attempt = 1; attempt <= maxAttempts && !completed && !cancelled && !fatalStopped; attempt++) {
      const cfgEntry = activePool.length > 0 ? activePool[(attempt - 1) % activePool.length] : null
      currentProxy?.stop()
      currentProxy = cfgEntry ? await startWireproxyForConfig(cfgEntry) : null
      let proxyInfo = currentProxy
      let confLabel = proxyInfo ? proxyInfo.confName : "direct"
      console.log(`[Job ${job.id}] [IP ${attempt}/${maxAttempts}] Đang thử mở Muse.ai qua ${confLabel}...`)

      const res = await tryOpenMuseAndReachOtp(job, proxyInfo)
      if (!res.ok) {
        lastErrorReason = res.reason
        if (res.rotateIp === false) {
          console.warn(`[Job ${job.id}] ❌ Lỗi email/tài khoản (không xoay IP): ${res.reason}`)
          await reportJob(job.id, {
            status: "failed",
            step: res.fatalStep || "invalid_email",
            errorMessage: res.reason,
            workerLog: res.reason,
          }).catch(() => {})
          fatalStopped = true
          await res.context?.close().catch(() => {})
          await res.browser?.close().catch(() => {})
          currentProxy?.stop()
          currentProxy = null
          break
        }
        console.warn(`[Job ${job.id}] ⚠ ${confLabel} thất bại (${res.reason}) -> tự động đổi sang IP khác...`)
        if (proxyInfo?.configId) {
          markConfCoolingDown(proxyInfo.configId)
          await reportVpnConfigHealth(proxyInfo, "overloaded", res.reason)
        }
        await res.context.close().catch(() => {})
        await res.browser.close().catch(() => {})
        currentProxy?.stop()
        currentProxy = null
        continue
      }

      activeSession = res
      let page = activeSession.page
      await reportVpnConfigHealth(proxyInfo, "ready", null)
      console.log(`[Job ${job.id}] ✅ Kết nối thành công qua ${confLabel}, đã tới màn hình OTP!`)

      const isRetryIp = attempt > 1
      await reportJob(job.id, {
        status: "waiting_otp",
        step: "waiting_otp",
        otpCode: null,
        otpError: isRetryIp
          ? "Hệ thống vừa làm mới phiên kích hoạt để đảm bảo ổn định. Vui lòng nhập mã OTP mới nhất gửi về Gmail của bạn."
          : null,
      })
      console.log(`[Job ${job.id}] Đang chờ khách nhập OTP 6 số cho ${job.email} (tối đa 5 phút)...`)

      const deadline = Date.now() + 5 * 60 * 1000
      let rotateDueToVerification = false

      while (Date.now() < deadline && !completed && !cancelled && !rotateDueToVerification) {
        await sleep(2000)
        const { job: latest } = await apiFetch(`/api/worker/muse/jobs/${job.id}`, { method: "GET" })

        if (latest.status === "cancelled") {
          console.log(`[Job ${job.id}] ⏹ Đơn đã bị hủy hoặc khách hoàn tác -> dừng ngay để giải phóng Worker!`)
          cancelled = true
          break
        }

        if (latest.resendRequested) {
          const resendBtn = page
            .locator('button:has-text("Resend"), a:has-text("Resend"), button:has-text("Gửi lại")')
            .first()
          if (await resendBtn.isVisible({ timeout: 2000 }).catch(() => false)) {
            await resendBtn.click()
          }
          await reportJob(job.id, { resendRequested: false })
          continue
        }

        if (latest.otpCode && latest.step === "otp_submitted") {
          console.log(`[Job ${job.id}] Nhận OTP ${latest.otpCode}, đang điền vào Muse.ai...`)
          await reportJob(job.id, { status: "completing", step: "completing" })

          const pinFirst = page.locator('div[data-slot="pin-digit"]').first()
          if ((await pinFirst.count()) > 0) {
            await pinFirst.click({ force: true })
            await sleep(150)
            await page.evaluate((code) => navigator.clipboard.writeText(code), latest.otpCode).catch(() => {})
            await page.keyboard.press("Control+v").catch(() => {})
            await sleep(300)

            const entered = await page.evaluate(() => {
              const slots = Array.from(document.querySelectorAll('div[data-slot="pin-digit"]'))
              if (slots.length > 0) return slots.map((s) => s.innerText.trim()).join("")
              return document.querySelector('input[autocomplete="one-time-code"]')?.value || ""
            })
            if (entered !== latest.otpCode) {
              await pinFirst.click({ force: true })
              await page.keyboard.press("Control+a")
              await page.keyboard.press("Backspace")
              await sleep(80)
              await page.keyboard.type(latest.otpCode, { delay: 100 })
              await sleep(300)
            }
          } else {
            await page.locator('input[autocomplete="one-time-code"]').first().fill(latest.otpCode)
          }

          const btnOtpConfirm = page
            .locator('button[data-pel-click="login_otp_confirm_click"], button[type="submit"]:has-text("Confirm"), button[type="submit"]:has-text("Xác nhận")')
            .first()
          if ((await btnOtpConfirm.isVisible().catch(() => false)) && (await btnOtpConfirm.isEnabled().catch(() => false))) {
            await btnOtpConfirm.click().catch(() => {})
          }

          // Post-OTP loop: handles OTP error, verification/checkpoint -> rotate IP, profile/birthday, and dashboard
          let otpRejected = false
          let nameDone = false
          let bdayDone = false
          let sawNewAccountFlow = false
          let creationRetryCount = 0
          let genericRetryClicks = 0
          const maxCreationRetries = activePool.length > 1 ? Math.min(activePool.length, 3) : 1
          const triedCreationConfIds = new Set(proxyInfo?.configId ? [proxyInfo.configId] : [])

          for (let tick = 0; tick < 65; tick++) {
            await sleep(800)

            const bodyTxt = await page.evaluate(() => document.body.innerText.toLowerCase()).catch(() => "")

            // 1) OTP locked due to too many failed attempts
            if (
              /too\s+many\s+(failed\s+)?attempts|too\s+many\s+incorrect|temporarily\s+locked/i.test(bodyTxt) &&
              (bodyTxt.includes("code") || bodyTxt.includes("otp") || bodyTxt.includes("mã"))
            ) {
              const lockMsg =
                "Nhập sai mã OTP quá nhiều lần — Muse/Meta đã tạm khóa xác thực cho email này. Vui lòng đợi vài phút hoặc đổi sang Gmail khác."
              console.warn(`[Job ${job.id}] ❌ ${lockMsg}`)
              await reportJob(job.id, {
                status: "failed",
                step: "otp_locked",
                errorMessage: lockMsg,
                workerLog: lockMsg,
              }).catch(() => {})
              fatalStopped = true
              break
            }

            // 2) OTP expired -> auto click Resend and ask user for latest code
            if (/code\s+(has\s+)?expired|expired\s+code|mã\s+(đã\s+)?hết\s+hạn/i.test(bodyTxt)) {
              const resendBtn = page
                .locator('button:visible:has-text("Resend"), a:visible:has-text("Resend"), button:visible:has-text("Gửi lại")')
                .first()
              if (await resendBtn.isVisible().catch(() => false)) {
                await resendBtn.click().catch(() => {})
              }
              await reportJob(job.id, {
                status: "waiting_otp",
                step: "waiting_otp",
                otpCode: null,
                otpError: "Mã OTP đã hết hạn — hệ thống vừa tự động gửi mã mới về Gmail, vui lòng nhập mã mới nhất!",
                workerLog: "Mã OTP hết hạn -> đã tự động bấm gửi lại mã mới.",
              })
              otpRejected = true
              break
            }

            // 3) Incorrect OTP
            const otpErr = page
              .locator('text="That code is incorrect", text="Invalid code", text="Mã không chính xác"')
              .first()
            if (await otpErr.isVisible().catch(() => false)) {
              await reportJob(job.id, {
                status: "waiting_otp",
                step: "waiting_otp",
                otpCode: null,
                otpError: "Mã OTP không chính xác. Vui lòng kiểm tra lại Gmail và nhập lại.",
              })
              otpRejected = true
              break
            }

            // 4) Account suspended / disabled / locked after OTP -> stop immediately (not an IP issue)
            if (
              /account\s+(has\s+been\s+)?(suspended|disabled|locked|banned)|tài\s+khoản\s+(đã\s+)?bị\s+khóa/i.test(bodyTxt)
            ) {
              const lockReason =
                "Tài khoản/Email này đã bị Meta/Muse khóa hoặc vô hiệu hóa. Vui lòng dùng một Gmail trắng khác."
              console.warn(`[Job ${job.id}] ❌ ${lockReason}`)
              await reportJob(job.id, {
                status: "failed",
                step: "invalid_email",
                errorMessage: lockReason,
                workerLog: lockReason,
              }).catch(() => {})
              fatalStopped = true
              break
            }

            // 5) "Something went wrong — You can't create a new account at the moment." (DOB / create account block)
            const isAccountCreationBlocked =
              bodyTxt.includes("you can't create a new account at the moment") ||
              bodyTxt.includes("you can’t create a new account at the moment") ||
              bodyTxt.includes("cannot create a new account at the moment") ||
              bodyTxt.includes("you can't create a new account right now") ||
              bodyTxt.includes("unable to create account")

            if (isAccountCreationBlocked) {
              if (creationRetryCount < maxCreationRetries) {
                creationRetryCount++
                bdayDone = false
                const nextCfg = activePool.find((c) => !triedCreationConfIds.has(c.id))

                if (nextCfg) {
                  triedCreationConfIds.add(nextCfg.id)
                  const resumeUrl = page.url()
                  const storageState = await activeSession.context.storageState().catch(() => null)
                  console.warn(
                    `[Job ${job.id}] ⚠ Gặp "You can't create a new account at the moment" trên ${confLabel} -> luân phiên đổi sang IP ${nextCfg.name} (lần ${creationRetryCount}/${maxCreationRetries}) & F5 giữ phiên...`
                  )
                  await reportJob(job.id, {
                    workerLog: `Gặp lỗi Meta chặn tạo acc trên ${confLabel} -> đang tự động đổi sang IP ${nextCfg.name} (lần ${creationRetryCount}/${maxCreationRetries}) và tải lại trang...`,
                  }).catch(() => {})

                  if (proxyInfo?.configId) {
                    markConfCoolingDown(proxyInfo.configId)
                    await reportVpnConfigHealth(proxyInfo, "overloaded", "You can't create a new account at the moment")
                  }

                  await activeSession.context.close().catch(() => {})
                  await activeSession.browser.close().catch(() => {})
                  currentProxy?.stop()

                  currentProxy = await startWireproxyForConfig(nextCfg)
                  proxyInfo = currentProxy
                  confLabel = proxyInfo ? proxyInfo.confName : "direct"

                  const newBrowser = await chromium.launch({
                    headless: HEADLESS,
                    ...(proxyInfo ? { proxy: { server: proxyInfo.server } } : {}),
                  })
                  const newContext = await newBrowser.newContext({
                    viewport: { width: 1280, height: 800 },
                    locale: "en-US",
                    timezoneId: "America/Toronto",
                    permissions: ["clipboard-read", "clipboard-write"],
                    ...(storageState ? { storageState } : {}),
                  })
                  const newPage = await newContext.newPage()
                  activeSession = { ok: true, browser: newBrowser, context: newContext, page: newPage }
                  page = newPage
                  await page.goto(resumeUrl, { waitUntil: "domcontentloaded", timeout: 25000 }).catch(() => {})
                  await sleep(1800)
                  continue
                } else {
                  console.warn(
                    `[Job ${job.id}] ⚠ Gặp "You can't create a new account at the moment" (chỉ có 1 IP) -> bấm OK & F5 thử lại...`
                  )
                  await reportJob(job.id, {
                    workerLog: "Gặp lỗi Meta chặn tạo acc -> đang bấm OK & F5 tải lại trang để thử lại...",
                  }).catch(() => {})
                  const okBtn = page.locator('button:visible:has-text("OK"), button:visible:has-text("Ok")').first()
                  if (await okBtn.isVisible().catch(() => false)) {
                    await okBtn.click({ force: true }).catch(() => {})
                    await sleep(600)
                  }
                  await page.reload({ waitUntil: "domcontentloaded", timeout: 20000 }).catch(() => {})
                  await sleep(1800)
                  continue
                }
              }

              // Exhausted IP rotation / reload retries -> report clearly as email/domain rejection!
              const blockedMsg =
                "Muse/Meta từ chối tạo tài khoản mới với email này (\"You can't create a new account at the moment\") sau khi hệ thống đã tự động đổi IP và tải lại trang. Nguyên nhân thường do tên miền email không hợp lệ hoặc email bị Meta hạn chế — vui lòng đổi sang một Gmail trắng khác!"
              console.warn(`[Job ${job.id}] ❌ Thất bại sau ${creationRetryCount} lần đổi IP/F5: ${blockedMsg}`)
              await reportJob(job.id, {
                status: "failed",
                step: "account_creation_blocked",
                errorMessage: blockedMsg,
                workerLog: blockedMsg,
              }).catch(() => {})
              fatalStopped = true
              break
            }

            // 6) Generic "Something went wrong" + Retry / Try again button (e.g., Getting Ready cloud glitch)
            if (bodyTxt.includes("something went wrong") && genericRetryClicks < 2) {
              const retryBtn = page
                .locator('button:visible:has-text("Try again"), button:visible:has-text("Retry"), button:visible:has-text("Thử lại")')
                .first()
              if (await retryBtn.isVisible().catch(() => false)) {
                genericRetryClicks++
                console.log(`[Job ${job.id}] Gặp "Something went wrong" -> tự động bấm Try again (lần ${genericRetryClicks}/2)...`)
                await reportJob(job.id, {
                  workerLog: `Muse báo lỗi tạm thời -> tự động bấm thử lại (lần ${genericRetryClicks}/2)...`,
                }).catch(() => {})
                await retryBtn.click({ force: true }).catch(() => {})
                await sleep(2000)
                continue
              }
            }

            // Check if Muse threw Waitlist / Age / Card / Identity verification -> rotate to another IP!
            const verifyReason = detectVerificationOrBlock(bodyTxt)
            if (verifyReason) {
              lastErrorReason = verifyReason
              if (activePool.length <= 1) {
                console.warn(`[Job ${job.id}] ❌ ${confLabel} gặp "${verifyReason}" (chỉ có 1 VPN config -> dừng gọn)`)
                await reportJob(job.id, {
                  status: "failed",
                  step: "access_limited",
                  errorMessage: `${verifyReason}. Vui lòng thêm thêm cấu hình VPN hoặc thử bằng một Gmail trắng khác.`,
                  workerLog: verifyReason,
                }).catch(() => {})
                fatalStopped = true
                break
              }
              console.warn(`[Job ${job.id}] ⚠ ${confLabel} gặp "${verifyReason}" -> tự động chuyển sang IP khác để đăng nhập thẳng...`)
              if (proxyInfo?.configId) {
                markConfCoolingDown(proxyInfo.configId)
                await reportVpnConfigHealth(proxyInfo, "overloaded", verifyReason)
              }
              rotateDueToVerification = true
              break
            }

            const isMetaLinkedScreen =
              bodyTxt.includes("will have access to muse") ||
              bodyTxt.includes("continue with your meta account") ||
              bodyTxt.includes("found a meta account associated") ||
              bodyTxt.includes("tiếp tục với tài khoản")

            if (isMetaLinkedScreen) {
              const mProfiles = bodyTxt.match(/(\d+)\s+profiles?\s+will\s+have\s+access\s+to\s+muse/i)
              const linkedCount = mProfiles ? parseInt(mProfiles[1], 10) : 1
              const shouldTriggerPolicy =
                policy.metaLinkedWarningEnabled &&
                linkedCount >= Math.max(1, Number(policy.metaLinkedThreshold) || 1)

              if (shouldTriggerPolicy && policy.metaLinkedAction === "warn_stop") {
                const warningMsg = String(policy.metaLinkedWarningText || DEFAULT_POLICY.metaLinkedWarningText).replace(
                  /\{count\}/g,
                  String(linkedCount)
                )
                console.warn(`[Job ${job.id}] ⚠ Phát hiện Gmail liên kết ${linkedCount} tài khoản Meta -> dừng và cảnh báo người dùng!`)
                await reportJob(job.id, {
                  status: "failed",
                  step: "meta_linked_warning",
                  errorMessage: warningMsg,
                  workerLog: `META_LINKED_WARNING|${linkedCount}|${warningMsg}`,
                }).catch(() => {})
                fatalStopped = true
                break
              }

              if (shouldTriggerPolicy && policy.metaLinkedAction === "create_new") {
                console.log(`[Job ${job.id}] Phát hiện ${linkedCount} profile Meta liên kết -> chọn "Create new account"`)
                await reportJob(job.id, {
                  workerLog: `Phát hiện ${linkedCount} profile Meta liên kết -> đang chọn tạo tài khoản mới tách biệt...`,
                }).catch(() => {})
                const createNewBtn = page
                  .locator('a:visible:has-text("Create new account"), button:visible:has-text("Create new account"), [role="button"]:visible:has-text("Create new account"), :visible:has-text("Tạo tài khoản mới")')
                  .first()
                if (await createNewBtn.isVisible().catch(() => false)) {
                  sawNewAccountFlow = true
                  await createNewBtn.click({ force: true })
                  await sleep(1800)
                  continue
                }
              }

              // Default / "continue" action
              console.log(`[Job ${job.id}] Phát hiện màn Meta Account (${linkedCount} profile) -> click Continue`)
              await reportJob(job.id, {
                workerLog: `Đang xác nhận Meta Account (${linkedCount} profile)...`,
              }).catch(() => {})
              const metaBtn = page
                .locator('button:visible:has-text("Continue"), button:visible:has-text("Tiếp tục"), [role="button"]:visible:has-text("will have access to Muse")')
                .first()
              if (await metaBtn.isVisible().catch(() => false)) {
                await metaBtn.click({ force: true })
                await sleep(1500)
                continue
              }
            }

            // "Get started with Muse" (/access/disclosure) or Onboarding ("Skip for now" / "Agree & Continue")
            if (
              page.url().includes("/access/disclosure") ||
              bodyTxt.includes("get started with muse") ||
              bodyTxt.includes("your personal ai agent")
            ) {
              console.log(`[Job ${job.id}] Phát hiện màn "Get started with Muse" -> ấn Continue để vào Muse!`)
              sawNewAccountFlow = true
              const getStartedBtn = page
                .locator('button[data-slot="button"]:visible:has-text("Continue"), button:visible:has-text("Continue"), button:visible:has-text("Agree & Continue"), button:visible:has-text("Tiếp tục")')
                .first()
              if (await getStartedBtn.isVisible().catch(() => false)) {
                await getStartedBtn.click()
                await sleep(1500)
                continue
              }
            }

            // Onboarding Bước 4: "Skip for now" / "Skip" (bỏ qua kết nối Gmail/Calendar để vào thẳng Workspace)
            const skipBtn = page
              .locator('button:visible:has-text("Skip for now"), button:visible:has-text("Skip"), a:visible:has-text("Skip for now")')
              .first()
            if (await skipBtn.isVisible().catch(() => false)) {
              console.log(`[Job ${job.id}] Phát hiện bước Onboarding kết nối ứng dụng -> bấm Skip để vào Workspace`)
              sawNewAccountFlow = true
              await skipBtn.click()
              await sleep(1500)
              continue
            }

            // Trường hợp 4.1: Nếu bị kẹt spinner khởi tạo quá ~25s -> F5 reload lại trang
            if (tick === 32) {
              console.log(`[Job ${job.id}] Đang tải khởi tạo lâu -> thử F5 reload kiểm tra đã vào Workspace chưa...`)
              await page.reload({ waitUntil: "domcontentloaded", timeout: 20000 }).catch(() => {})
              await sleep(1500)
              continue
            }

            let didProfileWork = false
            if (!nameDone && (await fillNameOnPage(page))) {
              nameDone = true
              didProfileWork = true
              console.log(`[Job ${job.id}] Đã điền Họ & Tên cho tài khoản mới`)
            }
            if (!bdayDone && (await adjustBirthdayOnPage(page))) {
              bdayDone = true
              didProfileWork = true
              console.log(`[Job ${job.id}] Đã chỉnh Ngày sinh >18 tuổi (1996-2002)`)
            }
            if (didProfileWork) {
              sawNewAccountFlow = true
              await sleep(500)
              const nextBtn = page
                .locator('button:has-text("Continue"):visible, button:has-text("Confirm"):visible, button:has-text("Next"):visible, button:has-text("Tiếp tục"):visible, button:has-text("Xác nhận"):visible, button[type="submit"]:visible')
                .first()
              if ((await nextBtn.isVisible().catch(() => false)) && (await nextBtn.isEnabled().catch(() => false))) {
                await nextBtn.click()
              } else {
                await page.keyboard.press("Enter")
              }
              await sleep(2000)
              continue
            }

            const curUrl = page.url()
            const isOnAuthOrDisclosure =
              curUrl.includes("/access/disclosure") ||
              curUrl.includes("/login") ||
              curUrl.includes("/auth")
            const homeCount = isOnAuthOrDisclosure
              ? 0
              : await page
                  .locator('button:visible:has-text("New Task"), button:visible:has-text("New Chat"), button:visible:has-text("Invite"), button:visible:has-text("Mời"), [role="button"]:visible:has-text("Invite"), [role="button"]:visible:has-text("Mời"), textarea:visible, [contenteditable="true"]:visible, :has-text("Đoạn chat"), :has-text("Chats"), :has-text("Things to know")')
                  .count()
            if (homeCount > 0) {
              if (bodyTxt.includes("before we get started") || bodyTxt.includes("what's your name")) {
                sawNewAccountFlow = true
              }
              const accountState = sawNewAccountFlow ? "created" : "existing"
              if (job.jobType === "lookup_invite" || job.hasBuff30B) {
                console.log(`[Job ${job.id}] Đã vào Muse Workspace (${accountState}), chờ trang tải xong rồi mở Invite...`)
                await page.waitForLoadState("networkidle", { timeout: 8000 }).catch(() => {})
                await sleep(2500)
                const { inviteCode, inviteUses, debugReason } = await extractInviteCodeFromMuse(page, job.id, latest.otpCode)
                if (job.jobType === "lookup_invite") {
                  if (inviteCode) {
                    await reportJob(job.id, {
                      status: "completed",
                      step: "completed",
                      inviteCode,
                      inviteUses,
                      accountState,
                      workerLog: `Admin Create/Lookup (${accountState}): ${inviteCode} (${inviteUses})`,
                    })
                    console.log(`[Job ${job.id}] 🎉 Hoàn tất (${accountState}) & lấy được mã mời [${inviteCode}] (${inviteUses}) cho ${job.email}!`)
                  } else {
                    await reportJob(job.id, {
                      status: "failed",
                      step: "failed",
                      accountState,
                      errorMessage: debugReason || "Đã vào Muse nhưng không đọc được mã mời của tài khoản này.",
                    })
                    console.warn(`[Job ${job.id}] ❌ Không tìm thấy mã mời cho ${job.email}`)
                  }
                  completed = true
                  break
                }

                // Customer register job with hasBuff30B
                await reportJob(job.id, {
                  status: "completed",
                  step: "completed",
                  inviteCode: inviteCode || null,
                  inviteUses: inviteUses || null,
                  accountState,
                  workerLog: `Completed+Buff30B (${accountState}) invite=${inviteCode || "none"} (${inviteUses || "?"}) via ${proxyInfo ? proxyInfo.confName : "direct"}`,
                })
                console.log(`[Job ${job.id}] ✅ Tạo Muse (${accountState}) + lấy mã mời [${inviteCode || "none"}] (${inviteUses || "?"}) cho ${job.email}!`)
                completed = true
                break
              }

              await reportJob(job.id, {
                status: "completed",
                step: "completed",
                accountState,
                workerLog: `Completed (${accountState}) via ${proxyInfo ? proxyInfo.confName : "direct"} on ${page.url()}`,
              })
              console.log(`[Job ${job.id}] ✅ Tạo/đăng nhập Muse.ai (${accountState}) thành công cho ${job.email}!`)
              completed = true
              break
            }
          }

          if (!completed && !otpRejected && !rotateDueToVerification && !fatalStopped) {
            const curUrl = page.url()
            const snippet = (await page.evaluate(() => document.body.innerText.slice(0, 180)).catch(() => "")).replace(/\s+/g, " ")
            lastErrorReason = `Không hoàn tất được bước sau OTP (${curUrl}): ${snippet}`
            const isMetaOrAccountBlocker =
              /auth\.meta\.com|facebook\.com|accountscenter|instagram\.com/i.test(curUrl) ||
              /enter your password|two-factor|2fa|approve from another device|meta account/i.test(snippet)

            if (isMetaOrAccountBlocker || activePool.length <= 1) {
              console.warn(`[Job ${job.id}] ❌ Dừng phiên (không lặp xoay IP): ${lastErrorReason}`)
              await reportJob(job.id, {
                status: "failed",
                step: "stuck_after_otp",
                errorMessage: lastErrorReason,
                workerLog: lastErrorReason,
              }).catch(() => {})
              fatalStopped = true
            } else {
              console.warn(`[Job ${job.id}] ⚠ ${confLabel} bị kẹt sau OTP -> đổi sang IP khác...`)
              if (proxyInfo?.configId) {
                markConfCoolingDown(proxyInfo.configId)
                await reportVpnConfigHealth(proxyInfo, "overloaded", lastErrorReason)
              }
              rotateDueToVerification = true
            }
          }
          if (fatalStopped) break
        }
      }

      if (!completed && !cancelled && !rotateDueToVerification && !fatalStopped) {
        console.log(`[Job ${job.id}] ⏱ Hết 5 phút chưa nhập OTP -> tự động hủy phiên để giải phóng Worker.`)
        await reportJob(job.id, {
          status: "cancelled",
          step: "cancelled",
          errorMessage: "Hết thời gian 5 phút chờ nhập OTP.",
        }).catch(() => {})
        cancelled = true
      }

      await activeSession.context.close().catch(() => {})
      await activeSession.browser.close().catch(() => {})
      activeSession = null
      currentProxy?.stop()
      currentProxy = null
    }

    if (!completed && !cancelled && !fatalStopped) {
      throw new Error(`Đã thử qua ${maxAttempts} IP nhưng vẫn gặp yêu cầu xác thực/chặn: ${lastErrorReason}`)
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    console.error(`[Job ${job.id}] Lỗi:`, msg)
    await reportJob(job.id, { status: "need_admin", errorMessage: msg }).catch(() => {})
  } finally {
    if (activeSession) {
      await activeSession.context.close().catch(() => {})
      await activeSession.browser.close().catch(() => {})
    }
    currentProxy?.stop()
    currentProxy = null
  }
}

async function main() {
  const localConfs = listCanadaWireguardConfs()
  console.log(`[CapyGo Muse Worker] Khởi động (${WORKER_NAME}) -> ${BASE_URL} | Song song: ${CONCURRENCY} luồng`)
  const initialPool = await fetchAvailableVpnPool().catch(() => [])
  const adminCount = initialPool.filter((c) => c.fromAdmin).length
  console.log(`[WireProxy] Sẵn sàng: ${adminCount} config từ Admin + ${localConfs.length} file cục bộ (.conf)`)

  let cachedVpn = { country: null, ip: null, fetchedAt: 0 }
  const slotLastAlive = Array.from({ length: CONCURRENCY }, () => Date.now())
  const slotJobStartedAt = Array.from({ length: CONCURRENCY }, () => null)
  const MAX_JOB_MS = 8 * 60 * 1000 // 8-minute hard watchdog per slot
  const MAX_IDLE_STALL_MS = 2 * 60 * 1000 // 2-minute idle loop stall watchdog

  const getCachedVpn = async () => {
    if (Date.now() - cachedVpn.fetchedAt < 10 * 60 * 1000) {
      return cachedVpn
    }
    const vpn = await checkVpnLocation().catch(() => ({ country: null, ip: null }))
    cachedVpn = { ...vpn, fetchedAt: Date.now() }
    return cachedVpn
  }

  const sendHeartbeat = async () => {
    const now = Date.now()
    for (let i = 0; i < CONCURRENCY; i++) {
      if (slotJobStartedAt[i] && now - slotJobStartedAt[i] > MAX_JOB_MS) {
        console.error(`[Watchdog] Luồng #${i + 1} vượt quá 8 phút bị treo -> tự thoát để PM2 khởi động lại!`)
        stopAllWireproxies()
        process.exit(1)
      }
      if (!slotJobStartedAt[i] && now - slotLastAlive[i] > MAX_IDLE_STALL_MS) {
        console.error(`[Watchdog] Luồng #${i + 1} bị treo quá 2 phút -> tự thoát để PM2 khởi động lại!`)
        stopAllWireproxies()
        process.exit(1)
      }
    }

    const vpn = await getCachedVpn()
    await apiFetch("/api/worker/muse/heartbeat", {
      method: "POST",
      body: JSON.stringify({
        workerName: WORKER_NAME,
        vpnCountry: adminCount > 0 || localConfs.length > 0 ? "CA (WireProxy)" : vpn.country,
        vpnIp: vpn.ip,
      }),
    }).catch((err) => console.warn("[Heartbeat Error]", err.message))
  }

  await sendHeartbeat()
  setInterval(sendHeartbeat, 25000)

  const runSlot = async (slotIdx) => {
    // Stagger slot startup slightly so parallel slots don't hit /next at the exact same millisecond
    if (slotIdx > 0) await sleep(slotIdx * 800)
    while (true) {
      slotLastAlive[slotIdx] = Date.now()
      try {
        const { job, policy } = await apiFetch("/api/worker/muse/next", { method: "POST" })
        slotLastAlive[slotIdx] = Date.now()
        if (job) {
          slotJobStartedAt[slotIdx] = Date.now()
          try {
            await processJob(job, policy)
          } finally {
            slotJobStartedAt[slotIdx] = null
            slotLastAlive[slotIdx] = Date.now()
          }
        } else {
          await sleep(3000)
        }
      } catch (err) {
        console.error(`[Worker Slot #${slotIdx + 1} Error]`, err.message)
        await sleep(5000)
      }
    }
  }

  await Promise.all(Array.from({ length: CONCURRENCY }, (_, idx) => runSlot(idx)))
}

process.on("SIGINT", () => {
  stopAllWireproxies()
  process.exit(0)
})

process.on("SIGTERM", () => {
  stopAllWireproxies()
  process.exit(0)
})

main().catch((err) => {
  stopAllWireproxies()
  console.error("[Fatal Worker Error]", err)
  process.exit(1)
})
