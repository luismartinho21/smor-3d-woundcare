import React, { useCallback, useEffect, useState } from 'react';
import {
  Scan,
  Users,
  BookOpen,
  Plus,
  Search,
  Database,
  TrendingDown,
  ShieldCheck,
  Calendar,
  ChevronRight,
  Edit3,
  UserPlus,
  Building2,
  FileWarning,
} from 'lucide-react';
import type {
  AnalysisResponse,
  DashboardStats,
  KnowledgeProtocol,
  Patient,
  WoundAssessmentRecord,
} from './types';
import { ArCameraScanner } from './components/ArCameraScanner';
import { AssessmentResultPanel } from './components/AssessmentResultPanel';
import { PatientCustomizeModal, type ModalConfig } from './components/PatientCustomizeModal';
import { clinicalApi } from './services/clinicalApi';

type NavSection = 'scanner' | 'patients' | 'knowledge';

function recordToAnalysisResponse(rec: WoundAssessmentRecord): AnalysisResponse {
  return {
    assessment_id: rec.id,
    saved_to_patient_record: true,
    depth_source: 'Registo Clínico 3D Guardado',
    anatomical_location: rec.anatomical_location || 'Região Anatómica',
    comorbidities: [],
    media: {
      rgb_image_url: rec.rgb_image_url,
      segmented_mask_url: rec.segmented_mask_url || rec.rgb_image_url,
      depth_heatmap_url: rec.depth_heatmap_url || rec.segmented_mask_url || rec.rgb_image_url,
      depth_map_url: rec.depth_map_url || '',
    },
    dimensions_3d: {
      length_cm: Number(rec.length_cm ?? 0),
      width_cm: Number(rec.width_cm ?? 0),
      max_depth_cm: Number(rec.max_depth_cm ?? 0),
      surface_area_cm2: Number(rec.surface_area_cm2 ?? 0),
      volume_cm3: Number(rec.volume_cm3 ?? 0),
    },
    tissue_composition: {
      total_debris_garbage_pct: Number(rec.total_debris_pct ?? 0),
      viable_healthy_tissue_pct: Number(rec.viable_tissue_pct ?? 0),
      breakdown: {
        necrotic_eschar_black_pct: Number(rec.necrotic_black_pct ?? 0),
        slough_fibrin_yellow_pct: Number(rec.slough_yellow_pct ?? 0),
        granulation_red_pct: Number(rec.granulation_red_pct ?? 0),
        epithelialization_pink_pct: Number(rec.epithelial_pink_pct ?? 0),
      },
    },
    time_scale: {
      infection_signs: rec.infection_signs || [],
      exudate_level: rec.exudate_level || 'Moderado',
      exudate_type: rec.exudate_type || 'Seroso',
      wound_edges: rec.wound_edges || 'Bem definidos',
      periwound_skin: rec.periwound_skin || 'Íntegra',
    },
    rag_matched_protocols: rec.matched_protocol ? [rec.matched_protocol] : [],
    clinical_report: {
      ai_clinical_description: rec.ai_clinical_description,
      recommended_action: rec.recommended_action || '',
      engine_mode: 'Histórico Clínico TIME + RAG',
    },
    mesh_3d: rec.mesh_preview_json || {
      vertex_count: 0,
      triangle_count: 0,
      vertices: [],
      ceiling_z: [],
      is_wound_vertex: [],
      triangles: [],
      rgb_colors: [],
      ryb_colors: [],
    },
    saved_assessment: rec,
  };
}

