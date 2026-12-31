import React, { useState } from "react";
import { supabase, callFallBackFlow } from "./supabase";
import { runScriptWriter, ScriptResult } from "./script";
import { runMediaGrabber, SceneMediaResult } from "./media";

type Mode = "create" | "edit" | "develop";

async function makeMusic(mood: string): Promise<AudioBuffer> {
  const beat = /drum|epic|lofi/.test(mood);
  const length = 16;
  const oc = new OfflineAudioContext(2, 44100 * length, 44100);
  const sad = /dark|sad|horror|scary|eerie|tense|mysterious/i.test(mood);
  const chords = sad
    ? [[220, 261.6, 329.6], [174.6, 220, 261.6], [146.8, 174.6, 220], [164.8, 207.7, 246.9]]
    : [[261.6, 329.6, 392], [196, 246.9, 293.7], [220, 261.6, 329.6], [174.6, 220, 261.6]];
  const note = (freq: number, start: number, dur: number, vol: number, type: OscillatorType) => {
    const o = oc.createOscillator();
    const g = oc.createGain();
    o.type = type;
    o.frequency.value = freq;
    g.gain.setValueAtTime(0, start);
    g.gain.linearRampToValueAtTime(vol, start + Math.min(0.4, dur / 3));
    g.gain.linearRampToValueAtTime(0, start + dur);
    o.connect(g).connect(oc.destination);
    o.start(start);
    o.stop(start + dur);
  };
  chords.forEach((c, i) => {
    c.forEach((f) => note(f, i * 4, 4, 0.12, "sine"));
    note(c[0] / 2, i * 4, 4, 0.18, "triangle");
    for (let k = 0; k < 8; k++) note(c[k % 3] * 2, i * 4 + k * 0.5, 0.45, 0.07, "triangle");
  });
  if (beat) {
    const step = /epic/.test(mood) ? 0.375 : /lofi/.test(mood) ? 0.75 : 0.5;
    for (let t = 0; t < length; t += step) {
      note(60, t, 0.2, 0.7, "sine");
      note(180, t + step / 2, 0.08, 0.25, "square");
      note(6000, t + step / 4, 0.03, 0.05, "square");
    }
  }
  return oc.startRendering();
}

async function call(name: string, body: any, tries = 3): Promise<any> {
  let message = "";
  for (let i = 0; i < tries; i++) {
    const { data, error } = await supabase.functions.invoke(name, { body });
    if (!error && data && !data.error) return data;
    message = data?.error ?? (await (error as any)?.context?.json?.().catch(() => null))?.error ?? error?.message ?? "Request failed";
    if (i < tries - 1) await new Promise((ok) => setTimeout(ok, 8000 * (i + 1)));
  }
  throw new Error(message);
}

const wantedType = (format: string) => (format === "mp4" && MediaRecorder.isTypeSupported("video/mp4") ? "mp4" : "webm");

function SceneImage({ item, scene, style, onChange }: { item: any; scene: any; style: string; onChange: (matches: any[]) => void }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const matches: any[] = item.matches ?? [];
  const current = matches[0];

  const [open, setOpen] = useState(false);

  async function searchPhoto() {
    setOpen(false);
    setBusy(true);
    setMessage("Searching for another photo...");
    try {
      const unused = matches.slice(1).find((m) => !m.seen);
      if (unused) {
        onChange([unused, ...matches.filter((m) => m !== unused && m !== current), { ...current, seen: true }]);
      } else {
        const extra = ["", " close up", " background", " illustration"][Math.floor(Math.random() * 4)];
        const { data, error } = await supabase.functions.invoke("media-flow", {
          body: { action: "media", script: { title: scene.topic, scenes: [{ ...scene, visualHint: scene.visualHint + extra }] } },
        });
        const known = new Set(matches.map((m) => m.url));
        const fresh = (data?.media?.[0]?.matches ?? []).filter((m: any) => !known.has(m.url));
        if (error || !fresh.length) throw new Error("No other photo found. Try AI generating.");
        onChange([...fresh, ...matches.map((m) => ({ ...m, seen: true }))]);
      }
      setMessage("");
    } catch (e: any) {
      setMessage(e.message);
    }
    setBusy(false);
  }

  const person = String(scene?.person ?? "").trim();
  const realName = /^(none|n\/a|null|no one|nobody)?$/i.test(person) || !/^[A-Z][^ ]*( [A-Z][^ ]*)+$/.test(person) ? "" : person;

  async function generate() {
    setOpen(false);
    setBusy(true);
    setMessage("Generating...");
    try {
      const res = await fetch("https://amigo-scene-image.gowthamsince2009.workers.dev", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: realName
            ? `${realName.split(" ").reduce((t, w) => t.split(w).join(""), String(scene?.visualHint ?? item.query))}. Show only the place and objects, no people, no faces. Photorealistic, no text.`
            : `${scene?.visualHint ?? item.query}. ${style}. Photorealistic, no text.`,
        }),
      });
      const data = await res.json();
      if (!data.image) throw new Error(data.error ?? "Image generation failed");
      onChange([{ source: "AI", type: "image", url: data.image, thumb: data.image, title: "AI-generated picture" }, ...matches]);
      setMessage("");
    } catch (e: any) {
      setMessage(e.message);
    }
    setBusy(false);
  }

  const button: React.CSSProperties = { padding: "8px 12px", borderRadius: 6, cursor: "pointer", fontWeight: 700 };

  return (
    <div>
      {current ? (
        <img crossOrigin="anonymous" src={current.url} alt="Picture did not load. Try another." style={{ width: 200, borderRadius: 6, display: "block" }} />
      ) : (
        <p>No photo found.</p>
      )}
      <div style={{ fontSize: 11, color: "#a1a1aa", margin: "4px 0", maxWidth: 260 }}>{current && `${current.source}: ${current.title}`}</div>
      <button style={button} onClick={() => setOpen(true)} disabled={busy}>Try another image</button>
      {open && (
        <div onClick={() => setOpen(false)} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.7)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 50 }}>
          <div onClick={(e) => e.stopPropagation()} style={{ background: "#18181b", color: "#e4e4e7", border: "1px solid #3f3f46", borderRadius: 10, padding: 20, display: "grid", gap: 10, width: 300 }}>
            <b>Scene {item.sceneId}: new image</b>
            <div style={{ fontSize: 12, color: "#a1a1aa" }}>{scene?.visualHint}</div>
            <button style={button} onClick={generate}>Generate with AI</button>
            {realName && <div style={{ fontSize: 11 }}>AI will not draw {realName}. It makes the background or objects only.</div>}
            <button style={button} onClick={searchPhoto}>Search another photo</button>
            <button style={button} onClick={() => setOpen(false)}>Cancel</button>
          </div>
        </div>
      )}
      <p style={{ color: "#f87171", fontSize: 12 }}>{message}</p>
    </div>
  );
}

const FONTS: Record<string, string> = {
  sans: "Poppins",
  serif: "Merriweather",
  cursive: "Dancing Script",
  handwriting: "Caveat",
  marker: "Permanent Marker",
  "bold display": "Bebas Neue",
  elegant: "Playfair Display",
  monospace: "Roboto Mono",
};
const FONT_CSS = "@import url('https://fonts.googleapis.com/css2?family=Poppins:ital,wght@0,400;0,700;1,400&family=Merriweather:ital,wght@0,400;0,700;1,400&family=Dancing+Script:wght@400;700&family=Caveat:wght@400;700&family=Permanent+Marker&family=Bebas+Neue&family=Playfair+Display:ital,wght@0,400;0,700;1,400&family=Roboto+Mono:wght@400;700&display=swap');";
const ANIMS = ["none", "fade", "pop", "zoom", "slide up", "slide down", "slide left", "slide right"];

// draws both captions and titles; passed and ms are the scene's elapsed and total time
function drawText(ctx: CanvasRenderingContext2D, W: number, H: number, text: string, o: any, passed: number, ms: number) {
  if (!text) return;
  const size = o.size;
  const font = `${o.italic === "on" ? "italic " : ""}${o.bold === "off" ? 400 : 700} ${size}px "${FONTS[o.font] ?? "Poppins"}", sans-serif`;
  const words = String(o.case === "uppercase" ? text.toUpperCase() : text).split(" ");
  ctx.save();
  ctx.font = font;
  const lines: string[] = [""];
  for (const word of words) {
    const next = (lines[lines.length - 1] + " " + word).trim();
    if (ctx.measureText(next).width > W - 80 && lines[lines.length - 1]) lines.push(word);
    else lines[lines.length - 1] = next;
  }
  const lineHeight = size * 1.35;
  const block = lines.length * lineHeight;
  const top = o.place === "top" ? 70 : o.place === "middle" ? (H - block) / 2 : H - block - 90;
  const width = Math.max(...lines.map((l) => ctx.measureText(l).width));
  const left = o.align === "left" ? 40 : o.align === "right" ? W - 40 - width : (W - width) / 2;

  const apply = (anim: string, t: number) => {
    if (anim === "fade") ctx.globalAlpha *= t;
    if (anim === "pop" || anim === "zoom") {
      const k = anim === "pop" ? (t < 1 ? 0.3 + 0.9 * t - 0.2 * t * t : 1) : 2 - t;
      ctx.globalAlpha *= Math.min(1, t * 2);
      ctx.translate(W / 2, top + block / 2);
      ctx.scale(k, k);
      ctx.translate(-W / 2, -(top + block / 2));
    }
    if (anim === "slide up") ctx.translate(0, (1 - t) * (H - top));
    if (anim === "slide down") ctx.translate(0, -(1 - t) * (top + block));
    if (anim === "slide left") ctx.translate((1 - t) * W, 0);
    if (anim === "slide right") ctx.translate(-(1 - t) * W, 0);
  };
  if (passed < 500) apply(o.animIn, passed / 500);
  if (ms - passed < 500) apply(o.animOut, Math.max(0, (ms - passed) / 500));

  if (o.bg && o.bg !== "none") {
    ctx.save();
    ctx.globalAlpha *= o.bgOpacity ?? 0.6;
    ctx.fillStyle = o.bg;
    ctx.fillRect(left - 20, top - 14, width + 40, block + 24);
    ctx.restore();
  }
  if (o.shadow === "on") {
    ctx.shadowColor = "rgba(0,0,0,0.9)";
    ctx.shadowBlur = 10;
    ctx.shadowOffsetY = 4;
  }
  const share = Math.min(1, passed / (ms * 0.75));
  let letters = o.animIn === "typewriter" ? Math.ceil(share * lines.join("").length) : Infinity;
  let shown = o.animIn === "word by word" ? Math.ceil(share * words.length) : Infinity;
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  lines.forEach((line, n) => {
    const x = o.align === "left" ? 40 : o.align === "right" ? W - 40 - ctx.measureText(line).width : (W - ctx.measureText(line).width) / 2;
    let part = line.slice(0, Math.max(0, letters));
    letters -= line.length;
    const count = line.split(" ").length;
    if (shown !== Infinity) part = line.split(" ").slice(0, Math.max(0, shown)).join(" ");
    shown -= count;
    const y = top + n * lineHeight;
    if (o.outline && o.outline !== "none") {
      ctx.lineJoin = "round";
      ctx.lineWidth = Math.max(4, size / 7);
      ctx.strokeStyle = o.outline;
      ctx.strokeText(part, x, y);
    }
    ctx.fillStyle = o.color;
    ctx.fillText(part, x, y);
  });
  ctx.restore();
}

function captionStyle(plan: any, scene: any) {
  const s = { ...plan, ...scene.captionStyle };
  return {
    show: s.captions !== "off",
    font: s.captionFont ?? "sans",
    bold: s.captionBold ?? "on",
    italic: s.captionItalic ?? "off",
    color: s.captionColor ?? "#ffffff",
    size: ({ small: 30, medium: 40, large: 56, huge: 80 } as any)[s.captionSize] ?? Number(s.captionSize ?? 40),
    outline: s.captionOutline ?? "none",
    shadow: s.captionShadow ?? "off",
    bg: s.captionBg ?? "black",
    bgOpacity: s.captionBgOpacity ?? 0.6,
    place: s.captionPlace ?? "bottom",
    align: s.captionAlign ?? "center",
    case: s.captionCase ?? "normal",
    animIn: s.captionAnimation ?? "none",
    animOut: "none",
  };
}

