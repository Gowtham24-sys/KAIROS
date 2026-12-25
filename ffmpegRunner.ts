import { FFmpeg } from "@ffmpeg/ffmpeg";
import { fetchFile, toBlobURL } from "@ffmpeg/util";
import {
  AmigoProject,
  buildSceneCommand,
  buildConcatCommand,
} from "./ffmpegBuilder";

let ffmpegInstance: FFmpeg | null = null;

export async function getFFmpeg(onLog?: (msg: string) => void): Promise<FFmpeg> {
  if (ffmpegInstance) return ffmpegInstance;

  const ffmpeg = new FFmpeg();
  if (onLog) {
    ffmpeg.on("log", ({ message }) => onLog(message));
  }

  const baseURL = "https://unpkg.com/@ffmpeg/core@0.12.6/dist/esm";
  await ffmpeg.load({
    coreURL: await toBlobURL(`${baseURL}/ffmpeg-core.js`, "text/javascript"),
    wasmURL: await toBlobURL(`${baseURL}/ffmpeg-core.wasm`, "application/wasm"),
  });

  ffmpegInstance = ffmpeg;
  return ffmpeg;
}

export async function renderAmigoVideo(
  project: AmigoProject,
  onProgress?: (status: string) => void
): Promise<string> {
  const ffmpeg = await getFFmpeg();
  const clipNames: string[] = [];

  for (let i = 0; i < project.scenes.length; i++) {
    const scene = project.scenes[i];
    onProgress?.(`Processing scene ${i + 1} of ${project.scenes.length}...`);

    const ext = scene.isImage ? "jpg" : "mp4";
    const inputName = `in_${i}.${ext}`;
    const outputName = `clip_${i}.mp4`;

    const fileData = await fetchFile(scene.file);
    await ffmpeg.writeFile(inputName, fileData);

    const args = buildSceneCommand(scene, inputName, outputName, project);
    await ffmpeg.exec(args);

    clipNames.push(outputName);
    await ffmpeg.deleteFile(inputName);
  }

  onProgress?.("Stitching final video...");
  const concatContent = clipNames.map((name) => `file '${name}'`).join("\n");
  await ffmpeg.writeFile("concat.txt", concatContent);

  const concatArgs = buildConcatCommand("concat.txt", "final.mp4");
  await ffmpeg.exec(concatArgs);

  const outputData = await ffmpeg.readFile("final.mp4");
  const blob = new Blob([outputData as Uint8Array], { type: "video/mp4" });
  return URL.createObjectURL(blob);
}