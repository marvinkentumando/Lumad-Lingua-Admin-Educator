import { useMemo, useState, type FormEvent } from 'react';
import { Pencil, Plus, Search, Trash2, Volume2 } from 'lucide-react';
import type { VocabularyEntry } from '../types/lumad';
import { ConfirmDialog } from './ConfirmDialog';
import { SlideOverDrawer } from './SlideOverDrawer';

interface VocabularyViewProps {
  vocabulary: VocabularyEntry[];
  onCreate: (word: VocabularyEntry) => Promise<void>;
  onUpdate: (wordId: string, patch: Partial<VocabularyEntry>) => Promise<void>;
  onDelete: (wordId: string) => Promise<void>;
}

const PARTS_OF_SPEECH = ['Noun', 'Verb', 'Adjective', 'Adverb', 'Phrase', 'Interjection', 'Pronoun'];

export function VocabularyView({ vocabulary, onCreate, onUpdate, onDelete }: VocabularyViewProps) {
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [posFilter, setPosFilter] = useState<string>('all');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editingWord, setEditingWord] = useState<VocabularyEntry | null>(null);
  const [deletingWord, setDeletingWord] = useState<VocabularyEntry | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [speakingId, setSpeakingId] = useState<string | null>(null);

  const [formState, setFormState] = useState<VocabularyEntry>({
    wordId: '',
    mansakaWord: '',
    englishTranslation: '',
    partOfSpeech: 'Noun',
    category: 'Foundations',
    exampleSentenceMansaka: '',
    exampleSentenceEnglish: '',
    audioUrl: '',
  });

  const categories = useMemo(
    () => Array.from(new Set(vocabulary.map((v) => v.category).filter(Boolean))).sort(),
    [vocabulary]
  );

  const filteredVocabulary = useMemo(() => {
    const q = search.trim().toLowerCase();
    return vocabulary.filter((v) => {
      if (categoryFilter !== 'all' && v.category !== categoryFilter) return false;
      if (posFilter !== 'all' && v.partOfSpeech !== posFilter) return false;
      if (!q) return true;
      return (
        v.mansakaWord.toLowerCase().includes(q) ||
        v.englishTranslation.toLowerCase().includes(q) ||
        v.exampleSentenceMansaka.toLowerCase().includes(q) ||
        v.exampleSentenceEnglish.toLowerCase().includes(q) ||
        v.wordId.toLowerCase().includes(q)
      );
    });
  }, [vocabulary, search, categoryFilter, posFilter]);

  const openCreate = () => {
    setEditingWord(null);
    setFormError(null);
    setFormState({
      wordId: `word_${String(vocabulary.length + 1).padStart(3, '0')}`,
      mansakaWord: '',
      englishTranslation: '',
      partOfSpeech: 'Noun',
      category: categories[0] ?? 'Foundations',
      exampleSentenceMansaka: '',
      exampleSentenceEnglish: '',
      audioUrl: '',
    });
    setDrawerOpen(true);
  };

  const openEdit = (entry: VocabularyEntry) => {
    setEditingWord(entry);
    setFormError(null);
    setFormState({ ...entry });
    setDrawerOpen(true);
  };

  const handlePreviewSpeech = (entry: VocabularyEntry) => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(entry.mansakaWord);
      utterance.rate = 0.85;
      utterance.onend = () => setSpeakingId(null);
      utterance.onerror = () => setSpeakingId(null);
      setSpeakingId(entry.wordId);
      window.speechSynthesis.speak(utterance);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!formState.wordId.trim() || !formState.mansakaWord.trim() || !formState.englishTranslation.trim()) {
      setFormError('Word ID, Mansaka word, and English translation are required.');
      return;
    }
    setSaving(true);
    setFormError(null);
    try {
      const payload: VocabularyEntry = {
        ...formState,
        wordId: formState.wordId.trim(),
        mansakaWord: formState.mansakaWord.trim(),
        englishTranslation: formState.englishTranslation.trim(),
        partOfSpeech: formState.partOfSpeech.trim() || 'Noun',
        category: formState.category.trim() || 'General',
        exampleSentenceMansaka: formState.exampleSentenceMansaka.trim(),
        exampleSentenceEnglish: formState.exampleSentenceEnglish.trim(),
        audioUrl: formState.audioUrl.trim(),
      };
      if (editingWord) {
        await onUpdate(editingWord.wordId, payload);
      } else {
        await onCreate(payload);
      }
      setDrawerOpen(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save vocabulary entry.');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingWord) return;
    setSaving(true);
    try {
      await onDelete(deletingWord.wordId);
      setDeletingWord(null);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3 flex-1 min-w-[260px]">
          <div className="relative flex-1 max-w-sm min-w-[220px]">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search Mansaka or English..."
              className="w-full rounded-md border border-slate-200 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700"
              aria-label="Search vocabulary dictionary"
            />
          </div>

          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            aria-label="Filter vocabulary by category"
            className="rounded-md border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700"
          >
            <option value="all">All Categories ({vocabulary.length})</option>
            {categories.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>

          <select
            value={posFilter}
            onChange={(e) => setPosFilter(e.target.value)}
            aria-label="Filter vocabulary by part of speech"
            className="rounded-md border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700"
          >
            <option value="all">All Parts of Speech</option>
            {PARTS_OF_SPEECH.map((pos) => (
              <option key={pos} value={pos}>
                {pos}
              </option>
            ))}
          </select>
        </div>

        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center gap-2 whitespace-nowrap shrink-0 rounded-md bg-emerald-700 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-emerald-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          <span>Add Word</span>
        </button>
      </div>

      <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                <th className="px-4 py-3">Mansaka Term</th>
                <th className="px-4 py-3">English Translation</th>
                <th className="px-4 py-3">Grammar &amp; Category</th>
                <th className="px-4 py-3">Example Usage</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredVocabulary.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-12 text-center text-sm text-slate-500">
                    {vocabulary.length === 0 ? (
                      <div className="space-y-3">
                        <p>No dictionary entries added yet.</p>
                        <button
                          type="button"
                          onClick={openCreate}
                          className="rounded-md bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800"
                        >
                          Add First Dictionary Entry
                        </button>
                      </div>
                    ) : (
                      'No dictionary entries match your search.'
                    )}
                  </td>
                </tr>
              ) : (
                filteredVocabulary.map((entry) => (
                  <tr key={entry.wordId} className="transition-colors hover:bg-slate-50">
                    <td className="px-4 py-3 align-top">
                      <div className="font-semibold text-slate-900">{entry.mansakaWord}</div>
                      <div className="mt-0.5 font-mono text-[11px] text-slate-400">
                        {entry.wordId}
                      </div>
                    </td>
                    <td className="px-4 py-3 align-top font-medium text-slate-800">
                      {entry.englishTranslation}
                    </td>
                    <td className="px-4 py-3 align-top text-xs text-slate-600">
                      <div>
                        <span>{entry.partOfSpeech}</span>
                        <span aria-hidden="true"> · </span>
                        <span className="text-slate-500">{entry.category}</span>
                      </div>
                      {entry.audioUrl && (
                        <div className="mt-1 font-mono text-[11px] text-slate-400 truncate max-w-[200px]">
                          {entry.audioUrl}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 align-top text-xs">
                      <div className="text-slate-800">{entry.exampleSentenceMansaka || '—'}</div>
                      <div className="mt-0.5 text-slate-500">{entry.exampleSentenceEnglish}</div>
                    </td>
                    <td className="px-4 py-3 align-top text-right">
                      <div className="inline-flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => handlePreviewSpeech(entry)}
                          className={`rounded-md p-2 transition-colors ${
                            speakingId === entry.wordId
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'text-slate-500 hover:bg-slate-100 hover:text-emerald-700'
                          }`}
                          title="Preview pronunciation"
                          aria-label={`Pronounce ${entry.mansakaWord}`}
                        >
                          <Volume2 className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => openEdit(entry)}
                          className="rounded-md p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                          aria-label={`Edit ${entry.mansakaWord}`}
                        >
                          <Pencil className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeletingWord(entry)}
                          className="rounded-md p-2 text-slate-500 hover:bg-red-50 hover:text-red-600"
                          aria-label={`Delete ${entry.mansakaWord}`}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <SlideOverDrawer
        open={drawerOpen}
        title={
          editingWord
            ? `Edit Dictionary Entry: ${editingWord.mansakaWord}`
            : 'Add Vocabulary Entry'
        }
        subtitle={
          editingWord ? `Document ID: vocabulary/${editingWord.wordId}` : 'Collection: vocabulary'
        }
        onClose={() => setDrawerOpen(false)}
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="vocab-id" className="block text-xs font-medium text-slate-700">
                Document ID (`wordId`)
              </label>
              <input
                id="vocab-id"
                type="text"
                value={formState.wordId}
                disabled={Boolean(editingWord)}
                onChange={(e) => setFormState((prev) => ({ ...prev, wordId: e.target.value }))}
                className="mt-1.5 w-full rounded-md border border-slate-200 px-3 py-2 font-mono text-sm text-slate-900 disabled:bg-slate-50 disabled:text-slate-500"
                required
              />
            </div>

            <div>
              <label htmlFor="vocab-pos" className="block text-xs font-medium text-slate-700">
                Part of Speech (`partOfSpeech`)
              </label>
              <select
                id="vocab-pos"
                value={formState.partOfSpeech}
                onChange={(e) =>
                  setFormState((prev) => ({ ...prev, partOfSpeech: e.target.value }))
                }
                className="mt-1.5 w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900"
              >
                {PARTS_OF_SPEECH.map((pos) => (
                  <option key={pos} value={pos}>
                    {pos}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="vocab-mansaka" className="block text-xs font-medium text-slate-700">
                Mansaka Word (`mansakaWord`)
              </label>
              <input
                id="vocab-mansaka"
                type="text"
                value={formState.mansakaWord}
                onChange={(e) =>
                  setFormState((prev) => ({ ...prev, mansakaWord: e.target.value }))
                }
                className="mt-1.5 w-full rounded-md border border-slate-200 px-3 py-2 text-sm text-slate-900"
                required
              />
            </div>

            <div>
              <label htmlFor="vocab-english" className="block text-xs font-medium text-slate-700">
                English Translation (`englishTranslation`)
              </label>
              <input
                id="vocab-english"
                type="text"
                value={formState.englishTranslation}
                onChange={(e) =>
                  setFormState((prev) => ({ ...prev, englishTranslation: e.target.value }))
                }
                className="mt-1.5 w-full rounded-md border border-slate-200 px-3 py-2 text-sm text-slate-900"
                required
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="vocab-cat" className="block text-xs font-medium text-slate-700">
                Category (`category`)
              </label>
              <input
                id="vocab-cat"
                type="text"
                value={formState.category}
                onChange={(e) => setFormState((prev) => ({ ...prev, category: e.target.value }))}
                placeholder="e.g., Greetings, Family, Nature"
                className="mt-1.5 w-full rounded-md border border-slate-200 px-3 py-2 text-sm text-slate-900"
              />
            </div>

            <div>
              <label htmlFor="vocab-audio" className="block text-xs font-medium text-slate-700">
                Audio URL (`audioUrl`)
              </label>
              <input
                id="vocab-audio"
                type="text"
                value={formState.audioUrl}
                onChange={(e) => setFormState((prev) => ({ ...prev, audioUrl: e.target.value }))}
                placeholder="assets/audio/vocab/..."
                className="mt-1.5 w-full rounded-md border border-slate-200 px-3 py-2 font-mono text-sm text-slate-900"
              />
            </div>
          </div>

          <div>
            <label htmlFor="vocab-ex-mansaka" className="block text-xs font-medium text-slate-700">
              Example Sentence — Mansaka (`exampleSentenceMansaka`)
            </label>
            <textarea
              id="vocab-ex-mansaka"
              rows={2}
              value={formState.exampleSentenceMansaka}
              onChange={(e) =>
                setFormState((prev) => ({ ...prev, exampleSentenceMansaka: e.target.value }))
              }
              className="mt-1.5 w-full rounded-md border border-slate-200 px-3 py-2 text-sm text-slate-900"
            />
          </div>

          <div>
            <label htmlFor="vocab-ex-english" className="block text-xs font-medium text-slate-700">
              Example Sentence — English (`exampleSentenceEnglish`)
            </label>
            <textarea
              id="vocab-ex-english"
              rows={2}
              value={formState.exampleSentenceEnglish}
              onChange={(e) =>
                setFormState((prev) => ({ ...prev, exampleSentenceEnglish: e.target.value }))
              }
              className="mt-1.5 w-full rounded-md border border-slate-200 px-3 py-2 text-sm text-slate-900"
            />
          </div>

          {formError && (
            <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">
              {formError}
            </p>
          )}

          <div className="flex items-center justify-end gap-3 border-t border-slate-100 pt-4">
            <button
              type="button"
              onClick={() => setDrawerOpen(false)}
              className="rounded-md border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-md bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-50"
            >
              {saving ? 'Saving...' : editingWord ? 'Update Word' : 'Add Word'}
            </button>
          </div>
        </form>
      </SlideOverDrawer>

      <ConfirmDialog
        open={Boolean(deletingWord)}
        title="Delete Dictionary Entry"
        description={
          deletingWord
            ? `Remove "${deletingWord.mansakaWord}" (${deletingWord.englishTranslation}) from the Mansaka-English dictionary?`
            : ''
        }
        confirmLabel="Delete Word"
        isLoading={saving}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeletingWord(null)}
      />
    </div>
  );
}
