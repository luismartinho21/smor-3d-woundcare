from __future__ import annotations

import math
from typing import Any, Dict, List, Optional, Tuple

import cv2
import numpy as np
from scipy.spatial import Delaunay


# Cores clínicas padrão (BGR para OpenCV, RGB normalizado para malha 3D)
RYB_COLORS_BGR = {
    "necrotic": (30, 25, 35),       # Preto / Antracite (Necrose / Escara)
    "slough": (35, 215, 245),       # Amarelo clínico (Fibrina / Esfacelo)
    "granulation": (50, 45, 225),   # Vermelho vivo (Granulação)
    "epithelial": (195, 155, 250),  # Rosa nacarado (Epitelização)
}


def default_camera_intrinsics(width: int, height: int) -> Dict[str, float]:
    """Calcula matriz intrínseca padrão equivalente a câmara mobile ARCore/ARKit (~60° FOV)."""
    focal = 0.86 * float(max(width, height))
    return {
        "fx": round(focal, 2),
        "fy": round(focal, 2),
        "cx": round(width / 2.0, 2),
        "cy": round(height / 2.0, 2),
    }


def segment_wound_roi(
    bgr_image: np.ndarray,
    roi_hint: Optional[Dict[str, float]] = None,
) -> np.ndarray:
    """
    Segmenta automaticamente a Região de Interesse (ROI) da ferida em imagens RGB
    combinando saliência cromática no espaço CIELAB/HSV, limiarização adaptativa e GrabCut.
    Retorna máscara binária uint8 (H, W) onde 255 = ferida e 0 = pele saudável / fundo.
    """
    h, w = bgr_image.shape[:2]
    blurred = cv2.GaussianBlur(bgr_image, (5, 5), 0)
    lab = cv2.cvtColor(blurred, cv2.COLOR_BGR2LAB).astype(np.float32)
    hsv = cv2.cvtColor(blurred, cv2.COLOR_BGR2HSV).astype(np.float32)

    L, A, B = lab[:, :, 0], lab[:, :, 1], lab[:, :, 2]
    H, S, V = hsv[:, :, 0], hsv[:, :, 1], hsv[:, :, 2]

    # Definir janela de procura (hint do utilizador ou região central 78% da mira AR)
    yy, xx = np.mgrid[0:h, 0:w]
    if roi_hint and all(k in roi_hint for k in ("cx", "cy", "rx", "ry")):
        cx = roi_hint["cx"] * w
        cy = roi_hint["cy"] * h
        rx = max(12.0, roi_hint["rx"] * w)
        ry = max(12.0, roi_hint["ry"] * h)
    else:
        cx, cy = w * 0.5, h * 0.5
        rx, ry = w * 0.38, h * 0.38

    norm_dist2 = ((xx - cx) / rx) ** 2 + ((yy - cy) / ry) ** 2
    inside_search = norm_dist2 <= 1.0
    periwound_ring = (norm_dist2 > 1.05) & (norm_dist2 <= 1.85) & (V > 45)

    if np.sum(periwound_ring) < 100:
        periwound_ring = (norm_dist2 > 0.75) & (norm_dist2 <= 1.45)

    # Estimar cor mediana da pele saudável circundante em CIELAB
    skin_L = float(np.median(L[periwound_ring])) if np.any(periwound_ring) else 165.0
    skin_A = float(np.median(A[periwound_ring])) if np.any(periwound_ring) else 136.0
    skin_B = float(np.median(B[periwound_ring])) if np.any(periwound_ring) else 142.0

    # Distância cromática CIELAB face à pele saudável + assinaturas específicas RYB
    delta_lab = np.sqrt(
        0.45 * (L - skin_L) ** 2 + 1.65 * (A - skin_A) ** 2 + 1.25 * (B - skin_B) ** 2
    )
    red_granulation_score = np.clip((A - max(142.0, skin_A + 7.0)) * 2.4, 0, 100)
    yellow_slough_score = np.where(
        (H >= 13) & (H <= 46) & (S > 42) & (V > 90),
        np.clip((B - skin_B + 12.0) * 1.8, 0, 85),
        0.0,
    )
    dark_eschar_score = np.where(
        (V < min(72.0, skin_L * 0.52)) & inside_search,
        np.clip((80.0 - V) * 1.6, 0, 95),
        0.0,
    )

    spatial_prior = np.clip(1.15 - 0.55 * norm_dist2, 0.0, 1.0)
    wound_score = (0.85 * delta_lab + red_granulation_score + yellow_slough_score + dark_eschar_score) * spatial_prior
    wound_score[~inside_search] = 0.0

    valid_scores = wound_score[inside_search]
    if valid_scores.size == 0 or float(np.max(valid_scores)) < 12.0:
        # Fallback elipse central caso imagem seja uniforme
        fallback = np.zeros((h, w), dtype=np.uint8)
        cv2.ellipse(
            fallback,
            (int(cx), int(cy)),
            (int(rx * 0.45), int(ry * 0.35)),
            0,
            0,
            360,
            255,
            -1,
        )
        return fallback

    thresh_val = max(22.0, float(np.percentile(valid_scores, 74)))
    coarse_mask = (wound_score >= thresh_val).astype(np.uint8) * 255

    # Limpeza morfológica
    k_close = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (11, 11))
    k_open = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (7, 7))
    coarse_mask = cv2.morphologyEx(coarse_mask, cv2.MORPH_CLOSE, k_close, iterations=2)
    coarse_mask = cv2.morphologyEx(coarse_mask, cv2.MORPH_OPEN, k_open, iterations=1)

    # Refinamento GrabCut se houver frente e fundo suficientes
    fg_px = int(np.sum(coarse_mask > 0))
    if 150 < fg_px < int(0.75 * h * w):
        gc_mask = np.full((h, w), cv2.GC_PR_BGD, dtype=np.uint8)
        gc_mask[~inside_search] = cv2.GC_BGD
        eroded_fg = cv2.erode(coarse_mask, k_open, iterations=1)
        dilated_fg = cv2.dilate(coarse_mask, k_close, iterations=2)
        gc_mask[dilated_fg > 0] = cv2.GC_PR_FGD
        gc_mask[eroded_fg > 0] = cv2.GC_FGD

        bgd_model = np.zeros((1, 65), np.float64)
        fgd_model = np.zeros((1, 65), np.float64)
        try:
            cv2.grabCut(bgr_image, gc_mask, None, bgd_model, fgd_model, 2, cv2.GC_INIT_WITH_MASK)
            refined = np.where(
                (gc_mask == cv2.GC_FGD) | (gc_mask == cv2.GC_PR_FGD), 255, 0
            ).astype(np.uint8)
            if int(np.sum(refined > 0)) > 120:
                coarse_mask = refined
        except cv2.error:
            pass

    # Selecionar componente principal (ou componentes contíguos centrais) e preencher buracos internos
    contours, _ = cv2.findContours(coarse_mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    if not contours:
        fallback = np.zeros((h, w), dtype=np.uint8)
        cv2.ellipse(fallback, (int(cx), int(cy)), (int(rx * 0.4), int(ry * 0.3)), 0, 0, 360, 255, -1)
        return fallback

    # Pontuar contornos por área e proximidade ao centro da mira AR
    def contour_rank(cnt: np.ndarray) -> float:
        area = cv2.contourArea(cnt)
        if area < 80:
            return -1.0
        m = cv2.moments(cnt)
        if m["m00"] == 0:
            return area
        mcx = m["m10"] / m["m00"]
        mcy = m["m01"] / m["m00"]
        dist_penalty = 1.0 + 1.5 * (((mcx - cx) / w) ** 2 + ((mcy - cy) / h) ** 2)
        return float(area / dist_penalty)

    best_contour = max(contours, key=contour_rank)
    final_mask = np.zeros((h, w), dtype=np.uint8)
    cv2.drawContours(final_mask, [best_contour], -1, 255, thickness=cv2.FILLED)
    final_mask = cv2.GaussianBlur(final_mask, (7, 7), 0)
    _, final_mask = cv2.threshold(final_mask, 127, 255, cv2.THRESH_BINARY)
    return final_mask


def estimate_depth_from_rgb(
    bgr_image: np.ndarray,
    wound_mask: np.ndarray,
    camera_distance_mm: float = 220.0,
    estimated_max_crater_mm: float = 4.5,
) -> np.ndarray:
    """
    Reconstrói um Mapa de Profundidade métrico (mm) quando o dispositivo não envia matriz LiDAR/ToF bruta,
    combinando curvatura anatómica 3D, distância de captura e relevo fotométrico/tecidual do leito.
    """
    h, w = bgr_image.shape[:2]
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)

    # Curvatura suave anatómica (ex: convexidade cilíndrica ligeira do membro/região anatómica)
    nx = (xx - w * 0.5) / (w * 0.5)
    ny = (yy - h * 0.5) / (h * 0.5)
    limb_curvature_mm = 11.0 * (nx ** 2) + 4.5 * (ny ** 2)

    # Distância assinada ao bordo da ferida para modelar a parede da cratera
    dist_inside = cv2.distanceTransform((wound_mask > 0).astype(np.uint8), cv2.DIST_L2, 5)
    max_dist = float(np.max(dist_inside)) if np.any(wound_mask > 0) else 1.0
    norm_crater = np.clip(dist_inside / max(1.0, max_dist * 0.68), 0.0, 1.0)
    crater_profile = np.power(np.sin(norm_crater * (math.pi / 2.0)), 1.15)

    # Modulação micro-topográfica a partir da luminância CIELAB (zonas mais escuras/úmidas ligeiramente mais fundas)
    lab = cv2.cvtColor(bgr_image, cv2.COLOR_BGR2LAB).astype(np.float32)
    lum_norm = 1.0 - np.clip(lab[:, :, 0] / 255.0, 0.0, 1.0)
    lum_smooth = cv2.GaussianBlur(lum_norm, (9, 9), 0)

    crater_depth_mm = estimated_max_crater_mm * crater_profile * (0.72 + 0.42 * lum_smooth)
    crater_depth_mm = cv2.GaussianBlur(crater_depth_mm.astype(np.float32), (11, 11), 0)

    depth_map_mm = float(camera_distance_mm) + limb_curvature_mm + crater_depth_mm
    return depth_map_mm.astype(np.float32)


