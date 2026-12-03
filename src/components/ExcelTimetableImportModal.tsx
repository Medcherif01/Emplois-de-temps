import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardPaste,
  Download,
  FileSpreadsheet,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { DAYS_OF_WEEK, SECTION_LABELS } from '../data/alkawtharDefaults';
import {
  DayOfWeek,
  SchoolClass,
  SectionType,
  TeacherProfile,
} from '../types/timetable';
import {
  buildClassesFromExcelImport,
  downloadCurrentTimetableAsXlsx,
  downloadExcelImportTemplate,
  ImportedExcelRow,
  inferSectionAndCategoryForClassName,
  normalizeDayName,
  parseExcelArrayBuffer,
  ParsedExcelWorkbookResult,
  parsePastedSpreadsheetText,
  validateImportedRows,
} from '../utils/excelTimetableIO';

interface ExcelTimetableImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  classes: SchoolClass[];
  teachers: TeacherProfile[];
  schoolYear: string;
  onApplyImport: (params: {
    nextClasses: SchoolClass[];
    updatedClassNames: string[];
    createdClassNames: string[];
    importedSlotCount: number;
    mode: 'update_classes' | 'merge_slots' | 'replace_all';
    fileName: string;
  }) => Promise<void> | void;
  darkMode?: boolean;
}

