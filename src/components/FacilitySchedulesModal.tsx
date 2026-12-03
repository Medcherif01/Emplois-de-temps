import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FlaskConical,
  Plus,
  Printer,
  RefreshCw,
  Save,
  Trash2,
  X,
} from 'lucide-react';
import {
  BELL_SCHEDULES,
  DAYS_OF_WEEK,
} from '../data/alkawtharDefaults';
import { DayOfWeek, SchoolClass, TeacherProfile } from '../types/timetable';
import {
  BOYS_FACILITY_DAYS,
  classifyScienceSubject,
  FacilityKind,
  FacilitySessionEntry,
  generateLibrarySchedule,
  generatePrintableFacilityHtml,
  generateScienceLabSchedule,
  generateStyledExcelForFacility,
  getGenderSection,
  GIRLS_FACILITY_DAYS,
  isDayAllowedForGender,
  isScienceLabEligibleClass,
  LibraryGenerationOptions,
  printHtmlDocumentViaIframe,
  ScienceDiscipline,
  ScienceLabGenerationOptions,
} from '../utils/facilityTimetables';
import { downloadStyledExcelFile } from '../utils/exportExcelStyled';

interface FacilitySchedulesModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialTab?: 'science_lab' | 'library' | 'audit';
  classes: SchoolClass[];
  teachers: TeacherProfile[];
  schoolYear: string;
  onSyncFacilityEntriesToClasses?: (
    facility: FacilityKind,
    entries: FacilitySessionEntry[]
  ) => Promise<void> | void;
  darkMode?: boolean;
}

