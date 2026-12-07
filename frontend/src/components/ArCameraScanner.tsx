import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  Upload,
  Sparkles,
  Crosshair,
  RefreshCw,
  Loader2,
  Sliders,
  CheckCircle2,
  UserPlus,
  Edit3,
  Plus,
} from 'lucide-react';
import type { AnalysisResponse, Patient } from '../types';
import { clinicalApi } from '../services/clinicalApi';

interface Props {
  patients: Patient[];
  selectedWoundId: string;
  onSelectWoundId: (id: string) => void;
  onAnalysisComplete: (result: AnalysisResponse) => void;
  onOpenNewPatient?: () => void;
  onOpenEditPatient?: (patient: Patient) => void;
  onOpenNewWound?: (patient: Patient) => void;
}

type CaptureTab = 'demo' | 'camera' | 'upload';

const DEMO_PRESETS = [
  {
    id: 'ulcera_venosa',
    title: 'Úlcera Venosa Maleolar',
    subtitle: 'Terço inferior da perna • ~62% "Lixo" (Fibrina + Necrose) • ~0.4 cm prof.',
    badge: 'Caso Exemplo SClínico',
    accent: 'from-amber-500/20 to-rose-500/20 border-amber-500/40',
  },
  {
    id: 'upp_cat_iii',
    title: 'Úlcera por Pressão — Cat. III',
    subtitle: 'Região Sagrada • Cratera cavitária ~0.9 cm prof. • Necrose + Esfacelo',
    badge: 'EPUAP Cat. III',
    accent: 'from-rose-500/20 to-purple-500/20 border-rose-500/40',
  },
  {
    id: 'pe_diabetico',
    title: 'Pé Diabético — Grau 2',
    subtitle: '1.º Metatarso Plantar • Hiperqueratose perilesional + Cavidade central',
    badge: 'IWGDF Grau 2',
    accent: 'from-orange-500/20 to-cyan-500/20 border-orange-500/40',
  },
  {
    id: 'ferida_epitelizacao',
    title: 'Ferida em Granulação / Epitelização',
    subtitle: 'Fase de resolução • >85% Tecido Viável (Vermelho + Rosa nacarado)',
    badge: 'Fase Limpa',
    accent: 'from-emerald-500/20 to-pink-500/20 border-emerald-500/40',
  },
];