export const ExcelTimetableImportModal: React.FC<ExcelTimetableImportModalProps> = ({
  isOpen,
  onClose,
  classes,
  teachers,
  schoolYear,
  onApplyImport,
  darkMode = false,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [inputMode, setInputMode] = useState<'file' | 'paste'>('file');
  const [isDragOver, setIsDragOver] = useState(false);
  const [rawBuffer, setRawBuffer] = useState<ArrayBuffer | null>(null);
  const [parsedResult, setParsedResult] = useState<ParsedExcelWorkbookResult | null>(
    null
  );
  const [rows, setRows] = useState<ImportedExcelRow[]>([]);
  const [pastedText, setPastedText] = useState('');
  const [importMode, setImportMode] = useState<
    'update_classes' | 'merge_slots' | 'replace_all'
  >('update_classes');
  const [customSectionOverrides, setCustomSectionOverrides] = useState<
    Record<string, SectionType>
  >({});
  const [filterQuery, setFilterQuery] = useState('');
  const [showOnlyIssues, setShowOnlyIssues] = useState(false);
  const [isApplying, setIsApplying] = useState(false);

  const existingClassNamesLower = useMemo(
    () => new Set(classes.map((c) => c.name.trim().toLowerCase())),
    [classes]
  );

  const existingTeacherNamesLower = useMemo(
    () => new Set(teachers.map((t) => t.name.trim().toLowerCase())),
    [teachers]
  );

  const summary = useMemo(() => {
    const validRows = rows.filter((r) => r.errors.length === 0);
    const errorRows = rows.filter((r) => r.errors.length > 0);
    const warningRows = rows.filter(
      (r) => r.errors.length === 0 && r.warnings.length > 0
    );

    const matchedClasses = new Set<string>();
    const newClasses = new Set<string>();
    const newTeachers = new Set<string>();

    for (const r of validRows) {
      const cLow = r.className.trim().toLowerCase();
      if (existingClassNamesLower.has(cLow)) {
        matchedClasses.add(r.className.trim());
      } else {
        newClasses.add(r.className.trim());
      }
      if (
        r.teacher.trim() &&
        r.teacher.trim().toLowerCase() !== 'non affecté' &&
        !existingTeacherNamesLower.has(r.teacher.trim().toLowerCase())
      ) {
        newTeachers.add(r.teacher.trim());
      }
    }

    return {
      total: rows.length,
      validCount: validRows.length,
      errorCount: errorRows.length,
      warningCount: warningRows.length,
      matchedClasses: Array.from(matchedClasses),
      newClasses: Array.from(newClasses),
      newTeachers: Array.from(newTeachers),
    };
  }, [rows, existingClassNamesLower, existingTeacherNamesLower]);

  const filteredRows = useMemo(() => {
    return rows.filter((r) => {
      if (showOnlyIssues && r.errors.length === 0 && r.warnings.length === 0) {
        return false;
      }
      if (!filterQuery.trim()) return true;
      const q = filterQuery.toLowerCase();
      return (
        r.className.toLowerCase().includes(q) ||
        r.subject.toLowerCase().includes(q) ||
        r.teacher.toLowerCase().includes(q) ||
        r.day.toLowerCase().includes(q)
      );
    });
  }, [rows, filterQuery, showOnlyIssues]);

  if (!isOpen) return null;

  const handleFileLoad = async (file: File) => {
    const buffer = await file.arrayBuffer();
    setRawBuffer(buffer);
    const res = parseExcelArrayBuffer(buffer, file.name);
    setParsedResult(res);
    setRows(res.rows);
  };

  const handleSheetChange = (sheetName: string) => {
    if (!rawBuffer || !parsedResult) return;
    const res = parseExcelArrayBuffer(rawBuffer, parsedResult.fileName, sheetName);
    setParsedResult(res);
    setRows(res.rows);
  };

  const handleParsePasted = (text: string) => {
    setPastedText(text);
    if (!text.trim()) {
      setParsedResult(null);
      setRows([]);
      return;
    }
    const res = parsePastedSpreadsheetText(text);
    setParsedResult(res);
    setRows(res.rows);
  };

  const handleRowFieldEdit = (
    rowId: string,
    field: 'className' | 'day' | 'period' | 'subject' | 'teacher',
    value: string
  ) => {
    setRows((prev) => {
      const updated = prev.map((r) => {
        if (r.id !== rowId) return r;
        if (field === 'day') {
          return {
            ...r,
            day: normalizeDayName(value),
            rawDay: value,
          };
        }
        if (field === 'period') {
          return { ...r, period: Number(value) };
        }
        return { ...r, [field]: value };
      });
      return validateImportedRows(updated);
    });
  };

  const handleDeleteRow = (rowId: string) => {
    setRows((prev) => validateImportedRows(prev.filter((r) => r.id !== rowId)));
  };

  const handleAddBlankRow = () => {
    const newRow: ImportedExcelRow = {
      id: `imp_manual_${Date.now()}`,
      rowNumber: rows.length + 1,
      className: classes[0]?.name || 'PEI2',
      day: 'Dimanche',
      rawDay: 'Dimanche',
      period: 1,
      subject: 'Maths',
      teacher: teachers[0]?.name || '',
      errors: [],
      warnings: [],
    };
    setRows((prev) => validateImportedRows([newRow, ...prev]));
    if (!parsedResult) {
      setParsedResult({
        fileName: 'Saisie Manuelle / Excel',
        sheetNames: ['Feuille 1'],
        selectedSheet: 'Feuille 1',
        rows: [newRow],
        detectedColumns: {
          classCol: 'Classe',
          dayCol: 'Jours',
          periodCol: 'Periode',
          subjectCol: 'Matiere',
          teacherCol: 'Enseignant',
        },
        globalIssues: [],
      });
    }
  };

  const handleConfirmImport = async () => {
    if (summary.validCount === 0) return;
    setIsApplying(true);
    try {
      const built = buildClassesFromExcelImport({
        existingClasses: classes,
        rows,
        mode: importMode,
        customSectionOverrides,
        updatedBy: 'excel_import',
      });
      await onApplyImport({
        ...built,
        mode: importMode,
        fileName: parsedResult?.fileName || 'Import Excel',
      });
      onClose();
    } finally {
      setIsApplying(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-[1px] flex items-center justify-center p-3 sm:p-5 no-print">
      <div
        className={`w-full max-w-6xl max-h-[92vh] rounded-xl border shadow-2xl flex flex-col overflow-hidden ${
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
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-emerald-600 text-white flex items-center justify-center shrink-0">
              <FileSpreadsheet className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-extrabold leading-tight">
                Importer les Emplois du Temps depuis Excel (.XLSX / .XLS / .CSV)
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Format colonnes : <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400">Classe · Jours · Periode · Matiere · Enseignant</span> — Éditable en direct avant et après importation
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => downloadExcelImportTemplate()}
              className="px-3 py-1.5 text-xs font-bold rounded-lg border border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Modèle Excel (.xlsx)</span>
            </button>
            <button
              type="button"
              onClick={() => downloadCurrentTimetableAsXlsx(classes, schoolYear)}
              className="px-3 py-1.5 text-xs font-bold rounded-lg border border-sky-300 bg-sky-50 text-sky-800 hover:bg-sky-100 flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Exporter Emplois Actuels (.xlsx)</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {/* Source Selector Tabs */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 p-0.5 bg-slate-100 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => setInputMode('file')}
                className={`px-3 py-1.5 text-xs font-bold rounded-md flex items-center gap-1.5 cursor-pointer ${
                  inputMode === 'file'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-2xs'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Importer un fichier Excel (.xlsx / .xls / .csv)</span>
              </button>
              <button
                type="button"
                onClick={() => setInputMode('paste')}
                className={`px-3 py-1.5 text-xs font-bold rounded-md flex items-center gap-1.5 cursor-pointer ${
                  inputMode === 'paste'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-2xs'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                <ClipboardPaste className="w-3.5 h-3.5" />
                <span>Copier-Coller depuis Excel</span>
              </button>
            </div>

            {parsedResult && parsedResult.sheetNames.length > 1 && (
              <div className="flex items-center gap-2 text-xs">
                <span className="font-semibold text-slate-600 dark:text-slate-300">
                  Onglet Excel :
                </span>
                <select
                  value={parsedResult.selectedSheet}
                  onChange={(e) => handleSheetChange(e.target.value)}
                  className="px-2.5 py-1 border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-800 font-semibold text-xs"
                >
                  {parsedResult.sheetNames.map((sn) => (
                    <option key={sn} value={sn}>
                      {sn}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          {/* Upload / Paste Zone */}
          {inputMode === 'file' ? (
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragOver(true);
              }}
              onDragLeave={() => setIsDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragOver(false);
                const file = e.dataTransfer.files?.[0];
                if (file) handleFileLoad(file);
              }}
              onClick={() => fileInputRef.current?.click()}
              className={`border-2 border-dashed rounded-xl p-6 text-center cursor-pointer transition-colors ${
                isDragOver
                  ? 'border-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/30'
                  : darkMode
                  ? 'border-slate-700 bg-slate-800/40 hover:border-emerald-500'
                  : 'border-slate-300 bg-slate-50 hover:border-emerald-500 hover:bg-emerald-50/30'
              }`}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,.xls,.csv,.tsv"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) handleFileLoad(file);
                  e.target.value = '';
                }}
              />
              <Upload className="w-8 h-8 text-emerald-600 mx-auto mb-2" />
              <div className="text-sm font-bold">
                {parsedResult
                  ? `Fichier chargé : ${parsedResult.fileName} (cliquer pour changer)`
                  : 'Glissez votre fichier Excel (.xlsx, .xls, .csv) ici ou cliquez pour parcourir'}
              </div>
              <div className="text-xs text-slate-500 mt-1">
                Colonnes reconnues automatiquement : <strong>Classe</strong>,{' '}
                <strong>Jours</strong> (Dimanche–Jeudi), <strong>Periode</strong> (1–8),{' '}
                <strong>Matiere</strong>, <strong>Enseignant</strong>
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-600 dark:text-slate-300">
                  Sélectionnez vos cellules dans Excel (avec ou sans en-têtes) et collez-les ci-dessous :
                </span>
                <button
                  type="button"
                  onClick={() =>
                    handleParsePasted(
                      'Classe\tJours\tPeriode\tMatiere\tEnseignant\nPEI2\tDimanche\t1\tPhysique chimie\tMaryam\nPEI2\tLundi\t3\tBiologie\tSalma Nahari\nG7 Boys\tMercredi\t2\tChemistry\tZine\nG7 Boys\tJeudi\t4\tLibrary\tYoussif'
                    )
                  }
                  className="text-sky-700 dark:text-sky-400 font-bold hover:underline cursor-pointer"
                >
                  Charger un exemple
                </button>
              </div>
              <textarea
                rows={4}
                value={pastedText}
                onChange={(e) => handleParsePasted(e.target.value)}
                placeholder="Classe&#9;Jours&#9;Periode&#9;Matiere&#9;Enseignant&#10;PEI2&#9;Dimanche&#9;1&#9;Biologie&#9;Salma Nahari"
                className="w-full p-3 text-xs font-mono border border-slate-300 dark:border-slate-700 rounded-lg bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
              />
            </div>
          )}

          {/* Global Issues */}
          {parsedResult && parsedResult.globalIssues.length > 0 && (
            <div className="p-3 rounded-lg border border-amber-300 bg-amber-50 text-amber-900 text-xs space-y-1">
              {parsedResult.globalIssues.map((msg, i) => (
                <div key={i} className="flex items-center gap-1.5 font-semibold">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{msg}</span>
                </div>
              ))}
            </div>
          )}

          {/* Summary KPIs & Import Mode Selection */}
          {rows.length > 0 && (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                <div className="p-3 rounded-lg border border-emerald-200 bg-emerald-50/70 dark:bg-emerald-950/30 dark:border-emerald-800">
                  <div className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                    Séances valides
                  </div>
                  <div className="text-xl font-extrabold font-mono tabular-nums text-emerald-800 dark:text-emerald-200">
                    {summary.validCount}
                  </div>
                </div>
                <div className="p-3 rounded-lg border border-sky-200 bg-sky-50/70 dark:bg-sky-950/30 dark:border-sky-800">
                  <div className="text-[11px] font-semibold text-sky-700 dark:text-sky-300">
                    Classes existantes
                  </div>
                  <div className="text-xl font-extrabold font-mono tabular-nums text-sky-800 dark:text-sky-200">
                    {summary.matchedClasses.length}
                  </div>
                </div>
                <div className="p-3 rounded-lg border border-indigo-200 bg-indigo-50/70 dark:bg-indigo-950/30 dark:border-indigo-800">
                  <div className="text-[11px] font-semibold text-indigo-700 dark:text-indigo-300">
                    Nouvelles classes
                  </div>
                  <div className="text-xl font-extrabold font-mono tabular-nums text-indigo-800 dark:text-indigo-200">
                    {summary.newClasses.length}
                  </div>
                </div>
                <div className="p-3 rounded-lg border border-amber-200 bg-amber-50/70 dark:bg-amber-950/30 dark:border-amber-800">
                  <div className="text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                    Avertissements
                  </div>
                  <div className="text-xl font-extrabold font-mono tabular-nums text-amber-800 dark:text-amber-200">
                    {summary.warningCount}
                  </div>
                </div>
                <div className="p-3 rounded-lg border border-rose-200 bg-rose-50/70 dark:bg-rose-950/30 dark:border-rose-800">
                  <div className="text-[11px] font-semibold text-rose-700 dark:text-rose-300">
                    Erreurs bloquantes
                  </div>
                  <div className="text-xl font-extrabold font-mono tabular-nums text-rose-800 dark:text-rose-200">
                    {summary.errorCount}
                  </div>
                </div>
              </div>

              {/* Section configuration for brand new classes detected in Excel */}
              {summary.newClasses.length > 0 && (
                <div className="p-3.5 rounded-lg border border-indigo-200 dark:border-indigo-800 bg-indigo-50/50 dark:bg-indigo-950/20 space-y-2">
                  <div className="text-xs font-bold text-indigo-900 dark:text-indigo-200">
                    Nouvelles classes détectées dans Excel ({summary.newClasses.length}) — Vérifiez ou ajustez leur section :
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                    {summary.newClasses.map((clsName) => {
                      const defaultSec =
                        inferSectionAndCategoryForClassName(clsName).section;
                      const currentSec =
                        customSectionOverrides[clsName] || defaultSec;
                      return (
                        <div
                          key={clsName}
                          className="flex items-center justify-between gap-2 bg-white dark:bg-slate-900 border border-indigo-200 dark:border-slate-700 rounded-md px-2.5 py-1.5 text-xs"
                        >
                          <span className="font-bold truncate">{clsName}</span>
                          <select
                            value={currentSec}
                            onChange={(e) =>
                              setCustomSectionOverrides((prev) => ({
                                ...prev,
                                [clsName]: e.target.value as SectionType,
                              }))
                            }
                            className="text-[11px] border border-slate-300 dark:border-slate-600 rounded px-1.5 py-0.5 bg-slate-50 dark:bg-slate-800"
                          >
                            {(Object.keys(SECTION_LABELS) as SectionType[]).map(
                              (sec) => (
                                <option key={sec} value={sec}>
                                  {sec}
                                </option>
                              )
                            )}
                          </select>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Import Mode Choice */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                {(
                  [
                    {
                      id: 'update_classes',
                      title: 'Mettre à jour les classes importées (Recommandé)',
                      desc: 'Remplace les horaires des classes présentes dans Excel et conserve les autres classes intactes.',
                    },
                    {
                      id: 'merge_slots',
                      title: 'Fusionner créneau par créneau',
                      desc: 'Met à jour uniquement les cellules (Classe, Jour, Période) listées sans vider les autres créneaux.',
                    },
                    {
                      id: 'replace_all',
                      title: 'Remplacer tout l’emploi du temps',
                      desc: 'Remplace entièrement toutes les classes actuelles par le contenu de ce fichier Excel (annulable via Précédent).',
                    },
                  ] as const
                ).map((opt) => (
                  <label
                    key={opt.id}
                    className={`p-3 rounded-lg border cursor-pointer transition-colors ${
                      importMode === opt.id
                        ? 'border-emerald-600 bg-emerald-50/70 dark:bg-emerald-950/30 ring-1 ring-emerald-600'
                        : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    <div className="flex items-start gap-2">
                      <input
                        type="radio"
                        name="excelImportMode"
                        checked={importMode === opt.id}
                        onChange={() => setImportMode(opt.id)}
                        className="mt-0.5 accent-emerald-600"
                      />
                      <div>
                        <div className="text-xs font-bold">{opt.title}</div>
                        <div className="text-[11px] text-slate-500 mt-0.5 leading-snug">
                          {opt.desc}
                        </div>
                      </div>
                    </div>
                  </label>
                ))}
              </div>

              {/* Editable Preview Table Toolbar */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex items-center gap-2 flex-1 min-w-[220px]">
                  <div className="relative flex-1 max-w-xs">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={filterQuery}
                      onChange={(e) => setFilterQuery(e.target.value)}
                      placeholder="Filtrer (classe, matière, enseignant, jour)..."
                      className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-800"
                    />
                  </div>
                  <label className="flex items-center gap-1.5 text-xs font-semibold cursor-pointer">
                    <input
                      type="checkbox"
                      checked={showOnlyIssues}
                      onChange={(e) => setShowOnlyIssues(e.target.checked)}
                      className="accent-rose-600"
                    />
                    <span>Afficher seulement erreurs/alertes</span>
                  </label>
                </div>

                <button
                  type="button"
                  onClick={handleAddBlankRow}
                  className="px-3 py-1.5 text-xs font-bold rounded-lg bg-slate-900 text-white hover:bg-slate-800 flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Ajouter une ligne</span>
                </button>
              </div>

              {/* Live Editable Table */}
              <div className="border border-slate-200 dark:border-slate-700 rounded-lg overflow-hidden">
                <div className="max-h-[310px] overflow-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="sticky top-0 z-10 bg-slate-100 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 text-[11px] uppercase tracking-wide text-slate-600 dark:text-slate-300">
                      <tr>
                        <th className="py-2 px-2 w-10">#</th>
                        <th className="py-2 px-2">Classe</th>
                        <th className="py-2 px-2 w-32">Jours</th>
                        <th className="py-2 px-2 w-20">Période</th>
                        <th className="py-2 px-2">Matière</th>
                        <th className="py-2 px-2">Enseignant</th>
                        <th className="py-2 px-2">Statut / Validation</th>
                        <th className="py-2 px-2 w-10 text-center">Suppr.</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {filteredRows.slice(0, 250).map((row) => {
                        const hasErr = row.errors.length > 0;
                        const hasWarn = row.warnings.length > 0;
                        return (
                          <tr
                            key={row.id}
                            className={
                              hasErr
                                ? 'bg-rose-50/70 dark:bg-rose-950/30'
                                : hasWarn
                                ? 'bg-amber-50/60 dark:bg-amber-950/20'
                                : ''
                            }
                          >
                            <td className="py-1.5 px-2 font-mono text-[11px] text-slate-400">
                              {row.rowNumber}
                            </td>
                            <td className="py-1 px-1.5">
                              <input
                                type="text"
                                value={row.className}
                                onChange={(e) =>
                                  handleRowFieldEdit(row.id, 'className', e.target.value)
                                }
                                className="w-full px-2 py-1 text-xs font-semibold border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-900"
                              />
                            </td>
                            <td className="py-1 px-1.5">
                              <select
                                value={row.day}
                                onChange={(e) =>
                                  handleRowFieldEdit(row.id, 'day', e.target.value)
                                }
                                className="w-full px-1.5 py-1 text-xs font-semibold border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-900"
                              >
                                <option value="">-- Jour --</option>
                                {DAYS_OF_WEEK.map((d) => (
                                  <option key={d} value={d}>
                                    {d}
                                  </option>
                                ))}
                              </select>
                            </td>
                            <td className="py-1 px-1.5">
                              <select
                                value={Number.isFinite(row.period) ? row.period : ''}
                                onChange={(e) =>
                                  handleRowFieldEdit(row.id, 'period', e.target.value)
                                }
                                className="w-full px-1.5 py-1 text-xs font-mono font-bold border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-900"
                              >
                                <option value="">?</option>
                                {[1, 2, 3, 4, 5, 6, 7, 8].map((p) => (
                                  <option key={p} value={p}>
                                    P{p}
                                  </option>
                                ))}
                              </select>
                            </td>
                            <td className="py-1 px-1.5">
                              <input
                                type="text"
                                value={row.subject}
                                onChange={(e) =>
                                  handleRowFieldEdit(row.id, 'subject', e.target.value)
                                }
                                className="w-full px-2 py-1 text-xs border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-900"
                              />
                            </td>
                            <td className="py-1 px-1.5">
                              <input
                                type="text"
                                value={row.teacher}
                                onChange={(e) =>
                                  handleRowFieldEdit(row.id, 'teacher', e.target.value)
                                }
                                className="w-full px-2 py-1 text-xs border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-900"
                              />
                            </td>
                            <td className="py-1.5 px-2 text-[11px]">
                              {hasErr ? (
                                <span className="text-rose-700 dark:text-rose-400 font-semibold">
                                  {row.errors[0]}
                                </span>
                              ) : hasWarn ? (
                                <span className="text-amber-700 dark:text-amber-400 font-medium">
                                  {row.warnings[0]}
                                </span>
                              ) : (
                                <span className="text-emerald-700 dark:text-emerald-400 font-semibold inline-flex items-center gap-1">
                                  <CheckCircle2 className="w-3 h-3" /> OK
                                </span>
                              )}
                            </td>
                            <td className="py-1 px-1.5 text-center">
                              <button
                                type="button"
                                onClick={() => handleDeleteRow(row.id)}
                                title="Supprimer cette ligne"
                                className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                {filteredRows.length > 250 && (
                  <div className="px-3 py-1.5 bg-slate-50 dark:bg-slate-800 text-[11px] text-slate-500 border-t border-slate-200 dark:border-slate-700">
                    Affichage des 250 premières lignes sur {filteredRows.length}. Toutes les {summary.validCount} lignes valides seront importées.
                  </div>
                )}
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div
          className={`px-5 py-3.5 border-t flex flex-wrap items-center justify-between gap-3 ${
            darkMode
              ? 'bg-slate-950 border-slate-800'
              : 'bg-slate-50 border-slate-200'
          }`}
        >
          <div className="text-xs text-slate-500">
            {summary.newTeachers.length > 0 && (
              <span>
                +{summary.newTeachers.length} nouvel(le)(s) enseignant(e)(s) seront ajoutés automatiquement au répertoire.
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
            >
              Annuler
            </button>
            <button
              type="button"
              disabled={summary.validCount === 0 || isApplying}
              onClick={handleConfirmImport}
              className="px-5 py-2 text-xs font-extrabold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 rounded-lg flex items-center gap-2 shadow-xs cursor-pointer"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>
                {isApplying
                  ? 'Importation en cours...'
                  : `Importer ${summary.validCount} séance(s) et modifier dans le site`}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
