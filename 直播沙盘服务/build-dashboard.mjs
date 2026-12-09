import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const directory = path.dirname(fileURLToPath(import.meta.url));
const html = await readFile(path.join(directory, 'epic-dashboard.html'), 'utf8');
if (!html.includes('id="battleCanvas"') || !html.includes('new EventSource(`/api/stream?')) {
  throw new Error('Epic dashboard source is incomplete');
}
await writeFile(path.join(directory, 'index.html'), html, 'utf8');
