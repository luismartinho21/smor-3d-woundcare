import React, { useEffect, useState } from 'react';
import { X, UserPlus, Edit3, Plus, Trash2, Check, MapPin, Sparkles } from 'lucide-react';
import type { KnowledgeProtocol, Patient, PatientWound } from '../types';
import { clinicalApi } from '../services/clinicalApi';

export type ModalConfig =
  | { type: 'create-patient' }
  | { type: 'edit-patient'; patient: Patient }
  | { type: 'create-wound'; patient: Patient }
  | { type: 'edit-wound'; patient: Patient; wound: PatientWound };

interface Props {
  config: ModalConfig | null;
  protocols: KnowledgeProtocol[];
  onClose: () => void;
  onSaved: (opts?: { selectPatientId?: string; selectWoundId?: string; deletedPatientId?: string }) => void;
}

const COMMON_COMORBIDITIES = [
  'Diabetes Tipo 2',
  'Insuficiência Venosa Crónica',
  'Doença Arterial Periférica',
  'Hipertensão Arterial',
  'Imobilidade',
  'Neuropatia Periférica',
  'Desnutrição Proteica',
  'Anticoagulação',
  'Obesidade',
  'Insuficiência Cardíaca',
];

const COMMON_LOCATIONS = [
  'Região Sagrada',
  'Maléolo Medial Direito',
  'Maléolo Medial Esquerdo',
  'Terço Inferior da Perna Direita',
  'Calcâneo Direito',
  'Calcâneo Esquerdo',
  '1.º Metatarso Plantar Esquerdo',
  'Trocânter Direito',
  'Ferida Cirúrgica Abdominal',
];

const WOUND_STATUSES = ['Ativa', 'Em Epitelização', 'Infeção Ativa', 'Cicatrizada'];

