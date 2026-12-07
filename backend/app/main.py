from __future__ import annotations

import io
import json
import os
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

import cv2
import numpy as np
from fastapi import FastAPI, File, Form, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from .clinical_rag import (
    build_rag_query_from_assessment,
    generate_sclinico_report,
)
from .database import MEDIA_DIR, WoundRepository
from .wound_engine import (
    analyze_wound_3d_and_tissues,
    default_camera_intrinsics,
    estimate_depth_from_rgb,
    generate_clinical_demo_case,
    segment_wound_roi,
)


app = FastAPI(
    title="SMOR 3D — Medição AR & Análise Inteligente de Feridas (TIME / SClínico)",
    version="1.0.0",
    description="Microserviço clínico para reconstrução 3D sem contacto, segmentação RYB/CIELAB/HSV e RAG DGS/EPUAP.",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

repo = WoundRepository()
app.mount("/media", StaticFiles(directory=str(MEDIA_DIR)), name="media")


# ---------------------------------------------------------
# MODELOS PYDANTIC
# ---------------------------------------------------------
class CreatePatientRequest(BaseModel):
    name: str = Field(..., min_length=2)
    process_number: str = Field(..., min_length=2)
    birth_date: Optional[str] = None
    ward_bed: str = ""
    clinical_notes: str = ""
    comorbidities: List[str] = Field(default_factory=list)


class UpdateWoundRequest(BaseModel):
    anatomical_location: str = Field(..., min_length=2)
    wound_code: Optional[str] = None
    onset_date: Optional[str] = None
    status: str = "Ativa"


class CreateWoundRequest(BaseModel):
    patient_id: str
    anatomical_location: str = Field(..., min_length=2)
    wound_code: Optional[str] = None
    onset_date: Optional[str] = None
    status: str = "Ativa"


class UpsertProtocolRequest(BaseModel):
    code: str = Field(..., min_length=2)
    name: str = Field(..., min_length=3)
    category: str = Field(..., min_length=2)
    clinical_criteria: str = Field(..., min_length=10)
    recommended_protocol: str = Field(..., min_length=10)


class ValidateAssessmentRequest(BaseModel):
    nurse_validated: bool = True
    ai_clinical_description: Optional[str] = None
    nurse_name: Optional[str] = None


class DemoAnalyzeRequest(BaseModel):
    preset: str = "ulcera_venosa"
    wound_id: Optional[str] = None
    save_to_record: bool = True
    nurse_name: str = "Enf.ª Inês Martins"


# ---------------------------------------------------------
# UTILITÁRIOS DE FICHEIROS E PIPELINE COMPLETO
# ---------------------------------------------------------
def _save_analysis_media(
    assessment_id: str,
    rgb_bgr: np.ndarray,
    overlay_bgr: np.ndarray,
    depth_heatmap_bgr: np.ndarray,
    depth_map_mm: np.ndarray,
) -> Dict[str, str]:
    rgb_name = f"{assessment_id}_rgb.jpg"
    seg_name = f"{assessment_id}_ryb_seg.jpg"
    heat_name = f"{assessment_id}_depth_heat.jpg"
    npy_name = f"{assessment_id}_depth_mm.npy"

    cv2.imwrite(str(MEDIA_DIR / rgb_name), rgb_bgr, [int(cv2.IMWRITE_JPEG_QUALITY), 92])
    cv2.imwrite(str(MEDIA_DIR / seg_name), overlay_bgr, [int(cv2.IMWRITE_JPEG_QUALITY), 92])
    cv2.imwrite(str(MEDIA_DIR / heat_name), depth_heatmap_bgr, [int(cv2.IMWRITE_JPEG_QUALITY), 92])
    np.save(str(MEDIA_DIR / npy_name), depth_map_mm.astype(np.float16))

    return {
        "rgb_image_url": f"/media/{rgb_name}",
        "segmented_mask_url": f"/media/{seg_name}",
        "depth_heatmap_url": f"/media/{heat_name}",
        "depth_map_url": f"/media/{npy_name}",
    }


def _decode_depth_upload(raw_bytes: bytes, filename: str, target_shape: tuple[int, int]) -> np.ndarray:
    h, w = target_shape
    fname = (filename or "").lower()
    if fname.endswith(".npy"):
        arr = np.load(io.BytesIO(raw_bytes)).astype(np.float32)
    else:
        buf = np.frombuffer(raw_bytes, dtype=np.uint8)
        img = cv2.imdecode(buf, cv2.IMREAD_UNCHANGED)
        if img is None:
            raise ValueError("Não foi possível descodificar o mapa de profundidade.")
        if img.ndim == 3:
            img = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
        if img.dtype == np.uint16:
            # Convenção ARCore/ARKit 16-bit PNG: valor direto em milímetros (ou décimos de mm se > 5000)
            arr = img.astype(np.float32)
            if float(np.median(arr[arr > 0])) > 3000.0:
                arr = arr * 0.1
        else:
            # 8-bit relativo convertido para intervalo métrico plausível (200-212 mm)
            arr = 205.0 + (img.astype(np.float32) / 255.0) * 10.0

    if arr.shape[:2] != (h, w):
        arr = cv2.resize(arr, (w, h), interpolation=cv2.INTER_LINEAR)
    return arr


async def _execute_full_clinical_pipeline(
    bgr_image: np.ndarray,
    depth_map_mm: np.ndarray,
    wound_mask: np.ndarray,
    intrinsics: Dict[str, float],
    anatomical_location: str,
    comorbidities: List[str],
    wound_id: Optional[str] = None,
    save_to_record: bool = True,
    nurse_name: str = "Enf.ª Inês Martins",
    depth_source: str = "ARCore/ARKit RGB-D",
    assessed_at_override: Optional[str] = None,
    validated_override: bool = False,
) -> Dict[str, Any]:
    engine_out = analyze_wound_3d_and_tissues(bgr_image, depth_map_mm, wound_mask, intrinsics)
    if engine_out is None:
        raise HTTPException(status_code=422, detail="Não foi detetada área de ferida suficiente na imagem.")

    artifacts = engine_out.pop("_artifacts")
    dims = engine_out["dimensions_3d"]
    tissues = engine_out["tissue_composition"]
    time_scale = engine_out["time_scale"]

    rag_query = build_rag_query_from_assessment(anatomical_location, comorbidities, dims, tissues, time_scale)
    matched_protocols = repo.search_rag_protocols(
        rag_query,
        anatomical_location=anatomical_location,
        comorbidities=comorbidities,
        dimensions_3d=dims,
        tissue_composition=tissues,
        top_k=2,
    )

    ok_jpg, jpg_buf = cv2.imencode(".jpg", bgr_image)
    rgb_bytes = jpg_buf.tobytes() if ok_jpg else None

    report = await generate_sclinico_report(
        anatomical_location=anatomical_location,
        comorbidities=comorbidities,
        dimensions_3d=dims,
        tissue_composition=tissues,
        time_scale=time_scale,
        matched_protocols=matched_protocols,
        rgb_image_bytes=rgb_bytes,
    )

    aid = str(uuid.uuid4())
    media_urls = _save_analysis_media(
        aid,
        bgr_image,
        artifacts["overlay_bgr"],
        artifacts["depth_heatmap_bgr"],
        artifacts["depth_map_mm"],
    )

    bd = tissues["breakdown"]
    top_code = matched_protocols[0]["code"] if matched_protocols else None

    saved_record = None
    if save_to_record and wound_id:
        saved_record = repo.save_assessment(
            {
                "id": aid,
                "wound_id": wound_id,
                "nurse_name": nurse_name,
                **media_urls,
                "length_cm": dims["length_cm"],
                "width_cm": dims["width_cm"],
                "max_depth_cm": dims["max_depth_cm"],
                "surface_area_cm2": dims["surface_area_cm2"],
                "volume_cm3": dims["volume_cm3"],
                "necrotic_black_pct": bd["necrotic_eschar_black_pct"],
                "slough_yellow_pct": bd["slough_fibrin_yellow_pct"],
                "granulation_red_pct": bd["granulation_red_pct"],
                "epithelial_pink_pct": bd["epithelialization_pink_pct"],
                "infection_signs": time_scale["infection_signs"],
                "exudate_level": time_scale["exudate_level"],
                "exudate_type": time_scale["exudate_type"],
                "wound_edges": time_scale["wound_edges"],
                "periwound_skin": time_scale["periwound_skin"],
                "mesh_preview_json": engine_out["mesh_3d"],
                "matched_protocol_code": top_code,
                "ai_clinical_description": report["ai_clinical_description"],
                "recommended_action": report["recommended_action"],
                "nurse_validated": validated_override,
                "assessed_at": assessed_at_override,
            }
        )

    return {
        "assessment_id": aid,
        "saved_to_patient_record": bool(saved_record),
        "depth_source": depth_source,
        "anatomical_location": anatomical_location,
        "comorbidities": comorbidities,
        "media": media_urls,
        "dimensions_3d": dims,
        "tissue_composition": tissues,
        "time_scale": time_scale,
        "rag_matched_protocols": matched_protocols,
        "clinical_report": report,
        "mesh_3d": engine_out["mesh_3d"],
        "saved_assessment": saved_record,
    }


@app.on_event("startup")
async def seed_initial_clinical_ward() -> None:
    """Cria utentes de demonstração clínica no primeiro arranque para visualização imediata."""
    patients = repo.list_patients_with_wounds()
    if patients:
        return

    now = datetime.now(timezone.utc)
    p1 = repo.create_patient(
        name="Maria Adelaide Ferreira",
        process_number="SNS-294810394",
        birth_date="1948-04-12",
        comorbidities=["Insuficiência Venosa Crónica", "Hipertensão Arterial"],
    )
    w1 = repo.create_wound(
        patient_id=p1["id"],
        anatomical_location="Terço Inferior da Perna Direita (Região Maleolar Medial)",
        wound_code="ULC_VENOSA",
        onset_date=(now - timedelta(days=34)).date().isoformat(),
        status="Ativa",
    )

    p2 = repo.create_patient(
        name="António Joaquim Silva",
        process_number="SNS-183920411",
        birth_date="1941-11-03",
        comorbidities=["Imobilidade Pós-AVC", "Diabetes Tipo 2", "Desnutrição Proteica"],
    )
    w2 = repo.create_wound(
        patient_id=p2["id"],
        anatomical_location="Região Sagrada",
        wound_code="UPP_CAT_III",
        onset_date=(now - timedelta(days=21)).date().isoformat(),
        status="Ativa",
    )

    p3 = repo.create_patient(
        name="Manuel Augusto Costa",
        process_number="SNS-309182745",
        birth_date="1956-07-24",
        comorbidities=["Diabetes Tipo 2", "Neuropatia Periférica Sensitivo-Motora"],
    )
    w3 = repo.create_wound(
        patient_id=p3["id"],
        anatomical_location="Região Plantar — Cabeça do 1.º Metatarso Esquerdo",
        wound_code="PE_DIABETICO_G2",
        onset_date=(now - timedelta(days=18)).date().isoformat(),
        status="Ativa",
    )

    # Gerar histórico evolutivo longitudinal para a D. Maria Adelaide (D-14 -> Hoje)
    bgr_old, depth_old, mask_old, meta_old = generate_clinical_demo_case("ulcera_venosa")
    # Simular estado anterior ligeiramente maior e mais profundo há 14 dias
    depth_worse = depth_old.copy()
    depth_worse[mask_old > 0] += 1.6
    await _execute_full_clinical_pipeline(
        bgr_old,
        depth_worse,
        cv2.dilate(mask_old, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (9, 9)), iterations=1),
        meta_old["intrinsics"],
        w1["anatomical_location"],
        p1["comorbidities"],
        wound_id=w1["id"],
        save_to_record=True,
        nurse_name="Enf.º Pedro Azevedo",
        depth_source="Sensor LiDAR ARKit",
        assessed_at_override=(now - timedelta(days=10)).isoformat(),
        validated_override=True,
    )

    # Avaliação atual da D. Maria Adelaide
    await _execute_full_clinical_pipeline(
        bgr_old,
        depth_old,
        mask_old,
        meta_old["intrinsics"],
        w1["anatomical_location"],
        p1["comorbidities"],
        wound_id=w1["id"],
        save_to_record=True,
        nurse_name="Enf.ª Inês Martins",
        depth_source="Sensor LiDAR ARKit",
        assessed_at_override=(now - timedelta(hours=3)).isoformat(),
        validated_override=True,
    )

    # Avaliação atual do Sr. António (UPP Cat III) e Sr. Manuel (Pé Diabético)
    for preset_name, wound_obj, pat_obj in [
        ("upp_cat_iii", w2, p2),
        ("pe_diabetico", w3, p3),
    ]:
        bgr_c, depth_c, mask_c, meta_c = generate_clinical_demo_case(preset_name)
        await _execute_full_clinical_pipeline(
            bgr_c,
            depth_c,
            mask_c,
            meta_c["intrinsics"],
            wound_obj["anatomical_location"],
            pat_obj["comorbidities"],
            wound_id=wound_obj["id"],
            save_to_record=True,
            nurse_name="Enf.ª Inês Martins",
            depth_source="Sensor ToF / ARCore",
            assessed_at_override=(now - timedelta(hours=1)).isoformat(),
            validated_override=False,
        )


