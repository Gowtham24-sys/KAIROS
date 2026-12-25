import { callFallBackFlow } from "./supabase";
import type { ScriptResult } from "./script";
import type { SceneMediaResult } from "./media";
import type { AmigoProject } from "./ffmpegBuilder";

export async function runVideoEditorPlan(params: {
  projectId: string | null;
  aspectRatio: "9:16" | "16:9";
  script: ScriptResult;
  media: SceneMediaResult[];
}): Promise<AmigoProject> {
  const res = await callFallBackFlow({
    action: "edit_plan",
    projectId: params.projectId,
    aspectRatio: params.aspectRatio,
    script: params.script,
    media: params.media,
  });
  return res.editPlan as AmigoProject;
}

export async function applyQuickEditCommand(params: {
  projectId: string | null;
  command: string;
  currentEditPlan: AmigoProject;
}): Promise<AmigoProject> {
  const res = await callFallBackFlow({
    action: "edit_command",
    projectId: params.projectId,
    command: params.command,
    currentEditPlan: params.currentEditPlan,
  });
  return res.editPlan as AmigoProject;
}