function TextControls({ plan, scene, look, lookScene }: { plan: any; scene: any; look: (v: any) => void; lookScene: (v: any) => void }) {
  const [only, setOnly] = useState(false);
  const [text, setText] = useState("");
  const [title, setTitle] = useState<any>({ font: "bold display", color: "#ffffff", size: 72, place: "top", animIn: "pop", animOut: "fade" });
  const [whole, setWhole] = useState(false);
  const now = captionStyle(plan, only ? scene : {});
  const set = (key: string, value: any) => (only ? lookScene({ captionStyle: { ...scene.captionStyle, [key]: value } }) : look({ [key]: value }));
  const box: React.CSSProperties = { padding: 8, borderRadius: 8, background: "#23264a", color: "#e0e7ff", border: "1px solid #4f46e5" };
  const row: React.CSSProperties = { display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginTop: 10, fontSize: 12 };
  const pick = (label: string, value: any, options: string[], change: (v: string) => void) => (
    <label>
      {label}{" "}
      <select style={box} value={value} onChange={(e) => change(e.target.value)}>
        {options.map((o) => (
          <option key={o} value={o}>{o}</option>
        ))}
      </select>
    </label>
  );
  const colour = (label: string, value: string, change: (v: string) => void) => (
    <label>
      {label} <input type="color" value={/^#[0-9a-f]{6}$/i.test(value) ? value : "#000000"} onChange={(e) => change(e.target.value)} />
    </label>
  );
  const range = (label: string, value: number, min: number, max: number, step: number, change: (v: number) => void) => (
    <label>
      {label} <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => change(Number(e.target.value))} />
    </label>
  );
  const titles: any[] = [...(plan.titles ?? []), ...(scene.titles ?? [])];
  const add = () => {
    if (!text.trim()) return;
    const next = { ...title, text: text.trim() };
    if (whole) look({ titles: [...(plan.titles ?? []), next] });
    else lookScene({ titles: [...(scene.titles ?? []), next] });
    setText("");
  };

  return (
    <div>
      <div style={row}>
        <b>Captions:</b>
        <label><input type="checkbox" checked={only} onChange={(e) => setOnly(e.target.checked)} /> this scene only</label>
        {pick("Show", now.show ? "on" : "off", ["on", "off"], (v) => set("captions", v))}
        {pick("Font", now.font, Object.keys(FONTS), (v) => set("captionFont", v))}
        {pick("Bold", now.bold, ["on", "off"], (v) => set("captionBold", v))}
        {pick("Italic", now.italic, ["on", "off"], (v) => set("captionItalic", v))}
        {pick("Capitals", now.case, ["normal", "uppercase"], (v) => set("captionCase", v))}
        {colour("Color", now.color, (v) => set("captionColor", v))}
        {range("Size", now.size, 20, 140, 2, (v) => set("captionSize", v))}
        {colour("Outline", now.outline, (v) => set("captionOutline", v))}
        <button style={box} onClick={() => set("captionOutline", "none")}>No outline</button>
        {pick("Shadow", now.shadow, ["on", "off"], (v) => set("captionShadow", v))}
        {colour("Box", now.bg, (v) => set("captionBg", v))}
        <button style={box} onClick={() => set("captionBg", "none")}>No box</button>
        {range("Box strength", now.bgOpacity, 0, 1, 0.1, (v) => set("captionBgOpacity", v))}
        {pick("Place", now.place, ["top", "middle", "bottom"], (v) => set("captionPlace", v))}
        {pick("Align", now.align, ["left", "center", "right"], (v) => set("captionAlign", v))}
        {pick("Animation", now.animIn, [...ANIMS, "typewriter", "word by word"], (v) => set("captionAnimation", v))}
      </div>
      <div style={row}>
        <b>Title:</b>
        <input style={{ ...box, minWidth: 160 }} placeholder="Title text" value={text} onChange={(e) => setText(e.target.value)} />
        {pick("Font", title.font, Object.keys(FONTS), (v) => setTitle({ ...title, font: v }))}
        {colour("Color", title.color, (v) => setTitle({ ...title, color: v }))}
        {range("Size", title.size, 20, 200, 4, (v) => setTitle({ ...title, size: v }))}
        {pick("Place", title.place, ["top", "middle", "bottom"], (v) => setTitle({ ...title, place: v }))}
        {pick("Enter", title.animIn, ANIMS, (v) => setTitle({ ...title, animIn: v }))}
        {pick("Exit", title.animOut, ANIMS, (v) => setTitle({ ...title, animOut: v }))}
        <label><input type="checkbox" checked={whole} onChange={(e) => setWhole(e.target.checked)} /> on every scene</label>
        <button style={box} onClick={add}>Add title</button>
      </div>
      {titles.map((t, i) => (
        <div key={i} style={row}>
          “{t.text}”
          <button style={box} onClick={() => (i < (plan.titles ?? []).length ? look({ titles: plan.titles.filter((_: any, n: number) => n !== i) }) : lookScene({ titles: scene.titles.filter((_: any, n: number) => n !== i - (plan.titles ?? []).length) }))}>Remove</button>
        </div>
      ))}
    </div>
  );
}

const TRANSITIONS = ["cut", "fade", "fade black", "fade white", "flash", "zoom", "zoom out", "spin", "blur", "pixelate", "slide left", "slide right", "slide up", "slide down", "push left", "push right", "push up", "push down", "wipe left", "wipe right", "wipe up", "wipe down", "circle open", "split", "blinds"];
const MOTIONS = ["zoom in", "zoom out", "move left", "move right", "move up", "move down", "diagonal up", "diagonal down", "pulse", "bounce", "swing", "spin slowly", "float", "still"];
const FILTERS = ["normal", "black and white", "sepia", "warm", "cool", "vivid", "vintage", "invert", "noir", "faded", "dreamy", "dramatic", "pastel"];
const EFFECTS = ["none", "vignette", "shake", "glitch", "film grain", "snow", "confetti", "rain", "bokeh", "sparkles", "hearts", "light leak", "letterbox", "pixelate", "rgb split", "old film", "mirror", "frame", "flicker", "fire sparks", "bubbles"];

const LOOK_DEFAULTS: any = { transition: "cut", transitionTime: 0.5, easing: "linear", positionX: 0, positionY: 0, hue: 0, tint: "#ff8800", tintStrength: 0, fadeLook: 0, effect2: "none", motion: "zoom in", zoomAmount: 1.12, rotate: 0, flip: "none", fit: "fill", filter: "normal", brightness: 1, contrast: 1, saturation: 1, warmth: 0, blur: 0, effect: "none", effectStrength: 1 };

function LookControls({ plan, scene, lookScene, lookAll }: { plan: any; scene: any; lookScene: (v: any) => void; lookAll: (v: any) => void }) {
  const [all, setAll] = useState(false);
  const value = (k: string) => scene[k] ?? plan[k] ?? LOOK_DEFAULTS[k];
  const set = (k: string, v: any) => (all ? lookAll({ [k]: v }) : lookScene({ [k]: v }));
  const row: React.CSSProperties = { display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginTop: 10, fontSize: 12 };
  const pick = (label: string, k: string, options: string[]) => (
    <label>
      {label}{" "}
      <select style={{ padding: 8, borderRadius: 8, background: "#23264a", color: "#e0e7ff" }} value={value(k)} onChange={(e) => set(k, e.target.value)}>
        {options.map((o) => (
          <option key={o} value={o}>{o}</option>
        ))}
      </select>
    </label>
  );
  const range = (label: string, k: string, min: number, max: number, step: number) => (
    <label>
      {label} <input type="range" min={min} max={max} step={step} value={value(k)} onChange={(e) => set(k, Number(e.target.value))} /> {value(k)}
    </label>
  );
  return (
    <div>
      <div style={row}>
        <label><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} /> apply to all scenes</label>
      </div>
      <div style={row}>
        <b>Transition:</b>
        {pick("Type", "transition", TRANSITIONS)}
        {range("Seconds", "transitionTime", 0.2, 2, 0.1)}
      </div>
      <div style={row}>
        <b>Movement:</b>
        {pick("Type", "motion", MOTIONS)}
        {pick("Easing", "easing", ["linear", "smooth", "ease in", "ease out"])}
        {range("Position X", "positionX", -50, 50, 1)}
        {range("Position Y", "positionY", -50, 50, 1)}
        {range("Zoom", "zoomAmount", 1, 3, 0.05)}
        {range("Rotate", "rotate", -180, 180, 5)}
        {pick("Flip", "flip", ["none", "horizontal", "vertical"])}
        {pick("Fit", "fit", ["fill", "fit"])}
      </div>
      <div style={row}>
        <b>Colour:</b>
        {pick("Filter", "filter", FILTERS)}
        {range("Hue", "hue", -180, 180, 5)}
        <label>Tint <input type="color" value={value("tint")} onChange={(e) => set("tint", e.target.value)} /></label>
        {range("Tint strength", "tintStrength", 0, 1, 0.05)}
        {range("Fade", "fadeLook", 0, 1, 0.05)}
        {range("Brightness", "brightness", 0.3, 1.8, 0.05)}
        {range("Contrast", "contrast", 0.3, 2, 0.05)}
        {range("Saturation", "saturation", 0, 3, 0.1)}
        {range("Warmth", "warmth", 0, 1, 0.05)}
        {range("Blur", "blur", 0, 20, 1)}
      </div>
      <div style={row}>
        <b>Effect:</b>
        {pick("Type", "effect", EFFECTS)}
        {pick("Second", "effect2", EFFECTS)}
        {range("Strength", "effectStrength", 0.2, 3, 0.1)}
      </div>
    </div>
  );
}