# ---------------------------------------------------------
# ENDPOINTS REST
# ---------------------------------------------------------
@app.get("/api/health")
def health_check() -> Dict[str, Any]:
    protos = repo.list_protocols()
    return {
        "status": "online",
        "database_backend": repo.backend_type,
        "protocols_loaded": len(protos),
        "vlm_mode": "Gemini VLM + RAG" if os.getenv("GEMINI_API_KEY") else "Autónomo DGS/EPUAP + RAG 1536D",
    }


@app.get("/api/dashboard/stats")
def dashboard_stats() -> Dict[str, Any]:
    patients = repo.list_patients_with_wounds()
    assessments = repo.list_assessments(limit=100)
    total_wounds = sum(len(p.get("wounds", [])) for p in patients)
    validated_cnt = sum(1 for a in assessments if a.get("nurse_validated"))
    avg_debris = round(
        float(np.mean([a["total_debris_pct"] for a in assessments])) if assessments else 0.0,
        1,
    )
    return {
        "total_patients": len(patients),
        "active_wounds": total_wounds,
        "total_assessments": len(assessments),
        "validated_assessments": validated_cnt,
        "avg_debris_pct": avg_debris,
        "database_backend": repo.backend_type,
    }


@app.get("/api/patients")
def get_patients() -> List[Dict[str, Any]]:
    return repo.list_patients_with_wounds()


