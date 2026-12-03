import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowDownToLine,
  ArrowLeftRight,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Edit3,
  Eye,
  FileSpreadsheet,
  Filter,
  GitMerge,
  GripVertical,
  Inbox,
  Layers,
  Lock,
  Maximize2,
  Minimize2,
  PanelBottomClose,
  PanelBottomOpen,
  Plus,
  Printer,
  Search,
  ShieldAlert,
  Sparkles,
  Trash2,
  Unlock,
  Wand2,
  Wrench,
  X,
} from 'lucide-react';
import {
  DAYS_OF_WEEK,
  splitSlotTeachers,
  teacherMatchesSlot,
} from '../data/alkawtharDefaults';
import {
  DayOfWeek,
  IntercalatedSessionInfo,
  LessonSlot,
  SchoolCategory,
  SchoolClass,
  SectionType,
  TeacherProfile,
  UnplacedLessonCard,
} from '../types/timetable';
import {
  CATEGORY_SHORT_LABELS,
  classMatchesCategory,
  ConflictOrContradictionKind,
  CURRICULUM_SECTION_CATEGORIES,
  DetailedConflictItem,
  detectAllConflictsAndContradictions,
  detectIntercalatedSessions,
  evaluateRowSwitchCompatibility,
  getClassCurriculumSection,
  getClassOfficialDepartment,
  getCurriculumShortLabel,
  getPeriodClockTime,
  getSubjectVisualStyle,
  OFFICIAL_DEPARTMENT_CATEGORIES,
  SwitchCandidateAssessment,
} from '../utils/timetableAnalytics';

function parseClockWindowMinutes(windowStr: string): [number, number] | null {
  const m = windowStr.match(/(\d{1,2}):(\d{2})\s*[–\-]\s*(\d{1,2}):(\d{2})/);
  if (!m) return null;
  const start = Number(m[1]) * 60 + Number(m[2]);
  const end = Number(m[3]) * 60 + Number(m[4]);
  return [start, end];
}

function clockWindowsOverlap(a: [number, number] | null, b: [number, number] | null): boolean {
  if (!a || !b) return false;
  return a[0] < b[1] && b[0] < a[1];
}

function getMaxPeriodsForSection(section: SectionType): number {
  if (section === 'KG') return 6;
  if (section === 'KG3_GS') return 7;
  return 8;
}

interface PendingConflictDrop {
  mode: 'grid_switch' | 'side_card_place';
  classId: string;
  className: string;
  fromSlotKey?: string;
  cardId?: string;
  targetSlotKey: string;
  subject: string;
  teacher: string;
  displacedSlot?: LessonSlot;
  reasons: string[];
}

interface InspectedLessonInfo {
  subject: string;
  subSubject?: string;
  teacher: string;
  subTeacher?: string;
  assistantTeacher?: string;
  className: string;
  departmentLabel: string;
  day?: DayOfWeek;
  period?: number;
  clockTime?: string;
  room?: string;
  source: 'grid' | 'waiting';
  conflictTitles?: string[];
  statusHint?: {
    tone: 'ok' | 'warn' | 'error';
    text: string;
  };
}

interface MasterEnsembleMatrixProps {
  classes: SchoolClass[];
  teachers: TeacherProfile[];
  lockedSlotsByClass: Record<string, string[]>;
  frozenClassIds: string[];
  onToggleFreezeClass: (classId: string) => void;
  onSetFrozenClassIds: (classIds: string[]) => void;
  frozenSubjects: string[];
  onToggleFreezeSubject: (subject: string) => void;
  unplacedLessons: UnplacedLessonCard[];
  onAddManualUnplacedLesson: (payload: {
    classId: string;
    subject: string;
    teacher: string;
    periodsCount: number;
  }) => void;
  onMoveSlotToSideTray: (classId: string, slotKey: string) => void;
  onPlaceCardFromSideTray: (
    cardId: string,
    targetClassId: string,
    targetSlotKey: string,
    allowSwapToTray?: boolean,
    forceIgnoreConflict?: boolean
  ) => void;
  onRemoveUnplacedCard: (cardId: string) => void;
  onAutoPlaceSideTrayCards: () => void;
  onClearSideTray: () => void;
  aiOrderInput: string;
  onChangeAiOrderInput: (val: string) => void;
  onGenerateWithAiOrder: () => void;
  isGeneratingAiOrder: boolean;
  lastGenerationReport: {
    summary: string;
    placedCount: number;
    leftAsideCount: number;
    frozenClassesCount: number;
    teacherLoadVerification?: Array<{
      teacher: string;
      targetPeriods: number;
      actualPeriods: number;
      details: string;
    }>;
    multiDeptReport?: Array<{
      teacher: string;
      departments: string[];
      patternSummary: string;
      clockConflicts: number;
    }>;
  } | null;
  selectedCategory: SchoolCategory;
  onSelectCategory: (cat: SchoolCategory) => void;
  onSwitchSlots: (
    classId: string,
    fromKey: string,
    toKey: string,
    forceIgnoreConflict?: boolean
  ) => void;
  onEditCell: (
    classId: string,
    day: DayOfWeek,
    period: number,
    slot?: LessonSlot
  ) => void;
  onOpenJointModal: (prefill?: {
    classAId: string;
    day: DayOfWeek;
    period: number;
  }) => void;
  onPrintEnsemble: () => void;
  onExportExcelEnsemble?: () => void;
  onRenameOrModifyClass?: (params: {
    classId: string;
    newName: string;
    newRoom?: string;
    newCategory?: Exclude<SchoolCategory, 'ALL'>;
    newSection?: SectionType;
    newDefaultAssistant?: string;
  }) => void;
  onAutoResolveConflicts?: (targetConflictId?: string) => void;
  darkMode?: boolean;
}

const PRESET_AI_ORDERS = [
  {
    label: '★ Restructuration Garçons (G3A/3B, G4A/4B & Charges)',
    prompt: `1. Instructions Générales sur la Structure des Classes :
- Grade 3 Boys est scindé en : Grade 3A Boys (الصف الثالث أ) et Grade 3B Boys (الصف الثالث ب)
- Grade 4 Boys est scindé en : Grade 4A Boys (الصف الرابع أ) et Grade 4B Boys (الصف الرابع ب)
2. Répartition des Matières (Grade 3 & Grade 4) :
- Grade 3A & 3B Boys : Maths (New Teacher), Sciences (New Teacher), English (Ms. Mira), Library (Ms. Mira), Social Studies (Ms. Husnia), Computing (Ms. Husnia)
- Grade 4A Boys : Maths (New Teacher), Sciences (Ms. Elisa), English (Ms. Mira), Social Studies (Ms. Husnia), Computing (Ms. Ola), Library (Ms. Joudy - Séance commune avec Grade 4B)
- Grade 4B Boys : Maths (New Teacher), Sciences (Ms. Elisa), English (Ms. Fayrouz), Social Studies (Ms. Husnia), Computing (Ms. Ola), Library (Ms. Joudy - Séance commune avec Grade 4A)
3. Ajustements des Charges : New Teacher (28), Ms. Mira (25), Ms. Fayrouz (28), Ms. Elisa (25), Ms. Ola (26), Ms. Husnia (26 - retrait Computing G1/G2 vers Homeroom), Ms. Joudy (28 - Library groupée 4A+4B).
4. Séances Complémentaires : Musique (+2), Arts Plastiques (2), PE (+2), Montessori (+1), Français (+2).`,
  },
  {
    label: '★ Multi-Départements : Matin Dépt 1 / Après-midi Dépt 2 & 0 Pause',
    prompt:
      "Organiser le temps des enseignants qui enseignent dans deux départements de façon à ce qu'ils donnent cours le matin (P1 à P4) pour un département et l'après-midi (P5 à P8) pour l'autre département, sans affecter les autres classes et sans intersection d'horaires ni dépassement vers les pauses (breaks).",
  },
  {
    label: 'Fondamentaux le matin (P1-P4)',
    prompt:
      'Placer Maths, Français, Anglais, Arabe et Sciences le matin (P1 à P4), et mettre Sport, Art, Musique et Bibliothèque en fin de journée (P5 à P8).',
  },
  {
    label: 'Max 1 séance/jour par matière',
    prompt:
      'Répartir chaque matière sur des jours différents (maximum 1 séance par jour pour une même matière) afin d’équilibrer la semaine.',
  },
  {
    label: 'Zéro conflit & sans trou prof',
    prompt:
      'Éliminer tous les conflits enseignants, regrouper les cours des professeurs et laisser à côté toute séance qui n’a pas de place logique.',
  },
];

