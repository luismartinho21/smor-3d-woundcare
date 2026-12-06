from __future__ import annotations

import base64
import hashlib
import os
import re
import unicodedata
from typing import Any, Dict, List, Optional, Tuple

import httpx
import numpy as np


EMBEDDING_DIM = 1536

# Vocabulário clínico ponderado para indexação semântica determinística (1536 dimensões)
CLINICAL_CONCEPT_WEIGHTS = {
    "venosa": 3.5,
    "maleolo": 3.5,
    "maleolar": 3.5,
    "perna": 2.8,
    "terco": 2.5,
    "varizes": 2.5,
    "compressiva": 2.5,
    "sagrada": 3.8,
    "sacro": 3.8,
    "trocanter": 3.5,
    "calcaneo": 3.2,
    "pressao": 3.5,
    "imobilidade": 3.0,
    "acamado": 3.0,
    "categoria": 2.2,
    "diabetico": 4.0,
    "diabetes": 3.8,
    "plantar": 3.8,
    "metatarso": 3.8,
    "halux": 3.4,
    "neuropatica": 3.5,
    "hiperqueratose": 3.2,
    "arterial": 3.8,
    "isquemica": 3.8,
    "necrotico": 2.8,
    "necrose": 2.8,
    "escara": 3.0,
    "fibrina": 2.8,
    "esfacelo": 2.8,
    "granulacao": 2.6,
    "epitelizacao": 3.2,
    "superficial": 2.6,
    "profunda": 2.8,
    "cavidade": 3.0,
    "cirurgica": 3.6,
    "sutura": 3.6,
    "deiscencia": 3.8,
    "operat": 3.2,
    "macerada": 2.4,
    "maceracao": 2.4,
    "eritema": 2.4,
    "exsudado": 2.2,
}


def _normalize_pt(text: str) -> str:
    nfkd = unicodedata.normalize("NFKD", text.lower())
    clean = "".join(ch for ch in nfkd if not unicodedata.combining(ch))
    return re.sub(r"[^a-z0-9\s]", " ", clean)


def compute_clinical_embedding(text: str, dim: int = EMBEDDING_DIM) -> List[float]:
    """
    Gera um vetor semântico denso normalizado de 1536 dimensões (compatível com vector(1536) no pgvector)
    combinando hashing de conceitos clínicos em português e n-gramas de caracteres.
    """
    vec = np.zeros(dim, dtype=np.float32)
    norm_text = _normalize_pt(text)
    tokens = [tok for tok in norm_text.split() if len(tok) >= 2]

    for i, tok in enumerate(tokens):
        weight = 1.0
        for stem, w in CLINICAL_CONCEPT_WEIGHTS.items():
            if tok.startswith(stem) or stem in tok:
                weight = max(weight, w)

        # Projeção multi-hash assinada (Feature Hashing de Weinberger)
        for salt in ("w1:", "w2:", "w3:"):
            digest = hashlib.blake2b((salt + tok).encode("utf-8"), digest_size=8).digest()
            idx = int.from_bytes(digest[:4], "little") % dim
            sign = 1.0 if (digest[4] & 1) == 0 else -1.0
            vec[idx] += sign * weight

        # Bigramas clínicos adjacentes
        if i + 1 < len(tokens):
            bg = f"{tok}_{tokens[i + 1]}"
            digest = hashlib.blake2b(("bg:" + bg).encode("utf-8"), digest_size=8).digest()
            idx = int.from_bytes(digest[:4], "little") % dim
            sign = 1.0 if (digest[4] & 1) == 0 else -1.0
            vec[idx] += sign * 1.4

        # Trigramas de caracteres para tolerância a variações morfológicas
        padded = f"<{tok}>"
        for k in range(max(0, len(padded) - 2)):
            tri = padded[k : k + 3]
            digest = hashlib.blake2b(("tr:" + tri).encode("utf-8"), digest_size=6).digest()
            idx = int.from_bytes(digest[:4], "little") % dim
            sign = 1.0 if (digest[4] & 1) == 0 else -1.0
            vec[idx] += sign * 0.25

    norm = float(np.linalg.norm(vec))
    if norm > 1e-8:
        vec /= norm
    else:
        vec[0] = 1.0
    return np.round(vec, 6).tolist()


