// A "phone call" with the shop's AI, inside the page. No real phone call is made.
// One microphone stream stays open for the whole call, so the phone does not beep on every turn.
// The recording of each sentence is sent to be written down; nothing is shown or kept in the chat.
(() => {
const face = (who) => {
  const girl = who === "girl", hair = girl ? "#2b1b17" : "#1f1a17";
  return `<svg viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="60" r="60" fill="#fff"/>
  ${girl ? `<path d="M22 62C18 22 42 12 60 12s42 10 38 50l4 36H82L80 60H40l-2 38H18z" fill="${hair}"/>` : ""}
  <path d="M26 120c2-22 18-30 34-30s32 8 34 30z" fill="${girl ? "#d6456b" : "#2f6fb2"}"/>
  <rect x="52" y="78" width="16" height="16" rx="6" fill="#d99a6c"/>
  <ellipse cx="60" cy="56" rx="28" ry="31" fill="#e8ab7d"/>
  <path d="${girl ? "M31 52C30 26 48 22 62 23c16 1 28 10 27 30C76 50 66 42 62 34 56 44 44 51 31 52z" : "M31 50c-3-22 12-31 29-31 20 0 33 10 29 31-4-10-8-14-14-16-12 6-28 4-36-1-4 4-7 9-8 17z"}" fill="${hair}"/>
  <g class="eyes" fill="#2b1b17"><circle cx="49" cy="57" r="3.4"/><circle cx="71" cy="57" r="3.4"/></g>
  <path d="M43 50q6-4 12 0M65 50q6-4 12 0" stroke="#3a241c" stroke-width="2" fill="none" stroke-linecap="round"/>
  ${girl ? `<circle cx="60" cy="46" r="2" fill="#c0263f"/><circle cx="32" cy="66" r="2.6" fill="#e5b53a"/><circle cx="88" cy="66" r="2.6" fill="#e5b53a"/>` : ""}
  <path class="lips" d="M50 72q10 7 20 0" stroke="#8e2f3a" stroke-width="3" fill="none" stroke-linecap="round"/>
  <ellipse class="mouth" cx="60" cy="74" rx="8" ry="6" fill="#7a1f2b"/></svg>`;
};
const FEMALE = /female|zira|heera|swara|kalpana|veena|samantha|neerja|pallavi|shruti|sapna/i;
const MALE = /\bmale\b|ravi|hemant|prabhat|valluvar|mohan|gagan|madhur/i;

const wav = (chunks, rate) => {
  const all = new Float32Array(chunks.reduce((n, c) => n + c.length, 0));
  chunks.reduce((at, c) => (all.set(c, at), at + c.length), 0);
  const step = rate / 16000, n = Math.floor(all.length / step), view = new DataView(new ArrayBuffer(44 + n * 2));
  const word = (at, s) => [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  word(0, "RIFF"); view.setUint32(4, 36 + n * 2, true); word(8, "WAVEfmt "); view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, 16000, true); view.setUint32(28, 32000, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true); word(36, "data"); view.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) {
    const from = Math.floor(i * step), to = Math.max(from + 1, Math.floor((i + 1) * step));
    let sum = 0; for (let j = from; j < to; j++) sum += all[j];
    view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, sum / (to - from))) * 0x7fff, true);
  }
  const bytes = new Uint8Array(view.buffer);
  let text = ""; for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
};