export const MasterEnsembleMatrix: React.FC<MasterEnsembleMatrixProps> = ({
  classes,
  teachers,
  lockedSlotsByClass,
  frozenClassIds,
  onToggleFreezeClass,
  onSetFrozenClassIds,
  frozenSubjects,
  onToggleFreezeSubject,
  unplacedLessons,
  onAddManualUnplacedLesson,
  onMoveSlotToSideTray,
  onPlaceCardFromSideTray,
  onRemoveUnplacedCard,
  onAutoPlaceSideTrayCards,
  onClearSideTray,
  aiOrderInput,
  onChangeAiOrderInput,
  onGenerateWithAiOrder,
  isGeneratingAiOrder,
  lastGenerationReport,
  selectedCategory,
  onSelectCategory,
  onSwitchSlots,
  onEditCell,
  onOpenJointModal,
  onPrintEnsemble,
  onExportExcelEnsemble,
  onRenameOrModifyClass,
  onAutoResolveConflicts,
  darkMode = false,
}) => {
  const [selectedSource, setSelectedSource] = useState<{
    classId: string;
    slotKey: string;
  } | null>(null);

  // Grid Size / Zoom & Fullscreen Mode for maximum clarity
  const [gridDensity, setGridDensity] = useState<'compact' | 'comfort' | 'large'>('comfort');
  const [isFullHeightGrid, setIsFullHeightGrid] = useState<boolean>(false);

  // Conflict & Contradiction Center state
  const [showConflictsPanel, setShowConflictsPanel] = useState<boolean>(true);
  const [onlyShowConflictCells, setOnlyShowConflictCells] = useState<boolean>(false);
  const [conflictKindFilter, setConflictKindFilter] = useState<ConflictOrContradictionKind | 'ALL'>('ALL');

  // Inline Class Rename / Modify state in Vue Ensemble
  const [editingClassMetaId, setEditingClassMetaId] = useState<string | null>(
    null
  );
  const [editClassNameVal, setEditClassNameVal] = useState('');
  const [editClassCatVal, setEditClassCatVal] =
    useState<Exclude<SchoolCategory, 'ALL'>>('Primaire_British_Garcons');
  const [editClassRoomVal, setEditClassRoomVal] = useState('');

  // Selected card from the bottom waiting list ("Liste d'attente") waiting to be placed into the matrix
  const [selectedSideCardId, setSelectedSideCardId] = useState<string | null>(
    null
  );

  // Drag & Drop state (live visual feedback + conflict guard)
  const [draggedItem, setDraggedItem] = useState<
    | { type: 'side_card'; cardId: string; classId: string }
    | { type: 'grid_cell'; classId: string; slotKey: string }
    | null
  >(null);
  const [dragOverTarget, setDragOverTarget] = useState<{
    classId: string;
    slotKey: string;
  } | null>(null);
  const [isDraggingOverWaitingDock, setIsDraggingOverWaitingDock] =
    useState<boolean>(false);

  // Pending conflict confirmation modal (only allows drop on conflict if user explicitly insists)
  const [pendingConflictDrop, setPendingConflictDrop] =
    useState<PendingConflictDrop | null>(null);

  // Live bottom-left inspector (shows hovered/selected/dragged lesson details like aSc TimeTables)
  const [inspectedLesson, setInspectedLesson] =
    useState<InspectedLessonInfo | null>(null);

  // Panels visibility (collapsed by default so Vue d'Ensemble is immediately clear and visible)
  const [showAiGeneratorPanel, setShowAiGeneratorPanel] = useState<boolean>(false);
  const [showFreezeSelector, setShowFreezeSelector] = useState<boolean>(false);
  const [showSideTray, setShowSideTray] = useState<boolean>(true);
  const [showAddToWaitingForm, setShowAddToWaitingForm] = useState<boolean>(false);
  const [sideTrayFilterClassId, setSideTrayFilterClassId] =
    useState<string>('ALL');

  // Quick Add to Waiting List form state
  const [newTrayClassId, setNewTrayClassId] = useState<string>(
    classes[0]?.id || ''
  );
  const [newTraySubject, setNewTraySubject] = useState<string>('Maths');
  const [newTrayTeacher, setNewTrayTeacher] = useState<string>('');
  const [newTrayPeriods, setNewTrayPeriods] = useState<number>(1);

  const [highlightFilter, setHighlightFilter] = useState<string>('');
  const [showTeacherSubtext, setShowTeacherSubtext] = useState<boolean>(true);
  const [highlightIntercalatedOnly, setHighlightIntercalatedOnly] =
    useState<boolean>(false);
  const [showIntercalatedPanel, setShowIntercalatedPanel] =
    useState<boolean>(false);
  const [hoveredCandidate, setHoveredCandidate] =
    useState<SwitchCandidateAssessment | null>(null);

  const frozenSet = useMemo(() => new Set(frozenClassIds), [frozenClassIds]);

  // Comprehensive Conflict & Contradiction Detection across all classes
  const conflictAnalysis = useMemo(
    () => detectAllConflictsAndContradictions(classes, teachers),
    [classes, teachers]
  );

  const filteredConflicts = useMemo(() => {
    return conflictAnalysis.items.filter((item) => {
      if (conflictKindFilter !== 'ALL' && item.kind !== conflictKindFilter) {
        return false;
      }
      if (selectedCategory !== 'ALL' && item.classIds.length > 0) {
        const matchesCat = item.classIds.some((cid) => {
          const c = classes.find((cl) => cl.id === cid);
          return c ? classMatchesCategory(c, selectedCategory) : false;
        });
        if (!matchesCat) return false;
      }
      return true;
    });
  }, [conflictAnalysis.items, conflictKindFilter, selectedCategory, classes]);

  const criticalConflictsCount = useMemo(
    () => conflictAnalysis.items.filter((i) => i.severity === 'critical').length,
    [conflictAnalysis.items]
  );

  const warningContradictionsCount = useMemo(
    () => conflictAnalysis.items.filter((i) => i.severity === 'warning').length,
    [conflictAnalysis.items]
  );

  const filteredClasses = useMemo(() => {
    return classes.filter((c) => {
      if (!classMatchesCategory(c, selectedCategory)) return false;
      if (onlyShowConflictCells) {
        return (conflictAnalysis.classConflictCountMap.get(c.id) || 0) > 0;
      }
      return true;
    });
  }, [classes, selectedCategory, onlyShowConflictCells, conflictAnalysis.classConflictCountMap]);

  const intercalatedSessions = useMemo(
    () => detectIntercalatedSessions(classes),
    [classes]
  );

  const intercalatedCellMap = useMemo(() => {
    const map = new Map<string, IntercalatedSessionInfo>();
    for (const item of intercalatedSessions) {
      for (const cName of item.classNames) {
        map.set(`${cName}__${item.day}_${item.period}`, item);
      }
    }
    return map;
  }, [intercalatedSessions]);

  // Active grid source is either currently dragged grid cell OR clicked selectedSource
  const effectiveGridSource = useMemo(() => {
    if (draggedItem?.type === 'grid_cell') {
      return { classId: draggedItem.classId, slotKey: draggedItem.slotKey };
    }
    return selectedSource;
  }, [draggedItem, selectedSource]);

  const activeSourceClass = useMemo(
    () =>
      effectiveGridSource
        ? classes.find((c) => c.id === effectiveGridSource.classId) || null
        : null,
    [classes, effectiveGridSource]
  );

  const activeSourceSlot = useMemo(
    () =>
      activeSourceClass && effectiveGridSource
        ? activeSourceClass.slots[effectiveGridSource.slotKey]
        : undefined,
    [activeSourceClass, effectiveGridSource]
  );

  const activeSourceConflicts = useMemo(() => {
    if (!selectedSource) return [];
    return (
      conflictAnalysis.cellConflictMap.get(
        `${selectedSource.classId}__${selectedSource.slotKey}`
      ) || []
    );
  }, [selectedSource, conflictAnalysis.cellConflictMap]);

  const selectedSideCard = useMemo(
    () => unplacedLessons.find((c) => c.id === selectedSideCardId) || null,
    [unplacedLessons, selectedSideCardId]
  );

  // Active waiting card is either currently dragged waiting card OR clicked selectedSideCard
  const effectiveSideCard = useMemo(() => {
    if (draggedItem?.type === 'side_card') {
      return unplacedLessons.find((c) => c.id === draggedItem.cardId) || null;
    }
    return selectedSideCard;
  }, [draggedItem, unplacedLessons, selectedSideCard]);

  // Teacher unavailability lookup map
  const teacherUnavailMap = useMemo(() => {
    const map = new Map<string, Set<string>>();
    teachers.forEach((t) =>
      map.set(t.name.trim().toLowerCase(), new Set(t.unavailableSlots || []))
    );
    return map;
  }, [teachers]);

  // Core thorough conflict evaluator for any teacher(s) placed into targetCls at targetSlotKey
  const checkTeacherPlacementConflicts = (
    targetCls: SchoolClass,
    targetSlotKey: string,
    teacherRaw: string | undefined,
    subTeacherRaw?: string,
    jointWithClasses?: string[]
  ): string[] => {
    const reasons: string[] = [];
    const [dayStr, periodStr] = targetSlotKey.split('_');
    const day = dayStr as DayOfWeek;
    const period = Number(periodStr);

    const targetClockStr = getPeriodClockTime(targetCls.section, period);
    const targetWindow = parseClockWindowMinutes(targetClockStr);
    const jointSet = new Set(
      (jointWithClasses || []).map((n) => n.trim().toLowerCase())
    );

    const individualTeachers = [
      ...splitSlotTeachers(teacherRaw),
      ...splitSlotTeachers(subTeacherRaw),
    ];

    for (const tName of individualTeachers) {
      const tLower = tName.trim().toLowerCase();
      if (!tLower || tLower === 'enseignant' || tLower === 'tbd') continue;

      // 1. Declared unavailability
      if (teacherUnavailMap.get(tLower)?.has(targetSlotKey)) {
        reasons.push(
          `${tName} est déclaré(e) indisponible le ${day} P${period} (${targetClockStr}).`
        );
      }

      // 2. Teacher already teaching in another class (same period OR overlapping clock window)
      for (const other of classes) {
        if (other.id === targetCls.id) continue;
        if (jointSet.has(other.name.trim().toLowerCase())) continue;

        // Exact same day_period
        const sameSlot = other.slots[targetSlotKey];
        if (
          sameSlot &&
          (teacherMatchesSlot(tName, sameSlot.teacher) ||
            (sameSlot.subTeacher &&
              teacherMatchesSlot(tName, sameSlot.subTeacher)))
        ) {
          const otherClock = getPeriodClockTime(other.section, period);
          reasons.push(
            `${tName} est déjà occupé(e) en ${other.name} (${sameSlot.subject}) le ${day} P${period} (${otherClock}).`
          );
          continue;
        }

        // Cross-department clock overlap on the same day (different period number but overlapping times)
        if (targetWindow) {
          for (let op = 1; op <= 8; op++) {
            if (op === period) continue;
            const otherKey = `${day}_${op}`;
            const otherSlot = other.slots[otherKey];
            if (!otherSlot) continue;
            if (
              teacherMatchesSlot(tName, otherSlot.teacher) ||
              (otherSlot.subTeacher &&
                teacherMatchesSlot(tName, otherSlot.subTeacher))
            ) {
              const otherClockStr = getPeriodClockTime(other.section, op);
              const otherWindow = parseClockWindowMinutes(otherClockStr);
              if (clockWindowsOverlap(targetWindow, otherWindow)) {
                reasons.push(
                  `Chevauchement d'horaire : ${tName} enseigne déjà en ${other.name} (${otherSlot.subject}) le ${day} P${op} (${otherClockStr}) qui croise P${period} (${targetClockStr}).`
                );
              }
            }
          }
        }
      }
    }

    return Array.from(new Set(reasons));
  };

  // Comprehensive evaluator for grid-to-grid drop (checks BOTH directions of swap!)
  const evaluateGridSwitchDropConflicts = (
    targetCls: SchoolClass,
    fromSlotKey: string,
    toSlotKey: string
  ): string[] => {
    const reasons: string[] = [];
    const slotA = targetCls.slots[fromSlotKey];
    const slotB = targetCls.slots[toSlotKey];
    const maxP = getMaxPeriodsForSection(targetCls.section);
    const lockedSet = new Set(lockedSlotsByClass[targetCls.id] || []);
    const classUnavailSet = new Set(targetCls.unavailableSlots || []);

    const [toDay, toPStr] = toSlotKey.split('_');
    const toP = Number(toPStr);
    const [fromDay, fromPStr] = fromSlotKey.split('_');
    const fromP = Number(fromPStr);

    if (toP > maxP) {
      reasons.push(
        `Créneau hors horaire pour ${targetCls.name} (${toDay} P${toP}, maximum P${maxP}).`
      );
    }
    if (classUnavailSet.has(toSlotKey)) {
      reasons.push(
        `La classe ${targetCls.name} est fermée sur ${toDay} P${toP}.`
      );
    }
    if (frozenSet.has(targetCls.id)) {
      reasons.push(
        `Les positions de ${targetCls.name} sont gelées (🔒 Garder positions).`
      );
    }
    if (lockedSet.has(fromSlotKey) || lockedSet.has(toSlotKey)) {
      reasons.push(
        `Un créneau verrouillé (🔒) est impliqué (${fromDay} P${fromP} ou ${toDay} P${toP}).`
      );
    }
    if (slotA && frozenSubjects.includes(slotA.subject)) {
      reasons.push(`La matière ${slotA.subject} est gelée (🔒).`);
    }
    if (slotB && frozenSubjects.includes(slotB.subject)) {
      reasons.push(`La matière ${slotB.subject} est gelée (🔒).`);
    }

    if (slotA) {
      reasons.push(
        ...checkTeacherPlacementConflicts(
          targetCls,
          toSlotKey,
          slotA.teacher,
          slotA.subTeacher,
          slotA.jointWithClasses
        )
      );
    }

    if (slotB) {
      if (fromP > maxP) {
        reasons.push(
          `Permutation impossible : ${fromDay} P${fromP} est hors horaire pour ${slotB.subject}.`
        );
      }
      const reverseConflicts = checkTeacherPlacementConflicts(
        targetCls,
        fromSlotKey,
        slotB.teacher,
        slotB.subTeacher,
        slotB.jointWithClasses
      );
      reverseConflicts.forEach((rc) =>
        reasons.push(`(Séance permutée ${slotB.subject}) ${rc}`)
      );
    }

    return Array.from(new Set(reasons));
  };

  // Comprehensive evaluator for waiting-list card drop
  const evaluateSideCardDropConflicts = (
    card: UnplacedLessonCard,
    targetCls: SchoolClass,
    targetSlotKey: string
  ): string[] => {
    const reasons: string[] = [];
    const maxP = getMaxPeriodsForSection(targetCls.section);
    const lockedSet = new Set(lockedSlotsByClass[targetCls.id] || []);
    const classUnavailSet = new Set(targetCls.unavailableSlots || []);
    const [toDay, toPStr] = targetSlotKey.split('_');
    const toP = Number(toPStr);
    const existingSlot = targetCls.slots[targetSlotKey];

    if (toP > maxP) {
      reasons.push(
        `Créneau hors horaire pour ${targetCls.name} (${toDay} P${toP}, maximum P${maxP}).`
      );
    }
    if (classUnavailSet.has(targetSlotKey)) {
      reasons.push(
        `La classe ${targetCls.name} est fermée sur ${toDay} P${toP}.`
      );
    }
    if (frozenSet.has(targetCls.id)) {
      reasons.push(
        `Les positions de ${targetCls.name} sont gelées (🔒 Garder positions).`
      );
    }
    if (lockedSet.has(targetSlotKey)) {
      reasons.push(`Le créneau ${toDay} P${toP} est verrouillé (🔒).`);
    }
    if (existingSlot && frozenSubjects.includes(existingSlot.subject)) {
      reasons.push(
        `La matière existante ${existingSlot.subject} est gelée (🔒).`
      );
    }

    reasons.push(
      ...checkTeacherPlacementConflicts(
        targetCls,
        targetSlotKey,
        card.teacher,
        card.subTeacher
      )
    );

    return Array.from(new Set(reasons));
  };

  // Evaluate logical slot placement compatibility when a card from Waiting List is selected OR dragged
  const sideCardCompatibilityBySlot = useMemo(() => {
    if (!effectiveSideCard) return null;
    const targetCls = classes.find((c) => c.id === effectiveSideCard.classId);
    if (!targetCls) return null;

    const result: Record<
      string,
      {
        status: 'free_logical' | 'swap_logical' | 'blocked';
        reason: string;
        conflicts: string[];
      }
    > = {};

    for (const day of DAYS_OF_WEEK) {
      for (let p = 1; p <= 8; p++) {
        const slotKey = `${day}_${p}`;
        const conflicts = evaluateSideCardDropConflicts(
          effectiveSideCard,
          targetCls,
          slotKey
        );
        if (conflicts.length > 0) {
          result[slotKey] = {
            status: 'blocked',
            reason: conflicts[0],
            conflicts,
          };
          continue;
        }

        const existingSlot = targetCls.slots[slotKey];
        if (!existingSlot) {
          result[slotKey] = {
            status: 'free_logical',
            reason: `Place libre sans conflit : ${effectiveSideCard.teacher} est disponible`,
            conflicts: [],
          };
        } else {
          result[slotKey] = {
            status: 'swap_logical',
            reason: `Remplacer ${existingSlot.subject} (ira en liste d'attente) — ${effectiveSideCard.teacher} est libre`,
            conflicts: [],
          };
        }
      }
    }
    return result;
  }, [
    effectiveSideCard,
    classes,
    teachers,
    lockedSlotsByClass,
    frozenSet,
    frozenSubjects,
    teacherUnavailMap,
  ]);

  const rowCompatibilityMap = useMemo(() => {
    if (!activeSourceClass || !effectiveGridSource) return null;
    const lockedSet = new Set(lockedSlotsByClass[activeSourceClass.id] || []);
    const base = evaluateRowSwitchCompatibility(
      activeSourceClass,
      effectiveGridSource.slotKey,
      classes,
      teachers,
      lockedSet
    );

    // Enrich with out-of-hours, frozen classes/subjects, and cross-department clock overlaps
    const enriched: Record<string, SwitchCandidateAssessment> = { ...base };
    for (const day of DAYS_OF_WEEK) {
      for (let p = 1; p <= 8; p++) {
        const key = `${day}_${p}`;
        if (key === effectiveGridSource.slotKey) continue;
        const dropConflicts = evaluateGridSwitchDropConflicts(
          activeSourceClass,
          effectiveGridSource.slotKey,
          key
        );
        if (dropConflicts.length > 0) {
          enriched[key] = {
            ...(enriched[key] || {
              targetKey: key,
              day,
              period: p,
              targetSlot: activeSourceClass.slots[key],
              scoreDelta: -50,
            }),
            status: 'blocked',
            scoreDelta: -50,
            reason: dropConflicts[0],
          };
        }
      }
    }
    return enriched;
  }, [
    activeSourceClass,
    effectiveGridSource,
    classes,
    teachers,
    lockedSlotsByClass,
    frozenSet,
    frozenSubjects,
    teacherUnavailMap,
  ]);

  const topRecommendedSwitches = useMemo(() => {
    if (!rowCompatibilityMap || !selectedSource) return [];
    return Object.values(rowCompatibilityMap)
      .filter(
        (cand) =>
          cand.targetKey !== selectedSource.slotKey &&
          cand.status !== 'blocked' &&
          Boolean(cand.targetSlot || activeSourceConflicts.length > 0)
      )
      .sort((a, b) => b.scoreDelta - a.scoreDelta)
      .slice(0, 5);
  }, [rowCompatibilityMap, selectedSource, activeSourceConflicts.length]);

  const allDistinctSubjects = useMemo(() => {
    const set = new Set<string>();
    for (const cls of classes) {
      for (const s of Object.values(cls.slots)) {
        if (s.subject) set.add(s.subject);
      }
    }
    return Array.from(set).sort();
  }, [classes]);

  const allTeacherNames = useMemo(() => {
    const set = new Set<string>();
    teachers.forEach((t) => set.add(t.name));
    classes.forEach((c) =>
      Object.values(c.slots).forEach((s) => {
        if (s.teacher) set.add(s.teacher);
      })
    );
    return Array.from(set).sort();
  }, [teachers, classes]);

  const handleSelectTraySubject = (subj: string) => {
    setNewTraySubject(subj);
    const targetCls = classes.find((c) => c.id === newTrayClassId);
    if (targetCls) {
      const existingMatch = Object.values(targetCls.slots).find(
        (s) => s.subject.toLowerCase() === subj.toLowerCase()
      );
      if (existingMatch) {
        setNewTrayTeacher(existingMatch.teacher);
        return;
      }
    }
    const matchingTeacher = teachers.find((t) =>
      t.subjects.some((s) => s.toLowerCase() === subj.toLowerCase())
    );
    if (matchingTeacher) {
      setNewTrayTeacher(matchingTeacher.name);
    }
  };

  const filteredSideCards = useMemo(() => {
    return unplacedLessons.filter((card) => {
      if (
        sideTrayFilterClassId !== 'ALL' &&
        card.classId !== sideTrayFilterClassId
      ) {
        return false;
      }
      const cls = classes.find((c) => c.id === card.classId);
      if (cls && !classMatchesCategory(cls, selectedCategory)) {
        return false;
      }
      return true;
    });
  }, [unplacedLessons, sideTrayFilterClassId, classes, selectedCategory]);

  // Unified guarded handler for dropping or clicking a waiting-list card onto a period
  const attemptPlaceSideCard = (
    card: UnplacedLessonCard,
    cls: SchoolClass,
    slotKey: string
  ) => {
    const conflicts = evaluateSideCardDropConflicts(card, cls, slotKey);
    if (conflicts.length > 0) {
      setPendingConflictDrop({
        mode: 'side_card_place',
        classId: cls.id,
        className: cls.name,
        cardId: card.id,
        targetSlotKey: slotKey,
        subject: card.subject,
        teacher: card.teacher,
        displacedSlot: cls.slots[slotKey],
        reasons: conflicts,
      });
      return;
    }
    onPlaceCardFromSideTray(card.id, cls.id, slotKey, true, false);
    setSelectedSideCardId(null);
  };

  // Unified guarded handler for dragging or clicking a grid cell to another period on the same class row
  const attemptGridSwitch = (
    cls: SchoolClass,
    fromSlotKey: string,
    toSlotKey: string
  ) => {
    if (fromSlotKey === toSlotKey) return;
    const sourceSlot = cls.slots[fromSlotKey];
    const targetSlot = cls.slots[toSlotKey];
    if (!sourceSlot && !targetSlot) return;

    const conflicts = evaluateGridSwitchDropConflicts(cls, fromSlotKey, toSlotKey);
    if (conflicts.length > 0) {
      setPendingConflictDrop({
        mode: 'grid_switch',
        classId: cls.id,
        className: cls.name,
        fromSlotKey,
        targetSlotKey: toSlotKey,
        subject: sourceSlot?.subject || targetSlot?.subject || 'Séance',
        teacher: sourceSlot?.teacher || targetSlot?.teacher || 'Enseignant',
        displacedSlot: targetSlot,
        reasons: conflicts,
      });
      return;
    }

    onSwitchSlots(cls.id, fromSlotKey, toSlotKey, false);
    setSelectedSource(null);
    setHoveredCandidate(null);
  };

  const handleCellClick = (cls: SchoolClass, day: DayOfWeek, period: number) => {
    const slotKey = `${day}_${period}`;

    // MODE 1: A card from the bottom waiting list is currently selected for manual placement
    if (selectedSideCard) {
      if (selectedSideCard.classId !== cls.id) {
        setSelectedSideCardId(null);
        setSelectedSource({ classId: cls.id, slotKey });
        return;
      }
      attemptPlaceSideCard(selectedSideCard, cls, slotKey);
      return;
    }

    // MODE 2: Standard row switch / selection
    if (!selectedSource || selectedSource.classId !== cls.id) {
      setSelectedSource({ classId: cls.id, slotKey });
      return;
    }

    if (selectedSource.slotKey === slotKey) {
      setSelectedSource(null);
      return;
    }

    attemptGridSwitch(cls, selectedSource.slotKey, slotKey);
  };

  // Focus a conflict directly in the matrix
  const handleFocusConflictInMatrix = (conflict: DetailedConflictItem) => {
    if (conflict.cellKeys.length > 0) {
      const targetCell = conflict.cellKeys[conflict.cellKeys.length - 1];
      const [classId, slotKey] = targetCell.split('__');
      setSelectedSideCardId(null);
      setSelectedSource({ classId, slotKey });
      // Ensure category filter doesn't hide this class
      const cls = classes.find((c) => c.id === classId);
      if (cls && !classMatchesCategory(cls, selectedCategory)) {
        onSelectCategory('ALL');
      }
    } else if (conflict.teacher) {
      setHighlightFilter(conflict.teacher);
    }
  };

  const rowHeightClass =
    gridDensity === 'large'
      ? 'h-[62px]'
      : gridDensity === 'comfort'
      ? 'h-[50px]'
      : 'h-[38px]';

  const minTableWidthClass =
    gridDensity === 'large'
      ? 'min-w-[1640px]'
      : gridDensity === 'comfort'
      ? 'min-w-[1380px]'
      : 'min-w-[1160px]';

  return (
    <div className="space-y-3 no-print">
      {/* =====================================================================
          1. BARRE DE CONTRÔLE PRINCIPALE : FILTRES DÉPARTEMENTS + OPTIONS VISIBLES
         ===================================================================== */}
      <div
        className={`border rounded-xl p-3.5 space-y-3 shadow-2xs ${
          darkMode
            ? 'bg-slate-900 border-slate-800 text-slate-100'
            : 'bg-white border-slate-200 text-slate-900'
        }`}
      >
        {/* Top Row: Big Action Buttons (Conflicts, AI Order, Freeze, Side Tray, Export/Print) */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 pb-3 border-b border-slate-200 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-2">
            {/* BUTTON 1: CONFLICTS & CONTRADICTIONS RADAR */}
            <button
              type="button"
              onClick={() => setShowConflictsPanel((v) => !v)}
              className={`px-3.5 py-2 rounded-lg text-xs font-bold border flex items-center gap-2 transition-all cursor-pointer ${
                conflictAnalysis.items.length > 0
                  ? criticalConflictsCount > 0
                    ? 'bg-rose-600 text-white border-rose-700 shadow-xs hover:bg-rose-700'
                    : 'bg-amber-500 text-slate-950 border-amber-600 shadow-xs hover:bg-amber-600'
                  : 'bg-emerald-50 border-emerald-300 text-emerald-900 dark:bg-emerald-950/60 dark:border-emerald-700 dark:text-emerald-200'
              }`}
            >
              {conflictAnalysis.items.length > 0 ? (
                <ShieldAlert className="w-4 h-4 shrink-0" />
              ) : (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              )}
              <span>
                {conflictAnalysis.items.length > 0
                  ? `Conflits & Contradictions (${conflictAnalysis.items.length})`
                  : '0 Conflit · Emploi 100% Cohérent'}
              </span>
              {showConflictsPanel ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </button>

            {/* BUTTON 2: AI ORDER & GENERATION STUDIO */}
            <button
              type="button"
              onClick={() => setShowAiGeneratorPanel((v) => !v)}
              className={`px-3.5 py-2 rounded-lg text-xs font-bold border flex items-center gap-2 transition-colors cursor-pointer ${
                showAiGeneratorPanel
                  ? 'bg-sky-700 text-white border-sky-800 shadow-xs'
                  : darkMode
                  ? 'bg-slate-800 border-slate-700 text-sky-300 hover:bg-slate-700'
                  : 'bg-sky-50 border-sky-300 text-sky-900 hover:bg-sky-100'
              }`}
            >
              <Wand2 className="w-4 h-4" />
              <span>Ordre IA & Générer</span>
              {showAiGeneratorPanel ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </button>

            {/* BUTTON 3: KEEP POSITIONS (FROZEN CLASSES) */}
            <button
              type="button"
              onClick={() => setShowFreezeSelector((v) => !v)}
              className={`px-3 py-2 rounded-lg text-xs font-bold border flex items-center gap-1.5 transition-colors cursor-pointer ${
                frozenClassIds.length > 0 || frozenSubjects.length > 0
                  ? 'bg-amber-100 border-amber-400 text-amber-950 dark:bg-amber-950/70 dark:border-amber-700 dark:text-amber-200'
                  : darkMode
                  ? 'bg-slate-800 border-slate-700 text-slate-200 hover:bg-slate-700'
                  : 'bg-slate-100 border-slate-300 text-slate-800 hover:bg-slate-200'
              }`}
            >
              <Lock className="w-3.5 h-3.5 text-amber-600" />
              <span>
                Garder positions ({frozenClassIds.length})
              </span>
            </button>

            {/* BUTTON 4: LISTE D'ATTENTE EN BAS (BOTTOM WAITING DOCK) */}
            <button
              type="button"
              onClick={() => setShowSideTray((v) => !v)}
              className={`px-3 py-2 rounded-lg text-xs font-bold border flex items-center gap-1.5 transition-colors cursor-pointer ${
                showSideTray
                  ? 'bg-indigo-600 text-white border-indigo-700 shadow-xs'
                  : darkMode
                  ? 'bg-slate-800 border-slate-700 text-slate-200'
                  : 'bg-slate-100 border-slate-300 text-slate-800 hover:bg-slate-200'
              }`}
            >
              {showSideTray ? (
                <PanelBottomClose className="w-3.5 h-3.5" />
              ) : (
                <PanelBottomOpen className="w-3.5 h-3.5" />
              )}
              <span>Liste d'attente ({unplacedLessons.length})</span>
            </button>

            {/* BUTTON 5: RASSEMBLER 2 CLASSES / 2 PROFS */}
            <button
              type="button"
              onClick={() => {
                if (selectedSource) {
                  const [dStr, pStr] = selectedSource.slotKey.split('_');
                  onOpenJointModal({
                    classAId: selectedSource.classId,
                    day: dStr as DayOfWeek,
                    period: Number(pStr),
                  });
                } else {
                  onOpenJointModal();
                }
              }}
              className={`px-3 py-2 rounded-lg text-xs font-bold border flex items-center gap-1.5 transition-colors cursor-pointer ${
                darkMode
                  ? 'bg-slate-800 border-slate-700 text-slate-200 hover:bg-slate-700'
                  : 'bg-white border-slate-300 text-slate-800 hover:bg-slate-100'
              }`}
            >
              <GitMerge className="w-3.5 h-3.5 text-indigo-600" />
              <span>Rassembler 2 Classes / 2 Profs</span>
            </button>

            {/* BUTTON 6: INTERCALATED SESSIONS */}
            <button
              type="button"
              onClick={() => setShowIntercalatedPanel((v) => !v)}
              className={`px-3 py-2 rounded-lg text-xs font-bold border flex items-center gap-1.5 transition-colors cursor-pointer ${
                showIntercalatedPanel
                  ? 'bg-amber-600 text-white border-amber-700'
                  : darkMode
                  ? 'bg-slate-800 border-slate-700 text-slate-300'
                  : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-100'
              }`}
            >
              <ArrowLeftRight className="w-3.5 h-3.5 text-amber-600" />
              <span>Séances Partagées ({intercalatedSessions.length})</span>
            </button>
          </div>

          {/* Right: Export Excel + Print PDF + Fullscreen Grid */}
          <div className="flex flex-wrap items-center gap-2">
            {onExportExcelEnsemble && (
              <button
                type="button"
                onClick={onExportExcelEnsemble}
                className="px-3 py-2 text-xs font-bold bg-emerald-700 hover:bg-emerald-800 text-white rounded-lg flex items-center gap-1.5 shadow-2xs cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                <span>Excel</span>
              </button>
            )}

            <button
              type="button"
              onClick={onPrintEnsemble}
              className="px-3 py-2 text-xs font-bold bg-slate-900 hover:bg-slate-800 text-white rounded-lg flex items-center gap-1.5 shadow-2xs cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Imprimer PDF</span>
            </button>

            <button
              type="button"
              onClick={() => {
                const next = !isFullHeightGrid;
                setIsFullHeightGrid(next);
                if (next) {
                  setShowAiGeneratorPanel(false);
                }
              }}
              className={`px-3 py-2 text-xs font-bold rounded-lg border flex items-center gap-1.5 cursor-pointer ${
                isFullHeightGrid
                  ? 'bg-indigo-700 text-white border-indigo-800'
                  : darkMode
                  ? 'bg-slate-800 border-slate-700 text-slate-200'
                  : 'bg-slate-100 border-slate-300 text-slate-800 hover:bg-slate-200'
              }`}
              title="Agrandir la hauteur de la Vue d'Ensemble"
            >
              {isFullHeightGrid ? (
                <Minimize2 className="w-3.5 h-3.5" />
              ) : (
                <Maximize2 className="w-3.5 h-3.5" />
              )}
              <span>{isFullHeightGrid ? 'Hauteur Normale' : 'Plein Écran Grille'}</span>
            </button>
          </div>
        </div>

        {/* Middle Row: 6 Official Departments & 3 Curriculum Sections Filter Bar */}
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-bold text-slate-500 mr-1 flex items-center gap-1">
              <Layers className="w-3.5 h-3.5 text-sky-600" />
              <span>Départements :</span>
            </span>
            {(
              ['ALL', ...OFFICIAL_DEPARTMENT_CATEGORIES] as SchoolCategory[]
            ).map((cat) => {
              const count = classes.filter((c) =>
                classMatchesCategory(c, cat)
              ).length;
              const isSelected = selectedCategory === cat;
              return (
                <button
                  key={cat}
                  onClick={() => onSelectCategory(cat)}
                  className={`px-2.5 py-1 text-xs font-bold rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 ${
                    isSelected
                      ? 'bg-sky-700 text-white shadow-2xs'
                      : darkMode
                      ? 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  <span>{CATEGORY_SHORT_LABELS[cat]}</span>
                  <span
                    className={`text-[10px] font-mono tabular-nums px-1.5 py-0.2 rounded ${
                      isSelected
                        ? 'bg-sky-900/70 text-sky-100'
                        : 'bg-slate-200/90 dark:bg-slate-700 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-bold text-indigo-600 dark:text-indigo-400 mr-1">
              3 Sections :
            </span>
            {CURRICULUM_SECTION_CATEGORIES.map((cat) => {
              const count = classes.filter((c) =>
                classMatchesCategory(c, cat)
              ).length;
              const isSelected = selectedCategory === cat;
              return (
                <button
                  key={cat}
                  onClick={() => onSelectCategory(cat)}
                  className={`px-2.5 py-1 text-xs font-bold rounded-lg border transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 ${
                    isSelected
                      ? 'bg-indigo-700 text-white border-indigo-800 shadow-2xs'
                      : darkMode
                      ? 'bg-slate-800 border-slate-700 text-indigo-300 hover:bg-slate-700'
                      : 'bg-indigo-50/80 border-indigo-200 text-indigo-900 hover:bg-indigo-100'
                  }`}
                >
                  <span>{CATEGORY_SHORT_LABELS[cat]}</span>
                  <span
                    className={`text-[10px] font-mono tabular-nums px-1.5 py-0.2 rounded ${
                      isSelected
                        ? 'bg-indigo-950/60 text-indigo-100'
                        : 'bg-indigo-100 dark:bg-indigo-950 text-indigo-800 dark:text-indigo-200'
                    }`}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Bottom Row: Search, Subject Filter, Conflict-Only Filter & Grid Size Controls */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2.5 border-t border-slate-200/80 dark:border-slate-800 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            {/* Search Teacher or Subject */}
            <div className="relative flex items-center">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5" />
              <input
                type="text"
                value={highlightFilter}
                onChange={(e) => setHighlightFilter(e.target.value)}
                placeholder="Chercher un prof ou une matière..."
                className={`pl-8 pr-7 py-1.5 text-xs font-medium border rounded-lg w-60 ${
                  darkMode
                    ? 'bg-slate-800 border-slate-700 text-white'
                    : 'bg-slate-50 border-slate-300 text-slate-900'
                }`}
              />
              {highlightFilter && (
                <button
                  onClick={() => setHighlightFilter('')}
                  className="absolute right-2 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Filter by Subject */}
            <select
              value={highlightFilter}
              onChange={(e) => setHighlightFilter(e.target.value)}
              aria-label="Filtrer par matière"
              className={`px-2.5 py-1.5 text-xs font-medium border rounded-lg ${
                darkMode
                  ? 'bg-slate-800 border-slate-700 text-slate-200'
                  : 'bg-slate-50 border-slate-300 text-slate-800'
              }`}
            >
              <option value="">-- Filtrer par Matière --</option>
              {allDistinctSubjects.map((sub) => (
                <option key={sub} value={sub}>
                  {sub}
                </option>
              ))}
            </select>

            {/* Filter by Teacher */}
            <select
              value={highlightFilter}
              onChange={(e) => setHighlightFilter(e.target.value)}
              aria-label="Filtrer par enseignant"
              className={`px-2.5 py-1.5 text-xs font-medium border rounded-lg ${
                darkMode
                  ? 'bg-slate-800 border-slate-700 text-slate-200'
                  : 'bg-slate-50 border-slate-300 text-slate-800'
              }`}
            >
              <option value="">-- Filtrer par Enseignant --</option>
              {allTeacherNames.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>

            {/* Toggle: Show Only Classes/Cells with Conflicts */}
            <button
              type="button"
              onClick={() => setOnlyShowConflictCells((v) => !v)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold border flex items-center gap-1.5 transition-colors cursor-pointer ${
                onlyShowConflictCells
                  ? 'bg-rose-600 text-white border-rose-700'
                  : darkMode
                  ? 'bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700'
                  : 'bg-rose-50/70 border-rose-200 text-rose-900 hover:bg-rose-100'
              }`}
            >
              <Filter className="w-3.5 h-3.5" />
              <span>
                {onlyShowConflictCells
                  ? 'Afficher toutes les classes'
                  : `Isoler les conflits (${conflictAnalysis.items.length})`}
              </span>
            </button>
          </div>

          {/* Right: Display Options (Show Teacher + Grid Density Selector) */}
          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex items-center gap-1.5 cursor-pointer select-none font-semibold">
              <input
                type="checkbox"
                checked={showTeacherSubtext}
                onChange={(e) => setShowTeacherSubtext(e.target.checked)}
                className="accent-sky-700 w-3.5 h-3.5"
              />
              <span>Afficher nom du prof</span>
            </label>

            <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-lg border border-slate-200 dark:border-slate-700">
              <span className="text-[11px] font-semibold text-slate-500 px-1.5">
                Taille :
              </span>
              {(
                [
                  ['compact', 'Compact'],
                  ['comfort', 'Clair & Lisible'],
                  ['large', 'Grand XL'],
                ] as const
              ).map(([modeKey, label]) => (
                <button
                  key={modeKey}
                  type="button"
                  onClick={() => setGridDensity(modeKey)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition-colors cursor-pointer ${
                    gridDensity === modeKey
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-2xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* =====================================================================
          2. CENTRE DES CONFLITS & CONTRADICTIONS (TRÈS CLAIR ET BIEN SIGNALÉ)
         ===================================================================== */}
      {showConflictsPanel && (
        <div
          className={`border-2 rounded-xl overflow-hidden shadow-xs transition-all ${
            conflictAnalysis.items.length > 0
              ? criticalConflictsCount > 0
                ? darkMode
                  ? 'bg-rose-950/30 border-rose-700 text-slate-100'
                  : 'bg-rose-50/70 border-rose-400 text-slate-900'
                : darkMode
                ? 'bg-amber-950/30 border-amber-700 text-slate-100'
                : 'bg-amber-50/70 border-amber-400 text-slate-900'
              : darkMode
              ? 'bg-emerald-950/20 border-emerald-800 text-slate-100'
              : 'bg-emerald-50/60 border-emerald-300 text-slate-900'
          }`}
        >
          {/* Header of the Conflict Center */}
          <div
            className={`px-4 py-3 flex flex-wrap items-center justify-between gap-3 border-b ${
              conflictAnalysis.items.length > 0
                ? criticalConflictsCount > 0
                  ? darkMode
                    ? 'bg-rose-950/60 border-rose-800'
                    : 'bg-rose-100/90 border-rose-300'
                  : darkMode
                  ? 'bg-amber-950/60 border-amber-800'
                  : 'bg-amber-100/90 border-amber-300'
                : darkMode
                ? 'bg-emerald-950/40 border-emerald-800'
                : 'bg-emerald-100/80 border-emerald-200'
            }`}
          >
            <div className="flex items-center gap-3">
              <div
                className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 font-bold ${
                  conflictAnalysis.items.length > 0
                    ? criticalConflictsCount > 0
                      ? 'bg-rose-600 text-white'
                      : 'bg-amber-500 text-slate-950'
                    : 'bg-emerald-600 text-white'
                }`}
              >
                {conflictAnalysis.items.length > 0 ? (
                  <AlertTriangle className="w-4 h-4" />
                ) : (
                  <CheckCircle2 className="w-4 h-4" />
                )}
              </div>
              <div>
                <h3 className="text-sm font-extrabold tracking-tight flex flex-wrap items-center gap-2">
                  <span>
                    {conflictAnalysis.items.length > 0
                      ? `Radar des Conflits & Contradictions Détectés (${conflictAnalysis.items.length})`
                      : 'Aucun Conflit ni Contradiction Détecté'}
                  </span>
                  {criticalConflictsCount > 0 && (
                    <span className="text-xs font-mono font-bold text-rose-800 dark:text-rose-200">
                      · {criticalConflictsCount} conflit(s) critique(s)
                    </span>
                  )}
                  {warningContradictionsCount > 0 && (
                    <span className="text-xs font-mono font-bold text-amber-900 dark:text-amber-300">
                      · {warningContradictionsCount} contradiction(s) d'organisation
                    </span>
                  )}
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  {conflictAnalysis.items.length > 0
                    ? 'Chaque conflit est encadré en ROUGE ou ORANGE directement sur la Vue d’Ensemble ci-dessous. Cliquez sur un conflit pour le localiser ou le résoudre automatiquement.'
                    : 'Tous les cours respectent les disponibilités des enseignants, les pauses inter-sections et la séparation des départements.'}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {conflictAnalysis.items.some((i) => i.canAutoResolve) &&
                onAutoResolveConflicts && (
                  <button
                    type="button"
                    onClick={() => onAutoResolveConflicts()}
                    className="px-3.5 py-2 rounded-lg text-xs font-extrabold bg-emerald-600 hover:bg-emerald-700 text-white flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer"
                  >
                    <Wrench className="w-3.5 h-3.5" />
                    <span>
                      Résoudre Automatiquement Tous les Conflits (
                      {conflictAnalysis.items.filter((i) => i.canAutoResolve).length})
                    </span>
                  </button>
                )}

              <button
                type="button"
                onClick={() => setShowConflictsPanel(false)}
                className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-white/60 cursor-pointer"
                title="Masquer ce panneau"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {conflictAnalysis.items.length > 0 && (
            <div className="p-3.5 space-y-3">
              {/* Filter Tabs by Type of Contradiction */}
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    ['ALL', 'Tous', conflictAnalysis.items.length],
                    [
                      'double_booking',
                      'Doublons Enseignant (2 classes en même temps)',
                      conflictAnalysis.items.filter(
                        (i) => i.kind === 'double_booking'
                      ).length,
                    ],
                    [
                      'bell_break_overlap',
                      'Chevauchement Pause / Horaire Inter-Sections',
                      conflictAnalysis.items.filter(
                        (i) => i.kind === 'bell_break_overlap'
                      ).length,
                    ],
                    [
                      'unavailable_slot',
                      'Indisponibilités (✕)',
                      conflictAnalysis.items.filter(
                        (i) => i.kind === 'unavailable_slot'
                      ).length,
                    ],
                    [
                      'multi_dept_half_day',
                      '2 Départements même demi-journée (Matin/PM)',
                      conflictAnalysis.items.filter(
                        (i) => i.kind === 'multi_dept_half_day'
                      ).length,
                    ],
                    [
                      'teacher_overload',
                      'Dépassement Charge Max',
                      conflictAnalysis.items.filter(
                        (i) => i.kind === 'teacher_overload'
                      ).length,
                    ],
                  ] as const
                ).map(([k, label, cnt]) => {
                  if (k !== 'ALL' && cnt === 0) return null;
                  const active = conflictKindFilter === k;
                  return (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setConflictKindFilter(k)}
                      className={`px-2.5 py-1 rounded-lg text-xs font-bold border transition-colors flex items-center gap-1.5 cursor-pointer ${
                        active
                          ? 'bg-slate-900 text-white border-slate-900 dark:bg-white dark:text-slate-900'
                          : 'bg-white/90 dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-white'
                      }`}
                    >
                      <span>{label}</span>
                      <span className="font-mono text-[11px] tabular-nums opacity-80">
                        ({cnt})
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Grid of Clear Conflict Cards */}
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5 max-h-60 overflow-y-auto pr-1">
                {filteredConflicts.map((item) => {
                  const isCrit = item.severity === 'critical';
                  return (
                    <div
                      key={item.id}
                      className={`p-3 rounded-lg border bg-white dark:bg-slate-900 flex flex-col justify-between gap-2 shadow-2xs ${
                        isCrit
                          ? 'border-rose-300 dark:border-rose-800'
                          : 'border-amber-300 dark:border-amber-800'
                      }`}
                    >
                      <div className="space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-extrabold tracking-wide ${
                              isCrit
                                ? 'bg-rose-600 text-white'
                                : 'bg-amber-500 text-slate-950'
                            }`}
                          >
                            ⚠️ {item.badgeLabel}
                          </span>
                          {item.day && item.period && (
                            <span className="font-mono text-xs font-bold text-slate-700 dark:text-slate-300 tabular-nums">
                              {item.day} · P{item.period}
                            </span>
                          )}
                        </div>

                        <div className="text-xs font-extrabold text-slate-900 dark:text-white leading-snug">
                          {item.title}
                        </div>

                        <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                          {item.description}
                        </p>
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                        <button
                          type="button"
                          onClick={() => handleFocusConflictInMatrix(item)}
                          className="px-2.5 py-1 rounded-md text-[11px] font-bold bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 flex items-center gap-1 cursor-pointer"
                        >
                          <Eye className="w-3 h-3 text-sky-600" />
                          <span>Localiser dans la grille</span>
                        </button>

                        {item.canAutoResolve && onAutoResolveConflicts && (
                          <button
                            type="button"
                            onClick={() => onAutoResolveConflicts(item.id)}
                            className="px-2.5 py-1 rounded-md text-[11px] font-bold bg-emerald-600 hover:bg-emerald-700 text-white flex items-center gap-1 cursor-pointer"
                          >
                            <Wrench className="w-3 h-3" />
                            <span>Résoudre auto</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* =====================================================================
          3. TIROIR : STUDIO IA (GÉNÉRER SELON IDÉE / ORDRE)
         ===================================================================== */}
      {showAiGeneratorPanel && (
        <div
          className={`border rounded-xl p-4 space-y-3 shadow-xs ${
            darkMode
              ? 'bg-slate-900 border-slate-800 text-slate-100'
              : 'bg-white border-sky-200 text-slate-900'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Wand2 className="w-4 h-4 text-sky-600" />
              <h3 className="text-sm font-bold">
                Générer ou Modifier avec l'IA selon votre Ordre
              </h3>
              <span className="text-xs text-slate-500">
                · Sans endommager les autres classes ni créer d'intersection horaire
              </span>
            </div>
            <button
              type="button"
              onClick={() => setShowAiGeneratorPanel(false)}
              className="text-slate-400 hover:text-slate-700 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex flex-col lg:flex-row items-stretch gap-2.5">
            <div className="flex-1 relative">
              <textarea
                rows={3}
                value={aiOrderInput}
                onChange={(e) => onChangeAiOrderInput(e.target.value)}
                placeholder="Écrivez votre ordre (ex: scinder Grade 3 Boys en 3A/3B, répartir les matières, organiser les profs sur 2 départements Matin / Après-midi...)"
                className={`w-full pl-3.5 pr-9 py-2 text-xs leading-relaxed border rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600 resize-y ${
                  darkMode
                    ? 'bg-slate-800 border-slate-700 text-white placeholder:text-slate-400'
                    : 'bg-slate-50 border-slate-300 text-slate-900 placeholder:text-slate-400'
                }`}
              />
              {aiOrderInput && (
                <button
                  type="button"
                  onClick={() => onChangeAiOrderInput('')}
                  className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-700 cursor-pointer"
                  title="Effacer l'ordre"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="flex flex-col justify-between gap-1.5 shrink-0">
              <button
                type="button"
                disabled={isGeneratingAiOrder}
                onClick={onGenerateWithAiOrder}
                className="px-4 py-2.5 bg-sky-700 hover:bg-sky-800 disabled:opacity-50 text-white rounded-lg text-xs sm:text-sm font-bold flex items-center justify-center gap-2 shadow-xs transition-colors cursor-pointer"
              >
                <Sparkles className="w-4 h-4" />
                <span>
                  {isGeneratingAiOrder
                    ? 'Application en cours...'
                    : 'Traiter & Appliquer cet Ordre'}
                </span>
              </button>
              <div className="text-[11px] text-slate-500 text-center">
                Respecte les pauses & les classes figées
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-semibold text-slate-500 mr-1">
              Exemples d'ordres :
            </span>
            {PRESET_AI_ORDERS.map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={() => onChangeAiOrderInput(preset.prompt)}
                className={`px-2.5 py-1 rounded-md text-xs font-medium border transition-colors cursor-pointer ${
                  aiOrderInput === preset.prompt
                    ? 'bg-sky-50 border-sky-400 text-sky-900 font-semibold dark:bg-sky-950 dark:border-sky-600 dark:text-sky-200'
                    : darkMode
                    ? 'bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700'
                    : 'bg-slate-100 border-slate-200 text-slate-700 hover:bg-slate-200/80'
                }`}
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Last Generation Report Banner */}
      {lastGenerationReport && (
        <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-300 dark:border-emerald-800 text-emerald-950 dark:text-emerald-100 text-xs space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <span>
                <strong>Ordre appliqué avec succès :</strong>{' '}
                {lastGenerationReport.summary}
              </span>
            </div>
            <div className="flex items-center gap-3 font-mono text-xs tabular-nums shrink-0">
              <span>{lastGenerationReport.frozenClassesCount} classe(s) intacte(s)</span>
              <span>·</span>
              <span className="text-emerald-700 dark:text-emerald-300 font-bold">
                {lastGenerationReport.placedCount} séances placées
              </span>
              <span>·</span>
              <span className="text-indigo-700 dark:text-indigo-300 font-bold">
                {lastGenerationReport.leftAsideCount} mise(s) à côté
              </span>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          4. TIROIR : GARDER LES POSITIONS DE CERTAINES CLASSES (CLASSES FIGÉES)
         ===================================================================== */}
      {showFreezeSelector && (
        <div
          className={`p-4 rounded-xl border space-y-3 ${
            darkMode
              ? 'bg-slate-900 border-slate-700'
              : 'bg-amber-50/70 border-amber-300'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5 text-amber-600" />
                <span>
                  Sélectionnez les classes dont il faut GARDER les positions actuelles :
                </span>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-300">
                Les classes cochées ci-dessous ne seront jamais modifiées lors d'une génération automatique.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => onSetFrozenClassIds([])}
                className="px-2.5 py-1 text-xs font-semibold bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-100 cursor-pointer"
              >
                Tout débloquer (0)
              </button>
              {OFFICIAL_DEPARTMENT_CATEGORIES.map((dept) => (
                <button
                  key={dept}
                  type="button"
                  onClick={() => {
                    const deptIds = classes
                      .filter((c) => classMatchesCategory(c, dept))
                      .map((c) => c.id);
                    onSetFrozenClassIds(
                      Array.from(new Set([...frozenClassIds, ...deptIds]))
                    );
                  }}
                  className="px-2.5 py-1 text-xs font-semibold bg-amber-100 text-amber-950 border border-amber-300 rounded-lg hover:bg-amber-200 cursor-pointer"
                >
                  + Figer {CATEGORY_SHORT_LABELS[dept]}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setShowFreezeSelector(false)}
                className="p-1 text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto p-1">
            {classes.map((cls) => {
              const isFrozen = frozenSet.has(cls.id);
              return (
                <button
                  key={cls.id}
                  type="button"
                  onClick={() => onToggleFreezeClass(cls.id)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-bold border flex items-center gap-1.5 transition-all cursor-pointer ${
                    isFrozen
                      ? 'bg-amber-600 text-white border-amber-700 shadow-2xs'
                      : darkMode
                      ? 'bg-slate-800 border-slate-700 text-slate-300 hover:border-amber-500'
                      : 'bg-white border-slate-300 text-slate-700 hover:border-amber-500'
                  }`}
                >
                  {isFrozen ? (
                    <Lock className="w-3 h-3" />
                  ) : (
                    <Unlock className="w-3 h-3 opacity-40" />
                  )}
                  <span>{cls.name}</span>
                </button>
              );
            })}
          </div>

          <div className="pt-2 border-t border-amber-200/70 dark:border-slate-700">
            <div className="text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
              Optionnel — Garder aussi la position actuelle de certaines matières dans toutes les classes :
            </div>
            <div className="flex flex-wrap gap-1.5">
              {allDistinctSubjects.map((subj) => {
                const isSubjFrozen = frozenSubjects.includes(subj);
                return (
                  <button
                    key={subj}
                    type="button"
                    onClick={() => onToggleFreezeSubject(subj)}
                    className={`px-2.5 py-1 rounded-md text-xs font-medium border flex items-center gap-1 cursor-pointer ${
                      isSubjFrozen
                        ? 'bg-indigo-600 text-white border-indigo-700 font-semibold'
                        : darkMode
                        ? 'bg-slate-800 border-slate-700 text-slate-300'
                        : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {isSubjFrozen && <Lock className="w-3 h-3" />}
                    <span>{subj}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          INTERCALATED SESSIONS PANEL (Collapsible)
         ===================================================================== */}
      {showIntercalatedPanel && (
        <div className="border-2 border-amber-300 bg-amber-50/90 text-slate-900 rounded-xl p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-amber-950 flex items-center gap-2">
              <ArrowLeftRight className="w-4 h-4 text-amber-700" />
              <span>
                Séances Partagées, Groupes Dédoublés & Classes Rassemblées ({intercalatedSessions.length})
              </span>
            </h3>
            <button
              onClick={() => setShowIntercalatedPanel(false)}
              className="text-amber-900 hover:text-slate-950 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2 max-h-48 overflow-y-auto pr-1">
            {intercalatedSessions.map((item) => (
              <div
                key={item.id}
                className="p-2.5 bg-white border border-amber-200 rounded-lg text-xs flex flex-col justify-between gap-1"
              >
                <div className="flex items-center justify-between">
                  <span className="font-bold text-amber-900">
                    {item.kind === 'joint_classes'
                      ? '⊕ Classes Rassemblées'
                      : '⇄ Séance Partagée / 2 Profs'}
                  </span>
                  <span className="font-mono text-xs font-bold text-slate-600 tabular-nums">
                    {item.day} P{item.period}
                  </span>
                </div>
                <p className="text-xs text-slate-700 leading-snug">
                  {item.description}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* =====================================================================
          5. BARRE D'ACTION CONTEXTUELLE (QUAND UNE SÉANCE OU CARTE EST SÉLECTIONNÉE)
         ===================================================================== */}
      {selectedSource && activeSourceClass && (
        <div className="bg-slate-900 text-white rounded-xl p-3.5 shadow-md flex flex-wrap items-center justify-between gap-4 border border-slate-700">
          {/* Left: Selected Subject Card + Any Conflict Alert */}
          <div className="flex items-center gap-3">
            <div
              style={{
                backgroundColor: activeSourceSlot
                  ? getSubjectVisualStyle(activeSourceSlot.subject).bgHex
                  : '#94a3b8',
                color: activeSourceSlot
                  ? getSubjectVisualStyle(activeSourceSlot.subject).textHex
                  : '#0f172a',
              }}
              className="w-20 h-14 rounded-lg border-2 border-white flex flex-col items-center justify-center p-1 text-center shrink-0 shadow-xs"
            >
              <span className="text-xs font-extrabold leading-tight truncate w-full">
                {activeSourceSlot?.subject || 'Libre'}
              </span>
              <span className="text-[10px] font-bold opacity-85 truncate w-full mt-0.5">
                {activeSourceClass.name}
              </span>
            </div>

            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-base font-extrabold text-amber-300 tracking-tight">
                  {activeSourceSlot?.subject || 'Créneau Libre'}
                </span>
                <span className="text-xs font-mono bg-slate-800 px-2.5 py-0.5 rounded-md text-sky-300 tabular-nums">
                  {activeSourceClass.name} ·{' '}
                  {selectedSource.slotKey.replace('_', ' P')} (
                  {getPeriodClockTime(
                    activeSourceClass.section,
                    Number(selectedSource.slotKey.split('_')[1])
                  )}
                  )
                </span>
                {activeSourceConflicts.map((c) => (
                  <span
                    key={c.id}
                    className="px-2 py-0.5 rounded bg-rose-600 text-white text-xs font-extrabold"
                  >
                    ⚠️ {c.title}
                  </span>
                ))}
              </div>
              <div className="text-xs text-slate-300 mt-1 flex flex-wrap items-center gap-3">
                <span>
                  Enseignant :{' '}
                  <strong className="text-white">
                    {activeSourceSlot?.teacher || 'Aucun'}
                  </strong>
                </span>
              </div>
            </div>
          </div>

          {/* Center: Recommended Conflict-Free Switches */}
          <div className="flex-1 min-w-[260px]">
            {hoveredCandidate &&
            hoveredCandidate.targetKey !== selectedSource.slotKey ? (
              <div
                className={`p-2.5 rounded-lg border text-xs ${
                  hoveredCandidate.status === 'optimal'
                    ? 'bg-emerald-950/90 border-emerald-400 text-emerald-100'
                    : hoveredCandidate.status === 'possible_warn'
                    ? 'bg-amber-950/90 border-amber-400 text-amber-100'
                    : 'bg-rose-950/90 border-rose-400 text-rose-100'
                }`}
              >
                <div className="font-bold flex items-center justify-between">
                  <span>
                    Cible : {hoveredCandidate.day} P{hoveredCandidate.period} (
                    {hoveredCandidate.targetSlot?.subject || 'Libre'} —{' '}
                    {hoveredCandidate.targetSlot?.teacher || 'Aucun'})
                  </span>
                  <span className="font-mono tabular-nums">
                    {hoveredCandidate.status === 'blocked'
                      ? 'BLOQUÉ (CONFLIT)'
                      : '✓ 100% COMPATIBLE'}
                  </span>
                </div>
                <div className="text-xs mt-0.5">{hoveredCandidate.reason}</div>
              </div>
            ) : (
              <div className="space-y-1.5">
                <div className="text-xs font-semibold text-emerald-300 flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>
                    Cliquez sur une case encadrée en VERT (✓) sur la ligne{' '}
                    {activeSourceClass.name} pour déplacer/permuter sans conflit :
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {topRecommendedSwitches.map((rec) => (
                    <button
                      key={rec.targetKey}
                      onClick={() => {
                        onSwitchSlots(
                          activeSourceClass.id,
                          selectedSource.slotKey,
                          rec.targetKey
                        );
                        setSelectedSource(null);
                      }}
                      className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-500 text-white rounded-md text-xs font-bold flex items-center gap-1 shadow-2xs transition-colors cursor-pointer"
                    >
                      <ArrowLeftRight className="w-3 h-3" />
                      <span>
                        {rec.day} P{rec.period} (
                        {rec.targetSlot?.subject || 'Créneau Libre'})
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Right: "Mettre en liste d'attente" + Edit + Cancel Actions */}
          <div className="flex items-center gap-2 shrink-0">
            {activeSourceSlot && (
              <button
                type="button"
                onClick={() => {
                  onMoveSlotToSideTray(
                    activeSourceClass.id,
                    selectedSource.slotKey
                  );
                  setShowSideTray(true);
                  setSelectedSource(null);
                }}
                className="px-3 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 shadow-2xs cursor-pointer"
                title="Retirer cette séance de la grille et la placer en bas dans la liste d'attente"
              >
                <ArrowDownToLine className="w-3.5 h-3.5" />
                <span>Liste d'attente</span>
              </button>
            )}

            <button
              onClick={() => {
                const [dStr, pStr] = selectedSource.slotKey.split('_');
                onEditCell(
                  activeSourceClass.id,
                  dStr as DayOfWeek,
                  Number(pStr),
                  activeSourceSlot
                );
              }}
              className="px-3 py-2 bg-white text-slate-900 hover:bg-slate-100 rounded-lg text-xs font-bold cursor-pointer"
            >
              Modifier séance
            </button>
            <button
              onClick={() => setSelectedSource(null)}
              className="px-3 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg text-xs font-semibold cursor-pointer"
            >
              Fermer
            </button>
          </div>
        </div>
      )}

      {/* =====================================================================
          6. ESPACE PRINCIPAL PLEINE LARGEUR : VUE D'ENSEMBLE ULTRA-CLAIRE (100% PAGE)
             + INSPECTEUR EN DIRECT & LISTE D'ATTENTE EN BAS DU TABLEAU
         ===================================================================== */}
      <div className="space-y-2.5 w-full">
        {/* FULL-WIDTH MASTER ENSEMBLE TABLE */}
        <div
          className={`w-full border rounded-xl overflow-hidden shadow-xs ${
            darkMode
              ? 'bg-slate-900 border-slate-700'
              : 'bg-white border-slate-300'
          }`}
        >
          {/* Active Drag or Manual Placement Banner */}
          {effectiveSideCard && (
            <div className="bg-emerald-800 text-white px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-xs border-b border-emerald-700">
              <div className="flex items-center gap-2">
                <span className="px-2 py-0.5 rounded bg-emerald-400 text-slate-950 font-extrabold uppercase text-[10px]">
                  {draggedItem?.type === 'side_card'
                    ? 'Glisser-Déposer Actif'
                    : 'Placement Manuel Actif'}
                </span>
                <span>
                  Déposez ou cliquez sur une case{' '}
                  <strong>verte (✓ LIBRE)</strong> de la ligne{' '}
                  <strong className="underline text-amber-300">
                    {effectiveSideCard.className}
                  </strong>{' '}
                  pour placer{' '}
                  <strong>
                    {effectiveSideCard.subject} ({effectiveSideCard.teacher})
                  </strong>
                  , ou <strong>ambre (⇄)</strong> pour permuter. Les cases{' '}
                  <strong className="text-rose-200">rouges (✕)</strong> sont en
                  conflit (confirmation obligatoire).
                </span>
              </div>
              {selectedSideCard && (
                <button
                  type="button"
                  onClick={() => setSelectedSideCardId(null)}
                  className="px-2.5 py-1 rounded bg-emerald-950 hover:bg-slate-900 text-emerald-100 text-xs font-bold cursor-pointer"
                >
                  Annuler sélection
                </button>
              )}
            </div>
          )}

          {draggedItem?.type === 'grid_cell' && activeSourceClass && activeSourceSlot && (
            <div className="bg-sky-900 text-white px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-xs border-b border-sky-700">
              <div className="flex items-center gap-2">
                <span className="px-2 py-0.5 rounded bg-sky-400 text-slate-950 font-extrabold uppercase text-[10px]">
                  Glisser-Déposer en cours
                </span>
                <span>
                  <strong>
                    {activeSourceSlot.subject} ({activeSourceSlot.teacher})
                  </strong>{' '}
                  — Ligne <strong className="text-amber-300">{activeSourceClass.name}</strong> :
                  lâchez sur une case <strong>verte (✓)</strong> sans conflit, sur une case{' '}
                  <strong className="text-rose-200">rouge (✕)</strong> pour forcer après confirmation,
                  ou en bas dans la <strong>Liste d'attente</strong>.
                </span>
              </div>
            </div>
          )}

          {/* Legend strip right above table */}
          <div
            className={`px-3.5 py-2 border-b flex flex-wrap items-center justify-between gap-3 text-xs ${
              darkMode
                ? 'bg-slate-900 border-slate-800 text-slate-300'
                : 'bg-slate-100/90 border-slate-300 text-slate-700'
            }`}
          >
            <div className="flex flex-wrap items-center gap-3.5">
              <span className="font-extrabold text-slate-900 dark:text-white">
                Vue d'Ensemble Pleine Largeur ({filteredClasses.length} classes)
              </span>
              <span className="text-slate-400">·</span>
              <span className="inline-flex items-center gap-1.5 font-bold text-emerald-700 dark:text-emerald-400">
                <span className="w-3 h-3 rounded-xs bg-emerald-600 inline-block" />
                Vert = Sans conflit (✓)
              </span>
              <span className="inline-flex items-center gap-1.5 font-bold text-amber-700 dark:text-amber-400">
                <span className="w-3 h-3 rounded-xs bg-amber-500 inline-block" />
                Orange = Échange / Avertissement
              </span>
              <span className="inline-flex items-center gap-1.5 font-bold text-rose-700 dark:text-rose-400">
                <span className="w-3 h-3 rounded-xs bg-rose-600 inline-block" />
                Rouge = Conflit (bloqué sauf confirmation)
              </span>
            </div>

            <div className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
              Glisser-déposer manuel vers une période ou la liste d'attente en bas · Double-clic = Éditer
            </div>
          </div>

          <div
            className={`overflow-x-auto overflow-y-auto ${
              isFullHeightGrid
                ? 'max-h-[78vh]'
                : showSideTray
                ? 'max-h-[calc(100vh-310px)] min-h-[420px]'
                : 'max-h-[75vh]'
            }`}
          >
            <table
              className={`w-full border-collapse table-fixed ${minTableWidthClass} select-none`}
            >
              <thead className="sticky top-0 z-20 shadow-2xs">
                {/* Day Header Row */}
                <tr
                  className={
                    darkMode
                      ? 'bg-slate-900 text-slate-100 h-7'
                      : 'bg-slate-200/95 text-slate-900 h-7'
                  }
                >
                  <th
                    rowSpan={2}
                    className={`w-[152px] sticky left-0 z-30 border-b-2 border-r-2 px-2.5 text-left text-xs font-extrabold tracking-tight ${
                      darkMode
                        ? 'bg-slate-900 border-slate-600 text-white'
                        : 'bg-slate-200 border-slate-400 text-slate-950'
                    }`}
                  >
                    <div>Classe ({filteredClasses.length})</div>
                    <div className="text-[10px] font-medium text-slate-600 dark:text-slate-400 mt-0.5">
                      Dépt · Section
                    </div>
                  </th>
                  {DAYS_OF_WEEK.map((day, dIdx) => (
                    <th
                      key={day}
                      colSpan={8}
                      className={`border-b border-r-2 text-center text-xs font-extrabold tracking-wide ${
                        darkMode
                          ? dIdx % 2 === 0
                            ? 'bg-slate-900 border-slate-600 text-sky-300'
                            : 'bg-slate-800 border-slate-600 text-indigo-300'
                          : dIdx % 2 === 0
                          ? 'bg-slate-200/95 border-slate-500 text-slate-950'
                          : 'bg-slate-300/75 border-slate-500 text-slate-950'
                      }`}
                    >
                      {day}
                    </th>
                  ))}
                </tr>

                {/* Period Numbers Row (1..8) */}
                <tr
                  className={
                    darkMode
                      ? 'bg-slate-800 text-slate-200 h-6'
                      : 'bg-slate-100 text-slate-800 h-6'
                  }
                >
                  {DAYS_OF_WEEK.map((day) =>
                    [1, 2, 3, 4, 5, 6, 7, 8].map((p) => (
                      <th
                        key={`${day}_p_${p}`}
                        className={`border-b-2 border-r text-center text-[10px] font-extrabold font-mono tabular-nums ${
                          darkMode
                            ? 'border-slate-600'
                            : 'border-slate-400'
                        } ${
                          p === 8
                            ? darkMode
                              ? 'border-r-2 border-r-slate-500'
                              : 'border-r-2 border-r-slate-500'
                            : p === 4
                            ? darkMode
                              ? 'border-r-2 border-r-sky-800'
                              : 'border-r-2 border-r-slate-400/80'
                            : ''
                        }`}
                        title={
                          p <= 4
                            ? `Matin — Période ${p}`
                            : `Après-midi — Période ${p}`
                        }
                      >
                        {p}
                      </th>
                    ))
                  )}
                </tr>
              </thead>

              <tbody>
                {filteredClasses.map((cls) => {
                  const isRowActive = effectiveGridSource?.classId === cls.id;
                  const isSideCardTargetRow =
                    effectiveSideCard?.classId === cls.id;
                  const isAnotherRowDimmedDuringDrag =
                    Boolean(draggedItem) &&
                    draggedItem?.classId !== cls.id;
                  const isClassFrozen = frozenSet.has(cls.id);
                  const lockedSet = new Set(lockedSlotsByClass[cls.id] || []);
                  const maxP = getMaxPeriodsForSection(cls.section);
                  const officialDept = getClassOfficialDepartment(cls);
                  const currSec = getClassCurriculumSection(cls);
                  const catShort = `${CATEGORY_SHORT_LABELS[officialDept]} · ${getCurriculumShortLabel(currSec)}`;
                  const unplacedForThisClass = unplacedLessons.filter(
                    (u) => u.classId === cls.id
                  ).length;
                  const classConflictsCount =
                    conflictAnalysis.classConflictCountMap.get(cls.id) || 0;

                  return (
                    <tr
                      key={cls.id}
                      className={`${rowHeightClass} transition-opacity ${
                        isSideCardTargetRow
                          ? 'ring-2 ring-emerald-500 z-10 relative'
                          : isRowActive
                          ? 'ring-2 ring-sky-500 z-10 relative'
                          : isAnotherRowDimmedDuringDrag
                          ? 'opacity-45'
                          : ''
                      }`}
                    >
                      {/* Sticky Left Column: Class Name + Conflict Badge + Waiting Badge + Rename + Freeze */}
                      <td
                        className={`sticky left-0 z-10 border-b border-r-2 px-2 py-0.5 text-left align-middle ${
                          isSideCardTargetRow
                            ? 'bg-emerald-950 text-white border-emerald-700'
                            : isRowActive
                            ? 'bg-sky-950 text-white border-sky-700'
                            : isClassFrozen
                            ? darkMode
                              ? 'bg-amber-950/60 text-amber-100 border-slate-600'
                              : 'bg-amber-50 text-slate-950 border-slate-400'
                            : darkMode
                            ? 'bg-slate-900 text-slate-100 border-slate-600'
                            : 'bg-slate-100/90 text-slate-950 border-slate-400'
                        }`}
                      >
                        {editingClassMetaId === cls.id ? (
                          <div className="p-1.5 bg-white text-slate-900 rounded-lg border border-indigo-500 space-y-1 shadow-md">
                            <input
                              type="text"
                              value={editClassNameVal}
                              onChange={(e) =>
                                setEditClassNameVal(e.target.value)
                              }
                              placeholder="Nom classe"
                              className="w-full px-1.5 py-0.5 text-xs font-bold border border-slate-300 rounded"
                            />
                            <select
                              value={editClassCatVal}
                              onChange={(e) =>
                                setEditClassCatVal(
                                  e.target.value as Exclude<
                                    SchoolCategory,
                                    'ALL'
                                  >
                                )
                              }
                              className="w-full px-1 py-0.5 text-[10px] font-semibold border border-slate-300 rounded bg-white"
                            >
                              {OFFICIAL_DEPARTMENT_CATEGORIES.map((d) => (
                                <option key={d} value={d}>
                                  {CATEGORY_SHORT_LABELS[d]}
                                </option>
                              ))}
                            </select>
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => {
                                  if (onRenameOrModifyClass) {
                                    onRenameOrModifyClass({
                                      classId: cls.id,
                                      newName:
                                        editClassNameVal.trim() || cls.name,
                                      newCategory: editClassCatVal,
                                      newRoom:
                                        editClassRoomVal.trim() || cls.room,
                                    });
                                  }
                                  setEditingClassMetaId(null);
                                }}
                                className="flex-1 px-1.5 py-0.5 rounded bg-emerald-600 text-white text-[10px] font-bold cursor-pointer"
                              >
                                OK
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingClassMetaId(null)}
                                className="px-1.5 py-0.5 rounded bg-slate-200 text-slate-700 text-[10px] font-bold cursor-pointer"
                              >
                                ✕
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="flex items-center justify-between gap-1">
                            <div className="min-w-0 flex-1">
                              <div className="text-[11.5px] font-extrabold leading-tight truncate flex items-center gap-1">
                                <span className="truncate">{cls.name}</span>
                                {classConflictsCount > 0 && (
                                  <span
                                    title={`${classConflictsCount} conflit(s) dans ${cls.name}`}
                                    className="px-1 py-0.2 rounded bg-rose-600 text-white text-[9px] font-mono font-extrabold shrink-0"
                                  >
                                    ⚠{classConflictsCount}
                                  </span>
                                )}
                                {unplacedForThisClass > 0 && (
                                  <span
                                    title={`${unplacedForThisClass} matière(s) en liste d'attente pour ${cls.name}`}
                                    className="px-1 rounded bg-indigo-600 text-white text-[9px] font-mono shrink-0"
                                  >
                                    +{unplacedForThisClass}
                                  </span>
                                )}
                              </div>
                              <div
                                className={`text-[9.5px] leading-tight mt-0.5 truncate ${
                                  isRowActive || isSideCardTargetRow
                                    ? 'text-sky-200'
                                    : isClassFrozen
                                    ? 'text-amber-700 dark:text-amber-300 font-semibold'
                                    : 'text-slate-600 dark:text-slate-400'
                                }`}
                              >
                                {isClassFrozen
                                  ? '🔒 Positions gardées'
                                  : catShort}
                              </div>
                            </div>

                            <div className="flex items-center gap-0.5 shrink-0">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setEditingClassMetaId(cls.id);
                                  setEditClassNameVal(cls.name);
                                  setEditClassCatVal(officialDept);
                                  setEditClassRoomVal(cls.room);
                                }}
                                title={`Renommer ou modifier le département de ${cls.name}`}
                                className="p-0.5 rounded text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-800 hover:text-indigo-600 transition-colors cursor-pointer"
                              >
                                <Edit3 className="w-3 h-3" />
                              </button>

                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onToggleFreezeClass(cls.id);
                                }}
                                title={
                                  isClassFrozen
                                    ? `Positions gardées pour ${cls.name} (cliquer pour débloquer)`
                                    : `Garder les positions des matières pour ${cls.name}`
                                }
                                className={`p-0.5 rounded transition-colors shrink-0 cursor-pointer ${
                                  isClassFrozen
                                    ? 'bg-amber-600 text-white hover:bg-amber-700'
                                    : 'text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-800 hover:text-slate-700'
                                }`}
                              >
                                {isClassFrozen ? (
                                  <Lock className="w-3 h-3" />
                                ) : (
                                  <Unlock className="w-3 h-3" />
                                )}
                              </button>
                            </div>
                          </div>
                        )}
                      </td>

                      {/* 40 Period Cells (5 Days × 8 Periods) */}
                      {DAYS_OF_WEEK.map((day) =>
                        [1, 2, 3, 4, 5, 6, 7, 8].map((period) => {
                          const slotKey = `${day}_${period}`;
                          const slot = cls.slots[slotKey];
                          const isOutOfHours = period > maxP;
                          const isSourceCell =
                            isRowActive &&
                            effectiveGridSource?.slotKey === slotKey;
                          const compat = isRowActive
                            ? rowCompatibilityMap?.[slotKey]
                            : undefined;
                          const sideCompat = isSideCardTargetRow
                            ? sideCardCompatibilityBySlot?.[slotKey]
                            : undefined;
                          const isLocked =
                            lockedSet.has(slotKey) ||
                            isClassFrozen ||
                            Boolean(
                              slot && frozenSubjects.includes(slot.subject)
                            );
                          const isDragOverThisCell =
                            dragOverTarget?.classId === cls.id &&
                            dragOverTarget?.slotKey === slotKey;

                          // Check if this exact cell has any existing conflict or contradiction
                          const cellConflicts =
                            conflictAnalysis.cellConflictMap.get(
                              `${cls.id}__${slotKey}`
                            ) || [];
                          const primaryConflict = cellConflicts[0];
                          const hasCriticalConflict = cellConflicts.some(
                            (c) => c.severity === 'critical'
                          );
                          const hasWarningConflict =
                            !hasCriticalConflict && cellConflicts.length > 0;

                          const intercalInfo = intercalatedCellMap.get(
                            `${cls.name}__${slotKey}`
                          );
                          const hasSplitOrCoTeach = Boolean(
                            slot &&
                              ((slot.subSubject && slot.subTeacher) ||
                                slot.teacher.includes('/') ||
                                slot.teacher.includes('&') ||
                                slot.isIntercalated)
                          );
                          const hasJointClass = Boolean(
                            slot?.jointWithClasses &&
                              slot.jointWithClasses.length > 0
                          );
                          const isAnyIntercalated =
                            hasSplitOrCoTeach ||
                            hasJointClass ||
                            Boolean(intercalInfo);

                          let isDimmed = false;
                          if (highlightFilter.trim()) {
                            const q = highlightFilter.toLowerCase();
                            const match =
                              slot &&
                              (slot.subject.toLowerCase().includes(q) ||
                                slot.teacher.toLowerCase().includes(q) ||
                                slot.subSubject?.toLowerCase().includes(q) ||
                                slot.subTeacher?.toLowerCase().includes(q));
                            if (!match) isDimmed = true;
                          }
                          if (highlightIntercalatedOnly && !isAnyIntercalated) {
                            isDimmed = true;
                          }

                          const visual = slot
                            ? getSubjectVisualStyle(slot.subject)
                            : {
                                bgHex: isOutOfHours
                                  ? darkMode
                                    ? '#1e293b'
                                    : '#d8dee6'
                                  : darkMode
                                  ? '#0f172a'
                                  : '#ffffff',
                                textHex: darkMode ? '#64748b' : '#64748b',
                                borderHex: '#cbd5e1',
                              };

                          // Live highlight overlay for Drag-and-Drop, Row Switch, Side Card Placement, OR Conflict Signaling
                          let cellRingClass = '';
                          if (isDragOverThisCell) {
                            const targetBlocked =
                              (isSideCardTargetRow &&
                                sideCompat?.status === 'blocked') ||
                              (isRowActive && compat?.status === 'blocked');
                            cellRingClass = targetBlocked
                              ? 'ring-3 ring-inset ring-rose-600 brightness-95 z-20'
                              : 'ring-3 ring-inset ring-emerald-500 scale-[1.03] z-20 shadow-md';
                          } else if (isSideCardTargetRow && sideCompat) {
                            if (sideCompat.status === 'free_logical') {
                              cellRingClass =
                                'ring-2 ring-inset ring-emerald-600 bg-emerald-100! cursor-pointer hover:brightness-95';
                            } else if (sideCompat.status === 'swap_logical') {
                              cellRingClass =
                                'ring-2 ring-inset ring-amber-500 cursor-pointer hover:brightness-105';
                            } else {
                              cellRingClass =
                                'ring-2 ring-inset ring-rose-500/70 opacity-40';
                            }
                          } else if (isRowActive && !isSourceCell && compat) {
                            if (compat.status === 'optimal') {
                              cellRingClass =
                                'ring-2 ring-inset ring-emerald-600 cursor-pointer hover:brightness-105';
                            } else if (compat.status === 'possible_warn') {
                              cellRingClass =
                                'ring-2 ring-inset ring-amber-500 cursor-pointer';
                            } else {
                              cellRingClass =
                                'ring-2 ring-inset ring-rose-500/70 opacity-40';
                            }
                          } else if (hasCriticalConflict) {
                            cellRingClass =
                              'ring-3 ring-inset ring-rose-600 z-10';
                          } else if (hasWarningConflict) {
                            cellRingClass =
                              'ring-2 ring-inset ring-amber-500 z-10';
                          }

                          return (
                            <td
                              key={slotKey}
                              draggable={Boolean(slot)}
                              onDragStart={(e) => {
                                if (!slot) return;
                                e.dataTransfer.effectAllowed = 'move';
                                e.dataTransfer.setData(
                                  'text/plain',
                                  `${cls.id}::${slotKey}`
                                );
                                setSelectedSideCardId(null);
                                setDraggedItem({
                                  type: 'grid_cell',
                                  classId: cls.id,
                                  slotKey,
                                });
                                setInspectedLesson({
                                  subject: slot.subject,
                                  subSubject: slot.subSubject,
                                  teacher: slot.teacher,
                                  subTeacher: slot.subTeacher,
                                  assistantTeacher: slot.assistantTeacher,
                                  className: cls.name,
                                  departmentLabel: catShort,
                                  day,
                                  period,
                                  clockTime: getPeriodClockTime(
                                    cls.section,
                                    period
                                  ),
                                  room: slot.room || cls.room,
                                  source: 'grid',
                                  conflictTitles: cellConflicts.map(
                                    (c) => `${c.title} : ${c.description}`
                                  ),
                                });
                              }}
                              onDragEnd={() => {
                                setDraggedItem(null);
                                setDragOverTarget(null);
                                setIsDraggingOverWaitingDock(false);
                              }}
                              onDragOver={(e) => {
                                if (!draggedItem) return;
                                if (draggedItem.classId !== cls.id) return;
                                e.preventDefault();
                                e.dataTransfer.dropEffect = 'move';
                                if (
                                  dragOverTarget?.classId !== cls.id ||
                                  dragOverTarget?.slotKey !== slotKey
                                ) {
                                  setDragOverTarget({
                                    classId: cls.id,
                                    slotKey,
                                  });
                                }
                              }}
                              onDragLeave={() => {
                                if (
                                  dragOverTarget?.classId === cls.id &&
                                  dragOverTarget?.slotKey === slotKey
                                ) {
                                  setDragOverTarget(null);
                                }
                              }}
                              onDrop={(e) => {
                                e.preventDefault();
                                setDragOverTarget(null);
                                setIsDraggingOverWaitingDock(false);
                                if (!draggedItem) return;

                                if (
                                  draggedItem.type === 'side_card' &&
                                  draggedItem.classId === cls.id
                                ) {
                                  const card = unplacedLessons.find(
                                    (u) => u.id === draggedItem.cardId
                                  );
                                  setDraggedItem(null);
                                  if (card) {
                                    attemptPlaceSideCard(card, cls, slotKey);
                                  }
                                } else if (
                                  draggedItem.type === 'grid_cell' &&
                                  draggedItem.classId === cls.id &&
                                  draggedItem.slotKey !== slotKey
                                ) {
                                  const fromKey = draggedItem.slotKey;
                                  setDraggedItem(null);
                                  attemptGridSwitch(cls, fromKey, slotKey);
                                } else {
                                  setDraggedItem(null);
                                }
                              }}
                              onClick={() => handleCellClick(cls, day, period)}
                              onDoubleClick={() =>
                                onEditCell(cls.id, day, period, slot)
                              }
                              onMouseEnter={() => {
                                if (isRowActive && compat) {
                                  setHoveredCandidate(compat);
                                }
                                if (slot || (isRowActive && compat) || (isSideCardTargetRow && sideCompat)) {
                                  const statusHint: InspectedLessonInfo['statusHint'] =
                                    isSideCardTargetRow && sideCompat
                                      ? {
                                          tone:
                                            sideCompat.status === 'free_logical'
                                              ? 'ok'
                                              : sideCompat.status === 'swap_logical'
                                              ? 'warn'
                                              : 'error',
                                          text: sideCompat.reason,
                                        }
                                      : isRowActive && !isSourceCell && compat
                                      ? {
                                          tone:
                                            compat.status === 'optimal'
                                              ? 'ok'
                                              : compat.status === 'possible_warn'
                                              ? 'warn'
                                              : 'error',
                                          text: compat.reason,
                                        }
                                      : undefined;

                                  setInspectedLesson({
                                    subject: slot
                                      ? slot.subject
                                      : isOutOfHours
                                      ? 'Hors horaire (×)'
                                      : 'Créneau libre',
                                    subSubject: slot?.subSubject,
                                    teacher: slot ? slot.teacher : 'Aucun enseignant',
                                    subTeacher: slot?.subTeacher,
                                    assistantTeacher: slot?.assistantTeacher,
                                    className: cls.name,
                                    departmentLabel: catShort,
                                    day,
                                    period,
                                    clockTime: getPeriodClockTime(
                                      cls.section,
                                      period
                                    ),
                                    room: slot?.room || cls.room,
                                    source: 'grid',
                                    conflictTitles: cellConflicts.map(
                                      (c) => `${c.title} : ${c.description}`
                                    ),
                                    statusHint,
                                  });
                                }
                              }}
                              onMouseLeave={() => {
                                if (hoveredCandidate?.targetKey === slotKey) {
                                  setHoveredCandidate(null);
                                }
                              }}
                              style={{
                                backgroundColor: visual.bgHex,
                                color: visual.textHex,
                              }}
                              title={
                                cellConflicts.length > 0
                                  ? `⚠️ CONFLIT DÉTECTÉ :\n${cellConflicts
                                      .map((c) => `• ${c.title}: ${c.description}`)
                                      .join('\n')}\n(Glissez cette matière sur une case verte ou vers la liste d'attente en bas)`
                                  : isSideCardTargetRow && sideCompat
                                  ? `[Placement ${effectiveSideCard?.subject}] ${sideCompat.reason}`
                                  : compat && isRowActive && !isSourceCell
                                  ? `[${
                                      compat.status === 'blocked'
                                        ? 'CONFLIT'
                                        : 'COMPATIBLE'
                                    }] ${compat.reason}`
                                  : slot
                                  ? `${cls.name} · ${day} P${period} (${getPeriodClockTime(
                                      cls.section,
                                      period
                                    )})\nMatière : ${slot.subject}\nEnseignant : ${
                                      slot.teacher
                                    }\n(Glisser pour déplacer ou mettre en liste d'attente)`
                                  : isOutOfHours
                                  ? `${cls.name} · ${day} P${period} — Hors horaire (max P${maxP})`
                                  : `${cls.name} · ${day} P${period} — Créneau libre`
                              }
                              className={`border-b border-r px-0.5 py-0.5 text-center align-middle relative transition-all ${
                                slot
                                  ? 'cursor-grab active:cursor-grabbing'
                                  : 'cursor-pointer'
                              } ${
                                darkMode
                                  ? 'border-slate-700'
                                  : 'border-slate-400/80'
                              } ${
                                period === 8
                                  ? darkMode
                                    ? 'border-r-2 border-r-slate-500'
                                    : 'border-r-2 border-r-slate-600'
                                  : period === 4
                                  ? darkMode
                                    ? 'border-r-2 border-r-slate-700'
                                    : 'border-r-2 border-r-slate-400'
                                  : ''
                              } ${
                                isSourceCell
                                  ? 'ring-3 ring-inset ring-slate-950 scale-[1.03] z-20 shadow-md'
                                  : cellRingClass
                              } ${isDimmed ? 'opacity-20' : ''}`}
                            >
                              {/* Top Alert Banner when Cell has a Conflict */}
                              {primaryConflict && (
                                <div
                                  className={`w-full text-[8px] font-extrabold leading-none py-0.5 px-0.5 rounded-t truncate mb-0.5 ${
                                    hasCriticalConflict
                                      ? 'bg-rose-600 text-white'
                                      : 'bg-amber-500 text-slate-950'
                                  }`}
                                >
                                  ⚠ {primaryConflict.badgeLabel}
                                </div>
                              )}

                              {isLocked && !primaryConflict && (
                                <Lock className="w-2.5 h-2.5 absolute top-0.5 right-0.5 opacity-60" />
                              )}

                              {!isLocked && !primaryConflict && isAnyIntercalated && (
                                <span
                                  className={`absolute top-0 right-0 px-0.5 text-[8px] font-extrabold leading-none rounded-bl ${
                                    hasJointClass
                                      ? 'bg-indigo-800 text-white'
                                      : 'bg-slate-800/85 text-amber-200'
                                  }`}
                                >
                                  {hasJointClass ? '⊕' : '⇄'}
                                </span>
                              )}

                              {/* Badge when placing/dragging a Waiting List Card */}
                              {isSideCardTargetRow && sideCompat && (
                                <span
                                  className={`absolute bottom-0 right-0 px-1 text-[8.5px] font-mono font-extrabold leading-none rounded-tl ${
                                    sideCompat.status === 'free_logical'
                                      ? 'bg-emerald-700 text-white'
                                      : sideCompat.status === 'swap_logical'
                                      ? 'bg-amber-600 text-white'
                                      : 'bg-rose-700 text-white'
                                  }`}
                                >
                                  {sideCompat.status === 'free_logical'
                                    ? '✓'
                                    : sideCompat.status === 'swap_logical'
                                    ? '⇄'
                                    : '✕'}
                                </span>
                              )}

                              {/* Switch/Drag compatibility badge when row is active */}
                              {!isSideCardTargetRow &&
                                isRowActive &&
                                !isSourceCell &&
                                compat && (
                                  <span
                                    className={`absolute bottom-0 right-0 px-1 text-[8.5px] font-mono font-extrabold leading-none rounded-tl ${
                                      compat.status === 'optimal'
                                        ? 'bg-emerald-700 text-white'
                                        : compat.status === 'possible_warn'
                                        ? 'bg-amber-600 text-white'
                                        : 'bg-rose-700 text-white'
                                    }`}
                                  >
                                    {compat.status === 'optimal'
                                      ? '✓'
                                      : compat.status === 'possible_warn'
                                      ? '!'
                                      : '✕'}
                                  </span>
                                )}

                              {slot ? (
                                <div className="flex flex-col justify-center items-center h-full overflow-hidden leading-tight px-0.5">
                                  <div
                                    className={`${
                                      gridDensity === 'large'
                                        ? 'text-[11.5px]'
                                        : gridDensity === 'comfort'
                                        ? 'text-[10.5px]'
                                        : 'text-[9.5px]'
                                    } font-extrabold tracking-tight leading-[1.1] line-clamp-2 w-full`}
                                  >
                                    {slot.subject}
                                  </div>
                                  {slot.subSubject && (
                                    <div className="text-[8.5px] font-bold truncate w-full border-t border-current/25 mt-0.5 pt-0.5">
                                      {slot.subSubject}
                                    </div>
                                  )}
                                  {showTeacherSubtext && !slot.subSubject && (
                                    <div
                                      className={`${
                                        gridDensity === 'large'
                                          ? 'text-[10px]'
                                          : 'text-[8.5px]'
                                      } font-semibold opacity-90 truncate w-full mt-0.5`}
                                    >
                                      {slot.teacher}
                                      {slot.assistantTeacher
                                        ? ` +${slot.assistantTeacher}`
                                        : ''}
                                    </div>
                                  )}
                                </div>
                              ) : isOutOfHours ? (
                                <div className="text-xs font-bold text-slate-500/80 dark:text-slate-500 select-none">
                                  ×
                                </div>
                              ) : isSideCardTargetRow &&
                                sideCompat?.status === 'free_logical' ? (
                                <div className="text-[9.5px] font-extrabold text-emerald-800">
                                  + Placer
                                </div>
                              ) : (
                                <div className="text-[10px] text-slate-300 dark:text-slate-700">
                                  —
                                </div>
                              )}
                            </td>
                          );
                        })
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* =====================================================================
            7. BARRE INFÉRIEURE STYLE aSc TIMETABLES :
               INSPECTEUR EN DIRECT (GAUCHE) + LISTE D'ATTENTE GLISSER-DÉPOSER (DROITE)
           ===================================================================== */}
        {(showSideTray || draggedItem?.type === 'grid_cell') && (
          <section
            onDragOver={(e) => {
              if (draggedItem?.type === 'grid_cell') {
                e.preventDefault();
                e.dataTransfer.dropEffect = 'move';
                setIsDraggingOverWaitingDock(true);
              }
            }}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                setIsDraggingOverWaitingDock(false);
              }
            }}
            onDrop={(e) => {
              e.preventDefault();
              setIsDraggingOverWaitingDock(false);
              setDragOverTarget(null);
              if (draggedItem && draggedItem.type === 'grid_cell') {
                onMoveSlotToSideTray(draggedItem.classId, draggedItem.slotKey);
                setShowSideTray(true);
                setDraggedItem(null);
                setSelectedSource(null);
              }
            }}
            className={`w-full border-2 rounded-xl overflow-hidden shadow-sm transition-all flex flex-col lg:flex-row ${
              isDraggingOverWaitingDock
                ? 'border-indigo-500 ring-4 ring-indigo-500/25 bg-indigo-50 dark:bg-indigo-950/60'
                : draggedItem?.type === 'grid_cell'
                ? 'border-indigo-400 border-dashed bg-indigo-50/40 dark:bg-slate-900'
                : darkMode
                ? 'bg-slate-900 border-slate-700 text-slate-100'
                : 'bg-slate-100 border-slate-300 text-slate-900'
            }`}
          >
            {/* LEFT: LIVE LESSON INSPECTOR (aSc Bottom-Left Info Panel) */}
            <div className="w-full lg:w-[300px] xl:w-[340px] shrink-0 bg-slate-900 text-slate-100 p-3 flex flex-col justify-between border-b lg:border-b-0 lg:border-r border-slate-700">
              {inspectedLesson ? (
                <div className="space-y-1.5">
                  <div className="flex items-start gap-2.5">
                    <div
                      style={{
                        backgroundColor: getSubjectVisualStyle(
                          inspectedLesson.subject
                        ).bgHex,
                        color: getSubjectVisualStyle(inspectedLesson.subject)
                          .textHex,
                      }}
                      className="w-11 h-11 rounded-md border border-white/20 flex items-center justify-center text-[10px] font-extrabold text-center px-1 leading-tight shrink-0 shadow-xs"
                    >
                      {inspectedLesson.subject.slice(0, 8)}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-extrabold text-amber-300 leading-tight truncate">
                        {inspectedLesson.subject}
                        {inspectedLesson.subSubject
                          ? ` / ${inspectedLesson.subSubject}`
                          : ''}
                      </div>
                      <div className="text-xs font-bold text-white truncate mt-0.5">
                        {inspectedLesson.className}{' '}
                        <span className="text-[10px] font-medium text-slate-400">
                          · {inspectedLesson.departmentLabel}
                        </span>
                      </div>
                      <div className="text-xs font-semibold text-amber-200/90 truncate mt-0.5">
                        {inspectedLesson.teacher}
                        {inspectedLesson.subTeacher
                          ? ` / ${inspectedLesson.subTeacher}`
                          : ''}
                        {inspectedLesson.assistantTeacher
                          ? ` + ${inspectedLesson.assistantTeacher}`
                          : ''}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-[10.5px] text-slate-300 pt-1 border-t border-slate-800">
                    {inspectedLesson.day && inspectedLesson.period ? (
                      <span className="inline-flex items-center gap-1 font-mono bg-slate-800 px-1.5 py-0.5 rounded">
                        <Clock className="w-3 h-3 text-sky-400" />
                        {inspectedLesson.day} P{inspectedLesson.period}
                        {inspectedLesson.clockTime
                          ? ` (${inspectedLesson.clockTime})`
                          : ''}
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 bg-indigo-900/80 text-indigo-200 px-1.5 py-0.5 rounded font-semibold">
                        En liste d'attente
                      </span>
                    )}
                    {inspectedLesson.room && (
                      <span className="text-slate-400">
                        Salle : {inspectedLesson.room}
                      </span>
                    )}
                  </div>

                  {inspectedLesson.statusHint && (
                    <div
                      className={`text-[10.5px] font-semibold px-2 py-1 rounded border ${
                        inspectedLesson.statusHint.tone === 'ok'
                          ? 'bg-emerald-950/90 border-emerald-600 text-emerald-200'
                          : inspectedLesson.statusHint.tone === 'warn'
                          ? 'bg-amber-950/90 border-amber-500 text-amber-200'
                          : 'bg-rose-950/90 border-rose-500 text-rose-200'
                      }`}
                    >
                      {inspectedLesson.statusHint.text}
                    </div>
                  )}

                  {!inspectedLesson.statusHint &&
                    inspectedLesson.conflictTitles &&
                    inspectedLesson.conflictTitles.length > 0 && (
                      <div className="text-[10.5px] font-semibold px-2 py-1 rounded bg-rose-950/90 border border-rose-500 text-rose-200 line-clamp-2">
                        ⚠ {inspectedLesson.conflictTitles[0]}
                      </div>
                    )}
                </div>
              ) : (
                <div className="h-full flex flex-col justify-center space-y-1 text-xs text-slate-300">
                  <div className="font-extrabold text-amber-300 flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Inspecteur de Séance</span>
                  </div>
                  <p className="text-[11px] text-slate-400 leading-snug">
                    Survolez ou glissez une matière pour voir l'enseignant, l'horaire et la disponibilité en direct.
                  </p>
                </div>
              )}
            </div>

            {/* RIGHT: HORIZONTAL WAITING LIST DOCK (LISTE D'ATTENTE EN BAS DU TABLEAU) */}
            <div className="flex-1 min-w-0 p-2.5 flex flex-col gap-2">
              {/* Top Bar of Waiting List */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 flex-wrap">
                  <div className="flex items-center gap-1.5">
                    <div className="w-6 h-6 rounded-md bg-indigo-600 text-white flex items-center justify-center shrink-0">
                      <Inbox className="w-3.5 h-3.5" />
                    </div>
                    <h3 className="text-xs font-extrabold tracking-tight">
                      Liste d'attente ({unplacedLessons.length})
                    </h3>
                  </div>

                  {/* Filter by class inside Waiting List */}
                  <select
                    value={sideTrayFilterClassId}
                    onChange={(e) => setSideTrayFilterClassId(e.target.value)}
                    aria-label="Filtrer la liste d'attente par classe"
                    className={`px-2 py-1 text-[11px] font-semibold border rounded-md ${
                      darkMode
                        ? 'bg-slate-800 border-slate-700 text-slate-200'
                        : 'bg-white border-slate-300 text-slate-800'
                    }`}
                  >
                    <option value="ALL">
                      Filtre : Toutes les classes ({filteredSideCards.length})
                    </option>
                    {classes.map((c) => {
                      const cnt = unplacedLessons.filter(
                        (u) => u.classId === c.id
                      ).length;
                      if (cnt === 0) return null;
                      return (
                        <option key={c.id} value={c.id}>
                          {c.name} ({cnt})
                        </option>
                      );
                    })}
                  </select>

                  {draggedItem?.type === 'grid_cell' && (
                    <span className="px-2.5 py-0.5 rounded-md bg-indigo-600 text-white text-[11px] font-extrabold animate-pulse flex items-center gap-1">
                      <ArrowDownToLine className="w-3 h-3" />
                      Déposez ici pour mettre en liste d'attente
                    </span>
                  )}
                </div>

                {/* Actions: + Ajouter, Placer Auto, Vider */}
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setShowAddToWaitingForm((v) => !v)}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-bold border flex items-center gap-1 cursor-pointer transition-colors ${
                      showAddToWaitingForm
                        ? 'bg-indigo-600 text-white border-indigo-700'
                        : darkMode
                        ? 'bg-slate-800 border-slate-700 text-slate-200 hover:bg-slate-700'
                        : 'bg-white border-slate-300 text-slate-800 hover:bg-slate-50'
                    }`}
                  >
                    <Plus className="w-3 h-3" />
                    <span>Ajouter carte</span>
                  </button>

                  {unplacedLessons.length > 0 && (
                    <button
                      type="button"
                      onClick={onAutoPlaceSideTrayCards}
                      title="Placer automatiquement toutes les cartes sans conflit"
                      className="px-2.5 py-1 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <Check className="w-3 h-3" />
                      <span>Placer Auto</span>
                    </button>
                  )}

                  {unplacedLessons.length > 0 && (
                    <button
                      type="button"
                      onClick={onClearSideTray}
                      title="Vider toute la liste d'attente"
                      className="px-2 py-1 rounded-md border border-slate-300 dark:border-slate-700 text-slate-500 hover:text-rose-600 hover:border-rose-300 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span className="hidden sm:inline">Vider</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Collapsible Horizontal Quick-Add Form */}
              {showAddToWaitingForm && (
                <div
                  className={`p-2 rounded-lg border flex flex-wrap items-center gap-2 ${
                    darkMode
                      ? 'bg-slate-800/90 border-slate-700'
                      : 'bg-white border-slate-300'
                  }`}
                >
                  <select
                    value={newTrayClassId}
                    onChange={(e) => setNewTrayClassId(e.target.value)}
                    aria-label="Classe pour liste d'attente"
                    className={`px-2 py-1 text-xs border rounded-md ${
                      darkMode
                        ? 'bg-slate-900 border-slate-700 text-white'
                        : 'bg-slate-50 border-slate-300 text-slate-900'
                    }`}
                  >
                    {classes.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>

                  <input
                    type="text"
                    list="side-tray-subjects-list"
                    value={newTraySubject}
                    onChange={(e) => handleSelectTraySubject(e.target.value)}
                    placeholder="Matière (ex: Maths)"
                    className={`px-2 py-1 text-xs border rounded-md w-36 ${
                      darkMode
                        ? 'bg-slate-900 border-slate-700 text-white'
                        : 'bg-slate-50 border-slate-300 text-slate-900'
                    }`}
                  />
                  <datalist id="side-tray-subjects-list">
                    {allDistinctSubjects.map((s) => (
                      <option key={s} value={s} />
                    ))}
                  </datalist>

                  <input
                    type="text"
                    list="side-tray-teachers-list"
                    value={newTrayTeacher}
                    onChange={(e) => setNewTrayTeacher(e.target.value)}
                    placeholder="Enseignant"
                    className={`px-2 py-1 text-xs border rounded-md w-40 ${
                      darkMode
                        ? 'bg-slate-900 border-slate-700 text-white'
                        : 'bg-slate-50 border-slate-300 text-slate-900'
                    }`}
                  />
                  <datalist id="side-tray-teachers-list">
                    {allTeacherNames.map((t) => (
                      <option key={t} value={t} />
                    ))}
                  </datalist>

                  <div className="flex items-center gap-1">
                    <input
                      type="number"
                      min={1}
                      max={10}
                      value={newTrayPeriods}
                      onChange={(e) =>
                        setNewTrayPeriods(
                          Math.max(1, Math.min(10, Number(e.target.value) || 1))
                        )
                      }
                      className={`w-12 px-1.5 py-1 text-xs border rounded-md text-center font-mono tabular-nums ${
                        darkMode
                          ? 'bg-slate-900 border-slate-700 text-white'
                          : 'bg-slate-50 border-slate-300 text-slate-900'
                      }`}
                      title="Nombre de séances"
                    />
                    <span className="text-[11px] text-slate-500">séance(s)</span>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      if (!newTraySubject.trim() || !newTrayClassId) return;
                      onAddManualUnplacedLesson({
                        classId: newTrayClassId,
                        subject: newTraySubject.trim(),
                        teacher: newTrayTeacher.trim() || 'Enseignant',
                        periodsCount: newTrayPeriods,
                      });
                      setShowAddToWaitingForm(false);
                    }}
                    className="px-3 py-1 bg-indigo-600 hover:bg-indigo-700 text-white rounded-md text-xs font-bold flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Ajouter</span>
                  </button>
                </div>
              )}

              {/* Horizontal Strip of Waiting Cards (aSc Bottom Dock Style) */}
              <div className="flex flex-wrap items-start gap-2 min-h-[76px] max-h-[168px] overflow-y-auto p-1.5 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 bg-white/75 dark:bg-slate-950/50">
                {filteredSideCards.length === 0 ? (
                  <div className="w-full py-4 flex items-center justify-center gap-2 text-xs text-slate-500 text-center">
                    <ArrowDownToLine className="w-4 h-4 text-slate-400 shrink-0" />
                    <span>
                      Aucune matière en liste d'attente.{' '}
                      <strong className="text-slate-700 dark:text-slate-300">
                        Glissez une séance depuis le tableau ici
                      </strong>{' '}
                      pour la mettre en attente, puis reglisser-la vers un créneau libre.
                    </span>
                  </div>
                ) : (
                  filteredSideCards.map((card) => {
                    const visual = getSubjectVisualStyle(card.subject);
                    const isCardSelected = selectedSideCardId === card.id;
                    return (
                      <div
                        key={card.id}
                        draggable
                        onDragStart={(e) => {
                          e.dataTransfer.effectAllowed = 'move';
                          e.dataTransfer.setData('text/plain', card.id);
                          setSelectedSource(null);
                          setSelectedSideCardId(card.id);
                          setDraggedItem({
                            type: 'side_card',
                            cardId: card.id,
                            classId: card.classId,
                          });
                          setInspectedLesson({
                            subject: card.subject,
                            subSubject: card.subSubject,
                            teacher: card.teacher,
                            subTeacher: card.subTeacher,
                            assistantTeacher: card.assistantTeacher,
                            className: card.className,
                            departmentLabel: "Liste d'attente",
                            room: card.room,
                            source: 'waiting',
                          });
                        }}
                        onDragEnd={() => {
                          setDraggedItem(null);
                          setDragOverTarget(null);
                          setIsDraggingOverWaitingDock(false);
                        }}
                        onMouseEnter={() =>
                          setInspectedLesson({
                            subject: card.subject,
                            subSubject: card.subSubject,
                            teacher: card.teacher,
                            subTeacher: card.subTeacher,
                            assistantTeacher: card.assistantTeacher,
                            className: card.className,
                            departmentLabel: "Liste d'attente",
                            room: card.room,
                            source: 'waiting',
                            statusHint: card.reason
                              ? { tone: 'warn', text: card.reason }
                              : {
                                  tone: 'ok',
                                  text: `Glissez sur la ligne ${card.className} pour placer`,
                                },
                          })
                        }
                        onClick={() => {
                          setSelectedSource(null);
                          setSelectedSideCardId(
                            isCardSelected ? null : card.id
                          );
                        }}
                        className={`group flex items-stretch rounded-md border overflow-hidden transition-all cursor-grab active:cursor-grabbing select-none shadow-2xs min-w-[152px] max-w-[230px] ${
                          isCardSelected
                            ? 'ring-2 ring-emerald-500 border-emerald-600 scale-[1.02]'
                            : darkMode
                            ? 'bg-slate-800 border-slate-600 hover:border-indigo-400'
                            : 'bg-white border-slate-400/90 hover:border-indigo-500'
                        }`}
                      >
                        {/* Colored aSc Subject Tile */}
                        <div
                          style={{
                            backgroundColor: visual.bgHex,
                            color: visual.textHex,
                          }}
                          className="px-2 py-1.5 flex flex-col justify-center items-center border-r border-black/15 min-w-[58px] max-w-[84px]"
                        >
                          <span className="text-[10.5px] font-extrabold leading-tight text-center line-clamp-2">
                            {card.subject}
                          </span>
                        </div>

                        {/* Class & Teacher Details */}
                        <div className="px-2 py-1 flex-1 min-w-0 flex flex-col justify-center">
                          <div className="flex items-center justify-between gap-1">
                            <span className="font-mono text-[10.5px] font-extrabold text-indigo-700 dark:text-indigo-300 truncate">
                              {card.className}
                            </span>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                if (selectedSideCardId === card.id) {
                                  setSelectedSideCardId(null);
                                }
                                onRemoveUnplacedCard(card.id);
                              }}
                              title="Supprimer cette carte"
                              className="text-slate-400 hover:text-rose-600 p-0.5 cursor-pointer shrink-0"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </div>
                          <div className="text-[10px] font-semibold text-slate-600 dark:text-slate-300 truncate flex items-center gap-1">
                            <GripVertical className="w-2.5 h-2.5 text-slate-400 shrink-0" />
                            <span className="truncate">{card.teacher}</span>
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </section>
        )}
      </div>

      {/* =====================================================================
          8. MODALE DE CONFIRMATION EN CAS DE CONFLIT SUR GLISSER-DÉPOSER
             (BLOQUÉ PAR DÉFAUT — FORCÉ UNIQUEMENT SI L'UTILISATEUR INSISTE)
         ===================================================================== */}
      {pendingConflictDrop && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setPendingConflictDrop(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-lg rounded-2xl border shadow-2xl overflow-hidden ${
              darkMode
                ? 'bg-slate-900 border-rose-700 text-slate-100'
                : 'bg-white border-rose-300 text-slate-900'
            }`}
          >
            {/* Header */}
            <div className="bg-rose-600 text-white px-5 py-3.5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <ShieldAlert className="w-5 h-5 shrink-0" />
                <div>
                  <h3 className="text-sm font-extrabold leading-tight">
                    Conflit détecté — Déplacement bloqué
                  </h3>
                  <p className="text-[11px] text-rose-100">
                    Impossible de placer sans conflit sur cette période (sauf si vous insistez).
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPendingConflictDrop(null)}
                className="p-1 rounded-lg hover:bg-rose-700 text-white cursor-pointer"
                aria-label="Fermer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Body */}
            <div className="p-5 space-y-4">
              {/* Attempted Action Summary */}
              <div
                className={`p-3 rounded-xl border text-xs space-y-1 ${
                  darkMode
                    ? 'bg-slate-800/80 border-slate-700'
                    : 'bg-slate-50 border-slate-200'
                }`}
              >
                <div className="font-bold text-slate-500 dark:text-slate-400 uppercase text-[10px]">
                  Placement demandé
                </div>
                <div className="text-sm font-extrabold flex flex-wrap items-center gap-2">
                  <span
                    style={{
                      backgroundColor: getSubjectVisualStyle(
                        pendingConflictDrop.subject
                      ).bgHex,
                      color: getSubjectVisualStyle(pendingConflictDrop.subject)
                        .textHex,
                    }}
                    className="px-2 py-0.5 rounded text-xs border border-black/10"
                  >
                    {pendingConflictDrop.subject}
                  </span>
                  <span>({pendingConflictDrop.teacher})</span>
                  <ArrowRight className="w-3.5 h-3.5 text-slate-400" />
                  <span className="text-indigo-700 dark:text-indigo-300">
                    {pendingConflictDrop.className} ·{' '}
                    {pendingConflictDrop.targetSlotKey.replace('_', ' P')}
                  </span>
                </div>
                {pendingConflictDrop.displacedSlot && (
                  <div className="text-[11px] text-slate-600 dark:text-slate-300 pt-0.5">
                    Créneau occupé par :{' '}
                    <strong>
                      {pendingConflictDrop.displacedSlot.subject} (
                      {pendingConflictDrop.displacedSlot.teacher})
                    </strong>
                  </div>
                )}
              </div>

              {/* Exact Conflict Reasons */}
              <div className="space-y-1.5">
                <div className="text-xs font-extrabold text-rose-700 dark:text-rose-400 flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4" />
                  <span>
                    Raison(s) du blocage ({pendingConflictDrop.reasons.length}) :
                  </span>
                </div>
                <ul className="space-y-1.5 max-h-44 overflow-y-auto">
                  {pendingConflictDrop.reasons.map((reason, idx) => (
                    <li
                      key={idx}
                      className={`text-xs font-medium px-3 py-2 rounded-lg border flex items-start gap-2 ${
                        darkMode
                          ? 'bg-rose-950/50 border-rose-800 text-rose-200'
                          : 'bg-rose-50 border-rose-200 text-rose-900'
                      }`}
                    >
                      <AlertCircle className="w-3.5 h-3.5 text-rose-600 shrink-0 mt-0.5" />
                      <span>{reason}</span>
                    </li>
                  ))}
                </ul>
              </div>

              {/* Action Buttons */}
              <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setPendingConflictDrop(null)}
                  className={`px-3.5 py-2 rounded-lg text-xs font-bold border cursor-pointer ${
                    darkMode
                      ? 'bg-slate-800 border-slate-700 text-slate-200 hover:bg-slate-700'
                      : 'bg-slate-100 border-slate-300 text-slate-800 hover:bg-slate-200'
                  }`}
                >
                  Annuler
                </button>

                {pendingConflictDrop.mode === 'grid_switch' &&
                  pendingConflictDrop.fromSlotKey && (
                    <button
                      type="button"
                      onClick={() => {
                        onMoveSlotToSideTray(
                          pendingConflictDrop.classId,
                          pendingConflictDrop.fromSlotKey!
                        );
                        setShowSideTray(true);
                        setSelectedSource(null);
                        setPendingConflictDrop(null);
                      }}
                      className="px-3.5 py-2 rounded-lg text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white flex items-center gap-1.5 cursor-pointer"
                    >
                      <ArrowDownToLine className="w-3.5 h-3.5" />
                      <span>Mettre en liste d'attente</span>
                    </button>
                  )}

                <button
                  type="button"
                  onClick={() => {
                    if (
                      pendingConflictDrop.mode === 'grid_switch' &&
                      pendingConflictDrop.fromSlotKey
                    ) {
                      onSwitchSlots(
                        pendingConflictDrop.classId,
                        pendingConflictDrop.fromSlotKey,
                        pendingConflictDrop.targetSlotKey,
                        true
                      );
                      setSelectedSource(null);
                    } else if (
                      pendingConflictDrop.mode === 'side_card_place' &&
                      pendingConflictDrop.cardId
                    ) {
                      onPlaceCardFromSideTray(
                        pendingConflictDrop.cardId,
                        pendingConflictDrop.classId,
                        pendingConflictDrop.targetSlotKey,
                        true,
                        true
                      );
                      setSelectedSideCardId(null);
                    }
                    setPendingConflictDrop(null);
                  }}
                  className="px-3.5 py-2 rounded-lg text-xs font-extrabold bg-rose-600 hover:bg-rose-700 text-white shadow-xs flex items-center gap-1.5 cursor-pointer"
                >
                  <AlertTriangle className="w-3.5 h-3.5" />
                  <span>Ignorer le conflit et forcer</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
