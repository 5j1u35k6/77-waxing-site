// 預約時填寫的除毛／做臉個人詳細資料（店家 2027-01-01）。
// 答案一行一題寫進預約備註：「[除毛] 題目：答案」「[做臉] 題目：答案」，不用更新 Firestore rules。
// 後台視窗（本檔）與 LINE 通知（apps-script/LineNotify.gs 的 lineIntakeText_）都從備註讀同一份。

const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export const INTAKE_TAGS = { wax: "除毛", face: "做臉" };
const HAVE = ["沒有", "有"];
const experienced = (name) => (answers) => answers[name] === "有";

// when：要不要問；detail：選了其中一個答案後再補充的文字（detailRequired 時必填）。
const QUESTIONS = {
  wax: [
    { name: "waxExperience", label: "過往有除過毛的經驗嗎", options: HAVE },
    { name: "waxMethod", label: "是用哪一種除毛方式呢", placeholder: "例：熱蠟、刮毛刀、除毛膏、雷射", when: experienced("waxExperience") },
    { name: "waxLast", label: "距離上一次除毛的時間", placeholder: "例：約 4 週前", when: experienced("waxExperience") },
    { name: "waxShaved", label: "一個月內有刮過毛嗎", options: HAVE },
    { name: "waxDiscomfort", label: "過往除毛有發生過不適嗎", options: HAVE, detailFor: ["有"], detailRequired: true, detailPlaceholder: "例：紅腫、毛囊炎", when: experienced("waxExperience") },
    { name: "waxPregnant", label: "孕期有除過毛嗎（次數及日期）", options: HAVE, detailFor: ["有"], detailRequired: true, detailPlaceholder: "例：2 次，最近 12/20", when: (_answers, context) => context.pregnancy === "yes" },
    { name: "waxMask", label: "有需要加購亮白軟膜嗎（私密/腋下）", when: (_answers, context) => Boolean(context.mask),
      // 第一步的加購已經選了軟膜，就只問部位。
      options: (context) => [...(context.mask?.chosen ? [] : ["不需要"]), "私密", "腋下", "私密＋腋下"],
      // 每個部位各算一份（店家 2027-01-01）：兩個部位女生 $299 × 2、男生 $399 × 2。
      suffix: (answer, context) => answer === "不需要" ? "" : `（+${maskPrice(answer, context.mask.price)}）` },
  ],
  face: [
    { name: "faceExperience", label: "過往有做臉經驗嗎", options: HAVE },
    { name: "faceDiscomfort", label: "過往做臉後有不適嗎", options: HAVE, detailFor: ["有"], detailRequired: true, detailPlaceholder: "例：泛紅、冒痘", when: experienced("faceExperience") },
    { name: "faceLast", label: "上一次做臉的時間", placeholder: "例：約 2 個月前", when: experienced("faceExperience") },
    { name: "faceClinic", label: "近半年有微整/醫美嗎（部位）", options: HAVE, detailFor: ["有"], detailRequired: true, detailPlaceholder: "例：11 月雷射，兩頰" },
    { name: "faceCondition", label: "有過敏/曬傷/傷口/服藥/懷孕嗎", multi: ["過敏", "曬傷", "傷口", "服藥"], none: "都沒有", detailPlaceholder: "補充說明（選填）" },
    { name: "faceGoal", label: "最渴望調理的地方", placeholder: "例：粉刺、毛孔、乾燥" },
  ],
};
function maskPrice(answer, price) {
  if (answer !== "私密＋腋下") return price;
  const amount = Number(price.replace(/[$,\s]/g, ""));
  return `${price} × 2${amount ? `，共 $${(amount * 2).toLocaleString("en-US")}` : ""}`;
}
const MAX_TEXT = 40;
const optionsOf = (question, context) => typeof question.options === "function" ? question.options(context) : question.options;
const cleanText = (value) => String(value ?? "").replace(/\s+/g, " ").trim().slice(0, MAX_TEXT);

// 依選的項目決定要填哪幾份，跟施作前注意事項用同一套分類（service-care-content.js）。
export function intakeKinds(picks) {
  const ids = picks.flatMap(({ category, item }) => globalThis.WaxingServiceCare.resolve(category, item, category?.groups?.find((group) => group.items?.includes(item)) || {}));
  return [["wax", "wax"], ["face", "face"]].filter(([, guide]) => ids.includes(guide)).map(([kind]) => kind);
}

// 亮白軟膜的價格以後台加購項目為準；後台沒有這個項目時用店家給的 $299／男士 $399。
export function maskOffer(category, items, chosen) {
  const item = items.find((entry) => /軟膜/.test(String(entry.name || "")));
  const male = category?.key === "men" || /男/.test(String(category?.name || ""));
  return { male, chosen: Boolean(chosen), price: String(item?.priceLabel || "").trim() || (male ? "$399" : "$299") };
}

