// Records a year's Titan Wrapped link preview video from the live card images.
//
//   node scripts/record-titan-wrapped.mjs 2026 [origin]
//
// Needs ffmpeg. Writes src/assets/titan-wrapped/<year>.mp4; commit it and the Wrapped page adds
// og:video. Rerun it when the year's numbers have moved enough to matter.
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const [year, origin = "https://www.glamboyosa.xyz"] = process.argv.slice(2);
if (!/^\d{4}$/.test(year ?? "")) throw new Error("Usage: node scripts/record-titan-wrapped.mjs <year> [origin]");

const frames = ["og", "frame-strength", "frame-lifts", "frame-running", "frame-walking", "frame-gym"];
const hold = 2.4;
const transition = 0.5;
const workDir = mkdtempSync(join(tmpdir(), "titan-wrapped-"));
const output = join("src/assets/titan-wrapped", `${year}.mp4`);

try {
  for (const frame of frames) {
    const response = await fetch(`${origin}/titan/wrapped/${year}/${frame}.png`);
    if (!response.ok) throw new Error(`${frame}.png returned ${response.status}`);
    writeFileSync(join(workDir, `${frame}.png`), Buffer.from(await response.arrayBuffer()));
  }

  // Each frame holds, then slides into the next; offsets count from the start of the video.
  const inputs = frames.flatMap((frame) => ["-loop", "1", "-t", String(hold + transition), "-i", join(workDir, `${frame}.png`)]);
  const fades = frames.slice(1).map((_, index) => {
    const from = index === 0 ? "[0:v]" : `[v${index}]`;
    return `${from}[${index + 1}:v]xfade=transition=slideleft:duration=${transition}:offset=${((index + 1) * hold).toFixed(2)}[v${index + 1}]`;
  });
  mkdirSync("src/assets/titan-wrapped", { recursive: true });
  execFileSync("ffmpeg", [
    "-y", "-loglevel", "error", ...inputs,
    "-filter_complex", `${fades.join(";")};[v${frames.length - 1}]format=yuv420p[out]`,
    "-map", "[out]", "-r", "30", "-c:v", "libx264", "-crf", "26", "-preset", "slow", "-movflags", "+faststart", "-an",
    output,
  ], { stdio: "inherit" });
  console.log(`Wrote ${output}`);
} finally {
  rmSync(workDir, { recursive: true, force: true });
}
