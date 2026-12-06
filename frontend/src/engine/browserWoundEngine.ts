import type {
  AnalysisResponse,
  Dimensions3D,
  KnowledgeProtocol,
  Mesh3DPayload,
  TimeScale,
  TissueComposition,
} from '../types';

export const INITIAL_PROTOCOLS_CLIENT: KnowledgeProtocol[] = [
  {
    id: 1,
    code: 'ULC_VENOSA',
    name: 'Úlcera de Perna de Etiologia Venosa',
    category: 'Vascular',
    clinical_criteria:
      'Localizada tipicamente no terço inferior da perna / região maleolar medial (zona da polaina). Bordos irregulares mas definidos, exsudado moderado a abundante, leito superficial a moderadamente profundo (0.1 a 0.6 cm) com esfacelo fibrinoso amarelado e tecido de granulação.',
    recommended_protocol:
      'Limpeza com solução salina 0,9% morna ou polihexanida (PHMB). Se tecido desvitalizado > 20%: desbridamento autolítico (hidrogel/hidrofibra) ou enzimático (colagenase). Controlo do exsudado com alginato de cálcio ou hidrofibra, proteção perilesional com óxido de zinco e terapia compressiva multicomponente após IPTB >= 0,8 (Norma DGS).',
  },
  {
    id: 2,
    code: 'UPP_CAT_II',
    name: 'Úlcera por Pressão — Categoria II',
    category: 'Úlcera por Pressão',
    clinical_criteria:
      'Perda parcial da espessura da derme apresentando-se como úlcera superficial (< 0.25 cm) com leito vermelho-rosado (granulação/epitelização) sem esfacelo nem escara significativa em zonas de pressão.',
    recommended_protocol:
      'Alívio imediato de pressão e reposicionamento programado (2/2h a 4/4h) em superfície viscoelástica/alternante. Limpeza suave com SF 0,9% morno e espuma de poliuretano atraumática com silicone (EPUAP/NPIAP).',
  },
  {
    id: 3,
    code: 'UPP_CAT_III',
    name: 'Úlcera por Pressão — Categoria III',
    category: 'Úlcera por Pressão',
    clinical_criteria:
      'Perda total da espessura da pele com visualização de tecido subcutâneo (profundidade 0.3 a 1.2 cm), frequentemente com esfacelo fibrinoso aderente e/ou foco de necrose central em região sagrada, trocânter ou calcâneo.',
    recommended_protocol:
      'Descarga rigorosa em colchão de pressão alternada. Limpeza com solução surfactante/PHMB se suspeita de biofilme. Desbridamento autolítico/enzimático ou cortante conservador. Preenchimento sem compressão excessiva da cavidade com hidrofibra/alginato.',
  },
  {
    id: 4,
    code: 'UPP_CAT_IV',
    name: 'Úlcera por Pressão — Categoria IV',
    category: 'Úlcera por Pressão',
    clinical_criteria:
      'Perda total da espessura dos tecidos com cavidade profunda (> 1.1 cm) e potencial exposição de fáscia, músculo, tendão ou osso, necrose extensa e epibolia nos bordos.',
    recommended_protocol:
      'Referenciação multidisciplinar urgente (Cirurgia Plástica / Viabilidade Tecidular). Descarga absoluta, desbridamento cirúrgico (exceto escara seca estável em calcâneo isquémico) e avaliação para Terapia de Pressão Negativa (VAC).',
  },
  {
    id: 5,
    code: 'PE_DIABETICO_G2',
    name: 'Úlcera do Pé Diabético — Grau 2',
    category: 'Neuropática / Metabólica',
    clinical_criteria:
      'Lesão localizada em zona plantar de hiperpressão (cabeças dos metatarsos, hálux) ou bordo do pé em utente com Diabetes Mellitus, bordos calosos/hiperqueratósicos e cavidade moderada a profunda.',
    recommended_protocol:
      'Descarga mecânica obrigatória (bota walker / gesso de contacto total). Avaliação vascular (pulsos e IPTB) antes de desbridamento. Debaste de hiperqueratose perilesional, teste probe-to-bone e otimização glicémica (IWGDF / DGS).',
  },
  {
    id: 6,
    code: 'ULC_ARTERIAL',
    name: 'Úlcera Isquémica / Arterial',
    category: 'Vascular',
    clinical_criteria:
      'Lesão distal (dedos, dorso do pé, maléolo lateral), bordos demarcados em saca-bocados, leito pálido ou escara necrótica seca, exsudado escasso, membro frio e sem pelos.',
    recommended_protocol:
      'CONTRAINDICADO desbridamento húmido/cortante e terapia compressiva antes de avaliação por Cirurgia Vascular (IPTB < 0,5). Manter escara seca protegida com antissético iodado e penso seco não oclusivo.',
  },
  {
    id: 7,
    code: 'FERIDA_CIRURGICA_DEISCENCIA',
    name: 'Deiscência de Ferida Cirúrgica',
    category: 'Cirúrgica',
    clinical_criteria:
      'Abertura parcial ou total de sutura operatória com exposição subcutânea, leito misto de granulação e fibrina.',
    recommended_protocol:
      'Irrigação estéril com SF 0,9% morno ou PHMB, remoção de esfacelo e preenchimento cavitário com hidrofibra/alginato ou Terapia por Pressão Negativa para aproximação dos bordos.',
  },
  {
    id: 8,
    code: 'FERIDA_EPITELIZACAO',
    name: 'Lesão Superficial em Fase de Granulação / Epitelização',
    category: 'Em Resolução',
    clinical_criteria:
      'Predomínio > 75% de tecido viável (granulação vermelha brilhante e bordos/ilhas rosadas nacaradas de epitelização), profundidade mínima (< 0.2 cm) e exsudado seroso escasso.',
    recommended_protocol:
      'Proteger o neotecido epitelial! Irrigação suave apenas com SF 0,9% morno (evitar antisséticos citotóxicos) e aplicação de penso de interface de silicone atraumático, espaçando trocas (4 a 7 dias).',
  },
];