def build_rag_query_from_assessment(
    anatomical_location: str,
    comorbidities: List[str],
    dimensions_3d: Dict[str, float],
    tissue_composition: Dict[str, Any],
    time_scale: Dict[str, Any],
) -> str:
    """Constrói a consulta clínica estruturada para pesquisa semântica vetorial (RAG) na base de conhecimento."""
    bd = tissue_composition["breakdown"]
    depth = dimensions_3d["max_depth_cm"]
    debris = tissue_composition["total_debris_garbage_pct"]
    viable = tissue_composition["viable_healthy_tissue_pct"]

    descriptors = [anatomical_location] + comorbidities
    if depth >= 1.0:
        descriptors.append("cavidade profunda perda total espessura categoria iv")
    elif depth >= 0.35:
        descriptors.append("profundidade moderada tecido subcutaneo categoria iii")
    else:
        descriptors.append("lesao superficial perda parcial derme")

    if debris >= 35.0:
        descriptors.append("tecido desvitalizado esfacelo fibrina necrose desbridamento")
    if bd["necrotic_eschar_black_pct"] >= 20.0:
        descriptors.append("necrose escara negra")
    if viable >= 78.0 and depth <= 0.25:
        descriptors.append("predominio tecido viavel granulacao epitelizacao fase resolucao")

    descriptors.append(time_scale.get("exudate_level", ""))
    descriptors.append(time_scale.get("periwound_skin", ""))
    return " ".join(descriptors)


def rank_knowledge_base_protocols(
    query_text: str,
    protocols: List[Dict[str, Any]],
    anatomical_location: str = "",
    comorbidities: Optional[List[str]] = None,
    dimensions_3d: Optional[Dict[str, float]] = None,
    tissue_composition: Optional[Dict[str, Any]] = None,
    top_k: int = 2,
) -> List[Dict[str, Any]]:
    """
    Ordena os protocolos clínicos combinando similaridade vetorial cosseno (1536D)
    com regras clínicas de segurança (DGS / EPUAP / IWGDF).
    """
    if not protocols:
        return []

    q_vec = np.array(compute_clinical_embedding(query_text), dtype=np.float32)
    loc_norm = _normalize_pt(anatomical_location)
    comorb_norm = _normalize_pt(" ".join(comorbidities or []))
    depth_cm = (dimensions_3d or {}).get("max_depth_cm", 0.3)
    viable_pct = (tissue_composition or {}).get("viable_healthy_tissue_pct", 50.0)
    debris_pct = (tissue_composition or {}).get("total_debris_garbage_pct", 50.0)

    scored: List[Tuple[float, Dict[str, Any]]] = []
    for proto in protocols:
        emb = proto.get("embedding")
        if emb is not None and len(emb) == EMBEDDING_DIM:
            p_vec = np.array(emb, dtype=np.float32)
        else:
            doc_text = f"{proto['code']} {proto['name']} {proto['category']} {proto['clinical_criteria']} {proto.get('recommended_protocol', '')}"
            p_vec = np.array(compute_clinical_embedding(doc_text), dtype=np.float32)

        sim = float(np.dot(q_vec, p_vec))
        code = proto.get("code", "")

        # Reforço de decisão clínica especialista
        bonus = 0.0
        if ("plantar" in loc_norm or "metatarso" in loc_norm or "halux" in loc_norm or ("pe" in loc_norm and "diabet" in comorb_norm)) and code == "PE_DIABETICO_G2":
            bonus += 0.38
        if ("maleol" in loc_norm or "terco inferior" in loc_norm or "perna" in loc_norm) and ("venosa" in comorb_norm or "variz" in comorb_norm or "maleol" in loc_norm) and code == "ULC_VENOSA":
            bonus += 0.36
        if ("arterial" in comorb_norm or "isquem" in comorb_norm) and code == "ULC_ARTERIAL":
            bonus += 0.38
        if ("sagrada" in loc_norm or "sacro" in loc_norm or "trocanter" in loc_norm or "calcaneo" in loc_norm):
            if depth_cm >= 1.1 and code == "UPP_CAT_IV":
                bonus += 0.36
            elif 0.25 <= depth_cm < 1.1 and code == "UPP_CAT_III":
                bonus += 0.36
            elif depth_cm < 0.25 and code == "UPP_CAT_II":
                bonus += 0.34
        if ("cirurg" in loc_norm or "sutura" in loc_norm or "operat" in loc_norm) and code == "FERIDA_CIRURGICA_DEISCENCIA":
            bonus += 0.38
        if viable_pct >= 80.0 and debris_pct <= 20.0 and depth_cm <= 0.22 and code == "FERIDA_EPITELIZACAO":
            bonus += 0.34

        item = dict(proto)
        item["similarity_score"] = round(min(0.99, max(0.15, sim + bonus)), 3)
        item.pop("embedding", None)
        scored.append((sim + bonus, item))

    scored.sort(key=lambda x: x[0], reverse=True)
    return [item for _, item in scored[:top_k]]


