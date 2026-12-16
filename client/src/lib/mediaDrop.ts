import { isVideoFile } from './mediaImport.ts';

interface FileSystemEntryLike {
  isFile: boolean;
  isDirectory: boolean;
  fullPath: string;
  file?: (success: (file: File) => void, error?: (err: DOMException) => void) => void;
  createReader?: () => {
    readEntries: (
      success: (entries: FileSystemEntryLike[]) => void,
      error?: (err: DOMException) => void,
    ) => void;
  };
}

type DataTransferItemWithWebkit = DataTransferItem & {
  webkitGetAsEntry?: () => FileSystemEntryLike | null;
};

interface CollectedEntryFile {
  file: File;
  path: string;
}

export function selectFolderVideos(files: Iterable<File> | ArrayLike<File> | null | undefined): File[] {
  return Array.from(files || []).filter(isVideoFile).sort((a, b) => (
    (a.webkitRelativePath || a.name).localeCompare(b.webkitRelativePath || b.name, 'es', { numeric: true })
  ));
}

async function readEntry(entry: FileSystemEntryLike): Promise<CollectedEntryFile[]> {
  if (entry.isFile && entry.file) {
    const getFile = entry.file.bind(entry);
    const file = await new Promise<File>((resolve, reject) => getFile(resolve, reject));
    return isVideoFile(file) ? [{ file, path: entry.fullPath }] : [];
  }
  if (!entry.isDirectory || !entry.createReader) return [];

  const reader = entry.createReader();
  const files: CollectedEntryFile[] = [];
  // Un lector puede devolver el contenido de una carpeta en varios lotes.
  while (true) {
    const entries = await new Promise<FileSystemEntryLike[]>((resolve, reject) => reader.readEntries(resolve, reject));
    if (entries.length === 0) break;
    for (const child of entries) files.push(...await readEntry(child));
  }
  return files;
}

export async function collectDroppedFiles(dataTransfer: DataTransfer): Promise<File[]> {
  // El navegador solo permite capturar las entradas durante el evento drop.
  const items = Array.from(dataTransfer.items || [])
    .filter((item) => item.kind === 'file')
    .map((item) => ({
      entry: (item as DataTransferItemWithWebkit).webkitGetAsEntry?.() ?? null,
      file: item.getAsFile(),
    }));
  const fallbackFiles = Array.from(dataTransfer.files || []);
  if (items.length === 0) return fallbackFiles;

  const files: CollectedEntryFile[] = [];
  for (const { entry, file } of items) {
    if (entry?.isDirectory) files.push(...await readEntry(entry));
    else if (file) files.push({ file, path: file.name });
    else if (entry) files.push(...await readEntry(entry));
  }
  return files
    .sort((a, b) => a.path.localeCompare(b.path, 'es', { numeric: true }))
    .map(({ file }) => file);
}