function normalizeText(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ');
}

function rgbToLab(r8: number, g8: number, b8: number): [number, number, number] {
  let r = r8 / 255;
  let g = g8 / 255;
  let b = b8 / 255;
  r = r > 0.04045 ? Math.pow((r + 0.055) / 1.055, 2.4) : r / 12.92;
  g = g > 0.04045 ? Math.pow((g + 0.055) / 1.055, 2.4) : g / 12.92;
  b = b > 0.04045 ? Math.pow((b + 0.055) / 1.055, 2.4) : b / 12.92;

  const x = (r * 0.4124 + g * 0.3576 + b * 0.1805) / 0.95047;
  const y = r * 0.2126 + g * 0.7152 + b * 0.0722;
  const z = (r * 0.0193 + g * 0.1192 + b * 0.9505) / 1.08883;

  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const fx = f(x);
  const fy = f(y);
  const fz = f(z);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

function rgbToHsvOpenCv(r8: number, g8: number, b8: number): [number, number, number] {
  const r = r8 / 255;
  const g = g8 / 255;
  const b = b8 / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;

  let h = 0;
  if (d > 1e-5) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 30; // Escala 0-179 do OpenCV
    if (h < 0) h += 180;
  }
  const s = max === 0 ? 0 : (d / max) * 255;
  const v = max * 255;
  return [h, s, v];
}

function turboColormap(t0: number): [number, number, number] {
  const t = Math.max(0, Math.min(1, t0));
  const r = Math.round(255 * Math.min(1, Math.max(0, 1.5 - Math.abs(4 * t - 3))));
  const g = Math.round(255 * Math.min(1, Math.max(0, 1.5 - Math.abs(4 * t - 2))));
  const b = Math.round(255 * Math.min(1, Math.max(0, 1.5 - Math.abs(4 * t - 1))));
  return [r, g, b];
}

export function searchProtocolsClient(
  query: string,
  protocols: KnowledgeProtocol[],
  location = '',
  comorbidities: string[] = [],
  depthCm = 0.35,
  viablePct = 50,
  debrisPct = 50
): KnowledgeProtocol[] {
  const qTokens = normalizeText(`${query} ${location} ${comorbidities.join(' ')}`)
    .split(/\s+/)
    .filter((w) => w.length >= 3);
  const locNorm = normalizeText(location);
  const comNorm = normalizeText(comorbidities.join(' '));

  const scored = protocols.map((p) => {
    const docNorm = normalizeText(`${p.code} ${p.name} ${p.category} ${p.clinical_criteria} ${p.recommended_protocol}`);
    let hits = 0;
    for (const tok of qTokens) {
      if (docNorm.includes(tok)) hits += 1;
    }
    let sim = Math.min(0.62, 0.25 + (hits / Math.max(4, qTokens.length)) * 0.55);

    if ((locNorm.includes('plantar') || locNorm.includes('metatarso') || comNorm.includes('diabet')) && p.code === 'PE_DIABETICO_G2')
      sim += 0.34;
    if ((locNorm.includes('maleol') || locNorm.includes('perna')) && p.code === 'ULC_VENOSA') sim += 0.34;
    if ((locNorm.includes('sagrada') || locNorm.includes('sacro') || locNorm.includes('trocanter')) && depthCm >= 0.3 && p.code === 'UPP_CAT_III')
      sim += 0.35;
    if (viablePct >= 78 && debrisPct <= 22 && depthCm <= 0.24 && p.code === 'FERIDA_EPITELIZACAO') sim += 0.35;

    return {
      ...p,
      similarity_score: Number(Math.min(0.98, sim).toFixed(2)),
    };
  });

  scored.sort((a, b) => (b.similarity_score ?? 0) - (a.similarity_score ?? 0));
  return scored.slice(0, 3);
}

