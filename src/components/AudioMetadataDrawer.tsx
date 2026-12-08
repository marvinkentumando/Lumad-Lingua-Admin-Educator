import type { FormEvent } from 'react';
import { Clock, Link2, Pause, Play, Star, Unlink } from 'lucide-react';
import { formatFileSize, normalizeVocabularyAudioRefs } from '../lib/audioHelpers';
import type { SupabaseAudioObject } from '../lib/supabaseClient';
import type { VocabularyEntry } from '../types/lumad';
import { AudioWaveformVisualizer } from './AudioWaveformVisualizer';
import { SlideOverDrawer } from './SlideOverDrawer';

export interface AudioMetadataDrawerProps {
  editingItem: SupabaseAudioObject | null;
  hasUnsavedChanges: boolean;
  playingPath: string | null;
  playCurrentTime: number;
  playDuration: number;
  editSpeaker: string;
  editDialect: string;
  editDuration: string;
  editNotes: string;
  editWordSearch: string;
  detectingDuration: boolean;
  savingMeta: boolean;
  linkedWords: Array<{ entry: VocabularyEntry; isPrimary: boolean }>;
  matchingEditWords: VocabularyEntry[];
  onTogglePlay: (item: SupabaseAudioObject) => void;
  onSeek: (seconds: number) => void;
  onSpeakerChange: (value: string) => void;
  onDialectChange: (value: string) => void;
  onDurationChange: (value: string) => void;
  onNotesChange: (value: string) => void;
  onWordSearchChange: (value: string) => void;
  onAutoDetectDuration: () => void;
  onSaveMetadata: (e: FormEvent) => void;
  onLinkWord: (entry: VocabularyEntry, assetPath: string, makePrimary: boolean) => void;
  onUnlinkWord: (entry: VocabularyEntry, assetPath: string) => void;
  onClose: () => void;
}