export const PatientCustomizeModal: React.FC<Props> = ({ config, protocols, onClose, onSaved }) => {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  // Campos de Utente
  const [name, setName] = useState('');
  const [processNumber, setProcessNumber] = useState('');
  const [birthDate, setBirthDate] = useState('');
  const [wardBed, setWardBed] = useState('');
  const [clinicalNotes, setClinicalNotes] = useState('');
  const [comorbidities, setComorbidities] = useState<string[]>([]);
  const [customComorb, setCustomComorb] = useState('');

  // Campos de Ferida (usados também na criação rápida do 1.º registo de utente)
  const [location, setLocation] = useState('Terço Inferior da Perna Direita');
  const [woundCode, setWoundCode] = useState('');
  const [onsetDate, setOnsetDate] = useState('');
  const [woundStatus, setWoundStatus] = useState('Ativa');

  useEffect(() => {
    if (!config) return;
    setError(null);
    setConfirmDelete(false);

    if (config.type === 'create-patient') {
      setName('');
      setProcessNumber(`SNS-${Math.floor(100000000 + Math.random() * 899999999)}`);
      setBirthDate('');
      setWardBed('');
      setClinicalNotes('');
      setComorbidities([]);
      setCustomComorb('');
      setLocation('Região Sagrada');
      setWoundCode('');
      setOnsetDate(new Date().toISOString().slice(0, 10));
      setWoundStatus('Ativa');
    } else if (config.type === 'edit-patient') {
      const p = config.patient;
      setName(p.name || '');
      setProcessNumber(p.process_number || '');
      setBirthDate(p.birth_date || '');
      setWardBed(p.ward_bed || '');
      setClinicalNotes(p.clinical_notes || '');
      setComorbidities([...(p.comorbidities || [])]);
      setCustomComorb('');
    } else if (config.type === 'create-wound') {
      setLocation('');
      setWoundCode('');
      setOnsetDate(new Date().toISOString().slice(0, 10));
      setWoundStatus('Ativa');
    } else if (config.type === 'edit-wound') {
      const w = config.wound;
      setLocation(w.anatomical_location || '');
      setWoundCode(w.wound_type_code || '');
      setOnsetDate(w.onset_date || '');
      setWoundStatus(w.status || 'Ativa');
    }
  }, [config]);

  if (!config) return null;

  const isPatientForm = config.type === 'create-patient' || config.type === 'edit-patient';

  const toggleComorbidity = (item: string) => {
    setComorbidities((prev) => (prev.includes(item) ? prev.filter((c) => c !== item) : [...prev, item]));
  };

  const handleAddCustomComorb = () => {
    const clean = customComorb.trim();
    if (!clean) return;
    if (!comorbidities.includes(clean)) {
      setComorbidities((prev) => [...prev, clean]);
    }
    setCustomComorb('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);

    try {
      if (config.type === 'create-patient') {
        if (!name.trim() || !processNumber.trim()) {
          throw new Error('Preencha o nome e o Nº Processo / SNS do utente.');
        }
        const created = await clinicalApi.createPatient({
          name: name.trim(),
          process_number: processNumber.trim(),
          birth_date: birthDate || null,
          ward_bed: wardBed.trim(),
          clinical_notes: clinicalNotes.trim(),
          comorbidities,
        });
        let createdWoundId: string | undefined;
        if (location.trim()) {
          const w = await clinicalApi.createWound({
            patient_id: created.id,
            anatomical_location: location.trim(),
            wound_code: woundCode || null,
            onset_date: onsetDate || null,
            status: woundStatus,
          });
          createdWoundId = w.id;
        }
        onSaved({ selectPatientId: created.id, selectWoundId: createdWoundId });
        onClose();
      } else if (config.type === 'edit-patient') {
        if (!name.trim() || !processNumber.trim()) {
          throw new Error('O nome e o Nº Processo / SNS são obrigatórios.');
        }
        const updated = await clinicalApi.updatePatient(config.patient.id, {
          name: name.trim(),
          process_number: processNumber.trim(),
          birth_date: birthDate || null,
          ward_bed: wardBed.trim(),
          clinical_notes: clinicalNotes.trim(),
          comorbidities,
        });
        onSaved({ selectPatientId: updated.id });
        onClose();
      } else if (config.type === 'create-wound') {
        if (!location.trim()) {
          throw new Error('Indique a localização anatómica da ferida.');
        }
        const w = await clinicalApi.createWound({
          patient_id: config.patient.id,
          anatomical_location: location.trim(),
          wound_code: woundCode || null,
          onset_date: onsetDate || null,
          status: woundStatus,
        });
        onSaved({ selectPatientId: config.patient.id, selectWoundId: w.id });
        onClose();
      } else if (config.type === 'edit-wound') {
        if (!location.trim()) {
          throw new Error('Indique a localização anatómica da ferida.');
        }
        const w = await clinicalApi.updateWound(config.wound.id, {
          anatomical_location: location.trim(),
          wound_code: woundCode || null,
          onset_date: onsetDate || null,
          status: woundStatus,
        });
        onSaved({ selectPatientId: config.patient.id, selectWoundId: w.id });
        onClose();
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Erro ao guardar alterações.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    setSaving(true);
    try {
      if (config.type === 'edit-patient') {
        await clinicalApi.deletePatient(config.patient.id);
        onSaved({ deletedPatientId: config.patient.id });
        onClose();
      } else if (config.type === 'edit-wound') {
        await clinicalApi.deleteWound(config.wound.id);
        onSaved({ selectPatientId: config.patient.id, selectWoundId: '' });
        onClose();
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Erro ao eliminar registo.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/80 backdrop-blur-sm p-0 sm:p-4">
      <div className="w-full sm:max-w-xl max-h-[92vh] overflow-y-auto rounded-t-3xl sm:rounded-2xl border border-slate-700/80 bg-slate-900 shadow-2xl">
        {/* Cabeçalho do Modal */}
        <div className="sticky top-0 z-10 flex items-center justify-between px-4 py-3.5 border-b border-slate-800 bg-slate-900/95 backdrop-blur">
          <div className="flex items-center gap-2">
            {isPatientForm ? (
              <UserPlus className="w-4 h-4 text-cyan-400" />
            ) : (
              <MapPin className="w-4 h-4 text-cyan-400" />
            )}
            <h3 className="text-sm sm:text-base font-bold text-white">
              {config.type === 'create-patient' && 'Adicionar Novo Utente Personalizado'}
              {config.type === 'edit-patient' && `Personalizar Ficha: ${config.patient.name}`}
              {config.type === 'create-wound' && `Nova Ferida — ${config.patient.name}`}
              {config.type === 'edit-wound' && 'Personalizar / Editar Ferida'}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl bg-slate-800 text-slate-300 hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-4 space-y-4 text-xs">
          {error && (
            <div className="rounded-xl bg-rose-950/70 border border-rose-500/40 px-3 py-2 text-rose-200">
              {error}
            </div>
          )}

          {isPatientForm && (
            <>
              {/* Identificação do Utente */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-300 font-medium mb-1">Nome do Utente *</label>
                  <input
                    required
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Ex: Joaquim Manuel Sousa"
                    className="w-full rounded-xl bg-slate-950 border border-slate-700 px-3 py-2.5 text-slate-100 focus:border-cyan-400 focus:outline-none"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-slate-300 font-medium">Nº Processo / SNS *</label>
                    <button
                      type="button"
                      onClick={() =>
                        setProcessNumber(`SNS-${Math.floor(100000000 + Math.random() * 899999999)}`)
                      }
                      className="text-[10px] text-cyan-400 hover:underline inline-flex items-center gap-0.5"
                    >
                      <Sparkles className="w-3 h-3" /> Gerar Nº
                    </button>
                  </div>
                  <input
                    required
                    type="text"
                    value={processNumber}
                    onChange={(e) => setProcessNumber(e.target.value)}
                    placeholder="Ex: SNS-283910442"
                    className="w-full rounded-xl bg-slate-950 border border-slate-700 px-3 py-2.5 text-slate-100 font-mono focus:border-cyan-400 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-300 font-medium mb-1">Data de Nascimento</label>
                  <input
                    type="date"
                    value={birthDate}
                    onChange={(e) => setBirthDate(e.target.value)}
                    className="w-full rounded-xl bg-slate-950 border border-slate-700 px-3 py-2.5 text-slate-100 focus:border-cyan-400 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-slate-300 font-medium mb-1">Serviço / Cama / Unidade</label>
                  <input
                    type="text"
                    value={wardBed}
                    onChange={(e) => setWardBed(e.target.value)}
                    placeholder="Ex: Cirurgia Cama 12 / UCC Domicílio"
                    className="w-full rounded-xl bg-slate-950 border border-slate-700 px-3 py-2.5 text-slate-100 focus:border-cyan-400 focus:outline-none"
                  />
                </div>
              </div>

              {/* Comorbilidades Personalizáveis */}
              <div className="space-y-2">
                <label className="block text-slate-300 font-medium">
                  Comorbilidades & Fatores de Risco (Toque para ativar ou escreva novos)
                </label>

                <div className="flex flex-wrap gap-1.5">
                  {Array.from(new Set([...COMMON_COMORBIDITIES, ...comorbidities])).map((item) => {
                    const active = comorbidities.includes(item);
                    return (
                      <button
                        key={item}
                        type="button"
                        onClick={() => toggleComorbidity(item)}
                        className={`px-2.5 py-1 rounded-full border text-[11px] transition inline-flex items-center gap-1 ${
                          active
                            ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200 font-medium'
                            : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {active && <Check className="w-3 h-3 text-cyan-300" />}
                        {item}
                      </button>
                    );
                  })}
                </div>

                <div className="flex gap-2 pt-1">
                  <input
                    type="text"
                    value={customComorb}
                    onChange={(e) => setCustomComorb(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddCustomComorb();
                      }
                    }}
                    placeholder="Adicionar outra patologia/fator personalizado..."
                    className="flex-1 rounded-xl bg-slate-950 border border-slate-700 px-3 py-2 text-slate-100 focus:border-cyan-400 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleAddCustomComorb}
                    className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-cyan-300 font-semibold inline-flex items-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" /> Juntar
                  </button>
                </div>
              </div>

              {/* Notas Clínicas / Alergias */}
              <div>
                <label className="block text-slate-300 font-medium mb-1">
                  Alergias / Observações Personalizadas do Utente
                </label>
                <textarea
                  rows={2}
                  value={clinicalNotes}
                  onChange={(e) => setClinicalNotes(e.target.value)}
                  placeholder="Ex: Alergia a iodo e adesivos acrílicos; usar apenas penso com silicone suave..."
                  className="w-full rounded-xl bg-slate-950 border border-slate-700 p-2.5 text-slate-100 focus:border-cyan-400 focus:outline-none"
                />
              </div>
            </>
          )}

          {/* Campos de Ferida (em create-patient, create-wound e edit-wound) */}
          {(config.type === 'create-patient' ||
            config.type === 'create-wound' ||
            config.type === 'edit-wound') && (
            <div className="rounded-2xl bg-slate-950/70 border border-slate-800 p-3.5 space-y-3">
              <div className="font-semibold text-cyan-300 flex items-center gap-1.5">
                <Edit3 className="w-3.5 h-3.5" />
                {config.type === 'create-patient'
                  ? '1.ª Ferida a Monitorizar (Pode deixar em branco ou personalizar)'
                  : 'Dados e Personalização da Ferida'}
              </div>

              <div>
                <label className="block text-slate-300 font-medium mb-1">
                  Localização Anatómica {config.type !== 'create-patient' && '*'}
                </label>
                <input
                  required={config.type !== 'create-patient'}
                  type="text"
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  placeholder="Ex: Maléolo Medial Direito, Região Sagrada..."
                  className="w-full rounded-xl bg-slate-900 border border-slate-700 px-3 py-2 text-slate-100 focus:border-cyan-400 focus:outline-none"
                />
                <div className="flex flex-wrap gap-1.5 mt-2">
                  {COMMON_LOCATIONS.map((loc) => (
                    <button
                      key={loc}
                      type="button"
                      onClick={() => setLocation(loc)}
                      className={`px-2 py-0.5 rounded-lg border text-[10px] transition ${
                        location === loc
                          ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
                          : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {loc}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div className="sm:col-span-1">
                  <label className="block text-slate-400 mb-1">Estado Clínico</label>
                  <select
                    value={woundStatus}
                    onChange={(e) => setWoundStatus(e.target.value)}
                    className="w-full rounded-xl bg-slate-900 border border-slate-700 px-2.5 py-2 text-slate-100"
                  >
                    {WOUND_STATUSES.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="sm:col-span-1">
                  <label className="block text-slate-400 mb-1">Data de Início</label>
                  <input
                    type="date"
                    value={onsetDate}
                    onChange={(e) => setOnsetDate(e.target.value)}
                    className="w-full rounded-xl bg-slate-900 border border-slate-700 px-2.5 py-2 text-slate-100"
                  />
                </div>

                <div className="sm:col-span-1">
                  <label className="block text-slate-400 mb-1">Classificação / Tipo</label>
                  <select
                    value={woundCode}
                    onChange={(e) => setWoundCode(e.target.value)}
                    className="w-full rounded-xl bg-slate-900 border border-slate-700 px-2.5 py-2 text-slate-100"
                  >
                    <option value="">Auto (Detetar pela IA)</option>
                    {protocols.map((pr) => (
                      <option key={pr.code} value={pr.code}>
                        {pr.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>
          )}

          {/* Rodapé de Ações */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800">
            {(config.type === 'edit-patient' || config.type === 'edit-wound') ? (
              <button
                type="button"
                disabled={saving}
                onClick={handleDelete}
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-semibold transition ${
                  confirmDelete
                    ? 'bg-rose-600 border-rose-400 text-white'
                    : 'bg-rose-950/40 border-rose-500/40 text-rose-300 hover:bg-rose-900/50'
                }`}
              >
                <Trash2 className="w-3.5 h-3.5" />
                {confirmDelete ? 'Toque novamente para confirmar eliminação' : 'Eliminar'}
              </button>
            ) : (
              <div />
            )}

            <div className="flex items-center gap-2 ml-auto">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2.5 rounded-xl bg-slate-800 text-slate-300 hover:text-white font-medium"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-cyan-500 to-teal-400 text-slate-950 font-bold shadow-lg shadow-cyan-500/20 hover:brightness-110 transition disabled:opacity-50"
              >
                {saving ? 'A guardar...' : 'Guardar Utente / Ferida'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
