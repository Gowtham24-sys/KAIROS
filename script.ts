import { callFallBackFlow } from "./supabase";

export interface ScriptScene {
  id: string;
  topic: string;
  start: number;
  end: number;
  duration: number;
  dialogue: string;
  visualHint: string;
}

export interface ScriptResult {
  title: string;
  researchSource: string;
  totalDuration: number;
  scenes: ScriptScene[];
}

export async function runScriptWriter(params: {
  projectId: string | null;
  topic: string;
  language?: string;
  aspectRatio?: "9:16" | "16:9";
}): Promise<ScriptResult> {
  const res = await callFallBackFlow({
    action: "script",
    projectId: params.projectId,
    topic: params.topic,
    language: params.language ?? "English",
    aspectRatio: params.aspectRatio ?? "9:16",
  });
  return res.script as ScriptResult;
}