import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { extname, basename, join } from 'node:path';

const output = 'dist/web';
await mkdir(output, { recursive: true });
await cp('web', output, { recursive: true });

async function fingerprint(file, contents = undefined) {
  const data = contents ?? await readFile(join(output, file));
  const extension = extname(file);
  const hash = createHash('sha256').update(data).digest('hex').slice(0, 12);
  const name = `${basename(file, extension)}.${hash}${extension}`;
  await writeFile(join(output, name), data);
  return name;
}

const wasmFile = await fingerprint('drum.wasm');
const titleFile = await fingerprint('title.png');
const faviconFile = await fingerprint('favicon.png');
const touchIconFile = await fingerprint('apple-touch-icon.png');
const cssFile = await fingerprint('hardware.css');
const source = await readFile(join(output, 'app.mjs'), 'utf8');
const moduleFile = await fingerprint('app.mjs', source.replace("fetch('drum.wasm')", `fetch('${wasmFile}')`));

for (const page of ['index.html', 'grid.html', 'hardware.html']) {
  const path = join(output, page);
  const html = await readFile(path, 'utf8');
  const stamped = html
    .replace('href="hardware.css"', `href="${cssFile}"`)
    .replace('href="favicon.png"', `href="${faviconFile}"`)
    .replace('href="apple-touch-icon.png"', `href="${touchIconFile}"`)
    .replace('src="title.png"', `src="${titleFile}"`)
    .replace('src="app.mjs"', `src="${moduleFile}"`);
  await writeFile(path, stamped);
}
