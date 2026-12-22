// Loads the browser's translator in Node: the page imports /shared/… by web address, so point those at the files.
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

export const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
export async function loadTranslator(lang) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gazda-i18n-'));
  try {
    const src = fs.readFileSync(path.join(root, 'public/i18n.js'), 'utf8')
      .replace("'/shared/board.js'", `'${pathToFileURL(path.join(root, 'shared/board.js')).href}'`)
      .replace("'./i18n-sr.js'", `'${pathToFileURL(path.join(root, 'public/i18n-sr.js')).href}'`)
      .replace(/let lang = \(\(\) => \{[\s\S]*?\}\)\(\);/, `let lang = '${lang}';`);
    fs.writeFileSync(path.join(dir, 'i18n.mjs'), src);
    return await import(pathToFileURL(path.join(dir, 'i18n.mjs')).href);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