function buildSClinicoNote(
  location: string,
  dims: Dimensions3D,
  tc: TissueComposition,
  ts: TimeScale,
  topProto: KnowledgeProtocol
): { ai_clinical_description: string; recommended_action: string; engine_mode: string } {
  const bd = tc.breakdown;
  const debris = tc.total_debris_garbage_pct;
  const viable = tc.viable_healthy_tissue_pct;

  let bedPhrase = '';
  if (debris >= 50) {
    bedPhrase = `Leito da ferida maioritariamente preenchido por tecido desvitalizado (${debris.toFixed(1)}%), destacando-se ${bd.slough_fibrin_yellow_pct.toFixed(1)}% de esfacelo fibrinoso amarelado e ${bd.necrotic_eschar_black_pct.toFixed(1)}% de tecido necrótico/escara, coexistindo com ${bd.granulation_red_pct.toFixed(1)}% de tecido de granulação viável e ${bd.epithelialization_pink_pct.toFixed(1)}% de epitelização periférica.`;
  } else if (debris >= 20) {
    bedPhrase = `Leito da ferida de composição mista com ${viable.toFixed(1)}% de tecido viável (${bd.granulation_red_pct.toFixed(1)}% de granulação vermelha vascularizada e ${bd.epithelialization_pink_pct.toFixed(1)}% de epitelização) e ${debris.toFixed(1)}% de tecido desvitalizado (${bd.slough_fibrin_yellow_pct.toFixed(1)}% de fibrina aderente e ${bd.necrotic_eschar_black_pct.toFixed(1)}% de necrose).`;
  } else {
    bedPhrase = `Leito da ferida predominantemente limpo e viável (${viable.toFixed(1)}%), constituído por ${bd.granulation_red_pct.toFixed(1)}% de tecido de granulação brilhante e ${bd.epithelialization_pink_pct.toFixed(1)}% de epitelização rosada nos bordos, com presença residual de tecido desvitalizado (${debris.toFixed(1)}%).`;
  }

  const actionPhrase =
    debris >= 25
      ? `Sugere-se avaliação para desbridamento autolítico/enzimático, controlo de exsudado (${ts.exudate_level.toLowerCase()}) e proteção da pele perilesional (${ts.periwound_skin.toLowerCase()}), segundo diretriz para ${topProto.name}.`
      : `Sugere-se limpeza atraumática com SF 0,9% morno e proteção do neotecido viável com penso de interface de silicone, espaçando trocas.`;

  const alerts = ts.infection_signs.length ? ` Sinais de alerta: ${ts.infection_signs.join(', ')}.` : '';

  const text = `Lesão localizada em ${location}, compatível com ${topProto.name}, apresentando ${dims.length_cm.toFixed(1)} x ${dims.width_cm.toFixed(1)} cm de extensão, ${dims.max_depth_cm.toFixed(2)} cm de profundidade máxima (área 3D: ${dims.surface_area_cm2.toFixed(2)} cm²; volume cavitário: ${dims.volume_cm3.toFixed(2)} cm³). ${bedPhrase} Exsudado ${ts.exudate_level.toLowerCase()} de características ${ts.exudate_type.toLowerCase()}. Bordos ${ts.wound_edges.toLowerCase()} e pele perilesional ${ts.periwound_skin.toLowerCase()}.${alerts} ${actionPhrase}`;

  return {
    ai_clinical_description: text,
    recommended_action: topProto.recommended_protocol,
    engine_mode: 'Motor Edge 3D (Telemóvel) + RAG Protocolos DGS/EPUAP',
  };
}