@app.post("/api/patients")
def create_patient(req: CreatePatientRequest) -> Dict[str, Any]:
    try:
        return repo.create_patient(
            req.name,
            req.process_number,
            req.birth_date,
            req.comorbidities,
            req.ward_bed,
            req.clinical_notes,
        )
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Erro ao registar utente: {exc}")


@app.put("/api/patients/{patient_id}")
def update_patient(patient_id: str, req: CreatePatientRequest) -> Dict[str, Any]:
    try:
        updated = repo.update_patient(
            patient_id,
            req.name,
            req.process_number,
            req.birth_date,
            req.comorbidities,
            req.ward_bed,
            req.clinical_notes,
        )
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Erro ao atualizar utente: {exc}")
    if not updated:
        raise HTTPException(status_code=404, detail="Utente não encontrado.")
    return updated


@app.delete("/api/patients/{patient_id}")
def delete_patient(patient_id: str) -> Dict[str, Any]:
    if not repo.delete_patient(patient_id):
        raise HTTPException(status_code=404, detail="Utente não encontrado.")
    return {"deleted": True, "patient_id": patient_id}


@app.post("/api/wounds")
def create_wound(req: CreateWoundRequest) -> Dict[str, Any]:
    try:
        return repo.create_wound(req.patient_id, req.anatomical_location, req.wound_code, req.onset_date, req.status)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Erro ao registar ferida: {exc}")


