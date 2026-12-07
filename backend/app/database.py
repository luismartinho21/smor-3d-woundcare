from __future__ import annotations

import json
import os
import sqlite3
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

from .clinical_rag import compute_clinical_embedding, rank_knowledge_base_protocols


BASE_DIR = Path(__file__).resolve().parent.parent
STORAGE_DIR = BASE_DIR / "storage"
MEDIA_DIR = STORAGE_DIR / "media"
SQLITE_PATH = STORAGE_DIR / "smor_local.db"


INITIAL_PROTOCOLS = [
    {
        "code": "ULC_VENOSA",
        "name": "Úlcera de Perna de Etiologia Venosa",
        "category": "Vascular",
        "clinical_criteria": (
            "Localizada tipicamente no terço inferior da perna / região maleolar medial (zona da polaina). "
            "Bordos irregulares mas definidos, exsudado moderado a abundante, leito superficial a moderadamente "
            "profundo (0.1 a 0.6 cm) com esfacelo fibrinoso amarelado e tecido de granulação, frequentemente associada "
            "a maceração ou dermatite ocre perilesional."
        ),
        "recommended_protocol": (
            "Limpeza com solução salina 0,9% morna ou polihexanida (PHMB). Se tecido desvitalizado > 20%: "
            "desbridamento autolítico (hidrogel/hidrofibra) ou enzimático (colagenase). Controlo do exsudado com "
            "alginato de cálcio ou hidrofibra, proteção da pele perilesional com creme barreira (óxido de zinco) e "
            "terapia compressiva multicomponente após confirmação de IPTB >= 0,8 (Norma DGS)."
        ),
    },
    {
        "code": "UPP_CAT_II",
        "name": "Úlcera por Pressão — Categoria II",
        "category": "Úlcera por Pressão",
        "clinical_criteria": (
            "Perda parcial da espessura da derme apresentando-se como úlcera superficial (< 0.25 cm) com leito "
            "vermelho-rosado (granulação/epitelização) sem esfacelo nem escara significativa em zonas de pressão "
            "(região sagrada, trocânteres, calcâneos)."
        ),
        "recommended_protocol": (
            "Alívio imediato de pressão e reposicionamento programado (2/2h a 4/4h) em superfície viscoelástica/alternante. "
            "Limpeza suave com SF 0,9% morno e aplicação de espuma de poliuretano atraumática com silicone (EPUAP/NPIAP)."
        ),
    },
    {
        "code": "UPP_CAT_III",
        "name": "Úlcera por Pressão — Categoria III",
        "category": "Úlcera por Pressão",
        "clinical_criteria": (
            "Perda total da espessura da pele com visualização de tecido subcutâneo (profundidade 0.3 a 1.2 cm), "
            "frequentemente com esfacelo fibrinoso aderente e/ou foco de necrose central em região sagrada, trocânter ou calcâneo."
        ),
        "recommended_protocol": (
            "Descarga rigorosa em colchão de pressão alternada. Limpeza com solução surfactante/PHMB se suspeita de biofilme. "
            "Desbridamento autolítico/enzimático ou cortante conservador para remoção de necrose e fibrina. Preenchimento sem "
            "compressão excessiva da cavidade com hidrofibra/alginato (com prata iónica se sinais de infeção local)."
        ),
    },
    {
        "code": "UPP_CAT_IV",
        "name": "Úlcera por Pressão — Categoria IV",
        "category": "Úlcera por Pressão",
        "clinical_criteria": (
            "Perda total da espessura dos tecidos com cavidade profunda (> 1.1 cm) e potencial exposição de fáscia, "
            "músculo, tendão ou osso, necrose extensa e epibolia nos bordos."
        ),
        "recommended_protocol": (
            "Referenciação multidisciplinar urgente (Cirurgia Plástica / Equipa de Viabilidade Tecidular). Descarga absoluta, "
            "desbridamento cirúrgico (exceto escara seca estável em calcâneo isquémico) e avaliação para Terapia de Pressão Negativa (VAC)."
        ),
    },
    {
        "code": "PE_DIABETICO_G2",
        "name": "Úlcera do Pé Diabético — Grau 2",
        "category": "Neuropática / Metabólica",
        "clinical_criteria": (
            "Lesão localizada em zona plantar de hiperpressão (cabeças dos metatarsos, hálux) ou bordo do pé em utente "
            "com Diabetes Mellitus, bordos calosos/hiperqueratósicos e cavidade moderada a profunda."
        ),
        "recommended_protocol": (
            "Descarga mecânica obrigatória (bota walker / gesso de contacto total). Avaliação vascular (pulsos e IPTB) antes de "
            "desbridamento. Debaste de hiperqueratose perilesional por profissional treinado, teste probe-to-bone para despiste de "
            "osteomielite e otimização glicémica (IWGDF / DGS)."
        ),
    },
    {
        "code": "ULC_ARTERIAL",
        "name": "Úlcera Isquémica / Arterial",
        "category": "Vascular",
        "clinical_criteria": (
            "Lesão distal (dedos, dorso do pé, maléolo lateral), bordos demarcados em saca-bocados, leito pálido ou escara "
            "necrótica seca, exsudado escasso, membro frio e sem pelos."
        ),
        "recommended_protocol": (
            "CONTRAINDICADO desbridamento húmido/cortante e terapia compressiva antes de avaliação por Cirurgia Vascular (IPTB < 0,5). "
            "Manter escara seca protegida com antissético iodado e penso seco não oclusivo até revascularização."
        ),
    },
    {
        "code": "FERIDA_CIRURGICA_DEISCENCIA",
        "name": "Deiscência de Ferida Cirúrgica",
        "category": "Cirúrgica",
        "clinical_criteria": (
            "Abertura parcial ou total de sutura operatória com exposição subcutânea, leito misto de granulação e fibrina."
        ),
        "recommended_protocol": (
            "Irrigação estéril com SF 0,9% morno ou PHMB, remoção de esfacelo e preenchimento cavitário com hidrofibra/alginato "
            "ou Terapia por Pressão Negativa para aproximação dos bordos."
        ),
    },
    {
        "code": "FERIDA_EPITELIZACAO",
        "name": "Lesão Superficial em Fase de Granulação / Epitelização",
        "category": "Em Resolução",
        "clinical_criteria": (
            "Predomínio > 75% de tecido viável (granulação vermelha brilhante e bordos/ilhas rosadas nacaradas de epitelização), "
            "profundidade mínima (< 0.2 cm) e exsudado seroso escasso."
        ),
        "recommended_protocol": (
            "Proteger o neotecido epitelial! Irrigação suave apenas com SF 0,9% morno (evitar antisséticos citotóxicos) e aplicação "
            "de penso de interface de silicone atraumático, espaçando trocas (4 a 7 dias)."
        ),
    },
]


