export interface AmigoScene {
  id: string;
  file: string;
  isImage: boolean;
  start: number;
  duration: number;
  speed?: number;
  flip?: boolean;
  reverse?: boolean;
  transition?: string;
  transitionDuration?: number;
  caption?: string;
}

export interface AmigoProject {
  aspectRatio: "9:16" | "16:9";
  fps?: number;
  colorPreset?: "cinematic" | "warm" | "cool" | "bw" | "none";
  bgmFile?: string;
  bgmVolume?: number;
  normalizeAudio?: boolean;
  scenes: AmigoScene[];
}

function getResolution(aspectRatio: "9:16" | "16:9") {
  return aspectRatio === "9:16"
    ? { width: 1080, height: 1920 }
    : { width: 1920, height: 1080 };
}

function getColorFilter(preset?: string): string {
  switch (preset) {
    case "cinematic":
      return "eq=contrast=1.08:saturation=1.1:brightness=-0.02";
    case "warm":
      return "eq=saturation=1.15,colorbalance=rs=0.06:gs=0.02:bs=-0.05";
    case "cool":
      return "eq=saturation=0.95,colorbalance=rs=-0.05:gs=0.0:bs=0.06";
    case "bw":
      return "hue=s=0";
    default:
      return "";
  }
}

export function buildSceneCommand(
  scene: AmigoScene,
  inputName: string,
  outputName: string,
  project: AmigoProject
): string[] {
  const { width, height } = getResolution(project.aspectRatio);
  const fps = project.fps ?? 30;
  const speed = scene.speed && scene.speed > 0 ? scene.speed : 1.0;

  const filters: string[] = [
    `scale=${width}:${height}:force_original_aspect_ratio=increase`,
    `crop=${width}:${height}`,
    `fps=${fps}`,
    "format=yuv420p",
  ];

  if (scene.flip) filters.push("hflip");
  if (scene.reverse && !scene.isImage) filters.push("reverse");
  if (speed !== 1.0 && !scene.isImage) {
    filters.push(`setpts=${(1 / speed).toFixed(4)}*PTS`);
  }

  const color = getColorFilter(project.colorPreset);
  if (color) filters.push(color);

  if (scene.isImage) {
    return [
      "-loop", "1",
      "-t", String(scene.duration),
      "-i", inputName,
      "-vf", filters.join(","),
      "-c:v", "libx264",
      "-preset", "ultrafast",
      "-pix_fmt", "yuv420p",
      "-an",
      outputName,
    ];
  }

  return [
    "-ss", String(scene.start ?? 0),
    "-t", String(scene.duration),
    "-i", inputName,
    "-vf", filters.join(","),
    "-c:v", "libx264",
    "-preset", "ultrafast",
    "-pix_fmt", "yuv420p",
    "-an",
    outputName,
  ];
}

export function buildConcatCommand(
  concatListFile: string,
  outputName: string
): string[] {
  return [
    "-f", "concat",
    "-safe", "0",
    "-i", concatListFile,
    "-c", "copy",
    outputName,
  ];
}