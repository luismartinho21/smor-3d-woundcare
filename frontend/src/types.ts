export interface Dimensions3D {
  length_cm: number;
  width_cm: number;
  max_depth_cm: number;
  mean_depth_cm?: number;
  surface_area_cm2: number;
  volume_cm3: number;
  reference_skin_distance_cm?: number;
}

export interface TissueBreakdown {
  necrotic_eschar_black_pct: number;
  slough_fibrin_yellow_pct: number;
  granulation_red_pct: number;
  epithelialization_pink_pct: number;
}

export interface TissueComposition {
  total_debris_garbage_pct: number;
  viable_healthy_tissue_pct: number;
  breakdown: TissueBreakdown;
}

export interface TimeScale {
  infection_signs: string[];
  exudate_level: string;
  exudate_type: string;
  wound_edges: string;
  periwound_skin: string;
}

export interface Mesh3DPayload {
  vertex_count: number;
  triangle_count: number;
  vertices: [number, number, number][];
  ceiling_z: number[];
  is_wound_vertex: number[];
  triangles: [number, number, number][];
  rgb_colors: [number, number, number][];
  ryb_colors: [number, number, number][];
}

export interface KnowledgeProtocol {
  id: number;
  code: string;
  name: string;
  category: string;
  clinical_criteria: string;
  recommended_protocol: string;
  similarity_score?: number;
  updated_at?: string;
}

export interface AnalysisResponse {
  assessment_id: string;
  saved_to_patient_record: boolean;
  depth_source: string;
  anatomical_location: string;
  comorbidities: string[];
  media: {
    rgb_image_url: string;
    segmented_mask_url: string;
    depth_heatmap_url: string;
    depth_map_url: string;
  };
  dimensions_3d: Dimensions3D;
  tissue_composition: TissueComposition;
  time_scale: TimeScale;
  rag_matched_protocols: KnowledgeProtocol[];
  clinical_report: {
    ai_clinical_description: string;
    recommended_action: string;
    engine_mode: string;
  };
  mesh_3d: Mesh3DPayload;
  saved_assessment?: WoundAssessmentRecord | null;
}

export interface PatientWound {
  id: string;
  patient_id: string;
  anatomical_location: string;
  wound_type_id?: number | null;
  wound_type_code?: string | null;
  wound_type_name?: string | null;
  onset_date?: string | null;
  status: string;
  assessment_count?: number;
  created_at?: string;
}

export interface Patient {
  id: string;
  name: string;
  process_number: string;
  birth_date?: string | null;
  ward_bed?: string;
  clinical_notes?: string;
  comorbidities: string[];
  wounds: PatientWound[];
  created_at?: string;
}

export interface PatientUpsertInput {
  name: string;
  process_number: string;
  birth_date?: string | null;
  ward_bed?: string;
  clinical_notes?: string;
  comorbidities: string[];
}

export interface WoundUpsertInput {
  patient_id?: string;
  anatomical_location: string;
  wound_code?: string | null;
  onset_date?: string | null;
  status?: string;
}

export interface WoundAssessmentRecord {
  id: string;
  wound_id: string;
  nurse_id: string;
  nurse_name: string;
  rgb_image_url: string;
  depth_map_url?: string | null;
  depth_heatmap_url?: string | null;
  segmented_mask_url?: string | null;
  length_cm: number;
  width_cm: number;
  max_depth_cm: number;
  surface_area_cm2: number;
  volume_cm3: number;
  necrotic_black_pct: number;
  slough_yellow_pct: number;
  granulation_red_pct: number;
  epithelial_pink_pct: number;
  total_debris_pct: number;
  viable_tissue_pct: number;
  infection_signs: string[];
  exudate_level: string;
  exudate_type: string;
  wound_edges: string;
  periwound_skin: string;
  mesh_preview_json?: Mesh3DPayload | null;
  matched_protocol_code?: string | null;
  matched_protocol?: KnowledgeProtocol | null;
  ai_clinical_description: string;
  recommended_action?: string | null;
  nurse_validated: boolean;
  assessed_at: string;
  anatomical_location?: string;
  patient_name?: string;
  process_number?: string;
}

export interface DashboardStats {
  total_patients: number;
  active_wounds: number;
  total_assessments: number;
  validated_assessments: number;
  avg_debris_pct: number;
  database_backend: string;
}
