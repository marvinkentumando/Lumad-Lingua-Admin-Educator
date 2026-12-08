import type { ChangeEvent, FormEvent } from 'react';
import { formatFileSize } from '../lib/audioHelpers';
import type { VocabularyEntry } from '../types/lumad';
import { SlideOverDrawer } from './SlideOverDrawer';

export interface AudioUploadDrawerProps {
  open: boolean;
  bucketName: string;
  hasUnsavedChanges: boolean;
  uploading: boolean;
  uploadFile: File | null;
  uploadFolder: string;
  uploadDuration: string;
  uploadSpeaker: string;
  uploadDialect: string;
  uploadNotes: string;
  uploadWordSearch: string;
  uploadLinkedWordIds: string[];
  uploadAsPrimary: boolean;
  availableFolders: Array<{ folderPath: string; count: number }>;
  matchingWords: VocabularyEntry[];
  onFileSelected: (e: ChangeEvent<HTMLInputElement>) => void;
  onFolderChange: (value: string) => void;
  onDurationChange: (value: string) => void;
  onSpeakerChange: (value: string) => void;
  onDialectChange: (value: string) => void;
  onNotesChange: (value: string) => void;
  onWordSearchChange: (value: string) => void;
  onAsPrimaryChange: (checked: boolean) => void;
  onToggleWord: (wordId: string, checked: boolean) => void;
  onSubmit: (e: FormEvent) => void;
  onClose: () => void;
}

export function AudioUploadDrawer({
  open,
  bucketName,
  hasUnsavedChanges,
  uploading,
  uploadFile,
  uploadFolder,
  uploadDuration,
  uploadSpeaker,
  uploadDialect,
  uploadNotes,
  uploadWordSearch,
  uploadLinkedWordIds,
  uploadAsPrimary,
  availableFolders,
  matchingWords,
  onFileSelected,
  onFolderChange,
  onDurationChange,
  onSpeakerChange,
  onDialectChange,
  onNotesChange,
  onWordSearchChange,
  onAsPrimaryChange,
  onToggleWord,
  onSubmit,
  onClose,
}: AudioUploadDrawerProps) {
  return (
    <SlideOverDrawer
      open={open}
      title="Upload Native-Speaker Recording"
      subtitle={`Uploads directly to Supabase Storage bucket "${bucketName}"`}
      hasUnsavedChanges={hasUnsavedChanges}
      onClose={onClose}
    >
      <form onSubmit={onSubmit} className="space-y-4">
        <div>
          <label htmlFor="audio-upload-file" className="block text-xs font-bold text-cream-text">
            Audio File (.mp3, .wav, .m4a, .ogg, .webm — max 15 MB)
          </label>
          <input
            id="audio-upload-file"
            type="file"
            accept=".mp3,.wav,.m4a,.ogg,.webm,audio/*"
            onChange={onFileSelected}
            className="brand-input mt-1.5 w-full px-3 py-2 text-xs"
            required
          />
          {uploadFile && (
            <p className="mt-1 text-[11px] font-medium text-cream-text2 tabular-nums">
              Selected: {uploadFile.name} ({formatFileSize(uploadFile.size)})
            </p>
          )}
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="audio-upload-folder" className="block text-xs font-bold text-cream-text">
              Folder / Category Path (optional)
            </label>
            <datalist id="supabase-audio-folder-list">
              {availableFolders
                .filter((f) => f.folderPath !== 'Root')
                .map((f) => (
                  <option key={f.folderPath} value={f.folderPath} />
                ))}
            </datalist>
            <input
              id="audio-upload-folder"
              type="text"
              list="supabase-audio-folder-list"
              value={uploadFolder}
              onChange={(e) => onFolderChange(e.target.value)}
              placeholder="e.g. ama or dataset/ama"
              className="brand-input mt-1.5 w-full px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label htmlFor="audio-upload-duration" className="block text-xs font-bold text-cream-text">
              Duration (seconds)
            </label>
            <input
              id="audio-upload-duration"
              type="number"
              step="0.1"
              min="0"
              value={uploadDuration}
              onChange={(e) => onDurationChange(e.target.value)}
              placeholder="Auto-detected"
              className="brand-input mt-1.5 w-full px-3 py-2 text-sm tabular-nums"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="audio-upload-speaker" className="block text-xs font-bold text-cream-text">
              Speaker Name
            </label>
            <input
              id="audio-upload-speaker"
              type="text"
              value={uploadSpeaker}
              onChange={(e) => onSpeakerChange(e.target.value)}
              placeholder="e.g. Bae Evelyn"
              className="brand-input mt-1.5 w-full px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label htmlFor="audio-upload-dialect" className="block text-xs font-bold text-cream-text">
              Dialect / Variant
            </label>
            <input
              id="audio-upload-dialect"
              type="text"
              list="mansaka-dialect-list"
              value={uploadDialect}
              onChange={(e) => onDialectChange(e.target.value)}
              placeholder="e.g. Mansaka (Maragusan)"
              className="brand-input mt-1.5 w-full px-3 py-2 text-sm"
            />
          </div>
        </div>

        <div>
          <label htmlFor="audio-upload-notes" className="block text-xs font-bold text-cream-text">
            Recording Notes
          </label>
          <textarea
            id="audio-upload-notes"
            rows={2}
            value={uploadNotes}
            onChange={(e) => onNotesChange(e.target.value)}
            placeholder="Optional mic environment, speaking speed, or community validation note..."
            className="brand-input mt-1.5 w-full px-3 py-2 text-sm"
          />
        </div>

        <div className="space-y-2 rounded-[14px] border border-cream-border bg-cream-tint/30 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold text-cream-text">
              Link to Dictionary Words ({uploadLinkedWordIds.length} selected)
            </span>
            <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-cream-text2">
              <input
                type="checkbox"
                checked={uploadAsPrimary}
                onChange={(e) => onAsPrimaryChange(e.target.checked)}
              />
              <span>Set as Primary audio</span>
            </label>
          </div>
          <input
            type="search"
            value={uploadWordSearch}
            onChange={(e) => onWordSearchChange(e.target.value)}
            placeholder="Search Mansaka or English words to link..."
            aria-label="Search vocabulary words to link"
            className="brand-input w-full px-3 py-1.5 text-xs"
          />
          <div className="max-h-36 space-y-1 overflow-y-auto pr-1">
            {matchingWords.map((word) => {
              const checked = uploadLinkedWordIds.includes(word.wordId);
              return (
                <label
                  key={word.wordId}
                  className="flex cursor-pointer items-center justify-between gap-2 rounded-[10px] px-2 py-1.5 text-xs hover:bg-gold-50"
                >
                  <span className="flex items-center gap-2 truncate">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) => onToggleWord(word.wordId, e.target.checked)}
                    />
                    <span className="font-semibold text-cream-text">{word.mansakaWord}</span>
                    <span className="text-cream-text2 truncate">{word.englishTranslation}</span>
                  </span>
                </label>
              );
            })}
          </div>
        </div>

        <div className="flex items-center justify-end gap-3 border-t border-cream-border/70 pt-4">
          <button
            type="button"
            onClick={onClose}
            className="brand-btn-secondary px-4 py-2 text-sm"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={uploading || !uploadFile}
            className="brand-btn-primary px-4 py-2 text-sm disabled:opacity-50"
          >
            {uploading ? 'Uploading...' : 'Upload Recording'}
          </button>
        </div>
      </form>
    </SlideOverDrawer>
  );
}