@app.put("/api/wounds/{wound_id}")
def update_wound(wound_id: str, req: UpdateWoundRequest) -> Dict[str, Any]:
    updated = repo.update_wound(wound_id, req.anatomical_location, req.wound_code, req.onset_date, req.status)
    if not updated:
        raise HTTPException(status_code=404, detail="Ferida não encontrada.")
    return updated


@app.delete("/api/wounds/{wound_id}")
def delete_wound(wound_id: str) -> Dict[str, Any]:
    if not repo.delete_wound(wound_id):
        raise HTTPException(status_code=404, detail="Ferida não encontrada.")
    return {"deleted": True, "wound_id": wound_id}


@app.get("/api/wounds/{wound_id}/assessments")
def get_wound_assessments(wound_id: str) -> List[Dict[str, Any]]:
    return repo.list_assessments(wound_id=wound_id, limit=50)


@app.get("/api/assessments")
def get_recent_assessments(limit: int = Query(20, ge=1, le=100)) -> List[Dict[str, Any]]:
    return repo.list_assessments(limit=limit)


@app.get("/api/assessments/{assessment_id}")
def get_assessment_detail(assessment_id: str) -> Dict[str, Any]:
    record = repo.get_assessment(assessment_id, include_mesh=True)
    if not record:
        raise HTTPException(status_code=404, detail="Avaliação não encontrada.")
    protos = repo.list_protocols()
    matched = next((p for p in protos if p["code"] == record.get("matched_protocol_code")), None)
    record["matched_protocol"] = matched
    return record


