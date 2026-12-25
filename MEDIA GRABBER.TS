import { callFallBackFlow } from "./supabase";
import type { ScriptResult } from "./ai1_script_writer";

export interface MediaMatch {
  source: "pixabay" | "coverr" | "wikimedia" | "web_search";
  type: "video" | "image" | "query";
  url: string;
  thumb?: string;
}

export interface SceneMediaResult {
  sceneId: string;
  query: string;
  matches: MediaMatch[];
}

export async function runMediaGrabber(params: {
  projectId: string | null;
  topic: string;
  script: ScriptResult;
}): Promise<SceneMediaResult[]> {
  const res = await callFallBackFlow({
    action: "media",
    projectId: params.projectId,
    topic: params.topic,
    script: params.script,
  });
  return res.media as SceneMediaResult[];
}