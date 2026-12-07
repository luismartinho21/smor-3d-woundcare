import type {
  AnalysisResponse,
  DashboardStats,
  KnowledgeProtocol,
  Patient,
  PatientUpsertInput,
  PatientWound,
  WoundAssessmentRecord,
  WoundUpsertInput,
} from '../types';
import {
  INITIAL_PROTOCOLS_CLIENT,
  generateSyntheticDemoInBrowser,
  runFullAnalysisInBrowser,
  searchProtocolsClient,
} from '../engine/browserWoundEngine';

const LS_PATIENTS = 'smor_edge_patients_v2';
const LS_ASSESSMENTS = 'smor_edge_assessments_v2';
const LS_PROTOCOLS = 'smor_edge_protocols_v2';

let backendAvailablePromise: Promise<boolean> | null = null;

async function isBackendOnline(): Promise<boolean> {
  if (backendAvailablePromise) return backendAvailablePromise;
  backendAvailablePromise = (async () => {
    // Em GitHub Pages (*.github.io), ativar imediatamente o motor Edge no telemóvel sem latência
    if (typeof window !== 'undefined' && window.location.hostname.endsWith('github.io')) {
      return false;
    }
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 1400);
      const r = await fetch('/api/health', { signal: ctrl.signal });
      clearTimeout(timer);
      return r.ok;
    } catch {
      return false;
    }
  })();
  return backendAvailablePromise;
}

function loadJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function saveJson(key: string, val: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(val));
  } catch {
    // Ignorar caso quota localStorage cheia
  }
}

async function ensureLocalSeedInitialized(): Promise<void> {
  let protocols = loadJson<KnowledgeProtocol[]>(LS_PROTOCOLS, []);
  if (protocols.length === 0) {
    protocols = INITIAL_PROTOCOLS_CLIENT;
    saveJson(LS_PROTOCOLS, protocols);
  }

  const existingPatients = loadJson<Patient[]>(LS_PATIENTS, []);
  if (existingPatients.length > 0) return;

  const now = Date.now();
  const w1Id = crypto.randomUUID();
  const w2Id = crypto.randomUUID();
  const w3Id = crypto.randomUUID();

  const seededPatients: Patient[] = [
    {
      id: crypto.randomUUID(),
      name: 'Maria Adelaide Ferreira',
      process_number: 'SNS-294810394',
      birth_date: '1948-04-12',
      ward_bed: 'UCC Domicílio',
      clinical_notes: 'Boa adesão terapêutica; pele perilesional sensível.',
      comorbidities: ['Insuficiência Venosa Crónica', 'Hipertensão Arterial'],
      wounds: [
        {
          id: w1Id,
          patient_id: 'p1',
          anatomical_location: 'Terço Inferior da Perna Direita (Região Maleolar Medial)',
          wound_type_code: 'ULC_VENOSA',
          status: 'Ativa',
          assessment_count: 1,
        },
      ],
    },
    {
      id: crypto.randomUUID(),
      name: 'António Joaquim Silva',
      process_number: 'SNS-183920411',
      birth_date: '1941-11-03',
      ward_bed: 'Medicina Interna — Cama 14',
      clinical_notes: 'Colchão de pressão alternada ativo; reposicionamento 2/2h.',
      comorbidities: ['Imobilidade Pós-AVC', 'Diabetes Tipo 2'],
      wounds: [
        {
          id: w2Id,
          patient_id: 'p2',
          anatomical_location: 'Região Sagrada',
          wound_type_code: 'UPP_CAT_III',
          status: 'Ativa',
          assessment_count: 1,
        },
      ],
    },
    {
      id: crypto.randomUUID(),
      name: 'Manuel Augusto Costa',
      process_number: 'SNS-309182745',
      birth_date: '1956-07-24',
      ward_bed: 'Consulta Pé Diabético',
      clinical_notes: 'Usa bota de descarga walker.',
      comorbidities: ['Diabetes Tipo 2', 'Neuropatia Periférica'],
      wounds: [
        {
          id: w3Id,
          patient_id: 'p3',
          anatomical_location: 'Região Plantar — Cabeça do 1.º Metatarso Esquerdo',
          wound_type_code: 'PE_DIABETICO_G2',
          status: 'Ativa',
          assessment_count: 1,
        },
      ],
    },
  ];
  seededPatients[0].wounds[0].patient_id = seededPatients[0].id;
  seededPatients[1].wounds[0].patient_id = seededPatients[1].id;
  seededPatients[2].wounds[0].patient_id = seededPatients[2].id;

  const seededAssessments: WoundAssessmentRecord[] = [];
  const seeds: [string, Patient, PatientWound, number][] = [
    ['ulcera_venosa', seededPatients[0], seededPatients[0].wounds[0], now - 3600_000 * 3],
    ['upp_cat_iii', seededPatients[1], seededPatients[1].wounds[0], now - 3600_000 * 1],
  ];

  for (const [preset, pat, wound, ts] of seeds) {
    const demo = generateSyntheticDemoInBrowser(preset);
    const res = await runFullAnalysisInBrowser({
      sourceCanvas: demo.canvas,
      providedDepthMm: demo.depthMm,
      providedMask: demo.mask,
      cameraDistanceCm: 22,
      estimatedCraterMm: 5,
      anatomicalLocation: wound.anatomical_location,
      comorbidities: pat.comorbidities,
      protocols,
      depthSourceLabel: 'Sensor LiDAR AR (Demo Inicial)',
    });
    seededAssessments.push(analysisToRecord(res, wound.id, pat.name, pat.process_number, new Date(ts).toISOString(), true));
  }

  saveJson(LS_PATIENTS, seededPatients);
  saveJson(LS_ASSESSMENTS, seededAssessments);
}

