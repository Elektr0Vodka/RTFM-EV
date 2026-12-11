#!/usr/bin/env node
// Take the documentation screenshots from a scratch RTFM-EV instance.
//
// Start a radio-less backend on a database made by scripts/demo/seed_demo_db.py
// first (see docs/images/README.md). Never point this at a real install: the
// screenshots would show real contacts, messages and positions.
//
//   node scripts/demo/take_doc_screenshots.mjs --base http://127.0.0.1:8797 \
//     --chrome "C:/Program Files/Google/Chrome/Application/chrome.exe" --out docs/images
//
// Optional: --only name1,name2 to retake some shots. Writes PNG files (map
// shots as JPEG, which keeps them small). Needs Node 22 or newer (built-in WebSocket) and Chrome or Edge.
// It starts its own headless browser with a fresh profile on a free debugging
// port and closes only that browser.

import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => {
    if (a.startsWith("--")) acc.push([a.slice(2), all[i + 1]]);
    return acc;
  }, []),
);
const BASE = args.base ?? "http://127.0.0.1:8797";
const CHROME =
  args.chrome ?? "C:/Program Files/Google/Chrome/Application/chrome.exe";
const OUT = args.out ?? "docs/images";
const PORT = Number(args.port ?? 9447);
const ONLY = args.only ? new Set(args.only.split(",")) : null;

const DESKTOP = { width: 1440, height: 900, mobile: false };
const PHONE = { width: 390, height: 844, mobile: true };

// Scroll the message list to the newest message and close the "Jump to unread" pill.
const CHAT_TO_LATEST = `(async () => {
  for (const el of document.querySelectorAll('main *, [role=main] *, div')) {
    const st = getComputedStyle(el);
    if (/(auto|scroll)/.test(st.overflowY) && el.scrollHeight > el.clientHeight + 40 && el.clientWidth > 300) {
      el.scrollTop = el.scrollHeight;
    }
  }
  await new Promise((r) => setTimeout(r, 800));
  for (const b of document.querySelectorAll('button')) {
    if (/dismiss|close/i.test(b.getAttribute('aria-label') || '') && b.closest('[class*=fixed],[class*=absolute]')) b.click();
  }
})()`;

// Click the first button whose visible text is exactly `label`.
const clickText = (label) => `(() => {
  const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === ${JSON.stringify(label)});
  if (b) b.click();
})()`;

// name, address (hash), viewport, theme, wait (ms), optional JS run after load.
const SHOTS = [
  {
    name: "chat-channel",
    hash: "#channel/{demo}",
    view: DESKTOP,
    run: CHAT_TO_LATEST,
  },
  { name: "node-map", hash: "#map", view: DESKTOP, wait: 15000, jpeg: true },
  {
    name: "mesh-health-adverts",
    hash: "#mesh-health/adverts",
    view: DESKTOP,
    run: clickText("7d"),
  },
  {
    name: "mesh-health-relay-reception",
    hash: "#mesh-health/relay-reception",
    view: DESKTOP,
    run: clickText("48h"),
  },
  { name: "packets-history", hash: "#packets/history", view: DESKTOP },
  { name: "contact-manager", hash: "#contacts", view: DESKTOP },
  { name: "fleet", hash: "#fleet", view: DESKTOP },
  { name: "meshdeck", hash: "#meshdeck", view: DESKTOP },
  { name: "settings", hash: "#settings/appearance", view: DESKTOP },
  {
    name: "chat-channel-mceu-dark",
    hash: "#channel/{demo}",
    view: DESKTOP,
    theme: "mceu-dark",
    run: CHAT_TO_LATEST,
  },
  {
    name: "phone-chat",
    hash: "#channel/{demo}",
    view: PHONE,
    run: CHAT_TO_LATEST,
  },
  { name: "phone-map", hash: "#map", view: PHONE, wait: 15000 },
  {
    name: "phone-sidebar",
    hash: "#map",
    view: PHONE,
    run: `(() => {
      const b = [...document.querySelectorAll('button')].find((x) => /menu|sidebar/i.test(x.getAttribute('aria-label') || ''));
      if (b) b.click();
    })()`,
  },
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getJson(url, tries = 40) {
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url);
      if (res.ok) return await res.json();
    } catch {
      /* not up yet */
    }
    await sleep(250);
  }
  throw new Error(`no answer from ${url}`);
}