export const ArCameraScanner: React.FC<Props> = ({
  patients,
  selectedWoundId,
  onSelectWoundId,
  onAnalysisComplete,
  onOpenNewPatient,
  onOpenEditPatient,
  onOpenNewWound,
}) => {
  const [tab, setTab] = useState<CaptureTab>('demo');
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  // Estado Câmara WebRTC AR
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [cameraActive, setCameraActive] = useState<boolean>(false);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [cameraDistCm, setCameraDistCm] = useState<number>(22);
  const [estimatedCraterMm, setEstimatedCraterMm] = useState<number>(4.5);
  const [roiRadiusPct, setRoiRadiusPct] = useState<number>(34);

  // Estado Upload RGB + Depth
  const [rgbFile, setRgbFile] = useState<File | null>(null);
  const [rgbPreview, setRgbPreview] = useState<string | null>(null);
  const [depthFile, setDepthFile] = useState<File | null>(null);
  const [customLocation, setCustomLocation] = useState<string>('Terço Inferior da Perna Direita');
  const [showIntrinsics, setShowIntrinsics] = useState<boolean>(false);
  const [fx, setFx] = useState<string>('');
  const [fy, setFy] = useState<string>('');
  const [cx, setCx] = useState<string>('');
  const [cy, setCy] = useState<string>('');

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  };

  const startCamera = async (mode: 'environment' | 'user' = facingMode) => {
    setError(null);
    stopCamera();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: mode },
          width: { ideal: 1280 },
          height: { ideal: 960 },
        },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setCameraActive(true);
    } catch (err) {
      setError(
        'Não foi possível aceder à câmara neste dispositivo/permissão. Pode usar o Simulador AR LiDAR ou o Upload RGB-D.'
      );
    }
  };

  useEffect(() => {
    if (tab === 'camera') {
      startCamera(facingMode);
    } else {
      stopCamera();
    }
    return () => stopCamera();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab]);

  const handleRunDemo = async (presetId: string) => {
    setLoading(true);
    setError(null);
    try {
      const data = await clinicalApi.analyzeDemoPreset(presetId, selectedWoundId || undefined);
      onAnalysisComplete(data);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Erro inesperado.');
    } finally {
      setLoading(false);
    }
  };

  const handleCaptureCameraFrame = async () => {
    if (!videoRef.current) return;
    setLoading(true);
    setError(null);
    try {
      const video = videoRef.current;
      const canvas = document.createElement('canvas');
      canvas.width = video.videoWidth || 640;
      canvas.height = video.videoHeight || 480;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Erro ao inicializar buffer de captura.');
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

      const blob: Blob = await new Promise((resolve, reject) =>
        canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Falha ao codificar JPEG'))), 'image/jpeg', 0.92)
      );

      const data = await clinicalApi.analyzeImageBlob({
        rgbBlob: blob,
        woundId: selectedWoundId || undefined,
        anatomicalLocation: customLocation,
        cameraDistanceCm: cameraDistCm,
        estimatedCraterMm: estimatedCraterMm,
        roiHint: {
          cx: 0.5,
          cy: 0.5,
          rx: roiRadiusPct / 100,
          ry: roiRadiusPct / 100,
        },
      });
      onAnalysisComplete(data);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Erro ao analisar frame AR.');
    } finally {
      setLoading(false);
    }
  };

  const handleUploadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rgbFile) {
      setError('Selecione uma fotografia RGB da ferida.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const data = await clinicalApi.analyzeImageBlob({
        rgbBlob: rgbFile,
        depthFile,
        woundId: selectedWoundId || undefined,
        anatomicalLocation: customLocation,
        cameraDistanceCm: cameraDistCm,
        estimatedCraterMm: estimatedCraterMm,
        fx,
        fy,
        cx,
        cy,
      });
      onAnalysisComplete(data);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Erro no processamento.');
    } finally {
      setLoading(false);
    }
  };

  const allWoundOptions = patients.flatMap((p) =>
    p.wounds.map((w) => ({
      woundId: w.id,
      patientId: p.id,
      label: `${p.name} (${p.process_number}) — ${w.anatomical_location}`,
    }))
  );

  const matchedPatient =
    patients.find((p) => p.wounds.some((w) => w.id === selectedWoundId)) || patients[0] || null;

  return (
    <div className="rounded-2xl border border-slate-800/90 bg-slate-900/75 backdrop-blur-md p-4 sm:p-5 space-y-4 shadow-xl">
      {/* Associação e Gestão Rápida de Utente / Ferida Ativa */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-3 border-b border-slate-800/80">
        <div>
          <h2 className="text-base font-semibold text-white flex items-center gap-2">
            <Crosshair className="w-4 h-4 text-cyan-400" />
            Aquisição RGB-D sem Contacto (AR 3D)
          </h2>
          <p className="text-xs text-slate-400">
            Captura sincronizada de imagem + matriz de profundidade milimétrica e segmentação CIELAB/HSV
          </p>
        </div>

        <div className="lg:w-[430px] space-y-2">
          <div className="flex items-center justify-between">
            <label className="block text-[11px] uppercase tracking-wider text-slate-400">
              Utente / Ferida Selecionada (SClínico)
            </label>
          </div>
          <select
            value={selectedWoundId}
            onChange={(e) => onSelectWoundId(e.target.value)}
            className="w-full rounded-xl bg-slate-950 border border-slate-700/80 px-3 py-2 text-xs text-slate-100 focus:border-cyan-400 focus:outline-none"
          >
            <option value="">Avaliação Avulsa (Sem guardar no histórico)</option>
            {allWoundOptions.map((opt) => (
              <option key={opt.woundId} value={opt.woundId}>
                {opt.label}
              </option>
            ))}
          </select>

          {/* Ações diretas de Adição e Personalização de Utentes no próprio Scanner */}
          <div className="flex flex-wrap items-center gap-1.5">
            {onOpenNewPatient && (
              <button
                type="button"
                onClick={onOpenNewPatient}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-500/40 text-cyan-200 text-[11px] font-semibold transition"
              >
                <UserPlus className="w-3.5 h-3.5" /> + Novo Utente
              </button>
            )}
            {matchedPatient && onOpenEditPatient && (
              <button
                type="button"
                onClick={() => onOpenEditPatient(matchedPatient)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-[11px] font-medium transition"
              >
                <Edit3 className="w-3.5 h-3.5 text-cyan-400" /> Personalizar Utente
              </button>
            )}
            {matchedPatient && onOpenNewWound && (
              <button
                type="button"
                onClick={() => onOpenNewWound(matchedPatient)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-[11px] font-medium transition"
              >
                <Plus className="w-3.5 h-3.5 text-emerald-400" /> + Ferida
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Seletor de Modo de Aquisição */}
      <div className="grid grid-cols-3 gap-2 bg-slate-950/80 p-1.5 rounded-xl border border-slate-800">
        <button
          type="button"
          onClick={() => setTab('demo')}
          className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded-lg text-xs font-medium transition ${
            tab === 'demo'
              ? 'bg-cyan-500 text-slate-950 shadow-md shadow-cyan-500/20 font-semibold'
              : 'text-slate-300 hover:bg-slate-900'
          }`}
        >
          <Sparkles className="w-3.5 h-3.5" />
          <span>Simulador LiDAR</span>
        </button>

        <button
          type="button"
          onClick={() => setTab('camera')}
          className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded-lg text-xs font-medium transition ${
            tab === 'camera'
              ? 'bg-cyan-500 text-slate-950 shadow-md shadow-cyan-500/20 font-semibold'
              : 'text-slate-300 hover:bg-slate-900'
          }`}
        >
          <Camera className="w-3.5 h-3.5" />
          <span>Câmara AR Viva</span>
        </button>

        <button
          type="button"
          onClick={() => setTab('upload')}
          className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded-lg text-xs font-medium transition ${
            tab === 'upload'
              ? 'bg-cyan-500 text-slate-950 shadow-md shadow-cyan-500/20 font-semibold'
              : 'text-slate-300 hover:bg-slate-900'
          }`}
        >
          <Upload className="w-3.5 h-3.5" />
          <span>Upload RGB-D</span>
        </button>
      </div>

      {error && (
        <div className="rounded-xl bg-rose-950/60 border border-rose-500/40 px-3.5 py-2.5 text-xs text-rose-200">
          {error}
        </div>
      )}

      {/* MODO 1: SIMULADOR AR LIDAR DE CASOS CLÍNICOS REAIS */}
      {tab === 'demo' && (
        <div className="space-y-3">
          <div className="text-xs text-slate-300 bg-slate-950/60 border border-slate-800/80 rounded-xl p-3">
            Selecione um cenário clínico para gerar um par sincronizado{' '}
            <span className="text-cyan-300 font-medium">Frame RGB + Depth Map LiDAR 16-bit (mm)</span> e executar todo o
            cálculo 3D (Delaunay + Teto da Pele Saudável + % RYB + SClínico) em tempo real:
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {DEMO_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                disabled={loading}
                onClick={() => handleRunDemo(preset.id)}
                className={`text-left rounded-xl border bg-gradient-to-br ${preset.accent} p-3.5 hover:scale-[1.01] active:scale-[0.99] transition disabled:opacity-50`}
              >
                <div className="flex items-center justify-between gap-2 mb-1">
                  <span className="font-semibold text-sm text-white">{preset.title}</span>
                  <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-slate-950/80 text-cyan-300 border border-cyan-500/30">
                    {preset.badge}
                  </span>
                </div>
                <p className="text-xs text-slate-300 leading-relaxed">{preset.subtitle}</p>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* MODO 2: CÂMARA AR AO VIVO */}
      {tab === 'camera' && (
        <div className="space-y-3">
          <div className="relative rounded-2xl overflow-hidden bg-black aspect-[4/3] border border-cyan-500/30">
            <video ref={videoRef} playsInline muted className="w-full h-full object-cover" />

            {/* Grelha de pontos infravermelhos AR LiDAR/ToF simulada sobre o visor */}
            <div
              className="pointer-events-none absolute inset-0 opacity-40"
              style={{
                backgroundImage: 'radial-gradient(#22d3ee 1.15px, transparent 1.15px)',
                backgroundSize: '22px 22px',
              }}
            />

            {/* Feixe laser AR */}
            <div className="pointer-events-none absolute inset-x-0 h-16 bg-gradient-to-b from-transparent via-cyan-400/20 to-transparent ar-scan-beam" />

            {/* Mira ROI Elíptica */}
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <div
                style={{
                  width: `${roiRadiusPct * 2}%`,
                  height: `${roiRadiusPct * 1.65}%`,
                }}
                className="rounded-full border-2 border-dashed border-cyan-400 shadow-[0_0_25px_rgba(34,211,238,0.35)] flex items-center justify-center"
              >
                <div className="w-3 h-3 rounded-full border border-cyan-300 bg-cyan-400/30" />
              </div>
            </div>

            {/* Telemetria AR no topo do visor */}
            <div className="absolute top-3 inset-x-3 flex items-center justify-between text-[11px]">
              <span className="px-2.5 py-1 rounded-full bg-slate-950/80 border border-cyan-500/40 text-cyan-300 font-mono">
                {cameraActive ? `AR ATIVO • Z=${cameraDistCm}.0 cm` : 'A iniciar sensor...'}
              </span>
              <button
                type="button"
                onClick={() => {
                  const next = facingMode === 'environment' ? 'user' : 'environment';
                  setFacingMode(next);
                  startCamera(next);
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-slate-950/80 border border-slate-700 text-slate-200"
              >
                <RefreshCw className="w-3 h-3" /> Virar Câmara
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-slate-950/70 p-3 rounded-xl border border-slate-800 text-xs">
            <div>
              <label className="flex justify-between text-slate-400 mb-1">
                <span>Distância Câmara-Pele (Z):</span>
                <span className="font-mono text-cyan-300">{cameraDistCm} cm</span>
              </label>
              <input
                type="range"
                min={12}
                max={40}
                value={cameraDistCm}
                onChange={(e) => setCameraDistCm(Number(e.target.value))}
                className="w-full accent-cyan-400"
              />
            </div>
            <div>
              <label className="flex justify-between text-slate-400 mb-1">
                <span>Abertura Mira ROI:</span>
                <span className="font-mono text-cyan-300">{roiRadiusPct}%</span>
              </label>
              <input
                type="range"
                min={18}
                max={46}
                value={roiRadiusPct}
                onChange={(e) => setRoiRadiusPct(Number(e.target.value))}
                className="w-full accent-cyan-400"
              />
            </div>
            <div>
              <label className="flex justify-between text-slate-400 mb-1">
                <span>Escala Relevo Monocular:</span>
                <span className="font-mono text-cyan-300">{estimatedCraterMm.toFixed(1)} mm</span>
              </label>
              <input
                type="range"
                min={1}
                max={15}
                step={0.5}
                value={estimatedCraterMm}
                onChange={(e) => setEstimatedCraterMm(Number(e.target.value))}
                className="w-full accent-cyan-400"
              />
            </div>
          </div>

          <button
            type="button"
            disabled={!cameraActive || loading}
            onClick={handleCaptureCameraFrame}
            className="w-full py-3 rounded-xl bg-gradient-to-r from-cyan-500 to-teal-400 text-slate-950 font-semibold text-sm shadow-lg shadow-cyan-500/20 hover:brightness-110 transition disabled:opacity-50 flex items-center justify-center gap-2"
          >
            <Camera className="w-4 h-4" />
            Capturar Frame AR + Medir Ferida 3D Sem Contacto
          </button>
        </div>
      )}

      {/* MODO 3: UPLOAD FICHEIROS RGB + DEPTH MAP (.NPY / 16-BIT PNG) */}
      {tab === 'upload' && (
        <form onSubmit={handleUploadSubmit} className="space-y-3 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="flex flex-col items-center justify-center border-2 border-dashed border-slate-700 hover:border-cyan-500/60 rounded-xl p-4 cursor-pointer bg-slate-950/60 transition">
              <input
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0] || null;
                  setRgbFile(f);
                  setRgbPreview(f ? URL.createObjectURL(f) : null);
                }}
              />
              {rgbPreview ? (
                <img src={rgbPreview} alt="Pré-visualização RGB" className="h-28 object-contain rounded-lg mb-2" />
              ) : (
                <Upload className="w-6 h-6 text-cyan-400 mb-1.5" />
              )}
              <span className="font-medium text-slate-200">
                {rgbFile ? rgbFile.name : '1. Selecionar Foto RGB da Ferida *'}
              </span>
              <span className="text-[11px] text-slate-400 mt-0.5">JPEG / PNG / WebP</span>
            </label>

            <label className="flex flex-col items-center justify-center border-2 border-dashed border-slate-700 hover:border-cyan-500/60 rounded-xl p-4 cursor-pointer bg-slate-950/60 transition">
              <input
                type="file"
                accept=".npy,.png,image/png"
                className="hidden"
                onChange={(e) => setDepthFile(e.target.files?.[0] || null)}
              />
              <CheckCircle2
                className={`w-6 h-6 mb-1.5 ${depthFile ? 'text-emerald-400' : 'text-slate-500'}`}
              />
              <span className="font-medium text-slate-200 text-center">
                {depthFile ? depthFile.name : '2. Depth Map LiDAR (Opcional)'}
              </span>
              <span className="text-[11px] text-slate-400 mt-0.5 text-center">
                Matriz .npy (mm) ou 16-bit PNG (se omitido, usa reconstrução monocular)
              </span>
            </label>
          </div>

          {!selectedWoundId && (
            <div>
              <label className="block text-slate-400 mb-1">Localização Anatómica:</label>
              <input
                type="text"
                value={customLocation}
                onChange={(e) => setCustomLocation(e.target.value)}
                className="w-full rounded-xl bg-slate-950 border border-slate-700 px-3 py-2 text-slate-100"
                placeholder="Ex: Região Sagrada, Maléolo Medial..."
              />
            </div>
          )}

          <div>
            <button
              type="button"
              onClick={() => setShowIntrinsics((v) => !v)}
              className="inline-flex items-center gap-1.5 text-cyan-400 hover:underline"
            >
              <Sliders className="w-3.5 h-3.5" />
              {showIntrinsics
                ? 'Ocultar calibração intrínseca da câmara (fx, fy, cx, cy)'
                : 'Configurar matriz intrínseca ARCore/ARKit ou distância (Opcional)'}
            </button>

            {showIntrinsics && (
              <div className="mt-2 grid grid-cols-2 sm:grid-cols-5 gap-2 bg-slate-950/80 p-3 rounded-xl border border-slate-800">
                <div>
                  <label className="text-slate-400 block mb-1">Distância (cm)</label>
                  <input
                    type="number"
                    value={cameraDistCm}
                    onChange={(e) => setCameraDistCm(Number(e.target.value))}
                    className="w-full rounded-lg bg-slate-900 border border-slate-700 px-2 py-1.5"
                  />
                </div>
                <div>
                  <label className="text-slate-400 block mb-1">fx (px)</label>
                  <input
                    type="number"
                    placeholder="Auto"
                    value={fx}
                    onChange={(e) => setFx(e.target.value)}
                    className="w-full rounded-lg bg-slate-900 border border-slate-700 px-2 py-1.5"
                  />
                </div>
                <div>
                  <label className="text-slate-400 block mb-1">fy (px)</label>
                  <input
                    type="number"
                    placeholder="Auto"
                    value={fy}
                    onChange={(e) => setFy(e.target.value)}
                    className="w-full rounded-lg bg-slate-900 border border-slate-700 px-2 py-1.5"
                  />
                </div>
                <div>
                  <label className="text-slate-400 block mb-1">cx (px)</label>
                  <input
                    type="number"
                    placeholder="Auto"
                    value={cx}
                    onChange={(e) => setCx(e.target.value)}
                    className="w-full rounded-lg bg-slate-900 border border-slate-700 px-2 py-1.5"
                  />
                </div>
                <div>
                  <label className="text-slate-400 block mb-1">cy (px)</label>
                  <input
                    type="number"
                    placeholder="Auto"
                    value={cy}
                    onChange={(e) => setCy(e.target.value)}
                    className="w-full rounded-lg bg-slate-900 border border-slate-700 px-2 py-1.5"
                  />
                </div>
              </div>
            )}
          </div>

          <button
            type="submit"
            disabled={loading || !rgbFile}
            className="w-full py-3 rounded-xl bg-gradient-to-r from-cyan-500 to-teal-400 text-slate-950 font-semibold text-sm shadow-lg shadow-cyan-500/20 hover:brightness-110 transition disabled:opacity-50"
          >
            Executar Segmentação 3D + Cálculo RYB/TIME + SClínico
          </button>
        </form>
      )}

      {loading && (
        <div className="flex items-center justify-center gap-2.5 py-3 rounded-xl bg-cyan-950/40 border border-cyan-500/30 text-cyan-300 text-xs">
          <Loader2 className="w-4 h-4 animate-spin" />
          <span>
            A projetar nuvem de pontos 3D, triangular malha Delaunay, segmentar CIELAB/HSV e consultar protocolos RAG...
          </span>
        </div>
      )}
    </div>
  );
};
