import React, { useEffect, useState } from 'react';
import {
  Copy,
  Check,
  ShieldCheck,
  AlertTriangle,
  Box,
  FileText,
  BookOpen,
  Droplets,
  Activity,
} from 'lucide-react';
import type { AnalysisResponse } from '../types';
import { WoundMesh3DViewer } from './WoundMesh3DViewer';
import { clinicalApi } from '../services/clinicalApi';

interface Props {
  result: AnalysisResponse;
  onValidated?: (updatedDescription: string) => void;
}

type VisualView = 'ryb' | 'mesh3d' | 'heatmap' | 'rgb';

export const AssessmentResultPanel: React.FC<Props> = ({ result, onValidated }) => {
  const [view, setView] = useState<VisualView>('ryb');
  const [clinicalText, setClinicalText] = useState<string>(result.clinical_report.ai_clinical_description);
  const [copied, setCopied] = useState<boolean>(false);
  const [validated, setValidated] = useState<boolean>(
    Boolean(result.saved_assessment?.nurse_validated)
  );
  const [validating, setValidating] = useState<boolean>(false);

  useEffect(() => {
    setClinicalText(result.clinical_report.ai_clinical_description);
    setValidated(Boolean(result.saved_assessment?.nurse_validated));
  }, [result]);

  const dims = result.dimensions_3d;
  const tc = result.tissue_composition;
  const bd = tc.breakdown;
  const ts = result.time_scale;
  const topProto = result.rag_matched_protocols?.[0];
  const n = (v: number | undefined | null, d = 1) => Number(v ?? 0).toFixed(d);

  const handleCopySClinico = async () => {
    await navigator.clipboard.writeText(clinicalText);
    setCopied(true);
    setTimeout(() => setCopied(false), 2400);
  };

  const handleNurseValidate = async () => {
    if (!result.saved_to_patient_record) {
      setValidated(true);
      return;
    }
    setValidating(true);
    try {
      await clinicalApi.validateAssessment(result.assessment_id, clinicalText);
      setValidated(true);
      onValidated?.(clinicalText);
    } finally {
      setValidating(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Cabeçalho de Estado da Avaliação */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <span className="inline-block w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse" />
            <h3 className="text-base font-bold text-white">
              Resultado da Avaliação 3D & Viabilidade Tecidular (Escala TIME)
            </h3>
          </div>
          <p className="text-xs text-slate-400 mt-0.5">
            Localização: <span className="text-slate-200 font-medium">{result.anatomical_location}</span> • Fonte 3D:{' '}
            <span className="text-cyan-300">{result.depth_source}</span>
          </p>
        </div>

        <div className="flex items-center gap-2">
          {validated ? (
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 text-xs font-semibold">
              <ShieldCheck className="w-4 h-4" /> Validado pela Enfermagem
            </span>
          ) : (
            <button
              type="button"
              disabled={validating}
              onClick={handleNurseValidate}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/40 text-cyan-300 text-xs font-semibold transition"
            >
              <ShieldCheck className="w-4 h-4" />
              {validating ? 'A validar...' : 'Confirmar / Validar (Active Learning)'}
            </button>
          )}
        </div>
      </div>

      {/* Grelha Principal: Visualizador 2D/3D à esquerda + Métricas 3D e % RYB à direita */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Coluna Visual (7 colunas) */}
        <div className="lg:col-span-7 rounded-2xl border border-slate-800 bg-slate-900/75 p-3.5 space-y-3">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 bg-slate-950/90 p-1.5 rounded-xl border border-slate-800 text-xs">
            <button
              type="button"
              onClick={() => setView('ryb')}
              className={`py-1.5 px-2 rounded-lg font-medium transition ${
                view === 'ryb' ? 'bg-cyan-500 text-slate-950 font-semibold' : 'text-slate-300 hover:bg-slate-900'
              }`}
            >
              Mapa RYB ("Lixo")
            </button>
            <button
              type="button"
              onClick={() => setView('mesh3d')}
              className={`py-1.5 px-2 rounded-lg font-medium flex items-center justify-center gap-1 transition ${
                view === 'mesh3d' ? 'bg-cyan-500 text-slate-950 font-semibold' : 'text-slate-300 hover:bg-slate-900'
              }`}
            >
              <Box className="w-3.5 h-3.5" /> Malha 3D Viva
            </button>
            <button
              type="button"
              onClick={() => setView('heatmap')}
              className={`py-1.5 px-2 rounded-lg font-medium transition ${
                view === 'heatmap' ? 'bg-cyan-500 text-slate-950 font-semibold' : 'text-slate-300 hover:bg-slate-900'
              }`}
            >
              Mapa Profundidade
            </button>
            <button
              type="button"
              onClick={() => setView('rgb')}
              className={`py-1.5 px-2 rounded-lg font-medium transition ${
                view === 'rgb' ? 'bg-cyan-500 text-slate-950 font-semibold' : 'text-slate-300 hover:bg-slate-900'
              }`}
            >
              Foto RGB Original
            </button>
          </div>

          {view === 'mesh3d' ? (
            <WoundMesh3DViewer mesh={result.mesh_3d} maxDepthCm={dims.max_depth_cm} />
          ) : (
            <div className="relative rounded-2xl overflow-hidden border border-slate-800 bg-slate-950 aspect-[4/3] flex items-center justify-center">
              <img
                src={
                  view === 'ryb'
                    ? result.media.segmented_mask_url
                    : view === 'heatmap'
                    ? result.media.depth_heatmap_url
                    : result.media.rgb_image_url
                }
                alt="Visualização diagnóstica da ferida"
                className="w-full h-full object-contain"
              />
            </div>
          )}

          {/* Legenda Clínica RYB */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1 text-[11px]">
            <div className="flex items-center gap-2 rounded-lg bg-slate-950/70 px-2.5 py-1.5 border border-slate-800">
              <span className="w-3 h-3 rounded-full bg-zinc-800 border border-slate-500 shrink-0" />
              <span className="text-slate-300">Necrose / Escara</span>
            </div>
            <div className="flex items-center gap-2 rounded-lg bg-slate-950/70 px-2.5 py-1.5 border border-slate-800">
              <span className="w-3 h-3 rounded-full bg-amber-400 shrink-0" />
              <span className="text-slate-300">Fibrina / Esfacelo</span>
            </div>
            <div className="flex items-center gap-2 rounded-lg bg-slate-950/70 px-2.5 py-1.5 border border-slate-800">
              <span className="w-3 h-3 rounded-full bg-rose-600 shrink-0" />
              <span className="text-slate-300">Granulação Viável</span>
            </div>
            <div className="flex items-center gap-2 rounded-lg bg-slate-950/70 px-2.5 py-1.5 border border-slate-800">
              <span className="w-3 h-3 rounded-full bg-pink-300 shrink-0" />
              <span className="text-slate-300">Epitelização Nova</span>
            </div>
          </div>
        </div>

        {/* Coluna de Métricas 3D & Percentagens de Tecido (5 colunas) */}
        <div className="lg:col-span-5 space-y-4">
          {/* Cartão Dimensões 3D */}
          <div className="rounded-2xl border border-slate-800 bg-slate-900/75 p-4 space-y-3">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-cyan-400 flex items-center gap-1.5">
              <Activity className="w-4 h-4" /> Medições 3D Reais (Sem Contacto)
            </h4>

            <div className="rounded-xl bg-slate-950/80 border border-slate-800 p-3 text-center">
              <div className="text-[11px] text-slate-400">Extensão Linear 3D (Comp. × Larg. × Prof. Máx.)</div>
              <div className="text-xl font-bold font-mono text-white mt-0.5">
                {n(dims.length_cm, 1)} × {n(dims.width_cm, 1)} × {n(dims.max_depth_cm, 2)}{' '}
                <span className="text-xs font-normal text-cyan-300">cm</span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div className="rounded-xl bg-slate-950/80 border border-slate-800 p-3">
                <div className="text-[11px] text-slate-400">Área Superfície 3D (Delaunay)</div>
                <div className="text-lg font-bold font-mono text-cyan-300 mt-0.5">
                  {n(dims.surface_area_cm2, 2)} <span className="text-xs font-normal">cm²</span>
                </div>
              </div>
              <div className="rounded-xl bg-slate-950/80 border border-slate-800 p-3">
                <div className="text-[11px] text-slate-400">Volume Cavitário 3D</div>
                <div className="text-lg font-bold font-mono text-indigo-300 mt-0.5">
                  {n(dims.volume_cm3, 2)} <span className="text-xs font-normal">cm³</span>
                </div>
              </div>
            </div>
          </div>

          {/* Cartão Índice de "Lixo" vs Tecido Limpo */}
          <div className="rounded-2xl border border-slate-800 bg-slate-900/75 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-amber-300">
                T — Tecido Desvitalizado ("Lixo") vs Viável
              </h4>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 p-2.5">
                <div className="text-[11px] text-amber-200/80">Tecido Desvitalizado ("Lixo")</div>
                <div className="text-xl font-bold font-mono text-amber-300">
                  {n(tc.total_debris_garbage_pct, 1)}%
                </div>
                <div className="text-[10px] text-amber-200/70">Necrose + Fibrina (Limpar)</div>
              </div>

              <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/30 p-2.5">
                <div className="text-[11px] text-emerald-200/80">Tecido Viável Saudável</div>
                <div className="text-xl font-bold font-mono text-emerald-300">
                  {n(tc.viable_healthy_tissue_pct, 1)}%
                </div>
                <div className="text-[10px] text-emerald-200/70">Granulação + Epitelização</div>
              </div>
            </div>

            {/* Barra empilhada 100% */}
            <div className="h-3.5 w-full rounded-full overflow-hidden flex bg-slate-950 border border-slate-800">
              <div
                style={{ width: `${bd.necrotic_eschar_black_pct ?? 0}%` }}
                className="bg-zinc-700"
                title={`Necrose: ${n(bd.necrotic_eschar_black_pct)}%`}
              />
              <div
                style={{ width: `${bd.slough_fibrin_yellow_pct ?? 0}%` }}
                className="bg-amber-400"
                title={`Fibrina: ${n(bd.slough_fibrin_yellow_pct)}%`}
              />
              <div
                style={{ width: `${bd.granulation_red_pct ?? 0}%` }}
                className="bg-rose-600"
                title={`Granulação: ${n(bd.granulation_red_pct)}%`}
              />
              <div
                style={{ width: `${bd.epithelialization_pink_pct ?? 0}%` }}
                className="bg-pink-300"
                title={`Epitelização: ${n(bd.epithelialization_pink_pct)}%`}
              />
            </div>

            <div className="space-y-1.5 text-xs pt-1">
              <div className="flex justify-between">
                <span className="text-slate-300">⚫ Necrose / Escara:</span>
                <span className="font-mono font-semibold text-slate-100">{n(bd.necrotic_eschar_black_pct)}%</span>
              </div>
              <div className="flex justify-between">
                <span className="text-amber-200">🟡 Fibrina / Esfacelo:</span>
                <span className="font-mono font-semibold text-amber-300">{n(bd.slough_fibrin_yellow_pct)}%</span>
              </div>
              <div className="flex justify-between">
                <span className="text-rose-300">🔴 Granulação Vascularizada:</span>
                <span className="font-mono font-semibold text-rose-400">{n(bd.granulation_red_pct)}%</span>
              </div>
              <div className="flex justify-between">
                <span className="text-pink-200">🌸 Epitelização nos Bordos:</span>
                <span className="font-mono font-semibold text-pink-300">{n(bd.epithelialization_pink_pct)}%</span>
              </div>
            </div>
          </div>

          {/* Cartão I, M, E (Escala TIME) */}
          <div className="rounded-2xl border border-slate-800 bg-slate-900/75 p-4 space-y-2.5 text-xs">
            <h4 className="font-semibold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
              <Droplets className="w-4 h-4 text-cyan-400" /> Parâmetros I • M • E (Escala TIME)
            </h4>
            <div className="flex justify-between gap-2">
              <span className="text-slate-400">M — Humidade / Exsudado:</span>
              <span className="text-slate-100 font-medium">
                {ts.exudate_level} ({ts.exudate_type})
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-400">E — Bordos da Ferida:</span>
              <span className="text-slate-100 font-medium text-right">{ts.wound_edges}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-400">E — Pele Perilesional:</span>
              <span className="text-slate-100 font-medium">{ts.periwound_skin}</span>
            </div>
            {ts.infection_signs.length > 0 && (
              <div className="pt-1 flex flex-wrap gap-1.5">
                {ts.infection_signs.map((sign) => (
                  <span
                    key={sign}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-500/15 border border-rose-500/30 text-rose-300 text-[11px]"
                  >
                    <AlertTriangle className="w-3 h-3" /> {sign}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Secção Inferior: Descrição Clínica SClínico + Protocolo RAG DGS/EPUAP */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-7 rounded-2xl border border-cyan-500/30 bg-slate-900/85 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-sm font-semibold text-white flex items-center gap-2">
              <FileText className="w-4 h-4 text-cyan-400" />
              Descrição Clínica Automática (Pronta a copiar para o SClínico)
            </h4>

            <button
              type="button"
              onClick={handleCopySClinico}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold text-xs transition shadow-md shadow-cyan-500/20"
            >
              {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? 'Copiado para o SClínico!' : 'Copiar Diário de Enfermagem'}
            </button>
          </div>

          <textarea
            rows={5}
            value={clinicalText}
            onChange={(e) => setClinicalText(e.target.value)}
            className="w-full rounded-xl bg-slate-950/90 border border-slate-700/80 p-3 text-xs sm:text-sm text-slate-100 leading-relaxed focus:border-cyan-400 focus:outline-none"
          />

          <div className="text-[11px] text-slate-400 flex items-center justify-between">
            <span>Motor: {result.clinical_report.engine_mode}</span>
            <span>Pode editar livremente o registo antes de validar ou colar no SClínico.</span>
          </div>
        </div>

        {/* Protocolo RAG Associado */}
        <div className="lg:col-span-5 rounded-2xl border border-slate-800 bg-slate-900/80 p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-sm font-semibold text-white flex items-center gap-2">
              <BookOpen className="w-4 h-4 text-emerald-400" />
              Diretriz RAG (DGS / EPUAP)
            </h4>
            {topProto?.similarity_score && (
              <span className="text-[11px] font-mono px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-300">
                Score RAG: {(topProto.similarity_score * 100).toFixed(0)}%
              </span>
            )}
          </div>

          {topProto ? (
            <>
              <div className="text-xs font-semibold text-cyan-300">
                [{topProto.code}] {topProto.name}
              </div>
              <p className="text-xs text-slate-300 leading-relaxed bg-slate-950/70 rounded-xl p-3 border border-slate-800">
                {topProto.recommended_protocol}
              </p>
            </>
          ) : (
            <p className="text-xs text-slate-400">{result.clinical_report.recommended_action}</p>
          )}
        </div>
      </div>
    </div>
  );
};
