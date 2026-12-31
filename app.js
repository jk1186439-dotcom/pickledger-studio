"use strict";
const $ = id => document.getElementById(id);
const KEY = "pickledger-v1";
let state = load();
let filter = "all", query = "", shown = 120;
const thumbs = new Map(); // name(lower) -> objectURL, session only
function load() {
  try { const raw = localStorage.getItem(KEY); if (raw) return PickCore.sanitizeState(JSON.parse(raw)); } catch (e) {}
  return PickCore.sample();
}
function save() { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { toast("本机存储已满，请先导出 JSON 备份"); } }
let toastT;
function toast(msg) { const t = $("toast"); t.textContent = msg; t.classList.add("show"); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove("show"), 2600); }
function esc(s) { return String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }

function syncMetaInputs() {
  const m = state.meta;
  $("mTitle").value = m.title; $("mClient").value = m.client; $("mShoot").value = m.shootDate; $("mDeadline").value = m.deadline;
  $("mIncluded").value = m.included; $("mExtra").value = m.extraPrice; $("mTierAt").value = m.tierAt; $("mTierPrice").value = m.tierPrice;
  $("ackExtra").checked = !!m.ackExtra;
}
function readMeta() {
  const m = state.meta;
  m.title = $("mTitle").value.trim(); m.client = $("mClient").value.trim();
  m.shootDate = $("mShoot").value; m.deadline = $("mDeadline").value;
  m.included = Math.max(0, Math.floor(Number($("mIncluded").value) || 0));
  m.extraPrice = Math.max(0, Number($("mExtra").value) || 0);
  m.tierAt = Math.max(0, Math.floor(Number($("mTierAt").value) || 0));
  m.tierPrice = Math.max(0, Number($("mTierPrice").value) || 0);
  m.ackExtra = $("ackExtra").checked;
}
function render() {
  readMeta();
  const s = PickCore.summarize(state.meta, state.photos);
  const locked = state.meta.locked;
  $("stats").innerHTML = [
    ["清单总数", s.total, ""], ["已定进度", s.progress + "%", ""], ["精修已选", s.pick, "hot"],
    ["套餐额度", s.included, ""], [s.extra ? "加片张数" : "剩余免费额度", s.extra || s.remaining, s.extra ? "hot" : ""],
    ["加片费 ¥", s.cost, s.cost ? "hot" : ""], ["备选", s.like, ""], ["未定", s.undecided, s.undecided ? "hot" : ""],
  ].map(([k, v, c]) => `<div class="stat ${c}"><b>${esc(v)}</b><span>${k}</span></div>`).join("");
  $("barFill").style.width = s.progress + "%";
  let verdict;
  if (!s.total) verdict = "先粘贴文件名清单，或载入虚构示例看看流程。";
  else if (locked) verdict = `已锁定确认：精修 ${s.pick} 张，加片费 ¥${s.cost}，确认码 ${state.meta.fp}。`;
  else if (s.undecided) verdict = `还有 ${s.undecided} 张未定。逐张点「精修 / 备选 / 舍弃」，定完才能确认，防漏选。`;
  else if (s.extra) verdict = `全部定完：精修 ${s.pick} 张，超套餐 ${s.extra} 张，加片费 ¥${s.cost}。确认前请与客户对清这笔账。`;
  else verdict = `全部定完：精修 ${s.pick} 张，未超套餐（还剩 ${s.remaining} 张免费额度）。可以确认锁定。`;
  if (state.meta.deadline && !locked) {
    const days = Math.ceil((new Date(state.meta.deadline + "T23:59:59") - Date.now()) / 864e5);
    verdict += days >= 0 ? ` 距选片截止还有 ${days} 天。` : ` 已过选片截止 ${-days} 天。`;
  }
  $("verdict").textContent = verdict;
  $("sceneChips").innerHTML = s.scenes.map(x => `<span class="scenechip">${esc(x.scene)} <b>${x.pick}</b>/${x.total} 精修${x.undecided ? ` · 未定${x.undecided}` : ""}</span>`).join("");
  // list
  const q = query.trim().toLowerCase();
  const list = state.photos.filter(p => (filter === "all" || p.status === filter) && (!q || (p.name + p.scene + p.note).toLowerCase().includes(q)));
  $("listHint").textContent = s.total ? `当前显示 ${Math.min(shown, list.length)} / ${list.length} 张（共 ${s.total} 张）。连拍相邻编号会被识别，确认时提醒别把额度花在几乎一样的照片上。` : "清单为空。";
  $("grid").innerHTML = list.slice(0, shown).map(p => {
    const url = thumbs.get(p.name.toLowerCase());
    return `<article class="photo" data-id="${esc(p.id)}">
      <div class="thumb">${url ? `<img src="${url}" alt="${esc(p.name)} 缩略图" loading="lazy">` : `<span>${esc(p.scene)}<br>未挂缩略图<br>对照网盘预览选</span>`}</div>
      <div class="pbody">
        <div><div class="pname">${esc(p.name)}</div><div class="pscene">${esc(p.scene)}${p.cover ? " · ★封面" : ""}</div></div>
        <div class="seg" role="group" aria-label="${esc(p.name)} 状态">
          ${PickCore.STATUSES.map(st => `<button data-s="${st}" class="${p.status === st ? "on" : ""}" ${locked ? "disabled" : ""}>${PickCore.STATUS_LABEL[st]}</button>`).join("")}
        </div>
        <div class="row" style="margin:0;justify-content:space-between">
          <div class="stars" role="group" aria-label="星级">${[1, 2, 3, 4, 5].map(n => `<button data-star="${n}" class="${p.star >= n ? "on" : ""}" ${locked ? "disabled" : ""} aria-label="${n}星">★</button>`).join("")}</div>
          <button class="coverbtn ${p.cover ? "on" : ""}" data-cover="1" ${locked ? "disabled" : ""}>封面</button>
        </div>
        <input class="note" data-note="1" maxlength="200" placeholder="修图备注：如背景路人修掉" value="${esc(p.note)}" ${locked ? "disabled" : ""} aria-label="${esc(p.name)} 修图备注">
      </div></article>`;
  }).join("");
  $("btnMore").hidden = list.length <= shown;
  // confirm check
  const chk = PickCore.confirmCheck(state.meta, state.photos, { ackExtra: state.meta.ackExtra });
  $("checkBox").innerHTML = locked
    ? `<div class="good">已锁定。任何改动需先解锁，重新确认会生成新确认码。</div>`
    : (chk.blockers.map(b => `<div class="block">✕ ${esc(b)}</div>`).join("") +
       chk.warnings.map(w => `<div class="warn">! ${esc(w)}</div>`).join("") +
       (chk.ok && !chk.warnings.length ? `<div class="good">✓ 可以确认锁定</div>` : ""));
  $("btnConfirm").disabled = locked || !chk.ok;
  $("btnUnlock").hidden = !locked;
  $("fpBox").textContent = locked && state.meta.fp ? "确认码 " + state.meta.fp : "";
  save();
}
function guardLocked() { if (state.meta.locked) { toast("已锁定，先解锁再修改"); return true; } return false; }

