import React, { useState } from "react";
import { supabase, callFallBackFlow } from "./supabase";
import { runScriptWriter, ScriptResult } from "./script";
import { runMediaGrabber, SceneMediaResult } from "./media";
import { runVideoEditorPlan, applyQuickEditCommand } from "./editor";

type Mode = "create" | "edit" | "develop";

export default function App() {
  const [mode, setMode] = useState<Mode>("create");
  const [loading, setLoading] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [projectId, setProjectId] = useState<string | null>(null);
  const [topic, setTopic] = useState("");
  const [language, setLanguage] = useState("English");
  const [aspectRatio, setAspectRatio] = useState<"9:16" | "16:9">("9:16");

  const [scriptData, setScriptData] = useState<ScriptResult | null>(null);
  const [mediaData, setMediaData] = useState<SceneMediaResult[] | null>(null);
  const [editPlan, setEditPlan] = useState<any>(null);
  const [researchData, setResearchData] = useState<any>(null);

  const [editCommand, setEditCommand] = useState("");

  async function ensureProject(targetMode: Mode, currentTopic: string) {
    const { data, error: dbErr } = await supabase
      .from("amigo_projects")
      .insert({ mode: targetMode, topic: currentTopic, status: "started" })
      .select("id")
      .single();
    if (dbErr) throw new Error(dbErr.message);
    setProjectId(data.id);
    return data.id as string;
  }

  async function handleGenerateScript() {
    if (!topic.trim()) return;
    setError(null);
    setLoading("Writing script (Wikipedia → Web Search)...");
    setMediaData(null);
    setEditPlan(null);
    try {
      const id = await ensureProject("create", topic.trim());
      const script = await runScriptWriter({
        projectId: id,
        topic: topic.trim(),
        language,
        aspectRatio,
      });
      setScriptData(script);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(null);
    }
  }

  async function handleProceedToMedia() {
    if (!scriptData) return;
    setError(null);
    setLoading("Grabbing media (Pixabay → Coverr → Wikimedia)...");
    try {
      const media = await runMediaGrabber({
        projectId,
        topic,
        script: scriptData,
      });
      setMediaData(media);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(null);
    }
  }

  async function handleProceedToEditPlan() {
    if (!scriptData || !mediaData) return;
    setError(null);
    setLoading("Building FFmpeg edit plan...");
    try {
      const plan = await runVideoEditorPlan({
        projectId,
        aspectRatio,
        script: scriptData,
        media: mediaData,
      });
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
    setLoading("Applying edit command...");
    try {
      const updated = await applyQuickEditCommand({
        projectId,
        command: editCommand.trim(),
        currentEditPlan: editPlan,
      });
      setEditPlan(updated);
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
    background: "#121215",
    border: "1px solid #26262b",
    borderRadius: 12,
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
    background: "#e4e4e7",
    color: "#09090b",
    border: "none",
    borderRadius: 8,
    padding: "10px 16px",
    fontWeight: 600,
    cursor: "pointer",
  };

  const secondaryBtn: React.CSSProperties = {
    background: "#1f1f23",
    color: "#e4e4e7",
    border: "1px solid #323238",
    borderRadius: 8,
    padding: "10px 16px",
    fontWeight: 500,
    cursor: "pointer",
  };

  return (
    <div style={{ minHeight: "100vh", background: "#09090b", color: "#f4f4f5", fontFamily: "system-ui, sans-serif", padding: 20 }}>
      <div style={{ maxWidth: 820, margin: "0 auto" }}>
        <header style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 24 }}>
          <div>
            <h1 style={{ margin: 0, fontSize: 22, letterSpacing: "-0.02em" }}>AmiGo</h1>
            <p style={{ margin: "4px 0 0", fontSize: 13, color: "#a1a1aa" }}>
              AI Video Studio · Connected to <code style={{ color: "#d4d4d8" }}>fall_back_flow</code>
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
                border: mode === m ? "1px solid #e4e4e7" : "1px solid #26262b",
                background: mode === m ? "#e4e4e7" : "#121215",
                color: mode === m ? "#09090b" : "#a1a1aa",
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

        {loading && (
          <div style={{ ...cardStyle, borderColor: "#3f3f46", color: "#d4d4d8", fontSize: 13 }}>
            {loading}
          </div>
        )}
        {error && (
          <div style={{ ...cardStyle, borderColor: "#7f1d1d", background: "#1a0f0f", color: "#fca5a5", fontSize: 13 }}>
            {error}
          </div>
        )}

        {mode === "create" && (
          <div>
            <div style={cardStyle}>
              <h2 style={{ margin: "0 0 12px", fontSize: 15 }}>Step 1: Describe Your Video</h2>
              <input
                style={{ ...inputStyle, marginBottom: 12 }}
                placeholder="e.g., 2027 AI Revolution"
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
                <button style={primaryBtn} onClick={handleGenerateScript} disabled={!!loading}>
                  Generate Script
                </button>
              </div>
            </div>

            {scriptData && (
              <div style={cardStyle}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
                  <h2 style={{ margin: 0, fontSize: 15 }}>AI 1 Script: {scriptData.title}</h2>
                  <span style={{ fontSize: 11, color: "#a1a1aa" }}>Source: {scriptData.researchSource}</span>
                </div>
                <div style={{ display: "grid", gap: 8, marginBottom: 14 }}>
                  {(scriptData.scenes ?? []).map((s) => (
                    <div key={s.id} style={{ background: "#0a0a0c", border: "1px solid #222227", borderRadius: 8, padding: 10 }}>
                      <div style={{ fontSize: 11, color: "#a1a1aa", marginBottom: 4 }}>
                        {s.start}s – {s.end}s · {s.topic}
                      </div>
                      <div style={{ fontSize: 13 }}>{s.dialogue}</div>
                    </div>
                  ))}
                </div>
                <button style={primaryBtn} onClick={handleProceedToMedia} disabled={!!loading}>
                  Proceed → Grab Images & Videos (AI 2)
                </button>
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
                      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                        {(item.matches ?? []).map((m, idx) => (
                          <a
                            key={idx}
                            href={m.url}
                            target="_blank"
                            rel="noreferrer"
                            style={{ fontSize: 11, color: "#e4e4e7", background: "#18181b", border: "1px solid #2e2e34", padding: "4px 8px", borderRadius: 6, textDecoration: "none" }}
                          >
                            {m.source} ({m.type})
                          </a>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
                <button style={primaryBtn} onClick={handleProceedToEditPlan} disabled={!!loading}>
                  Proceed → Build Final Edit Plan (AI 3)
                </button>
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
                <pre style={{ background: "#0a0a0c", border: "1px solid #222227", borderRadius: 8, padding: 12, fontSize: 12, overflowX: "auto", color: "#d4d4d8", maxHeight: 240 }}>
                  {JSON.stringify(editPlan, null, 2)}
                </pre>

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

            {editPlan && (
              <pre style={{ background: "#0a0a0c", border: "1px solid #222227", borderRadius: 8, padding: 12, fontSize: 12, overflowX: "auto", color: "#d4d4d8", maxHeight: 320 }}>
                {JSON.stringify(editPlan, null, 2)}
              </pre>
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