export function generateSyntheticDemoInBrowser(preset: string): {
  canvas: HTMLCanvasElement;
  depthMm: Float32Array;
  mask: Uint8Array;
  location: string;
} {
  const w = 480;
  const h = 360;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(w, h);
  const data = img.data;

  const configs: Record<
    string,
    { dist: number; rx: number; ry: number; rotDeg: number; maxD: number; loc: string; seed: number }
  > = {
    ulcera_venosa: {
      dist: 215,
      rx: 46,
      ry: 33,
      rotDeg: -14,
      maxD: 4.8,
      loc: 'Terço Inferior da Perna Direita (Região Maleolar Medial)',
      seed: 1.1,
    },
    upp_cat_iii: {
      dist: 225,
      rx: 52,
      ry: 43,
      rotDeg: 18,
      maxD: 9.8,
      loc: 'Região Sagrada',
      seed: 2.4,
    },
    pe_diabetico: {
      dist: 188,
      rx: 35,
      ry: 30,
      rotDeg: 8,
      maxD: 7.2,
      loc: 'Região Plantar — Cabeça do 1.º Metatarso Esquerdo',
      seed: 3.7,
    },
    ferida_epitelizacao: {
      dist: 202,
      rx: 44,
      ry: 26,
      rotDeg: -6,
      maxD: 1.7,
      loc: 'Face Anterior da Perna Esquerda',
      seed: 5.2,
    },
  };

  const cfg = configs[preset] || configs.ulcera_venosa;
  const rot = (cfg.rotDeg * Math.PI) / 180;
  const cosR = Math.cos(rot);
  const sinR = Math.sin(rot);

  const depthMm = new Float32Array(w * h);
  const mask = new Uint8Array(w * h);

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      const dx = x - w * 0.5;
      const dy = y - h * 0.5;
      const nx = dx / (w * 0.5);
      const ny = dy / (h * 0.5);

      const xr = dx * cosR + dy * sinR;
      const yr = -dx * sinR + dy * cosR;
      const theta = Math.atan2(dy, dx);
      const wobble = 1 + 0.08 * Math.sin(3 * theta + cfg.seed) + 0.05 * Math.cos(5 * theta - cfg.seed);
      const radial = Math.sqrt((xr / cfg.rx) ** 2 + (yr / cfg.ry) ** 2) / wobble;

      const shade = 1 - 0.13 * nx * nx - 0.08 * ny * ny - 0.04 * nx;
      const tex =
        Math.sin(x * 0.19 + cfg.seed) * Math.cos(y * 0.17 - cfg.seed) * 0.5 +
        Math.sin(x * 0.07 - y * 0.09 + cfg.seed * 2) * 0.5;
      const fine = Math.sin(x * 0.85 + y * 0.7) * 3.5;

      let r = (206 + fine) * shade;
      let g = (164 + fine * 0.8) * shade;
      let b = (142 + fine * 0.7) * shade;

      // Halo perilesional
      if (radial > 1.0 && radial < 1.32) {
        const halo = Math.exp(-(((radial - 1.0) / 0.22) ** 2));
        r += 16 * halo;
        g -= 8 * halo;
        b -= 7 * halo;
      }

      const limbZ = cfg.dist + 11 * nx * nx + 4 * ny * ny + 5 * nx - 3 * ny;
      let crater = 0;

      if (radial <= 1.0) {
        mask[idx] = 255;
        crater = cfg.maxD * Math.pow(Math.max(0, 1 - radial * radial), 0.82) * (0.86 + 0.18 * tex);

        // Leito base Granulação vermelha
        let br = 196 + fine * 1.4;
        let bg = 38 + fine * 0.7;
        let bb = 46 + fine * 0.6;

        const field = 0.5 + 0.5 * Math.sin(x * 0.08 + cfg.seed) * Math.cos(y * 0.08 - cfg.seed * 0.7);

        if (preset === 'ferida_epitelizacao') {
          if (radial > 0.72 || (field > 0.66 && radial > 0.38)) {
            br = 234 + fine;
            bg = 152 + fine * 0.6;
            bb = 174 + fine * 0.6;
          } else if (radial < 0.28 && field > 0.58) {
            br = 216;
            bg = 188;
            bb = 80;
          }
        } else {
          const isEpith = radial > 0.91 && yr > 2;
          const isNecro = radial < (preset === 'upp_cat_iii' ? 0.52 : 0.44) && field > 0.42;
          const isSlough = !isEpith && !isNecro && field > 0.44;

          if (isEpith) {
            br = 234;
            bg = 150;
            bb = 172;
          } else if (isNecro) {
            br = 34 + fine * 0.4;
            bg = 25 + fine * 0.4;
            bb = 28 + fine * 0.4;
          } else if (isSlough) {
            br = 218 + fine;
            bg = 188 + fine;
            bb = 78 + fine * 0.7;
          }
        }

        const edgeBlend = Math.min(1, Math.max(0, (1.02 - radial) / 0.06));
        r = r * (1 - edgeBlend) + br * edgeBlend;
        g = g * (1 - edgeBlend) + bg * edgeBlend;
        b = b * (1 - edgeBlend) + bb * edgeBlend;
      }

      depthMm[idx] = limbZ + crater;
      const p = idx * 4;
      data[p] = Math.max(0, Math.min(255, Math.round(r)));
      data[p + 1] = Math.max(0, Math.min(255, Math.round(g)));
      data[p + 2] = Math.max(0, Math.min(255, Math.round(b)));
      data[p + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  return { canvas, depthMm, mask, location: cfg.loc };
}

export async function runFullAnalysisInBrowser(params: {
  sourceCanvas: HTMLCanvasElement;
  providedDepthMm?: Float32Array;
  providedMask?: Uint8Array;
  cameraDistanceCm: number;
  estimatedCraterMm: number;
  roiHint?: { cx: number; cy: number; rx: number; ry: number };
  anatomicalLocation: string;
  comorbidities: string[];
  protocols: KnowledgeProtocol[];
  depthSourceLabel: string;
}): Promise<AnalysisResponse> {
  const {
    sourceCanvas,
    providedDepthMm,
    providedMask,
    cameraDistanceCm,
    estimatedCraterMm,
    roiHint,
    anatomicalLocation,
    comorbidities,
    protocols,
    depthSourceLabel,
  } = params;

  // Normalizar resolução máxima 520px para execução < 90ms em qualquer telemóvel
  const maxDim = 520;
  const scale = Math.min(1, maxDim / Math.max(sourceCanvas.width, sourceCanvas.height));
  const w = Math.max(120, Math.round(sourceCanvas.width * scale));
  const h = Math.max(120, Math.round(sourceCanvas.height * scale));

  const workCanvas = document.createElement('canvas');
  workCanvas.width = w;
  workCanvas.height = h;
  const wCtx = workCanvas.getContext('2d')!;
  wCtx.drawImage(sourceCanvas, 0, 0, w, h);
  const rgba = wCtx.getImageData(0, 0, w, h).data;

  const fx = 0.86 * Math.max(w, h);
  const fy = fx;
  const cx = w * 0.5;
  const cy = h * 0.5;

  // 1. Segmentação ROI automática em CIELAB/HSV caso não haja máscara prévia
  let mask = new Uint8Array(w * h);
  if (providedMask && providedMask.length === w * h) {
    mask = providedMask;
  } else {
    const rCx = (roiHint?.cx ?? 0.5) * w;
    const rCy = (roiHint?.cy ?? 0.5) * h;
    const rRx = Math.max(16, (roiHint?.rx ?? 0.34) * w);
    const rRy = Math.max(16, (roiHint?.ry ?? 0.34) * h);

    let sumL = 0;
    let sumA = 0;
    let sumB = 0;
    let ringCnt = 0;

    for (let y = 0; y < h; y += 2) {
      for (let x = 0; x < w; x += 2) {
        const nd2 = ((x - rCx) / rRx) ** 2 + ((y - rCy) / rRy) ** 2;
        if (nd2 > 1.05 && nd2 <= 1.8) {
          const p = (y * w + x) * 4;
          const [L, A, B] = rgbToLab(rgba[p], rgba[p + 1], rgba[p + 2]);
          if (L > 18) {
            sumL += L;
            sumA += A;
            sumB += B;
            ringCnt++;
          }
        }
      }
    }
    const skinL = ringCnt > 10 ? sumL / ringCnt : 64;
    const skinA = ringCnt > 10 ? sumA / ringCnt : 9;
    const skinB = ringCnt > 10 ? sumB / ringCnt : 14;

    const scores = new Float32Array(w * h);
    const validScores: number[] = [];

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const idx = y * w + x;
        const nd2 = ((x - rCx) / rRx) ** 2 + ((y - rCy) / rRy) ** 2;
        if (nd2 > 1.0) continue;

        const p = idx * 4;
        const [L, A, B] = rgbToLab(rgba[p], rgba[p + 1], rgba[p + 2]);
        const [H, S, V] = rgbToHsvOpenCv(rgba[p], rgba[p + 1], rgba[p + 2]);

        const deltaLab = Math.sqrt(0.45 * (L - skinL) ** 2 + 1.75 * (A - skinA) ** 2 + 1.3 * (B - skinB) ** 2);
        const redBoost = Math.max(0, (A - Math.max(15, skinA + 6)) * 2.2);
        const yellowBoost = H >= 13 && H <= 48 && S > 38 && V > 85 ? Math.max(0, (B - skinB + 10) * 1.6) : 0;
        const darkBoost = V < 70 ? (75 - V) * 1.4 : 0;
        const prior = Math.max(0, 1.12 - 0.55 * nd2);

        const sc = (0.85 * deltaLab + redBoost + yellowBoost + darkBoost) * prior;
        scores[idx] = sc;
        validScores.push(sc);
      }
    }

    validScores.sort((a, b) => a - b);
    const p74 = validScores.length ? validScores[Math.floor(validScores.length * 0.72)] : 18;
    const thresh = Math.max(15, p74);

    let fgCount = 0;
    for (let i = 0; i < w * h; i++) {
      if (scores[i] >= thresh) {
        mask[i] = 255;
        fgCount++;
      }
    }

    if (fgCount < 90) {
      // Fallback elipse central da mira AR
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const nd2 = ((x - rCx) / (rRx * 0.5)) ** 2 + ((y - rCy) / (rRy * 0.4)) ** 2;
          if (nd2 <= 1.0) mask[y * w + x] = 255;
        }
      }
    }
  }

  // Calcular bounding box da ferida
  let minX = w;
  let maxX = 0;
  let minY = h;
  let maxY = 0;
  let woundPx = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (mask[y * w + x] > 0) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
        woundPx++;
      }
    }
  }

  // 2. Mapa de Profundidade (mm)
  const depthMm = new Float32Array(w * h);
  if (providedDepthMm && providedDepthMm.length === w * h) {
    depthMm.set(providedDepthMm);
  } else {
    const baseDistMm = Math.max(90, cameraDistanceCm * 10);
    const midX = (minX + maxX) * 0.5;
    const midY = (minY + maxY) * 0.5;
    const radX = Math.max(10, (maxX - minX) * 0.5);
    const radY = Math.max(10, (maxY - minY) * 0.5);

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const idx = y * w + x;
        const nx = (x - w * 0.5) / (w * 0.5);
        const ny = (y - h * 0.5) / (h * 0.5);
        const limb = baseDistMm + 10 * nx * nx + 4.5 * ny * ny;

        let crater = 0;
        if (mask[idx] > 0) {
          const rNorm = Math.min(1, Math.hypot((x - midX) / radX, (y - midY) / radY));
          const p = idx * 4;
          const [L] = rgbToLab(rgba[p], rgba[p + 1], rgba[p + 2]);
          const lumFactor = 0.78 + 0.35 * (1 - L / 100);
          crater = estimatedCraterMm * Math.pow(Math.max(0, 1 - rNorm * rNorm), 0.8) * lumFactor;
        }
        depthMm[idx] = limb + crater;
      }
    }
  }

  // 3. Estimar plano da pele saudável perilesional & classificar tecidos RYB em CIELAB+HSV
  const borderZ: number[] = [];
  for (let y = Math.max(0, minY - 12); y <= Math.min(h - 1, maxY + 12); y += 2) {
    for (let x = Math.max(0, minX - 12); x <= Math.min(w - 1, maxX + 12); x += 2) {
      const idx = y * w + x;
      if (mask[idx] === 0) {
        borderZ.push(depthMm[idx]);
      }
    }
  }
  borderZ.sort((a, b) => a - b);
  const healthySkinZ = borderZ.length ? borderZ[Math.floor(borderZ.length * 0.5)] : cameraDistanceCm * 10;

  const classMap = new Uint8Array(w * h); // 1=necro, 2=slough, 3=epith, 4=gran
  const craterDepths = new Float32Array(w * h);
  const woundDepthList: number[] = [];

  let areaNecroMm2 = 0;
  let areaSloughMm2 = 0;
  let areaEpithMm2 = 0;
  let areaGranMm2 = 0;
  let volumeMm3 = 0;
  let sumZ = 0;

  const midX = (minX + maxX) * 0.5;
  const midY = (minY + maxY) * 0.5;
  const halfSpanX = Math.max(8, (maxX - minX) * 0.5);
  const halfSpanY = Math.max(8, (maxY - minY) * 0.5);

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      if (mask[idx] === 0) continue;

      const z = depthMm[idx];
      sumZ += z;
      const dMm = Math.max(0, z - healthySkinZ);
      craterDepths[idx] = dMm;
      woundDepthList.push(dMm);

      const pxAreaMm2 = (z / fx) * (z / fy) * 1.04;
      volumeMm3 += dMm * pxAreaMm2;

      const p = idx * 4;
      const [L, aStar, bStar] = rgbToLab(rgba[p], rgba[p + 1], rgba[p + 2]);
      const [H, S, V] = rgbToHsvOpenCv(rgba[p], rgba[p + 1], rgba[p + 2]);
      const rEdge = Math.hypot((x - midX) / halfSpanX, (y - midY) / halfSpanY);

      if (V < 68 || L < 27 || (L < 37 && aStar < 16 && bStar < 18)) {
        classMap[idx] = 1;
        areaNecroMm2 += pxAreaMm2;
      } else if (
        (H >= 13 && H <= 48 && S > 32) ||
        (bStar > 14 && aStar < 18 && L > 38) ||
        (S <= 48 && V > 150 && aStar < 11)
      ) {
        classMap[idx] = 2;
        areaSloughMm2 += pxAreaMm2;
      } else if (
        (((H < 15 || H > 156) && S >= 24 && S <= 118 && V > 142 && L > 55) ||
          (rEdge > 0.72 && aStar >= 7 && aStar <= 26 && L > 58))
      ) {
        classMap[idx] = 3;
        areaEpithMm2 += pxAreaMm2;
      } else {
        classMap[idx] = 4;
        areaGranMm2 += pxAreaMm2;
      }
    }
  }

  woundDepthList.sort((a, b) => a - b);
  const maxDepthMm = woundDepthList.length ? woundDepthList[Math.floor(woundDepthList.length * 0.96)] : 0;
  const avgZ = woundPx > 0 ? sumZ / woundPx : healthySkinZ;

  const spanW_cm = ((maxX - minX) * (avgZ / fx)) / 10;
  const spanH_cm = ((maxY - minY) * (avgZ / fy)) / 10;
  const lengthCm = Number(Math.max(spanW_cm, spanH_cm).toFixed(2));
  const widthCm = Number(Math.min(spanW_cm, spanH_cm).toFixed(2));
  const maxDepthCm = Number((maxDepthMm / 10).toFixed(2));

  // 4. Construir malha 3D triangulada real sobre grelha regular e somar área 3D dos triângulos
  const pad = 16;
  const gMinX = Math.max(0, minX - pad);
  const gMaxX = Math.min(w - 1, maxX + pad);
  const gMinY = Math.max(0, minY - pad);
  const gMaxY = Math.min(h - 1, maxY + pad);
  const step = Math.max(2, Math.round(Math.max(gMaxX - gMinX, gMaxY - gMinY) / 48));

  const cols = Math.floor((gMaxX - gMinX) / step) + 1;
  const rows = Math.floor((gMaxY - gMinY) / step) + 1;

  const rawVerts: [number, number, number][] = [];
  const ceilingZArr: number[] = [];
  const isWoundVert: number[] = [];
  const rgbColors: [number, number, number][] = [];
  const rybColors: [number, number, number][] = [];

  let meanX = 0;
  let meanY = 0;

  for (let r = 0; r < rows; r++) {
    const py = gMinY + r * step;
    for (let c = 0; c < cols; c++) {
      const px = gMinX + c * step;
      const idx = py * w + px;
      const z = depthMm[idx];
      const X = ((px - cx) * z) / fx;
      const Y = ((py - cy) * z) / fy;
      meanX += X;
      meanY += Y;
      rawVerts.push([X, Y, z]);
      ceilingZArr.push(healthySkinZ);
      isWoundVert.push(mask[idx] > 0 ? 1 : 0);

      const p = idx * 4;
      const rn = Number((rgba[p] / 255).toFixed(3));
      const gn = Number((rgba[p + 1] / 255).toFixed(3));
      const bn = Number((rgba[p + 2] / 255).toFixed(3));
      rgbColors.push([rn, gn, bn]);

      const cls = classMap[idx];
      if (cls === 1) rybColors.push([0.16, 0.14, 0.18]);
      else if (cls === 2) rybColors.push([0.96, 0.82, 0.16]);
      else if (cls === 3) rybColors.push([0.98, 0.62, 0.78]);
      else if (cls === 4) rybColors.push([0.9, 0.18, 0.22]);
      else rybColors.push([rn, gn, bn]);
    }
  }

  const vCount = Math.max(1, rawVerts.length);
  meanX /= vCount;
  meanY /= vCount;

  const centeredVerts: [number, number, number][] = rawVerts.map(([X, Y, Z]) => [
    Number((X - meanX).toFixed(2)),
    Number((-(Y - meanY)).toFixed(2)),
    Number((-(Z - healthySkinZ)).toFixed(2)),
  ]);
  const centeredCeil = ceilingZArr.map(() => 0);

  const triangles: [number, number, number][] = [];
  let meshAreaMm2 = 0;

  const triArea3D = (a: [number, number, number], b: [number, number, number], c: [number, number, number]) => {
    const ux = b[0] - a[0];
    const uy = b[1] - a[1];
    const uz = b[2] - a[2];
    const vx = c[0] - a[0];
    const vy = c[1] - a[1];
    const vz = c[2] - a[2];
    const cxp = uy * vz - uz * vy;
    const cyp = uz * vx - ux * vz;
    const czp = ux * vy - uy * vx;
    return 0.5 * Math.hypot(cxp, cyp, czp);
  };

  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < cols - 1; c++) {
      const i00 = r * cols + c;
      const i10 = r * cols + (c + 1);
      const i01 = (r + 1) * cols + c;
      const i11 = (r + 1) * cols + (c + 1);

      triangles.push([i00, i10, i11]);
      triangles.push([i00, i11, i01]);

      if (isWoundVert[i00] + isWoundVert[i10] + isWoundVert[i11] >= 2) {
        meshAreaMm2 += triArea3D(rawVerts[i00], rawVerts[i10], rawVerts[i11]);
      }
      if (isWoundVert[i00] + isWoundVert[i11] + isWoundVert[i01] >= 2) {
        meshAreaMm2 += triArea3D(rawVerts[i00], rawVerts[i11], rawVerts[i01]);
      }
    }
  }

  const totalPixelAreaMm2 = areaNecroMm2 + areaSloughMm2 + areaEpithMm2 + areaGranMm2;
  const surfaceAreaCm2 = Number(((meshAreaMm2 > 10 ? meshAreaMm2 : totalPixelAreaMm2) / 100).toFixed(2));
  const volumeCm3 = Number((volumeMm3 / 1000).toFixed(2));

  const denom = Math.max(1e-6, totalPixelAreaMm2);
  const necroPct = Number(((areaNecroMm2 / denom) * 100).toFixed(1));
  const sloughPct = Number(((areaSloughMm2 / denom) * 100).toFixed(1));
  const granPct = Number(((areaGranMm2 / denom) * 100).toFixed(1));
  const epithPct = Number(Math.max(0, 100 - (necroPct + sloughPct + granPct)).toFixed(1));
  const debrisPct = Number((necroPct + sloughPct).toFixed(1));
  const viablePct = Number(Math.max(0, 100 - debrisPct).toFixed(1));

  // 5. Gerar imagens diagnósticas (Segmentação RYB + Mapa de Calor Profundidade)
  const rgbUrl = workCanvas.toDataURL('image/jpeg', 0.9);

  const segCanvas = document.createElement('canvas');
  segCanvas.width = w;
  segCanvas.height = h;
  const sCtx = segCanvas.getContext('2d')!;
  const segImg = sCtx.createImageData(w, h);

  const heatCanvas = document.createElement('canvas');
  heatCanvas.width = w;
  heatCanvas.height = h;
  const hCtx = heatCanvas.getContext('2d')!;
  const heatImg = hCtx.createImageData(w, h);

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      const p = idx * 4;
      const r0 = rgba[p];
      const g0 = rgba[p + 1];
      const b0 = rgba[p + 2];

      if (mask[idx] > 0) {
        let cr = 225;
        let cg = 45;
        let cb = 50;
        if (classMap[idx] === 1) [cr, cg, cb] = [35, 25, 30];
        else if (classMap[idx] === 2) [cr, cg, cb] = [245, 215, 35];
        else if (classMap[idx] === 3) [cr, cg, cb] = [250, 155, 195];

        // Detetar contorno
        const isEdge =
          x > 0 &&
          x < w - 1 &&
          y > 0 &&
          y < h - 1 &&
          (mask[idx - 1] === 0 || mask[idx + 1] === 0 || mask[idx - w] === 0 || mask[idx + w] === 0);

        if (isEdge) {
          segImg.data[p] = 255;
          segImg.data[p + 1] = 255;
          segImg.data[p + 2] = 255;
        } else {
          segImg.data[p] = Math.round(r0 * 0.42 + cr * 0.58);
          segImg.data[p + 1] = Math.round(g0 * 0.42 + cg * 0.58);
          segImg.data[p + 2] = Math.round(b0 * 0.42 + cb * 0.58);
        }

        const [hr, hg, hb] = turboColormap(craterDepths[idx] / Math.max(1.5, maxDepthMm));
        heatImg.data[p] = isEdge ? 255 : Math.round(r0 * 0.2 + hr * 0.8);
        heatImg.data[p + 1] = isEdge ? 255 : Math.round(g0 * 0.2 + hg * 0.8);
        heatImg.data[p + 2] = isEdge ? 255 : Math.round(b0 * 0.2 + hb * 0.8);
      } else {
        segImg.data[p] = r0;
        segImg.data[p + 1] = g0;
        segImg.data[p + 2] = b0;

        heatImg.data[p] = Math.round(r0 * 0.45);
        heatImg.data[p + 1] = Math.round(g0 * 0.45);
        heatImg.data[p + 2] = Math.round(b0 * 0.45);
      }
      segImg.data[p + 3] = 255;
      heatImg.data[p + 3] = 255;
    }
  }

  sCtx.putImageData(segImg, 0, 0);
  sCtx.strokeStyle = 'rgba(56, 189, 248, 0.85)';
  sCtx.lineWidth = 1.5;
  sCtx.strokeRect(minX, minY, maxX - minX, maxY - minY);
  sCtx.fillStyle = 'rgba(15, 23, 42, 0.88)';
  sCtx.fillRect(Math.max(6, minX), Math.max(6, minY - 24), 210, 20);
  sCtx.fillStyle = '#e0f2fe';
  sCtx.font = 'bold 11px sans-serif';
  sCtx.fillText(`${lengthCm.toFixed(1)} x ${widthCm.toFixed(1)} cm | Prof: ${maxDepthCm.toFixed(2)} cm`, Math.max(12, minX + 5), Math.max(20, minY - 10));

  hCtx.putImageData(heatImg, 0, 0);

  const dims: Dimensions3D = {
    length_cm: lengthCm,
    width_cm: widthCm,
    max_depth_cm: maxDepthCm,
    surface_area_cm2: surfaceAreaCm2,
    volume_cm3: volumeCm3,
  };

  const tc: TissueComposition = {
    total_debris_garbage_pct: debrisPct,
    viable_healthy_tissue_pct: viablePct,
    breakdown: {
      necrotic_eschar_black_pct: necroPct,
      slough_fibrin_yellow_pct: sloughPct,
      granulation_red_pct: granPct,
      epithelialization_pink_pct: epithPct,
    },
  };

  const infectionSigns: string[] = [];
  if (sloughPct >= 38) infectionSigns.push('Suspeita de biofilme / Esfacelo aderente');
  if (debrisPct >= 55) infectionSigns.push('Carga necrótica/fibrinosa elevada');

  const ts: TimeScale = {
    infection_signs: infectionSigns,
    exudate_level: debrisPct > 45 ? 'Abundante' : debrisPct > 20 ? 'Moderado' : 'Escasso',
    exudate_type: sloughPct > 35 ? 'Serofibrinoso' : 'Seroso',
    wound_edges: debrisPct > 40 ? 'Bem definidos com sinais ligeiros de maceração' : 'Bem definidos e regulares',
    periwound_skin: debrisPct > 48 ? 'Macerada' : 'Íntegra',
  };

  const matched = searchProtocolsClient(
    `${anatomicalLocation} ${comorbidities.join(' ')}`,
    protocols,
    anatomicalLocation,
    comorbidities,
    maxDepthCm,
    viablePct,
    debrisPct
  );

  const report = buildSClinicoNote(anatomicalLocation, dims, tc, ts, matched[0] || INITIAL_PROTOCOLS_CLIENT[0]);

  const mesh3d: Mesh3DPayload = {
    vertex_count: centeredVerts.length,
    triangle_count: triangles.length,
    vertices: centeredVerts,
    ceiling_z: centeredCeil,
    is_wound_vertex: isWoundVert,
    triangles,
    rgb_colors: rgbColors,
    ryb_colors: rybColors,
  };

  return {
    assessment_id: crypto.randomUUID(),
    saved_to_patient_record: false,
    depth_source: depthSourceLabel,
    anatomical_location: anatomicalLocation,
    comorbidities,
    media: {
      rgb_image_url: rgbUrl,
      segmented_mask_url: segCanvas.toDataURL('image/jpeg', 0.9),
      depth_heatmap_url: heatCanvas.toDataURL('image/jpeg', 0.9),
      depth_map_url: '',
    },
    dimensions_3d: dims,
    tissue_composition: tc,
    time_scale: ts,
    rag_matched_protocols: matched,
    clinical_report: report,
    mesh_3d: mesh3d,
  };
}