@app.patch("/api/assessments/{assessment_id}/validate")
def validate_assessment(assessment_id: str, req: ValidateAssessmentRequest) -> Dict[str, Any]:
    updated = repo.validate_assessment(
        assessment_id=assessment_id,
        nurse_validated=req.nurse_validated,
        ai_clinical_description=req.ai_clinical_description,
        nurse_name=req.nurse_name,
    )
    if not updated:
        raise HTTPException(status_code=404, detail="Avaliação não encontrada.")
    return updated


@app.get("/api/knowledge-base")
def list_knowledge_base() -> List[Dict[str, Any]]:
    return repo.list_protocols()


@app.post("/api/knowledge-base")
def upsert_knowledge_base(req: UpsertProtocolRequest) -> Dict[str, Any]:
    return repo.create_or_update_protocol(req.model_dump())


@app.get("/api/knowledge-base/search")
def search_knowledge_base(q: str = Query(..., min_length=2)) -> List[Dict[str, Any]]:
    return repo.search_rag_protocols(q, anatomical_location=q, top_k=4)


@app.post("/api/demo/analyze-preset")
async def analyze_demo_preset(req: DemoAnalyzeRequest) -> Dict[str, Any]:
    bgr, depth_mm, mask, meta = generate_clinical_demo_case(req.preset)
    location = meta["anatomical_location"]
    comorbidities: List[str] = []

    if req.wound_id:
        ctx = repo.get_wound_context(req.wound_id)
        if ctx:
            location = ctx["anatomical_location"]
            comorbidities = ctx.get("comorbidities", [])

    return await _execute_full_clinical_pipeline(
        bgr_image=bgr,
        depth_map_mm=depth_mm,
        wound_mask=mask,
        intrinsics=meta["intrinsics"],
        anatomical_location=location,
        comorbidities=comorbidities,
        wound_id=req.wound_id,
        save_to_record=req.save_to_record and bool(req.wound_id),
        nurse_name=req.nurse_name,
        depth_source="Simulação Sensor LiDAR / ToF 3D (Matriz mm)",
    )


