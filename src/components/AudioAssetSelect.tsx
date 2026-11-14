import { useEffect, useMemo, useState } from 'react';
import { Music, RefreshCw, Search, Volume2, X } from 'lucide-react';
import { MANSAKA_AUDIO_CATALOG, type AudioCatalogItem } from '../lib/audioCatalog';
import { fetchSupabaseAudioFiles } from '../lib/supabaseClient';
import { resolveSupabaseAudioUrl } from '../lib/supabaseStorage';

interface AudioAssetSelectProps {
  value: string;
  onChange: (value: string) => void;
  id?: string;
  placeholder?: string;
}

export function AudioAssetSelect({
  value,
  onChange,
  id,
  placeholder = 'audio/dataset/... or URL',
}: AudioAssetSelectProps) {
  const [isPlaying, setIsPlaying] = useState(false);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);
  const [supabaseFiles, setSupabaseFiles] = useState<string[]>([]);
  const [fetchError, setFetchError] = useState<string | null>(null);

  const loadSupabaseAudio = async (forceRefresh = false) => {
    setLoading(true);
    setFetchError(null);
    try {
      const paths = await fetchSupabaseAudioFiles(forceRefresh);
      setSupabaseFiles(paths);
      if (paths.length === 0) {
        setFetchError('No audio files found in Supabase storage bucket "audio".');
      }
    } catch (err) {
      setFetchError(err instanceof Error ? err.message : 'Failed to load from Supabase.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadSupabaseAudio(false);
  }, []);

  const catalog = useMemo(() => {
    const map = new Map<string, AudioCatalogItem>();
    for (const item of MANSAKA_AUDIO_CATALOG) {
      map.set(item.path, item);
    }
    for (const path of supabaseFiles) {
      if (!map.has(path)) {
        const segments = path.split('/');
        const fileName = segments[segments.length - 1] ?? path;
        const wordFolder = segments.length > 2 ? segments[segments.length - 2] : '';
        const cleanWord = wordFolder.replace(/_/g, ' ');
        const label = cleanWord
          ? `${cleanWord.charAt(0).toUpperCase() + cleanWord.slice(1)} (${fileName})`
          : fileName;
        const category = cleanWord
          ? cleanWord.charAt(0).toUpperCase() + cleanWord.slice(1)
          : 'Dataset Audio';
        map.set(path, {
          path,
          label,
          category,
        });
      }
    }
    return Array.from(map.values());
  }, [supabaseFiles]);

  const filteredCatalog = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return catalog;
    return catalog.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.path.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q)
    );
  }, [catalog, search]);

  const handleTestPlay = () => {
    const resolved = resolveSupabaseAudioUrl(value);
    if (!resolved) return;
    try {
      const audio = new Audio(resolved);
      setIsPlaying(true);
      audio.onended = () => setIsPlaying(false);
      audio.onerror = () => {
        setIsPlaying(false);
        if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
          const utt = new SpeechSynthesisUtterance(value);
          window.speechSynthesis.speak(utt);
        }
      };
      void audio.play().catch(() => setIsPlaying(false));
    } catch {
      setIsPlaying(false);
    }
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <input
          id={id}
          type="text"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          className="brand-input flex-1 px-3.5 py-2 font-mono text-sm"
        />
        {value.trim() && (
          <button
            type="button"
            onClick={handleTestPlay}
            className="brand-btn-secondary inline-flex items-center gap-1.5 whitespace-nowrap px-3 py-2 text-xs text-forest-500"
            title="Preview audio asset"
          >
            <Volume2 className="h-4 w-4" aria-hidden="true" />
            <span>{isPlaying ? 'Playing...' : 'Test'}</span>
          </button>
        )}
      </div>

      <div className="rounded-[16px] border border-cream-border bg-cream-surface p-2.5 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="relative flex-1">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-cream-text3"
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search audio (e.g. dataset, greetings, isa)..."
              className="brand-input w-full py-1.5 pl-9 pr-8 text-xs font-medium"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-cream-text2 hover:text-cream-text"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => void loadSupabaseAudio(true)}
            disabled={loading}
            className="brand-btn-secondary inline-flex items-center gap-1 whitespace-nowrap px-2.5 py-1.5 text-xs text-forest-500 disabled:opacity-50"
            title="Refresh audio list from Supabase Storage"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>

        {fetchError && (
          <p className="text-[11px] font-medium text-terracotta px-1">
            {fetchError}
          </p>
        )}

        <div className="max-h-40 space-y-1 overflow-y-auto pr-1">
          {filteredCatalog.length === 0 ? (
            <div className="py-3 text-center text-xs text-cream-text2">
              {loading ? 'Fetching files from Supabase Storage...' : 'No audio files found.'}
            </div>
          ) : (
            filteredCatalog.map((item) => {
              const isSelected = value === item.path;
              return (
                <button
                  key={item.path}
                  type="button"
                  onClick={() => onChange(item.path)}
                  className={`flex w-full items-center justify-between gap-2 rounded-[12px] px-2.5 py-1.5 text-left text-xs transition-colors ${
                    isSelected
                      ? 'bg-gold-500 text-forest-900 font-bold'
                      : 'hover:bg-gold-50 text-cream-text'
                  }`}
                >
                  <span className="flex items-center gap-2 truncate">
                    <Music className="h-3.5 w-3.5 shrink-0 opacity-70" aria-hidden="true" />
                    <span className="truncate">{item.label}</span>
                  </span>
                  <span className="font-mono text-[11px] opacity-75 shrink-0">{item.path}</span>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
