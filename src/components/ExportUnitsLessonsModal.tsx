import { useState } from 'react';
import { Copy, Download, Check, X } from 'lucide-react';
import type { LearningUnit, Lesson } from '../types/lumad';

interface ExportUnitsLessonsModalProps {
  open: boolean;
  units: LearningUnit[];
  lessons: Lesson[];
  onClose: () => void;
  onNotify?: (message: string) => void;
}

export function ExportUnitsLessonsModal({
  open,
  units,
  lessons,
  onClose,
  onNotify,
}: ExportUnitsLessonsModalProps) {
  const [copied, setCopied] = useState(false);

  if (!open) return null;

  const generateDartCode = () => {
    const sortedUnits = [...units].sort((a, b) => a.unitNumber - b.unitNumber);
    const sortedLessons = [...lessons].sort((a, b) => {
      const unitA = units.find((u) => u.unitId === a.unitId)?.unitNumber ?? 99;
      const unitB = units.find((u) => u.unitId === b.unitId)?.unitNumber ?? 99;
      if (unitA !== unitB) return unitA - unitB;
      return a.lessonOrder - b.lessonOrder;
    });

    const unitsCode = sortedUnits
      .map(
        (u) => `  LearningUnitModel(
    unitId: '${u.unitId}',
    unitNumber: ${u.unitNumber},
    title: '${u.title.replace(/'/g, "\\'")}',
    description: '${u.description.replace(/'/g, "\\'")}',
    category: '${u.category.replace(/'/g, "\\'")}',
    isUnlocked: ${u.isUnlocked},
  ),`
      )
      .join('\n');

    const lessonsCode = sortedLessons
      .map(
        (l) => `  LessonModel(
    lessonId: '${l.lessonId}',
    unitId: '${l.unitId}',
    title: '${l.title.replace(/'/g, "\\'")}',
    description: '${l.description.replace(/'/g, "\\'")}',
    lessonOrder: ${l.lessonOrder},
    xpReward: ${l.xpReward},
  ),`
      )
      .join('\n');

    return `// Generated from Lumad Lingua Web Admin Console
// Copy and paste this into your Flutter mock_lessons.dart file

class LearningUnitModel {
  final String unitId;
  final int unitNumber;
  final String title;
  final String description;
  final String category;
  final bool isUnlocked;

  LearningUnitModel({
    required this.unitId,
    required this.unitNumber,
    required this.title,
    required this.description,
    required this.category,
    required this.isUnlocked,
  });
}

class LessonModel {
  final String lessonId;
  final String unitId;
  final String title;
  final String description;
  final int lessonOrder;
  final int xpReward;

  LessonModel({
    required this.lessonId,
    required this.unitId,
    required this.title,
    required this.description,
    required this.lessonOrder,
    required this.xpReward,
  });
}

final List<LearningUnitModel> mockLearningUnits = [
${unitsCode}
];

final List<LessonModel> mockLessons = [
${lessonsCode}
];
`;
  };

  const dartCode = generateDartCode();

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(dartCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      // Fallback
    }
  };

  const handleDownload = () => {
    const blob = new Blob([dartCode], { type: 'text/plain;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'mock_lessons.dart';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
    onNotify?.(`Exported ${units.length} units and ${lessons.length} lessons (mock_lessons.dart).`);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-forest-900/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="export-units-lessons-title"
    >
      <div className="brand-modal flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden bg-cream-surface">
        <div className="flex items-start justify-between gap-4 border-b border-cream-border/70 px-6 py-5">
          <div>
            <h2
              id="export-units-lessons-title"
              className="font-display text-xl font-semibold text-cream-text"
            >
              Export Flutter Units &amp; Lessons (mock_lessons.dart)
            </h2>
            <p className="mt-1 text-sm text-cream-text2">
              Instantly export all current units and lessons from your live database into clean Dart code.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-[12px] p-1.5 text-cream-text2 hover:bg-gold-100 hover:text-cream-text"
            aria-label="Close modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto px-6 py-5">
          <div className="relative">
            <textarea
              readOnly
              rows={16}
              value={dartCode}
              className="brand-input w-full p-4 font-mono text-xs leading-relaxed"
              aria-label="Generated Dart code for Flutter"
            />
          </div>
        </div>

        <div className="flex items-center justify-between border-t border-cream-border/70 bg-cream-bg/40 px-6 py-4">
          <div className="text-xs text-cream-text2">
            Contains <span className="font-bold text-forest-500">{units.length} units</span> and{' '}
            <span className="font-bold text-forest-500">{lessons.length} lessons</span>.
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={handleDownload}
              className="brand-btn-secondary inline-flex items-center gap-2 px-4 py-2 text-sm"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              <span>Download File</span>
            </button>
            <button
              type="button"
              onClick={handleCopy}
              className="brand-btn-primary inline-flex items-center gap-2 px-4 py-2 text-sm"
            >
              {copied ? (
                <>
                  <Check className="h-4 w-4 text-semantic-green-dark" aria-hidden="true" />
                  <span>Copied to Clipboard!</span>
                </>
              ) : (
                <>
                  <Copy className="h-4 w-4 text-gold-400" aria-hidden="true" />
                  <span>Copy Dart Code</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
