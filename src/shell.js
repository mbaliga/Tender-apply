// What the thin shell adds to the browser version, and nothing more: requests to providers that don't answer browsers,
// and saving a docket as a real folder. The app is the same without it.
const tauri = globalThis.__TAURI__;
export const inShell = !!tauri?.http;

/** The browser's own fetch, or the shell's, which isn't held to what a provider allows a web page. */
export const fetcher = inShell ? (url, { signal, headers, method, body } = {}) => tauri.http.fetch(url, { signal, headers, method, body }) : (...a) => fetch(...a);

export function download(name, bytes, type = 'application/octet-stream') {
  const url = URL.createObjectURL(new Blob([bytes], { type }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

export const canPickFolder = inShell ? !!tauri.dialog?.open && !/Android|iPhone|iPad/.test(navigator.userAgent) : 'showDirectoryPicker' in globalThis;

/** Writes `[{ path, bytes }]` under a new folder [name] in a place the person picks. Gives false when they pick none. */
export async function saveFolder(name, files, covers) {
  if (inShell) {
    const place = await tauri.dialog.open({ directory: true, recursive: true });
    if (!place) return false;
    const { join } = tauri.path, { mkdir, writeFile, exists } = tauri.fs;
    let root = await join(place, name);
    for (let n = 2; await exists(root); n++) root = await join(place, `${name} (${n})`);
    for (const c of covers) await mkdir(await join(root, c), { recursive: true });
    for (const f of files) await writeFile(await join(root, ...f.path.split('/')), f.bytes);
    return true;
  }
  let place;
  try { place = await showDirectoryPicker({ mode: 'readwrite' }); } catch (e) { if (e.name === 'AbortError') return false; throw e; }
  let free = name;
  for (let n = 2; await place.getDirectoryHandle(free).then(() => true, () => false); n++) free = `${name} (${n})`;
  const root = await place.getDirectoryHandle(free, { create: true });
  for (const c of covers) await root.getDirectoryHandle(c, { create: true });
  for (const f of files) {
    const parts = f.path.split('/'), at = parts.length > 1 ? await root.getDirectoryHandle(parts[0], { create: true }) : root;
    const out = await (await at.getFileHandle(parts.at(-1), { create: true })).createWritable();
    await out.write(f.bytes); await out.close();
  }
  return true;
}

/** Saves a file: a save box in the shell, a download in a browser. */
export async function saveFile(name, bytes, type) {
  if (!inShell) { download(name, bytes, type); return true; }
  const path = await tauri.dialog.save({ defaultPath: name });
  if (!path) return false;
  await tauri.fs.writeFile(path, bytes);
  return true;
}