async def generate_sclinico_report(
    anatomical_location: str,
    comorbidities: List[str],
    dimensions_3d: Dict[str, float],
    tissue_composition: Dict[str, Any],
    time_scale: Dict[str, Any],
    matched_protocols: List[Dict[str, Any]],
    rgb_image_bytes: Optional[bytes] = None,
) -> Dict[str, str]:
    """
    Gera a Descrição Clínica Automática pronta a copiar para o SClínico (PT-PT)
    e a Sugestão de Atuação baseada no protocolo RAG recuperado.
    Usa Gemini / GPT-4o VLM se chave configurada, ou o Motor Clínico Estruturado DGS/EPUAP local.
    """
    top_proto = matched_protocols[0] if matched_protocols else {
        "code": "FERIDA_CRONICA",
        "name": "Lesão Cutânea em Avaliação",
        "recommended_protocol": "Limpeza com SF 0,9% morno, gestão de tecido desvitalizado e controlo do equilíbrio húmido.",
    }

    bd = tissue_composition["breakdown"]
    debris_pct = tissue_composition["total_debris_garbage_pct"]
    viable_pct = tissue_composition["viable_healthy_tissue_pct"]
    slough_pct = bd["slough_fibrin_yellow_pct"]
    necrotic_pct = bd["necrotic_eschar_black_pct"]
    gran_pct = bd["granulation_red_pct"]
    epith_pct = bd["epithelialization_pink_pct"]

    length_cm = dimensions_3d["length_cm"]
    width_cm = dimensions_3d["width_cm"]
    depth_cm = dimensions_3d["max_depth_cm"]
    area_cm2 = dimensions_3d["surface_area_cm2"]
    vol_cm3 = dimensions_3d["volume_cm3"]

    edges = time_scale.get("wound_edges", "Bem definidos")
    periwound = time_scale.get("periwound_skin", "Íntegra")
    exudate_lvl = time_scale.get("exudate_level", "Moderado")
    exudate_type = time_scale.get("exudate_type", "Seroso")
    inf_signs = time_scale.get("infection_signs", [])

    # 1. Tentar VLM externo opcional (Gemini API) caso GEMINI_API_KEY esteja definido
    gemini_key = os.getenv("GEMINI_API_KEY", "").strip()
    if gemini_key and rgb_image_bytes:
        try:
            b64_img = base64.b64encode(rgb_image_bytes).decode("utf-8")
            prompt = (
                "És um Enfermeiro Especialista em Viabilidade Tecidular em Portugal (SNS / SClínico). "
                "Redige APENAS um parágrafo técnico conciso em Português de Portugal para o diário de enfermagem SClínico, "
                f"usando exatamente estas medições 3D: {length_cm} x {width_cm} cm, profundidade máxima {depth_cm} cm, "
                f"área 3D {area_cm2} cm², volume {vol_cm3} cm³. Localização: {anatomical_location}. "
                f"Hipótese RAG: {top_proto['name']}. Tecido desvitalizado: {debris_pct}% "
                f"({slough_pct}% fibrina/esfacelo, {necrotic_pct}% necrose/escara); "
                f"Tecido viável: {viable_pct}% ({gran_pct}% granulação, {epith_pct}% epitelização). "
                f"Exsudado: {exudate_lvl} ({exudate_type}). Bordos: {edges}. Pele perilesional: {periwound}. "
                f"Protocolo DGS/EPUAP de referência: {top_proto.get('recommended_protocol', '')}"
            )
            url = f"https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key={gemini_key}"
            payload = {
                "contents": [{
                    "parts": [
                        {"text": prompt},
                        {"inline_data": {"mime_type": "image/jpeg", "data": b64_img}},
                    ]
                }]
            }
            async with httpx.AsyncClient(timeout=12.0) as client:
                resp = await client.post(url, json=payload)
                if resp.status_code == 200:
                    data = resp.json()
                    txt = data["candidates"][0]["content"]["parts"][0]["text"].strip()
                    if txt:
                        return {
                            "ai_clinical_description": txt,
                            "recommended_action": top_proto.get("recommended_protocol", ""),
                            "engine_mode": "VLM Gemini + RAG Protocolos DGS/EPUAP",
                        }
        except Exception:
            pass

    # 2. Motor NLG Clínico Autónomo (Português de Portugal — Padrão SClínico / Escala TIME)
    if debris_pct >= 50.0:
        bed_phrase = (
            f"Leito da ferida maioritariamente preenchido por tecido desvitalizado ({debris_pct}%), "
            f"destacando-se {slough_pct}% de esfacelo fibrinoso amarelado e {necrotic_pct}% de tecido necrótico/escara, "
            f"coexistindo com {gran_pct}% de tecido de granulação viável e {epith_pct}% de epitelização periférica."
        )
    elif debris_pct >= 20.0:
        bed_phrase = (
            f"Leito da ferida de composição mista com {viable_pct}% de tecido viável "
            f"({gran_pct}% de granulação vermelha vascularizada e {epith_pct}% de epitelização) "
            f"e {debris_pct}% de tecido desvitalizado ({slough_pct}% de fibrina aderente e {necrotic_pct}% de necrose)."
        )
    else:
        bed_phrase = (
            f"Leito da ferida predominantemente limpo e viável ({viable_pct}%), constituído por "
            f"{gran_pct}% de tecido de granulação brilhante e {epith_pct}% de tecido de epitelização rosado nos bordos, "
            f"com presença residual de tecido desvitalizado ({debris_pct}%)."
        )

    # Sugestão terapêutica sintetizada segundo % de lixo e protocolo RAG
    if top_proto.get("code") == "ULC_ARTERIAL":
        action_phrase = (
            "Face à suspeita de compromisso arterial/isquémico, recomenda-se avaliação vascular prévia (IPTB) "
            "antes de qualquer desbridamento ou terapia compressiva, mantendo proteção seca da lesão."
        )
    elif debris_pct >= 30.0:
        debridement_type = "desbridamento autolítico/enzimático (ou cortante conservador se vascularização confirmada)"
        action_phrase = (
            f"Sugere-se avaliação para {debridement_type}, gestão de exsudado ({exudate_lvl.lower()}) "
            f"e proteção da pele perilesional ({periwound.lower()}), em conformidade com o protocolo para {top_proto['name']}."
        )
    elif debris_pct >= 12.0:
        action_phrase = (
            f"Sugere-se limpeza atraumática com SF 0,9% morno, desbridamento autolítico seletivo do esfacelo residual "
            f"e manutenção de meio húmido fisiológico."
        )
    else:
        action_phrase = (
            "Sugere-se proteção atraumática do neotecido de granulação/epitelização com penso de interface de silicone, "
            "espaçando as trocas para evitar traumatismo celular."
        )

    inf_note = f" Sinais de alerta observados: {', '.join(inf_signs)}." if inf_signs else ""

    clinical_text = (
        f"Lesão localizada em {anatomical_location}, compatível com {top_proto['name']}, "
        f"apresentando {length_cm:.1f} x {width_cm:.1f} cm de extensão, {depth_cm:.2f} cm de profundidade máxima "
        f"(área 3D: {area_cm2:.2f} cm²; volume cavitário: {vol_cm3:.2f} cm³). "
        f"{bed_phrase} "
        f"Exsudado {exudate_lvl.lower()} de características {exudate_type.lower()}. "
        f"Bordos {edges.lower()} e pele perilesional {periwound.lower()}.{inf_note} "
        f"{action_phrase}"
    )

    return {
        "ai_clinical_description": clinical_text,
        "recommended_action": top_proto.get("recommended_protocol", action_phrase),
        "engine_mode": "Motor Clínico Autónomo TIME + RAG DGS/EPUAP",
    }