async function main() {
  try {
    await fetch(`http://127.0.0.1:${PORT}/json/version`);
    throw new Error(`port ${PORT} is already in use; pick another with --port`);
  } catch (err) {
    if (String(err.message).startsWith("port ")) throw err;
  }
  const channels = await getJson(`${BASE}/api/channels`);
  const demo = channels.find((c) => c.name === "#demo-chat");
  if (!demo)
    throw new Error(
      "no #demo-chat channel: is this the seeded scratch instance?",
    );

  const profile = mkdtempSync(join(tmpdir(), "rtfm-shots-"));
  const chrome = spawn(
    CHROME,
    [
      "--headless=new",
      `--remote-debugging-port=${PORT}`,
      `--user-data-dir=${profile}`,
      "--use-angle=swiftshader",
      "--enable-unsafe-swiftshader",
      "--ignore-gpu-blocklist",
      "--hide-scrollbars",
      "--no-first-run",
      "about:blank",
    ],
    { stdio: "ignore" },
  );

  let ws;
  try {
    const targets = await getJson(`http://127.0.0.1:${PORT}/json`);
    const page = targets.find((t) => t.type === "page");
    ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((r, j) => {
      ws.onopen = r;
      ws.onerror = j;
    });
    let id = 0;
    const pending = new Map();
    ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && pending.has(msg.id)) {
        pending.get(msg.id)(msg);
        pending.delete(msg.id);
      }
    };
    const send = (method, params = {}) =>
      new Promise((resolve) => {
        id += 1;
        pending.set(id, resolve);
        ws.send(JSON.stringify({ id, method, params }));
      });
    const evaluate = (expression) =>
      send("Runtime.evaluate", {
        expression,
        awaitPromise: true,
        returnByValue: true,
      });

    mkdirSync(OUT, { recursive: true });
    for (const shot of SHOTS) {
      if (ONLY && !ONLY.has(shot.name)) continue;
      const v = shot.view;
      await send("Emulation.setDeviceMetricsOverride", {
        width: v.width,
        height: v.height,
        deviceScaleFactor: 1,
        mobile: v.mobile,
      });
      await send("Emulation.setTouchEmulationEnabled", { enabled: v.mobile });
      // Fresh browser state per shot: theme, no walkthrough offer.
      await send("Page.navigate", { url: `${BASE}/robots.txt` });
      await sleep(400);
      await evaluate(`localStorage.clear();
        localStorage.setItem('rtfm-buddy-tour', JSON.stringify({ status: 'existing' }));
        localStorage.setItem('remoteterm-theme', ${JSON.stringify(shot.theme ?? "original")});`);
      const hash = shot.hash.replace("{demo}", demo.key);
      await send("Page.navigate", { url: `${BASE}/${hash}` });
      await sleep(shot.wait ?? 5000);
      if (shot.run) {
        await evaluate(shot.run);
        await sleep(1000);
      }
      // A scratch backend has no radio, so a "Reconnection failed" toast can
      // pop up at any moment; it is not part of what a page shows.
      await evaluate(`(() => {
        const s = document.createElement('style');
        s.textContent = '[data-sonner-toaster] { display: none !important; }';
        document.head.appendChild(s);
      })()`);
      await sleep(200);
      // Map tiles compress badly as PNG; those shots are saved as JPEG.
      const shotRes = await send("Page.captureScreenshot", {
        format: shot.jpeg ? "jpeg" : "png",
        quality: shot.jpeg ? 82 : undefined,
      });
      const file = `${shot.name}.${shot.jpeg ? "jpg" : "png"}`;
      writeFileSync(join(OUT, file), Buffer.from(shotRes.result.data, "base64"));
      console.log(file);
    }
  } finally {
    ws?.close();
    chrome.kill();
    await sleep(500);
    rmSync(profile, {
      recursive: true,
      force: true,
      maxRetries: 10,
      retryDelay: 500,
    });
  }
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