function analysisToRecord(
  res: AnalysisResponse,
  woundId: string,
  patientName: string,
  processNumber: string,
  assessedAtIso: string,
  validated = false
): WoundAssessmentRecord {
  const bd = res.tissue_composition.breakdown;
  return {
    id: res.assessment_id,
    wound_id: woundId,
    nurse_id: 'edge-nurse',
    nurse_name: 'Enf.ª Inês Martins',
    rgb_image_url: res.media.rgb_image_url,
    depth_heatmap_url: res.media.depth_heatmap_url,
    segmented_mask_url: res.media.segmented_mask_url,
    length_cm: res.dimensions_3d.length_cm,
    width_cm: res.dimensions_3d.width_cm,
    max_depth_cm: res.dimensions_3d.max_depth_cm,
    surface_area_cm2: res.dimensions_3d.surface_area_cm2,
    volume_cm3: res.dimensions_3d.volume_cm3,
    necrotic_black_pct: bd.necrotic_eschar_black_pct ?? 0,
    slough_yellow_pct: bd.slough_fibrin_yellow_pct ?? 0,
    granulation_red_pct: bd.granulation_red_pct ?? 0,
    epithelial_pink_pct: bd.epithelialization_pink_pct ?? 0,
    total_debris_pct: res.tissue_composition.total_debris_garbage_pct,
    viable_tissue_pct: res.tissue_composition.viable_healthy_tissue_pct,
    infection_signs: res.time_scale.infection_signs,
    exudate_level: res.time_scale.exudate_level,
    exudate_type: res.time_scale.exudate_type,
    wound_edges: res.time_scale.wound_edges,
    periwound_skin: res.time_scale.periwound_skin,
    mesh_preview_json: res.mesh_3d,
    matched_protocol_code: res.rag_matched_protocols[0]?.code ?? null,
    matched_protocol: res.rag_matched_protocols[0] ?? null,
    ai_clinical_description: res.clinical_report.ai_clinical_description,
    recommended_action: res.clinical_report.recommended_action,
    nurse_validated: validated,
    assessed_at: assessedAtIso,
    anatomical_location: res.anatomical_location,
    patient_name: patientName,
    process_number: processNumber,
  };
}