@app.post("/api/analyze")
async def analyze_uploaded_wound(
    rgb_image: UploadFile = File(...),
    depth_map: Optional[UploadFile] = File(None),
    wound_mask_file: Optional[UploadFile] = File(None),
    wound_id: Optional[str] = Form(None),
    anatomical_location: str = Form("Terço Inferior da Perna"),
    comorbidities_json: str = Form("[]"),
    camera_distance_cm: float = Form(22.0),
    estimated_crater_mm: float = Form(4.5),
    fx: Optional[float] = Form(None),
    fy: Optional[float] = Form(None),
    cx: Optional[float] = Form(None),
    cy: Optional[float] = Form(None),
    roi_hint_json: Optional[str] = Form(None),
    save_to_record: bool = Form(True),
    nurse_name: str = Form("Enf.ª Inês Martins"),
) -> Dict[str, Any]:
    raw_rgb = await rgb_image.read()
    buf = np.frombuffer(raw_rgb, dtype=np.uint8)
    bgr = cv2.imdecode(buf, cv2.IMREAD_COLOR)
    if bgr is None:
        raise HTTPException(status_code=400, detail="Ficheiro de imagem RGB inválido.")

    # Redimensionar imagens gigantes de câmara (ex: 12MP) preservando rácio para resposta < 400ms
    h0, w0 = bgr.shape[:2]
    max_side = max(h0, w0)
    if max_side > 960:
        scale = 960.0 / float(max_side)
        bgr = cv2.resize(bgr, (int(w0 * scale), int(h0 * scale)), interpolation=cv2.INTER_AREA)

    h, w = bgr.shape[:2]

    # Matriz intrínseca da câmara
    if all(v is not None and v > 0 for v in (fx, fy, cx, cy)):
        intrinsics = {"fx": float(fx), "fy": float(fy), "cx": float(cx), "cy": float(cy)}
    else:
        intrinsics = default_camera_intrinsics(w, h)

    # 1. Máscara da Ferida (fornecida pelo utilizador ou segmentada automaticamente em CIELAB/GrabCut)
    roi_hint = None
    if roi_hint_json:
        try:
            roi_hint = json.loads(roi_hint_json)
        except Exception:
            roi_hint = None

    if wound_mask_file is not None:
        raw_mask = await wound_mask_file.read()
        m_img = cv2.imdecode(np.frombuffer(raw_mask, dtype=np.uint8), cv2.IMREAD_GRAYSCALE)
        if m_img is None:
            wound_mask = segment_wound_roi(bgr, roi_hint=roi_hint)
        else:
            if m_img.shape[:2] != (h, w):
                m_img = cv2.resize(m_img, (w, h), interpolation=cv2.INTER_NEAREST)
            _, wound_mask = cv2.threshold(m_img, 127, 255, cv2.THRESH_BINARY)
    else:
        wound_mask = segment_wound_roi(bgr, roi_hint=roi_hint)

    # 2. Mapa de Profundidade (ARCore/ARKit 16-bit PNG / .npy ou Estimativa Monocular Calibrada)
    if depth_map is not None:
        raw_depth = await depth_map.read()
        try:
            depth_mm = _decode_depth_upload(raw_depth, depth_map.filename or "", (h, w))
            depth_source = f"Mapa RGB-D ({depth_map.filename})"
        except Exception as exc:
            raise HTTPException(status_code=400, detail=str(exc))
    else:
        depth_mm = estimate_depth_from_rgb(
            bgr,
            wound_mask,
            camera_distance_mm=max(80.0, camera_distance_cm * 10.0),
            estimated_max_crater_mm=max(0.5, estimated_crater_mm),
        )
        depth_source = f"Reconstrução Monocular Calibrada (Distância AR: {camera_distance_cm:.0f} cm)"

    # 3. Contexto do Utente / Ferida
    try:
        comorbidities = json.loads(comorbidities_json) if comorbidities_json else []
    except Exception:
        comorbidities = []

    if wound_id:
        ctx = repo.get_wound_context(wound_id)
        if ctx:
            anatomical_location = ctx["anatomical_location"]
            if not comorbidities:
                comorbidities = ctx.get("comorbidities", [])

    return await _execute_full_clinical_pipeline(
        bgr_image=bgr,
        depth_map_mm=depth_mm,
        wound_mask=wound_mask,
        intrinsics=intrinsics,
        anatomical_location=anatomical_location,
        comorbidities=comorbidities,
        wound_id=wound_id,
        save_to_record=save_to_record and bool(wound_id),
        nurse_name=nurse_name,
        depth_source=depth_source,
    )