export const FacilitySchedulesModal: React.FC<FacilitySchedulesModalProps> = ({
  isOpen,
  onClose,
  initialTab = 'science_lab',
  classes,
  teachers,
  schoolYear,
  onSyncFacilityEntriesToClasses,
  darkMode = false,
}) => {
  const [activeSubTab, setActiveSubTab] = useState<'science_lab' | 'library' | 'audit'>(
    initialTab
  );
  const [genderFilter, setGenderFilter] = useState<'all' | 'girls' | 'boys'>('all');

  // Science Lab options
  const [labOptions, setLabOptions] = useState<ScienceLabGenerationOptions>({
    quotaMode: 'per_subject',
    capacityMode: 'by_discipline',
    allowAdaptedDayFallback: true,
  });

  // Library options
  const [libOptions, setLibOptions] = useState<LibraryGenerationOptions>({
    maxClassesPerSlot: 2,
    includeAllClasses: false,
    allowAdaptedDayFallback: true,
  });

  // Editable state for both schedules
  const [scienceEntries, setScienceEntries] = useState<FacilitySessionEntry[]>([]);
  const [libraryEntries, setLibraryEntries] = useState<FacilitySessionEntry[]>([]);
  const [hasManualEdits, setHasManualEdits] = useState(false);

  // Drag-and-drop tracking
  const [draggedEntryId, setDraggedEntryId] = useState<string | null>(null);
  const [dragOverCell, setDragOverCell] = useState<string | null>(null);

  // Inline Editor Popup for any cell / session
  const [editingEntry, setEditingEntry] = useState<{
    isNew: boolean;
    facility: FacilityKind;
    id: string;
    day: DayOfWeek;
    period: number;
    classId: string;
    subject: string;
    teacher: string;
    labRoomLabel: string;
  } | null>(null);

  // Auto-generate schedules whenever classes or options change (unless manually customized, or when explicitly regenerated)
  const regenerateAll = (
    nextLabOpts: ScienceLabGenerationOptions = labOptions,
    nextLibOpts: LibraryGenerationOptions = libOptions
  ) => {
    const labRes = generateScienceLabSchedule(classes, nextLabOpts);
    const libRes = generateLibrarySchedule(classes, nextLibOpts);
    setScienceEntries(labRes.entries);
    setLibraryEntries(libRes.entries);
    setHasManualEdits(false);
  };

  useEffect(() => {
    if (isOpen) {
      setActiveSubTab(initialTab);
      if (!hasManualEdits) {
        regenerateAll(labOptions, libOptions);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, classes, labOptions, libOptions]);

  const scienceEligibleClasses = useMemo(
    () => classes.filter(isScienceLabEligibleClass),
    [classes]
  );

  // Live audit metrics computed directly from current (possibly edited) scienceEntries & libraryEntries
  const liveScienceAudit = useMemo(() => {
    return scienceEligibleClasses.map((cls) => {
      const gender = getGenderSection(cls);
      const clsEntries = scienceEntries.filter((e) => e.classId === cls.id);
      const bio = clsEntries.filter(
        (e) => e.scienceDiscipline === 'Biologie' || classifyScienceSubject(e.subject) === 'Biologie'
      );
      const chem = clsEntries.filter(
        (e) => e.scienceDiscipline === 'Chimie' || classifyScienceSubject(e.subject) === 'Chimie'
      );
      const phys = clsEntries.filter(
        (e) => e.scienceDiscipline === 'Physique' || classifyScienceSubject(e.subject) === 'Physique'
      );
      const physChem = clsEntries.filter(
        (e) =>
          e.scienceDiscipline === 'Physique-Chimie' ||
          classifyScienceSubject(e.subject) === 'Physique-Chimie'
      );
      const wrongDayViolations = clsEntries.filter(
        (e) => !isDayAllowedForGender(e.day, gender)
      );
      const quotaExceeded =
        bio.length > 1 || chem.length > 1 || phys.length > 1 || physChem.length > 1;

      return {
        cls,
        gender,
        bio,
        chem,
        phys,
        physChem,
        wrongDayViolations,
        quotaExceeded,
        total: clsEntries.length,
      };
    });
  }, [scienceEligibleClasses, scienceEntries]);

  const liveLibraryAudit = useMemo(() => {
    return classes.map((cls) => {
      const gender = getGenderSection(cls);
      const clsEntries = libraryEntries.filter((e) => e.classId === cls.id);
      const wrongDayViolations = clsEntries.filter(
        (e) => !isDayAllowedForGender(e.day, gender)
      );
      return {
        cls,
        gender,
        entries: clsEntries,
        wrongDayViolations,
      };
    });
  }, [classes, libraryEntries]);

  const ruleViolationsCount = useMemo(() => {
    let count = 0;
    for (const a of liveScienceAudit) {
      count += a.wrongDayViolations.length + (a.quotaExceeded ? 1 : 0);
    }
    for (const a of liveLibraryAudit) {
      count += a.wrongDayViolations.length;
    }
    return count;
  }, [liveScienceAudit, liveLibraryAudit]);

  if (!isOpen) return null;

  const currentFacility: FacilityKind =
    activeSubTab === 'library' ? 'library' : 'science_lab';
  const currentEntries =
    currentFacility === 'library' ? libraryEntries : scienceEntries;

  const visibleEntries = currentEntries.filter((e) => {
    if (genderFilter === 'all') return true;
    return e.genderSection === genderFilter;
  });

  const entriesBySlot = new Map<string, FacilitySessionEntry[]>();
  for (const e of visibleEntries) {
    const k = `${e.day}_${e.period}`;
    if (!entriesBySlot.has(k)) entriesBySlot.set(k, []);
    entriesBySlot.get(k)!.push(e);
  }

  const bellRows = BELL_SCHEDULES.Secondary_Girls;

  const handleOpenNewEntry = (day: DayOfWeek, period: number) => {
    const isBoysDay = BOYS_FACILITY_DAYS.includes(day);
    const candidateClasses =
      currentFacility === 'science_lab' ? scienceEligibleClasses : classes;
    const defaultClass =
      candidateClasses.find((c) => getGenderSection(c) === (isBoysDay ? 'boys' : 'girls')) ||
      candidateClasses[0] ||
      classes[0];

    setEditingEntry({
      isNew: true,
      facility: currentFacility,
      id: `${currentFacility}_manual_${Date.now()}`,
      day,
      period,
      classId: defaultClass?.id || '',
      subject: currentFacility === 'library' ? 'Bibliothèque' : 'Biologie',
      teacher: teachers[0]?.name || '',
      labRoomLabel:
        currentFacility === 'library' ? 'Bibliothèque' : 'Labo Sciences',
    });
  };

  const handleOpenEditEntry = (entry: FacilitySessionEntry) => {
    setEditingEntry({
      isNew: false,
      facility: entry.facility,
      id: entry.id,
      day: entry.day,
      period: entry.period,
      classId: entry.classId,
      subject: entry.subject,
      teacher: entry.teacher,
      labRoomLabel:
        entry.labRoomLabel ||
        (entry.facility === 'library' ? 'Bibliothèque' : 'Labo Sciences'),
    });
  };

  const handleSaveEntry = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingEntry) return;
    const cls = classes.find((c) => c.id === editingEntry.classId);
    if (!cls) return;

    const genderSection = getGenderSection(cls);
    const discipline =
      editingEntry.facility === 'science_lab'
        ? classifyScienceSubject(editingEntry.subject) ||
          (editingEntry.subject as ScienceDiscipline)
        : undefined;

    const built: FacilitySessionEntry = {
      id: editingEntry.id,
      facility: editingEntry.facility,
      day: editingEntry.day,
      period: editingEntry.period,
      classId: cls.id,
      className: cls.name,
      genderSection,
      subject: editingEntry.subject.trim() || (editingEntry.facility === 'library' ? 'Bibliothèque' : 'Biologie'),
      scienceDiscipline: discipline,
      teacher: editingEntry.teacher.trim() || 'Enseignant',
      labRoomLabel: editingEntry.labRoomLabel.trim() || undefined,
      source: 'manual',
    };

    const updater = (prev: FacilitySessionEntry[]) =>
      editingEntry.isNew
        ? [...prev, built]
        : prev.map((item) => (item.id === built.id ? built : item));

    if (editingEntry.facility === 'library') {
      setLibraryEntries(updater);
    } else {
      setScienceEntries(updater);
    }
    setHasManualEdits(true);
    setEditingEntry(null);
  };

  const handleDeleteEntry = (facility: FacilityKind, id: string) => {
    if (facility === 'library') {
      setLibraryEntries((prev) => prev.filter((item) => item.id !== id));
    } else {
      setScienceEntries((prev) => prev.filter((item) => item.id !== id));
    }
    setHasManualEdits(true);
    setEditingEntry(null);
  };

  const handleDropEntryOnCell = (targetDay: DayOfWeek, targetPeriod: number) => {
    if (!draggedEntryId) return;
    const updater = (prev: FacilitySessionEntry[]) =>
      prev.map((item) =>
        item.id === draggedEntryId
          ? { ...item, day: targetDay, period: targetPeriod, source: 'manual' as const }
          : item
      );

    if (currentFacility === 'library') {
      setLibraryEntries(updater);
    } else {
      setScienceEntries(updater);
    }
    setHasManualEdits(true);
    setDraggedEntryId(null);
    setDragOverCell(null);
  };

  const handlePrint = (mode: 'library' | 'science_lab' | 'both') => {
    const html = generatePrintableFacilityHtml({
      mode,
      libraryEntries,
      scienceLabEntries: scienceEntries,
      schoolYear,
      autoPrint: false,
    });
    printHtmlDocumentViaIframe(html);
  };

  const handleDownloadPrintableHtml = (mode: 'library' | 'science_lab' | 'both') => {
    const html = generatePrintableFacilityHtml({
      mode,
      libraryEntries,
      scienceLabEntries: scienceEntries,
      schoolYear,
      autoPrint: true,
    });
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download =
      mode === 'library'
        ? `AlKawthar_Emploi_Bibliotheque_${schoolYear}.html`
        : mode === 'science_lab'
        ? `AlKawthar_Emploi_Labo_Sciences_${schoolYear}.html`
        : `AlKawthar_Pack_Bibliotheque_Labo_Sciences_${schoolYear}.html`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleExportFacilityExcel = (facility: FacilityKind) => {
    const html = generateStyledExcelForFacility({
      facility,
      entries: facility === 'library' ? libraryEntries : scienceEntries,
      schoolYear,
    });
    downloadStyledExcelFile(
      html,
      facility === 'library'
        ? `AlKawthar_Bibliotheque_${schoolYear}.xls`
        : `AlKawthar_Laboratoire_Sciences_${schoolYear}.xls`
    );
  };

  const getCardStyle = (entry: FacilitySessionEntry) => {
    const wrongDay = !isDayAllowedForGender(entry.day, entry.genderSection);
    if (wrongDay) {
      return 'bg-rose-50 border-rose-500 text-rose-950 ring-1 ring-rose-400';
    }
    if (entry.facility === 'library') {
      return entry.genderSection === 'boys'
        ? 'bg-sky-50 border-sky-500 text-sky-950'
        : 'bg-pink-50 border-pink-500 text-pink-950';
    }
    switch (entry.scienceDiscipline) {
      case 'Biologie':
        return 'bg-emerald-50 border-emerald-500 text-emerald-950';
      case 'Chimie':
        return 'bg-orange-50 border-orange-500 text-orange-950';
      case 'Physique':
        return 'bg-sky-50 border-sky-500 text-sky-950';
      default:
        return 'bg-violet-50 border-violet-500 text-violet-950';
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-[1px] flex items-center justify-center p-2 sm:p-4 no-print">
      <div
        className={`w-full max-w-[1380px] max-h-[94vh] rounded-xl border shadow-2xl flex flex-col overflow-hidden ${
          darkMode
            ? 'bg-slate-900 border-slate-700 text-slate-100'
            : 'bg-white border-slate-200 text-slate-900'
        }`}
      >
        {/* Header */}
        <div
          className={`px-5 py-3.5 border-b flex flex-wrap items-center justify-between gap-3 ${
            darkMode
              ? 'bg-slate-950 border-slate-800'
              : 'bg-slate-50 border-slate-200'
          }`}
        >
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-indigo-700 text-white flex items-center justify-center shrink-0">
              <FlaskConical className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-extrabold leading-tight">
                Emplois du Temps — Bibliothèque & Laboratoire de Sciences
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                <span className="font-bold text-pink-700 dark:text-pink-400">
                  Filles : Dimanche, Lundi, Mardi
                </span>{' '}
                ·{' '}
                <span className="font-bold text-sky-700 dark:text-sky-400">
                  Garçons : Mercredi, Jeudi
                </span>{' '}
                ·{' '}
                <span className="font-bold text-emerald-700 dark:text-emerald-400">
                  Labo Sciences : Grade 7 (PEI2) → Grade 12 (DP2) · 1 séance/semaine max (Biologie, Chimie, Physique)
                </span>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => handlePrint('science_lab')}
              className="px-3 py-1.5 text-xs font-bold text-white bg-indigo-700 hover:bg-indigo-800 rounded-lg flex items-center gap-1.5 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Imprimer Labo Sciences</span>
            </button>
            <button
              type="button"
              onClick={() => handlePrint('library')}
              className="px-3 py-1.5 text-xs font-bold text-white bg-pink-700 hover:bg-pink-800 rounded-lg flex items-center gap-1.5 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Imprimer Bibliothèque</span>
            </button>
            <button
              type="button"
              onClick={() => handlePrint('both')}
              className="px-3 py-1.5 text-xs font-bold text-white bg-slate-900 hover:bg-slate-800 rounded-lg flex items-center gap-1.5 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Imprimer Pack (2 Pages PDF)</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Controls Bar */}
        <div
          className={`px-5 py-2.5 border-b flex flex-wrap items-center justify-between gap-3 ${
            darkMode
              ? 'bg-slate-900 border-slate-800'
              : 'bg-white border-slate-200'
          }`}
        >
          {/* Main Sub-Tabs */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveSubTab('science_lab')}
              className={`px-3.5 py-1.5 text-xs font-extrabold rounded-lg flex items-center gap-1.5 cursor-pointer ${
                activeSubTab === 'science_lab'
                  ? 'bg-indigo-700 text-white'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200'
              }`}
            >
              <FlaskConical className="w-3.5 h-3.5" />
              <span>Laboratoire Sciences ({scienceEntries.length})</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveSubTab('library')}
              className={`px-3.5 py-1.5 text-xs font-extrabold rounded-lg flex items-center gap-1.5 cursor-pointer ${
                activeSubTab === 'library'
                  ? 'bg-pink-700 text-white'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200'
              }`}
            >
              <BookOpen className="w-3.5 h-3.5" />
              <span>Bibliothèque ({libraryEntries.length})</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveSubTab('audit')}
              className={`px-3.5 py-1.5 text-xs font-extrabold rounded-lg flex items-center gap-1.5 cursor-pointer ${
                activeSubTab === 'audit'
                  ? 'bg-emerald-700 text-white'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200'
              }`}
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>Vérification G7(PEI2)→G12(DP2) & Quotas</span>
            </button>
          </div>

          {/* Right Settings & Actions */}
          <div className="flex flex-wrap items-center gap-2 text-xs">
            {activeSubTab === 'science_lab' && (
              <>
                <select
                  value={labOptions.capacityMode}
                  onChange={(e) =>
                    setLabOptions((prev) => ({
                      ...prev,
                      capacityMode: e.target
                        .value as ScienceLabGenerationOptions['capacityMode'],
                    }))
                  }
                  className="px-2 py-1.5 border border-slate-300 dark:border-slate-700 rounded-lg bg-slate-50 dark:bg-slate-800 font-semibold text-xs"
                  title="Mode de salles de laboratoire"
                >
                  <option value="by_discipline">
                    3 Labos par discipline (Bio / Chimie / Physique)
                  </option>
                  <option value="two_labs">2 Laboratoires Sciences (Labo 1 & 2)</option>
                  <option value="single_room">1 Laboratoire Unique (Strict)</option>
                </select>

                <select
                  value={labOptions.quotaMode}
                  onChange={(e) =>
                    setLabOptions((prev) => ({
                      ...prev,
                      quotaMode: e.target
                        .value as ScienceLabGenerationOptions['quotaMode'],
                    }))
                  }
                  className="px-2 py-1.5 border border-slate-300 dark:border-slate-700 rounded-lg bg-slate-50 dark:bg-slate-800 font-semibold text-xs"
                  title="Quota hebdomadaire par classe"
                >
                  <option value="per_subject">
                    1 séance/sem. par matière (Bio, Chimie, Physique)
                  </option>
                  <option value="one_total_per_class">
                    1 séance Labo/sem. au total par classe
                  </option>
                </select>
              </>
            )}

            {activeSubTab === 'library' && (
              <>
                <select
                  value={libOptions.maxClassesPerSlot}
                  onChange={(e) =>
                    setLibOptions((prev) => ({
                      ...prev,
                      maxClassesPerSlot: Number(e.target.value) as 1 | 2,
                    }))
                  }
                  className="px-2 py-1.5 border border-slate-300 dark:border-slate-700 rounded-lg bg-slate-50 dark:bg-slate-800 font-semibold text-xs"
                >
                  <option value={1}>1 classe max / créneau (Strict)</option>
                  <option value={2}>2 zones Bibliothèque / créneau</option>
                </select>
                <label className="flex items-center gap-1.5 font-semibold cursor-pointer px-2 py-1 rounded bg-slate-100 dark:bg-slate-800">
                  <input
                    type="checkbox"
                    checked={libOptions.includeAllClasses}
                    onChange={(e) =>
                      setLibOptions((prev) => ({
                        ...prev,
                        includeAllClasses: e.target.checked,
                      }))
                    }
                    className="accent-pink-600"
                  />
                  <span>Inclure toutes les classes</span>
                </label>
              </>
            )}

            {activeSubTab !== 'audit' && (
              <select
                value={genderFilter}
                onChange={(e) =>
                  setGenderFilter(e.target.value as 'all' | 'girls' | 'boys')
                }
                className="px-2 py-1.5 border border-slate-300 dark:border-slate-700 rounded-lg bg-slate-50 dark:bg-slate-800 font-semibold text-xs"
              >
                <option value="all">Filles + Garçons</option>
                <option value="girls">Filles (Dim–Lun–Mar)</option>
                <option value="boys">Garçons (Mer–Jeu)</option>
              </select>
            )}

            <button
              type="button"
              onClick={() => regenerateAll(labOptions, libOptions)}
              className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 font-bold flex items-center gap-1 cursor-pointer"
              title="Recalculer automatiquement à partir des emplois du temps actuels"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Régénérer</span>
            </button>

            <button
              type="button"
              onClick={() => handleExportFacilityExcel(currentFacility)}
              className="px-2.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-bold flex items-center gap-1 cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>Excel</span>
            </button>

            <button
              type="button"
              onClick={() => handleDownloadPrintableHtml('both')}
              className="px-2.5 py-1.5 rounded-lg border border-sky-300 bg-sky-50 text-sky-800 hover:bg-sky-100 font-bold flex items-center gap-1 cursor-pointer"
              title="Télécharger le fichier HTML/PDF autonome prêt à imprimer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>HTML/PDF</span>
            </button>
          </div>
        </div>

        {/* Status Banner */}
        <div
          className={`px-5 py-2 border-b text-xs flex flex-wrap items-center justify-between gap-2 ${
            ruleViolationsCount > 0
              ? 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800 text-rose-900 dark:text-rose-200'
              : 'bg-emerald-50/70 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
          }`}
        >
          <div className="flex items-center gap-2 font-semibold">
            {ruleViolationsCount > 0 ? (
              <>
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                <span>
                  {ruleViolationsCount} règle(s) à vérifier (jour Garçons/Filles ou quota 1/sem. dépassé suite à une modification manuelle).
                </span>
              </>
            ) : (
              <>
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>
                  100% conforme : Filles uniquement Dim–Mar · Garçons uniquement Mer–Jeu · Labo Sciences limité à G7(PEI2)→G12(DP2) (1 séance/sem. max Bio/Chimie/Physique). Cliquez sur une case ou glissez-déposez pour modifier librement.
                </span>
              </>
            )}
          </div>

          {onSyncFacilityEntriesToClasses && activeSubTab !== 'audit' && (
            <button
              type="button"
              onClick={() =>
                onSyncFacilityEntriesToClasses(currentFacility, currentEntries)
              }
              className="px-3 py-1 rounded-md bg-slate-900 text-white hover:bg-slate-800 font-bold text-[11px] flex items-center gap-1 cursor-pointer"
              title="Met à jour la salle (Bibliothèque / Laboratoire Sciences) et les créneaux dans les emplois des classes correspondantes"
            >
              <Save className="w-3 h-3" />
              <span>Appliquer aux emplois des classes</span>
            </button>
          )}
        </div>

        {/* Main Content */}
        <div className="flex-1 overflow-auto p-4">
          {activeSubTab !== 'audit' ? (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse border-2 border-slate-800 table-fixed min-w-[920px]">
                <thead>
                  <tr>
                    <th className="w-[105px] border border-slate-700 bg-slate-800 text-white p-2 text-center text-xs font-bold">
                      Période / Heure
                    </th>
                    {DAYS_OF_WEEK.map((day) => {
                      const isBoysDay = BOYS_FACILITY_DAYS.includes(day);
                      return (
                        <th
                          key={day}
                          className={`border border-slate-700 p-2 text-center ${
                            isBoysDay
                              ? 'bg-sky-100 text-sky-950'
                              : 'bg-pink-100 text-pink-950'
                          }`}
                        >
                          <div className="text-sm font-extrabold">{day}</div>
                          <div className="text-[10px] font-extrabold uppercase tracking-wider mt-0.5">
                            {isBoysDay
                              ? 'Section Garçons Uniquement'
                              : 'Section Filles Uniquement'}
                          </div>
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody>
                  {bellRows.map((row, idx) => {
                    if (row.type === 'break') {
                      return (
                        <tr key={`brk_${idx}`} className="bg-slate-200/80 dark:bg-slate-800">
                          <td className="border border-slate-600 px-1.5 py-1 text-center text-[10px] font-bold">
                            <div>{row.label}</div>
                            <div className="font-mono">{row.time}</div>
                          </td>
                          <td
                            colSpan={5}
                            className="border border-slate-600 text-center text-[11px] font-semibold text-slate-600 dark:text-slate-300"
                          >
                            {row.label} ({row.time})
                          </td>
                        </tr>
                      );
                    }

                    const p = row.periodNumber!;
                    return (
                      <tr key={`p_${p}`} className="min-h-[72px]">
                        <td
                          className={`border border-slate-700 px-1.5 py-2 text-center align-middle ${
                            p % 2 === 1 ? 'bg-[#bceeff]' : 'bg-[#8ec5fe]'
                          } text-slate-950`}
                        >
                          <div className="text-sm font-extrabold">P{p}</div>
                          <div className="text-[10px] font-bold font-mono tabular-nums mt-0.5">
                            {row.time}
                          </div>
                        </td>

                        {DAYS_OF_WEEK.map((day) => {
                          const cellKey = `${day}_${p}`;
                          const isBoysDay = BOYS_FACILITY_DAYS.includes(day);
                          const list = entriesBySlot.get(cellKey) || [];
                          const isOver = dragOverCell === cellKey;

                          return (
                            <td
                              key={cellKey}
                              onDragOver={(e) => {
                                e.preventDefault();
                                if (dragOverCell !== cellKey) setDragOverCell(cellKey);
                              }}
                              onDragLeave={() => {
                                if (dragOverCell === cellKey) setDragOverCell(null);
                              }}
                              onDrop={(e) => {
                                e.preventDefault();
                                handleDropEntryOnCell(day, p);
                              }}
                              className={`border border-slate-700 p-1.5 align-top transition-colors relative group ${
                                isOver
                                  ? 'bg-amber-100 ring-2 ring-inset ring-amber-500'
                                  : isBoysDay
                                  ? 'bg-sky-50/40 dark:bg-sky-950/15'
                                  : 'bg-pink-50/40 dark:bg-pink-950/15'
                              }`}
                            >
                              <div className="space-y-1 min-h-[60px]">
                                {list.map((entry) => {
                                  const wrongDay = !isDayAllowedForGender(
                                    entry.day,
                                    entry.genderSection
                                  );
                                  return (
                                    <div
                                      key={entry.id}
                                      draggable
                                      onDragStart={() => setDraggedEntryId(entry.id)}
                                      onClick={() => handleOpenEditEntry(entry)}
                                      title="Cliquer pour modifier ou glisser vers un autre créneau"
                                      className={`rounded border border-l-4 px-2 py-1 text-[11px] cursor-pointer hover:shadow-sm transition-shadow ${getCardStyle(
                                        entry
                                      )}`}
                                    >
                                      <div className="flex items-center justify-between gap-1">
                                        <span className="font-extrabold truncate">
                                          {entry.className}
                                        </span>
                                        <span className="text-[10px] font-bold px-1.5 py-0.2 rounded bg-white/80 border border-current/20 shrink-0">
                                          {entry.subject}
                                        </span>
                                      </div>
                                      <div className="flex items-center justify-between gap-1 mt-0.5 text-[10px] opacity-90">
                                        <span className="truncate font-medium">
                                          {entry.teacher}
                                        </span>
                                        {entry.labRoomLabel && (
                                          <span className="text-[9px] font-mono font-bold shrink-0">
                                            {entry.labRoomLabel}
                                          </span>
                                        )}
                                      </div>
                                      {wrongDay && (
                                        <div className="text-[9px] font-extrabold text-rose-700 mt-0.5">
                                          ⚠ Hors jour {entry.genderSection === 'boys' ? 'Garçons (Mer–Jeu)' : 'Filles (Dim–Mar)'}
                                        </div>
                                      )}
                                    </div>
                                  );
                                })}

                                <button
                                  type="button"
                                  onClick={() => handleOpenNewEntry(day, p)}
                                  className="w-full py-1 text-[10px] font-bold text-slate-400 hover:text-indigo-700 hover:bg-white/80 rounded border border-dashed border-transparent hover:border-indigo-300 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-1 cursor-pointer"
                                >
                                  <Plus className="w-3 h-3" />
                                  <span>Ajouter</span>
                                </button>
                              </div>
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            /* Verification & Coverage Audit Tab */
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              {/* Left: Science Lab Coverage G7 (PEI2) -> G12 (DP2) */}
              <div className="border border-slate-200 dark:border-slate-700 rounded-xl overflow-hidden">
                <div className="px-4 py-3 bg-indigo-50 dark:bg-indigo-950/40 border-b border-indigo-200 dark:border-indigo-800">
                  <h3 className="text-sm font-extrabold text-indigo-950 dark:text-indigo-200">
                    Couverture Laboratoire Sciences — Grade 7 (PEI2) → Grade 12 (DP2)
                  </h3>
                  <p className="text-[11px] text-indigo-700 dark:text-indigo-300 mt-0.5">
                    {scienceEligibleClasses.length} classes éligibles · Maximum 1 séance/semaine par discipline (Biologie, Chimie, Physique)
                  </p>
                </div>
                <div className="max-h-[470px] overflow-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="sticky top-0 bg-slate-100 dark:bg-slate-800 border-b text-[11px]">
                      <tr>
                        <th className="py-2 px-3">Classe</th>
                        <th className="py-2 px-2">Section / Jours</th>
                        <th className="py-2 px-2 text-center">Biologie</th>
                        <th className="py-2 px-2 text-center">Chimie</th>
                        <th className="py-2 px-2 text-center">Physique / PC</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {liveScienceAudit.map((row) => (
                        <tr key={row.cls.id}>
                          <td className="py-2 px-3 font-bold">{row.cls.name}</td>
                          <td className="py-2 px-2 text-[11px]">
                            <span
                              className={`px-1.5 py-0.5 rounded font-bold ${
                                row.gender === 'boys'
                                  ? 'bg-sky-100 text-sky-900'
                                  : 'bg-pink-100 text-pink-900'
                              }`}
                            >
                              {row.gender === 'boys'
                                ? 'Garçons (Mer–Jeu)'
                                : 'Filles (Dim–Mar)'}
                            </span>
                          </td>
                          <td className="py-2 px-2 text-center font-mono text-[11px]">
                            {row.bio.length > 0 ? (
                              <span
                                className={`font-bold ${
                                  row.bio.length > 1 ? 'text-rose-600' : 'text-emerald-700'
                                }`}
                              >
                                {row.bio.map((e) => `${e.day.slice(0, 3)} P${e.period}`).join(', ')}
                              </span>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>
                          <td className="py-2 px-2 text-center font-mono text-[11px]">
                            {row.chem.length > 0 ? (
                              <span
                                className={`font-bold ${
                                  row.chem.length > 1 ? 'text-rose-600' : 'text-orange-700'
                                }`}
                              >
                                {row.chem.map((e) => `${e.day.slice(0, 3)} P${e.period}`).join(', ')}
                              </span>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>
                          <td className="py-2 px-2 text-center font-mono text-[11px]">
                            {row.phys.length + row.physChem.length > 0 ? (
                              <span className="font-bold text-sky-700">
                                {[...row.phys, ...row.physChem]
                                  .map((e) => `${e.day.slice(0, 3)} P${e.period}`)
                                  .join(', ')}
                              </span>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Right: Library Coverage */}
              <div className="border border-slate-200 dark:border-slate-700 rounded-xl overflow-hidden">
                <div className="px-4 py-3 bg-pink-50 dark:bg-pink-950/40 border-b border-pink-200 dark:border-pink-800">
                  <h3 className="text-sm font-extrabold text-pink-950 dark:text-pink-200">
                    Couverture Bibliothèque — Toutes Sections ({libraryEntries.length} séances)
                  </h3>
                  <p className="text-[11px] text-pink-700 dark:text-pink-300 mt-0.5">
                    Garçons : {BOYS_FACILITY_DAYS.join(' & ')} · Filles :{' '}
                    {GIRLS_FACILITY_DAYS.join(', ')}
                  </p>
                </div>
                <div className="max-h-[470px] overflow-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="sticky top-0 bg-slate-100 dark:bg-slate-800 border-b text-[11px]">
                      <tr>
                        <th className="py-2 px-3">Classe</th>
                        <th className="py-2 px-2">Section / Jours Autorisés</th>
                        <th className="py-2 px-2">Séance Bibliothèque</th>
                        <th className="py-2 px-2">Enseignant</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {liveLibraryAudit.map((row) => (
                        <tr key={row.cls.id}>
                          <td className="py-2 px-3 font-bold">{row.cls.name}</td>
                          <td className="py-2 px-2 text-[11px]">
                            <span
                              className={`px-1.5 py-0.5 rounded font-bold ${
                                row.gender === 'boys'
                                  ? 'bg-sky-100 text-sky-900'
                                  : 'bg-pink-100 text-pink-900'
                              }`}
                            >
                              {row.gender === 'boys' ? 'Garçons (Mer–Jeu)' : 'Filles (Dim–Mar)'}
                            </span>
                          </td>
                          <td className="py-2 px-2 font-mono text-[11px]">
                            {row.entries.length > 0 ? (
                              <span className="font-bold text-emerald-700">
                                {row.entries
                                  .map((e) => `${e.day} P${e.period}`)
                                  .join(', ')}
                              </span>
                            ) : (
                              <span className="text-slate-400">Non programmée</span>
                            )}
                          </td>
                          <td className="py-2 px-2 text-[11px] text-slate-600 dark:text-slate-300">
                            {row.entries[0]?.teacher || '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Inline Session Edit / Add Modal */}
      {editingEntry && (
        <div className="fixed inset-0 z-[60] bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl max-w-md w-full p-5 shadow-2xl text-slate-900 dark:text-slate-100 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <div>
                <h3 className="text-sm font-extrabold">
                  {editingEntry.isNew
                    ? `Ajouter une séance — ${
                        editingEntry.facility === 'library'
                          ? 'Bibliothèque'
                          : 'Laboratoire Sciences'
                      }`
                    : `Modifier la séance — ${
                        editingEntry.facility === 'library'
                          ? 'Bibliothèque'
                          : 'Laboratoire Sciences'
                      }`}
                </h3>
                <p className="text-[11px] text-slate-500">
                  Garçons : Mercredi & Jeudi · Filles : Dimanche, Lundi, Mardi
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingEntry(null)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveEntry} className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block font-bold mb-1">Jour</label>
                  <select
                    value={editingEntry.day}
                    onChange={(e) =>
                      setEditingEntry({
                        ...editingEntry,
                        day: e.target.value as DayOfWeek,
                      })
                    }
                    className="w-full px-2.5 py-2 border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-800"
                  >
                    {DAYS_OF_WEEK.map((d) => (
                      <option key={d} value={d}>
                        {d} ({BOYS_FACILITY_DAYS.includes(d) ? 'Garçons' : 'Filles'})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-bold mb-1">Période</label>
                  <select
                    value={editingEntry.period}
                    onChange={(e) =>
                      setEditingEntry({
                        ...editingEntry,
                        period: Number(e.target.value),
                      })
                    }
                    className="w-full px-2.5 py-2 border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-800"
                  >
                    {[1, 2, 3, 4, 5, 6, 7, 8].map((p) => (
                      <option key={p} value={p}>
                        Période {p}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block font-bold mb-1">
                  Classe{' '}
                  {editingEntry.facility === 'science_lab'
                    ? '(Grade 7 / PEI2 → Grade 12 / DP2)'
                    : '(Toutes classes)'}
                </label>
                <select
                  value={editingEntry.classId}
                  onChange={(e) =>
                    setEditingEntry({ ...editingEntry, classId: e.target.value })
                  }
                  className="w-full px-2.5 py-2 border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-800"
                >
                  {(editingEntry.facility === 'science_lab'
                    ? scienceEligibleClasses
                    : classes
                  ).map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({getGenderSection(c) === 'boys' ? 'Garçons' : 'Filles'})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block font-bold mb-1">Matière</label>
                  {editingEntry.facility === 'science_lab' ? (
                    <select
                      value={editingEntry.subject}
                      onChange={(e) =>
                        setEditingEntry({ ...editingEntry, subject: e.target.value })
                      }
                      className="w-full px-2.5 py-2 border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-800"
                    >
                      <option value="Biologie">Biologie</option>
                      <option value="Biology">Biology</option>
                      <option value="Chimie">Chimie</option>
                      <option value="Chemistry">Chemistry</option>
                      <option value="Physique">Physique</option>
                      <option value="Physics">Physics</option>
                      <option value="Physique chimie">Physique chimie</option>
                    </select>
                  ) : (
                    <input
                      type="text"
                      value={editingEntry.subject}
                      onChange={(e) =>
                        setEditingEntry({ ...editingEntry, subject: e.target.value })
                      }
                      className="w-full px-2.5 py-2 border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-800"
                    />
                  )}
                </div>

                <div>
                  <label className="block font-bold mb-1">Salle / Labo</label>
                  <input
                    type="text"
                    value={editingEntry.labRoomLabel}
                    onChange={(e) =>
                      setEditingEntry({
                        ...editingEntry,
                        labRoomLabel: e.target.value,
                      })
                    }
                    className="w-full px-2.5 py-2 border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-800"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold mb-1">Enseignant</label>
                <input
                  type="text"
                  list="facility-teachers-datalist"
                  value={editingEntry.teacher}
                  onChange={(e) =>
                    setEditingEntry({ ...editingEntry, teacher: e.target.value })
                  }
                  className="w-full px-2.5 py-2 border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-800"
                />
                <datalist id="facility-teachers-datalist">
                  {teachers.map((t) => (
                    <option key={t.id} value={t.name} />
                  ))}
                </datalist>
              </div>

              <div className="flex items-center justify-between pt-3 border-t border-slate-100 dark:border-slate-800">
                {!editingEntry.isNew ? (
                  <button
                    type="button"
                    onClick={() =>
                      handleDeleteEntry(editingEntry.facility, editingEntry.id)
                    }
                    className="text-xs font-bold text-rose-600 hover:underline flex items-center gap-1 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Supprimer</span>
                  </button>
                ) : (
                  <span />
                )}

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setEditingEntry(null)}
                    className="px-3 py-1.5 font-semibold text-slate-600 dark:text-slate-300 cursor-pointer"
                  >
                    Annuler
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-1.5 font-bold text-white bg-indigo-700 hover:bg-indigo-800 rounded-md cursor-pointer"
                  >
                    Enregistrer
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