def _suppress_specular_glare(bgr_image: np.ndarray, wound_mask: np.ndarray) -> Tuple[np.ndarray, float]:
    """
    Filtra reflexos especulares de humidade/flash dentro da ferida usando cv2.inpaint
    para impedir que brilho branco seja classificado falsamente como fibrina/epitelização.
    Devolve (bgr_corrigido, fração_brilho_húmido).
    """
    hsv = cv2.cvtColor(bgr_image, cv2.COLOR_BGR2HSV)
    glare = ((hsv[:, :, 2] > 238) & (hsv[:, :, 1] < 26) & (wound_mask > 0)).astype(np.uint8) * 255
    wound_px = max(1, int(np.sum(wound_mask > 0)))
    glare_ratio = float(np.sum(glare > 0)) / float(wound_px)

    if 0 < np.sum(glare > 0) < 0.25 * wound_px:
        glare_dilated = cv2.dilate(glare, np.ones((3, 3), np.uint8), iterations=1)
        cleaned = cv2.inpaint(bgr_image, glare_dilated, 3, cv2.INPAINT_TELEA)
        return cleaned, glare_ratio
    return bgr_image, glare_ratio


def _fit_healthy_skin_plane(
    X_mm: np.ndarray,
    Y_mm: np.ndarray,
    Z_mm: np.ndarray,
    border_mask: np.ndarray,
) -> Tuple[np.ndarray, float]:
    """
    Reconstrói o plano virtual 3D da pele saudável intacta Z_teto(X, Y) = a*X + b*Y + c
    por mínimos quadrados robustos sobre o anel perilesional.
    """
    valid_border = (border_mask > 0) & np.isfinite(Z_mm) & (Z_mm > 20.0)
    pts_count = int(np.sum(valid_border))
    if pts_count < 30:
        fallback_z = float(np.nanmedian(Z_mm[Z_mm > 20.0])) if np.any(Z_mm > 20.0) else 220.0
        return np.full_like(Z_mm, fallback_z, dtype=np.float32), fallback_z

    xb = X_mm[valid_border]
    yb = Y_mm[valid_border]
    zb = Z_mm[valid_border]

    # Filtrar outliers do bordo (ex: fundo distante caso a ferida esteja perto do limite do membro)
    q15, q85 = np.percentile(zb, [15, 85])
    iqr = max(2.0, float(q85 - q15))
    inliers = (zb >= q15 - 1.5 * iqr) & (zb <= q85 + 1.5 * iqr)
    if np.sum(inliers) >= 20:
        xb, yb, zb = xb[inliers], yb[inliers], zb[inliers]

    A_mat = np.column_stack([xb, yb, np.ones_like(xb)])
    coeffs, _, _, _ = np.linalg.lstsq(A_mat, zb, rcond=None)
    a, b, c = float(coeffs[0]), float(coeffs[1]), float(coeffs[2])
    ceiling_z = (a * X_mm + b * Y_mm + c).astype(np.float32)
    median_skin_z = float(np.median(zb))
    return ceiling_z, median_skin_z