export const activeQuestions = (kind, answers, context) => QUESTIONS[kind].filter((question) => !question.when || question.when(answers, context));

// 還沒填完的第一題；都填好了回傳 null。
export function missingQuestion(kinds, answers, context) {
  for (const kind of kinds) for (const question of activeQuestions(kind, answers, context)) {
    const answer = answers[question.name];
    const empty = question.multi ? !(answer || []).length : !cleanText(answer) || (question.options && !optionsOf(question, context).includes(answer));
    if (empty) return { question, field: question.name };
    if (question.detailRequired && question.detailFor.includes(answer) && !cleanText(answers[`${question.name}Detail`])) return { question, field: `${question.name}Detail` };
  }
  return null;
}

function answerText(question, answers, context) {
  const detail = cleanText(answers[`${question.name}Detail`]);
  if (question.multi) {
    const chosen = question.multi.filter((option) => (answers[question.name] || []).includes(option));
    // 懷孕已經在「女生施作前確認」回答過，直接帶入，不再問一次。
    if (context.pregnancy === "yes") chosen.push("懷孕");
    if (context.pregnancy === "unsure") chosen.push("不確定是否懷孕");
    return `${chosen.join("、") || question.none}${detail ? `（${detail}）` : ""}`;
  }
  const answer = cleanText(answers[question.name]);
  if (question.detailFor?.includes(answer) && detail) return `${answer}（${detail}）`;
  return `${answer}${question.suffix?.(answer, context) || ""}`;
}

export const intakeEntries = (kinds, answers, context) => kinds.flatMap((kind) => activeQuestions(kind, answers, context).map((question) => ({ kind, label: question.label, value: answerText(question, answers, context) })));
export const intakeNote = (entries) => entries.map(({ kind, label, value }) => `[${INTAKE_TAGS[kind]}] ${label}：${value}`).join("\n");

// 備註 → { wax: [{label, value}], face: [...] }
export function readIntake(note) {
  const result = { wax: [], face: [] };
  for (const line of String(note || "").split("\n")) {
    const match = line.match(/^\[(除毛|做臉)\]\s*([^：]+)：(.*)$/);
    if (match) result[match[1] === INTAKE_TAGS.wax ? "wax" : "face"].push({ label: match[2].trim(), value: match[3].trim() });
  }
  return result;
}

// 備註上限 1000 字：太長時只截短顧客自己打的文字，系統帶入的行（性別、加購、手機資訊）與必要資料一定保留。
export function fitBookingNote(text, required, limit = 1000) {
  const lines = String(text || "").split("\n");
  let over = String(text || "").length + (required ? required.length + 1 : 0) - limit;
  for (let index = lines.length - 1; index >= 0 && over > 0; index -= 1) {
    if (/^\[(性別|加購項目|手機國際資訊)\]/.test(lines[index])) continue;
    const cut = Math.min(over, lines[index].length);
    lines[index] = lines[index].slice(0, lines[index].length - cut);
    over -= cut;
  }
  return [lines.join("\n"), required].filter(Boolean).join("\n").slice(-limit) || null;
}

// ---- 預約表單 ----

function questionMarkup(question) {
  const attrs = `data-intake-question="${question.name}"`;
  const detail = question.detailPlaceholder ? `<input name="${question.name}Detail" maxlength="${MAX_TEXT}" autocomplete="off" aria-label="${esc(question.label)}：補充說明" placeholder="${esc(question.detailPlaceholder)}" data-intake-detail ${question.multi ? "" : "hidden"}>` : "";
  if (question.multi) return `<fieldset class="booking-intake-question" ${attrs}><legend>${esc(question.label.replace("/懷孕", ""))}</legend><div class="booking-intake-checks">${[question.none, ...question.multi].map((option) => `<label><input type="checkbox" name="${question.name}" value="${esc(option)}"><span>${esc(option)}</span></label>`).join("")}</div>${detail}</fieldset>`;
  const control = question.options ? `<select name="${question.name}"><option value="">請選擇</option></select>` : `<input name="${question.name}" maxlength="${MAX_TEXT}" autocomplete="off" placeholder="${esc(question.placeholder)}">`;
  return `<div class="booking-intake-question" ${attrs}><label>${esc(question.label)}${control}</label>${detail}${question.name === "waxMask" ? `<small class="booking-health-hint" data-mask-note></small>` : ""}</div>`;
}