// draws one frame of a scene: transition, movement, colour and effects
function drawScene(ctx: CanvasRenderingContext2D, W: number, H: number, img: any, last: HTMLCanvasElement, plan: any, s: any, index: number, passed: number, ms: number) {
  const get = (k: string) => s[k] ?? plan[k] ?? LOOK_DEFAULTS[k];
  const moving = s.freezeAt > 0 ? Math.min(passed, s.freezeAt * 1000) : passed;
  const raw = Math.min(1, moving / (s.freezeAt > 0 ? Math.min(ms, s.freezeAt * 1000) : ms));
  const easing = get("easing");
  const p = easing === "smooth" ? raw * raw * (3 - 2 * raw) : easing === "ease in" ? raw * raw : easing === "ease out" ? raw * (2 - raw) : raw;
  const full: string = get("transition");
  const type = full.replace(/ (left|right|up|down)$/, "");
  const dir = full.split(" ").pop();
  const dx = dir === "left" ? 1 : dir === "right" ? -1 : 0;
  const dy = dir === "up" ? 1 : dir === "down" ? -1 : 0;
  const t = index > 0 && full !== "cut" ? Math.min(1, passed / (get("transitionTime") * 1000)) : 1;
  const motion = get("motion");
  const amount = get("zoomAmount");
  const effects: string[] = [get("effect"), get("effect2")];
  const has = (name: string) => effects.includes(name);
  const k = get("effectStrength");
  const wave = Math.sin(passed / 300);

  let zoom = motion === "zoom in" ? 1 + (amount - 1) * p : motion === "zoom out" ? amount - (amount - 1) * p : motion === "still" ? 1 : Math.max(1.15, amount);
  if (motion === "pulse") zoom = 1.05 + 0.06 * (1 + wave);
  if (type === "zoom") zoom *= 1.4 - 0.4 * t;
  if (full === "zoom out") zoom *= 0.6 + 0.4 * t;
  const panX = motion === "move left" ? 0.5 - p : motion === "move right" || motion.startsWith("diagonal") ? p - 0.5 : 0;
  const panY = motion === "move up" || motion === "diagonal up" ? 0.5 - p : motion === "move down" || motion === "diagonal down" ? p - 0.5 : 0;
  const bounce = motion === "bounce" ? -Math.abs(Math.sin(passed / 250)) * 40 : motion === "float" ? wave * 25 : 0;
  const turn = get("rotate") + (motion === "swing" ? wave * 6 : motion === "spin slowly" ? p * 20 : 0);

  const fullW = img.videoWidth || img.width;
  const fullH = img.videoHeight || img.height;
  const sx = (fullW * (s.cropLeft ?? 0)) / 100;
  const sy = (fullH * (s.cropTop ?? 0)) / 100;
  const iw = Math.max(1, fullW - sx - (fullW * (s.cropRight ?? 0)) / 100);
  const ih = Math.max(1, fullH - sy - (fullH * (s.cropBottom ?? 0)) / 100);
  const between = (from: any, to: any, rest: number) => (from ?? rest) + ((to ?? rest) - (from ?? rest)) * p;
  zoom *= between(s.keyZoomFrom, s.keyZoomTo, 1);
  const scale = (get("fit") === "fit" ? Math.min(W / iw, H / ih) : Math.max(W / iw, H / ih)) * zoom;
  const w = iw * scale;
  const h = ih * scale;
  const preset: any = { "black and white": "grayscale(1)", sepia: "sepia(1)", warm: "sepia(0.35) saturate(1.3)", cool: "hue-rotate(15deg) saturate(0.85)", vivid: "saturate(1.7) contrast(1.1)", vintage: "sepia(0.5) contrast(0.85) brightness(1.1)", invert: "invert(1)", noir: "grayscale(1) contrast(1.5) brightness(0.85)", faded: "saturate(0.6) contrast(0.8) brightness(1.15)", dreamy: "brightness(1.15) saturate(1.2) blur(2px)", dramatic: "contrast(1.45) saturate(1.2) brightness(0.9)", pastel: "saturate(0.7) brightness(1.25) contrast(0.85)" };
  const soft = get("blur") + (type === "blur" ? (1 - t) * 30 : 0);

  ctx.save();
  ctx.fillStyle = "#000";
  if (t >= 1) ctx.fillRect(0, 0, W, H);
  else if (type === "push") ctx.drawImage(last, -W * t * dx, -H * t * dy);
  else if (full === "fade black" || full === "fade white") {
    ctx.fillStyle = full === "fade white" ? "#fff" : "#000";
    ctx.fillRect(0, 0, W, H);
    if (t < 0.5) {
      ctx.globalAlpha = 1 - t * 2;
      ctx.drawImage(last, 0, 0);
    }
    ctx.globalAlpha = Math.max(0, t * 2 - 1);
  } else ctx.drawImage(last, 0, 0);
  if (type === "fade" || type === "zoom" || type === "blur" || type === "pixelate" || full === "zoom out") ctx.globalAlpha = t;
  if (t < 1 && (type === "slide" || type === "push")) ctx.translate(W * (1 - t) * dx, H * (1 - t) * dy);
  if (t < 1 && (type === "wipe" || full === "circle open" || full === "split" || full === "blinds")) {
    ctx.beginPath();
    if (full === "circle open") ctx.arc(W / 2, H / 2, t * Math.hypot(W, H) * 0.55, 0, Math.PI * 2);
    else if (full === "split") ctx.rect((W / 2) * (1 - t), 0, W * t, H);
    else if (full === "blinds") for (let n = 0; n < 10; n++) ctx.rect(0, (n * H) / 10, W, (H / 10) * t);
    else ctx.rect(dx === 1 ? W * (1 - t) : 0, dy === 1 ? H * (1 - t) : 0, dx ? W * t : W, dy ? H * t : H);
    ctx.clip();
  }
  if (full === "spin" && t < 1) {
    ctx.translate(W / 2, H / 2);
    ctx.rotate((1 - t) * Math.PI);
    ctx.scale(t, t);
    ctx.translate(-W / 2, -H / 2);
  }
  if ((get("fit") === "fit" || turn) && t >= 1) ctx.fillRect(0, 0, W, H);
  const shake = has("shake") ? 14 * k : 0;
  ctx.translate((between(s.keyXFrom, s.keyXTo, 0) / 100) * W, (between(s.keyYFrom, s.keyYTo, 0) / 100) * H);
  ctx.translate(W / 2 + panX * (w - W) + (get("positionX") / 100) * W + (Math.random() - 0.5) * shake, H / 2 + panY * (h - H) + (get("positionY") / 100) * H + bounce + (Math.random() - 0.5) * shake);
  ctx.rotate(((turn + between(s.keyRotateFrom, s.keyRotateTo, 0)) * Math.PI) / 180);
  ctx.scale(get("flip") === "horizontal" ? -1 : 1, get("flip") === "vertical" ? -1 : 1);
  ctx.filter = `${preset[get("filter")] ?? ""} brightness(${get("brightness")}) contrast(${get("contrast")}) saturate(${get("saturation")}) sepia(${get("warmth")}) hue-rotate(${get("hue")}deg) blur(${soft}px)`;
  ctx.drawImage(img, sx, sy, iw, ih, -w / 2, -h / 2, w, h);
  ctx.restore();

  ctx.save();
  const fill = (colour: string, alpha = 1, x = 0, y = 0, wide = W, high = H) => {
    ctx.globalAlpha = alpha;
    ctx.fillStyle = colour;
    ctx.fillRect(x, y, wide, high);
    ctx.globalAlpha = 1;
  };
  const dot = (colour: string, x: number, y: number, r: number) => {
    ctx.fillStyle = colour;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  };
  if (get("tintStrength")) {
    ctx.globalCompositeOperation = "soft-light";
    fill(get("tint"), get("tintStrength"));
    ctx.globalCompositeOperation = "source-over";
  }
  if (get("fadeLook")) fill("#d9d4cc", get("fadeLook") * 0.5);
  if (has("pixelate") || (type === "pixelate" && t < 1)) {
    const block = Math.max(2, Math.round(type === "pixelate" && t < 1 ? (1 - t) * 60 : 8 * k));
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(ctx.canvas, 0, 0, W, H, 0, 0, Math.ceil(W / block), Math.ceil(H / block));
    ctx.drawImage(ctx.canvas, 0, 0, Math.ceil(W / block), Math.ceil(H / block), 0, 0, W, H);
    ctx.imageSmoothingEnabled = true;
  }
  if (has("mirror")) {
    ctx.translate(W, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(ctx.canvas, 0, 0, W / 2, H, 0, 0, W / 2, H);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  }
  if (has("rgb split")) {
    ctx.globalCompositeOperation = "screen";
    ctx.globalAlpha = 0.25;
    ctx.drawImage(ctx.canvas, 10 * k, 0);
    ctx.drawImage(ctx.canvas, -10 * k, 0);
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = 1;
  }
  if (type === "flash" && t < 1) fill("#fff", 1 - t);
  if (has("vignette") || has("old film")) {
    const g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.3, W / 2, H / 2, Math.max(W, H) * 0.7);
    g.addColorStop(0, "rgba(0,0,0,0)");
    g.addColorStop(1, `rgba(0,0,0,${Math.min(1, 0.6 * k)})`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  }
  if (has("glitch") && Math.random() < 0.2 * k) {
    for (let n = 0; n < 6; n++) {
      const y = Math.random() * H;
      ctx.drawImage(ctx.canvas, 0, y, W, 30, (Math.random() - 0.5) * 120 * k, y, W, 30);
      fill(n % 2 ? "#ff0050" : "#00ffff", 0.25, 0, y, W, 6);
    }
  }
  if (has("film grain") || has("old film")) {
    for (let n = 0; n < 900 * k; n++) fill(Math.random() > 0.5 ? "#fff" : "#000", 0.25, Math.random() * W, Math.random() * H, 3, 3);
  }
  if (has("old film")) {
    fill("#704214", 0.2);
    for (let n = 0; n < 3; n++) fill("#fff", 0.35, Math.random() * W, 0, 2, H);
  }
  if (has("flicker")) fill("#000", Math.random() * 0.25 * k);
  if (has("light leak")) {
    const g = ctx.createRadialGradient(W * p, H * 0.2, 0, W * p, H * 0.2, W * 0.8);
    g.addColorStop(0, `rgba(255,150,50,${Math.min(0.8, 0.45 * k)})`);
    g.addColorStop(1, "rgba(255,150,50,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  }
  const particles = (count: number, draw: (n: number, x: number, y: number) => void, speed: number) => {
    for (let n = 0; n < count * k; n++) {
      const x = ((n * 137.5) % W) + Math.sin(passed / 500 + n) * 20;
      const travel = n * 89 + passed * speed * (1 + (n % 5) * 0.3);
      draw(n, x, speed > 0 ? travel % H : H + (travel % H));
    }
  };
  const colours = ["#f43f5e", "#22d3ee", "#facc15", "#a855f7", "#4ade80"];
  const emoji = (mark: string, x: number, y: number, size: number) => {
    ctx.font = `${size}px sans-serif`;
    ctx.fillStyle = "#fff";
    ctx.fillText(mark, x, y);
  };
  if (has("snow")) particles(90, (n, x, y) => dot("rgba(255,255,255,0.85)", x, y, 3 + (n % 4)), 0.1);
  if (has("confetti")) particles(90, (n, x, y) => fill(colours[n % 5], 1, x, y, 10, 16), 0.15);
  if (has("rain")) particles(160, (_, x, y) => fill("#bfdbfe", 0.55, x, y, 2, 28), 0.9);
  if (has("bokeh")) particles(25, (n, x, y) => dot("rgba(255,230,170,0.22)", x, y, 14 + (n % 5) * 8), 0.02);
  if (has("sparkles")) particles(30, (n, x, y) => Math.sin(passed / 120 + n) > 0 && emoji("✨", x, y, 30), 0.02);
  if (has("hearts")) particles(18, (_, x, y) => emoji("❤️", x, y, 36), -0.12);
  if (has("fire sparks")) particles(70, (n, x, y) => dot(n % 2 ? "#fb923c" : "#facc15", x, y, 2 + (n % 3)), -0.2);
  if (has("bubbles")) {
    particles(30, (n, x, y) => {
      ctx.strokeStyle = "rgba(255,255,255,0.7)";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(x, y, 10 + (n % 4) * 6, 0, Math.PI * 2);
      ctx.stroke();
    }, -0.1);
  }
  if (has("letterbox")) {
    fill("#000", 1, 0, 0, W, H * 0.1);
    fill("#000", 1, 0, H * 0.9, W, H * 0.1);
  }
  if (has("frame")) {
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = 24 * k;
    ctx.strokeRect(0, 0, W, H);
  }
  ctx.restore();
}

const VOICES = ["anushka", "manisha", "vidya", "arya", "abhilash", "karun", "hitesh"];
const MUSIC = ["auto", "calm", "happy", "sad", "epic", "drum beat", "lofi", "none"];
const SOUNDS = ["none", "whoosh", "pop", "ding", "boom", "click", "riser", "applause", "drum roll", "beep"];

function playSound(ac: AudioContext, out: AudioNode, name: string, volume: number) {
  if (!name || name === "none") return;
  const now = ac.currentTime;
  const hit = (start: number, length: number, peak: number, from: number, to: number, type: OscillatorType | "noise") => {
    const g = ac.createGain();
    g.gain.setValueAtTime(0.0001, now + start);
    g.gain.exponentialRampToValueAtTime(peak * volume + 0.0001, now + start + Math.min(0.05, length / 3));
    g.gain.exponentialRampToValueAtTime(0.0001, now + start + length);
    g.connect(out);
    let source: AudioScheduledSourceNode;
    if (type === "noise") {
      const buffer = ac.createBuffer(1, Math.ceil(ac.sampleRate * length), ac.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
      const noise = ac.createBufferSource();
      noise.buffer = buffer;
      const filter = ac.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.setValueAtTime(from, now + start);
      filter.frequency.exponentialRampToValueAtTime(to, now + start + length);
      noise.connect(filter).connect(g);
      source = noise;
    } else {
      const o = ac.createOscillator();
      o.type = type;
      o.frequency.setValueAtTime(from, now + start);
      o.frequency.exponentialRampToValueAtTime(to, now + start + length);
      o.connect(g);
      source = o;
    }
    source.start(now + start);
    source.stop(now + start + length);
  };
  if (name === "whoosh") hit(0, 0.6, 0.8, 300, 4000, "noise");
  if (name === "pop") hit(0, 0.12, 0.8, 600, 120, "sine");
  if (name === "ding") hit(0, 1, 0.5, 1320, 1318, "sine");
  if (name === "boom") hit(0, 0.9, 1, 120, 30, "sine");
  if (name === "click") hit(0, 0.05, 0.7, 2000, 1500, "square");
  if (name === "riser") hit(0, 1.5, 0.4, 100, 1500, "sawtooth");
  if (name === "beep") hit(0, 0.25, 0.4, 880, 880, "square");
  if (name === "applause") for (let i = 0; i < 60; i++) hit(Math.random() * 1.5, 0.08, 0.5, 1500, 1200, "noise");
  if (name === "drum roll") for (let i = 0; i < 24; i++) hit(i * 0.05, 0.08, 0.3 + i / 40, 200, 150, "noise");
}

// each picture is downloaded once, kept, and retried if the photo site is busy
const pictureCache = new Map<string, string>();
async function keepPicture(url: string): Promise<string> {
  if (!url.startsWith("http")) return url;
  const saved = pictureCache.get(url);
  if (saved) return saved;
  for (let i = 0; i < 4; i++) {
    try {
      const res = await fetch(url);
      if (res.ok) {
        const local = URL.createObjectURL(await res.blob());
        pictureCache.set(url, local);
        return local;
      }
    } catch {
      // try again
    }
    await new Promise((ok) => setTimeout(ok, 4000 * (i + 1)));
  }
  return "";
}

function mediaElement(src: string, video: boolean): Promise<any> {
  return new Promise((ok) => {
    const el: any = document.createElement(video ? "video" : "img");
    el.crossOrigin = "anonymous";
    el.onerror = () => ok(null);
    if (video) {
      el.muted = true;
      el.loop = true;
      el.playsInline = true;
      el.onloadeddata = () => {
        el.play();
        ok(el);
      };
    } else el.onload = () => ok(el);
    el.src = src;
  });
}

function drawLayer(ctx: CanvasRenderingContext2D, W: number, H: number, layer: any, el: any, passed: number) {
  const anim = layer.anim ?? "none";
  const t = Math.min(1, passed / 500);
  const size = ((layer.size ?? 25) / 100) * W;
  let x = ((layer.x ?? 50) / 100) * W;
  let y = ((layer.y ?? 50) / 100) * H;
  if (anim === "slide") x -= (1 - t) * W;
  if (anim === "bounce") y -= Math.abs(Math.sin(passed / 250)) * 40;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate((((layer.rotate ?? 0) + (anim === "spin" ? passed / 10 : 0)) * Math.PI) / 180);
  const k = anim === "pop" ? t : anim === "pulse" ? 1 + 0.1 * Math.sin(passed / 200) : 1;
  ctx.scale(k, k);
  ctx.globalAlpha = (layer.opacity ?? 1) * (anim === "fade" ? t : 1);
  if (layer.blend && layer.blend !== "normal") ctx.globalCompositeOperation = layer.blend;
  let w = size;
  let h = size;
  if (layer.type === "emoji" || layer.type === "text") {
    ctx.font = `700 ${layer.type === "emoji" ? size : size / 4}px sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = layer.color ?? "#fff";
    if (layer.border && layer.border !== "none") {
      ctx.strokeStyle = layer.border;
      ctx.lineWidth = 6;
      ctx.strokeText(layer.content, 0, 0);
    }
    ctx.fillText(layer.content, 0, 0);
  } else if (el) {
    h = (w * (el.videoHeight || el.height)) / (el.videoWidth || el.width);
    if (layer.shape === "circle") h = w;
    ctx.beginPath();
    if (layer.shape === "circle") ctx.arc(0, 0, w / 2, 0, Math.PI * 2);
    else if (layer.shape === "rounded") ctx.roundRect(-w / 2, -h / 2, w, h, w * 0.1);
    else ctx.rect(-w / 2, -h / 2, w, h);
    ctx.save();
    ctx.clip();
    ctx.drawImage(layer.chroma && layer.chroma !== "none" ? removeScreen(el, layer.chroma) : el, -w / 2, -h / 2, w, h);
    ctx.restore();
    if (layer.border && layer.border !== "none") {
      ctx.strokeStyle = layer.border;
      ctx.lineWidth = 8;
      ctx.stroke();
    }
  }
  ctx.restore();
}

function ExtraControls({ plan, scene, look, lookScene }: { plan: any; scene: any; look: (v: any) => void; lookScene: (v: any) => void }) {
  const [whole, setWhole] = useState(false);
  const [text, setText] = useState("");
  const [draft, setDraft] = useState<any>({ x: 50, y: 30, size: 25, opacity: 1, rotate: 0, shape: "none", border: "none", anim: "none", color: "#ffffff" });
  const box: React.CSSProperties = { padding: 8, borderRadius: 8, background: "#23264a", color: "#e0e7ff", border: "1px solid #4f46e5" };
  const row: React.CSSProperties = { display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginTop: 10, fontSize: 12 };
  const pick = (label: string, value: any, options: string[], change: (v: string) => void) => (
    <label>
      {label}{" "}
      <select style={box} value={value} onChange={(e) => change(e.target.value)}>
        {options.map((o) => (
          <option key={o} value={o}>{o}</option>
        ))}
      </select>
    </label>
  );
  const range = (label: string, value: number, min: number, max: number, step: number, change: (v: number) => void) => (
    <label>
      {label} <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => change(Number(e.target.value))} />
    </label>
  );
  const add = (layer: any) => {
    const item = { ...draft, ...layer };
    if (whole) look({ layers: [...(plan.layers ?? []), item] });
    else lookScene({ layers: [...(scene.layers ?? []), item] });
  };
  const upload = (file?: File) => file && add({ type: file.type.startsWith("video/") ? "video" : "image", content: file.name, src: URL.createObjectURL(file) });
  const list = (layers: any[], update: (next: any[]) => void) =>
    layers.map((l, i) => (
      <div key={i} style={row}>
        {l.content}
        {range("X", l.x ?? 50, 0, 100, 1, (v) => update(layers.map((o, n) => (n === i ? { ...o, x: v } : o))))}
        {range("Y", l.y ?? 50, 0, 100, 1, (v) => update(layers.map((o, n) => (n === i ? { ...o, y: v } : o))))}
        {range("Size", l.size ?? 25, 5, 100, 1, (v) => update(layers.map((o, n) => (n === i ? { ...o, size: v } : o))))}
        <button style={box} onClick={() => update(layers.filter((_, n) => n !== i))}>Remove</button>
      </div>
    ));

  return (
    <div>
      <div style={row}>
        <b>Layers:</b>
        <label><input type="checkbox" checked={whole} onChange={(e) => setWhole(e.target.checked)} /> on every scene (logo / watermark)</label>
        <label>Picture, logo or video <input type="file" accept="image/*,video/*" onChange={(e) => upload(e.target.files?.[0])} /></label>
        <input style={box} placeholder="Emoji or watermark text" value={text} onChange={(e) => setText(e.target.value)} />
        <button style={box} onClick={() => text && add({ type: /\p{Extended_Pictographic}/u.test(text) ? "emoji" : "text", content: text })}>Add</button>
      </div>
      <div style={row}>
        {range("X", draft.x, 0, 100, 1, (v) => setDraft({ ...draft, x: v }))}
        {range("Y", draft.y, 0, 100, 1, (v) => setDraft({ ...draft, y: v }))}
        {range("Size", draft.size, 5, 100, 1, (v) => setDraft({ ...draft, size: v }))}
        {range("Opacity", draft.opacity, 0.1, 1, 0.05, (v) => setDraft({ ...draft, opacity: v }))}
        {range("Rotate", draft.rotate, -180, 180, 5, (v) => setDraft({ ...draft, rotate: v }))}
        {pick("Shape", draft.shape, ["none", "rounded", "circle"], (v) => setDraft({ ...draft, shape: v }))}
        {pick("Border", draft.border, ["none", "white", "black", "yellow", "red", "cyan"], (v) => setDraft({ ...draft, border: v }))}
        {pick("Animation", draft.anim, ["none", "fade", "pop", "slide", "spin", "pulse", "bounce"], (v) => setDraft({ ...draft, anim: v }))}
        <label>Text color <input type="color" value={draft.color} onChange={(e) => setDraft({ ...draft, color: e.target.value })} /></label>
      </div>
      {list(plan.layers ?? [], (layers) => look({ layers }))}
      {list(scene.layers ?? [], (layers) => lookScene({ layers }))}
      <div style={row}>
        <b>Audio (video):</b>
        {pick("Voice", plan.voiceName ?? "anushka", VOICES, (v) => look({ voiceName: v }))}
        {range("Voice speed", plan.voiceSpeed ?? 1, 0.7, 1.5, 0.05, (v) => look({ voiceSpeed: v }))}
        {pick("Music", plan.musicStyle ?? "auto", MUSIC, (v) => look({ musicStyle: v }))}
        {range("Fade in", plan.fadeIn ?? 1.5, 0, 5, 0.5, (v) => look({ fadeIn: v }))}
        {range("Fade out", plan.fadeOut ?? 1.5, 0, 5, 0.5, (v) => look({ fadeOut: v }))}
        {pick("Lower music under voice", plan.ducking ?? "off", ["off", "on"], (v) => look({ ducking: v }))}
      </div>
      <div style={row}>
        <b>Audio (this scene):</b>
        {range("Voice volume", scene.sceneVoice ?? 1, 0, 2, 0.1, (v) => lookScene({ sceneVoice: v }))}
        {range("Music volume", scene.sceneMusic ?? 1, 0, 2, 0.1, (v) => lookScene({ sceneMusic: v }))}
        {pick("Sound", scene.sound ?? "none", SOUNDS, (v) => lookScene({ sound: v }))}
        {pick("Second sound", scene.sound2 ?? "none", SOUNDS, (v) => lookScene({ sound2: v }))}
        {range("Sound volume", scene.soundVolume ?? 1, 0, 2, 0.1, (v) => lookScene({ soundVolume: v }))}
      </div>
    </div>
  );
}

// export sizes: [width, height] at 720p
const SHAPES: Record<string, [number, number]> = { "9:16": [720, 1280], "16:9": [1280, 720], "1:1": [720, 720], "4:5": [720, 900] };

function OutputControls({ plan, scene, look, lookScene }: { plan: any; scene: any; look: (v: any) => void; lookScene: (v: any) => void }) {
  const box: React.CSSProperties = { padding: 8, borderRadius: 8, background: "#23264a", color: "#e0e7ff", border: "1px solid #4f46e5" };
  const row: React.CSSProperties = { display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginTop: 10, fontSize: 12 };
  const pick = (label: string, value: any, options: any[], change: (v: string) => void) => (
    <label>
      {label}{" "}
      <select style={box} value={value} onChange={(e) => change(e.target.value)}>
        {options.map((o) => (
          <option key={o} value={o}>{o}</option>
        ))}
      </select>
    </label>
  );
  const number = (label: string, key: string) => (
    <label>
      {label} <input type="number" min={0} step={0.5} style={{ ...box, width: 70 }} value={scene[key] ?? 0} onChange={(e) => lookScene({ [key]: Number(e.target.value) })} />
    </label>
  );
  return (
    <div>
      {scene.isVideo && (
        <div style={row}>
          <b>Video clip:</b>
          {number("Start at (s)", "clipStart")}
          {number("End at (s, 0 = full)", "clipEnd")}
          {pick("Speed", scene.clipSpeed ?? 1, [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4], (v) => lookScene({ clipSpeed: Number(v) }))}
          {pick("Clip sound", scene.clipSound ?? "off", ["off", "on"], (v) => lookScene({ clipSound: v }))}
          {pick("Clip volume", scene.clipVolume ?? 1, [0.25, 0.5, 1, 1.5, 2], (v) => lookScene({ clipVolume: Number(v) }))}
          {pick("Repeat", scene.clipLoop ?? "on", ["on", "off"], (v) => lookScene({ clipLoop: v }))}
        </div>
      )}
      <div style={row}>
        <b>Export:</b>
        {pick("Shape", plan.aspectRatio ?? "9:16", Object.keys(SHAPES), (v) => look({ aspectRatio: v }))}
        {pick("Size", plan.resolution ?? "720p", ["480p", "720p", "1080p"], (v) => look({ resolution: v }))}
        {pick("Frames per second", plan.fps ?? 30, [24, 30, 60], (v) => look({ fps: Number(v) }))}
        {pick("Quality", plan.quality ?? "medium", ["low", "medium", "high"], (v) => look({ quality: v }))}
        {pick("Format", plan.format ?? "webm", ["webm", "mp4"], (v) => look({ format: v }))}
        <label>
          File name <input style={{ ...box, width: 130 }} value={plan.fileName ?? "amigo-video"} onChange={(e) => look({ fileName: e.target.value })} />
        </label>
      </div>
    </div>
  );
}

function MoreControls({ plan, scene, look, lookScene }: { plan: any; scene: any; look: (v: any) => void; lookScene: (v: any) => void }) {
  const box: React.CSSProperties = { padding: 8, borderRadius: 8, background: "#23264a", color: "#e0e7ff", border: "1px solid #4f46e5" };
  const row: React.CSSProperties = { display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginTop: 10, fontSize: 12 };
  const range = (label: string, key: string, min: number, max: number, step: number, fallback: number) => (
    <label>
      {label} <input type="range" min={min} max={max} step={step} value={scene[key] ?? fallback} onChange={(e) => lookScene({ [key]: Number(e.target.value) })} /> {scene[key] ?? fallback}
    </label>
  );
  const pick = (label: string, value: any, options: any[], change: (v: string) => void) => (
    <label>
      {label}{" "}
      <select style={box} value={value} onChange={(e) => change(e.target.value)}>
        {options.map((o) => (
          <option key={o} value={o}>{o}</option>
        ))}
      </select>
    </label>
  );
  const layers = (key: string, value: string) => {
    lookScene({ layers: (scene.layers ?? []).map((l: any) => ({ ...l, [key]: value })) });
  };
  const duplicate = () => {
    const i = plan.scenes.indexOf(scene);
    const copy = { ...scene, id: `${scene.id}-${Date.now()}` };
    look({ manual: true, scenes: [...plan.scenes.slice(0, i + 1), copy, ...plan.scenes.slice(i + 1)] });
  };
  return (
    <div>
      <div style={row}>
        <b>Crop %:</b>
        {range("Left", "cropLeft", 0, 40, 1, 0)}
        {range("Right", "cropRight", 0, 40, 1, 0)}
        {range("Top", "cropTop", 0, 40, 1, 0)}
        {range("Bottom", "cropBottom", 0, 40, 1, 0)}
      </div>
      <div style={row}>
        <b>Keyframes (start → end):</b>
        {range("Zoom from", "keyZoomFrom", 0.5, 3, 0.05, 1)}
        {range("to", "keyZoomTo", 0.5, 3, 0.05, 1)}
        {range("X from", "keyXFrom", -50, 50, 1, 0)}
        {range("to", "keyXTo", -50, 50, 1, 0)}
        {range("Y from", "keyYFrom", -50, 50, 1, 0)}
        {range("to", "keyYTo", -50, 50, 1, 0)}
        {range("Rotate from", "keyRotateFrom", -180, 180, 5, 0)}
        {range("to", "keyRotateTo", -180, 180, 5, 0)}
      </div>
      <div style={row}>
        <b>More:</b>
        {range("Freeze movement after (s, 0 = never)", "freezeAt", 0, 10, 0.5, 0)}
        {pick("Split screen", scene.split ?? "none", ["none", "top-bottom", "left-right"], (v) => lookScene({ split: v }))}
        {pick("Second picture from scene", scene.splitWith ?? 1, plan.scenes.map((_: any, i: number) => i + 1), (v) => lookScene({ splitWith: Number(v) }))}
        {pick("Layer green screen", scene.layers?.[0]?.chroma ?? "none", ["none", "green", "blue"], (v) => layers("chroma", v))}
        {pick("Layer blend", scene.layers?.[0]?.blend ?? "normal", ["normal", "multiply", "screen", "overlay"], (v) => layers("blend", v))}
        <button style={box} onClick={duplicate}>Duplicate scene</button>
      </div>
    </div>
  );
}

// removes a green or blue background from a picture or video frame
const keyCanvas = document.createElement("canvas");
function removeScreen(el: any, colour: string) {
  const w = 480;
  const h = Math.round((w * (el.videoHeight || el.height)) / (el.videoWidth || el.width));
  keyCanvas.width = w;
  keyCanvas.height = h;
  const c = keyCanvas.getContext("2d", { willReadFrequently: true })!;
  c.drawImage(el, 0, 0, w, h);
  const image = c.getImageData(0, 0, w, h);
  const d = image.data;
  const main = colour === "blue" ? 2 : 1;
  for (let i = 0; i < d.length; i += 4) {
    const others = Math.max(d[i + (main === 1 ? 0 : 1)], d[i + (main === 1 ? 2 : 0)]);
    if (d[i + main] > 80 && d[i + main] > others * 1.35) d[i + 3] = 0;
  }
  c.putImageData(image, 0, 0);
  return keyCanvas;
}

function Timeline({ plan, onChange }: { plan: any; onChange: (plan: any) => void }) {
  const [selected, setSelected] = useState(0);
  const [history, setHistory] = useState<any[]>([]);
  const scenes: any[] = plan.scenes ?? [];
  const index = Math.min(selected, scenes.length - 1);
  const scene = scenes[index];
  if (!scene) return null;
  const length = (s: any) => s.duration / (s.speed || 1);

  const save = (next: any[]) => {
    setHistory([...history.slice(-19), plan]);
    onChange({ ...plan, manual: true, scenes: next });
  };
  const change = (values: any) => save(scenes.map((s, i) => (i === index ? { ...s, ...values } : s)));
  const move = (step: number) => {
    const next = [...scenes];
    [next[index], next[index + step]] = [next[index + step], next[index]];
    save(next);
    setSelected(index + step);
  };
  const split = () => {
    const half = scene.duration / 2;
    const second = { ...scene, id: `${scene.id}-${Date.now()}`, duration: half, noVoice: true };
    save([...scenes.slice(0, index), { ...scene, duration: half }, second, ...scenes.slice(index + 1)]);
  };
  const undo = () => {
    onChange(history[history.length - 1]);
    setHistory(history.slice(0, -1));
  };

  const look = (values: any) => {
    setHistory([...history.slice(-19), plan]);
    onChange({ ...plan, ...values });
  };
  const lookScene = (values: any) => look({ scenes: scenes.map((s, i) => (i === index ? { ...s, ...values } : s)) });
  const own = (file?: File) => file && lookScene({ file: URL.createObjectURL(file), isVideo: file.type.startsWith("video/") });
  const pick = (label: string, value: any, options: any[], set: (v: string) => void) => (
    <label style={{ fontSize: 12 }}>
      {label}{" "}
      <select style={{ padding: 8, borderRadius: 6 }} value={value} onChange={(e) => set(e.target.value)}>
        {options.map((o) => (
          <option key={o} value={o}>{o}</option>
        ))}
      </select>
    </label>
  );
  const slider = (label: string, key: string, fallback: number, max: number) => (
    <label style={{ fontSize: 12 }}>
      {label} <input type="range" min={0} max={max} step={0.05} value={plan[key] ?? fallback} onChange={(e) => look({ [key]: Number(e.target.value) })} />
    </label>
  );
  const row: React.CSSProperties = { display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginTop: 10 };

  const button: React.CSSProperties = { padding: "10px 12px", borderRadius: 8, background: "#23264a", color: "#e0e7ff", border: "1px solid #4f46e5", fontWeight: 700, cursor: "pointer" };
  const total = scenes.reduce((sum, s) => sum + length(s), 0);

  return (
    <div style={{ margin: "16px 0", color: "#e4e4e7" }}>
      <b>Timeline: {total.toFixed(1)} seconds</b>
      <div style={{ display: "flex", gap: 4, overflowX: "auto", padding: "8px 0" }}>
        {scenes.map((s, i) => (
          <div key={s.id} onClick={() => setSelected(i)} style={{ flex: "0 0 auto", width: Math.max(56, length(s) * 14), border: i === index ? "3px solid #60a5fa" : "3px solid #3f3f46", borderRadius: 6, cursor: "pointer" }}>
            {s.isVideo ? (
              <video src={s.file} muted style={{ width: "100%", height: 64, objectFit: "cover", display: "block" }} />
            ) : (
              <img crossOrigin="anonymous" src={s.file} alt="" style={{ width: "100%", height: 64, objectFit: "cover", display: "block" }} />
            )}
            <div style={{ fontSize: 11, textAlign: "center" }}>{i + 1} · {length(s).toFixed(1)}s</div>
          </div>
        ))}
      </div>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        <button style={button} onClick={() => move(-1)} disabled={index === 0}>◀ Move</button>
        <button style={button} onClick={() => move(1)} disabled={index === scenes.length - 1}>Move ▶</button>
        <button style={button} onClick={() => change({ duration: Math.max(0.5, scene.duration - 0.5) })}>Shorter</button>
        <button style={button} onClick={() => change({ duration: scene.duration + 0.5 })}>Longer</button>
        <button style={button} onClick={split} disabled={scene.duration < 1}>Split</button>
        <button style={button} onClick={() => save(scenes.filter((_, i) => i !== index))} disabled={scenes.length === 1}>Delete</button>
        <select style={button} value={scene.speed || 1} onChange={(e) => change({ speed: Number(e.target.value) })}>
          {[0.5, 0.75, 1, 1.25, 1.5, 2].map((v) => (
            <option key={v} value={v}>Speed {v}x</option>
          ))}
        </select>
        <button style={button} onClick={undo} disabled={!history.length}>Undo</button>
      </div>
      <div style={row}>
        <b>This scene:</b>
        {pick("Sticker", scene.sticker ?? "none", ["none", "🔥", "😍", "😂", "🚀", "⭐", "❤️", "👉", "✅"], (v) => lookScene({ sticker: v }))}
        <label style={{ fontSize: 12 }}>My photo or video <input type="file" accept="image/*,video/*" onChange={(e) => own(e.target.files?.[0])} /></label>
      </div>
      <TextControls plan={plan} scene={scene} look={look} lookScene={lookScene} />
      <MoreControls plan={plan} scene={scene} look={look} lookScene={lookScene} />
      <OutputControls plan={plan} scene={scene} look={look} lookScene={lookScene} />
      <ExtraControls plan={plan} scene={scene} look={look} lookScene={lookScene} />
      <LookControls plan={plan} scene={scene} lookScene={lookScene} lookAll={(v) => look({ ...v, scenes: scenes.map((x) => ({ ...x, ...v })) })} />
      <div style={row}>
        <b>Sound:</b>
        {slider("Voice", "voiceVolume", 1, 2)}
        {slider("Music", "bgmVolume", 0.15, 1)}
        {pick("Fade in/out", plan.fade ?? "on", ["on", "off"], (v) => look({ fade: v }))}
      </div>
    </div>
  );
}

function VideoMaker({ plan }: { plan: any }) {
  const ref = React.useRef<HTMLCanvasElement>(null);
  const [status, setStatus] = useState("");
  const [url, setUrl] = useState("");
  const [music, setMusic] = useState<File | null>(null);
  const [tap, setTap] = useState<null | (() => void)>(null);
  const [credit, setCredit] = useState("");
  const [W, H] = SHAPES[plan.aspectRatio] ?? SHAPES["9:16"];
  const wide = W > H;
  const [cover, setCover] = useState("");
  const [type, setType] = useState("webm");

  async function make() {
    const ac = new AudioContext();
    ac.resume().catch(() => {});
    try {
      if (!plan.scenes?.length) throw new Error("No scenes. Grab images again, then build the edit plan.");
      setUrl("");
      setCredit("");
      setStatus("Loading images...");
      const images: any[] = [];
      const missing: number[] = [];
      for (let n = 0; n < plan.scenes.length; n++) {
        const s = plan.scenes[n];
        setStatus(`Loading pictures... ${n + 1} of ${plan.scenes.length}`);
        const src = s.isVideo ? s.file : await keepPicture(s.file);
        let el = src ? await mediaElement(src, !!s.isVideo) : null;
        if (!el) {
          missing.push(n + 1);
          el = document.createElement("canvas");
          el.width = 720;
          el.height = 1280;
          el.getContext("2d").fillStyle = "#1e1b4b";
          el.getContext("2d").fillRect(0, 0, 720, 1280);
        } else if (s.isVideo) el.pause();
        images.push(el);
      }
      if (missing.length === plan.scenes.length) throw new Error("No pictures could load. Wait 2 minutes and press Make Video again.");
      await Promise.race([Promise.all(Object.values(FONTS).map((f) => document.fonts.load(`700 40px "${f}"`))), new Promise((ok) => setTimeout(ok, 5000))]).catch(() => {});
      setStatus("Making voice...");
      const decode = (b64: string) => ac.decodeAudioData(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)).buffer);
      let failed = 0;
      let done = 0;
      const limit = <T,>(p: Promise<T>) =>
        Promise.race([p, new Promise<never>((_, no) => setTimeout(() => no(new Error("timeout")), 25000))]);
      const voices: (AudioBuffer | null)[] = [];
      for (let n = 0; n < plan.scenes.length; n += 3) {
        voices.push(...(await Promise.all(
        plan.scenes.slice(n, n + 3).map(async (s: any) => {
          try {
            const { data } = await limit(supabase.functions.invoke("fall-back-flow", { body: { action: "voice", text: s.caption, speaker: plan.voiceName ?? "anushka" } }));
            return await limit(decode(data.voice.audio_base64));
          } catch {
            failed++;
            return null;
          } finally {
            setStatus(`Making voice... ${++done} of ${plan.scenes.length}`);
          }
        })
        )));
      }
      const planned: number[] = plan.scenes.map((s: any) => s.duration / (s.speed || 1));
      const target = planned.reduce((x, y) => x + y, 0);
      const spoken = voices.reduce((x, v) => x + (v?.duration ?? 0), 0);
      const rate = Math.min(1.25, Math.max(1, spoken / target));
      const lengths = planned.map((d, i) => {
        const v = voices[i];
        if (plan.manual) return d;
        if (!v || failed) return Math.max(d, v ? v.duration / rate : 0);
        return spoken / rate <= target ? (target * v.duration) / spoken : v.duration / rate;
      });
      const out = ac.createMediaStreamDestination();
      const voiceGain = ac.createGain();
      voiceGain.gain.value = plan.voiceVolume ?? 1;
      voiceGain.connect(out);
      const musicGain = ac.createGain();
      const sceneMusic = ac.createGain();
      let bgm: AudioBufferSourceNode | null = null;
      let buffer: AudioBuffer | null = music ? await ac.decodeAudioData(await music.arrayBuffer()).catch(() => null) : null;
      if (!buffer) {
        setStatus("Making background music...");
        const style = plan.musicStyle ?? "auto";
        buffer = style === "none" ? null : await makeMusic(style === "auto" ? String(plan.overview ?? "") : style === "sad" ? "sad" : style);
        setCredit("made in your browser");
      }
      if (buffer) {
        bgm = ac.createBufferSource();
        bgm.buffer = buffer;
        bgm.loop = true;
        bgm.connect(musicGain).connect(sceneMusic).connect(out);
      }
      // if sound has not started, ask for one more tap, then continue with or without it
      const tryResume = () => Promise.race([ac.resume().catch(() => {}), new Promise((ok) => setTimeout(ok, 3000))]);
      await tryResume();
      if (ac.state !== "running") {
        setStatus("Pictures and voices are ready. Press Start recording.");
        await new Promise<void>((done) => setTap(() => () => {
          setTap(null);
          tryResume().then(() => done());
        }));
      }
      const silent = ac.state !== "running";
      const canvas = ref.current!;
      // effects are drawn at 720p, then copied to the export size
      const zoomOut = ({ "480p": 2 / 3, "720p": 1, "1080p": 1.5 } as any)[plan.resolution] ?? 1;
      const output = document.createElement("canvas");
      output.width = Math.round(W * zoomOut);
      output.height = Math.round(H * zoomOut);
      const outputCtx = output.getContext("2d")!;
      outputCtx.drawImage(canvas, 0, 0, output.width, output.height);
      setType(wantedType(plan.format));
      setCover("");
      let coverTaken = false;
      const ctx = canvas.getContext("2d")!;
      const stream = new MediaStream([...output.captureStream(plan.fps ?? 30).getVideoTracks(), ...(silent ? [] : out.stream.getAudioTracks())]);
      const wantMp4 = plan.format === "mp4" && MediaRecorder.isTypeSupported("video/mp4");
      const mime = wantMp4 ? "video/mp4" : "video/webm";
      const rates: any = { low: 2000000, medium: 5000000, high: 10000000 };
      const recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: rates[plan.quality] ?? rates.medium });
      const chunks: Blob[] = [];
      recorder.ondataavailable = (e) => chunks.push(e.data);
      recorder.onstop = () => {
        setUrl(URL.createObjectURL(new Blob(chunks, { type: mime })));
        setStatus(silent ? "Video ready, but without sound: your laptop did not start audio. Check that a speaker or headphone is selected in Windows, then restart Firefox." : missing.length ? `Video ready, but the picture for scene ${missing.join(", ")} did not load. Change it with Try another image or My photo, or wait and press Make Video again.` : failed ? `Video ready, but voice failed for ${failed} scene(s).` : "Video ready.");
        ac.close();
      };
      recorder.start();
      const volume = plan.bgmVolume ?? 0.15;
      const total = lengths.reduce((x, y) => x + y, 0);
      const t0 = ac.currentTime;
      const fadeIn = plan.fade === "off" ? 0 : Math.min(plan.fadeIn ?? 1.5, total / 2);
      const fadeOut = plan.fade === "off" ? 0 : Math.min(plan.fadeOut ?? 1.5, total / 2);
      musicGain.gain.setValueAtTime(fadeIn ? 0 : volume, t0);
      if (fadeIn) musicGain.gain.linearRampToValueAtTime(volume, t0 + fadeIn);
      if (fadeOut) {
        musicGain.gain.setValueAtTime(volume, t0 + total - fadeOut);
        musicGain.gain.linearRampToValueAtTime(0, t0 + total);
      }
      bgm?.start();
      const last = document.createElement("canvas");
      last.width = W;
      last.height = H;
      // the picture without any text, used as the start of the next transition
      const clean = document.createElement("canvas");
      clean.width = W;
      clean.height = H;
      setStatus("Recording... keep this tab open.");
      for (let i = 0; i < plan.scenes.length; i++) {
        const s = plan.scenes[i];
        const img = images[i];
        const ms = lengths[i] * 1000;
        const voice = voices[i];
        if (voice && !plan.scenes[i].noVoice) {
          const src = ac.createBufferSource();
          src.buffer = voice;
          src.playbackRate.value = rate * (plan.voiceSpeed ?? 1);
          const own = ac.createGain();
          own.gain.value = s.sceneVoice ?? 1;
          src.connect(own).connect(voiceGain);
          src.start();
          if (plan.manual) {
            let span = lengths[i];
            for (let k = i + 1; plan.scenes[k]?.noVoice; k++) span += lengths[k];
            src.stop(ac.currentTime + span);
          }
        }
        let clipAudio: GainNode | null = null;
        if (s.isVideo) {
          img.loop = (s.clipLoop ?? "on") === "on";
          img.currentTime = Math.min(s.clipStart ?? 0, Math.max(0, (img.duration || 1) - 0.1));
          img.playbackRate = s.clipSpeed ?? s.speed ?? 1;
          if (s.clipSound === "on" && !silent) {
            img.muted = false;
            clipAudio = ac.createGain();
            clipAudio.gain.value = s.clipVolume ?? 1;
            ac.createMediaElementSource(img).connect(clipAudio).connect(out);
          }
          await img.play().catch(() => {});
        }
        playSound(ac, out, s.sound, s.soundVolume ?? 1);
        playSound(ac, out, s.sound2, s.soundVolume ?? 1);
        const duck = plan.ducking === "on" && voices[i] ? 0.35 : 1;
        sceneMusic.gain.setTargetAtTime((s.sceneMusic ?? 1) * duck, ac.currentTime, 0.2);
        const layers: any[] = [...(plan.layers ?? []), ...(s.layers ?? [])];
        const elements = await Promise.all(layers.map((l) => (l.src ? mediaElement(l.src, l.type === "video") : null)));
        const start = performance.now();
        while (performance.now() - start < ms) {
          const passed = performance.now() - start;
          if (s.isVideo && s.clipEnd > (s.clipStart ?? 0) && img.currentTime >= s.clipEnd) {
            if (img.loop) img.currentTime = s.clipStart ?? 0;
            else img.pause();
          }
          drawScene(ctx, W, H, img, last, plan, s, i, passed, ms);
          if (s.split && s.split !== "none") {
            const other = images[(s.splitWith ?? 1) - 1] ?? img;
            const [x, y, wide, high] = s.split === "left-right" ? [W / 2, 0, W / 2, H] : [0, H / 2, W, H / 2];
            const fit = Math.max(wide / (other.videoWidth || other.width), high / (other.videoHeight || other.height));
            const ow = (other.videoWidth || other.width) * fit;
            const oh = (other.videoHeight || other.height) * fit;
            ctx.save();
            ctx.beginPath();
            ctx.rect(x, y, wide, high);
            ctx.clip();
            ctx.drawImage(other, x + (wide - ow) / 2, y + (high - oh) / 2, ow, oh);
            ctx.fillStyle = "#fff";
            ctx.fillRect(x, y, s.split === "left-right" ? 4 : W, s.split === "left-right" ? H : 4);
            ctx.restore();
          }
          clean.getContext("2d")!.drawImage(canvas, 0, 0);
          ctx.textAlign = "center";
          if (s.sticker && s.sticker !== "none") {
            ctx.font = "140px sans-serif";
            ctx.textBaseline = "alphabetic";
            ctx.fillStyle = "#fff";
            ctx.fillText(s.sticker, W * 0.78, H * 0.22);
          }
          layers.forEach((l, n) => drawLayer(ctx, W, H, l, elements[n], passed));
          const caption = captionStyle(plan, s);
          if (caption.show) drawText(ctx, W, H, String(s.caption || ""), caption, passed, ms);
          for (const title of [...(plan.titles ?? []), ...(s.titles ?? [])]) {
            drawText(ctx, W, H, title.text, { bold: "on", align: "center", outline: "black", shadow: "on", ...title }, passed, ms);
          }
          outputCtx.drawImage(canvas, 0, 0, output.width, output.height);
          if (!coverTaken && i === 0 && passed > Math.min(1000, ms / 2)) {
            coverTaken = true;
            setCover(output.toDataURL("image/png"));
          }
          await new Promise(requestAnimationFrame);
        }
        if (s.isVideo) img.pause();
        clipAudio?.disconnect();
        last.getContext("2d")!.drawImage(clean, 0, 0);
      }
      recorder.stop();
    } catch (e: any) {
      setStatus(e.message);
    }
  }

  return (
    <div style={{ margin: "16px 0" }}>
      <p style={{ color: "#d4d4d8" }}>
        Music (optional): <input type="file" accept="audio/*" onChange={(e) => setMusic(e.target.files?.[0] ?? null)} />
      </p>
      <button onClick={make} style={{ padding: "12px 20px", borderRadius: 8, fontWeight: 700, cursor: "pointer" }}>
        Make Video
      </button>
      <p style={{ color: "#d4d4d8" }}>{status}</p>
      {tap && (
        <button onClick={tap} style={{ padding: "12px 20px", borderRadius: 8, fontWeight: 700, cursor: "pointer", marginBottom: 10 }}>
          Start recording
        </button>
      )}
      {credit && <p style={{ fontSize: 11, color: "#a1a1aa" }}>Music: {credit}</p>}
      <canvas ref={ref} width={W} height={H} style={{ width: "100%", maxWidth: wide ? 480 : 270, display: url ? "none" : "block" }} />
      {url && (
        <>
          <video src={url} controls style={{ width: "100%", maxWidth: wide ? 480 : 270 }} />
          <p><a href={url} download={`${plan.fileName || "amigo-video"}.${type}`} style={{ color: "#60a5fa" }}>Download video ({type})</a></p>
          {plan.format === "mp4" && type !== "mp4" && <p style={{ fontSize: 12, color: "#fbbf24" }}>This browser cannot record MP4, so the file is WebM. Try Chrome or Edge.</p>}
          {cover && <p><a href={cover} download={`${plan.fileName || "amigo-video"}-cover.png`} style={{ color: "#60a5fa" }}>Download cover picture</a></p>}
        </>
      )}
    </div>
  );
}

export default function App() {
  const [mode, setMode] = useState<Mode>("create");
  const [loading, setLoading] = useState<string | null>(null);
  const [stage, setStage] = useState("");
  const [step, setStep] = useState(0);
  const scriptPart = React.useRef<{ key: string; script: any } | null>(null);
  const mediaPart = React.useRef<{ script: any; list: any[] } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [projectId, setProjectId] = useState<string | null>(null);
  const [topic, setTopic] = useState("");
  const [language, setLanguage] = useState("English");
  const [aspectRatio, setAspectRatio] = useState<"9:16" | "16:9">("9:16");
  const [duration, setDuration] = useState(30);

  const [scriptData, setScriptData] = useState<ScriptResult | null>(null);
  const [mediaData, setMediaData] = useState<SceneMediaResult[] | null>(null);
  const [editPlan, setEditPlan] = useState<any>(null);
  const [researchData, setResearchData] = useState<any>(null);

  const [editCommand, setEditCommand] = useState("");
  const chatHistory = React.useRef<any[]>([]);

  async function ensureProject(targetMode: Mode, currentTopic: string) {
    const id = crypto.randomUUID();
    const { error: dbErr } = await supabase
      .from("amigo_projects")
      .insert({ id, mode: targetMode, topic: currentTopic, status: "started" });
    if (dbErr) throw new Error(dbErr.message);
    setProjectId(id);
    return id;
  }

  async function handleGenerateScript() {
    if (!topic.trim()) return;
    setError(null);
    setStage("script");
    setStep(0);
    setLoading("Writing script (Wikipedia → Web Search)...");
    setMediaData(null);
    setEditPlan(null);
    try {
      const id = await ensureProject("create", topic.trim());
      const key = JSON.stringify([topic.trim(), language, duration]);
      let done: any = scriptPart.current?.key === key ? scriptPart.current.script : undefined;
      for (;;) {
        const res = await call("studio-flow", { action: "script", parts: true, done, projectId: id, topic: topic.trim(), language, aspectRatio, duration });
        done = res.script;
        scriptPart.current = { key, script: done };
        setScriptData(done as ScriptResult);
        if (res.complete) break;
        setLoading(`Writing script... ${done.scenes.length} of ${res.count} scenes`);
      }
      scriptPart.current = null;
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(null);
    }
  }

  async function handleProceedToMedia() {
    if (!scriptData) return;
    setError(null);
    setStage("media");
    setLoading("Searching Openverse, Pixabay, Wikipedia and Wikimedia...");
    try {
      const all: any[] = (scriptData as any).scenes;
      const list: any[] = mediaPart.current?.script === scriptData ? [...mediaPart.current.list] : [];
      while (list.length < all.length) {
        setLoading(`Finding pictures... ${list.length} of ${all.length} scenes`);
        const data = await call("media-flow", { action: "media", script: { ...(scriptData as any), scenes: all.slice(list.length, list.length + 3) } });
        list.push(...data.media);
        mediaPart.current = { script: scriptData, list: [...list] };
        setMediaData([...list] as SceneMediaResult[]);
        setStep(1);
      }
      mediaPart.current = null;
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(null);
    }
  }

  async function handleProceedToEditPlan() {
    if (!scriptData || !mediaData) return;
    setError(null);
    setStage("plan");
    setLoading("Building FFmpeg edit plan...");
    try {
      const media = mediaData as any[];
      let plan: any = {
        aspectRatio,
        fps: 30,
        overview: (scriptData as any).style ?? "",
        scenes: (scriptData as any).scenes.flatMap((s: any) => {
          const m = media.find((x) => x.sceneId === s.id)?.matches?.[0];
          if (!m) return [];
          return [{ id: s.id, file: m.url, isImage: true, start: 0, duration: s.duration, caption: s.dialogue, explanation: `While the voice says “${s.dialogue}”, the screen shows: ${s.visualHint}.` }];
        }),
      };
      try {
        setLoading("AI editor is studying your topic and choosing edits...");
        const all: any[] = (scriptData as any).scenes;
        let concept = "";
        for (let n = 0; n < plan.scenes.length; n += 12) {
          const part = plan.scenes.slice(n, n + 12);
          const data = await call("auto-edit", {
            topic: topic.trim(),
            style: (scriptData as any).style,
            concept,
            scenes: part.map((s: any) => ({ id: s.id, dialogue: s.caption, picture: all.find((x) => x.id === s.id)?.visualHint })),
          }, 2);
          if (!concept) {
            concept = data.concept;
            plan = { ...plan, ...data.video, ducking: "on", overview: data.concept };
          }
          plan.scenes = plan.scenes.map((s: any) => {
            const choice = data.scenes.find((x: any) => x.id === String(s.id));
            if (!choice || !part.some((x: any) => x.id === s.id)) return s;
            const used = Object.entries(choice.edits).filter(([, v]) => v !== "none" && v !== "normal").map(([k, v]) => `${k}: ${v}`);
            if (choice.sticker !== "none") used.push(`sticker: ${choice.sticker}`);
            if (choice.title) used.push(`title: ${choice.title}`);
            return {
              ...s,
              ...choice.edits,
              sticker: choice.sticker,
              titles: choice.title ? [{ text: choice.title, place: "top", size: 64, font: plan.captionFont ?? "bold display", color: "white", animIn: "pop", animOut: "fade" }] : [],
              explanation: `${choice.reason} (${used.join(", ")})`,
            };
          });
        }
      } catch {
        setError("The AI editor was busy, so this is a simple plan. Press Build Final Edit Plan again for smart edits.");
      }
      if (/edit|style|transition|caption|subtitle|title|font|filter|zoom|fade|slide|music|sticker|speed|colou?r/i.test(topic)) {
        setLoading("Applying your editing style...");
        try {
          const styled = await call("edit-chat", { plan, command: `This is my original video request. Apply only the editing instructions in it (transitions, movement, captions, filter, sound, speed, stickers, aspect ratio). Ignore what the video is about. Request: ${topic.trim()}` }, 1);
          plan = styled.plan;
          if (styled.plan.aspectRatio) setAspectRatio(styled.plan.aspectRatio);
        } catch {
          // no editing instructions in the request
        }
      }
      setEditPlan(plan);
      setStep(2);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(null);
    }
  }

  async function handleApplyEditCommand() {
    if (!editPlan || !editCommand.trim()) return;
    setError(null);
    setStage("chat");
    setLoading("Applying edit command...");
    try {
      if (/^undo$/i.test(editCommand.trim())) {
        const previous = chatHistory.current.pop();
        if (!previous) throw new Error("Nothing to undo.");
        setEditPlan(previous);
      } else {
        const text = editCommand.trim();
        const extra = /crop|keyframe|freeze|split ?screen|green|chroma|blue screen|blend|duplicate|clip|trim|export|resolution|1080|720|480|fps|frames|quality|mp4|webm|square|4:5|1:1|file ?name|layer|logo|watermark|emoji|picture|voice|music|sound|drum|beat|volume|fade (in|out)|mute|whoosh|pop|ding|boom|click|riser|applause|beep|duck/i.test(text);
        let plan: any = editPlan;
        let failure = "";
        let cannot = "";
        let extraDone = 0;
        try {
          const data = await call("edit-chat", { plan, command: text.replace(/split[ -]?screen/gi, "side by side view") }, 1);
          plan = data.plan;
          cannot = data.cannot;
        } catch (e: any) {
          failure = e.message;
        }
        if (extra) {
          const data = await call("edit-extra", { plan, command: text }, 2);
          plan = data.plan;
          extraDone = data.done;
        }
        if (failure && !extraDone) throw new Error(failure);
        chatHistory.current.push(editPlan);
        setEditPlan(plan);
        if (plan.aspectRatio !== (editPlan as any).aspectRatio) setAspectRatio(plan.aspectRatio);
        if (cannot && !extraDone) setError(`Done, but I could not do this: ${cannot}`);
      }
      setEditCommand("");
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(null);
    }
  }

  async function handleDevelopResearch() {
    if (!topic.trim()) return;
    setError(null);
    setStage("develop");
    setLoading("Researching topic & gathering reference media...");
    try {
      const id = await ensureProject("develop", topic.trim());
      const res = await callFallBackFlow({
        action: "develop",
        projectId: id,
        topic: topic.trim(),
      });
      setResearchData(res.research);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(null);
    }
  }

  const cardStyle: React.CSSProperties = {
    background: "linear-gradient(160deg, #15162b, #101119)",
    border: "1px solid #2e3159",
    boxShadow: "0 8px 24px rgba(0,0,0,0.35)",
    borderRadius: 16,
    padding: 20,
    marginBottom: 16,
  };

  const inputStyle: React.CSSProperties = {
    width: "100%",
    background: "#0a0a0c",
    border: "1px solid #2c2c33",
    borderRadius: 8,
    padding: "10px 12px",
    color: "#f4f4f5",
    fontSize: 14,
  };

  const primaryBtn: React.CSSProperties = {
    background: "linear-gradient(90deg, #6366f1, #a855f7, #ec4899)",
    color: "#fff",
    border: "none",
    borderRadius: 8,
    padding: "10px 16px",
    fontWeight: 600,
    cursor: "pointer",
  };

  const secondaryBtn: React.CSSProperties = {
    background: "#0e3a47",
    color: "#a5f3fc",
    border: "1px solid #22d3ee",
    borderRadius: 8,
    padding: "10px 16px",
    fontWeight: 500,
    cursor: "pointer",
  };

  const note = (at: string) =>
    stage !== at ? null : loading ? (
      <div style={{ margin: "12px 0", padding: "12px 14px", borderRadius: 10, background: "#1e1b4b", border: "1px solid #6366f1", color: "#c7d2fe", fontSize: 13, display: "flex", gap: 10, alignItems: "center" }}>
        <span style={{ width: 14, height: 14, borderRadius: "50%", border: "2px solid #6366f1", borderTopColor: "#22d3ee", animation: "spin 0.8s linear infinite", flex: "0 0 auto" }} />
        {loading}
      </div>
    ) : error ? (
      <div style={{ margin: "12px 0", padding: "12px 14px", borderRadius: 10, background: "#2a0f16", border: "1px solid #f43f5e", color: "#fecdd3", fontSize: 13 }}>{error}</div>
    ) : null;

  return (
    <div style={{ minHeight: "100vh", background: "radial-gradient(circle at top, #1b1740, #0a0a12 60%)", color: "#f4f4f5", fontFamily: "system-ui, sans-serif", padding: 20 }}>
      <div style={{ maxWidth: 820, margin: "0 auto" }}>
        <header style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 24 }}>
          <div>
            <style>{FONT_CSS + "@keyframes spin { to { transform: rotate(360deg) } } @keyframes slidein { from { opacity: 0; transform: translateX(40px) } to { opacity: 1; transform: none } } h2 { color: #a5b4fc } button:disabled { opacity: 0.5 }"}</style>
            <h1 style={{ margin: 0, fontSize: 28, background: "linear-gradient(90deg, #22d3ee, #a855f7, #ec4899)", WebkitBackgroundClip: "text", color: "transparent" }}>AmiGo</h1>
            <p style={{ margin: "4px 0 0", fontSize: 13, color: "#a1a1aa" }}>
              AI Video Studio · Connected to <code style={{ color: "#d4d4d8" }}>studio-flow</code>
            </p>
          </div>
          {projectId && (
            <span style={{ fontSize: 11, color: "#71717a", border: "1px solid #26262b", padding: "4px 8px", borderRadius: 6 }}>
              Project active
            </span>
          )}
        </header>

        <div style={{ display: "flex", gap: 8, marginBottom: 20, flexWrap: "wrap" }}>
          {(["create", "edit", "develop"] as Mode[]).map((m) => (
            <button
              key={m}
              onClick={() => setMode(m)}
              style={{
                padding: "9px 16px",
                borderRadius: 999,
                border: mode === m ? "1px solid #a855f7" : "1px solid #2e3159",
                background: mode === m ? "linear-gradient(90deg, #6366f1, #a855f7)" : "#15162b",
                color: mode === m ? "#fff" : "#a5b4fc",
                fontWeight: 600,
                fontSize: 13,
                cursor: "pointer",
              }}
            >
              {m === "create" && "1. Create Video"}
              {m === "edit" && "2. Edit Video"}
              {m === "develop" && "3. Develop Video"}
            </button>
          ))}
        </div>

        {mode === "create" && (
          <div>
            <div style={{ display: "flex", gap: 6, position: "sticky", top: 0, zIndex: 20, padding: "8px 0", background: "#0f0e1f" }}>
              {["1. Script", "2. Pictures", "3. Edit & Video"].map((label, n) => {
                const ready = n === 0 || (n === 1 ? !!mediaData : !!editPlan);
                return (
                  <button key={label} disabled={!ready} onClick={() => setStep(n)} style={{ flex: 1, padding: "12px 6px", borderRadius: 10, fontWeight: 700, cursor: ready ? "pointer" : "default", border: "1px solid #4f46e5", background: step === n ? "linear-gradient(90deg, #6366f1, #a855f7)" : "#15162b", color: "#fff" }}>
                    {label}
                  </button>
                );
              })}
            </div>
            <div style={{ ...cardStyle, display: step === 0 ? "block" : "none", animation: "slidein 0.35s ease" }}>
              <h2 style={{ margin: "0 0 12px", fontSize: 15 }}>Step 1: Describe Your Video</h2>
              <input
                style={{ ...inputStyle, marginBottom: 12 }}
                placeholder="Topic and editing style, e.g. AI in 2027, fade transitions, big yellow captions"
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
              />
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
                <select
                  style={{ ...inputStyle, width: "auto" }}
                  value={language}
                  onChange={(e) => setLanguage(e.target.value)}
                >
                  <option>English</option>
                  <option>Telugu</option>
                  <option>Kannada</option>
                  <option>Hindi</option>
                  <option>Tamil</option>
                </select>
                <select
                  style={{ ...inputStyle, width: "auto" }}
                  value={aspectRatio}
                  onChange={(e) => setAspectRatio(e.target.value as "9:16" | "16:9")}
                >
                  <option value="9:16">9:16 (Shorts)</option>
                  <option value="16:9">16:9 (YouTube)</option>
                </select>
                <label style={{ color: "#d4d4d8" }}>
                  Seconds{" "}
                  <input
                    type="number"
                    min={10}
                    max={600}
                    style={{ ...inputStyle, width: 90 }}
                    value={duration}
                    onChange={(e) => setDuration(Number(e.target.value))}
                  />
                </label>
                <button style={primaryBtn} onClick={handleGenerateScript} disabled={!!loading}>
                  Generate Script
                </button>
              </div>
{note("script")}
            </div>

            {scriptData && (
              <div style={{ ...cardStyle, display: step === 0 ? "block" : "none", animation: "slidein 0.35s ease" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
                  <h2 style={{ margin: 0, fontSize: 15 }}>AI 1 Script: {scriptData.title}</h2>
                  <span style={{ fontSize: 11, color: "#a1a1aa" }}>Source: {scriptData.researchSource}</span>
                </div>
                <div style={{ display: "grid", gap: 8, marginBottom: 14 }}>
                  <div style={{ fontSize: 13, color: "#d4d4d8" }}><b>Video style:</b> {(scriptData as any).style}</div>
                  {(scriptData.scenes ?? []).map((s) => (
                    <div key={s.id} style={{ background: "#0a0a0c", border: "1px solid #222227", borderRadius: 8, padding: 10 }}>
                      <div style={{ fontSize: 11, color: "#a1a1aa", marginBottom: 4 }}>
                        {s.start}s – {s.end}s · {s.topic}
                      </div>
                      <div style={{ fontSize: 13 }}><b>Dialogue:</b> {s.dialogue}</div>
                      <div style={{ fontSize: 12, color: "#a1a1aa", marginTop: 4 }}><b>Picture:</b> {(s as any).visualHint}</div>
                    </div>
                  ))}
                </div>
                <button style={primaryBtn} onClick={handleProceedToMedia} disabled={!!loading}>
                  Proceed → Grab Images & Videos (AI 2)
                </button>
{note("media")}
              </div>
            )}

            {mediaData && (
              <div style={{ ...cardStyle, display: step === 1 ? "block" : "none", animation: "slidein 0.35s ease" }}>
                {note("media")}
                <h2 style={{ margin: "0 0 12px", fontSize: 15 }}>AI 2 Grabbed Media</h2>
                <div style={{ display: "grid", gap: 10, marginBottom: 14 }}>
                  {mediaData.map((item) => (
                    <div key={item.sceneId} style={{ background: "#0a0a0c", border: "1px solid #222227", borderRadius: 8, padding: 10 }}>
                      <div style={{ fontSize: 12, color: "#a1a1aa", marginBottom: 6 }}>
                        Scene {item.sceneId} · Query: {item.query}
                      </div>
                      <SceneImage
                        item={item}
                        scene={scriptData?.scenes?.find((x) => x.id === item.sceneId)}
                        style={(scriptData as any)?.style ?? ""}
                        onChange={(matches) => {
                          setMediaData((list: any) => list.map((x: any) => (x.sceneId === item.sceneId ? { ...x, matches } : x)));
                          setEditPlan(null);
                        }}
                      />
                    </div>
                  ))}
                </div>
                <button style={primaryBtn} onClick={handleProceedToEditPlan} disabled={!!loading}>
                  Proceed → Build Final Edit Plan (AI 3)
                </button>
{note("plan")}
              </div>
            )}

            {editPlan && (
              <div style={{ ...cardStyle, display: step === 2 ? "block" : "none", animation: "slidein 0.35s ease" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
                  <h2 style={{ margin: 0, fontSize: 15 }}>AI 3 Edit Plan Ready</h2>
                  <button style={secondaryBtn} onClick={() => setMode("edit")}>
                    Open in Full Edit Video →
                  </button>
                </div>
                <div style={{ fontSize: 13, color: "#d4d4d8", marginBottom: 12 }}>
                  <p>{editPlan.overview}</p>
                  {(editPlan.scenes ?? []).map((s: any, i: number) => (
                    <p key={s.id}>
                      <b>Scene {i + 1} ({Math.round(s.duration / (s.speed || 1))} seconds):</b> {s.explanation || s.caption}
                    </p>
                  ))}
                </div>
                <Timeline plan={editPlan} onChange={setEditPlan} />
<VideoMaker plan={editPlan} />

                <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
                  <input
                    style={inputStyle}
                    placeholder='Quick edit here: "cut last 10 seconds" or "set bgm volume 0.3"'
                    value={editCommand}
                    onChange={(e) => setEditCommand(e.target.value)}
                  />
                  <button style={primaryBtn} onClick={handleApplyEditCommand} disabled={!!loading}>
                    Apply
                  </button>
                </div>
{note("chat")}
                              </div>
            )}
          </div>
        )}

        {mode === "edit" && (
          <div style={cardStyle}>
            <h2 style={{ margin: "0 0 10px", fontSize: 15 }}>Edit Video Workspace</h2>
            <p style={{ margin: "0 0 14px", fontSize: 13, color: "#a1a1aa" }}>
              {editPlan
                ? `Loaded current project (${editPlan.scenes?.length ?? 0} scenes, ${editPlan.aspectRatio}).`
                : "No project loaded yet. Generate one in Create Video or upload your own clips."}
            </p>

            <div style={{ display: "flex", gap: 8, marginBottom: 14 }}>
              <input
                style={inputStyle}
                placeholder='Tell AI: "cut last 10 seconds", "make speed 1.2x", "switch to 16:9"'
                value={editCommand}
                onChange={(e) => setEditCommand(e.target.value)}
              />
              <button style={primaryBtn} onClick={handleApplyEditCommand} disabled={!editPlan || !!loading}>
                Update Plan
              </button>
            </div>
{note("chat")}

            {editPlan && (
              <>
              <Timeline plan={editPlan} onChange={setEditPlan} />
<VideoMaker plan={editPlan} />
              <div style={{ fontSize: 13, color: "#d4d4d8", marginBottom: 12 }}>
                  <p>{editPlan.overview}</p>
                  {(editPlan.scenes ?? []).map((s: any, i: number) => (
                    <p key={s.id}>
                      <b>Scene {i + 1} ({Math.round(s.duration / (s.speed || 1))} seconds):</b> {s.explanation || s.caption}
                    </p>
                  ))}
                </div>
              </>
            )}
          </div>
        )}

        {mode === "develop" && (
          <div>
            <div style={cardStyle}>
              <h2 style={{ margin: "0 0 12px", fontSize: 15 }}>Research & Creator Kit</h2>
              <div style={{ display: "flex", gap: 8 }}>
                <input
                  style={inputStyle}
                  placeholder="e.g., Alexander in India"
                  value={topic}
                  onChange={(e) => setTopic(e.target.value)}
                />
                <button style={primaryBtn} onClick={handleDevelopResearch} disabled={!!loading}>
                  Research
                </button>
              </div>
{note("develop")}
            </div>

            {researchData && (
              <div style={cardStyle}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
                  <h2 style={{ margin: 0, fontSize: 16 }}>{researchData.title}</h2>
                  <span style={{ fontSize: 11, color: "#a1a1aa" }}>Source: {researchData.researchSource}</span>
                </div>
                <p style={{ fontSize: 13, color: "#d4d4d8", lineHeight: 1.5 }}>{researchData.summary}</p>
                <h3 style={{ fontSize: 13, margin: "14px 0 6px", color: "#a1a1aa" }}>Key Facts</h3>
                <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13, lineHeight: 1.6 }}>
                  {(researchData.keyFacts ?? []).map((f: string, idx: number) => (
                    <li key={idx}>{f}</li>
                  ))}
                </ul>
                <h3 style={{ fontSize: 13, margin: "14px 0 8px", color: "#a1a1aa" }}>Reference Media Kit</h3>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  {(researchData.mediaKit ?? []).flatMap((group: any) =>
                    (group.matches ?? []).map((m: any, i: number) => (
                      <a
                        key={`${group.query}-${i}`}
                        href={m.url}
                        target="_blank"
                        rel="noreferrer"
                        style={{ fontSize: 11, color: "#e4e4e7", background: "#18181b", border: "1px solid #2e2e34", padding: "5px 10px", borderRadius: 6, textDecoration: "none" }}
                      >
                        {group.query} · {m.source}
                      </a>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