export function AudioMetadataDrawer({
  editingItem,
  hasUnsavedChanges,
  playingPath,
  playCurrentTime,
  playDuration,
  editSpeaker,
  editDialect,
  editDuration,
  editNotes,
  editWordSearch,
  detectingDuration,
  savingMeta,
  linkedWords,
  matchingEditWords,
  onTogglePlay,
  onSeek,
  onSpeakerChange,
  onDialectChange,
  onDurationChange,
  onNotesChange,
  onWordSearchChange,
  onAutoDetectDuration,
  onSaveMetadata,
  onLinkWord,
  onUnlinkWord,
  onClose,
}: AudioMetadataDrawerProps) {
  return (
    <SlideOverDrawer
      open={Boolean(editingItem)}
      title={editingItem ? `Recording: ${editingItem.fileName}` : 'Edit Recording'}
      subtitle={editingItem?.assetPath}
      copyId={editingItem?.assetPath}
      hasUnsavedChanges={hasUnsavedChanges}
      onClose={onClose}
    >
      {editingItem && (
        <div className="space-y-6">
          <form onSubmit={onSaveMetadata} className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-cream-border bg-cream-tint/35 p-3">
              <div className="min-w-0">
                <div className="text-xs font-bold text-cream-text">Audio Preview</div>
                <div className="text-[11px] text-cream-text2 tabular-nums">
                  {formatFileSize(editingItem.sizeBytes)} ·{' '}
                  {editingItem.isArchived ? 'Archived' : 'Active'}
                </div>
              </div>
              <button
                type="button"
                onClick={() => onTogglePlay(editingItem)}
                className="brand-btn-secondary inline-flex items-center gap-1.5 whitespace-nowrap px-3 py-1.5 text-xs"
              >
                {playingPath === editingItem.assetPath ? (
                  <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <Play className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>{playingPath === editingItem.assetPath ? 'Pause' : 'Play'}</span>
              </button>
            </div>

            {playingPath === editingItem.assetPath && (
              <div className="rounded-[14px] border border-cream-border bg-cream-tint/30 p-3">
                <AudioWaveformVisualizer
                  isPlaying={true}
                  currentTime={playCurrentTime}
                  duration={playDuration || Number(editDuration) || 0}
                  onSeek={onSeek}
                />
              </div>
            )}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="edit-speaker" className="block text-xs font-bold text-cream-text">
                  Speaker Name
                </label>
                <input
                  id="edit-speaker"
                  type="text"
                  value={editSpeaker}
                  onChange={(e) => onSpeakerChange(e.target.value)}
                  placeholder="e.g. Datu Ramon"
                  className="brand-input mt-1.5 w-full px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label htmlFor="edit-dialect" className="block text-xs font-bold text-cream-text">
                  Dialect / Variant
                </label>
                <input
                  id="edit-dialect"
                  type="text"
                  list="mansaka-dialect-list"
                  value={editDialect}
                  onChange={(e) => onDialectChange(e.target.value)}
                  placeholder="e.g. Mansaka (Maragusan)"
                  className="brand-input mt-1.5 w-full px-3 py-2 text-sm"
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="edit-duration" className="block text-xs font-bold text-cream-text">
                  Duration (seconds)
                </label>
                <button
                  type="button"
                  onClick={onAutoDetectDuration}
                  disabled={detectingDuration}
                  className="inline-flex items-center gap-1 text-[11px] font-bold text-forest-700 hover:underline disabled:opacity-50"
                >
                  <Clock className="h-3 w-3" aria-hidden="true" />
                  <span>{detectingDuration ? 'Detecting...' : 'Auto-detect from audio'}</span>
                </button>
              </div>
              <input
                id="edit-duration"
                type="number"
                step="0.1"
                min="0"
                value={editDuration}
                onChange={(e) => onDurationChange(e.target.value)}
                placeholder="e.g. 2.4"
                className="brand-input mt-1.5 w-full px-3 py-2 text-sm tabular-nums"
              />
            </div>

            <div>
              <label htmlFor="edit-notes" className="block text-xs font-bold text-cream-text">
                Recording Notes
              </label>
              <textarea
                id="edit-notes"
                rows={2}
                value={editNotes}
                onChange={(e) => onNotesChange(e.target.value)}
                placeholder="Speaker age/community, acoustic quality, validation notes..."
                className="brand-input mt-1.5 w-full px-3 py-2 text-sm"
              />
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={savingMeta}
                className="brand-btn-primary px-4 py-2 text-sm disabled:opacity-50"
              >
                {savingMeta ? 'Saving...' : 'Save Speaker Metadata'}
              </button>
            </div>
          </form>

          {/* Manage Linked Vocabulary Words */}
          <div className="space-y-3 border-t border-cream-border/70 pt-5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-cream-text">
                Linked Dictionary Entries ({linkedWords.length})
              </span>
              <span className="text-[11px] text-cream-text2">
                Words can hold multiple reference recordings
              </span>
            </div>

            {linkedWords.length === 0 ? (
              <p className="rounded-[12px] border border-cream-border bg-cream-tint/30 px-3 py-2.5 text-xs text-cream-text2">
                Not linked to any vocabulary word yet. Link a word below.
              </p>
            ) : (
              <div className="space-y-2">
                {linkedWords.map(({ entry, isPrimary }) => (
                  <div
                    key={entry.wordId}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-[12px] border border-cream-border bg-cream-surface px-3 py-2"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-cream-text">
                        {entry.mansakaWord}{' '}
                        <span className="font-normal text-cream-text2">
                          — {entry.englishTranslation}
                        </span>
                      </div>
                      <div className="text-[11px] font-semibold text-forest-700">
                        {isPrimary ? 'Primary recording' : 'Additional reference'}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {!isPrimary && (
                        <button
                          type="button"
                          onClick={() => onLinkWord(entry, editingItem.assetPath, true)}
                          className="inline-flex items-center gap-1 rounded-[10px] border border-forest-300 bg-forest-50 px-2.5 py-1 text-[11px] font-bold text-forest-700 hover:bg-forest-100 whitespace-nowrap"
                        >
                          <Star className="h-3 w-3" aria-hidden="true" />
                          <span>Make Primary</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onUnlinkWord(entry, editingItem.assetPath)}
                        className="inline-flex items-center gap-1 rounded-[10px] px-2 py-1 text-[11px] font-bold text-semantic-red-dark hover:bg-semantic-red/10 whitespace-nowrap"
                      >
                        <Unlink className="h-3 w-3" aria-hidden="true" />
                        <span>Unlink</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="space-y-2 rounded-[14px] border border-cream-border bg-cream-tint/25 p-3">
              <label htmlFor="link-word-search" className="block text-xs font-bold text-cream-text">
                Link Another Dictionary Word
              </label>
              <input
                id="link-word-search"
                type="search"
                value={editWordSearch}
                onChange={(e) => onWordSearchChange(e.target.value)}
                placeholder="Search Mansaka or English headword..."
                className="brand-input w-full px-3 py-1.5 text-xs"
              />
              <div className="max-h-44 space-y-1 overflow-y-auto pr-1">
                {matchingEditWords.length === 0 ? (
                  <div className="py-2 text-center text-xs text-cream-text2">
                    No matching unlinked words found.
                  </div>
                ) : (
                  matchingEditWords.map((word) => {
                    const hasExisting =
                      normalizeVocabularyAudioRefs(word.audioRecordings, word.audioUrl).length > 0;
                    return (
                      <div
                        key={word.wordId}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] px-2.5 py-1.5 text-xs hover:bg-gold-50"
                      >
                        <div className="min-w-0">
                          <span className="font-semibold text-cream-text">{word.mansakaWord}</span>{' '}
                          <span className="text-cream-text2">— {word.englishTranslation}</span>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              onLinkWord(word, editingItem.assetPath, !hasExisting)
                            }
                            className="inline-flex items-center gap-1 rounded-[8px] border border-forest-300 bg-cream-surface px-2 py-1 text-[11px] font-bold text-forest-700 hover:bg-forest-50 whitespace-nowrap"
                          >
                            <Link2 className="h-3 w-3" aria-hidden="true" />
                            <span>{hasExisting ? 'Add Reference' : 'Link Primary'}</span>
                          </button>
                          {hasExisting && (
                            <button
                              type="button"
                              onClick={() => onLinkWord(word, editingItem.assetPath, true)}
                              className="inline-flex items-center gap-1 rounded-[8px] border border-cream-border bg-cream-surface px-2 py-1 text-[11px] font-bold text-cream-text hover:bg-gold-50 whitespace-nowrap"
                            >
                              <Star className="h-3 w-3 text-gold-600" aria-hidden="true" />
                              <span>Set Primary</span>
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </SlideOverDrawer>
  );
}