export const App: React.FC = () => {
  const [section, setSection] = useState<NavSection>('scanner');
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [patients, setPatients] = useState<Patient[]>([]);
  const [selectedWoundId, setSelectedWoundId] = useState<string>('');
  const [activeResult, setActiveResult] = useState<AnalysisResponse | null>(null);

  // Secção Utentes & Evolução + Modal de Personalização
  const [activePatientId, setActivePatientId] = useState<string>('');
  const [woundHistory, setWoundHistory] = useState<WoundAssessmentRecord[]>([]);
  const [patientFilter, setPatientFilter] = useState<string>('');
  const [modalConfig, setModalConfig] = useState<ModalConfig | null>(null);

  // Secção Base de Conhecimento RAG
  const [protocols, setProtocols] = useState<KnowledgeProtocol[]>([]);
  const [ragQuery, setRagQuery] = useState('');
  const [ragResults, setRagResults] = useState<KnowledgeProtocol[] | null>(null);
  const [showNewProtoForm, setShowNewProtoForm] = useState(false);
  const [protoCode, setProtoCode] = useState('');
  const [protoName, setProtoName] = useState('');
  const [protoCategory, setProtoCategory] = useState('Vascular');
  const [protoCriteria, setProtoCriteria] = useState('');
  const [protoAction, setProtoAction] = useState('');

  const refreshData = useCallback(async () => {
    const [st, pList, kb] = await Promise.all([
      clinicalApi.getStats(),
      clinicalApi.getPatients(),
      clinicalApi.getProtocols(),
    ]);
    setStats(st);
    setPatients(pList);
    if (pList.length > 0 && !activePatientId) {
      setActivePatientId(pList[0].id);
      if (pList[0].wounds[0] && !selectedWoundId) {
        setSelectedWoundId(pList[0].wounds[0].id);
      }
    }
    setProtocols(kb);
  }, [activePatientId, selectedWoundId]);

  useEffect(() => {
    refreshData().then(async () => {
      const list = await clinicalApi.getRecentAssessments(1);
      if (list.length > 0) {
        const detail = await clinicalApi.getAssessmentDetail(list[0].id);
        if (detail) {
          setActiveResult(recordToAnalysisResponse(detail));
        }
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!selectedWoundId) {
      setWoundHistory([]);
      return;
    }
    clinicalApi.getWoundAssessments(selectedWoundId).then((data) => setWoundHistory(data));
  }, [selectedWoundId]);

  const handleOpenHistoricalAssessment = async (assessmentId: string) => {
    const detail = await clinicalApi.getAssessmentDetail(assessmentId);
    if (detail) {
      setActiveResult(recordToAnalysisResponse(detail));
      setSection('scanner');
      window.scrollTo({ top: 260, behavior: 'smooth' });
    }
  };

  const handleModalSaved = async (opts?: {
    selectPatientId?: string;
    selectWoundId?: string;
    deletedPatientId?: string;
  }) => {
    const [st, pList, kb] = await Promise.all([
      clinicalApi.getStats(),
      clinicalApi.getPatients(),
      clinicalApi.getProtocols(),
    ]);
    setStats(st);
    setPatients(pList);
    setProtocols(kb);

    if (opts?.deletedPatientId) {
      const first = pList[0];
      setActivePatientId(first?.id || '');
      setSelectedWoundId(first?.wounds?.[0]?.id || '');
      return;
    }
    if (opts?.selectPatientId) {
      setActivePatientId(opts.selectPatientId);
      const pat = pList.find((x) => x.id === opts.selectPatientId);
      if (opts.selectWoundId !== undefined) {
        setSelectedWoundId(opts.selectWoundId || pat?.wounds?.[0]?.id || '');
      } else if (pat?.wounds?.[0] && !pat.wounds.some((w) => w.id === selectedWoundId)) {
        setSelectedWoundId(pat.wounds[0].id);
      }
    }
  };

  const handleRagSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ragQuery.trim()) {
      setRagResults(null);
      return;
    }
    setRagResults(await clinicalApi.searchProtocols(ragQuery.trim()));
  };

  const handleSaveProtocol = async (e: React.FormEvent) => {
    e.preventDefault();
    await clinicalApi.upsertProtocol({
      code: protoCode.trim().toUpperCase(),
      name: protoName.trim(),
      category: protoCategory.trim(),
      clinical_criteria: protoCriteria.trim(),
      recommended_protocol: protoAction.trim(),
    });
    setProtoCode('');
    setProtoName('');
    setProtoCriteria('');
    setProtoAction('');
    setShowNewProtoForm(false);
    await refreshData();
  };

  const filteredPatients = patients.filter((p) => {
    const q = patientFilter.trim().toLowerCase();
    if (!q) return true;
    return (
      p.name.toLowerCase().includes(q) ||
      p.process_number.toLowerCase().includes(q) ||
      (p.ward_bed || '').toLowerCase().includes(q) ||
      p.comorbidities.some((c) => c.toLowerCase().includes(q))
    );
  });
  const selectedPatient = patients.find((p) => p.id === activePatientId) || filteredPatients[0] || patients[0];
  const chronologicalHistory = [...woundHistory].reverse();

  return (
    <div className="min-h-screen pb-20 sm:pb-10">
      {/* Topbar Clínica */}
      <header className="sticky top-0 z-30 border-b border-slate-800/80 bg-slate-950/85 backdrop-blur-lg">
        <div className="max-w-7xl mx-auto px-4 py-3 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-cyan-400 to-teal-600 flex items-center justify-center text-slate-950 font-black text-base shadow-lg shadow-cyan-500/20">
              3D
            </div>
            <div>
              <h1 className="text-sm sm:text-base font-bold text-white tracking-tight">
                SMOR 3D • Viabilidade Tecidular & AR
              </h1>
              <p className="text-[11px] text-slate-400">
                Medição 3D Sem Contacto • % RYB (CIELAB/HSV) • RAG Protocolos DGS / SClínico
              </p>
            </div>
          </div>

          {/* Navegação Desktop */}
          <nav className="hidden md:flex items-center gap-1.5 bg-slate-900/90 p-1 rounded-xl border border-slate-800">
            <button
              type="button"
              onClick={() => setSection('scanner')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-medium transition ${
                section === 'scanner' ? 'bg-cyan-500 text-slate-950 font-semibold' : 'text-slate-300 hover:text-white'
              }`}
            >
              <Scan className="w-3.5 h-3.5" /> Scanner AR 3D
            </button>
            <button
              type="button"
              onClick={() => setSection('patients')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-medium transition ${
                section === 'patients' ? 'bg-cyan-500 text-slate-950 font-semibold' : 'text-slate-300 hover:text-white'
              }`}
            >
              <Users className="w-3.5 h-3.5" /> Utentes & Evolução ({stats?.total_patients ?? 0})
            </button>
            <button
              type="button"
              onClick={() => setSection('knowledge')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-medium transition ${
                section === 'knowledge' ? 'bg-cyan-500 text-slate-950 font-semibold' : 'text-slate-300 hover:text-white'
              }`}
            >
              <BookOpen className="w-3.5 h-3.5" /> Catálogo RAG ({protocols.length})
            </button>
          </nav>

          {/* Estado DB */}
          <div className="hidden sm:flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-900 border border-slate-800 text-[11px] text-slate-300">
            <Database className="w-3.5 h-3.5 text-cyan-400" />
            <span>
              {stats?.database_backend === 'postgresql_pgvector'
                ? 'PostgreSQL + pgvector'
                : stats?.database_backend === 'edge_mobile_pwa'
                ? 'Edge 3D + RAG Mobile'
                : 'SQLite + Vetor 1536D Ativo'}
            </span>
          </div>
        </div>
      </header>

      {/* Conteúdo Principal */}
      <main className="max-w-7xl mx-auto px-4 pt-5 space-y-5">
        {/* KPIs rápidos */}
        {stats && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="rounded-xl border border-slate-800/80 bg-slate-900/60 px-3.5 py-2.5">
              <div className="text-[11px] text-slate-400">Utentes em Vigilância</div>
              <div className="text-lg font-bold text-white">{stats.total_patients}</div>
            </div>
            <div className="rounded-xl border border-slate-800/80 bg-slate-900/60 px-3.5 py-2.5">
              <div className="text-[11px] text-slate-400">Feridas Monitorizadas</div>
              <div className="text-lg font-bold text-cyan-300">{stats.active_wounds}</div>
            </div>
            <div className="rounded-xl border border-slate-800/80 bg-slate-900/60 px-3.5 py-2.5">
              <div className="text-[11px] text-slate-400">Avaliações 3D Realizadas</div>
              <div className="text-lg font-bold text-white">{stats.total_assessments}</div>
            </div>
            <div className="rounded-xl border border-slate-800/80 bg-slate-900/60 px-3.5 py-2.5">
              <div className="text-[11px] text-slate-400">Média Tecido Desvitalizado</div>
              <div className="text-lg font-bold text-amber-300">{Number(stats.avg_debris_pct ?? 0).toFixed(1)}%</div>
            </div>
          </div>
        )}

        {/* VISTA 1: SCANNER AR 3D + RESULTADO */}
        {section === 'scanner' && (
          <div className="space-y-5">
            <ArCameraScanner
              patients={patients}
              selectedWoundId={selectedWoundId}
              onSelectWoundId={(wid) => {
                setSelectedWoundId(wid);
                const owner = patients.find((p) => p.wounds.some((w) => w.id === wid));
                if (owner) setActivePatientId(owner.id);
              }}
              onOpenNewPatient={() => setModalConfig({ type: 'create-patient' })}
              onOpenEditPatient={(p) => setModalConfig({ type: 'edit-patient', patient: p })}
              onOpenNewWound={(p) => setModalConfig({ type: 'create-wound', patient: p })}
              onAnalysisComplete={(res) => {
                setActiveResult(res);
                refreshData();
                if (selectedWoundId) {
                  clinicalApi.getWoundAssessments(selectedWoundId).then((data) => setWoundHistory(data));
                }
              }}
            />

            {activeResult && (
              <AssessmentResultPanel
                result={activeResult}
                onValidated={() => {
                  refreshData();
                }}
              />
            )}
          </div>
        )}

        {/* VISTA 2: UTENTES & EVOLUÇÃO LONGITUDINAL 3D */}
        {section === 'patients' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Lista e Pesquisa de Utentes */}
            <div className="lg:col-span-4 rounded-2xl border border-slate-800 bg-slate-900/75 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-white">Utentes ({patients.length})</h2>
                <button
                  type="button"
                  onClick={() => setModalConfig({ type: 'create-patient' })}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold text-xs shadow-md shadow-cyan-500/20 transition"
                >
                  <UserPlus className="w-3.5 h-3.5" /> + Adicionar Utente
                </button>
              </div>

              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={patientFilter}
                  onChange={(e) => setPatientFilter(e.target.value)}
                  placeholder="Procurar por nome, SNS, cama ou patologia..."
                  className="w-full rounded-xl bg-slate-950 border border-slate-800 pl-8 pr-3 py-2 text-xs text-slate-100 focus:border-cyan-400 focus:outline-none"
                />
              </div>

              {filteredPatients.length === 0 && (
                <div className="rounded-xl bg-slate-950/60 border border-slate-800 p-4 text-center text-xs text-slate-400">
                  Nenhum utente encontrado. Toque em <span className="text-cyan-300">+ Adicionar Utente</span> para criar.
                </div>
              )}

              <div className="space-y-2">
                {filteredPatients.map((p) => (
                  <div
                    key={p.id}
                    onClick={() => {
                      setActivePatientId(p.id);
                      if (p.wounds[0]) setSelectedWoundId(p.wounds[0].id);
                      else setSelectedWoundId('');
                    }}
                    className={`cursor-pointer rounded-xl p-3 border transition ${
                      selectedPatient?.id === p.id
                        ? 'bg-cyan-500/10 border-cyan-500/40'
                        : 'bg-slate-950/60 border-slate-800 hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-semibold text-sm text-white">{p.name}</div>
                        <div className="text-[11px] font-mono text-cyan-300">{p.process_number}</div>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setModalConfig({ type: 'edit-patient', patient: p });
                        }}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] shrink-0"
                        title="Personalizar ficha do utente"
                      >
                        <Edit3 className="w-3 h-3 text-cyan-400" /> Editar
                      </button>
                    </div>

                    {p.ward_bed && (
                      <div className="text-[11px] text-slate-400 mt-1 flex items-center gap-1">
                        <Building2 className="w-3 h-3 text-slate-500" /> {p.ward_bed}
                      </div>
                    )}

                    {p.comorbidities.length > 0 && (
                      <div className="flex flex-wrap gap-1 mt-2">
                        {p.comorbidities.map((c) => (
                          <span
                            key={c}
                            className="text-[10px] px-2 py-0.5 rounded-full bg-slate-900 border border-slate-800 text-slate-300"
                          >
                            {c}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>

            {/* Detalhe Personalizado do Utente, Feridas e Evolução Longitudinal */}
            <div className="lg:col-span-8 space-y-4">
              {selectedPatient ? (
                <div className="rounded-2xl border border-slate-800 bg-slate-900/75 p-4 space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-slate-800/80">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-base font-bold text-white">{selectedPatient.name}</h3>
                        <span className="text-xs font-mono px-2 py-0.5 rounded-md bg-cyan-500/15 border border-cyan-500/30 text-cyan-300">
                          {selectedPatient.process_number}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-3 text-xs text-slate-400">
                        {selectedPatient.birth_date && <span>Nasc.: {selectedPatient.birth_date}</span>}
                        {selectedPatient.ward_bed && <span>• {selectedPatient.ward_bed}</span>}
                      </div>
                      {selectedPatient.clinical_notes && (
                        <div className="inline-flex items-center gap-1.5 text-xs text-amber-200 bg-amber-500/10 border border-amber-500/30 rounded-lg px-2.5 py-1 mt-1">
                          <FileWarning className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                          <span>{selectedPatient.clinical_notes}</span>
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setModalConfig({ type: 'edit-patient', patient: selectedPatient })}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 text-xs font-semibold transition"
                      >
                        <Edit3 className="w-3.5 h-3.5 text-cyan-400" /> Personalizar Utente
                      </button>
                      <button
                        type="button"
                        onClick={() => setModalConfig({ type: 'create-wound', patient: selectedPatient })}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-cyan-500/40 bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-300 text-xs font-semibold transition"
                      >
                        <Plus className="w-3.5 h-3.5" /> + Nova Ferida
                      </button>
                    </div>
                  </div>

                  {/* Feridas do Utente (com botão de personalização individual) */}
                  <div className="space-y-2">
                    <div className="text-xs font-semibold text-slate-300">
                      Feridas Registadas ({selectedPatient.wounds.length})
                    </div>
                    {selectedPatient.wounds.length === 0 ? (
                      <div className="rounded-xl bg-slate-950/70 border border-slate-800 p-4 text-xs text-slate-400">
                        Este utente ainda não tem feridas associadas. Toque em{' '}
                        <span className="text-cyan-300">+ Nova Ferida</span> para registar.
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        {selectedPatient.wounds.map((w) => {
                          const isSelected = selectedWoundId === w.id;
                          return (
                            <div
                              key={w.id}
                              onClick={() => setSelectedWoundId(w.id)}
                              className={`cursor-pointer rounded-xl p-3 border transition flex items-start justify-between gap-2 ${
                                isSelected
                                  ? 'bg-cyan-500/15 border-cyan-400'
                                  : 'bg-slate-950 border-slate-800 hover:border-slate-700'
                              }`}
                            >
                              <div className="space-y-1">
                                <div className="text-xs font-semibold text-white">{w.anatomical_location}</div>
                                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                                  <span className="px-2 py-0.5 rounded-full bg-slate-900 border border-slate-700 text-cyan-300">
                                    {w.status || 'Ativa'}
                                  </span>
                                  <span className="text-slate-400">{w.assessment_count ?? 0} aval. 3D</span>
                                </div>
                              </div>

                              <div className="flex items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setModalConfig({ type: 'edit-wound', patient: selectedPatient, wound: w });
                                  }}
                                  className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200"
                                  title="Personalizar ferida"
                                >
                                  <Edit3 className="w-3.5 h-3.5 text-cyan-400" />
                                </button>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setSelectedWoundId(w.id);
                                    setSection('scanner');
                                  }}
                                  className="px-2 py-1 rounded-lg bg-cyan-500 text-slate-950 font-semibold text-[11px]"
                                  title="Medir esta ferida no Scanner AR"
                                >
                                  Medir 3D
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Gráfico Longitudinal de Evolução (Área 3D cm² e % Lixo) */}
                  {chronologicalHistory.length > 1 && (
                    <div className="rounded-xl bg-slate-950/85 border border-slate-800 p-3.5 space-y-2">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-cyan-300 flex items-center gap-1.5">
                          <TrendingDown className="w-4 h-4" /> Curva Longitudinal de Cicatrização 3D
                        </span>
                        <span className="text-slate-400">
                           Evolução de Área (cm²) e % Tecido Desvitalizado
                        </span>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
                        {chronologicalHistory.map((item, idx) => (
                          <div
                            key={item.id}
                            className="rounded-lg bg-slate-900/90 border border-slate-800 p-2.5 text-xs"
                          >
                            <div className="text-[10px] text-slate-400">
                              Avaliação #{idx + 1} • {new Date(item.assessed_at).toLocaleDateString('pt-PT')}
                            </div>
                            <div className="font-mono font-bold text-cyan-300 mt-0.5">
                              {item.surface_area_cm2.toFixed(2)} cm² | {item.volume_cm3.toFixed(2)} cm³
                            </div>
                            <div className="text-[11px] text-amber-300">
                              "Lixo": {item.total_debris_pct.toFixed(1)}%
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Lista Cronológica de Avaliações Fotográficas 3D */}
                  <div className="space-y-2.5">
                    {woundHistory.map((rec) => (
                      <div
                        key={rec.id}
                        className="rounded-xl bg-slate-950/80 border border-slate-800 p-3 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3"
                      >
                        <div className="flex items-center gap-3">
                          <img
                            src={rec.segmented_mask_url || rec.rgb_image_url}
                            alt="Segmentação RYB"
                            className="w-16 h-16 rounded-lg object-cover border border-slate-700 shrink-0"
                          />
                          <div className="space-y-0.5">
                            <div className="flex items-center gap-2 text-xs text-slate-400">
                              <Calendar className="w-3.5 h-3.5" />
                              {new Date(rec.assessed_at).toLocaleString('pt-PT')}
                              {rec.nurse_validated && (
                                <span className="inline-flex items-center gap-1 text-emerald-400 font-medium">
                                  <ShieldCheck className="w-3.5 h-3.5" /> Validado
                                </span>
                              )}
                            </div>
                            <div className="text-sm font-semibold text-white font-mono">
                              {rec.length_cm.toFixed(1)}×{rec.width_cm.toFixed(1)}×{rec.max_depth_cm.toFixed(2)} cm • Área:{' '}
                              {rec.surface_area_cm2.toFixed(2)} cm²
                            </div>
                            <div className="text-xs text-slate-300">
                              <span className="text-amber-300 font-medium">
                                "Lixo": {rec.total_debris_pct.toFixed(1)}%
                              </span>{' '}
                              •{' '}
                              <span className="text-emerald-300 font-medium">
                                Viável: {rec.viable_tissue_pct.toFixed(1)}%
                              </span>
                            </div>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => handleOpenHistoricalAssessment(rec.id)}
                          className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-slate-800 hover:bg-cyan-500 hover:text-slate-950 text-xs font-semibold transition shrink-0"
                        >
                          Abrir Malha 3D & SClínico <ChevronRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="rounded-2xl border border-slate-800 bg-slate-900/75 p-8 text-center space-y-3">
                  <p className="text-sm text-slate-300">Nenhum utente selecionado ou registado.</p>
                  <button
                    type="button"
                    onClick={() => setModalConfig({ type: 'create-patient' })}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-cyan-500 text-slate-950 font-bold text-xs"
                  >
                    <UserPlus className="w-4 h-4" /> + Criar Primeiro Utente
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {/* VISTA 3: CATÁLOGO DINÂMICO DE CONHECIMENTO & PESQUISA VETORIAL RAG */}
        {section === 'knowledge' && (
          <div className="space-y-4">
            <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-bold text-white">
                    Base de Conhecimento Vetorial RAG (`wound_knowledge_base` — 1536D)
                  </h2>
                  <p className="text-xs text-slate-400">
                    Catálogo sempre atualizável de protocolos DGS / EPUAP / IWGDF pesquisado automaticamente em cada avaliação 3D
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => setShowNewProtoForm((v) => !v)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-cyan-500 text-slate-950 font-semibold text-xs"
                >
                  <Plus className="w-3.5 h-3.5" /> Adicionar / Atualizar Protocolo
                </button>
              </div>

              {/* Barra de Teste Pesquisa Semântica RAG */}
              <form onSubmit={handleRagSearch} className="flex gap-2">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                  <input
                    value={ragQuery}
                    onChange={(e) => setRagQuery(e.target.value)}
                    placeholder="Testar pesquisa vetorial RAG (ex: 'úlcera plantar com hiperqueratose em diabético' ou 'escara sagrada profunda')..."
                    className="w-full rounded-xl bg-slate-950 border border-slate-700 pl-9 pr-3 py-2 text-xs text-slate-100"
                  />
                </div>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-cyan-300"
                >
                  Pesquisar Vetor
                </button>
                {ragResults && (
                  <button
                    type="button"
                    onClick={() => {
                      setRagQuery('');
                      setRagResults(null);
                    }}
                    className="px-3 py-2 rounded-xl bg-slate-900 border border-slate-800 text-xs text-slate-400"
                  >
                    Limpar
                  </button>
                )}
              </form>

              {showNewProtoForm && (
                <form
                  onSubmit={handleSaveProtocol}
                  className="rounded-xl bg-slate-950 border border-cyan-500/30 p-4 space-y-3 text-xs"
                >
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <input
                      required
                      placeholder="Código Único (ex: QUEIMADURA_2G)"
                      value={protoCode}
                      onChange={(e) => setProtoCode(e.target.value)}
                      className="rounded-lg bg-slate-900 border border-slate-700 px-3 py-2"
                    />
                    <input
                      required
                      placeholder="Nome Clínico da Ferida"
                      value={protoName}
                      onChange={(e) => setProtoName(e.target.value)}
                      className="rounded-lg bg-slate-900 border border-slate-700 px-3 py-2"
                    />
                    <input
                      required
                      placeholder="Categoria (ex: Térmica, Vascular)"
                      value={protoCategory}
                      onChange={(e) => setProtoCategory(e.target.value)}
                      className="rounded-lg bg-slate-900 border border-slate-700 px-3 py-2"
                    />
                  </div>
                  <textarea
                    required
                    rows={2}
                    placeholder="Critérios clínicos visuais e 3D para indexação vetorial..."
                    value={protoCriteria}
                    onChange={(e) => setProtoCriteria(e.target.value)}
                    className="w-full rounded-lg bg-slate-900 border border-slate-700 p-2.5"
                  />
                  <textarea
                    required
                    rows={2}
                    placeholder="Diretrizes de atuação e limpeza recomendadas (DGS / EPUAP)..."
                    value={protoAction}
                    onChange={(e) => setProtoAction(e.target.value)}
                    className="w-full rounded-lg bg-slate-900 border border-slate-700 p-2.5"
                  />
                  <button
                    type="submit"
                    className="px-4 py-2 rounded-lg bg-emerald-500 text-slate-950 font-semibold"
                  >
                    Indexar Vetor 1536D & Guardar Protocolo
                  </button>
                </form>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {(ragResults ?? protocols).map((proto) => (
                <div
                  key={proto.code}
                  className="rounded-2xl border border-slate-800 bg-slate-900/75 p-4 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-mono px-2 py-0.5 rounded-md bg-cyan-500/15 text-cyan-300 border border-cyan-500/30">
                      {proto.code}
                    </span>
                    <div className="flex items-center gap-2">
                      {proto.similarity_score !== undefined && (
                        <span className="text-[11px] font-mono text-emerald-300">
                          Similaridade: {(proto.similarity_score * 100).toFixed(0)}%
                        </span>
                      )}
                      <span className="text-[11px] text-slate-400">{proto.category}</span>
                    </div>
                  </div>
                  <h3 className="text-sm font-bold text-white">{proto.name}</h3>
                  <p className="text-xs text-slate-400 leading-relaxed">{proto.clinical_criteria}</p>
                  <div className="rounded-xl bg-slate-950/80 border border-slate-800 p-2.5 text-xs text-slate-200 leading-relaxed">
                    <span className="font-semibold text-emerald-400">Protocolo: </span>
                    {proto.recommended_protocol}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </main>

      {/* Barra de Navegação Mobile Fixa no Fundo */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 z-40 border-t border-slate-800 bg-slate-950/95 backdrop-blur-lg grid grid-cols-3 py-2 px-3">
        <button
          type="button"
          onClick={() => setSection('scanner')}
          className={`flex flex-col items-center gap-0.5 text-[11px] ${
            section === 'scanner' ? 'text-cyan-400 font-semibold' : 'text-slate-400'
          }`}
        >
          <Scan className="w-5 h-5" />
          Scanner AR
        </button>
        <button
          type="button"
          onClick={() => setSection('patients')}
          className={`flex flex-col items-center gap-0.5 text-[11px] ${
            section === 'patients' ? 'text-cyan-400 font-semibold' : 'text-slate-400'
          }`}
        >
          <Users className="w-5 h-5" />
          Utentes
        </button>
        <button
          type="button"
          onClick={() => setSection('knowledge')}
          className={`flex flex-col items-center gap-0.5 text-[11px] ${
            section === 'knowledge' ? 'text-cyan-400 font-semibold' : 'text-slate-400'
          }`}
        >
          <BookOpen className="w-5 h-5" />
          RAG DGS
        </button>
      </nav>

      {/* Modal Mobile-First para Adicionar e Personalizar Utentes e Feridas */}
      <PatientCustomizeModal
        config={modalConfig}
        protocols={protocols}
        onClose={() => setModalConfig(null)}
        onSaved={handleModalSaved}
      />
    </div>
  );
};