async function fileOrBlobToCanvas(blob: Blob): Promise<HTMLCanvasElement> {
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Imagem inválida.'));
      el.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth || img.width;
    canvas.height = img.naturalHeight || img.height;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(img, 0, 0);
    return canvas;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export const clinicalApi = {
  async getStats(): Promise<DashboardStats> {
    if (await isBackendOnline()) {
      const r = await fetch('/api/dashboard/stats');
      return r.json();
    }
    await ensureLocalSeedInitialized();
    const patients = loadJson<Patient[]>(LS_PATIENTS, []);
    const assessments = loadJson<WoundAssessmentRecord[]>(LS_ASSESSMENTS, []);
    const activeWounds = patients.reduce((acc, p) => acc + p.wounds.length, 0);
    const avgDebris = assessments.length
      ? Number((assessments.reduce((a, x) => a + x.total_debris_pct, 0) / assessments.length).toFixed(1))
      : 0;
    return {
      total_patients: patients.length,
      active_wounds: activeWounds,
      total_assessments: assessments.length,
      validated_assessments: assessments.filter((a) => a.nurse_validated).length,
      avg_debris_pct: avgDebris,
      database_backend: 'edge_mobile_pwa',
    };
  },

  async getPatients(): Promise<Patient[]> {
    if (await isBackendOnline()) {
      const r = await fetch('/api/patients');
      return r.json();
    }
    await ensureLocalSeedInitialized();
    const patients = loadJson<Patient[]>(LS_PATIENTS, []);
    const assessments = loadJson<WoundAssessmentRecord[]>(LS_ASSESSMENTS, []);
    return patients.map((p) => ({
      ...p,
      wounds: p.wounds.map((w) => ({
        ...w,
        assessment_count: assessments.filter((a) => a.wound_id === w.id).length,
      })),
    }));
  },

  async createPatient(payload: PatientUpsertInput): Promise<Patient> {
    if (await isBackendOnline()) {
      const r = await fetch('/api/patients', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!r.ok) {
        const err = await r.json().catch(() => ({}));
        throw new Error(err.detail || 'Erro ao criar utente.');
      }
      return r.json();
    }
    await ensureLocalSeedInitialized();
    const patients = loadJson<Patient[]>(LS_PATIENTS, []);
    const created: Patient = {
      id: crypto.randomUUID(),
      name: payload.name,
      process_number: payload.process_number,
      birth_date: payload.birth_date || null,
      ward_bed: payload.ward_bed || '',
      clinical_notes: payload.clinical_notes || '',
      comorbidities: payload.comorbidities,
      wounds: [],
    };
    patients.unshift(created);
    saveJson(LS_PATIENTS, patients);
    return created;
  },

  async updatePatient(patientId: string, payload: PatientUpsertInput): Promise<Patient> {
    if (await isBackendOnline()) {
      const r = await fetch(`/api/patients/${patientId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!r.ok) {
        const err = await r.json().catch(() => ({}));
        throw new Error(err.detail || 'Erro ao atualizar utente.');
      }
      return r.json();
    }
    await ensureLocalSeedInitialized();
    const patients = loadJson<Patient[]>(LS_PATIENTS, []);
    const idx = patients.findIndex((p) => p.id === patientId);
    if (idx < 0) throw new Error('Utente não encontrado.');
    patients[idx] = {
      ...patients[idx],
      name: payload.name,
      process_number: payload.process_number,
      birth_date: payload.birth_date || null,
      ward_bed: payload.ward_bed || '',
      clinical_notes: payload.clinical_notes || '',
      comorbidities: payload.comorbidities,
    };
    saveJson(LS_PATIENTS, patients);
    return patients[idx];
  },

  async deletePatient(patientId: string): Promise<void> {
    if (await isBackendOnline()) {
      await fetch(`/api/patients/${patientId}`, { method: 'DELETE' });
      return;
    }
    const patients = loadJson<Patient[]>(LS_PATIENTS, []);
    const target = patients.find((p) => p.id === patientId);
    const woundIds = new Set((target?.wounds || []).map((w) => w.id));
    saveJson(
      LS_PATIENTS,
      patients.filter((p) => p.id !== patientId)
    );
    if (woundIds.size > 0) {
      const assessments = loadJson<WoundAssessmentRecord[]>(LS_ASSESSMENTS, []);
      saveJson(
        LS_ASSESSMENTS,
        assessments.filter((a) => !woundIds.has(a.wound_id))
      );
    }
  },

  async createWound(payload: WoundUpsertInput & { patient_id: string }): Promise<PatientWound> {
    if (await isBackendOnline()) {
      const r = await fetch('/api/wounds', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!r.ok) {
        const err = await r.json().catch(() => ({}));
        throw new Error(err.detail || 'Erro ao adicionar ferida.');
      }
      return r.json();
    }
    await ensureLocalSeedInitialized();
    const patients = loadJson<Patient[]>(LS_PATIENTS, []);
    const w: PatientWound = {
      id: crypto.randomUUID(),
      patient_id: payload.patient_id,
      anatomical_location: payload.anatomical_location,
      wound_type_code: payload.wound_code || null,
      onset_date: payload.onset_date || null,
      status: payload.status || 'Ativa',
      assessment_count: 0,
    };
    const p = patients.find((x) => x.id === payload.patient_id);
    if (p) p.wounds.unshift(w);
    saveJson(LS_PATIENTS, patients);
    return w;
  },

  async updateWound(woundId: string, payload: WoundUpsertInput): Promise<PatientWound> {
    if (await isBackendOnline()) {
      const r = await fetch(`/api/wounds/${woundId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!r.ok) {
        const err = await r.json().catch(() => ({}));
        throw new Error(err.detail || 'Erro ao atualizar ferida.');
      }
      return r.json();
    }
    const patients = loadJson<Patient[]>(LS_PATIENTS, []);
    let updatedWound: PatientWound | null = null;
    for (const p of patients) {
      const idx = p.wounds.findIndex((w) => w.id === woundId);
      if (idx >= 0) {
        p.wounds[idx] = {
          ...p.wounds[idx],
          anatomical_location: payload.anatomical_location,
          wound_type_code: payload.wound_code ?? p.wounds[idx].wound_type_code,
          onset_date: payload.onset_date ?? p.wounds[idx].onset_date,
          status: payload.status || p.wounds[idx].status,
        };
        updatedWound = p.wounds[idx];
        break;
      }
    }
    if (!updatedWound) throw new Error('Ferida não encontrada.');
    saveJson(LS_PATIENTS, patients);
    return updatedWound;
  },

  async deleteWound(woundId: string): Promise<void> {
    if (await isBackendOnline()) {
      await fetch(`/api/wounds/${woundId}`, { method: 'DELETE' });
      return;
    }
    const patients = loadJson<Patient[]>(LS_PATIENTS, []);
    for (const p of patients) {
      p.wounds = p.wounds.filter((w) => w.id !== woundId);
    }
    saveJson(LS_PATIENTS, patients);
    const assessments = loadJson<WoundAssessmentRecord[]>(LS_ASSESSMENTS, []);
    saveJson(
      LS_ASSESSMENTS,
      assessments.filter((a) => a.wound_id !== woundId)
    );
  },

  async getRecentAssessments(limit = 10): Promise<WoundAssessmentRecord[]> {
    if (await isBackendOnline()) {
      const r = await fetch(`/api/assessments?limit=${limit}`);
      return r.json();
    }
    await ensureLocalSeedInitialized();
    const list = loadJson<WoundAssessmentRecord[]>(LS_ASSESSMENTS, []);
    return [...list].sort((a, b) => b.assessed_at.localeCompare(a.assessed_at)).slice(0, limit);
  },

  async getWoundAssessments(woundId: string): Promise<WoundAssessmentRecord[]> {
    if (await isBackendOnline()) {
      const r = await fetch(`/api/wounds/${woundId}/assessments`);
      return r.json();
    }
    await ensureLocalSeedInitialized();
    const list = loadJson<WoundAssessmentRecord[]>(LS_ASSESSMENTS, []);
    return list
      .filter((a) => a.wound_id === woundId)
      .sort((a, b) => b.assessed_at.localeCompare(a.assessed_at));
  },

  async getAssessmentDetail(id: string): Promise<WoundAssessmentRecord | null> {
    if (await isBackendOnline()) {
      const r = await fetch(`/api/assessments/${id}`);
      return r.ok ? r.json() : null;
    }
    await ensureLocalSeedInitialized();
    const list = loadJson<WoundAssessmentRecord[]>(LS_ASSESSMENTS, []);
    return list.find((a) => a.id === id) || null;
  },

  async validateAssessment(id: string, clinicalText: string): Promise<void> {
    if (await isBackendOnline()) {
      await fetch(`/api/assessments/${id}/validate`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nurse_validated: true,
          ai_clinical_description: clinicalText,
          nurse_name: 'Enf.ª Inês Martins',
        }),
      });
      return;
    }
    const list = loadJson<WoundAssessmentRecord[]>(LS_ASSESSMENTS, []);
    const item = list.find((a) => a.id === id);
    if (item) {
      item.nurse_validated = true;
      item.ai_clinical_description = clinicalText;
      saveJson(LS_ASSESSMENTS, list);
    }
  },

  async getProtocols(): Promise<KnowledgeProtocol[]> {
    if (await isBackendOnline()) {
      const r = await fetch('/api/knowledge-base');
      return r.json();
    }
    await ensureLocalSeedInitialized();
    return loadJson<KnowledgeProtocol[]>(LS_PROTOCOLS, INITIAL_PROTOCOLS_CLIENT);
  },

  async searchProtocols(q: string): Promise<KnowledgeProtocol[]> {
    if (await isBackendOnline()) {
      const r = await fetch(`/api/knowledge-base/search?q=${encodeURIComponent(q)}`);
      return r.json();
    }
    await ensureLocalSeedInitialized();
    const protos = loadJson<KnowledgeProtocol[]>(LS_PROTOCOLS, INITIAL_PROTOCOLS_CLIENT);
    return searchProtocolsClient(q, protos, q);
  },

  async upsertProtocol(payload: Omit<KnowledgeProtocol, 'id'>): Promise<KnowledgeProtocol> {
    if (await isBackendOnline()) {
      const r = await fetch('/api/knowledge-base', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      return r.json();
    }
    const protos = loadJson<KnowledgeProtocol[]>(LS_PROTOCOLS, INITIAL_PROTOCOLS_CLIENT);
    const idx = protos.findIndex((p) => p.code === payload.code);
    const saved: KnowledgeProtocol = {
      id: idx >= 0 ? protos[idx].id : protos.length + 1,
      ...payload,
    };
    if (idx >= 0) protos[idx] = saved;
    else protos.push(saved);
    saveJson(LS_PROTOCOLS, protos);
    return saved;
  },

  async analyzeDemoPreset(preset: string, woundId?: string): Promise<AnalysisResponse> {
    if (await isBackendOnline()) {
      const resp = await fetch('/api/demo/analyze-preset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          preset,
          wound_id: woundId || null,
          save_to_record: Boolean(woundId),
          nurse_name: 'Enf.ª Inês Martins',
        }),
      });
      if (!resp.ok) throw new Error('Falha ao executar pipeline 3D.');
      return resp.json();
    }

    await ensureLocalSeedInitialized();
    const patients = loadJson<Patient[]>(LS_PATIENTS, []);
    const protocols = loadJson<KnowledgeProtocol[]>(LS_PROTOCOLS, INITIAL_PROTOCOLS_CLIENT);
    const demo = generateSyntheticDemoInBrowser(preset);

    let location = demo.location;
    let comorbidities: string[] = [];
    let pName = 'Utente';
    let pSns = '';

    if (woundId) {
      for (const p of patients) {
        const w = p.wounds.find((x) => x.id === woundId);
        if (w) {
          location = w.anatomical_location;
          comorbidities = p.comorbidities;
          pName = p.name;
          pSns = p.process_number;
        }
      }
    }

    const res = await runFullAnalysisInBrowser({
      sourceCanvas: demo.canvas,
      providedDepthMm: demo.depthMm,
      providedMask: demo.mask,
      cameraDistanceCm: 22,
      estimatedCraterMm: 5,
      anatomicalLocation: location,
      comorbidities,
      protocols,
      depthSourceLabel: 'Simulação Sensor LiDAR / ToF 3D (Matriz mm)',
    });

    if (woundId) {
      const rec = analysisToRecord(res, woundId, pName, pSns, new Date().toISOString(), false);
      const list = loadJson<WoundAssessmentRecord[]>(LS_ASSESSMENTS, []);
      list.unshift(rec);
      saveJson(LS_ASSESSMENTS, list.slice(0, 25));
      res.saved_to_patient_record = true;
      res.saved_assessment = rec;
    }
    return res;
  },

  async analyzeImageBlob(params: {
    rgbBlob: Blob;
    depthFile?: File | null;
    woundId?: string;
    anatomicalLocation: string;
    cameraDistanceCm: number;
    estimatedCraterMm: number;
    roiHint?: { cx: number; cy: number; rx: number; ry: number };
    fx?: string;
    fy?: string;
    cx?: string;
    cy?: string;
  }): Promise<AnalysisResponse> {
    if (await isBackendOnline()) {
      const form = new FormData();
      form.append('rgb_image', params.rgbBlob, 'capture.jpg');
      if (params.depthFile) form.append('depth_map', params.depthFile);
      if (params.woundId) form.append('wound_id', params.woundId);
      form.append('anatomical_location', params.anatomicalLocation);
      form.append('camera_distance_cm', String(params.cameraDistanceCm));
      form.append('estimated_crater_mm', String(params.estimatedCraterMm));
      if (params.roiHint) form.append('roi_hint_json', JSON.stringify(params.roiHint));
      form.append('save_to_record', String(Boolean(params.woundId)));
      if (params.fx && params.fy && params.cx && params.cy) {
        form.append('fx', params.fx);
        form.append('fy', params.fy);
        form.append('cx', params.cx);
        form.append('cy', params.cy);
      }
      const resp = await fetch('/api/analyze', { method: 'POST', body: form });
      if (!resp.ok) {
        const err = await resp.json().catch(() => ({}));
        throw new Error(err.detail || 'Erro na segmentação 3D.');
      }
      return resp.json();
    }

    await ensureLocalSeedInitialized();
    const canvas = await fileOrBlobToCanvas(params.rgbBlob);
    const patients = loadJson<Patient[]>(LS_PATIENTS, []);
    const protocols = loadJson<KnowledgeProtocol[]>(LS_PROTOCOLS, INITIAL_PROTOCOLS_CLIENT);

    let location = params.anatomicalLocation;
    let comorbidities: string[] = [];
    let pName = 'Utente';
    let pSns = '';

    if (params.woundId) {
      for (const p of patients) {
        const w = p.wounds.find((x) => x.id === params.woundId);
        if (w) {
          location = w.anatomical_location;
          comorbidities = p.comorbidities;
          pName = p.name;
          pSns = p.process_number;
        }
      }
    }

    const res = await runFullAnalysisInBrowser({
      sourceCanvas: canvas,
      cameraDistanceCm: params.cameraDistanceCm,
      estimatedCraterMm: params.estimatedCraterMm,
      roiHint: params.roiHint,
      anatomicalLocation: location,
      comorbidities,
      protocols,
      depthSourceLabel: `Câmara AR Telemóvel (Distância Z=${params.cameraDistanceCm} cm)`,
    });

    if (params.woundId) {
      const rec = analysisToRecord(res, params.woundId, pName, pSns, new Date().toISOString(), false);
      const list = loadJson<WoundAssessmentRecord[]>(LS_ASSESSMENTS, []);
      list.unshift(rec);
      saveJson(LS_ASSESSMENTS, list.slice(0, 25));
      res.saved_to_patient_record = true;
      res.saved_assessment = rec;
    }
    return res;
  },
};