["mTitle", "mClient", "mShoot", "mDeadline", "mIncluded", "mExtra", "mTierAt", "mTierPrice", "ackExtra"].forEach(id => {
  $(id).addEventListener("input", () => { if (guardLocked()) { syncMetaInputs(); return; } render(); });
});
$("btnSample").onclick = () => { if (guardLocked()) return; state = PickCore.sample(); shown = 120; syncMetaInputs(); render(); toast("已载入虚构示例（36 张）"); };
$("btnReset").onclick = () => { if (!confirm("清空当前清单重新开始？建议先导出 JSON 备份。")) return; state = PickCore.sanitizeState(null); thumbs.clear(); syncMetaInputs(); render(); toast("已清空"); };
$("btnPaste").onclick = () => {
  if (guardLocked()) return;
  const r = PickCore.parseNames($("paste").value, state.photos);
  if (!r.added.length) { toast(r.dup ? `没有新增：${r.dup} 张与清单重复` : "没识别到文件名，每行一个试试"); return; }
  state.photos.push(...r.added); $("paste").value = ""; render();
  toast(`已导入 ${r.added.length} 张${r.dup ? `，跳过重复 ${r.dup} 张` : ""}`);
};
$("fileThumbs").addEventListener("change", e => {
  let matched = 0;
  for (const f of e.target.files) {
    const key = f.name.toLowerCase();
    if (thumbs.has(key)) URL.revokeObjectURL(thumbs.get(key));
    thumbs.set(key, URL.createObjectURL(f));
    if (state.photos.some(p => p.name.toLowerCase() === key)) matched++;
  }
  $("thumbHint").textContent = `已挂 ${e.target.files.length} 张缩略图，其中 ${matched} 张与清单同名。只在本页显示，刷新消失。`;
  render();
});
$("filters").addEventListener("click", e => {
  const b = e.target.closest("[data-f]"); if (!b) return;
  filter = b.dataset.f; shown = 120;
  document.querySelectorAll("#filters .chip").forEach(c => c.classList.toggle("on", c === b));
  render();
});
$("search").addEventListener("input", e => { query = e.target.value; shown = 120; render(); });
$("btnMore").onclick = () => { shown += 240; render(); };
$("grid").addEventListener("click", e => {
  const card = e.target.closest(".photo"); if (!card || guardLocked()) return;
  const p = state.photos.find(x => x.id === card.dataset.id); if (!p) return;
  const sb = e.target.closest("[data-s]"), star = e.target.closest("[data-star]"), cover = e.target.closest("[data-cover]");
  if (sb) p.status = sb.dataset.s;
  else if (star) p.star = p.star === Number(star.dataset.star) ? 0 : Number(star.dataset.star);
  else if (cover) { p.cover = !p.cover; if (p.cover && p.status !== "pick") p.status = "pick"; }
  else return;
  render();
});
$("grid").addEventListener("change", e => {
  const card = e.target.closest(".photo"); if (!card || !e.target.matches("[data-note]")) return;
  const p = state.photos.find(x => x.id === card.dataset.id); if (p) { p.note = e.target.value.trim(); render(); }
});
$("btnConfirm").onclick = () => {
  readMeta();
  const chk = PickCore.confirmCheck(state.meta, state.photos, { ackExtra: state.meta.ackExtra });
  if (!chk.ok) { toast(chk.blockers[0]); render(); return; }
  state.meta.fp = PickCore.fingerprint(state.meta, state.photos);
  state.meta.locked = true; render();
  toast("已锁定，确认码 " + state.meta.fp);
};
$("btnUnlock").onclick = () => { if (!confirm("解锁后可修改，重新确认将生成新确认码。继续？")) return; state.meta.locked = false; state.meta.fp = ""; render(); };
async function copyText(text, label) {
  try { await navigator.clipboard.writeText(text); toast(label + "已复制"); }
  catch (e) { const ta = document.createElement("textarea"); ta.value = text; document.body.appendChild(ta); ta.select(); document.execCommand("copy"); ta.remove(); toast(label + "已复制"); }
}
document.querySelectorAll("[data-copy]").forEach(b => b.onclick = () => {
  readMeta();
  const fp = state.meta.locked ? state.meta.fp : PickCore.fingerprint(state.meta, state.photos);
  if (b.dataset.copy === "lr") { const t = PickCore.lightroomList(state.photos); t ? copyText(t, "Lightroom 清单") : toast("还没有精修片"); }
  if (b.dataset.copy === "order") copyText(PickCore.retouchOrder(state.meta, state.photos, fp), "修图工单");
  if (b.dataset.copy === "msg") copyText(PickCore.clientMessage(state.meta, state.photos, fp), "客户确认话术");
});
function download(name, content, type) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([content], { type })); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
$("btnCSV").onclick = () => { readMeta(); download("pickledger.csv", PickCore.toCSV(state.meta, state.photos), "text/csv;charset=utf-8"); toast("CSV 已下载"); };
$("btnJSON").onclick = () => { readMeta(); download("pickledger-backup.json", JSON.stringify(state, null, 2), "application/json"); toast("JSON 备份已下载"); };
$("fileJSON").addEventListener("change", async e => {
  const f = e.target.files[0]; if (!f) return;
  try { state = PickCore.sanitizeState(JSON.parse(await f.text())); syncMetaInputs(); render(); toast("已导入备份"); }
  catch (err) { toast("导入失败：不是有效的备份文件"); }
  e.target.value = "";
});
$("btnPrint").onclick = () => window.print();
syncMetaInputs(); render();
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
