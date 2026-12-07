import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from 'react';
import {
  Archive,
  ArchiveRestore,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Folder,
  FolderOpen,
  FolderTree,
  LayoutList,
  Link2,
  Mic,
  Pause,
  Pencil,
  Play,
  RefreshCw,
  Replace,
  Search,
  Sparkles,
  Star,
  Trash2,
  Unlink,
  Upload,
  X,
} from 'lucide-react';
import {
  formatAudioDuration,
  formatFileSize,
  getAudioAssetFileName,
  getAudioFolderLabel,
  getAudioFolderPath,
  normalizeVocabularyAudioRefs,
  syncVocabularyPrimaryAudio,
} from '../lib/audioHelpers';
import { findBatchAudioMatches, type AutoMatchCandidate } from '../lib/audioBatchMatch';
import {
  deleteAudioRecordingMetadata,
  fetchAudioRecordingsMetadata,
  saveAudioRecordingMetadata,
} from '../lib/firestoreService';
import {
  archiveSupabaseAudioFile,
  deleteSupabaseAudioFile,
  fetchSupabaseAudioInventory,
  probeAudioDurationSeconds,
  replaceSupabaseAudioFile,
  restoreSupabaseAudioFile,
  SUPABASE_AUDIO_BUCKET,
  uploadSupabaseAudioFile,
  type SupabaseAudioObject,
} from '../lib/supabaseClient';
import { resolveSupabaseAudioUrl } from '../lib/supabaseStorage';
import { useFocusTrap } from '../lib/useFocusTrap';
import type {
  AudioRecordingMetadata,
  LearningActivity,
  Lesson,
  LessonFlashcard,
  VocabularyAudioReference,
  VocabularyEntry,
} from '../types/lumad';
import { ConfirmDialog } from './ConfirmDialog';
import { SlideOverDrawer } from './SlideOverDrawer';
import { TableRowsSkeleton } from './SkeletonLoaders';
import { AudioWaveformVisualizer } from './AudioWaveformVisualizer';

interface AudioRecordingsViewProps {
  vocabulary: VocabularyEntry[];
  activities: LearningActivity[];
  lessons?: Lesson[];
  readOnly?: boolean;
  onSyncVocabularyAudio: (
    updates: Array<{
      wordId: string;
      audioUrl: string;
      audioRecordings: VocabularyAudioReference[];
    }>
  ) => Promise<void>;
  onSyncActivityAudio: (
    updates: Array<{ activityId: string; audioAssetPath: string }>
  ) => Promise<void>;
  onSyncLessonFlashcardAudio?: (
    updates: Array<{ lessonId: string; flashcards: LessonFlashcard[] }>
  ) => Promise<void>;
  onLogAudioEvent?: (input: {
    action: 'create' | 'update' | 'delete';
    targetId: string;
    summary: string;
    details?: Record<string, unknown>;
  }) => void;
  onNotify?: (message: string) => void;
}

type StatusFilter = 'active' | 'archived' | 'all';
type AssignmentFilter = 'all' | 'linked' | 'unlinked' | 'missing_speaker';

const DIALECT_SUGGESTIONS = [
  'Mansaka (Mainline)',
  'Mansaka (Maragusan)',
  'Mansaka (Pantukan)',
  'Mansaka (Mabini)',
  'Mansaka (Compostela)',
  'Mansaka (Nabunturan)',
  'Mansaka (Tagum)',
];

const PAGE_SIZE_OPTIONS = [15, 25, 50, 100] as const;

