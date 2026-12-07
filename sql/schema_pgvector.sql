-- ============================================================================
-- SMOR 3D Wound Care AI — PostgreSQL + pgvector Schema Completo (Escala TIME)
-- Compatível com DGS / EPUAP / EWMA & SClínico
-- ============================================================================

-- Ativar extensões necessárias (pgcrypto/gen_random_uuid já nativo no PG13+, vector para RAG)
CREATE EXTENSION IF NOT EXISTS vector;

-- 1. CATÁLOGO DINÂMICO DE TIPOS DE FERIDAS E PROTOCOLOS (Sempre Atualizável)
CREATE TABLE IF NOT EXISTS wound_knowledge_base (
    id SERIAL PRIMARY KEY,
    code VARCHAR(50) UNIQUE NOT NULL,           -- Ex: 'UPP_CAT_III', 'ULC_VENOSA', 'PE_DIABETICO_G2'
    name VARCHAR(150) NOT NULL,                 -- Ex: 'Úlcera por Pressão - Categoria III'
    category VARCHAR(100) NOT NULL,             -- Ex: 'Úlcera por Pressão', 'Vascular', 'Neuropática', 'Cirúrgica'
    clinical_criteria TEXT NOT NULL,            -- Características visuais/3D para a IA identificar
    recommended_protocol TEXT,                  -- Diretrizes de tratamento e limpeza (DGS / EPUAP / IWGDF)
    embedding vector(1536),                     -- Vetor para pesquisa semântica/visual instantânea (RAG)
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_wound_kb_category ON wound_knowledge_base(category);

-- 2. UTENTES / PACIENTES
CREATE TABLE IF NOT EXISTS patients (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name VARCHAR(150) NOT NULL DEFAULT 'Utente Anónimo',
    process_number VARCHAR(50) UNIQUE NOT NULL, -- Nº de processo hospitalar / SNS
    birth_date DATE,
    ward_bed VARCHAR(120) DEFAULT '',           -- Serviço / Cama / Unidade (ex: 'Cirurgia - Cama 14')
    clinical_notes TEXT DEFAULT '',             -- Alergias / Notas clínicas relevantes
    comorbidities JSONB DEFAULT '[]',           -- Ex: ["Diabetes Tipo 2", "Insuficiência Venosa", "Imobilidade"]
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 3. FERIDAS ATIVAS DO UTENTE (Uma ferida pode ter várias avaliações 3D ao longo do tempo)
CREATE TABLE IF NOT EXISTS patient_wounds (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    patient_id UUID REFERENCES patients(id) ON DELETE CASCADE,
    anatomical_location VARCHAR(100) NOT NULL,  -- Ex: 'Região Sagrada', 'Maléolo Medial Esquerdo'
    wound_type_id INT REFERENCES wound_knowledge_base(id),
    onset_date DATE,
    status VARCHAR(30) DEFAULT 'Ativa',         -- 'Ativa', 'Em Epitelização', 'Cicatrizada', 'Infeção Ativa'
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_patient_wounds_patient ON patient_wounds(patient_id);

-- 4. AVALIAÇÕES FOTOGRÁFICAS 3D & CARACTERÍSTICAS (Escala TIME)
CREATE TABLE IF NOT EXISTS wound_assessments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    wound_id UUID REFERENCES patient_wounds(id) ON DELETE CASCADE,
    nurse_id UUID NOT NULL,
    nurse_name VARCHAR(120) DEFAULT 'Enf.ª Especialista',

    -- Ficheiros (MinIO / S3 / Armazenamento Local)
    rgb_image_url TEXT NOT NULL,
    depth_map_url TEXT,                         -- Matriz 3D guardada em formato .npy ou 16-bit PNG
    segmented_mask_url TEXT,                    -- Imagem com as cores dos tecidos RYB mapeadas

    -- Medições 3D em Realidade Aumentada (Malha Delaunay + Plano Pele Saudável)
    length_cm NUMERIC(5,2) NOT NULL,            -- Comprimento máximo
    width_cm NUMERIC(5,2) NOT NULL,             -- Largura máxima perpendicular
    max_depth_cm NUMERIC(5,2) DEFAULT 0.00,     -- Profundidade máxima (3D)
    surface_area_cm2 NUMERIC(6,2) NOT NULL,     -- Área real de superfície 3D (Delaunay)
    volume_cm3 NUMERIC(6,2) DEFAULT 0.00,       -- Volume da cavidade 3D

    -- T (Tissue): Percentagem de "Lixo" vs Tecido Viável (Soma = 100%)
    necrotic_black_pct NUMERIC(5,2) DEFAULT 0,  -- % Necrose / Escara ("Lixo" negro/seco)
    slough_yellow_pct NUMERIC(5,2) DEFAULT 0,   -- % Fibrina / Esfacelo ("Lixo" amarelo/viscoso)
    granulation_red_pct NUMERIC(5,2) DEFAULT 0, -- % Granulação (Tecido limpo vermelho)
    epithelial_pink_pct NUMERIC(5,2) DEFAULT 0, -- % Epitelização (Pele nova rosa)
    total_debris_pct NUMERIC(5,2) GENERATED ALWAYS AS (necrotic_black_pct + slough_yellow_pct) STORED,

    -- I, M, E (Infeção, Humidade/Exsudado, Bordos e Pele Perilesional)
    infection_signs JSONB DEFAULT '[]',         -- Ex: ["Eritema perilesional", "Calor", "Purulência"]
    exudate_level VARCHAR(50),                  -- 'Seco', 'Escasso', 'Moderado', 'Abundante'
    exudate_type VARCHAR(50),                   -- 'Seroso', 'Sanguinolento', 'Seropurulento', 'Purulento'
    wound_edges VARCHAR(100),                   -- 'Bem definidos', 'Macerados', 'Epibolia (enrolados)'
    periwound_skin VARCHAR(100),                -- 'Íntegra', 'Macerada', 'Eritematosa', 'Descamação'

    -- Metadados de Malha 3D & Protocolo RAG Associado
    mesh_preview_json JSONB,
    matched_protocol_code VARCHAR(50),

    -- Relatório Gerado e Feedback para Active Learning
    ai_clinical_description TEXT NOT NULL,      -- Texto técnico completo gerado para o SClínico
    recommended_action TEXT,                    -- Sugestão de atuação segundo protocolo DGS/EPUAP
    nurse_validated BOOLEAN DEFAULT FALSE,      -- Se a enfermeira confirmou ou corrigiu os dados
    assessed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_assessments_wound_date ON wound_assessments(wound_id, assessed_at DESC);

-- Seed inicial do catálogo clínico (DGS Orientação 017/2011, EPUAP/NPIAP, IWGDF, EWMA)
INSERT INTO wound_knowledge_base (code, name, category, clinical_criteria, recommended_protocol)
VALUES
(
    'ULC_VENOSA',
    'Úlcera de Perna de Etiologia Venosa',
    'Vascular',
    'Localizada tipicamente no terço inferior da perna / região maleolar medial (zona da polaina). Bordos frequentemente irregulares mas definidos, exsudado moderado a abundante, leito superficial a moderadamente profundo (0.1 a 0.6 cm) com esfacelo fibrinoso amarelado e tecido de granulação, frequentemente associada a maceração ou dermatite ocre perilesional.',
    'Limpeza com solução salina 0,9% morna ou polihexanida (PHMB) sem pressão traumática. Se tecido desvitalizado (fibrina/necrose > 20%): desbridamento autolítico (hidrogel/fibra hidrodetersiva) ou enzimático (colagenase). Controlo do exsudado com alginato de cálcio ou hidrofibra, proteção da pele perilesional com creme barreira (óxido de zinco/película polimérica) e terapia compressiva multicomponente após confirmação de IPTB >= 0,8.'
),
(
    'UPP_CAT_II',
    'Úlcera por Pressão — Categoria II',
    'Úlcera por Pressão',
    'Perda parcial da espessura da derme apresentando-se como úlcera superficial (profundidade < 0.2 cm) com leito vermelho-rosado (granulação/epitelização) sem esfacelo nem escara necrótica significativa. Localizações típicas: região sagrada, trocânteres, calcâneos.',
    'Alívio imediato de pressão e reposicionamento programado (2/2h a 4/4h) em superfície de apoio viscoelástica/alternante. Limpeza suave com SF 0,9%. Manutenção de meio húmido fisiológico com penso hidrocolóide fino ou espuma de poliuretano atraumática com silicone.'
),
(
    'UPP_CAT_III',
    'Úlcera por Pressão — Categoria III',
    'Úlcera por Pressão',
    'Perda total da espessura da pele com visualização de tecido adiposo subcutâneo (profundidade típica 0.3 a 1.5 cm), frequentemente com esfacelo fibrinoso aderente e/ou foco de necrose húmida ou escara, podendo apresentar loca ou tunelização sem exposição direta de osso, tendão ou músculo.',
    'Descarga rigorosa da zona de pressão (superfície dinâmica de pressão alternada). Limpeza com solução antimicrobiana/surfactante (PHMB + betaína) se suspeita de biofilme. Desbridamento cortante conservador (se indicado e vascularização adequada) ou desbridamento autolítico/enzimático para remoção de necrose e fibrina. Preenchimento sem compressão excessiva da cavidade com hidrofibra/alginato (com prata se sinais de infeção local) e penso secundário absorvente.'
),
(
    'UPP_CAT_IV',
    'Úlcera por Pressão — Categoria IV',
    'Úlcera por Pressão',
    'Perda total da espessura dos tecidos com cavidade profunda (> 1.0 cm) e possível exposição de fáscia, músculo, tendão ou osso, frequentemente associada a necrose extensa (escara negra ou esfacelo denso), epibolia nos bordos e elevado risco de osteomielite.',
    'Avaliação multidisciplinar urgente (Cirurgia Plástica / Viabilidade Tecidular). Descarga absoluta da região anatómica. Desbridamento cirúrgico/cortante (exceto escara seca estável em calcâneo isquémico!). Gestão de carga bacteriana e exsudado, considerando Terapia de Feridas por Pressão Negativa (TFPN / VAC) após leito limpo.'
),
(
    'PE_DIABETICO_G2',
    'Úlcera Neuropática / Neuroisquémica do Pé Diabético (Grau 2)',
    'Neuropática / Metabólica',
    'Lesão localizada em zona plantar de hiperpressão (cabeças dos metatarsos, hálux) ou bordo do pé em utente diabético, com bordos calosos/hiperqueratósicos, profundidade moderada a elevada e potencial presença de esfacelo/necrose.',
    'Descarga mecânica obrigatória (gesso de contacto total ou bota walker amovível). Avaliação vascular (pulsos periféricos / IPTB / pressão digital) antes de qualquer desbridamento agressivo. Debaste de hiperqueratose perilesional por profissional treinado, controlo rigoroso de infeção (teste probe-to-bone) e monitorização metabólica.'
),
(
    'ULC_ARTERIAL',
    'Úlcera Isquémica / Arterial',
    'Vascular',
    'Lesão geralmente distal (dedos, dorso do pé, maléolo lateral ou face pré-tibial), bordos bem demarcados ("em saca-bocados"), leito pálido ou com escara necrótica seca/aderente, exsudado escasso, pele perilesional fria, pálida, brilhante e sem pelos.',
    'ATENÇÃO: NÃO realizar desbridamento cortante ou autolítico húmido em escara seca isquémica antes de avaliação por Cirurgia Vascular e revascularização (IPTB < 0,5 contraindica compressão e desbridamento húmido). Manter escara seca protegida com antissético iodado (iodopovidona solução) e penso seco protetor até parecer vascular.'
),
(
    'FERIDA_CIRURGICA_DEISCENCIA',
    'Deiscência de Ferida Cirúrgica (Cicatrização por 2ª Intenção)',
    'Cirúrgica',
    'Abertura parcial ou total de linha de sutura operatória com exposição de tecido subcutâneo, leito misto com granulação vermelha e áreas de fibrina, exsudado seroso a seropurulento.',
    'Irrigação estéril com SF 0,9% morno (ou PHMB se sinais inflamatórios/biofilme). Remoção de material desvitalizado ou fios soltos não funcionais. Preenchimento da cavidade com hidrofibra/alginato ou aplicação de Terapia por Pressão Negativa incisional/cavitária para acelerar granulação e aproximação dos bordos.'
),
(
    'FERIDA_EPITELIZACAO',
    'Lesão Superficial em Fase de Granulação / Epitelização',
    'Traumática / Em Resolução',
    'Predomínio > 75% de tecido viável (granulação vermelha brilhante uniforme e ilhas/bordos nacarados rosados de epitelização), profundidade mínima (< 0.2 cm), ausência ou presença residual (< 10%) de fibrina, exsudado escasso seroso.',
    'Proteger o neotecido epitelial frágil! Evitar limpeza agressiva ou antisséticos citotóxicos; irrigar suavemente apenas com SF 0,9% morno. Aplicar penso de interface atraumático (rede de silicone, hidrocolóide extrafino ou espuma com adesivo suave de silicone) espaçando as trocas (cada 4 a 7 dias) para não traumatizar os queratinócitos.'
)
ON CONFLICT (code) DO NOTHING;
