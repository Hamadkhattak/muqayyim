// Copies the MediaPipe wasm runtime from node_modules/@mediapipe/tasks-vision/wasm to public/mediapipe/wasm when a
// file is missing or outdated (different size, or the package copy is newer). Run by "predev" / "prebuild", or by
// hand with `npm run setup:mediapipe`. Node built-ins only. The model (public/mediapipe/face_landmarker.task) is
// tracked in git and is not touched here.
import { copyFileSync, existsSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const source = join(root, 'node_modules', '@mediapipe', 'tasks-vision', 'wasm');
const target = join(root, 'public', 'mediapipe', 'wasm');

if (!existsSync(source)) {
  console.error('setup:mediapipe: @mediapipe/tasks-vision is not installed — run npm install first.');
  process.exit(1);
}
mkdirSync(target, { recursive: true });
let copied = 0;
for (const name of readdirSync(source)) {
  const from = join(source, name);
  const to = join(target, name);
  const src = statSync(from);
  const outdated = !existsSync(to) || statSync(to).size !== src.size || statSync(to).mtimeMs < src.mtimeMs;
  if (outdated) {
    copyFileSync(from, to);
    copied += 1;
  }
}
console.log(`setup:mediapipe: ${copied ? `copied ${copied} file(s)` : 'up to date'} → public/mediapipe/wasm`);