def _compute_delaunay_surface_and_mesh(
    X_mm: np.ndarray,
    Y_mm: np.ndarray,
    Z_mm: np.ndarray,
    ceiling_Z_mm: np.ndarray,
    bgr_image: np.ndarray,
    class_map: np.ndarray,
    wound_mask: np.ndarray,
    dilated_context_mask: np.ndarray,
) -> Tuple[float, Dict[str, Any]]:
    """
    Constrói a malha de triângulos 3D (Delaunay Triangulation) sobre a nuvem de pontos (X, Y, Z):
    1. Soma a área real 3D de todos os triângulos pertencentes à ferida (cm²).
    2. Exporta malha compacta para visualização WebGL/Three.js interativa no ecrã da enfermeira.
    """
    h, w = wound_mask.shape[:2]
    # Subamostragem adaptativa para gerar ~2200-3500 vértices fluidos no visualizador 3D
    ys, xs = np.where(dilated_context_mask > 0)
    if len(xs) < 20:
        return 0.0, {"vertices": [], "triangles": [], "rgb_colors": [], "ryb_colors": [], "ceiling_z": []}

    min_x, max_x = int(np.min(xs)), int(np.max(xs))
    min_y, max_y = int(np.min(ys)), int(np.max(ys))
    box_span = max(max_x - min_x, max_y - min_y, 1)
    step = max(2, int(round(box_span / 56.0)))

    grid_y, grid_x = np.mgrid[min_y:max_y:step, min_x:max_x:step]
    uv_y = grid_y.ravel()
    uv_x = grid_x.ravel()

    keep = (dilated_context_mask[uv_y, uv_x] > 0) & np.isfinite(Z_mm[uv_y, uv_x]) & (Z_mm[uv_y, uv_x] > 20.0)
    uv_x = uv_x[keep]
    uv_y = uv_y[keep]

    if len(uv_x) < 12:
        return 0.0, {"vertices": [], "triangles": [], "rgb_colors": [], "ryb_colors": [], "ceiling_z": []}

    pts_2d = np.column_stack([uv_x, uv_y]).astype(np.float64)
    tri = Delaunay(pts_2d)
    simplices = tri.simplices

    # Filtrar arestas demasiado longas (evita ligar concavidades externas)
    max_edge_px = step * 2.6
    p0 = pts_2d[simplices[:, 0]]
    p1 = pts_2d[simplices[:, 1]]
    p2 = pts_2d[simplices[:, 2]]
    e01 = np.linalg.norm(p1 - p0, axis=1)
    e12 = np.linalg.norm(p2 - p1, axis=1)
    e20 = np.linalg.norm(p0 - p2, axis=1)
    valid_tri = (e01 <= max_edge_px) & (e12 <= max_edge_px) & (e20 <= max_edge_px)
    simplices = simplices[valid_tri]

    vx = X_mm[uv_y, uv_x]
    vy = Y_mm[uv_y, uv_x]
    vz = Z_mm[uv_y, uv_x]
    v_ceil = ceiling_Z_mm[uv_y, uv_x]
    verts_3d = np.column_stack([vx, vy, vz])

    # Calcular área real 3D apenas dos triângulos cujo centróide está dentro da ferida
    centroids_uv = np.round((pts_2d[simplices[:, 0]] + pts_2d[simplices[:, 1]] + pts_2d[simplices[:, 2]]) / 3.0).astype(int)
    cx_idx = np.clip(centroids_uv[:, 0], 0, w - 1)
    cy_idx = np.clip(centroids_uv[:, 1], 0, h - 1)
    in_wound_tri = wound_mask[cy_idx, cx_idx] > 0

    wound_simplices = simplices[in_wound_tri]
    if len(wound_simplices) > 0:
        t0 = verts_3d[wound_simplices[:, 0]]
        t1 = verts_3d[wound_simplices[:, 1]]
        t2 = verts_3d[wound_simplices[:, 2]]
        cross_prod = np.cross(t1 - t0, t2 - t0)
        tri_areas_mm2 = 0.5 * np.linalg.norm(cross_prod, axis=1)
        delaunay_area_cm2 = float(np.sum(tri_areas_mm2)) / 100.0
    else:
        delaunay_area_cm2 = 0.0

    # Centrar coordenadas 3D (mm) na origem para rotação orbital suave no frontend
    cx_3d = float(np.mean(vx))
    cy_3d = float(np.mean(vy))
    cz_3d = float(np.median(v_ceil))

    # No visualizador 3D: X = direita, Y = cima (-vy), Z = relevo (-profundidade para a cratera afundar)
    rel_x = np.round(vx - cx_3d, 2)
    rel_y = np.round(-(vy - cy_3d), 2)
    rel_z = np.round(-(vz - cz_3d), 2)
    rel_ceil_z = np.round(-(v_ceil - cz_3d), 2)

    # Cores reais RGB e cores de classificação clínica RYB por vértice
    bgr_vals = bgr_image[uv_y, uv_x]
    rgb_norm = np.round(bgr_vals[:, ::-1] / 255.0, 3)

    ryb_rgb = rgb_norm.copy()
    v_classes = class_map[uv_y, uv_x]
    # 1=necrotic, 2=slough, 3=epithelial, 4=granulation
    ryb_rgb[v_classes == 1] = [0.16, 0.14, 0.18]
    ryb_rgb[v_classes == 2] = [0.96, 0.82, 0.16]
    ryb_rgb[v_classes == 3] = [0.98, 0.62, 0.78]
    ryb_rgb[v_classes == 4] = [0.90, 0.18, 0.22]

    mesh_payload = {
        "vertex_count": int(len(rel_x)),
        "triangle_count": int(len(simplices)),
        "vertices": np.column_stack([rel_x, rel_y, rel_z]).tolist(),
        "ceiling_z": rel_ceil_z.tolist(),
        "is_wound_vertex": (wound_mask[uv_y, uv_x] > 0).astype(int).tolist(),
        "triangles": simplices.tolist(),
        "rgb_colors": rgb_norm.tolist(),
        "ryb_colors": ryb_rgb.tolist(),
    }
    return delaunay_area_cm2, mesh_payload


