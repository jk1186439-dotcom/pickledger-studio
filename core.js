"use strict";
/* PickLedger core — pure logic, no DOM. Works in browser + Node. */
const PickCore = (() => {
  const STATUSES = ["undecided", "pick", "like", "reject"];
  const STATUS_LABEL = { undecided: "未定", pick: "精修", like: "备选", reject: "舍弃" };
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const num = (v, d = 0) => { const n = Number(v); return Number.isFinite(n) ? n : d; };
  const money = v => Math.round(num(v) * 100) / 100;

  function cleanName(raw) {
    let s = String(raw || "").trim().replace(/^["'“”]+|["'“”]+$/g, "").trim();
    s = s.split(/[\\/]/).pop() || "";
    return s.slice(0, 160);
  }
  function sceneOf(name) {
    const base = name.replace(/\.[^.]+$/, "");
    const m = base.match(/^(.+?)[_\- ]\d{2,}$/);
    if (m) return m[1].replace(/[_\- ](IMG|DSC|DSCF|P|GOPR|DJI|MVI|VID|PHOTO)$/i, "").slice(0, 40) || "未分组";
    const parts = base.split(/[_\- ]+/).filter(Boolean);
    return (parts.length > 1 ? parts.slice(0, -1).join("-") : "未分组").slice(0, 40);
  }
  function seqOf(name) {
    const m = name.replace(/\.[^.]+$/, "").match(/(\d{2,})$/);
    return m ? parseInt(m[1], 10) : null;
  }
  /* Parse pasted filename list: one per line, or comma/space separated, paths ok. */
  function parseNames(text, existing = []) {
    const seen = new Set(existing.map(p => p.name.toLowerCase()));
    const out = []; let dup = 0, blank = 0;
    const tokens = String(text || "").split(/[\n\r\t,;，；]+/).map(t => t.trim()).filter(Boolean);
    // a single line with spaces and multiple extensions -> split on whitespace too
    const flat = [];
    for (const t of tokens) {
      if (/\s/.test(t) && (t.match(/\.(jpe?g|png|webp|heic|tiff?|cr2|cr3|nef|arw|dng|raf|orf)\b/gi) || []).length > 1) flat.push(...t.split(/\s+/));
      else flat.push(t);
    }
    for (const t of flat) {
      const name = cleanName(t);
      if (!name || !/[.]/.test(name) && name.length < 2) { blank++; continue; }
      const key = name.toLowerCase();
      if (seen.has(key)) { dup++; continue; }
      seen.add(key);
      out.push({ id: "p" + Math.abs(hash(key + out.length)).toString(36) + out.length, name, scene: sceneOf(name), status: "undecided", star: 0, note: "", cover: false });
      if (out.length >= 2000) break;
    }
    return { added: out, dup, blank };
  }
  function hash(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  function fingerprint(meta, photos) {
    const picks = photos.filter(p => p.status === "pick").map(p => p.name.toLowerCase()).sort();
    const s = [meta.title || "", meta.included, meta.extraPrice, picks.join("|")].join("::");
    const h1 = hash(s), h2 = hash(s + "#2");
    const code = (h1.toString(36).toUpperCase().padStart(7, "0").slice(-7));
    const check = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"[h2 % 32];
    return code.slice(0, 4) + "-" + code.slice(4) + check;
  }
  /* Similar burst: same scene prefix, sequence numbers close together (>=3 in a run). */
  function burstGroups(photos) {
    const byScene = {};
    for (const p of photos) { const q = seqOf(p.name); if (q !== null) (byScene[p.scene] = byScene[p.scene] || []).push({ p, q }); }
    const groups = [];
    for (const scene of Object.keys(byScene)) {
      const arr = byScene[scene].sort((a, b) => a.q - b.q);
      let run = [arr[0]];
      for (let i = 1; i <= arr.length; i++) {
        if (i < arr.length && arr[i].q - arr[i - 1].q <= 2) run.push(arr[i]);
        else { if (run.length >= 3) groups.push({ scene, names: run.map(r => r.p.name), picks: run.filter(r => r.p.status === "pick").length }); run = i < arr.length ? [arr[i]] : []; }
      }
    }
    return groups;
  }
  function extraCost(meta, extra) {
    const price = Math.max(0, num(meta.extraPrice));
    const tierAt = Math.max(0, Math.floor(num(meta.tierAt)));
    const tierPrice = meta.tierPrice === "" || meta.tierPrice == null ? price : Math.max(0, num(meta.tierPrice));
    if (extra <= 0) return 0;
    if (!tierAt || extra <= tierAt) return money(extra * price);
    return money(tierAt * price + (extra - tierAt) * tierPrice);
  }
  function summarize(meta, photos) {
    const c = { total: photos.length, undecided: 0, pick: 0, like: 0, reject: 0, cover: 0, noted: 0 };
    const scenes = {};
    for (const p of photos) {
      c[p.status] = (c[p.status] || 0) + 1;
      if (p.cover && p.status === "pick") c.cover++;
      if (p.note) c.noted++;
      const s = scenes[p.scene] = scenes[p.scene] || { scene: p.scene, total: 0, pick: 0, undecided: 0 };
      s.total++; if (p.status === "pick") s.pick++; if (p.status === "undecided") s.undecided++;
    }
    const included = Math.max(0, Math.floor(num(meta.included)));
    const extra = Math.max(0, c.pick - included);
    const decided = c.total - c.undecided;
    return {
      ...c, included, extra, cost: extraCost(meta, extra),
      remaining: Math.max(0, included - c.pick),
      decided, progress: c.total ? Math.round(decided / c.total * 100) : 0,
      scenes: Object.values(scenes).sort((a, b) => a.scene.localeCompare(b.scene, "zh")),
      emptyScenes: Object.values(scenes).filter(s => s.pick === 0 && s.total >= 3).map(s => s.scene),
      bursts: burstGroups(photos),
    };
  }
  function confirmCheck(meta, photos, opts = {}) {
    const s = summarize(meta, photos);
    const blockers = [], warnings = [];
    if (!s.total) blockers.push("还没有照片清单，先粘贴文件名或载入示例");
    if (s.total && !s.pick) blockers.push("还没有选出任何精修片");
    if (s.undecided > 0) blockers.push(`还有 ${s.undecided} 张未定，逐张定完才能确认（防漏选）`);
    if (s.extra > 0 && !opts.ackExtra) blockers.push(`超出套餐 ${s.extra} 张、加片费 ¥${s.cost}，需勾选已确认加片费`);
    if (s.emptyScenes.length) warnings.push(`这些场景一张精修都没选：${s.emptyScenes.join("、")}（确认不是漏看）`);
    const multiBurst = s.bursts.filter(b => b.picks >= 3);
    if (multiBurst.length) warnings.push(`连拍组里选了 3 张以上：${multiBurst.map(b => b.scene + "（" + b.picks + "张）").join("、")}，可考虑只留最佳一张省额度`);
    if (s.pick && !s.cover) warnings.push("还没标封面/主图（可选）");
    if (s.cover > 1) warnings.push(`标了 ${s.cover} 张封面，通常只留 1 张主图`);
    return { ok: blockers.length === 0, blockers, warnings, summary: s };
  }
  const csvCell = v => { let s = String(v ?? ""); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };
  function toCSV(meta, photos) {
    const rows = [["文件名", "场景", "状态", "星级", "封面", "修图备注"]];
    for (const p of photos) rows.push([p.name, p.scene, STATUS_LABEL[p.status], p.star || "", p.cover ? "是" : "", p.note || ""]);
    return "\uFEFF" + rows.map(r => r.map(csvCell).join(",")).join("\r\n");
  }
  function lightroomList(photos) {
    return photos.filter(p => p.status === "pick").map(p => p.name.replace(/\.[^.]+$/, "")).join(" ");
  }
  function retouchOrder(meta, photos, fp) {
    const s = summarize(meta, photos);
    const picks = photos.filter(p => p.status === "pick");
    const lines = [`修图工单 · ${meta.title || "未命名拍摄"}`, `精修 ${s.pick} 张（套餐内 ${s.included}，加片 ${s.extra} 张 ¥${s.cost}）` + (fp ? ` · 确认码 ${fp}` : "")];
    let cur = null;
    for (const p of [...picks].sort((a, b) => a.scene.localeCompare(b.scene, "zh") || a.name.localeCompare(b.name))) {
      if (p.scene !== cur) { cur = p.scene; lines.push(`\n【${cur}】`); }
      lines.push(`- ${p.name}${p.cover ? " ★封面" : ""}${p.note ? "：" + p.note : ""}`);
    }
    const likes = photos.filter(p => p.status === "like");
    if (likes.length) lines.push(`\n备选（不修，留档）：${likes.map(p => p.name).join("、")}`);
    return lines.join("\n");
  }
  function clientMessage(meta, photos, fp) {
    const s = summarize(meta, photos);
    return `选片确认 · ${meta.title || "本次拍摄"}\n精修 ${s.pick} 张（套餐含 ${s.included} 张${s.extra ? `，加片 ${s.extra} 张 ¥${s.cost}` : "，未超套餐"}），备选 ${s.like} 张，舍弃 ${s.reject} 张。\n确认码 ${fp || fingerprint(meta, photos)}（改动任何一张，确认码都会变）。\n精修清单：${photos.filter(p => p.status === "pick").map(p => p.name).join("、")}`;
  }
  function sanitizeState(raw) {
    const meta = { title: "", client: "", shootDate: "", deadline: "", included: 30, extraPrice: 50, tierAt: 10, tierPrice: 35, ackExtra: false, locked: false, fp: "" };
    const photos = [];
    if (!raw || typeof raw !== "object") return { meta, photos };
    if (raw.meta && typeof raw.meta === "object") for (const k of Object.keys(meta)) if (k in raw.meta) meta[k] = typeof meta[k] === "number" ? num(raw.meta[k], meta[k]) : typeof meta[k] === "boolean" ? !!raw.meta[k] : String(raw.meta[k] ?? "").slice(0, 80);
    if (Array.isArray(raw.photos)) {
      const seen = new Set();
      for (const p of raw.photos.slice(0, 2000)) {
        if (!p || typeof p.name !== "string") continue;
        const name = cleanName(p.name); if (!name || seen.has(name.toLowerCase())) continue;
        seen.add(name.toLowerCase());
        photos.push({ id: String(p.id || name).slice(0, 40), name, scene: String(p.scene || sceneOf(name)).slice(0, 40), status: STATUSES.includes(p.status) ? p.status : "undecided", star: clamp(Math.floor(num(p.star)), 0, 5), note: String(p.note || "").slice(0, 200), cover: !!p.cover });
      }
    }
    return { meta, photos };
  }
  function sample() {
    const scenes = [["迎亲", 8], ["仪式", 10], ["敬酒", 6], ["合影", 6], ["外景", 6]];
    const photos = []; let n = 1000;
    for (const [scene, count] of scenes) for (let i = 0; i < count; i++) {
      n += [1, 1, 2, 5, 1, 3][i % 6];
      const name = `${scene}_IMG_${n}.JPG`;
      photos.push({ id: "s" + photos.length, name, scene, status: "undecided", star: 0, note: "", cover: false });
    }
    // pre-decide some so first screen shows value (fictional demo)
    photos.forEach((p, i) => { if (i % 5 === 0) { p.status = "pick"; p.star = 5; } else if (i % 5 === 2) p.status = "like"; else if (i % 5 === 4) p.status = "reject"; });
    photos[0].cover = true; photos[0].note = "封面主图，皮肤自然一点";
    photos[5].note = "背景路人修掉";
    return { meta: { title: "虚构示例 · 阿哲与小满婚礼", client: "示例客户", shootDate: "", deadline: "", included: 12, extraPrice: 50, tierAt: 10, tierPrice: 35, ackExtra: false, locked: false, fp: "" }, photos };
  }
  return { STATUSES, STATUS_LABEL, parseNames, sceneOf, seqOf, burstGroups, extraCost, summarize, confirmCheck, fingerprint, toCSV, lightroomList, retouchOrder, clientMessage, sanitizeState, sample, cleanName };
})();
if (typeof module !== "undefined" && module.exports) module.exports = PickCore;
