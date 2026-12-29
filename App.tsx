import React, { useState } from "react";
import { supabase, callFallBackFlow } from "./supabase";
import { runScriptWriter, ScriptResult } from "./script";
import { runMediaGrabber, SceneMediaResult } from "./media";

type Mode = "create" | "edit" | "develop";

async function makeMusic(mood: string): Promise<AudioBuffer> {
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
        <img src={current.url} alt="Picture did not load. Try another." style={{ width: 200, borderRadius: 6, display: "block" }} />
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
              <img src={s.file} alt="" style={{ width: "100%", height: 64, objectFit: "cover", display: "block" }} />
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
        {pick("Transition", scene.transition ?? "cut", ["cut", "fade", "slide", "zoom"], (v) => lookScene({ transition: v }))}
        {pick("Movement", scene.motion ?? "zoom in", ["zoom in", "zoom out", "move left", "move right", "still"], (v) => lookScene({ motion: v }))}
        {pick("Sticker", scene.sticker ?? "none", ["none", "🔥", "😍", "😂", "🚀", "⭐", "❤️", "👉", "✅"], (v) => lookScene({ sticker: v }))}
        <label style={{ fontSize: 12 }}>My photo or video <input type="file" accept="image/*,video/*" onChange={(e) => own(e.target.files?.[0])} /></label>
      </div>
      <div style={row}>
        <b>Captions:</b>
        {pick("Show", plan.captions ?? "on", ["on", "off"], (v) => look({ captions: v }))}
        {pick("Size", plan.captionSize ?? "medium", ["small", "medium", "large"], (v) => look({ captionSize: v }))}
        {pick("Color", plan.captionColor ?? "white", ["white", "yellow", "cyan", "lime", "pink"], (v) => look({ captionColor: v }))}
        {pick("Place", plan.captionPlace ?? "bottom", ["top", "middle", "bottom"], (v) => look({ captionPlace: v }))}
      </div>
      <div style={row}>
        <b>Filter:</b>
        {pick("Style", plan.filter ?? "normal", ["normal", "black and white", "warm", "cool", "vivid"], (v) => look({ filter: v }))}
        {slider("Brightness", "brightness", 1, 1.6)}
      </div>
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
  const [credit, setCredit] = useState("");
  const wide = plan.aspectRatio === "16:9";
  const W = wide ? 1280 : 720;
  const H = wide ? 720 : 1280;

  async function make() {
    const ac = new AudioContext();
    ac.resume().catch(() => {});
    try {
      if (!plan.scenes?.length) throw new Error("No scenes. Grab images again, then build the edit plan.");
      setUrl("");
      setCredit("");
      setStatus("Loading images...");
      const images: any[] = await Promise.all(plan.scenes.map((s: any) => new Promise<any>((ok, fail) => {
        const el: any = document.createElement(s.isVideo ? "video" : "img");
        el.crossOrigin = "anonymous";
        el.onerror = () => fail(new Error("A picture or clip could not load"));
        if (s.isVideo) {
          el.muted = true;
          el.loop = true;
          el.playsInline = true;
          el.preload = "auto";
          el.onloadeddata = () => ok(el);
        } else el.onload = () => ok(el);
        el.src = s.file;
      })));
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
            const { data } = await limit(supabase.functions.invoke("fall-back-flow", { body: { action: "voice", text: s.caption, speaker: "anushka" } }));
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
      let bgm: AudioBufferSourceNode | null = null;
      let buffer: AudioBuffer | null = music ? await ac.decodeAudioData(await music.arrayBuffer()).catch(() => null) : null;
      if (!buffer) {
        setStatus("Making background music...");
        buffer = await makeMusic(String(plan.overview ?? ""));
        setCredit("made in your browser");
      }
      if (buffer) {
        bgm = ac.createBufferSource();
        bgm.buffer = buffer;
        bgm.loop = true;
        bgm.connect(musicGain).connect(out);
      }
      const canvas = ref.current!;
      const ctx = canvas.getContext("2d")!;
      const stream = new MediaStream([...canvas.captureStream(30).getVideoTracks(), ...out.stream.getAudioTracks()]);
      const recorder = new MediaRecorder(stream, { mimeType: "video/webm" });
      const chunks: Blob[] = [];
      recorder.ondataavailable = (e) => chunks.push(e.data);
      recorder.onstop = () => {
        setUrl(URL.createObjectURL(new Blob(chunks, { type: "video/webm" })));
        setStatus(failed ? `Video ready, but voice failed for ${failed} scene(s).` : "Video ready.");
        ac.close();
      };
      recorder.start();
      const volume = plan.bgmVolume ?? 0.15;
      const total = lengths.reduce((x, y) => x + y, 0);
      const t0 = ac.currentTime;
      if (plan.fade !== "off" && total > 3) {
        musicGain.gain.setValueAtTime(0, t0);
        musicGain.gain.linearRampToValueAtTime(volume, t0 + 1.5);
        musicGain.gain.setValueAtTime(volume, t0 + total - 1.5);
        musicGain.gain.linearRampToValueAtTime(0, t0 + total);
      } else musicGain.gain.value = volume;
      bgm?.start();
      const last = document.createElement("canvas");
      last.width = W;
      last.height = H;
      await Promise.race([ac.resume(), new Promise((ok) => setTimeout(ok, 2000))]);
      if (ac.state !== "running") throw new Error("Your browser blocked sound. Allow autoplay for this site, then press Make Video again.");
      setStatus("Recording... keep this tab open.");
      for (let i = 0; i < plan.scenes.length; i++) {
        const s = plan.scenes[i];
        const img = images[i];
        const ms = lengths[i] * 1000;
        const voice = voices[i];
        if (voice && !plan.scenes[i].noVoice) {
          const src = ac.createBufferSource();
          src.buffer = voice;
          src.playbackRate.value = rate;
          src.connect(voiceGain);
          src.start();
          if (plan.manual) {
            let span = lengths[i];
            for (let k = i + 1; plan.scenes[k]?.noVoice; k++) span += lengths[k];
            src.stop(ac.currentTime + span);
          }
        }
        if (s.isVideo) {
          img.currentTime = 0;
          img.playbackRate = s.speed || 1;
          await img.play();
        }
        const size = ({ small: 30, medium: 40, large: 56 } as any)[plan.captionSize ?? "medium"];
        const lineHeight = size * 1.3;
        const font = `bold ${size}px sans-serif`;
        const lines: string[] = [""];
        ctx.font = font;
        for (const word of String(s.caption || "").split(" ")) {
          const next = (lines[lines.length - 1] + " " + word).trim();
          if (ctx.measureText(next).width > W - 80) lines.push(word);
          else lines[lines.length - 1] = next;
        }
        const tone = ({ "black and white": "grayscale(1)", warm: "sepia(0.35) saturate(1.3)", cool: "hue-rotate(15deg) saturate(0.85)", vivid: "saturate(1.7) contrast(1.1)" } as any)[plan.filter] ?? "";
        const start = performance.now();
        while (performance.now() - start < ms) {
          const passed = performance.now() - start;
          const p = passed / ms;
          const t = i > 0 && s.transition && s.transition !== "cut" ? Math.min(1, passed / 500) : 1;
          const motion = s.motion ?? "zoom in";
          let zoom = motion === "zoom in" ? 1 + 0.12 * p : motion === "zoom out" ? 1.12 - 0.12 * p : motion === "still" ? 1 : 1.15;
          if (s.transition === "zoom") zoom *= 1.4 - 0.4 * t;
          const pan = motion === "move left" ? 0.5 - p : motion === "move right" ? p - 0.5 : 0;
          const iw = img.videoWidth || img.width;
          const ih = img.videoHeight || img.height;
          const scale = Math.max(W / iw, H / ih) * zoom;
          if (t < 1) ctx.drawImage(last, 0, 0);
          ctx.save();
          if (s.transition === "fade" || s.transition === "zoom") ctx.globalAlpha = t;
          if (s.transition === "slide") ctx.translate(W * (1 - t), 0);
          ctx.filter = `${tone} brightness(${plan.brightness ?? 1})`;
          ctx.drawImage(img, (W - iw * scale) / 2 + pan * (iw * scale - W), (H - ih * scale) / 2, iw * scale, ih * scale);
          ctx.restore();
          ctx.textAlign = "center";
          if (s.sticker && s.sticker !== "none") {
            ctx.font = "140px sans-serif";
            ctx.fillStyle = "#fff";
            ctx.fillText(s.sticker, W * 0.78, H * 0.22);
          }
          if (plan.captions !== "off") {
            const block = lines.length * lineHeight;
            const top = plan.captionPlace === "top" ? 60 : plan.captionPlace === "middle" ? (H - block) / 2 : H - block - 80;
            ctx.fillStyle = "rgba(0,0,0,0.6)";
            ctx.fillRect(0, top - 16, W, block + 32);
            ctx.font = font;
            ctx.fillStyle = plan.captionColor ?? "white";
            lines.forEach((l, n) => ctx.fillText(l, W / 2, top + n * lineHeight + size));
          }
          await new Promise(requestAnimationFrame);
        }
        if (s.isVideo) img.pause();
        last.getContext("2d")!.drawImage(canvas, 0, 0);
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
      {credit && <p style={{ fontSize: 11, color: "#a1a1aa" }}>Music: {credit}</p>}
      <canvas ref={ref} width={W} height={H} style={{ width: "100%", maxWidth: wide ? 480 : 270, display: url ? "none" : "block" }} />
      {url && (
        <>
          <video src={url} controls style={{ width: "100%", maxWidth: wide ? 480 : 270 }} />
          <p><a href={url} download="amigo-video.webm" style={{ color: "#60a5fa" }}>Download video</a></p>
        </>
      )}
    </div>
  );
}

export default function App() {
  const [mode, setMode] = useState<Mode>("create");
  const [loading, setLoading] = useState<string | null>(null);
  const [stage, setStage] = useState("");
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
      const all: any[] = (scriptData as any).scenes;
      let plan: any = null;
      for (let n = 0; n < all.length; n += 3) {
        setLoading(`Building edit plan... ${n} of ${all.length} scenes`);
        const part = all.slice(n, n + 3);
        const ids = new Set(part.map((s) => s.id));
        const data = await call("studio-flow", {
          action: "edit_plan",
          aspectRatio,
          script: { ...(scriptData as any), scenes: part },
          media: (mediaData as any[]).filter((m) => ids.has(m.sceneId)).map((m) => ({ ...m, matches: m.matches.slice(0, 1) })),
        });
        plan = plan ? { ...plan, scenes: [...plan.scenes, ...data.editPlan.scenes] } : data.editPlan;
      }
      if (topic.trim()) {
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
        const data = await call("edit-chat", { plan: editPlan, command: editCommand.trim() }, 1);
        chatHistory.current.push(editPlan);
        setEditPlan(data.plan);
        if (data.plan.aspectRatio !== (editPlan as any).aspectRatio) setAspectRatio(data.plan.aspectRatio);
        if (data.cannot) setError(`Done, but I could not do this: ${data.cannot}`);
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
            <style>{"@keyframes spin { to { transform: rotate(360deg) } } h2 { color: #a5b4fc } button:disabled { opacity: 0.5 }"}</style>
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
            <div style={cardStyle}>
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
              <div style={cardStyle}>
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
              <div style={cardStyle}>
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
              <div style={cardStyle}>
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
