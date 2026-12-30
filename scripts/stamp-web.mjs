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
const source = await readFile(join(output, 'app.mjs'), 'utf8');
const moduleFile = await fingerprint('app.mjs', source.replace("fetch('drum.wasm')", `fetch('${wasmFile}')`));
for (const [page, stylesheet] of [['index.html', 'hardware.css'], ['grid.html', 'style.css'], ['hardware.html', 'hardware.css']]) {
  const cssFile = await fingerprint(stylesheet);
  const path = join(output, page);
  const html = await readFile(path, 'utf8');
  await writeFile(path, html.replace(`href="${stylesheet}"`, `href="${cssFile}"`).replace('src="app.mjs"', `src="${moduleFile}"`));
}