// ask(words, lang) gives the reply; hear(audio, lang) gives the words in a recording.
window.voiceCall = (name, { ask, hear }) => {
  const Audio = window.AudioContext || window.webkitAudioContext, voice = window.speechSynthesis;
  if (!Audio || !voice || !navigator.mediaDevices?.getUserMedia) { alert("Voice calls are not supported in this browser. Please use Chrome."); return null; }
  const LANGS = window.LANGS || { en: ["English", "en-IN", "rupees"] };
  let lang = LANGS[window.LANG] ? window.LANG : "en", who = remember("callvoice") === "boy" ? "boy" : "girl";
  let live = true, ctx = null, stream = null, node = null, clock = null, state = "setup", muted = false;
  const queue = [];
  voice.getVoices?.();
  const box = h("div", { class: "full call", role: "dialog", "aria-label": "Voice call" });
  const spoken = (code) => (voice.getVoices?.() || []).filter((v) => v.lang.toLowerCase().startsWith(LANGS[code][1].slice(0, 2)));

  // ----- before the call: language and voice -----
  function setup() {
    const choice = (pressed, pick, ...kids) => h("button", { type: "button", class: "pick", "aria-pressed": String(pressed), onclick: () => { pick(); setup(); } }, ...kids);
    const picture = (w) => { const s = h("span", { class: "face small" }); s.innerHTML = face(w); return s; };
    const noVoice = (voice.getVoices?.() || []).length && !spoken(lang).length;
    box.replaceChildren(h("h1", {}, name), h("p", {}, "Choose your language"),
      h("div", { class: "picks" }, Object.entries(LANGS).map(([code, [label]]) => choice(lang === code, () => { lang = code; }, h("span", { "data-raw": "" }, label)))),
      h("p", {}, "Choose who talks to you"),
      h("div", { class: "picks" }, ["girl", "boy"].map((w) => choice(who === w, () => { who = w; remember("callvoice", w); }, picture(w), w === "girl" ? "Girl" : "Boy"))),
      noVoice ? h("p", { class: "novoice" }, "This phone has no voice for this language.") : "",
      h("button", { type: "button", class: "go", onclick: start }, "📞 Call"),
      h("button", { type: "button", class: "plain", onclick: end }, "Cancel"),
      h("small", {}, "The call is not saved in the chat."));
  }

  // ----- the call -----
  let picture, status, mute;
  const set = (next) => { state = next; box.dataset.state = next; box.classList.toggle("talking", next === "speaking"); };
  const trouble = (text) => { if (live) status.textContent = text; };
  async function start() {
    picture = h("button", { type: "button", class: "face", "aria-label": "Stop and let me speak", onclick: () => { if (state === "speaking") { queue.length = 0; voice.cancel(); listen(); } } });
    picture.innerHTML = face(who);
    status = h("p", { class: "callstate", role: "status" }, "Calling…");
    mute = h("button", { type: "button", class: "round", "aria-pressed": "false", onclick: () => setMuted(!muted) }, "🎙️ Mute");
    box.replaceChildren(h("h1", {}, name), status, picture, h("div", { class: "callbar" }, mute, h("button", { type: "button", class: "round hang", onclick: end }, "📵 End call")));
    set("calling");
    // Made during the tap, or some phones stay silent.
    ctx = new Audio(); voice.cancel(); voice.speak(new SpeechSynthesisUtterance(" "));
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }); }
    catch { return trouble("Allow the microphone to talk."); }
    if (!live) return stream.getTracks().forEach((t) => t.stop());
    ctx.resume?.();
    record();
    let seconds = 0;
    const time = () => `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
    status.textContent = time();
    clock = setInterval(() => { seconds++; status.textContent = time(); }, 1000);
    say(`Hello! This is the AI assistant of ${name}. How can I help you?`);
  }
  function setMuted(on) {
    muted = on; mute.setAttribute("aria-pressed", on); mute.textContent = on ? "🔇 Unmute" : "🎙️ Mute";
    stream?.getAudioTracks().forEach((t) => { t.enabled = !on; });
    reset();
  }

  // Finds where a sentence starts and ends by how loud the sound is.
  let before = [], heard = [], talking = false, loud = 0, length = 0, silence = 0, floor = 0.005, empty = 0;
  const reset = () => { before = []; heard = []; talking = false; loud = length = silence = 0; };
  function record() {
    const source = ctx.createMediaStreamSource(stream);
    // ponytail: ScriptProcessor is old but works on every phone; AudioWorklet if browsers drop it.
    node = ctx.createScriptProcessor(4096, 1, 1);
    node.onaudioprocess = (e) => {
      if (state !== "listening" || muted) return;
      const sound = new Float32Array(e.inputBuffer.getChannelData(0)), time = sound.length / ctx.sampleRate;
      const level = Math.sqrt(sound.reduce((sum, x) => sum + x * x, 0) / sound.length);
      const now = level > Math.max(0.015, floor * 3);
      if (!talking) {
        before.push(sound); if (before.length > 5) before.shift();
        if (!now) { loud = 0; floor = floor * 0.9 + level * 0.1; return; }
        if ((loud += time) < 0.15) return;
        talking = true; heard = before.slice(); length = heard.length * time;
        return;
      }
      heard.push(sound); length += time;
      if (now) { loud += time; silence = 0; } else silence += time;
      if (silence < 1.1 && length < 18) return;
      // A steady noise is not speech.
      if (length >= 18) floor = level;
      if (loud < 0.3) return reset();
      const audio = wav(heard, ctx.sampleRate);
      reset(); answer(audio);
    };
    source.connect(node); node.connect(ctx.destination);
  }
  async function answer(audio) {
    set("thinking");
    let words;
    try { words = await hear(audio, lang); }
    catch { return say("Sorry, I could not hear you. Please type your question in the chat."); }
    if (!live) return;
    // Three sounds with no words: stop listening, so noise does not use up the AI.
    if (!words) { if (++empty >= 3) { empty = 0; setMuted(true); } return listen(); }
    empty = 0;
    const reply = await ask(words, lang).catch(() => null);
    if (live) say(reply || "Sorry, please say that again.");
  }
  function listen() { if (!live) return; if (queue.length) return say(queue.shift()); reset(); set("listening"); }
  function say(text) {
    if (!live || !stream) return;
    if (state === "speaking") return queue.push(text);
    const said = window.tIn ? tIn(lang, text) : text;
    const words = said.replace(/₹\s?([\d,.]+)/g, `$1 ${LANGS[lang][2]}`).replace(/[\p{Extended_Pictographic}*_#]/gu, "").replace(/^\s*\d+\.\s/gm, "").replace(/\s-\s/g, ", ");
    const u = new SpeechSynthesisUtterance(words);
    u.lang = LANGS[lang][1];
    const voices = spoken(lang), wanted = who === "girl" ? FEMALE : MALE;
    const match = voices.find((v) => wanted.test(v.name));
    if (match) u.voice = match;
    // Few phones name their voices as man or woman, so the pitch helps.
    u.pitch = match ? 1 : who === "girl" ? 1.15 : 0.75;
    let timer, over = false;
    const done = () => { if (over) return; over = true; clearTimeout(timer); if (!live || state !== "speaking") return; set("thinking"); setTimeout(() => { if (state === "thinking") listen(); }, 350); };
    u.onend = u.onerror = done;
    // Some phones never say that speaking has ended.
    timer = setTimeout(done, 4000 + words.length * 110);
    set("speaking"); voice.cancel(); voice.speak(u);
  }
  function end() {
    live = false; clearInterval(clock); voice.cancel();
    if (node) node.onaudioprocess = null;
    stream?.getTracks().forEach((t) => t.stop()); ctx?.close?.();
    box.remove(); removeEventListener("pagehide", end);
  }
  addEventListener("pagehide", end);
  document.body.append(box);
  setup();
  return { say, end };
};
})();