class WoundRepository:
    """
    Camada unificada de dados:
    - Usa PostgreSQL + pgvector se DATABASE_URL estiver configurado e acessível.
    - Caso contrário, usa automaticamente SQLite local + Pesquisa Vetorial 1536D em tempo real.
    """

    def __init__(self) -> None:
        STORAGE_DIR.mkdir(parents=True, exist_ok=True)
        MEDIA_DIR.mkdir(parents=True, exist_ok=True)
        self.database_url = os.getenv("DATABASE_URL", "").strip()
        self.backend_type = "sqlite_vector_local"

        if self.database_url.startswith("postgres"):
            try:
                import psycopg
                with psycopg.connect(self.database_url, connect_timeout=3) as conn:
                    with conn.cursor() as cur:
                        cur.execute("SELECT 1")
                self.backend_type = "postgresql_pgvector"
            except Exception as exc:
                print(f"[SMOR DB] PostgreSQL indisponível ({exc}); a ativar SQLite + Vetor Local automaticamente.")
                self.backend_type = "sqlite_vector_local"

        if self.backend_type == "sqlite_vector_local":
            self._init_sqlite()
        else:
            self._init_postgres()

    def _sqlite_conn(self) -> sqlite3.Connection:
        conn = sqlite3.connect(str(SQLITE_PATH))
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA foreign_keys = ON;")
        return conn

    def _init_sqlite(self) -> None:
        with self._sqlite_conn() as conn:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS wound_knowledge_base (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    code TEXT UNIQUE NOT NULL,
                    name TEXT NOT NULL,
                    category TEXT NOT NULL,
                    clinical_criteria TEXT NOT NULL,
                    recommended_protocol TEXT,
                    embedding_json TEXT,
                    updated_at TEXT DEFAULT CURRENT_TIMESTAMP
                );

                CREATE TABLE IF NOT EXISTS patients (
                    id TEXT PRIMARY KEY,
                    name TEXT NOT NULL,
                    process_number TEXT UNIQUE NOT NULL,
                    birth_date TEXT,
                    ward_bed TEXT DEFAULT '',
                    clinical_notes TEXT DEFAULT '',
                    comorbidities TEXT DEFAULT '[]',
                    created_at TEXT DEFAULT CURRENT_TIMESTAMP
                );

                CREATE TABLE IF NOT EXISTS patient_wounds (
                    id TEXT PRIMARY KEY,
                    patient_id TEXT NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
                    anatomical_location TEXT NOT NULL,
                    wound_type_id INTEGER REFERENCES wound_knowledge_base(id),
                    onset_date TEXT,
                    status TEXT DEFAULT 'Ativa',
                    created_at TEXT DEFAULT CURRENT_TIMESTAMP
                );

                CREATE TABLE IF NOT EXISTS wound_assessments (
                    id TEXT PRIMARY KEY,
                    wound_id TEXT NOT NULL REFERENCES patient_wounds(id) ON DELETE CASCADE,
                    nurse_id TEXT NOT NULL,
                    nurse_name TEXT DEFAULT 'Enf.ª Inês Martins',
                    rgb_image_url TEXT NOT NULL,
                    depth_map_url TEXT,
                    depth_heatmap_url TEXT,
                    segmented_mask_url TEXT,
                    length_cm REAL NOT NULL,
                    width_cm REAL NOT NULL,
                    max_depth_cm REAL DEFAULT 0.0,
                    surface_area_cm2 REAL NOT NULL,
                    volume_cm3 REAL DEFAULT 0.0,
                    necrotic_black_pct REAL DEFAULT 0.0,
                    slough_yellow_pct REAL DEFAULT 0.0,
                    granulation_red_pct REAL DEFAULT 0.0,
                    epithelial_pink_pct REAL DEFAULT 0.0,
                    total_debris_pct REAL GENERATED ALWAYS AS (ROUND(necrotic_black_pct + slough_yellow_pct, 1)) STORED,
                    infection_signs TEXT DEFAULT '[]',
                    exudate_level TEXT,
                    exudate_type TEXT,
                    wound_edges TEXT,
                    periwound_skin TEXT,
                    mesh_preview_json TEXT,
                    matched_protocol_code TEXT,
                    ai_clinical_description TEXT NOT NULL,
                    recommended_action TEXT,
                    nurse_validated INTEGER DEFAULT 0,
                    assessed_at TEXT DEFAULT CURRENT_TIMESTAMP
                );
                """
            )

            # Garantir colunas novas em bases SQLite já existentes
            existing_cols = {r["name"] for r in conn.execute("PRAGMA table_info(patients)").fetchall()}
            if "ward_bed" not in existing_cols:
                conn.execute("ALTER TABLE patients ADD COLUMN ward_bed TEXT DEFAULT '';")
            if "clinical_notes" not in existing_cols:
                conn.execute("ALTER TABLE patients ADD COLUMN clinical_notes TEXT DEFAULT '';")

            # Seed protocolos clínicos com embeddings 1536D
            existing = conn.execute("SELECT COUNT(*) AS cnt FROM wound_knowledge_base").fetchone()["cnt"]
            if existing == 0:
                for p in INITIAL_PROTOCOLS:
                    doc = f"{p['code']} {p['name']} {p['category']} {p['clinical_criteria']} {p['recommended_protocol']}"
                    emb = compute_clinical_embedding(doc)
                    conn.execute(
                        """
                        INSERT INTO wound_knowledge_base
                        (code, name, category, clinical_criteria, recommended_protocol, embedding_json)
                        VALUES (?, ?, ?, ?, ?, ?)
                        """,
                        (
                            p["code"],
                            p["name"],
                            p["category"],
                            p["clinical_criteria"],
                            p["recommended_protocol"],
                            json.dumps(emb),
                        ),
                    )
            conn.commit()

    def _init_postgres(self) -> None:
        import psycopg
        schema_file = BASE_DIR.parent / "sql" / "schema_pgvector.sql"
        if schema_file.exists():
            sql_text = schema_file.read_text(encoding="utf-8")
            with psycopg.connect(self.database_url) as conn:
                with conn.cursor() as cur:
                    cur.execute(sql_text)
                    cur.execute("ALTER TABLE wound_assessments ADD COLUMN IF NOT EXISTS depth_heatmap_url TEXT;")
                    cur.execute("ALTER TABLE patients ADD COLUMN IF NOT EXISTS ward_bed VARCHAR(120) DEFAULT '';")
                    cur.execute("ALTER TABLE patients ADD COLUMN IF NOT EXISTS clinical_notes TEXT DEFAULT '';")
                    # Atualizar embeddings vetoriais se nulos
                    cur.execute("SELECT id, code, name, category, clinical_criteria, recommended_protocol FROM wound_knowledge_base WHERE embedding IS NULL")
                    rows = cur.fetchall()
                    for r in rows:
                        doc = f"{r[1]} {r[2]} {r[3]} {r[4]} {r[5] or ''}"
                        emb_str = "[" + ",".join(str(v) for v in compute_clinical_embedding(doc)) + "]"
                        cur.execute("UPDATE wound_knowledge_base SET embedding = %s::vector WHERE id = %s", (emb_str, r[0]))
                conn.commit()

    # ---------------------------------------------------------
    # CATÁLOGO DE CONHECIMENTO & RAG
    # ---------------------------------------------------------
    def list_protocols(self, include_embeddings: bool = False) -> List[Dict[str, Any]]:
        if self.backend_type == "postgresql_pgvector":
            import psycopg
            with psycopg.connect(self.database_url) as conn:
                with conn.cursor() as cur:
                    cur.execute(
                        "SELECT id, code, name, category, clinical_criteria, recommended_protocol, updated_at FROM wound_knowledge_base ORDER BY id"
                    )
                    cols = [d[0] for d in cur.description]
                    return [dict(zip(cols, r)) for r in cur.fetchall()]

        with self._sqlite_conn() as conn:
            rows = conn.execute("SELECT * FROM wound_knowledge_base ORDER BY id").fetchall()
            out = []
            for r in rows:
                d = dict(r)
                emb_raw = d.pop("embedding_json", None)
                if include_embeddings and emb_raw:
                    d["embedding"] = json.loads(emb_raw)
                out.append(d)
            return out

    def create_or_update_protocol(self, payload: Dict[str, Any]) -> Dict[str, Any]:
        doc = f"{payload['code']} {payload['name']} {payload['category']} {payload['clinical_criteria']} {payload.get('recommended_protocol', '')}"
        emb = compute_clinical_embedding(doc)
        now_iso = datetime.now(timezone.utc).isoformat()

        if self.backend_type == "postgresql_pgvector":
            import psycopg
            emb_str = "[" + ",".join(str(v) for v in emb) + "]"
            with psycopg.connect(self.database_url) as conn:
                with conn.cursor() as cur:
                    cur.execute(
                        """
                        INSERT INTO wound_knowledge_base (code, name, category, clinical_criteria, recommended_protocol, embedding, updated_at)
                        VALUES (%s, %s, %s, %s, %s, %s::vector, CURRENT_TIMESTAMP)
                        ON CONFLICT (code) DO UPDATE SET
                            name = EXCLUDED.name,
                            category = EXCLUDED.category,
                            clinical_criteria = EXCLUDED.clinical_criteria,
                            recommended_protocol = EXCLUDED.recommended_protocol,
                            embedding = EXCLUDED.embedding,
                            updated_at = CURRENT_TIMESTAMP
                        RETURNING id, code, name, category, clinical_criteria, recommended_protocol
                        """,
                        (
                            payload["code"],
                            payload["name"],
                            payload["category"],
                            payload["clinical_criteria"],
                            payload.get("recommended_protocol", ""),
                            emb_str,
                        ),
                    )
                    row = cur.fetchone()
                conn.commit()
                return {
                    "id": row[0],
                    "code": row[1],
                    "name": row[2],
                    "category": row[3],
                    "clinical_criteria": row[4],
                    "recommended_protocol": row[5],
                }

        with self._sqlite_conn() as conn:
            conn.execute(
                """
                INSERT INTO wound_knowledge_base (code, name, category, clinical_criteria, recommended_protocol, embedding_json, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(code) DO UPDATE SET
                    name = excluded.name,
                    category = excluded.category,
                    clinical_criteria = excluded.clinical_criteria,
                    recommended_protocol = excluded.recommended_protocol,
                    embedding_json = excluded.embedding_json,
                    updated_at = excluded.updated_at
                """,
                (
                    payload["code"],
                    payload["name"],
                    payload["category"],
                    payload["clinical_criteria"],
                    payload.get("recommended_protocol", ""),
                    json.dumps(emb),
                    now_iso,
                ),
            )
            conn.commit()
            row = conn.execute("SELECT id, code, name, category, clinical_criteria, recommended_protocol, updated_at FROM wound_knowledge_base WHERE code = ?", (payload["code"],)).fetchone()
            return dict(row)

    def search_rag_protocols(
        self,
        query_text: str,
        anatomical_location: str = "",
        comorbidities: Optional[List[str]] = None,
        dimensions_3d: Optional[Dict[str, float]] = None,
        tissue_composition: Optional[Dict[str, Any]] = None,
        top_k: int = 2,
    ) -> List[Dict[str, Any]]:
        if self.backend_type == "postgresql_pgvector":
            import psycopg
            emb_str = "[" + ",".join(str(v) for v in compute_clinical_embedding(query_text)) + "]"
            with psycopg.connect(self.database_url) as conn:
                with conn.cursor() as cur:
                    cur.execute(
                        """
                        SELECT id, code, name, category, clinical_criteria, recommended_protocol,
                               1 - (embedding <=> %s::vector) AS cosine_sim
                        FROM wound_knowledge_base
                        ORDER BY embedding <=> %s::vector
                        LIMIT 8
                        """,
                        (emb_str, emb_str),
                    )
                    cols = [d[0] for d in cur.description]
                    protos = [dict(zip(cols, r)) for r in cur.fetchall()]
                    return rank_knowledge_base_protocols(
                        query_text, protos, anatomical_location, comorbidities, dimensions_3d, tissue_composition, top_k=top_k
                    )

        protos = self.list_protocols(include_embeddings=True)
        return rank_knowledge_base_protocols(
            query_text, protos, anatomical_location, comorbidities, dimensions_3d, tissue_composition, top_k=top_k
        )

    # ---------------------------------------------------------
    # UTENTES & FERIDAS
    # ---------------------------------------------------------
    def list_patients_with_wounds(self) -> List[Dict[str, Any]]:
        if self.backend_type == "postgresql_pgvector":
            import psycopg
            with psycopg.connect(self.database_url) as conn:
                with conn.cursor() as cur:
                    cur.execute("SELECT id::text, name, process_number, birth_date::text, COALESCE(ward_bed, '') AS ward_bed, COALESCE(clinical_notes, '') AS clinical_notes, comorbidities, created_at::text FROM patients ORDER BY created_at DESC")
                    p_cols = [d[0] for d in cur.description]
                    patients = [dict(zip(p_cols, r)) for r in cur.fetchall()]
                    for p in patients:
                        cur.execute(
                            """
                            SELECT pw.id::text, pw.patient_id::text, pw.anatomical_location, pw.wound_type_id,
                                   kb.code AS wound_type_code, kb.name AS wound_type_name,
                                   pw.onset_date::text, pw.status, pw.created_at::text,
                                   (SELECT COUNT(*) FROM wound_assessments wa WHERE wa.wound_id = pw.id) AS assessment_count
                            FROM patient_wounds pw
                            LEFT JOIN wound_knowledge_base kb ON kb.id = pw.wound_type_id
                            WHERE pw.patient_id = %s::uuid
                            ORDER BY pw.created_at DESC
                            """,
                            (p["id"],),
                        )
                        w_cols = [d[0] for d in cur.description]
                        p["wounds"] = [dict(zip(w_cols, wr)) for wr in cur.fetchall()]
                    return patients

        with self._sqlite_conn() as conn:
            p_rows = conn.execute("SELECT * FROM patients ORDER BY created_at DESC").fetchall()
            patients = []
            for pr in p_rows:
                p = dict(pr)
                p["comorbidities"] = json.loads(p["comorbidities"] or "[]")
                w_rows = conn.execute(
                    """
                    SELECT pw.*, kb.code AS wound_type_code, kb.name AS wound_type_name,
                           (SELECT COUNT(*) FROM wound_assessments wa WHERE wa.wound_id = pw.id) AS assessment_count
                    FROM patient_wounds pw
                    LEFT JOIN wound_knowledge_base kb ON kb.id = pw.wound_type_id
                    WHERE pw.patient_id = ?
                    ORDER BY pw.created_at DESC
                    """,
                    (p["id"],),
                ).fetchall()
                p["wounds"] = [dict(wr) for wr in w_rows]
                patients.append(p)
            return patients

    def create_patient(
        self,
        name: str,
        process_number: str,
        birth_date: Optional[str],
        comorbidities: List[str],
        ward_bed: str = "",
        clinical_notes: str = "",
    ) -> Dict[str, Any]:
        pid = str(uuid.uuid4())
        if self.backend_type == "postgresql_pgvector":
            import psycopg
            with psycopg.connect(self.database_url) as conn:
                with conn.cursor() as cur:
                    cur.execute(
                        """
                        INSERT INTO patients (id, name, process_number, birth_date, ward_bed, clinical_notes, comorbidities)
                        VALUES (%s::uuid, %s, %s, %s, %s, %s, %s::jsonb)
                        RETURNING id::text, name, process_number, birth_date::text, COALESCE(ward_bed, '') AS ward_bed, COALESCE(clinical_notes, '') AS clinical_notes, comorbidities, created_at::text
                        """,
                        (pid, name, process_number, birth_date or None, ward_bed, clinical_notes, json.dumps(comorbidities)),
                    )
                    cols = [d[0] for d in cur.description]
                    out = dict(zip(cols, cur.fetchone()))
                    out["wounds"] = []
                conn.commit()
                return out

        with self._sqlite_conn() as conn:
            conn.execute(
                "INSERT INTO patients (id, name, process_number, birth_date, ward_bed, clinical_notes, comorbidities) VALUES (?, ?, ?, ?, ?, ?, ?)",
                (pid, name, process_number, birth_date, ward_bed, clinical_notes, json.dumps(comorbidities)),
            )
            conn.commit()
            row = dict(conn.execute("SELECT * FROM patients WHERE id = ?", (pid,)).fetchone())
            row["comorbidities"] = json.loads(row["comorbidities"] or "[]")
            row["wounds"] = []
            return row

    def update_patient(
        self,
        patient_id: str,
        name: str,
        process_number: str,
        birth_date: Optional[str],
        comorbidities: List[str],
        ward_bed: str = "",
        clinical_notes: str = "",
    ) -> Optional[Dict[str, Any]]:
        if self.backend_type == "postgresql_pgvector":
            import psycopg
            with psycopg.connect(self.database_url) as conn:
                with conn.cursor() as cur:
                    cur.execute(
                        """
                        UPDATE patients
                        SET name = %s, process_number = %s, birth_date = %s,
                            ward_bed = %s, clinical_notes = %s, comorbidities = %s::jsonb
                        WHERE id = %s::uuid
                        RETURNING id::text
                        """,
                        (name, process_number, birth_date or None, ward_bed, clinical_notes, json.dumps(comorbidities), patient_id),
                    )
                    if not cur.fetchone():
                        return None
                conn.commit()
            return next((p for p in self.list_patients_with_wounds() if p["id"] == patient_id), None)

        with self._sqlite_conn() as conn:
            cur = conn.execute(
                """
                UPDATE patients
                SET name = ?, process_number = ?, birth_date = ?,
                    ward_bed = ?, clinical_notes = ?, comorbidities = ?
                WHERE id = ?
                """,
                (name, process_number, birth_date, ward_bed, clinical_notes, json.dumps(comorbidities), patient_id),
            )
            conn.commit()
            if cur.rowcount == 0:
                return None
        return next((p for p in self.list_patients_with_wounds() if p["id"] == patient_id), None)

    def delete_patient(self, patient_id: str) -> bool:
        if self.backend_type == "postgresql_pgvector":
            import psycopg
            with psycopg.connect(self.database_url) as conn:
                with conn.cursor() as cur:
                    cur.execute("DELETE FROM patients WHERE id = %s::uuid", (patient_id,))
                    deleted = cur.rowcount > 0
                conn.commit()
                return deleted

        with self._sqlite_conn() as conn:
            cur = conn.execute("DELETE FROM patients WHERE id = ?", (patient_id,))
            conn.commit()
            return cur.rowcount > 0

    def update_wound(
        self,
        wound_id: str,
        anatomical_location: str,
        wound_code: Optional[str] = None,
        onset_date: Optional[str] = None,
        status: str = "Ativa",
    ) -> Optional[Dict[str, Any]]:
        if self.backend_type == "postgresql_pgvector":
            import psycopg
            with psycopg.connect(self.database_url) as conn:
                with conn.cursor() as cur:
                    wt_id = None
                    if wound_code:
                        cur.execute("SELECT id FROM wound_knowledge_base WHERE code = %s", (wound_code,))
                        r = cur.fetchone()
                        wt_id = r[0] if r else None
                    cur.execute(
                        """
                        UPDATE patient_wounds
                        SET anatomical_location = %s, wound_type_id = COALESCE(%s, wound_type_id),
                            onset_date = %s, status = %s
                        WHERE id = %s::uuid
                        RETURNING id::text, patient_id::text, anatomical_location, wound_type_id, onset_date::text, status, created_at::text
                        """,
                        (anatomical_location, wt_id, onset_date or None, status, wound_id),
                    )
                    r = cur.fetchone()
                    if not r:
                        return None
                    cols = [d[0] for d in cur.description]
                    out = dict(zip(cols, r))
                conn.commit()
                return out

        with self._sqlite_conn() as conn:
            wt_id = None
            if wound_code:
                r = conn.execute("SELECT id FROM wound_knowledge_base WHERE code = ?", (wound_code,)).fetchone()
                wt_id = r["id"] if r else None
            cur = conn.execute(
                """
                UPDATE patient_wounds
                SET anatomical_location = ?, wound_type_id = COALESCE(?, wound_type_id),
                    onset_date = ?, status = ?
                WHERE id = ?
                """,
                (anatomical_location, wt_id, onset_date, status, wound_id),
            )
            conn.commit()
            if cur.rowcount == 0:
                return None
            return dict(conn.execute("SELECT * FROM patient_wounds WHERE id = ?", (wound_id,)).fetchone())

    def delete_wound(self, wound_id: str) -> bool:
        if self.backend_type == "postgresql_pgvector":
            import psycopg
            with psycopg.connect(self.database_url) as conn:
                with conn.cursor() as cur:
                    cur.execute("DELETE FROM patient_wounds WHERE id = %s::uuid", (wound_id,))
                    deleted = cur.rowcount > 0
                conn.commit()
                return deleted

        with self._sqlite_conn() as conn:
            cur = conn.execute("DELETE FROM patient_wounds WHERE id = ?", (wound_id,))
            conn.commit()
            return cur.rowcount > 0

    def create_wound(
        self,
        patient_id: str,
        anatomical_location: str,
        wound_code: Optional[str] = None,
        onset_date: Optional[str] = None,
        status: str = "Ativa",
    ) -> Dict[str, Any]:
        wid = str(uuid.uuid4())
        if self.backend_type == "postgresql_pgvector":
            import psycopg
            with psycopg.connect(self.database_url) as conn:
                with conn.cursor() as cur:
                    wt_id = None
                    if wound_code:
                        cur.execute("SELECT id FROM wound_knowledge_base WHERE code = %s", (wound_code,))
                        r = cur.fetchone()
                        wt_id = r[0] if r else None
                    cur.execute(
                        """
                        INSERT INTO patient_wounds (id, patient_id, anatomical_location, wound_type_id, onset_date, status)
                        VALUES (%s::uuid, %s::uuid, %s, %s, %s, %s)
                        RETURNING id::text, patient_id::text, anatomical_location, wound_type_id, onset_date::text, status, created_at::text
                        """,
                        (wid, patient_id, anatomical_location, wt_id, onset_date or None, status),
                    )
                    cols = [d[0] for d in cur.description]
                    out = dict(zip(cols, cur.fetchone()))
                conn.commit()
                return out

        with self._sqlite_conn() as conn:
            wt_id = None
            if wound_code:
                r = conn.execute("SELECT id FROM wound_knowledge_base WHERE code = ?", (wound_code,)).fetchone()
                wt_id = r["id"] if r else None
            conn.execute(
                """
                INSERT INTO patient_wounds (id, patient_id, anatomical_location, wound_type_id, onset_date, status)
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                (wid, patient_id, anatomical_location, wt_id, onset_date, status),
            )
            conn.commit()
            return dict(conn.execute("SELECT * FROM patient_wounds WHERE id = ?", (wid,)).fetchone())

    def get_wound_context(self, wound_id: str) -> Optional[Dict[str, Any]]:
        if self.backend_type == "postgresql_pgvector":
            import psycopg
            with psycopg.connect(self.database_url) as conn:
                with conn.cursor() as cur:
                    cur.execute(
                        """
                        SELECT pw.id::text, pw.anatomical_location, pw.status, p.id::text AS patient_id,
                               p.name AS patient_name, p.process_number, p.comorbidities
                        FROM patient_wounds pw
                        JOIN patients p ON p.id = pw.patient_id
                        WHERE pw.id = %s::uuid
                        """,
                        (wound_id,),
                    )
                    r = cur.fetchone()
                    if not r:
                        return None
                    cols = [d[0] for d in cur.description]
                    return dict(zip(cols, r))

        with self._sqlite_conn() as conn:
            r = conn.execute(
                """
                SELECT pw.id, pw.anatomical_location, pw.status, p.id AS patient_id,
                       p.name AS patient_name, p.process_number, p.comorbidities
                FROM patient_wounds pw
                JOIN patients p ON p.id = pw.patient_id
                WHERE pw.id = ?
                """,
                (wound_id,),
            ).fetchone()
            if not r:
                return None
            d = dict(r)
            d["comorbidities"] = json.loads(d["comorbidities"] or "[]")
            return d

    # ---------------------------------------------------------
    # AVALIAÇÕES 3D & HISTÓRICO EVOLUTIVO
    # ---------------------------------------------------------
    def save_assessment(self, record: Dict[str, Any]) -> Dict[str, Any]:
        aid = record.get("id") or str(uuid.uuid4())
        nurse_id = record.get("nurse_id") or "00000000-0000-0000-0000-000000000101"
        assessed_at = record.get("assessed_at") or datetime.now(timezone.utc).isoformat()

        if self.backend_type == "postgresql_pgvector":
            import psycopg
            with psycopg.connect(self.database_url) as conn:
                with conn.cursor() as cur:
                    cur.execute(
                        """
                        INSERT INTO wound_assessments (
                            id, wound_id, nurse_id, nurse_name,
                            rgb_image_url, depth_map_url, depth_heatmap_url, segmented_mask_url,
                            length_cm, width_cm, max_depth_cm, surface_area_cm2, volume_cm3,
                            necrotic_black_pct, slough_yellow_pct, granulation_red_pct, epithelial_pink_pct,
                            infection_signs, exudate_level, exudate_type, wound_edges, periwound_skin,
                            mesh_preview_json, matched_protocol_code, ai_clinical_description, recommended_action,
                            nurse_validated, assessed_at
                        ) VALUES (
                            %s::uuid, %s::uuid, %s::uuid, %s,
                            %s, %s, %s, %s,
                            %s, %s, %s, %s, %s,
                            %s, %s, %s, %s,
                            %s::jsonb, %s, %s, %s, %s,
                            %s::jsonb, %s, %s, %s,
                            %s, %s
                        )
                        """,
                        (
                            aid,
                            record["wound_id"],
                            nurse_id,
                            record.get("nurse_name", "Enf.ª Inês Martins"),
                            record["rgb_image_url"],
                            record.get("depth_map_url"),
                            record.get("depth_heatmap_url"),
                            record.get("segmented_mask_url"),
                            record["length_cm"],
                            record["width_cm"],
                            record["max_depth_cm"],
                            record["surface_area_cm2"],
                            record["volume_cm3"],
                            record["necrotic_black_pct"],
                            record["slough_yellow_pct"],
                            record["granulation_red_pct"],
                            record["epithelial_pink_pct"],
                            json.dumps(record.get("infection_signs", [])),
                            record.get("exudate_level"),
                            record.get("exudate_type"),
                            record.get("wound_edges"),
                            record.get("periwound_skin"),
                            json.dumps(record.get("mesh_preview_json")) if record.get("mesh_preview_json") else None,
                            record.get("matched_protocol_code"),
                            record["ai_clinical_description"],
                            record.get("recommended_action"),
                            bool(record.get("nurse_validated", False)),
                            assessed_at,
                        ),
                    )
                    if record.get("matched_protocol_code"):
                        cur.execute(
                            """
                            UPDATE patient_wounds
                            SET wound_type_id = COALESCE(wound_type_id, (SELECT id FROM wound_knowledge_base WHERE code = %s))
                            WHERE id = %s::uuid
                            """,
                            (record["matched_protocol_code"], record["wound_id"]),
                        )
                conn.commit()
            return self.get_assessment(aid)

        with self._sqlite_conn() as conn:
            conn.execute(
                """
                INSERT INTO wound_assessments (
                    id, wound_id, nurse_id, nurse_name,
                    rgb_image_url, depth_map_url, depth_heatmap_url, segmented_mask_url,
                    length_cm, width_cm, max_depth_cm, surface_area_cm2, volume_cm3,
                    necrotic_black_pct, slough_yellow_pct, granulation_red_pct, epithelial_pink_pct,
                    infection_signs, exudate_level, exudate_type, wound_edges, periwound_skin,
                    mesh_preview_json, matched_protocol_code, ai_clinical_description, recommended_action,
                    nurse_validated, assessed_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    aid,
                    record["wound_id"],
                    nurse_id,
                    record.get("nurse_name", "Enf.ª Inês Martins"),
                    record["rgb_image_url"],
                    record.get("depth_map_url"),
                    record.get("depth_heatmap_url"),
                    record.get("segmented_mask_url"),
                    record["length_cm"],
                    record["width_cm"],
                    record["max_depth_cm"],
                    record["surface_area_cm2"],
                    record["volume_cm3"],
                    record["necrotic_black_pct"],
                    record["slough_yellow_pct"],
                    record["granulation_red_pct"],
                    record["epithelial_pink_pct"],
                    json.dumps(record.get("infection_signs", [])),
                    record.get("exudate_level"),
                    record.get("exudate_type"),
                    record.get("wound_edges"),
                    record.get("periwound_skin"),
                    json.dumps(record.get("mesh_preview_json")) if record.get("mesh_preview_json") else None,
                    record.get("matched_protocol_code"),
                    record["ai_clinical_description"],
                    record.get("recommended_action"),
                    1 if record.get("nurse_validated") else 0,
                    assessed_at,
                ),
            )
            if record.get("matched_protocol_code"):
                conn.execute(
                    """
                    UPDATE patient_wounds
                    SET wound_type_id = COALESCE(wound_type_id, (SELECT id FROM wound_knowledge_base WHERE code = ?))
                    WHERE id = ?
                    """,
                    (record["matched_protocol_code"], record["wound_id"]),
                )
            conn.commit()
        return self.get_assessment(aid)

    def _deserialize_assessment(self, d: Dict[str, Any], include_mesh: bool = True) -> Dict[str, Any]:
        if isinstance(d.get("infection_signs"), str):
            d["infection_signs"] = json.loads(d["infection_signs"] or "[]")
        if isinstance(d.get("mesh_preview_json"), str):
            d["mesh_preview_json"] = json.loads(d["mesh_preview_json"]) if include_mesh and d["mesh_preview_json"] else None
        elif not include_mesh:
            d["mesh_preview_json"] = None
        d["nurse_validated"] = bool(d.get("nurse_validated"))
        for num_field in (
            "length_cm",
            "width_cm",
            "max_depth_cm",
            "surface_area_cm2",
            "volume_cm3",
            "necrotic_black_pct",
            "slough_yellow_pct",
            "granulation_red_pct",
            "epithelial_pink_pct",
            "total_debris_pct",
        ):
            if d.get(num_field) is not None:
                d[num_field] = float(d[num_field])
        d["viable_tissue_pct"] = round(max(0.0, 100.0 - float(d.get("total_debris_pct", 0.0))), 1)
        return d

    def get_assessment(self, assessment_id: str, include_mesh: bool = True) -> Optional[Dict[str, Any]]:
        if self.backend_type == "postgresql_pgvector":
            import psycopg
            with psycopg.connect(self.database_url) as conn:
                with conn.cursor() as cur:
                    cur.execute(
                        """
                        SELECT wa.id::text, wa.wound_id::text, wa.nurse_id::text, wa.nurse_name,
                               wa.rgb_image_url, wa.depth_map_url, wa.depth_heatmap_url, wa.segmented_mask_url,
                               wa.length_cm, wa.width_cm, wa.max_depth_cm, wa.surface_area_cm2, wa.volume_cm3,
                               wa.necrotic_black_pct, wa.slough_yellow_pct, wa.granulation_red_pct, wa.epithelial_pink_pct,
                               wa.total_debris_pct, wa.infection_signs, wa.exudate_level, wa.exudate_type,
                               wa.wound_edges, wa.periwound_skin, wa.mesh_preview_json, wa.matched_protocol_code,
                               wa.ai_clinical_description, wa.recommended_action, wa.nurse_validated, wa.assessed_at::text,
                               pw.anatomical_location, p.name AS patient_name, p.process_number
                        FROM wound_assessments wa
                        LEFT JOIN patient_wounds pw ON pw.id = wa.wound_id
                        LEFT JOIN patients p ON p.id = pw.patient_id
                        WHERE wa.id = %s::uuid
                        """,
                        (assessment_id,),
                    )
                    r = cur.fetchone()
                    if not r:
                        return None
                    cols = [c[0] for c in cur.description]
                    return self._deserialize_assessment(dict(zip(cols, r)), include_mesh=include_mesh)

        with self._sqlite_conn() as conn:
            r = conn.execute(
                """
                SELECT wa.*, pw.anatomical_location, p.name AS patient_name, p.process_number
                FROM wound_assessments wa
                LEFT JOIN patient_wounds pw ON pw.id = wa.wound_id
                LEFT JOIN patients p ON p.id = pw.patient_id
                WHERE wa.id = ?
                """,
                (assessment_id,),
            ).fetchone()
            if not r:
                return None
            return self._deserialize_assessment(dict(r), include_mesh=include_mesh)

    def list_assessments(self, wound_id: Optional[str] = None, limit: int = 30) -> List[Dict[str, Any]]:
        if self.backend_type == "postgresql_pgvector":
            import psycopg
            with psycopg.connect(self.database_url) as conn:
                with conn.cursor() as cur:
                    if wound_id:
                        cur.execute(
                            """
                            SELECT wa.id::text, wa.wound_id::text, wa.nurse_id::text, wa.nurse_name,
                                   wa.rgb_image_url, wa.depth_map_url, wa.depth_heatmap_url, wa.segmented_mask_url,
                                   wa.length_cm, wa.width_cm, wa.max_depth_cm, wa.surface_area_cm2, wa.volume_cm3,
                                   wa.necrotic_black_pct, wa.slough_yellow_pct, wa.granulation_red_pct, wa.epithelial_pink_pct,
                                   wa.total_debris_pct, wa.infection_signs, wa.exudate_level, wa.exudate_type,
                                   wa.wound_edges, wa.periwound_skin, wa.matched_protocol_code,
                                   wa.ai_clinical_description, wa.recommended_action, wa.nurse_validated, wa.assessed_at::text,
                                   pw.anatomical_location, p.name AS patient_name, p.process_number
                            FROM wound_assessments wa
                            LEFT JOIN patient_wounds pw ON pw.id = wa.wound_id
                            LEFT JOIN patients p ON p.id = pw.patient_id
                            WHERE wa.wound_id = %s::uuid
                            ORDER BY wa.assessed_at DESC LIMIT %s
                            """,
                            (wound_id, limit),
                        )
                    else:
                        cur.execute(
                            """
                            SELECT wa.id::text, wa.wound_id::text, wa.nurse_id::text, wa.nurse_name,
                                   wa.rgb_image_url, wa.depth_map_url, wa.depth_heatmap_url, wa.segmented_mask_url,
                                   wa.length_cm, wa.width_cm, wa.max_depth_cm, wa.surface_area_cm2, wa.volume_cm3,
                                   wa.necrotic_black_pct, wa.slough_yellow_pct, wa.granulation_red_pct, wa.epithelial_pink_pct,
                                   wa.total_debris_pct, wa.infection_signs, wa.exudate_level, wa.exudate_type,
                                   wa.wound_edges, wa.periwound_skin, wa.matched_protocol_code,
                                   wa.ai_clinical_description, wa.recommended_action, wa.nurse_validated, wa.assessed_at::text,
                                   pw.anatomical_location, p.name AS patient_name, p.process_number
                            FROM wound_assessments wa
                            LEFT JOIN patient_wounds pw ON pw.id = wa.wound_id
                            LEFT JOIN patients p ON p.id = pw.patient_id
                            ORDER BY wa.assessed_at DESC LIMIT %s
                            """,
                            (limit,),
                        )
                    cols = [c[0] for c in cur.description]
                    return [self._deserialize_assessment(dict(zip(cols, r)), include_mesh=False) for r in cur.fetchall()]

        with self._sqlite_conn() as conn:
            if wound_id:
                rows = conn.execute(
                    """
                    SELECT wa.*, pw.anatomical_location, p.name AS patient_name, p.process_number
                    FROM wound_assessments wa
                    LEFT JOIN patient_wounds pw ON pw.id = wa.wound_id
                    LEFT JOIN patients p ON p.id = pw.patient_id
                    WHERE wa.wound_id = ?
                    ORDER BY wa.assessed_at DESC LIMIT ?
                    """,
                    (wound_id, limit),
                ).fetchall()
            else:
                rows = conn.execute(
                    """
                    SELECT wa.*, pw.anatomical_location, p.name AS patient_name, p.process_number
                    FROM wound_assessments wa
                    LEFT JOIN patient_wounds pw ON pw.id = wa.wound_id
                    LEFT JOIN patients p ON p.id = pw.patient_id
                    ORDER BY wa.assessed_at DESC LIMIT ?
                    """,
                    (limit,),
                ).fetchall()
            return [self._deserialize_assessment(dict(r), include_mesh=False) for r in rows]

    def validate_assessment(
        self,
        assessment_id: str,
        nurse_validated: bool,
        ai_clinical_description: Optional[str] = None,
        nurse_name: Optional[str] = None,
    ) -> Optional[Dict[str, Any]]:
        if self.backend_type == "postgresql_pgvector":
            import psycopg
            with psycopg.connect(self.database_url) as conn:
                with conn.cursor() as cur:
                    cur.execute(
                        """
                        UPDATE wound_assessments
                        SET nurse_validated = %s,
                            ai_clinical_description = COALESCE(%s, ai_clinical_description),
                            nurse_name = COALESCE(%s, nurse_name)
                        WHERE id = %s::uuid
                        """,
                        (nurse_validated, ai_clinical_description, nurse_name, assessment_id),
                    )
                conn.commit()
            return self.get_assessment(assessment_id)

        with self._sqlite_conn() as conn:
            conn.execute(
                """
                UPDATE wound_assessments
                SET nurse_validated = ?,
                    ai_clinical_description = COALESCE(?, ai_clinical_description),
                    nurse_name = COALESCE(?, nurse_name)
                WHERE id = ?
                """,
                (1 if nurse_validated else 0, ai_clinical_description, nurse_name, assessment_id),
            )
            conn.commit()
        return self.get_assessment(assessment_id)