def _evaluate_time_periwound_and_exudate(
    bgr_image: np.ndarray,
    wound_mask: np.ndarray,
    border_mask: np.ndarray,
    necrotic_pct: float,
    slough_pct: float,
    max_depth_cm: float,
    glare_ratio: float,
) -> Dict[str, Any]:
    """
    Avalia automaticamente os parâmetros I (Infeção), M (Humidade/Exsudado) e E (Bordos/Pele Perilesional)
    da escala clínica TIME.
    """
    lab = cv2.cvtColor(bgr_image, cv2.COLOR_BGR2LAB).astype(np.float32)
    hsv = cv2.cvtColor(bgr_image, cv2.COLOR_BGR2HSV).astype(np.float32)

    outer_kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (35, 35))
    far_ring = cv2.subtract(cv2.dilate(border_mask, outer_kernel, iterations=1), cv2.dilate(wound_mask, outer_kernel, iterations=0))
    far_valid = (far_ring > 0) & (border_mask == 0) & (wound_mask == 0)

    border_A = float(np.median(lab[:, :, 1][border_mask > 0])) if np.any(border_mask > 0) else 136.0
    far_A = float(np.median(lab[:, :, 1][far_valid])) if np.any(far_valid) else border_A
    border_S = float(np.median(hsv[:, :, 1][border_mask > 0])) if np.any(border_mask > 0) else 65.0
    border_V = float(np.median(hsv[:, :, 2][border_mask > 0])) if np.any(border_mask > 0) else 175.0

    # Pele perilesional & sinais inflamatórios
    infection_signs: List[str] = []
    erythema_delta = border_A - far_A

    # Fração pálida/esbranquiçada húmida nos bordos imediato (maceração)
    inner_edge_ring = cv2.subtract(
        cv2.dilate(wound_mask, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (11, 11)), iterations=1),
        wound_mask,
    )
    macerated_px = (hsv[:, :, 1] < 46) & (hsv[:, :, 2] > 160) & (inner_edge_ring > 0)
    maceration_ratio = float(np.sum(macerated_px)) / max(1.0, float(np.sum(inner_edge_ring > 0)))

    if erythema_delta > 6.5 or border_A > 151.0:
        periwound_skin = "Eritematosa"
        infection_signs.append("Eritema perilesional")
    elif maceration_ratio > 0.22 or (glare_ratio > 0.045 and slough_pct > 25.0):
        periwound_skin = "Macerada"
    elif border_S < 35.0 and border_V < 155.0:
        periwound_skin = "Descamação / Xerose"
    else:
        periwound_skin = "Íntegra"

    if slough_pct >= 40.0:
        infection_signs.append("Suspeita de biofilme / Esfacelo aderente")
    if slough_pct >= 55.0 and necrotic_pct >= 15.0:
        infection_signs.append("Risco elevado de colonização crítica")

    # Exsudado (M - Moisture)
    if necrotic_pct > 65.0 and glare_ratio < 0.015:
        exudate_level = "Seco / Escasso"
        exudate_type = "Ausente / Seco"
    elif glare_ratio > 0.06 or slough_pct > 50.0:
        exudate_level = "Abundante"
        exudate_type = "Seropurulento" if slough_pct > 45.0 else "Seroso"
    elif glare_ratio > 0.02 or slough_pct > 20.0:
        exudate_level = "Moderado"
        exudate_type = "Serofibrinoso" if slough_pct > 30.0 else "Seroso"
    else:
        exudate_level = "Escasso"
        exudate_type = "Seroso"

    # Bordos (E - Edge)
    if maceration_ratio > 0.20 or periwound_skin == "Macerada":
        wound_edges = "Bem definidos com sinais ligeiros de maceração"
    elif max_depth_cm >= 0.8 and (necrotic_pct + slough_pct) > 40.0:
        wound_edges = "Espessados / Sugestivos de epibolia"
    else:
        wound_edges = "Bem definidos e regulares"

    return {
        "infection_signs": infection_signs,
        "exudate_level": exudate_level,
        "exudate_type": exudate_type,
        "wound_edges": wound_edges,
        "periwound_skin": periwound_skin,
    }


