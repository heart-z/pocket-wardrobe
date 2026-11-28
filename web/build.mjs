import { createHash } from 'node:crypto';
import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

const here = new URL('./', import.meta.url);
const assets = new URL('../app/assets/', here);
const [target, output, ...rest] = process.argv.slice(2);
const android = target === '--android' && Boolean(output) && rest.length === 0;
if (target && !android) throw new Error('Usage: node web/build.mjs [--android output-dir]');
const dist = android ? pathToFileURL(resolve(output) + sep) : new URL('dist/', here);
const demos = new URL('demo/', here);
const cutoutAssets = new URL('cutout-assets/', here);
const read = (directory, file) => readFile(new URL(file, directory), 'utf8');
const asset = file => read(assets, file);
const block = source => '\n' + source.trimEnd().replace(/<\/script/gi, '<\\/script') + '\n';

const base = await asset('index.html');
const style = await asset('style.css');
const trialStyle = await read(here, 'trial.css');
const sprite = (await asset('icons.svg'))
  .replace('<svg ', '<svg aria-hidden="true" width="0" height="0" class="inline-icons" ')
  .replaceAll('<symbol id="', '<symbol id="icon-');
const notice = (await read(new URL('../', here), 'Lucide-LICENSE.txt')).replaceAll('--', '—');
const demoFiles = await readdir(demos).catch(error => error.code === 'ENOENT' ? [] : Promise.reject(error));
const photoTypes = { jpg: 'jpeg', jpeg: 'jpeg', webp: 'webp', png: 'png' };
const demoPhotos = {};
for (const file of demoFiles) {
  const photo = /^([a-z]+)\.(jpg|jpeg|png|webp)$/.exec(file);
  if (!photo) continue;
  const [, key, type] = photo;
  const data = await readFile(new URL(file, demos));
  demoPhotos[key] = 'data:image/' + photoTypes[type] + ';base64,' + data.toString('base64');
}
const creditsFile = demoFiles.find(file => /^(README|CREDITS|ATTRIBUTION|LICENSE)\.(txt|md)$/i.test(file));
const demoCredits = creditsFile ? await read(demos, creditsFile) : '';
const runtimeSource = (await read(cutoutAssets, 'ort.wasm.min.js')).replace(/\n?\/\/# sourceMappingURL=[^\r\n]*$/, '');
const encoded = async (id, file) => '<script type="application/octet-stream" id="' + id + '">' +
  (await readFile(new URL(file, cutoutAssets))).toString('base64') + '</script>';
const binaries = (await encoded('cutout-runtime', 'ort-wasm-simd.wasm')) + '\n' +
  (await encoded('cutout-model', 'u2netp.onnx'));
const cutoutCredits = (await Promise.all([
  'U2NET-LICENSE.txt', 'REMBG-LICENSE.txt', 'ORT-LICENSE.txt', 'ORT-NOTICES.txt'
].map(file => read(cutoutAssets, file)))).join('\n\n').replaceAll('--', '—');
const scripts = [
  await asset('preflight.js'),
  await asset('model.js'),
  await asset('storage.js'),
  await read(here, 'backup.js'),
  runtimeSource,
  await read(here, 'cutout.js'),
  'window.wardrobeDemoPhotos = ' + JSON.stringify(demoPhotos) + ';\n' +
    'window.wardrobeDemoCredits = ' + JSON.stringify(demoCredits) + ';',
  await read(here, 'trial.js'),
  ...(android ? [await read(new URL('../app/', here), 'android-backup.js')] : []),
  (await asset('app.js')).replaceAll('icons.svg#', '#icon-')
].map(block);
const hashes = scripts.map(source => "'sha256-" + createHash('sha256').update(source).digest('base64') + "'");
const policy = [
  "default-src 'none'", "script-src 'wasm-unsafe-eval' " + hashes.join(' '), "style-src 'unsafe-inline'", 'img-src data: blob:',
  "connect-src 'self' blob:", 'media-src blob:', "object-src 'none'", "base-uri 'none'", "form-action 'none'"
].join('; ');

await mkdir(dist, { recursive: true });
await writeFile(new URL('index.html', dist), base
  .replace(/content="default-src [^"]+"/, 'content="' + policy + '"')
  .replace('<title>随身衣橱</title>', android ? '<title>随身衣橱</title>' : '<title>随身衣橱 · 网页试用</title>')
  .replace(/  <link rel="stylesheet" href="style\.css">\r?\n/, '')
  .replace(/  <script src="[^"]+" defer><\/script>\r?\n/g, '')
  .replace('</head>', () => '<style>\n' + style + '\n' + trialStyle + '</style>\n</head>')
  .replace('<body>', () => '<body class="web-trial">\n<!--\n' + notice + '\n\n' + cutoutCredits + '\n-->\n' + sprite)
  .replace('</body>', () => binaries + '\n' + scripts.map(source => '<script>' + source + '</script>').join('\n') + '\n</body>'));