export function AudioRecordingsView({
  vocabulary,
  activities,
  lessons = [],
  readOnly = false,
  onSyncVocabularyAudio,
  onSyncActivityAudio,
  onSyncLessonFlashcardAudio,
  onLogAudioEvent,
  onNotify,
}: AudioRecordingsViewProps) {
  const [inventory, setInventory] = useState<SupabaseAudioObject[]>([]);
  const [metadataMap, setMetadataMap] = useState<Record<string, AudioRecordingMetadata>>({});
  const [metadataRestricted, setMetadataRestricted] = useState(false);
  const [loading, setLoading] = useState(true);
  const [actionError, setActionError] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('active');
  const [assignmentFilter, setAssignmentFilter] = useState<AssignmentFilter>('all');
  const [dialectFilter, setDialectFilter] = useState<string>('all');
  const [folderFilter, setFolderFilter] = useState<string>('all');
  const [viewMode, setViewMode] = useState<'grouped' | 'list'>('grouped');
  const [folderToggleOverrides, setFolderToggleOverrides] = useState<Record<string, boolean>>({});
  const [pageSize, setPageSize] = useState<number>(25);
  const [currentPage, setCurrentPage] = useState(1);

  const [playingPath, setPlayingPath] = useState<string | null>(null);
  const [playCurrentTime, setPlayCurrentTime] = useState<number>(0);
  const [playDuration, setPlayDuration] = useState<number>(0);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const isMountedRef = useRef(true);

  // Upload drawer state
  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploadFolder, setUploadFolder] = useState('');
  const [uploadSpeaker, setUploadSpeaker] = useState('');
  const [uploadDialect, setUploadDialect] = useState('Mansaka (Mainline)');
  const [uploadDuration, setUploadDuration] = useState('');
  const [uploadNotes, setUploadNotes] = useState('');
  const [uploadWordSearch, setUploadWordSearch] = useState('');
  const [uploadLinkedWordIds, setUploadLinkedWordIds] = useState<string[]>([]);
  const [uploadAsPrimary, setUploadAsPrimary] = useState(true);
  const [uploading, setUploading] = useState(false);

  // Edit metadata + word links drawer state
  const [editingItem, setEditingItem] = useState<SupabaseAudioObject | null>(null);
  const [editSpeaker, setEditSpeaker] = useState('');
  const [editDialect, setEditDialect] = useState('');
  const [editDuration, setEditDuration] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [editWordSearch, setEditWordSearch] = useState('');
  const [detectingDuration, setDetectingDuration] = useState(false);
  const [savingMeta, setSavingMeta] = useState(false);

  // Replace / archive / delete state
  const replaceInputRef = useRef<HTMLInputElement | null>(null);
  const [replaceTarget, setReplaceTarget] = useState<SupabaseAudioObject | null>(null);
  const [busyPath, setBusyPath] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<SupabaseAudioObject | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Batch auto-match state
  const [autoMatchOpen, setAutoMatchOpen] = useState(false);
  const autoMatchModalRef = useRef<HTMLDivElement>(null);
  const [autoMatchCandidates, setAutoMatchCandidates] = useState<AutoMatchCandidate[]>([]);
  const [autoMatchMakePrimary, setAutoMatchMakePrimary] = useState(false);
  const [applyingAutoMatch, setApplyingAutoMatch] = useState(false);

  useFocusTrap({
    open: autoMatchOpen,
    containerRef: autoMatchModalRef,
    onEscape: () => {
      if (!applyingAutoMatch) setAutoMatchOpen(false);
    },
  });

  const loadAll = useCallback(async (forceRefresh = false) => {
    setLoading(true);
    setActionError(null);
    try {
      const [storageItems, metaResult] = await Promise.all([
        fetchSupabaseAudioInventory(forceRefresh),
        fetchAudioRecordingsMetadata(forceRefresh),
      ]);
      setInventory(storageItems);
      setMetadataMap(metaResult.records);
      setMetadataRestricted(metaResult.restricted);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to load audio recordings.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    isMountedRef.current = true;
    void loadAll(false);
    return () => {
      isMountedRef.current = false;
      audioRef.current?.pause();
      audioRef.current = null;
    };
  }, [loadAll]);

  // Build map: assetPath -> linked vocabulary entries (and whether primary)
  const wordLinksByPath = useMemo(() => {
    const map = new Map<
      string,
      Array<{ entry: VocabularyEntry; isPrimary: boolean }>
    >();

    for (const entry of vocabulary) {
      const refs = normalizeVocabularyAudioRefs(entry.audioRecordings, entry.audioUrl);
      for (const ref of refs) {
        const list = map.get(ref.path) ?? [];
        list.push({ entry, isPrimary: Boolean(ref.isPrimary) });
        map.set(ref.path, list);
      }
    }
    return map;
  }, [vocabulary]);

  const activityLinksByPath = useMemo(() => {
    const map = new Map<string, LearningActivity[]>();
    for (const act of activities) {
      const p = act.audioAssetPath.trim();
      if (!p) continue;
      const list = map.get(p) ?? [];
      list.push(act);
      map.set(p, list);
    }
    return map;
  }, [activities]);

  // Include referenced paths even if not yet returned by storage listing (e.g. external URL or unlisted)
  const combinedRecordings = useMemo(() => {
    const byPath = new Map<string, SupabaseAudioObject>();
    for (const obj of inventory) {
      byPath.set(obj.assetPath, {
        ...obj,
        folderPath: obj.folderPath || getAudioFolderPath(obj.assetPath, SUPABASE_AUDIO_BUCKET),
        folder: obj.folder || getAudioFolderLabel(obj.assetPath, SUPABASE_AUDIO_BUCKET),
      });
    }
    for (const [path] of wordLinksByPath.entries()) {
      if (!byPath.has(path) && !path.startsWith('http://') && !path.startsWith('https://')) {
        byPath.set(path, {
          assetPath: path,
          objectKey: path.replace(/^audio\//, ''),
          fileName: getAudioAssetFileName(path),
          folder: getAudioFolderLabel(path, SUPABASE_AUDIO_BUCKET),
          folderPath: getAudioFolderPath(path, SUPABASE_AUDIO_BUCKET),
          isArchived: path.includes('/archived/'),
        });
      }
    }
    return Array.from(byPath.values()).sort((a, b) => a.assetPath.localeCompare(b.assetPath));
  }, [inventory, wordLinksByPath]);

  const availableFolders = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of combinedRecordings) {
      if (statusFilter === 'active' && item.isArchived) continue;
      if (statusFilter === 'archived' && !item.isArchived) continue;
      counts.set(item.folderPath, (counts.get(item.folderPath) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .map(([folderPath, count]) => ({ folderPath, count }))
      .sort((a, b) => {
        if (a.folderPath === 'Root') return 1;
        if (b.folderPath === 'Root') return -1;
        return a.folderPath.localeCompare(b.folderPath);
      });
  }, [combinedRecordings, statusFilter]);

  const availableDialects = useMemo(() => {
    const set = new Set<string>();
    for (const meta of Object.values(metadataMap)) {
      if (meta.dialect.trim()) set.add(meta.dialect.trim());
    }
    for (const entry of vocabulary) {
      for (const ref of normalizeVocabularyAudioRefs(entry.audioRecordings, entry.audioUrl)) {
        if (ref.dialect?.trim()) set.add(ref.dialect.trim());
      }
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [metadataMap, vocabulary]);

  const getEffectiveSpeakerInfo = useCallback(
    (assetPath: string) => {
      const meta = metadataMap[assetPath];
      const linked = wordLinksByPath.get(assetPath) ?? [];
      let fallbackSpeaker = '';
      let fallbackDialect = '';
      let fallbackDuration: number | undefined;
      for (const { entry } of linked) {
        const ref = normalizeVocabularyAudioRefs(entry.audioRecordings, entry.audioUrl).find(
          (r) => r.path === assetPath
        );
        if (ref?.speakerName && !fallbackSpeaker) fallbackSpeaker = ref.speakerName;
        if (ref?.dialect && !fallbackDialect) fallbackDialect = ref.dialect;
        if (typeof ref?.durationSeconds === 'number' && fallbackDuration === undefined) {
          fallbackDuration = ref.durationSeconds;
        }
      }
      return {
        speakerName: meta?.speakerName?.trim() || fallbackSpeaker,
        dialect: meta?.dialect?.trim() || fallbackDialect,
        durationSeconds: meta?.durationSeconds ?? fallbackDuration,
        notes: meta?.notes ?? '',
      };
    },
    [metadataMap, wordLinksByPath]
  );

  const speakerInfoByPath = useMemo(() => {
    const map = new Map<
      string,
      { speakerName: string; dialect: string; durationSeconds?: number; notes: string }
    >();
    for (const item of combinedRecordings) {
      map.set(item.assetPath, getEffectiveSpeakerInfo(item.assetPath));
    }
    return map;
  }, [combinedRecordings, getEffectiveSpeakerInfo]);

  const summary = useMemo(() => {
    let activeCount = 0;
    let archivedCount = 0;
    let linkedCount = 0;
    let withSpeakerCount = 0;
    let totalBytes = 0;

    for (const item of combinedRecordings) {
      if (item.isArchived) archivedCount += 1;
      else activeCount += 1;
      if (typeof item.sizeBytes === 'number') totalBytes += item.sizeBytes;

      const wordLinks = wordLinksByPath.get(item.assetPath)?.length ?? 0;
      const actLinks = activityLinksByPath.get(item.assetPath)?.length ?? 0;
      if (wordLinks > 0 || actLinks > 0) linkedCount += 1;

      const info = speakerInfoByPath.get(item.assetPath);
      if (info && (info.speakerName || info.dialect)) withSpeakerCount += 1;
    }

    return {
      totalCount: combinedRecordings.length,
      activeCount,
      archivedCount,
      linkedCount,
      withSpeakerCount,
      totalBytes,
    };
  }, [combinedRecordings, wordLinksByPath, activityLinksByPath, speakerInfoByPath]);

  const filteredRecordings = useMemo(() => {
    const q = search.trim().toLowerCase();
    return combinedRecordings.filter((item) => {
      if (statusFilter === 'active' && item.isArchived) return false;
      if (statusFilter === 'archived' && !item.isArchived) return false;

      const wordLinks = wordLinksByPath.get(item.assetPath) ?? [];
      const actLinks = activityLinksByPath.get(item.assetPath) ?? [];
      const info = speakerInfoByPath.get(item.assetPath) ?? {
        speakerName: '',
        dialect: '',
        durationSeconds: undefined,
        notes: '',
      };

      if (assignmentFilter === 'linked' && wordLinks.length === 0 && actLinks.length === 0) {
        return false;
      }
      if (assignmentFilter === 'unlinked' && (wordLinks.length > 0 || actLinks.length > 0)) {
        return false;
      }
      if (assignmentFilter === 'missing_speaker' && (info.speakerName || info.dialect)) {
        return false;
      }
      if (folderFilter !== 'all' && item.folderPath !== folderFilter) {
        return false;
      }
      if (dialectFilter !== 'all' && info.dialect !== dialectFilter) {
        return false;
      }

      if (!q) return true;
      return (
        item.fileName.toLowerCase().includes(q) ||
        item.assetPath.toLowerCase().includes(q) ||
        item.folder.toLowerCase().includes(q) ||
        item.folderPath.toLowerCase().includes(q) ||
        info.speakerName.toLowerCase().includes(q) ||
        info.dialect.toLowerCase().includes(q) ||
        info.notes.toLowerCase().includes(q) ||
        wordLinks.some(
          ({ entry }) =>
            entry.mansakaWord.toLowerCase().includes(q) ||
            entry.englishTranslation.toLowerCase().includes(q)
        )
      );
    });
  }, [
    combinedRecordings,
    statusFilter,
    assignmentFilter,
    folderFilter,
    dialectFilter,
    search,
    wordLinksByPath,
    activityLinksByPath,
    speakerInfoByPath,
  ]);

  const groupedFolders = useMemo(() => {
    const groups = new Map<
      string,
      {
        folderPath: string;
        displayLabel: string;
        items: SupabaseAudioObject[];
        linkedCount: number;
        totalBytes: number;
      }
    >();

    for (const item of filteredRecordings) {
      let group = groups.get(item.folderPath);
      if (!group) {
        group = {
          folderPath: item.folderPath,
          displayLabel: item.folderPath === 'Root' ? 'Root Bucket' : item.folderPath,
          items: [],
          linkedCount: 0,
          totalBytes: 0,
        };
        groups.set(item.folderPath, group);
      }
      group.items.push(item);
      const wordLinks = wordLinksByPath.get(item.assetPath)?.length ?? 0;
      const actLinks = activityLinksByPath.get(item.assetPath)?.length ?? 0;
      if (wordLinks > 0 || actLinks > 0) group.linkedCount += 1;
      if (typeof item.sizeBytes === 'number') group.totalBytes += item.sizeBytes;
    }

    return Array.from(groups.values()).sort((a, b) => {
      if (a.folderPath === 'Root') return 1;
      if (b.folderPath === 'Root') return -1;
      return a.folderPath.localeCompare(b.folderPath);
    });
  }, [filteredRecordings, wordLinksByPath, activityLinksByPath]);

  const isFolderExpanded = useCallback(
    (folderPath: string, index: number) => {
      if (folderPath in folderToggleOverrides) {
        return folderToggleOverrides[folderPath];
      }
      if (search.trim() || folderFilter !== 'all' || groupedFolders.length <= 8) {
        return true;
      }
      return index < 4;
    },
    [folderToggleOverrides, search, folderFilter, groupedFolders.length]
  );

  const handleExpandAllFolders = () => {
    const next: Record<string, boolean> = {};
    for (const g of groupedFolders) next[g.folderPath] = true;
    setFolderToggleOverrides(next);
  };

  const handleCollapseAllFolders = () => {
    const next: Record<string, boolean> = {};
    for (const g of groupedFolders) next[g.folderPath] = false;
    setFolderToggleOverrides(next);
  };

  const totalItems = filteredRecordings.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const safePage = Math.min(currentPage, totalPages);

  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(totalPages);
    }
  }, [currentPage, totalPages]);

  const paginatedRecordings = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredRecordings.slice(start, start + pageSize);
  }, [filteredRecordings, safePage, pageSize]);

  const handleTogglePlay = (item: SupabaseAudioObject) => {
    if (playingPath === item.assetPath) {
      audioRef.current?.pause();
      setPlayingPath(null);
      setPlayCurrentTime(0);
      return;
    }

    audioRef.current?.pause();
    const resolved = resolveSupabaseAudioUrl(item.assetPath);
    if (!resolved) return;

    const audio = new Audio(resolved);
    audioRef.current = audio;
    setPlayingPath(item.assetPath);
    setPlayCurrentTime(0);
    const currentInfo = speakerInfoByPath.get(item.assetPath) ?? getEffectiveSpeakerInfo(item.assetPath);
    setPlayDuration(currentInfo.durationSeconds ?? 0);

    audio.ontimeupdate = () => {
      if (isMountedRef.current && audioRef.current === audio) {
        setPlayCurrentTime(audio.currentTime);
        if (Number.isFinite(audio.duration) && audio.duration > 0) {
          setPlayDuration(audio.duration);
        }
      }
    };

    audio.onloadedmetadata = () => {
      if (!isMountedRef.current || audioRef.current !== audio) return;
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        setPlayDuration(audio.duration);
      }
      const currentInfo = speakerInfoByPath.get(item.assetPath) ?? getEffectiveSpeakerInfo(item.assetPath);
      if (
        Number.isFinite(audio.duration) &&
        audio.duration > 0 &&
        currentInfo.durationSeconds === undefined
      ) {
        const rounded = Math.round(audio.duration * 10) / 10;
        const existing = metadataMap[item.assetPath];
        void saveAudioRecordingMetadata({
          assetPath: item.assetPath,
          speakerName: existing?.speakerName ?? '',
          dialect: existing?.dialect ?? '',
          durationSeconds: rounded,
          notes: existing?.notes,
          isArchived: item.isArchived,
          createdAt: existing?.createdAt,
        }).then(({ record }) => {
          if (isMountedRef.current) {
            setMetadataMap((prev) => ({ ...prev, [item.assetPath]: record }));
          }
        });
      }
    };
    audio.onended = () => {
      if (isMountedRef.current && audioRef.current === audio) {
        setPlayingPath(null);
        setPlayCurrentTime(0);
      }
    };
    audio.onerror = () => {
      if (isMountedRef.current && audioRef.current === audio) {
        setPlayingPath(null);
        setPlayCurrentTime(0);
        setActionError(`Unable to play audio file "${item.fileName}".`);
      }
    };
    void audio.play().catch(() => {
      if (isMountedRef.current && audioRef.current === audio) {
        setPlayingPath(null);
        setPlayCurrentTime(0);
      }
    });
  };

  const handleSeekAudio = (seconds: number) => {
    if (audioRef.current) {
      audioRef.current.currentTime = seconds;
      setPlayCurrentTime(seconds);
    }
  };

  const openEditDrawer = (item: SupabaseAudioObject) => {
    const info = getEffectiveSpeakerInfo(item.assetPath);
    setEditingItem(item);
    setEditSpeaker(info.speakerName);
    setEditDialect(info.dialect);
    setEditDuration(
      typeof info.durationSeconds === 'number' ? String(info.durationSeconds) : ''
    );
    setEditNotes(info.notes);
    setEditWordSearch('');
    setActionError(null);
  };

  const handleAutoDetectEditDuration = async () => {
    if (!editingItem) return;
    setDetectingDuration(true);
    try {
      const detected = await probeAudioDurationSeconds(editingItem.assetPath);
      if (detected !== null) {
        setEditDuration(String(detected));
      } else {
        setActionError('Could not read audio duration from this file.');
      }
    } finally {
      setDetectingDuration(false);
    }
  };

  const handleSaveMetadata = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingItem) return;
    setSavingMeta(true);
    setActionError(null);
    try {
      const parsedDuration =
        editDuration.trim() && Number.isFinite(Number(editDuration))
          ? Math.max(0, Math.round(Number(editDuration) * 10) / 10)
          : undefined;
      const existing = metadataMap[editingItem.assetPath];
      const { record, restricted } = await saveAudioRecordingMetadata({
        assetPath: editingItem.assetPath,
        speakerName: editSpeaker.trim(),
        dialect: editDialect.trim(),
        durationSeconds: parsedDuration,
        notes: editNotes.trim(),
        isArchived: editingItem.isArchived,
        createdAt: existing?.createdAt,
      });
      setMetadataMap((prev) => ({ ...prev, [editingItem.assetPath]: record }));
      setMetadataRestricted(restricted);

      // Sync speaker/dialect/duration onto any linked VocabularyEntry reference items
      const linkedWords = wordLinksByPath.get(editingItem.assetPath) ?? [];
      if (linkedWords.length > 0) {
        const updates = linkedWords.map(({ entry }) => {
          const refs = normalizeVocabularyAudioRefs(entry.audioRecordings, entry.audioUrl).map(
            (ref) =>
              ref.path === editingItem.assetPath
                ? {
                    ...ref,
                    ...(record.speakerName ? { speakerName: record.speakerName } : {}),
                    ...(record.dialect ? { dialect: record.dialect } : {}),
                    ...(typeof record.durationSeconds === 'number'
                      ? { durationSeconds: record.durationSeconds }
                      : {}),
                  }
                : ref
          );
          const synced = syncVocabularyPrimaryAudio(refs, entry.audioUrl);
          return {
            wordId: entry.wordId,
            audioUrl: synced.audioUrl,
            audioRecordings: synced.audioRecordings,
          };
        });
        await onSyncVocabularyAudio(updates);
      }

      onLogAudioEvent?.({
        action: 'update',
        targetId: editingItem.assetPath,
        summary: `Updated speaker metadata for ${editingItem.fileName}`,
        details: {
          speakerName: record.speakerName,
          dialect: record.dialect,
          durationSeconds: record.durationSeconds,
        },
      });
      onNotify?.('Speaker metadata saved.');
      setEditingItem(null);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to save speaker metadata.');
    } finally {
      setSavingMeta(false);
    }
  };

  const handleLinkWordToRecording = async (
    entry: VocabularyEntry,
    assetPath: string,
    makePrimary: boolean
  ) => {
    const info = getEffectiveSpeakerInfo(assetPath);
    const existingRefs = normalizeVocabularyAudioRefs(entry.audioRecordings, entry.audioUrl);
    const exists = existingRefs.some((r) => r.path === assetPath);
    const nextRefs: VocabularyAudioReference[] = exists
      ? existingRefs.map((r) => ({
          ...r,
          isPrimary: makePrimary ? r.path === assetPath : r.isPrimary,
        }))
      : [
          ...existingRefs.map((r) => (makePrimary ? { ...r, isPrimary: false } : r)),
          {
            path: assetPath,
            ...(info.speakerName ? { speakerName: info.speakerName } : {}),
            ...(info.dialect ? { dialect: info.dialect } : {}),
            ...(typeof info.durationSeconds === 'number'
              ? { durationSeconds: info.durationSeconds }
              : {}),
            isPrimary: makePrimary || existingRefs.length === 0,
          },
        ];

    const synced = syncVocabularyPrimaryAudio(nextRefs);
    await onSyncVocabularyAudio([
      {
        wordId: entry.wordId,
        audioUrl: synced.audioUrl,
        audioRecordings: synced.audioRecordings,
      },
    ]);
    onNotify?.(`Linked ${getAudioAssetFileName(assetPath)} to "${entry.mansakaWord}".`);
  };

  const handleUnlinkWordFromRecording = async (entry: VocabularyEntry, assetPath: string) => {
    const existingRefs = normalizeVocabularyAudioRefs(entry.audioRecordings, entry.audioUrl);
    const filtered = existingRefs.filter((r) => r.path !== assetPath);
    const synced = syncVocabularyPrimaryAudio(filtered);
    await onSyncVocabularyAudio([
      {
        wordId: entry.wordId,
        audioUrl: synced.audioUrl,
        audioRecordings: synced.audioRecordings,
      },
    ]);
    onNotify?.(`Unlinked ${getAudioAssetFileName(assetPath)} from "${entry.mansakaWord}".`);
  };

  const handleOpenAutoMatch = () => {
    const candidates = findBatchAudioMatches(
      combinedRecordings,
      vocabulary,
      wordLinksByPath,
      activityLinksByPath
    );
    setAutoMatchCandidates(candidates);
    setAutoMatchOpen(true);
  };

  const handleApplyAutoMatch = async () => {
    const selected = autoMatchCandidates.filter((c) => c.selected);
    if (selected.length === 0) return;

    setApplyingAutoMatch(true);
    setActionError(null);
    try {
      const groupedByWord = new Map<string, AutoMatchCandidate[]>();
      for (const candidate of selected) {
        const list = groupedByWord.get(candidate.vocabulary.wordId) ?? [];
        list.push(candidate);
        groupedByWord.set(candidate.vocabulary.wordId, list);
      }

      const updates: Array<{
        wordId: string;
        audioUrl: string;
        audioRecordings: VocabularyAudioReference[];
      }> = [];

      for (const [, wordCandidates] of groupedByWord.entries()) {
        const entry = wordCandidates[0].vocabulary;
        let refs = normalizeVocabularyAudioRefs(entry.audioRecordings, entry.audioUrl);

        for (let idx = 0; idx < wordCandidates.length; idx += 1) {
          const { recording } = wordCandidates[idx];
          const info = getEffectiveSpeakerInfo(recording.assetPath);
          const alreadyHas = refs.some((r) => r.path === recording.assetPath);
          if (alreadyHas) continue;

          const makePrimary = autoMatchMakePrimary && idx === 0;
          if (makePrimary) {
            refs = refs.map((r) => ({ ...r, isPrimary: false }));
          }
          refs.push({
            path: recording.assetPath,
            ...(info.speakerName ? { speakerName: info.speakerName } : {}),
            ...(info.dialect ? { dialect: info.dialect } : {}),
            ...(typeof info.durationSeconds === 'number'
              ? { durationSeconds: info.durationSeconds }
              : {}),
            isPrimary: makePrimary || refs.length === 0,
          });
        }

        const synced = syncVocabularyPrimaryAudio(refs);
        updates.push({
          wordId: entry.wordId,
          audioUrl: synced.audioUrl,
          audioRecordings: synced.audioRecordings,
        });
      }

      await onSyncVocabularyAudio(updates);

      onLogAudioEvent?.({
        action: 'update',
        targetId: 'batch_auto_match',
        summary: `Auto-matched ${selected.length} recording(s) to ${updates.length} dictionary word(s)`,
        details: { matchedRecordings: selected.length, updatedWords: updates.length },
      });
      onNotify?.(
        `Auto-linked ${selected.length} recording${selected.length === 1 ? '' : 's'} to ${updates.length} word${updates.length === 1 ? '' : 's'}.`
      );
      setAutoMatchOpen(false);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to apply batch audio links.');
    } finally {
      setApplyingAutoMatch(false);
    }
  };

  const handleUploadFileSelected = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadFile(file);
    const detected = await probeAudioDurationSeconds(file);
    if (detected !== null) {
      setUploadDuration(String(detected));
    }
  };

  const handleUploadSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!uploadFile) {
      setActionError('Please choose an audio file to upload.');
      return;
    }
    setUploading(true);
    setActionError(null);
    try {
      const assetPath = await uploadSupabaseAudioFile(uploadFile, uploadFolder);
      const parsedDuration =
        uploadDuration.trim() && Number.isFinite(Number(uploadDuration))
          ? Math.max(0, Math.round(Number(uploadDuration) * 10) / 10)
          : undefined;
      const { record, restricted } = await saveAudioRecordingMetadata({
        assetPath,
        speakerName: uploadSpeaker.trim(),
        dialect: uploadDialect.trim(),
        durationSeconds: parsedDuration,
        notes: uploadNotes.trim(),
        isArchived: false,
      });
      setMetadataMap((prev) => ({ ...prev, [assetPath]: record }));
      setMetadataRestricted(restricted);

      if (uploadLinkedWordIds.length > 0) {
        const selectedSet = new Set(uploadLinkedWordIds);
        const updates = vocabulary
          .filter((w) => selectedSet.has(w.wordId))
          .map((entry) => {
            const existing = normalizeVocabularyAudioRefs(entry.audioRecordings, entry.audioUrl);
            const nextRefs: VocabularyAudioReference[] = [
              ...existing.map((r) => (uploadAsPrimary ? { ...r, isPrimary: false } : r)),
              {
                path: assetPath,
                ...(record.speakerName ? { speakerName: record.speakerName } : {}),
                ...(record.dialect ? { dialect: record.dialect } : {}),
                ...(typeof record.durationSeconds === 'number'
                  ? { durationSeconds: record.durationSeconds }
                  : {}),
                isPrimary: uploadAsPrimary || existing.length === 0,
              },
            ];
            const synced = syncVocabularyPrimaryAudio(nextRefs);
            return {
              wordId: entry.wordId,
              audioUrl: synced.audioUrl,
              audioRecordings: synced.audioRecordings,
            };
          });
        await onSyncVocabularyAudio(updates);
      }

      const freshInventory = await fetchSupabaseAudioInventory(true);
      setInventory(freshInventory);

      onLogAudioEvent?.({
        action: 'create',
        targetId: assetPath,
        summary: `Uploaded audio recording ${getAudioAssetFileName(assetPath)}`,
        details: {
          speakerName: record.speakerName,
          dialect: record.dialect,
          linkedWordCount: uploadLinkedWordIds.length,
        },
      });
      onNotify?.(`Uploaded ${getAudioAssetFileName(assetPath)}.`);
      setUploadOpen(false);
      setUploadFile(null);
      setUploadFolder('');
      setUploadSpeaker('');
      setUploadDuration('');
      setUploadNotes('');
      setUploadLinkedWordIds([]);
      setUploadWordSearch('');
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to upload audio file.');
    } finally {
      setUploading(false);
    }
  };

  const replacePathAcrossReferences = async (oldPath: string, newPath: string) => {
    if (oldPath === newPath) return;

    const affectedVocab = vocabulary.filter((entry) => {
      const refs = normalizeVocabularyAudioRefs(entry.audioRecordings, entry.audioUrl);
      return refs.some((r) => r.path === oldPath);
    });
    if (affectedVocab.length > 0) {
      const updates = affectedVocab.map((entry) => {
        const refs = normalizeVocabularyAudioRefs(entry.audioRecordings, entry.audioUrl).map(
          (r) => (r.path === oldPath ? { ...r, path: newPath } : r)
        );
        const synced = syncVocabularyPrimaryAudio(refs);
        return {
          wordId: entry.wordId,
          audioUrl: synced.audioUrl,
          audioRecordings: synced.audioRecordings,
        };
      });
      await onSyncVocabularyAudio(updates);
    }

    const affectedActivities = activities.filter((a) => a.audioAssetPath.trim() === oldPath);
    if (affectedActivities.length > 0) {
      await onSyncActivityAudio(
        affectedActivities.map((a) => ({ activityId: a.activityId, audioAssetPath: newPath }))
      );
    }

    if (onSyncLessonFlashcardAudio && lessons.length > 0) {
      const affectedLessons = lessons.filter((l) =>
        l.flashcards?.some((fc) => (fc.audioPath ?? '').trim() === oldPath)
      );
      if (affectedLessons.length > 0) {
        await onSyncLessonFlashcardAudio(
          affectedLessons.map((lesson) => ({
            lessonId: lesson.lessonId,
            flashcards: (lesson.flashcards ?? []).map((fc) =>
              (fc.audioPath ?? '').trim() === oldPath ? { ...fc, audioPath: newPath } : fc
            ),
          }))
        );
      }
    }
  };

  const handleReplaceFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    const target = replaceTarget;
    setReplaceTarget(null);
    if (!file || !target) return;

    setBusyPath(target.assetPath);
    setActionError(null);
    try {
      const result = await replaceSupabaseAudioFile(target.assetPath, file);
      const newDuration = await probeAudioDurationSeconds(file);
      const oldMeta = metadataMap[target.assetPath];

      if (oldMeta || newDuration !== null) {
        const { record, restricted } = await saveAudioRecordingMetadata({
          assetPath: result.assetPath,
          speakerName: oldMeta?.speakerName ?? '',
          dialect: oldMeta?.dialect ?? '',
          durationSeconds: newDuration ?? oldMeta?.durationSeconds,
          notes: oldMeta?.notes,
          isArchived: target.isArchived,
          createdAt: oldMeta?.createdAt,
        });
        setMetadataMap((prev) => {
          const next = { ...prev, [result.assetPath]: record };
          if (result.assetPath !== target.assetPath) {
            delete next[target.assetPath];
          }
          return next;
        });
        setMetadataRestricted(restricted);
      }

      if (result.assetPath !== target.assetPath) {
        await deleteAudioRecordingMetadata(target.assetPath);
        await replacePathAcrossReferences(target.assetPath, result.assetPath);
      }

      const freshInventory = await fetchSupabaseAudioInventory(true);
      setInventory(freshInventory);

      onLogAudioEvent?.({
        action: 'update',
        targetId: result.assetPath,
        summary: `Replaced audio file ${target.fileName}`,
        details: { previousPath: target.assetPath, newPath: result.assetPath },
      });
      onNotify?.(`Replaced ${target.fileName} in Supabase Storage.`);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to replace audio file.');
    } finally {
      setBusyPath(null);
    }
  };

  const handleArchiveToggle = async (item: SupabaseAudioObject) => {
    setBusyPath(item.assetPath);
    setActionError(null);
    try {
      const nextPath = item.isArchived
        ? await restoreSupabaseAudioFile(item.assetPath)
        : await archiveSupabaseAudioFile(item.assetPath);

      const oldMeta = metadataMap[item.assetPath];
      if (oldMeta) {
        const { record } = await saveAudioRecordingMetadata({
          assetPath: nextPath,
          speakerName: oldMeta.speakerName,
          dialect: oldMeta.dialect,
          durationSeconds: oldMeta.durationSeconds,
          notes: oldMeta.notes,
          isArchived: !item.isArchived,
          createdAt: oldMeta.createdAt,
        });
        await deleteAudioRecordingMetadata(item.assetPath);
        setMetadataMap((prev) => {
          const next = { ...prev };
          delete next[item.assetPath];
          next[nextPath] = record;
          return next;
        });
      }

      await replacePathAcrossReferences(item.assetPath, nextPath);
      const freshInventory = await fetchSupabaseAudioInventory(true);
      setInventory(freshInventory);

      onLogAudioEvent?.({
        action: 'update',
        targetId: nextPath,
        summary: `${item.isArchived ? 'Restored' : 'Archived'} audio recording ${item.fileName}`,
        details: { previousPath: item.assetPath, nextPath },
      });
      onNotify?.(
        item.isArchived
          ? `Restored ${item.fileName} to active storage.`
          : `Archived ${item.fileName} in Supabase Storage.`
      );
    } catch (err) {
      setActionError(
        err instanceof Error
          ? err.message
          : `Unable to ${item.isArchived ? 'restore' : 'archive'} audio file.`
      );
    } finally {
      setBusyPath(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    setActionError(null);
    try {
      await deleteSupabaseAudioFile(deleteTarget.assetPath);
      await deleteAudioRecordingMetadata(deleteTarget.assetPath);

      // Remove deleted audio path from linked vocabulary & activities
      const linkedWords = wordLinksByPath.get(deleteTarget.assetPath) ?? [];
      if (linkedWords.length > 0) {
        const updates = linkedWords.map(({ entry }) => {
          const remaining = normalizeVocabularyAudioRefs(entry.audioRecordings, entry.audioUrl)
            .filter((r) => r.path !== deleteTarget.assetPath);
          const synced = syncVocabularyPrimaryAudio(remaining);
          return {
            wordId: entry.wordId,
            audioUrl: synced.audioUrl,
            audioRecordings: synced.audioRecordings,
          };
        });
        await onSyncVocabularyAudio(updates);
      }

      const linkedActs = activityLinksByPath.get(deleteTarget.assetPath) ?? [];
      if (linkedActs.length > 0) {
        await onSyncActivityAudio(
          linkedActs.map((a) => ({ activityId: a.activityId, audioAssetPath: '' }))
        );
      }

      if (onSyncLessonFlashcardAudio && lessons.length > 0) {
        const affectedLessons = lessons.filter((l) =>
          l.flashcards?.some((fc) => (fc.audioPath ?? '').trim() === deleteTarget.assetPath)
        );
        if (affectedLessons.length > 0) {
          await onSyncLessonFlashcardAudio(
            affectedLessons.map((lesson) => ({
              lessonId: lesson.lessonId,
              flashcards: (lesson.flashcards ?? []).map((fc) =>
                (fc.audioPath ?? '').trim() === deleteTarget.assetPath
                  ? { ...fc, audioPath: '' }
                  : fc
              ),
            }))
          );
        }
      }

      setInventory((prev) => prev.filter((item) => item.assetPath !== deleteTarget.assetPath));
      setMetadataMap((prev) => {
        const next = { ...prev };
        delete next[deleteTarget.assetPath];
        return next;
      });

      onLogAudioEvent?.({
        action: 'delete',
        targetId: deleteTarget.assetPath,
        summary: `Deleted audio file ${deleteTarget.fileName} from Supabase Storage`,
        details: {
          unlinkedVocabularyCount: linkedWords.length,
          unlinkedActivityCount: linkedActs.length,
        },
      });
      onNotify?.(`Deleted ${deleteTarget.fileName} from Supabase Storage.`);
      setDeleteTarget(null);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to delete audio file.');
    } finally {
      setDeleting(false);
    }
  };

  const matchingUploadWords = useMemo(() => {
    const q = uploadWordSearch.trim().toLowerCase();
    const list = q
      ? vocabulary.filter(
          (v) =>
            v.mansakaWord.toLowerCase().includes(q) ||
            v.englishTranslation.toLowerCase().includes(q) ||
            v.wordId.toLowerCase().includes(q)
        )
      : vocabulary;
    return list.slice(0, 20);
  }, [vocabulary, uploadWordSearch]);

  const matchingEditWords = useMemo(() => {
    if (!editingItem) return [];
    const linkedIds = new Set(
      (wordLinksByPath.get(editingItem.assetPath) ?? []).map(({ entry }) => entry.wordId)
    );
    const q = editWordSearch.trim().toLowerCase();
    return vocabulary
      .filter((v) => !linkedIds.has(v.wordId))
      .filter(
        (v) =>
          !q ||
          v.mansakaWord.toLowerCase().includes(q) ||
          v.englishTranslation.toLowerCase().includes(q) ||
          v.wordId.toLowerCase().includes(q)
      )
      .slice(0, 12);
  }, [editingItem, vocabulary, wordLinksByPath, editWordSearch]);

  return (
    <div className="space-y-6">
      <datalist id="mansaka-dialect-list">
        {DIALECT_SUGGESTIONS.map((dialect) => (
          <option key={dialect} value={dialect} />
        ))}
      </datalist>

      <input
        ref={replaceInputRef}
        type="file"
        accept=".mp3,.wav,.m4a,.ogg,.webm,audio/*"
        onChange={(e) => void handleReplaceFileChange(e)}
        className="hidden"
      />

      {/* Summary KPIs */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <div className="brand-card px-4 py-3.5 sm:px-5 sm:py-4">
          <div className="text-[11px] font-extrabold uppercase tracking-[0.8px] text-cream-text2">
            Total Recordings
          </div>
          <div className="mt-1 font-display text-2xl font-bold text-cream-text tabular-nums">
            {summary.totalCount}
          </div>
          <div className="mt-0.5 text-xs text-cream-text2 tabular-nums">
            {summary.activeCount} active · {formatFileSize(summary.totalBytes)}
          </div>
        </div>

        <div className="brand-card px-4 py-3.5 sm:px-5 sm:py-4">
          <div className="text-[11px] font-extrabold uppercase tracking-[0.8px] text-cream-text2">
            Linked to Content
          </div>
          <div className="mt-1 font-display text-2xl font-bold text-forest-700 tabular-nums">
            {summary.linkedCount}
          </div>
          <div className="mt-0.5 text-xs text-cream-text2 tabular-nums">
            {summary.totalCount - summary.linkedCount} unlinked
          </div>
        </div>

        <div className="brand-card px-4 py-3.5 sm:px-5 sm:py-4">
          <div className="text-[11px] font-extrabold uppercase tracking-[0.8px] text-cream-text2">
            Speaker Metadata
          </div>
          <div className="mt-1 font-display text-2xl font-bold text-cream-text tabular-nums">
            {summary.withSpeakerCount}
          </div>
          <div className="mt-0.5 text-xs text-cream-text2 tabular-nums">
            {availableDialects.length} dialect{availableDialects.length === 1 ? '' : 's'} tagged
          </div>
        </div>

        <div className="brand-card px-4 py-3.5 sm:px-5 sm:py-4">
          <div className="text-[11px] font-extrabold uppercase tracking-[0.8px] text-cream-text2">
            Archived Files
          </div>
          <div className="mt-1 font-display text-2xl font-bold text-cream-text tabular-nums">
            {summary.archivedCount}
          </div>
          <div className="mt-0.5 text-xs text-cream-text2">
            Bucket: <span className="font-mono">{SUPABASE_AUDIO_BUCKET}/archived</span>
          </div>
        </div>
      </div>

      {metadataRestricted && (
        <div className="rounded-[18px] border border-gold-500/45 bg-gold-50 px-4 py-3 text-xs font-medium text-forest-800">
          Firestore rules currently restrict writing to the <span className="font-mono">audio_recordings</span> collection. Speaker names, dialects, and durations are saved locally in this browser until <span className="font-mono">audio_recordings</span> access is enabled in Firebase Console.
        </div>
      )}

      {actionError && (
        <div
          className="flex flex-wrap items-center justify-between gap-3 rounded-[18px] border border-semantic-red/35 bg-semantic-red/10 px-4 py-3 text-sm font-medium text-semantic-red-dark"
          role="alert"
        >
          <span>{actionError}</span>
          <button
            type="button"
            onClick={() => setActionError(null)}
            className="text-xs font-bold underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Filter & Actions Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 min-w-0 w-full sm:w-auto sm:flex-1 sm:min-w-[260px]">
          <div className="relative w-full sm:flex-1 sm:min-w-[210px] sm:max-w-sm">
            <Search
              className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-cream-text3"
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setCurrentPage(1);
              }}
              placeholder="Search file, speaker, dialect, or word..."
              aria-label="Search audio recordings"
              className="brand-input w-full py-2 pl-10 pr-3 text-sm"
            />
          </div>

          <div
            className="inline-flex rounded-[14px] border border-cream-border bg-cream-surface p-1"
            role="group"
            aria-label="Filter by archive status"
          >
            {(['active', 'archived', 'all'] as const).map((status) => (
              <button
                key={status}
                type="button"
                onClick={() => {
                  setStatusFilter(status);
                  setCurrentPage(1);
                }}
                className={`rounded-[10px] px-3 py-1 text-xs font-bold capitalize transition-colors whitespace-nowrap ${
                  statusFilter === status
                    ? 'bg-forest-600 text-white dark:bg-gold-500 dark:text-forest-900'
                    : 'text-cream-text2 hover:text-cream-text'
                }`}
              >
                {status}
              </button>
            ))}
          </div>

          <select
            value={assignmentFilter}
            onChange={(e) => {
              setAssignmentFilter(e.target.value as AssignmentFilter);
              setCurrentPage(1);
            }}
            aria-label="Filter by word assignment or speaker metadata"
            className="brand-input px-3 py-2 text-xs font-semibold"
          >
            <option value="all">All Assignments</option>
            <option value="linked">Linked to Content</option>
            <option value="unlinked">Unlinked Recordings</option>
            <option value="missing_speaker">Missing Speaker Info</option>
          </select>

          {availableFolders.length > 0 && (
            <select
              value={folderFilter}
              onChange={(e) => {
                setFolderFilter(e.target.value);
                setCurrentPage(1);
              }}
              aria-label="Filter by Supabase folder"
              className="brand-input max-w-[220px] px-3 py-2 text-xs font-semibold"
            >
              <option value="all">All Folders ({availableFolders.length})</option>
              {availableFolders.map((f) => (
                <option key={f.folderPath} value={f.folderPath}>
                  {f.folderPath} ({f.count})
                </option>
              ))}
            </select>
          )}

          {availableDialects.length > 0 && (
            <select
              value={dialectFilter}
              onChange={(e) => {
                setDialectFilter(e.target.value);
                setCurrentPage(1);
              }}
              aria-label="Filter by dialect"
              className="brand-input px-3 py-2 text-xs font-semibold"
            >
              <option value="all">All Dialects</option>
              {availableDialects.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          )}

          <div
            className="inline-flex rounded-[14px] border border-cream-border bg-cream-surface p-1"
            role="group"
            aria-label="Audio view layout"
          >
            <button
              type="button"
              onClick={() => setViewMode('grouped')}
              className={`inline-flex items-center gap-1.5 rounded-[10px] px-2.5 py-1 text-xs font-bold transition-colors whitespace-nowrap ${
                viewMode === 'grouped'
                  ? 'bg-forest-600 text-white dark:bg-gold-500 dark:text-forest-900'
                  : 'text-cream-text2 hover:text-cream-text'
              }`}
              title="Group recordings by Supabase folder"
            >
              <FolderTree className="h-3.5 w-3.5" aria-hidden="true" />
              <span>By Folder</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('list')}
              className={`inline-flex items-center gap-1.5 rounded-[10px] px-2.5 py-1 text-xs font-bold transition-colors whitespace-nowrap ${
                viewMode === 'list'
                  ? 'bg-forest-600 text-white dark:bg-gold-500 dark:text-forest-900'
                  : 'text-cream-text2 hover:text-cream-text'
              }`}
              title="Flat paginated table"
            >
              <LayoutList className="h-3.5 w-3.5" aria-hidden="true" />
              <span>List</span>
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void loadAll(true)}
            disabled={loading}
            className="brand-btn-secondary inline-flex items-center gap-2 whitespace-nowrap shrink-0 px-3.5 py-2 text-sm disabled:opacity-50"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>Refresh Storage</span>
          </button>

          {!readOnly && (
            <button
              type="button"
              onClick={handleOpenAutoMatch}
              disabled={loading}
              className="brand-btn-secondary inline-flex items-center gap-2 whitespace-nowrap shrink-0 px-3.5 py-2 text-sm disabled:opacity-50"
              title="Find unlinked active recordings that match Mansaka dictionary headwords"
            >
              <Sparkles className="h-4 w-4 text-gold-600 dark:text-gold-400" aria-hidden="true" />
              <span>Auto-Match Unlinked</span>
            </button>
          )}

          {!readOnly && (
            <button
              type="button"
              onClick={() => {
                setActionError(null);
                setUploadOpen(true);
              }}
              className="brand-btn-primary inline-flex items-center gap-2 whitespace-nowrap shrink-0 px-4 py-2 text-sm"
            >
              <Upload className="h-4 w-4 text-gold-400" aria-hidden="true" />
              <span>Upload Recording</span>
            </button>
          )}
        </div>
      </div>

      {/* Media Content: Grouped by Folder OR Flat List */}
      {(() => {
        const renderRecordingRow = (item: SupabaseAudioObject) => {
          const isPlaying = playingPath === item.assetPath;
          const isBusy = busyPath === item.assetPath;
          const info =
            speakerInfoByPath.get(item.assetPath) ?? getEffectiveSpeakerInfo(item.assetPath);
          const wordLinks = wordLinksByPath.get(item.assetPath) ?? [];
          const actLinks = activityLinksByPath.get(item.assetPath) ?? [];

          return (
            <tr key={item.assetPath} className="transition-colors hover:bg-gold-50/70">
              <td className="px-4 py-3 align-top">
                <div className="flex items-start gap-3">
                  <button
                    type="button"
                    onClick={() => handleTogglePlay(item)}
                    className={`mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[12px] border transition-colors ${
                      isPlaying
                        ? 'border-forest-500 bg-forest-600 text-white dark:border-gold-400 dark:bg-gold-500 dark:text-forest-900'
                        : 'border-cream-border bg-cream-surface text-forest-700 hover:bg-gold-50'
                    }`}
                    aria-label={`${isPlaying ? 'Pause' : 'Play'} ${item.fileName}`}
                    title={isPlaying ? 'Pause' : 'Play recording'}
                  >
                    {isPlaying ? (
                      <Pause className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <Play className="h-4 w-4" aria-hidden="true" />
                    )}
                  </button>

                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-cream-text break-all">
                        {item.fileName}
                      </span>
                      <span className="inline-flex items-center gap-1 text-[11px] font-bold text-cream-text2">
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${
                            item.isArchived ? 'bg-cream-text3' : 'bg-semantic-green'
                          }`}
                          aria-hidden="true"
                        />
                        {item.isArchived ? 'Archived' : 'Active'}
                      </span>
                    </div>
                    <div className="mt-0.5 font-mono text-[11px] text-cream-text2 break-all">
                      {item.assetPath}
                    </div>

                    {isPlaying && (
                      <div className="mt-2 pt-1 border-t border-forest-500/20">
                        <AudioWaveformVisualizer
                          isPlaying={isPlaying}
                          currentTime={playCurrentTime}
                          duration={playDuration || (info.durationSeconds ?? 0)}
                          onSeek={handleSeekAudio}
                        />
                      </div>
                    )}
                    <div className="mt-1 flex flex-wrap items-center gap-3 text-[11px] font-medium text-cream-text2 tabular-nums">
                      <span>Folder: {item.folderPath}</span>
                      <span>Duration: {formatAudioDuration(info.durationSeconds)}</span>
                      {typeof item.sizeBytes === 'number' && (
                        <span>Size: {formatFileSize(item.sizeBytes)}</span>
                      )}
                    </div>
                  </div>
                </div>
              </td>

              <td className="px-4 py-3 align-top text-xs">
                <div className="font-semibold text-cream-text">
                  {info.speakerName || (
                    <span className="font-normal text-cream-text3">Unassigned speaker</span>
                  )}
                </div>
                <div className="mt-0.5 text-cream-text2">
                  {info.dialect || 'No dialect tagged'}
                </div>
                {info.notes && (
                  <div className="mt-1 text-[11px] text-cream-text2 line-clamp-2">
                    {info.notes}
                  </div>
                )}
              </td>

              <td className="px-4 py-3 align-top text-xs">
                {wordLinks.length === 0 && actLinks.length === 0 ? (
                  <span className="text-cream-text3">Not linked yet</span>
                ) : (
                  <div className="space-y-1">
                    {wordLinks.slice(0, 3).map(({ entry, isPrimary }) => (
                      <div key={entry.wordId} className="flex items-center gap-1.5">
                        <span className="font-semibold text-cream-text">{entry.mansakaWord}</span>
                        <span className="text-cream-text2">({isPrimary ? 'Primary' : 'Ref'})</span>
                      </div>
                    ))}
                    {wordLinks.length > 3 && (
                      <div className="text-[11px] font-semibold text-forest-700 tabular-nums">
                        +{wordLinks.length - 3} more dictionary word(s)
                      </div>
                    )}
                    {actLinks.length > 0 && (
                      <div className="text-[11px] text-cream-text2 tabular-nums">
                        {actLinks.length} learning activit{actLinks.length === 1 ? 'y' : 'ies'}
                      </div>
                    )}
                  </div>
                )}
              </td>

              <td className="px-4 py-3 align-top text-right">
                {readOnly ? (
                  <button
                    type="button"
                    onClick={() => handleTogglePlay(item)}
                    className="brand-btn-secondary inline-flex items-center gap-1.5 whitespace-nowrap px-3 py-1.5 text-xs"
                  >
                    <Mic className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{isPlaying ? 'Pause' : 'Listen'}</span>
                  </button>
                ) : (
                  <div className="inline-flex flex-wrap items-center justify-end gap-1">
                    <button
                      type="button"
                      onClick={() => openEditDrawer(item)}
                      disabled={isBusy}
                      className="rounded-[10px] p-2 text-cream-text2 hover:bg-gold-100 hover:text-cream-text disabled:opacity-40"
                      title="Edit speaker metadata & linked words"
                      aria-label={`Edit metadata and links for ${item.fileName}`}
                    >
                      <Pencil className="h-4 w-4" />
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setReplaceTarget(item);
                        replaceInputRef.current?.click();
                      }}
                      disabled={isBusy}
                      className="rounded-[10px] p-2 text-cream-text2 hover:bg-forest-50 hover:text-forest-700 disabled:opacity-40"
                      title="Replace audio file in Supabase Storage"
                      aria-label={`Replace file ${item.fileName}`}
                    >
                      <Replace className="h-4 w-4" />
                    </button>

                    <button
                      type="button"
                      onClick={() => void handleArchiveToggle(item)}
                      disabled={isBusy}
                      className="rounded-[10px] p-2 text-cream-text2 hover:bg-gold-100 hover:text-cream-text disabled:opacity-40"
                      title={
                        item.isArchived
                          ? 'Restore file to active folder'
                          : 'Move file to archived folder'
                      }
                      aria-label={`${item.isArchived ? 'Restore' : 'Archive'} ${item.fileName}`}
                    >
                      {item.isArchived ? (
                        <ArchiveRestore className="h-4 w-4" />
                      ) : (
                        <Archive className="h-4 w-4" />
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => setDeleteTarget(item)}
                      disabled={isBusy}
                      className="rounded-[10px] p-2 text-cream-text2 hover:bg-semantic-red/10 hover:text-semantic-red-dark disabled:opacity-40"
                      title="Delete file permanently from Supabase Storage"
                      aria-label={`Delete ${item.fileName}`}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                )}
              </td>
            </tr>
          );
        };

        if (loading && inventory.length === 0) {
          return (
            <div className="brand-card overflow-hidden" aria-busy="true" aria-label="Loading audio inventory">
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-cream-border bg-cream-tint/60 text-xs font-extrabold uppercase tracking-[0.8px] text-cream-text2">
                      <th className="px-4 py-3">File</th>
                      <th className="px-4 py-3">Speaker &amp; Dialect</th>
                      <th className="px-4 py-3">Linked Items</th>
                      <th className="px-4 py-3">Duration / Size</th>
                      <th className="px-4 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-cream-border/60">
                    <TableRowsSkeleton rows={6} cols={5} />
                  </tbody>
                </table>
              </div>
            </div>
          );
        }

        if (filteredRecordings.length === 0) {
          return (
            <div className="brand-card px-4 py-12 text-center text-sm text-cream-text2">
              No audio recordings match your current filters.
            </div>
          );
        }

        if (viewMode === 'grouped') {
          return (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 px-1 text-xs text-cream-text2">
                <span className="font-semibold tabular-nums">
                  Showing <strong className="text-cream-text">{filteredRecordings.length}</strong>{' '}
                  recording{filteredRecordings.length === 1 ? '' : 's'} across{' '}
                  <strong className="text-cream-text">{groupedFolders.length}</strong> folder
                  {groupedFolders.length === 1 ? '' : 's'}
                </span>
                {groupedFolders.length > 1 && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleExpandAllFolders}
                      className="rounded-[10px] border border-cream-border bg-cream-surface px-2.5 py-1 font-bold text-cream-text hover:bg-gold-50"
                    >
                      Expand All
                    </button>
                    <button
                      type="button"
                      onClick={handleCollapseAllFolders}
                      className="rounded-[10px] border border-cream-border bg-cream-surface px-2.5 py-1 font-bold text-cream-text hover:bg-gold-50"
                    >
                      Collapse All
                    </button>
                  </div>
                )}
              </div>

              {groupedFolders.map((group, groupIndex) => {
                const expanded = isFolderExpanded(group.folderPath, groupIndex);
                return (
                  <section key={group.folderPath} className="brand-card overflow-hidden">
                    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-cream-border/70 bg-cream-tint/50 px-4 py-3">
                      <button
                        type="button"
                        onClick={() =>
                          setFolderToggleOverrides((prev) => ({
                            ...prev,
                            [group.folderPath]: !expanded,
                          }))
                        }
                        aria-expanded={expanded}
                        className="flex flex-1 min-w-0 items-center gap-2.5 text-left"
                      >
                        {expanded ? (
                          <ChevronDown className="h-4 w-4 shrink-0 text-cream-text2" aria-hidden="true" />
                        ) : (
                          <ChevronRight className="h-4 w-4 shrink-0 text-cream-text2" aria-hidden="true" />
                        )}
                        {expanded ? (
                          <FolderOpen className="h-4 w-4 shrink-0 text-forest-700" aria-hidden="true" />
                        ) : (
                          <Folder className="h-4 w-4 shrink-0 text-forest-700" aria-hidden="true" />
                        )}
                        <span className="font-mono text-sm font-bold text-cream-text truncate">
                          {group.displayLabel}
                        </span>
                        <span className="text-xs font-medium text-cream-text2 tabular-nums whitespace-nowrap">
                          · {group.items.length} clip{group.items.length === 1 ? '' : 's'}
                          {group.linkedCount > 0 ? ` · ${group.linkedCount} linked` : ''}
                          {group.totalBytes > 0 ? ` · ${formatFileSize(group.totalBytes)}` : ''}
                        </span>
                      </button>

                      {!readOnly && (
                        <button
                          type="button"
                          onClick={() => {
                            setActionError(null);
                            setUploadFolder(group.folderPath === 'Root' ? '' : group.folderPath);
                            setUploadOpen(true);
                          }}
                          className="brand-btn-secondary inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 px-2.5 py-1 text-xs"
                          title={`Upload recording into ${group.displayLabel}`}
                        >
                          <Upload className="h-3.5 w-3.5 text-forest-700" aria-hidden="true" />
                          <span>Upload Here</span>
                        </button>
                      )}
                    </div>

                    {expanded && (
                      <div className="overflow-x-auto">
                        <table className="w-full border-collapse text-left text-sm">
                          <thead>
                            <tr className="border-b border-cream-border bg-cream-tint/30 text-[11px] font-extrabold uppercase tracking-[0.8px] text-cream-text2">
                              <th className="px-4 py-2.5">Recording &amp; Duration</th>
                              <th className="px-4 py-2.5">Speaker &amp; Dialect</th>
                              <th className="px-4 py-2.5">Linked Words &amp; Activities</th>
                              <th className="px-4 py-2.5 text-right">Actions</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-cream-border/60">
                            {group.items.map(renderRecordingRow)}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </section>
                );
              })}
            </div>
          );
        }

        return (
          <div className="brand-card overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-cream-border bg-cream-tint/60 text-xs font-extrabold uppercase tracking-[0.8px] text-cream-text2">
                    <th className="px-4 py-3">Recording &amp; Duration</th>
                    <th className="px-4 py-3">Speaker &amp; Dialect</th>
                    <th className="px-4 py-3">Linked Words &amp; Activities</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-cream-border/60">
                  {paginatedRecordings.map(renderRecordingRow)}
                </tbody>
              </table>
            </div>

            {totalItems > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-4 border-t border-cream-border/70 bg-cream-tint/35 px-4 py-3 text-xs text-cream-text2">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="font-medium tabular-nums">
                    Showing{' '}
                    <strong className="font-bold text-cream-text">
                      {(safePage - 1) * pageSize + 1}
                    </strong>
                    –
                    <strong className="font-bold text-cream-text">
                      {Math.min(safePage * pageSize, totalItems)}
                    </strong>{' '}
                    of <strong className="font-bold text-cream-text">{totalItems}</strong> recordings
                  </span>

                  <label className="inline-flex items-center gap-2">
                    <span>Rows:</span>
                    <select
                      value={pageSize}
                      onChange={(e) => {
                        setPageSize(Number(e.target.value));
                        setCurrentPage(1);
                      }}
                      aria-label="Audio recordings rows per page"
                      className="brand-input px-2 py-1 text-xs font-semibold text-cream-text"
                    >
                      {PAGE_SIZE_OPTIONS.map((size) => (
                        <option key={size} value={size}>
                          {size}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                    disabled={safePage <= 1}
                    className="inline-flex items-center gap-1 rounded-[10px] border border-cream-border bg-cream-surface px-2.5 py-1.5 font-semibold text-cream-text hover:bg-gold-50 disabled:opacity-45"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Prev</span>
                  </button>
                  <span className="px-2 font-semibold text-cream-text tabular-nums">
                    Page {safePage} of {totalPages}
                  </span>
                  <button
                    type="button"
                    onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                    disabled={safePage >= totalPages}
                    className="inline-flex items-center gap-1 rounded-[10px] border border-cream-border bg-cream-surface px-2.5 py-1.5 font-semibold text-cream-text hover:bg-gold-50 disabled:opacity-45"
                  >
                    <span>Next</span>
                    <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            )}
          </div>
        );
      })()}

      {/* Upload Recording Drawer */}
      <SlideOverDrawer
        open={uploadOpen}
        title="Upload Native-Speaker Recording"
        subtitle={`Uploads directly to Supabase Storage bucket "${SUPABASE_AUDIO_BUCKET}"`}
        onClose={() => setUploadOpen(false)}
      >
        <form onSubmit={(e) => void handleUploadSubmit(e)} className="space-y-4">
          <div>
            <label htmlFor="audio-upload-file" className="block text-xs font-bold text-cream-text">
              Audio File (.mp3, .wav, .m4a, .ogg, .webm — max 15 MB)
            </label>
            <input
              id="audio-upload-file"
              type="file"
              accept=".mp3,.wav,.m4a,.ogg,.webm,audio/*"
              onChange={(e) => void handleUploadFileSelected(e)}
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
                onChange={(e) => setUploadFolder(e.target.value)}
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
                onChange={(e) => setUploadDuration(e.target.value)}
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
                onChange={(e) => setUploadSpeaker(e.target.value)}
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
                onChange={(e) => setUploadDialect(e.target.value)}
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
              onChange={(e) => setUploadNotes(e.target.value)}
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
                  onChange={(e) => setUploadAsPrimary(e.target.checked)}
                />
                <span>Set as Primary audio</span>
              </label>
            </div>
            <input
              type="search"
              value={uploadWordSearch}
              onChange={(e) => setUploadWordSearch(e.target.value)}
              placeholder="Search Mansaka or English words to link..."
              aria-label="Search vocabulary words to link"
              className="brand-input w-full px-3 py-1.5 text-xs"
            />
            <div className="max-h-36 space-y-1 overflow-y-auto pr-1">
              {matchingUploadWords.map((word) => {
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
                        onChange={(e) => {
                          setUploadLinkedWordIds((prev) =>
                            e.target.checked
                              ? [...prev, word.wordId]
                              : prev.filter((id) => id !== word.wordId)
                          );
                        }}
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
              onClick={() => setUploadOpen(false)}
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

      {/* Edit Speaker Metadata & Linked Words Drawer */}
      <SlideOverDrawer
        open={Boolean(editingItem)}
        title={editingItem ? `Recording: ${editingItem.fileName}` : 'Edit Recording'}
        subtitle={editingItem?.assetPath}
        copyId={editingItem?.assetPath}
        onClose={() => setEditingItem(null)}
      >
        {editingItem && (
          <div className="space-y-6">
            <form onSubmit={(e) => void handleSaveMetadata(e)} className="space-y-4">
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
                  onClick={() => handleTogglePlay(editingItem)}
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
                    onSeek={handleSeekAudio}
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
                    onChange={(e) => setEditSpeaker(e.target.value)}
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
                    onChange={(e) => setEditDialect(e.target.value)}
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
                    onClick={() => void handleAutoDetectEditDuration()}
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
                  onChange={(e) => setEditDuration(e.target.value)}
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
                  onChange={(e) => setEditNotes(e.target.value)}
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
                  Linked Dictionary Entries (
                  {(wordLinksByPath.get(editingItem.assetPath) ?? []).length})
                </span>
                <span className="text-[11px] text-cream-text2">
                  Words can hold multiple reference recordings
                </span>
              </div>

              {(wordLinksByPath.get(editingItem.assetPath) ?? []).length === 0 ? (
                <p className="rounded-[12px] border border-cream-border bg-cream-tint/30 px-3 py-2.5 text-xs text-cream-text2">
                  Not linked to any vocabulary word yet. Link a word below.
                </p>
              ) : (
                <div className="space-y-2">
                  {(wordLinksByPath.get(editingItem.assetPath) ?? []).map(
                    ({ entry, isPrimary }) => (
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
                          <div className="text-[11px] text-forest-700 font-semibold">
                            {isPrimary ? 'Primary recording' : 'Additional reference'}
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {!isPrimary && (
                            <button
                              type="button"
                              onClick={() =>
                                void handleLinkWordToRecording(
                                  entry,
                                  editingItem.assetPath,
                                  true
                                )
                              }
                              className="inline-flex items-center gap-1 rounded-[10px] border border-forest-300 bg-forest-50 px-2.5 py-1 text-[11px] font-bold text-forest-700 hover:bg-forest-100 whitespace-nowrap"
                            >
                              <Star className="h-3 w-3" aria-hidden="true" />
                              <span>Make Primary</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              void handleUnlinkWordFromRecording(entry, editingItem.assetPath)
                            }
                            className="inline-flex items-center gap-1 rounded-[10px] px-2 py-1 text-[11px] font-bold text-semantic-red-dark hover:bg-semantic-red/10 whitespace-nowrap"
                          >
                            <Unlink className="h-3 w-3" aria-hidden="true" />
                            <span>Unlink</span>
                          </button>
                        </div>
                      </div>
                    )
                  )}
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
                  onChange={(e) => setEditWordSearch(e.target.value)}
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
                        normalizeVocabularyAudioRefs(word.audioRecordings, word.audioUrl).length >
                        0;
                      return (
                        <div
                          key={word.wordId}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] px-2.5 py-1.5 text-xs hover:bg-gold-50"
                        >
                          <div className="min-w-0">
                            <span className="font-semibold text-cream-text">
                              {word.mansakaWord}
                            </span>{' '}
                            <span className="text-cream-text2">— {word.englishTranslation}</span>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() =>
                                void handleLinkWordToRecording(
                                  word,
                                  editingItem.assetPath,
                                  !hasExisting
                                )
                              }
                              className="inline-flex items-center gap-1 rounded-[8px] border border-forest-300 bg-cream-surface px-2 py-1 text-[11px] font-bold text-forest-700 hover:bg-forest-50 whitespace-nowrap"
                            >
                              <Link2 className="h-3 w-3" aria-hidden="true" />
                              <span>{hasExisting ? 'Add Reference' : 'Link Primary'}</span>
                            </button>
                            {hasExisting && (
                              <button
                                type="button"
                                onClick={() =>
                                  void handleLinkWordToRecording(
                                    word,
                                    editingItem.assetPath,
                                    true
                                  )
                                }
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

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Audio File from Supabase Storage"
        description={
          deleteTarget
            ? (() => {
                const wCount = wordLinksByPath.get(deleteTarget.assetPath)?.length ?? 0;
                const aCount = activityLinksByPath.get(deleteTarget.assetPath)?.length ?? 0;
                const refsNotice =
                  wCount > 0 || aCount > 0
                    ? ` This file is currently linked to ${wCount} dictionary word(s) and ${aCount} learning activity(ies); deleting it will also unlink those references.`
                    : '';
                return `Permanently delete "${deleteTarget.fileName}" from Supabase Storage? This cannot be undone.${refsNotice}`;
              })()
            : ''
        }
        confirmLabel="Delete File"
        isLoading={deleting}
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => setDeleteTarget(null)}
      />

      {autoMatchOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-forest-900/60 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="audio-automatch-title"
          onClick={(e) => {
            if (e.target === e.currentTarget && !applyingAutoMatch) {
              setAutoMatchOpen(false);
            }
          }}
        >
          <div
            ref={autoMatchModalRef}
            tabIndex={-1}
            className="brand-modal flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden bg-cream-surface outline-none"
          >
            <div className="flex items-start justify-between gap-4 border-b border-cream-border/70 px-6 py-4">
              <div className="flex items-center gap-3 min-w-0">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[14px] border border-gold-400/50 bg-gold-50 text-gold-800 dark:bg-gold-500/20 dark:text-gold-400">
                  <Sparkles className="h-5 w-5" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <h2
                    id="audio-automatch-title"
                    className="font-display text-lg font-bold text-cream-text"
                  >
                    Batch Auto-Match Unlinked Audio
                  </h2>
                  <p className="text-xs text-cream-text2">
                    Matches unlinked active recordings against Mansaka dictionary entries by filename or folder.
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setAutoMatchOpen(false)}
                disabled={applyingAutoMatch}
                className="rounded-[12px] p-2 text-cream-text2 hover:bg-gold-100 hover:text-cream-text disabled:opacity-40"
                aria-label="Close auto-match dialog"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-4">
              {autoMatchCandidates.length === 0 ? (
                <div className="rounded-[18px] border border-cream-border bg-cream-tint/40 p-8 text-center space-y-2">
                  <p className="text-sm font-bold text-cream-text">
                    No automatic matches found right now.
                  </p>
                  <p className="text-xs text-cream-text2">
                    All unlinked active recordings either lack matching Mansaka dictionary headwords or are already linked.
                  </p>
                </div>
              ) : (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-cream-border bg-cream-tint/40 px-4 py-3 text-xs">
                    <div className="font-bold text-cream-text">
                      Found {autoMatchCandidates.length} potential match
                      {autoMatchCandidates.length === 1 ? '' : 'es'} (
                      {autoMatchCandidates.filter((c) => c.selected).length} selected)
                    </div>
                    <div className="flex flex-wrap items-center gap-3">
                      <label className="inline-flex items-center gap-1.5 font-semibold text-cream-text2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={autoMatchMakePrimary}
                          onChange={(e) => setAutoMatchMakePrimary(e.target.checked)}
                        />
                        <span>Override existing Primary audio</span>
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          const allSelected = autoMatchCandidates.every((c) => c.selected);
                          setAutoMatchCandidates((prev) =>
                            prev.map((c) => ({ ...c, selected: !allSelected }))
                          );
                        }}
                        className="font-bold text-forest-600 dark:text-gold-400 hover:underline"
                      >
                        {autoMatchCandidates.every((c) => c.selected) ? 'Deselect All' : 'Select All'}
                      </button>
                    </div>
                  </div>

                  <div className="divide-y divide-cream-border/60 rounded-[18px] border border-cream-border bg-cream-surface overflow-hidden">
                    {autoMatchCandidates.map((item, idx) => (
                      <label
                        key={item.recording.assetPath}
                        className="flex cursor-pointer flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs hover:bg-gold-50/60"
                      >
                        <div className="flex items-start gap-3 min-w-0 flex-1">
                          <input
                            type="checkbox"
                            checked={item.selected}
                            onChange={(e) => {
                              const checked = e.target.checked;
                              setAutoMatchCandidates((prev) =>
                                prev.map((c, i) => (i === idx ? { ...c, selected: checked } : c))
                              );
                            }}
                            className="mt-1"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="font-semibold text-cream-text break-all">
                              {item.recording.fileName}
                            </div>
                            <div className="font-mono text-[11px] text-cream-text2 truncate">
                              {item.recording.assetPath}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-3 shrink-0">
                          <div className="text-right">
                            <div className="font-display text-sm font-bold text-forest-700 dark:text-gold-400">
                              {item.vocabulary.mansakaWord}
                            </div>
                            <div className="text-[11px] text-cream-text2">
                              {item.vocabulary.englishTranslation}
                            </div>
                          </div>
                          <span className="rounded-[8px] border border-cream-border bg-cream-tint/60 px-2 py-0.5 font-mono text-[10px] font-bold text-cream-text2">
                            {item.matchType === 'exact_filename'
                              ? 'Exact'
                              : item.matchType === 'folder_token'
                                ? 'Folder'
                                : 'Prefix'}
                          </span>
                        </div>
                      </label>
                    ))}
                  </div>
                </>
              )}
            </div>

            <div className="flex items-center justify-end gap-3 border-t border-cream-border/70 px-6 py-4">
              <button
                type="button"
                onClick={() => setAutoMatchOpen(false)}
                disabled={applyingAutoMatch}
                className="brand-btn-secondary px-4 py-2 text-xs"
              >
                Cancel
              </button>
              {autoMatchCandidates.length > 0 && (
                <button
                  type="button"
                  onClick={() => void handleApplyAutoMatch()}
                  disabled={
                    applyingAutoMatch || autoMatchCandidates.every((c) => !c.selected)
                  }
                  className="brand-btn-gold inline-flex items-center gap-1.5 px-4 py-2 text-xs text-forest-900 disabled:opacity-50"
                >
                  <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>
                    {applyingAutoMatch
                      ? 'Linking...'
                      : `Link ${autoMatchCandidates.filter((c) => c.selected).length} Selected`}
                  </span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