export function intakeMarkup() {
  return `<section class="booking-health-panel" data-intake="wax" hidden><div class="booking-addon-head"><h3>除毛的詳細資料</h3><p>只有你和 77 看得到，施作時參考。</p></div><div class="booking-health-fields">${QUESTIONS.wax.map(questionMarkup).join("")}</div></section>
    <section class="booking-health-panel" data-intake="face" hidden><div class="booking-addon-head"><h3>做臉的詳細資料</h3><p>只有你和 77 看得到，施作時參考。</p></div><p class="booking-intake-course">想選擇的臉部課程：<b data-face-course></b></p><div class="booking-health-fields">${QUESTIONS.face.map(questionMarkup).join("")}</div><p class="booking-health-hint">💡 預約臉部課程請記得素顏唷</p></section>`;
}

// getContext() 回傳 { kinds, pregnancy, mask, faceCourse }。
export function bindIntake(root, getContext) {
  const control = (name) => root.querySelector(`[data-intake] [name="${name}"]`);
  const questions = Object.values(QUESTIONS).flat();
  const readAnswers = () => Object.fromEntries(questions.flatMap((question) => [
    [question.name, question.multi ? [...root.querySelectorAll(`[name="${question.name}"]:checked`)].map((input) => input.value) : control(question.name).value],
    ...(question.detailPlaceholder ? [[`${question.name}Detail`, control(`${question.name}Detail`).value]] : []),
  ]));
  const sync = () => {
    const context = getContext();
    for (const question of questions.filter((entry) => entry.options)) {
      const select = control(question.name), options = optionsOf(question, context), value = select.value;
      if ([...select.options].slice(1).map((option) => option.value).join() === options.join()) continue;
      select.innerHTML = `<option value="">請選擇</option>${options.map((option) => `<option value="${esc(option)}">${esc(option)}</option>`).join("")}`;
      select.value = options.includes(value) ? value : "";
    }
    const answers = readAnswers();
    for (const kind of Object.keys(QUESTIONS)) {
      root.querySelector(`[data-intake="${kind}"]`).hidden = !context.kinds.includes(kind);
      const active = activeQuestions(kind, answers, context);
      for (const question of QUESTIONS[kind]) {
        root.querySelector(`[data-intake-question="${question.name}"]`).hidden = !active.includes(question);
        if (question.detailFor) control(`${question.name}Detail`).hidden = !question.detailFor.includes(answers[question.name]);
      }
    }
    root.querySelector("[data-face-course]").textContent = context.faceCourse || "";
    root.querySelector("[data-mask-note]").innerHTML = context.mask ? `${context.mask.chosen ? "你已在加購選了亮白軟膜，請選擇部位。<br>" : ""}💡 軟膜有助減緩熱蠟後的不適感<br>🈴 適合皮膚敏感｜孕婦｜乾燥的客人<br>✅ 有助修護、亮白<br>🔆 建議首次除毛的客人加購唷（每個部位 +${esc(context.mask.price)}${context.mask.male ? "，男士面積比較大" : ""}）` : "";
  };
  root.querySelectorAll("[data-intake]").forEach((panel) => panel.addEventListener("change", (event) => {
    // 「都沒有」和其他選項互斥。
    const question = questions.find((entry) => entry.multi && entry.name === event.target.name);
    if (question && event.target.checked) root.querySelectorAll(`[name="${question.name}"]`).forEach((input) => {
      if (input !== event.target && (event.target.value === question.none || input.value === question.none)) input.checked = false;
    });
    sync();
  }));
  return {
    sync,
    entries: () => { const context = getContext(); return intakeEntries(context.kinds, readAnswers(), context); },
    missing: () => {
      const context = getContext(), found = missingQuestion(context.kinds, readAnswers(), context);
      return found && { label: found.question.label, control: control(found.field) };
    },
  };
}

// ---- 後台顧客視窗 ----

// rows 依優先順序排列；除毛與做臉各取第一筆有填的預約。pregnancyOf 回傳那筆預約的懷孕狀況文字。
export function intakeDetailsMarkup(rows, pregnancyOf = () => "") {
  const sections = Object.keys(INTAKE_TAGS).flatMap((kind) => {
    const row = rows.find((entry) => readIntake(entry.note)[kind].length);
    if (!row) return [];
    const items = [...readIntake(row.note)[kind]];
    const pregnancy = kind === "wax" ? pregnancyOf(row) : "";
    if (pregnancy) items.push({ label: "有懷孕嗎（目前週數）", value: pregnancy });
    return `<article class="admin-intake-card" data-intake-kind="${kind}"><header><b>${INTAKE_TAGS[kind]}的詳細資料</b><small>${esc(row.preferredDate || "—")} 的預約填寫</small></header><dl>${items.map(({ label, value }) => `<div><dt>${esc(label)}</dt><dd>${esc(value || "—")}</dd></div>`).join("")}</dl></article>`;
  });
  return `<section class="admin-intake"><h4>除毛／做臉詳細資料</h4>${sections.join("") || '<div class="admin-history-empty">這位顧客還沒有填寫除毛或做臉的詳細資料。</div>'}</section>`;
}
