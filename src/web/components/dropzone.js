import { tr } from './i18n.js';

function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

async function readEntryFiles(entry, prefix = '') {
  if (entry.isFile) {
    const file = await new Promise((resolve, reject) => entry.file(resolve, reject));
    const buf = await file.arrayBuffer();
    return [{ relativePath: prefix ? `${prefix}/${file.name}` : file.name, contentBase64: arrayBufferToBase64(buf) }];
  }
  if (entry.isDirectory) {
    const reader = entry.createReader();
    const allEntries = [];
    while (true) {
      const batch = await new Promise((resolve, reject) => reader.readEntries(resolve, reject));
      if (!batch.length) break;
      allEntries.push(...batch);
    }
    const results = [];
    const nextPrefix = prefix ? `${prefix}/${entry.name}` : entry.name;
    for (const child of allEntries) {
      results.push(...(await readEntryFiles(child, nextPrefix)));
    }
    return results;
  }
  return [];
}

async function readFileList(fileList) {
  const out = [];
  for (const file of Array.from(fileList)) {
    const buf = await file.arrayBuffer();
    out.push({
      relativePath: file.webkitRelativePath || file.name,
      contentBase64: arrayBufferToBase64(buf),
    });
  }
  return out;
}

/**
 * Sets up drag-and-drop + file/folder pickers for installing skills or plugins.
 */
export function initDropzone({ zoneEl, fileInput, folderInput, pickFileBtn, pickFolderBtn, targetSelect, onInstalled, onError }) {
  async function uploadFiles(files) {
    if (!files.length) return;
    try {
      const res = await fetch('/api/install', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          targetScope: targetSelect.value,
          projectDir: targetSelect.dataset.projectDir || '',
          files,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        onError(data.error || tr('install.dropErrorFallback', 'Could not install those files.'));
        return;
      }
      onInstalled(data);
    } catch {
      onError(tr('install.dropServerError', 'Could not reach the local installer. Please try again.'));
    }
  }

  zoneEl.addEventListener('dragover', (e) => {
    if (e.dataTransfer?.types?.includes('text/x-agy-skill-id')) return;
    e.preventDefault();
    zoneEl.classList.add('drag-over');
  });

  zoneEl.addEventListener('dragleave', () => {
    zoneEl.classList.remove('drag-over');
  });

  zoneEl.addEventListener('drop', async (e) => {
    if (e.dataTransfer?.types?.includes('text/x-agy-skill-id')) return;
    e.preventDefault();
    zoneEl.classList.remove('drag-over');

    const items = Array.from(e.dataTransfer?.items || []);
    const entries = items.map((i) => i.webkitGetAsEntry?.()).filter(Boolean);

    let files = [];
    if (entries.length > 0) {
      for (const entry of entries) {
        files.push(...(await readEntryFiles(entry)));
      }
    } else if (e.dataTransfer?.files?.length) {
      files = await readFileList(e.dataTransfer.files);
    }

    await uploadFiles(files);
  });

  pickFileBtn.addEventListener('click', () => fileInput.click());
  pickFolderBtn.addEventListener('click', () => folderInput.click());

  fileInput.addEventListener('change', async () => {
    const files = await readFileList(fileInput.files);
    fileInput.value = '';
    await uploadFiles(files);
  });

  folderInput.addEventListener('change', async () => {
    const files = await readFileList(folderInput.files);
    folderInput.value = '';
    await uploadFiles(files);
  });
}