def render_diagnostic_overlays(
    bgr_image: np.ndarray,
    wound_mask: np.ndarray,
    class_map: np.ndarray,
    depths_mm: np.ndarray,
    dimensions_3d: Dict[str, float],
) -> Tuple[np.ndarray, np.ndarray]:
    """
    Gera:
    1. Imagem de segmentação clínica RYB sobreposta com contorno e eixos 3D (Comprimento x Largura).
    2. Mapa topográfico de calor (Depth Heatmap) da cratera em milímetros.
    """
    overlay = bgr_image.copy()
    color_layer = bgr_image.copy()

    color_layer[class_map == 1] = RYB_COLORS_BGR["necrotic"]
    color_layer[class_map == 2] = RYB_COLORS_BGR["slough"]
    color_layer[class_map == 3] = RYB_COLORS_BGR["epithelial"]
    color_layer[class_map == 4] = RYB_COLORS_BGR["granulation"]

    mask_bool = wound_mask > 0
    overlay[mask_bool] = cv2.addWeighted(bgr_image, 0.42, color_layer, 0.58, 0)[mask_bool]

    contours, _ = cv2.findContours(wound_mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    if contours:
        largest = max(contours, key=cv2.contourArea)
        cv2.drawContours(overlay, [largest], -1, (255, 255, 255), 2, cv2.LINE_AA)
        rect = cv2.minAreaRect(largest)
        box = cv2.boxPoints(rect).astype(int)
        cv2.drawContours(overlay, [box], 0, (235, 215, 60), 1, cv2.LINE_AA)

        cx, cy = int(rect[0][0]), int(rect[0][1])
        label = f"{dimensions_3d['length_cm']:.1f} x {dimensions_3d['width_cm']:.1f} cm | Prof: {dimensions_3d['max_depth_cm']:.2f} cm"
        (tw, th), _ = cv2.getTextSize(label, cv2.FONT_HERSHEY_SIMPLEX, 0.52, 1)
        lx = max(8, min(overlay.shape[1] - tw - 16, cx - tw // 2))
        ly = max(th + 14, int(np.min(box[:, 1])) - 10)
        cv2.rectangle(overlay, (lx - 6, ly - th - 6), (lx + tw + 6, ly + 6), (18, 24, 38), -1)
        cv2.putText(overlay, label, (lx, ly), cv2.FONT_HERSHEY_SIMPLEX, 0.52, (240, 250, 255), 1, cv2.LINE_AA)

    # Mapa de calor da profundidade 3D
    max_d = max(1.0, float(np.percentile(depths_mm[mask_bool], 98)) if np.any(mask_bool) else 5.0)
    norm_depth = np.clip((depths_mm / max_d) * 255.0, 0, 255).astype(np.uint8)
    heatmap = cv2.applyColorMap(norm_depth, cv2.COLORMAP_TURBO)
    dimmed_bg = (bgr_image * 0.45).astype(np.uint8)
    depth_vis = dimmed_bg.copy()
    depth_vis[mask_bool] = cv2.addWeighted(bgr_image, 0.22, heatmap, 0.78, 0)[mask_bool]
    if contours:
        cv2.drawContours(depth_vis, [max(contours, key=cv2.contourArea)], -1, (255, 255, 255), 2, cv2.LINE_AA)

    return overlay, depth_vis


def analyze_wound_3d_and_tissues(
    rgb_image: np.ndarray,
    depth_map_mm: np.ndarray,
    wound_mask: np.ndarray,
    camera_intrinsics: Optional[Dict[str, float]] = None,
) -> Optional[Dict[str, Any]]:
    """
    Motor principal 3D + Segmentação Colorimétrica Híbrida CIELAB & HSV + Malha Delaunay.
    Compatível com a assinatura da especificação e enriquecido com reconstrução 3D real.

    rgb_image: Imagem BGR do OpenCV (H, W, 3)
    depth_map_mm: Matriz de profundidade ARCore/ARKit ou estimada em milímetros (H, W)
    wound_mask: Máscara binária da ferida (H, W) onde >0 = ferida
    camera_intrinsics: {'fx': float, 'fy': float, 'cx': float, 'cy': float}
    """
    h, w = rgb_image.shape[:2]
    if camera_intrinsics is None:
        camera_intrinsics = default_camera_intrinsics(w, h)

    fx = float(camera_intrinsics["fx"])
    fy = float(camera_intrinsics["fy"])
    cx = float(camera_intrinsics["cx"])
    cy = float(camera_intrinsics["cy"])

    clean_mask = ((wound_mask > 0).astype(np.uint8)) * 255
    total_wound_pixels = int(np.sum(clean_mask > 0))
    if total_wound_pixels < 25:
        return None

    # ---------------------------------------------------------
    # 1. PROJEÇÃO 3D PINHOLE + PLANO DA PELE SAUDÁVEL + DELAUNAY
    # ---------------------------------------------------------
    v_grid, u_grid = np.mgrid[0:h, 0:w].astype(np.float32)
    Z = depth_map_mm.astype(np.float32)
    X = ((u_grid - cx) * Z) / fx
    Y = ((v_grid - cy) * Z) / fy

    kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (19, 19))
    dilated_mask = cv2.dilate(clean_mask, kernel, iterations=1)
    border_mask = cv2.subtract(dilated_mask, clean_mask)

    # Plano virtual 3D da pele saudável (teto virtual sobre a cratera)
    ceiling_Z, healthy_skin_z = _fit_healthy_skin_plane(X, Y, Z, border_mask)

    # Profundidade perpendicular por píxel face ao teto virtual da pele intacta
    depths_per_pixel_mm = np.maximum(0.0, Z - ceiling_Z)
    wound_depths_mm = depths_per_pixel_mm[clean_mask > 0]

    max_depth_mm = max(0.0, float(np.percentile(wound_depths_mm, 96)))
    mean_depth_mm = max(0.0, float(np.mean(wound_depths_mm)))
    max_depth_cm = round(max_depth_mm / 10.0, 2)

    # Escala real de superfície 3D de cada píxel (incluindo inclinação topográfica local dZ/dX, dZ/dY)
    dz_dy, dz_dx = np.gradient(Z)
    dx_mm = np.maximum(1e-4, Z / fx)
    dy_mm = np.maximum(1e-4, Z / fy)
    slope_factor = np.sqrt(1.0 + np.clip((dz_dx / dx_mm) ** 2 + (dz_dy / dy_mm) ** 2, 0.0, 12.0))
    pixel_areas_mm2 = dx_mm * dy_mm * slope_factor

    planar_integral_area_cm2 = float(np.sum(pixel_areas_mm2[clean_mask > 0])) / 100.0

    # Volume 3D da cavidade (cm³)
    volume_mm3 = float(np.sum(depths_per_pixel_mm[clean_mask > 0] * (dx_mm * dy_mm)[clean_mask > 0]))
    volume_cm3 = round(volume_mm3 / 1000.0, 2)

    # Comprimento máximo e Largura máxima perpendicular sobre os pontos 3D reais do contorno
    contours, _ = cv2.findContours(clean_mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    largest_contour = max(contours, key=cv2.contourArea)
    rect = cv2.minAreaRect(largest_contour)
    (w_px, h_px) = rect[1]
    wound_z_values = Z[clean_mask > 0]
    avg_z = float(np.mean(wound_z_values)) if wound_z_values.size > 0 else healthy_skin_z

    dim1_cm = (w_px * (avg_z / fx)) / 10.0
    dim2_cm = (h_px * (avg_z / fy)) / 10.0
    length_cm = round(float(max(dim1_cm, dim2_cm)), 2)
    width_cm = round(float(min(dim1_cm, dim2_cm)), 2)

    # ---------------------------------------------------------
    # 2. ANÁLISE DE TECIDOS (% DE "LIXO" vs. TECIDO SAUDÁVEL)
    #    Fusão CIELAB (imune a sombras suaves) + HSV + Remoção de Reflexo Húmido
    # ---------------------------------------------------------
    cleaned_bgr, glare_ratio = _suppress_specular_glare(rgb_image, clean_mask)
    hsv = cv2.cvtColor(cleaned_bgr, cv2.COLOR_BGR2HSV)
    lab = cv2.cvtColor(cleaned_bgr, cv2.COLOR_BGR2LAB).astype(np.float32)

    # Converter CIELAB do OpenCV [0..255] para escala colorimétrica CIE padrão: L*[0..100], a*[-128..127], b*[-128..127]
    L_star = lab[:, :, 0] * (100.0 / 255.0)
    a_star = lab[:, :, 1] - 128.0
    b_star = lab[:, :, 2] - 128.0

    H = hsv[:, :, 0]
    S = hsv[:, :, 1]
    V = hsv[:, :, 2]

    in_wound = clean_mask > 0

    # Distância normalizada ao bordo (epitelização ocorre preferencialmente nos bordos ou ilhas rosadas)
    dist_to_edge = cv2.distanceTransform(clean_mask, cv2.DIST_L2, 5)
    max_rad = max(1.0, float(np.max(dist_to_edge)))
    near_border = (dist_to_edge / max_rad) <= 0.35

    # 1. ⚫ NECROSE / ESCARA (Preto / Castanho escuro desvitalizado)
    necrotic_full = in_wound & (
        (V < 68)
        | (L_star < 27.0)
        | ((L_star < 37.0) & (a_star < 16.0) & (b_star < 18.0))
    )

    # 2. 🟡 FIBRINA / ESFACELO ("Lixo" amarelo, amarelo-acastanhado ou fibrina branca-húmida)
    slough_full = in_wound & (~necrotic_full) & (
        ((H >= 13) & (H <= 48) & (S > 32))
        | ((b_star > 13.0) & (a_star < 17.5) & (L_star > 38.0))
        | ((S <= 48) & (V > 148) & (a_star < 11.5))
    )

    # 3. 🌸 EPITELIZAÇÃO (Rosa claro / Nacarado nos bordos ou ilhas epiteliais)
    epithelial_full = in_wound & (~necrotic_full) & (~slough_full) & (
        (((H < 15) | (H > 156)) & (S >= 24) & (S <= 118) & (V > 142) & (L_star > 55.0))
        | (near_border & (a_star >= 7.0) & (a_star <= 26.0) & (L_star > 58.0) & (b_star < 18.0))
    )

    # 4. 🔴 GRANULAÇÃO (Vermelho vivo vascularizado saudável)
    granulation_full = in_wound & (~necrotic_full) & (~slough_full) & (~epithelial_full)

    # Mapa de classes inteiro (0=fora, 1=necrose, 2=fibrina, 3=epitelização, 4=granulação)
    class_map = np.zeros((h, w), dtype=np.uint8)
    class_map[necrotic_full] = 1
    class_map[slough_full] = 2
    class_map[epithelial_full] = 3
    class_map[granulation_full] = 4

    # Construir malha 3D de Delaunay e obter área real de superfície 3D
    mesh_context_mask = cv2.dilate(clean_mask, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (31, 31)), iterations=1)
    delaunay_area_cm2, mesh_payload = _compute_delaunay_surface_and_mesh(
        X, Y, Z, ceiling_Z, rgb_image, class_map, clean_mask, mesh_context_mask
    )
    surface_area_cm2 = round(
        delaunay_area_cm2 if delaunay_area_cm2 > 0.05 else planar_integral_area_cm2,
        2,
    )

    # Ponderação das percentagens de tecido pela área 3D real de cada píxel (conforme passo 4 da arquitetura)
    wound_area_weights = pixel_areas_mm2[in_wound]
    total_3d_weight = max(1e-6, float(np.sum(wound_area_weights)))

    necrotic_pct = round(float(np.sum(pixel_areas_mm2[necrotic_full]) / total_3d_weight * 100.0), 1)
    slough_pct = round(float(np.sum(pixel_areas_mm2[slough_full]) / total_3d_weight * 100.0), 1)
    granulation_pct = round(float(np.sum(pixel_areas_mm2[granulation_full]) / total_3d_weight * 100.0), 1)
    epithelial_pct = round(max(0.0, 100.0 - (necrotic_pct + slough_pct + granulation_pct)), 1)

    total_debris_pct = round(necrotic_pct + slough_pct, 1)
    viable_healthy_pct = round(max(0.0, 100.0 - total_debris_pct), 1)

    # Parâmetros I, M, E da escala TIME
    time_ime = _evaluate_time_periwound_and_exudate(
        rgb_image,
        clean_mask,
        border_mask,
        necrotic_pct,
        slough_pct,
        max_depth_cm,
        glare_ratio,
    )

    dimensions_3d = {
        "length_cm": length_cm,
        "width_cm": width_cm,
        "max_depth_cm": max_depth_cm,
        "mean_depth_cm": round(mean_depth_mm / 10.0, 2),
        "surface_area_cm2": surface_area_cm2,
        "volume_cm3": volume_cm3,
        "reference_skin_distance_cm": round(healthy_skin_z / 10.0, 1),
    }

    overlay_bgr, depth_heatmap_bgr = render_diagnostic_overlays(
        rgb_image, clean_mask, class_map, depths_per_pixel_mm, dimensions_3d
    )

    return {
        "dimensions_3d": dimensions_3d,
        "tissue_composition": {
            "total_debris_garbage_pct": total_debris_pct,
            "viable_healthy_tissue_pct": viable_healthy_pct,
            "breakdown": {
                "necrotic_eschar_black_pct": necrotic_pct,
                "slough_fibrin_yellow_pct": slough_pct,
                "granulation_red_pct": granulation_pct,
                "epithelialization_pink_pct": epithelial_pct,
            },
        },
        "time_scale": time_ime,
        "camera_intrinsics": camera_intrinsics,
        "mesh_3d": mesh_payload,
        "_artifacts": {
            "clean_mask": clean_mask,
            "overlay_bgr": overlay_bgr,
            "depth_heatmap_bgr": depth_heatmap_bgr,
            "depth_map_mm": Z,
        },
    }


def generate_clinical_demo_case(preset: str = "ulcera_venosa") -> Tuple[np.ndarray, np.ndarray, np.ndarray, Dict[str, Any]]:
    """
    Gera um caso clínico sintético realista RGB + Matriz de Profundidade LiDAR AR (mm) + Máscara
    para demonstração e validação científica imediata das fórmulas 3D e percentagens RYB.
    """
    w, h = 640, 480
    rng = np.random.default_rng(
        {
            "ulcera_venosa": 42,
            "upp_cat_iii": 108,
            "pe_diabetico": 256,
            "ferida_epitelizacao": 512,
        }.get(preset, 42)
    )

    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    nx = (xx - w * 0.5) / (w * 0.5)
    ny = (yy - h * 0.5) / (h * 0.5)

    # Textura base de pele humana realista com iluminação suave lateral
    noise_fine = cv2.GaussianBlur(rng.normal(0, 4.2, (h, w)).astype(np.float32), (3, 3), 0)
    noise_med = cv2.GaussianBlur(rng.normal(0, 7.5, (h, w)).astype(np.float32), (15, 15), 0)
    shade = 1.0 - 0.14 * (nx ** 2) - 0.08 * (ny ** 2) - 0.05 * nx

    skin_b = np.clip((142 + noise_fine * 0.7 + noise_med * 0.4) * shade, 60, 235)
    skin_g = np.clip((164 + noise_fine * 0.8 + noise_med * 0.5) * shade, 70, 240)
    skin_r = np.clip((206 + noise_fine * 0.9 + noise_med * 0.6) * shade, 95, 250)
    bgr = np.stack([skin_b, skin_g, skin_r], axis=-1).astype(np.float32)

    # Configuração geométrica e clínica por caso
    configs = {
        "ulcera_venosa": {
            "dist_mm": 215.0,
            "rx_px": 58,
            "ry_px": 41,
            "angle_deg": -14.0,
            "max_depth_mm": 5.1,
            "location": "Terço Inferior da Perna Direita (Região Maleolar Medial)",
            "wound_code": "ULC_VENOSA",
            "erythema": 16.0,
        },
        "upp_cat_iii": {
            "dist_mm": 225.0,
            "rx_px": 66,
            "ry_px": 54,
            "angle_deg": 18.0,
            "max_depth_mm": 10.8,
            "location": "Região Sagrada",
            "wound_code": "UPP_CAT_III",
            "erythema": 22.0,
        },
        "pe_diabetico": {
            "dist_mm": 185.0,
            "rx_px": 42,
            "ry_px": 36,
            "angle_deg": 8.0,
            "max_depth_mm": 7.6,
            "location": "Região Plantar — Cabeça do 1.º Metatarso Esquerdo",
            "wound_code": "PE_DIABETICO_G2",
            "erythema": 11.0,
        },
        "ferida_epitelizacao": {
            "dist_mm": 200.0,
            "rx_px": 54,
            "ry_px": 32,
            "angle_deg": -6.0,
            "max_depth_mm": 1.9,
            "location": "Face Anterior da Perna Esquerda",
            "wound_code": "FERIDA_EPITELIZACAO",
            "erythema": 4.0,
        },
    }
    cfg = configs.get(preset, configs["ulcera_venosa"])

    # Contorno orgânico irregular da ferida em coordenadas polares
    theta = np.arctan2(yy - h * 0.5, xx - w * 0.5)
    rot = math.radians(cfg["angle_deg"])
    xr = (xx - w * 0.5) * math.cos(rot) + (yy - h * 0.5) * math.sin(rot)
    yr = -(xx - w * 0.5) * math.sin(rot) + (yy - h * 0.5) * math.cos(rot)

    wobble = 1.0 + 0.08 * np.sin(3.0 * theta + 0.6) + 0.05 * np.cos(5.0 * theta - 0.9)
    radial = np.sqrt((xr / cfg["rx_px"]) ** 2 + (yr / cfg["ry_px"]) ** 2) / wobble
    wound_mask = ((radial <= 1.0).astype(np.uint8)) * 255

    # Eritema / halo perilesional subtil
    halo = np.exp(-((np.maximum(0.0, radial - 1.0) / 0.28) ** 2)) * (radial > 1.0)
    bgr[:, :, 2] = np.clip(bgr[:, :, 2] + cfg["erythema"] * halo, 0, 252)
    bgr[:, :, 1] = np.clip(bgr[:, :, 1] - cfg["erythema"] * 0.55 * halo, 0, 252)
    bgr[:, :, 0] = np.clip(bgr[:, :, 0] - cfg["erythema"] * 0.45 * halo, 0, 252)

    # Texturas internas do leito (Granulação, Fibrina, Necrose, Epitelização)
    organic_field = cv2.GaussianBlur(rng.normal(0, 1.0, (h, w)).astype(np.float32), (31, 31), 0)
    organic_field = (organic_field - np.min(organic_field)) / max(1e-5, float(np.ptp(organic_field)))
    micro_tex = cv2.GaussianBlur(rng.normal(0, 9.0, (h, w)).astype(np.float32), (5, 5), 0)

    in_w = radial <= 1.0

    # Base: Granulação vermelha viva vascularizada (BGR)
    bed_b = 46.0 + micro_tex * 0.6
    bed_g = 38.0 + micro_tex * 0.7
    bed_r = 192.0 + micro_tex * 1.4

    if preset == "ulcera_venosa":
        # ~45% fibrina amarelada + ~17.5% necrose central + ~32% granulação + ~5.5% epitelização bordos
        epith_zone = in_w & (radial > 0.90) & (yr > 4)
        necro_zone = in_w & (radial < 0.45) & (organic_field > 0.36)
        slough_zone = in_w & (~necro_zone) & (~epith_zone) & (organic_field > 0.48)
    elif preset == "upp_cat_iii":
        epith_zone = in_w & (radial > 0.94) & (yr < -8)
        necro_zone = in_w & (radial < 0.54) & (organic_field > 0.36)
        slough_zone = in_w & (~necro_zone) & (~epith_zone) & (organic_field > 0.47)
    elif preset == "pe_diabetico":
        # Hiperqueratose calosa perilesional + fibrina/necrose central
        callus_ring = (radial > 1.0) & (radial < 1.24)
        bgr[callus_ring] = np.clip(bgr[callus_ring] * 0.88 + np.array([35, 58, 62]), 0, 245)
        epith_zone = in_w & (radial > 0.92) & (xr < 0)
        necro_zone = in_w & (radial < 0.42) & (organic_field > 0.40)
        slough_zone = in_w & (~necro_zone) & (~epith_zone) & (organic_field > 0.49)
    else:  # ferida_epitelizacao
        epith_zone = in_w & ((radial > 0.72) | ((organic_field > 0.66) & (radial > 0.40)))
        necro_zone = np.zeros_like(in_w)
        slough_zone = in_w & (~epith_zone) & (radial < 0.32) & (organic_field > 0.60)

    # Pintar Fibrina / Esfacelo (Amarelo cremoso / esbranquiçado húmido)
    bed_b = np.where(slough_zone, 78.0 + micro_tex * 0.8, bed_b)
    bed_g = np.where(slough_zone, 186.0 + micro_tex * 1.1, bed_g)
    bed_r = np.where(slough_zone, 216.0 + micro_tex * 1.0, bed_r)

    # Pintar Necrose / Escara (Preto / castanho escuro desvitalizado)
    bed_b = np.where(necro_zone, 26.0 + micro_tex * 0.4, bed_b)
    bed_g = np.where(necro_zone, 24.0 + micro_tex * 0.4, bed_g)
    bed_r = np.where(necro_zone, 36.0 + micro_tex * 0.5, bed_r)

    # Pintar Epitelização (Rosa claro nacarado)
    bed_b = np.where(epith_zone, 168.0 + micro_tex * 0.5, bed_b)
    bed_g = np.where(epith_zone, 146.0 + micro_tex * 0.5, bed_g)
    bed_r = np.where(epith_zone, 232.0 + micro_tex * 0.6, bed_r)

    bed_bgr = np.stack([np.clip(bed_b, 8, 250), np.clip(bed_g, 8, 250), np.clip(bed_r, 12, 252)], axis=-1)

    # Transição suave no bordo anatómico da ferida
    alpha = np.clip((1.02 - radial) / 0.06, 0.0, 1.0)[..., None]
    composed = bgr * (1.0 - alpha) + bed_bgr * alpha

    # Pequenos brilhos especulares húmidos realistas no leito
    glare_spots = in_w & (rng.random((h, w)) > 0.9965)
    glare_blur = cv2.GaussianBlur(glare_spots.astype(np.float32), (5, 5), 0)
    glare_blur = np.clip(glare_blur * 5.5, 0.0, 0.85)[..., None]
    composed = composed * (1.0 - glare_blur) + 248.0 * glare_blur
    composed_u8 = np.clip(composed, 0, 255).astype(np.uint8)

    # Mapa de Profundidade Realista em mm (Plano inclinado + curvatura anatómica + cratera 3D)
    limb_z = cfg["dist_mm"] + 12.0 * (nx ** 2) + 4.0 * (ny ** 2) + 5.5 * nx - 3.5 * ny
    crater_factor = np.clip(1.0 - (radial ** 2), 0.0, 1.0)
    crater_mm = cfg["max_depth_mm"] * np.power(crater_factor, 0.85) * (0.82 + 0.30 * organic_field)
    crater_mm = cv2.GaussianBlur(crater_mm.astype(np.float32), (9, 9), 0)
    depth_map_mm = (limb_z + crater_mm).astype(np.float32)

    meta = {
        "preset": preset,
        "anatomical_location": cfg["location"],
        "wound_code": cfg["wound_code"],
        "intrinsics": default_camera_intrinsics(w, h),
    }
    return composed_u8, depth_map_mm, wound_mask, meta
