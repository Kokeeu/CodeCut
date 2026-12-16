import { useState } from 'react';
import ColorField from './ColorField.tsx';
import {
  MAX_COLLABORATIVE_PARTICIPANTS,
  clampCollaborativeTotal,
  clampRating,
  formatCollaborativeTotal,
  formatRating,
  resizeParticipantImage,
  type CollaborativeParticipantLike,
} from '../lib/collaborativeRanking.ts';
import { PARTICIPANT_ACCENTS, nextId } from '../lib/projectDefaults.ts';
import type { CollaborativeRankingMeta } from '../lib/collaborativeProject.ts';
import type { ProjectClip, ProjectMeta } from '../lib/projectDocument.ts';
import type { StateUpdater } from '../hooks/useUndoableState.ts';

type CollaborativeParticipantItem = CollaborativeParticipantLike & {
  imageName?: string | null;
};

interface ParticipantAvatarProps {
  participant: CollaborativeParticipantItem;
  onImageChange: (file: File) => void;
}

export interface CollaborativeRankingPanelProps {
  meta?: ProjectMeta | null;
  activeClip?: ProjectClip | null;
  onMetaChange: (nextMeta: StateUpdater<ProjectMeta>, tag?: string | null) => void;
  onRatingChange?: (partial: Record<string, unknown>) => void;
  participantsOnly?: boolean;
}

function ParticipantAvatar({ participant, onImageChange }: ParticipantAvatarProps) {
  return (
    <label
      tabIndex={0}
      role="button"
      aria-label={`Cambiar foto de ${participant.name || 'participante'}`}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          event.currentTarget.querySelector('input')?.click();
        }
      }}
      className="relative w-14 h-14 rounded-full shrink-0 cursor-pointer group focus-ring"
    >
      <span
        className="absolute inset-0 rounded-full overflow-hidden flex items-center justify-center bg-editor-surface text-lg font-bold text-white"
        style={{ border: `2px solid ${participant.accent || '#1688ff'}` }}
      >
        {participant.image ? (
          <img src={participant.image} alt="" className="w-full h-full object-cover" />
        ) : (
          (participant.name || '?').trim().charAt(0).toUpperCase() || '?'
        )}
      </span>
      <span className="absolute inset-0 rounded-full bg-black/65 opacity-0 group-hover:opacity-100 flex items-center justify-center text-[10px] font-semibold text-white transition-opacity">
        Foto
      </span>
      <input
        type="file"
        accept="image/*"
        aria-label={`Foto de ${participant.name || 'participante'}`}
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) onImageChange(file);
          event.target.value = '';
        }}
      />
    </label>
  );
}

export default function CollaborativeRankingPanel({ meta, activeClip, onMetaChange, onRatingChange, participantsOnly = false }: CollaborativeRankingPanelProps) {
  const [error, setError] = useState<string | null>(null);
  const ranking = meta?.collaborativeRanking;
  const participants: CollaborativeParticipantItem[] = ranking?.participants || [];
  const rating = activeClip?.collaborativeRating;
  const automaticTotal = formatCollaborativeTotal(participants, rating?.scores);
  const hasManualTotal = rating?.total !== undefined && rating?.total !== null && rating?.total !== '';
  const displayedTotal = rating?.total ?? automaticTotal;

  if (!ranking?.enabled) {
    return (
      <div className="p-3 rounded-xl bg-glass-panel border border-dashed border-glass-border text-center">
        <p className="text-[11px] text-ink-muted">Aplica la plantilla Top Colaborativo para configurar participantes y notas.</p>
      </div>
    );
  }

  const updateRanking = (
    partial:
      | Partial<CollaborativeRankingMeta>
      | ((current: CollaborativeRankingMeta) => Partial<CollaborativeRankingMeta>),
  ) => {
    onMetaChange((currentMeta) => {
      if (!currentMeta.collaborativeRanking?.enabled) return currentMeta;
      const current = currentMeta.collaborativeRanking;
      return {
        ...currentMeta,
        collaborativeRanking: { ...current, ...(typeof partial === 'function' ? partial(current) : partial) },
      };
    }, 'collaborative-participants');
  };

  const updateParticipant = (id: string, partial: Partial<CollaborativeParticipantItem>) => {
    updateRanking((current) => ({
      participants: (current.participants || []).map((participant) => (
        participant.id === id ? { ...participant, ...partial } : participant
      )),
    }));
  };

  const handleImageChange = async (participant: CollaborativeParticipantItem, file: File) => {
    setError(null);
    try {
      const image = await resizeParticipantImage(file);
      updateParticipant(participant.id, { image, imageName: file.name });
    } catch (imageError) {
      const message = imageError instanceof Error ? imageError.message : '';
      setError(message || 'No se pudo cargar la imagen.');
    }
  };

  const addParticipant = () => {
    if (participants.length >= MAX_COLLABORATIVE_PARTICIPANTS) return;
    const index = participants.length;
    updateRanking({
      participants: [
        ...participants,
        {
          id: nextId('participant'),
          name: `Participante ${index + 1}`,
          image: null,
          accent: PARTICIPANT_ACCENTS[index % PARTICIPANT_ACCENTS.length],
        },
      ],
    });
  };

  const removeParticipant = (id: string) => {
    if (participants.length <= 2) return;
    updateRanking({ participants: participants.filter((participant) => participant.id !== id) });
  };

  const updateScore = (participantId: string, value: string) => {
    const nextValue = value === '' ? '' : String(clampRating(value));
    onRatingChange?.({
      scores: { ...(rating?.scores || {}), [participantId]: nextValue },
    });
  };

  const normalizeScore = (participantId: string) => {
    onRatingChange?.({
      scores: { ...(rating?.scores || {}), [participantId]: formatRating(rating?.scores?.[participantId]) },
    });
  };

  return (
    <div className="flex flex-col gap-2.5">
      <div className="p-2.5 rounded-xl bg-glass-panel border border-glass-border">
        <div className="flex items-center justify-between gap-2 mb-2">
          <div>
            <div className="text-[10px] font-bold text-ink-muted uppercase tracking-wider">Participantes</div>
            <div className="text-[10px] text-ink-muted mt-0.5">La foto y el nombre se reutilizan en todo el proyecto.</div>
          </div>
          <button
            type="button"
            onClick={addParticipant}
            disabled={participants.length >= MAX_COLLABORATIVE_PARTICIPANTS}
            className="px-2 py-1 rounded-md bg-accent/15 border border-accent/30 text-signal text-[10px] font-semibold hover:bg-accent/25 disabled:opacity-35 disabled:cursor-not-allowed transition-colors focus-ring shrink-0"
          >
            + Añadir
          </button>
        </div>

        <div className="flex flex-col gap-2">
          {participants.map((participant, index) => (
            <div key={participant.id} className="p-2 rounded-lg bg-black/15 border border-glass-border">
              <div className="flex items-center gap-2">
                <ParticipantAvatar participant={participant} onImageChange={(file) => handleImageChange(participant, file)} />
                <div className="min-w-0 flex-1">
                  <input
                    type="text"
                    value={participant.name || ''}
                    maxLength={24}
                    aria-label={`Nombre del participante ${index + 1}`}
                    onChange={(event) => updateParticipant(participant.id, { name: event.target.value })}
                    placeholder={`Participante ${index + 1}`}
                    className="w-full px-2 py-1.5 rounded-md text-[11px]"
                  />
                  <div className="flex items-center gap-1.5 mt-1.5">
                    <ColorField
                      size="sm"
                      value={participant.accent || PARTICIPANT_ACCENTS[index % PARTICIPANT_ACCENTS.length]}
                      onChange={(color) => updateParticipant(participant.id, { accent: color })}
                      swatches={PARTICIPANT_ACCENTS}
                      ariaLabel={`Color de ${participant.name || `participante ${index + 1}`}`}
                      title="Color del participante"
                    />
                    <span className="text-[10px] text-ink-muted truncate flex-1">
                      {participant.imageName || 'Clic en el círculo para subir foto'}
                    </span>
                    {participants.length > 2 && (
                      <button
                        type="button"
                        onClick={() => removeParticipant(participant.id)}
                        className="text-[10px] font-semibold text-flare-soft hover:text-flare focus-ring rounded px-1"
                      >
                        Quitar
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {!participantsOnly && <label className="flex items-center gap-2 mt-2 text-[10px] text-ink-muted">
                Nota de este clip
                <input
                  type="number"
                  min="0"
                  max="10"
                  step="0.1"
                  value={rating?.scores?.[participant.id] ?? '0.0'}
                  onChange={(event) => updateScore(participant.id, event.target.value)}
                  onBlur={() => normalizeScore(participant.id)}
                  className="ml-auto w-20 px-2 py-1.5 rounded-md text-right font-mono text-[11px]"
                />
              </label>}
            </div>
          ))}
        </div>
        <div className="text-[10px] font-mono text-ink-muted mt-2 text-right">
          {participants.length}/{MAX_COLLABORATIVE_PARTICIPANTS} participantes
        </div>
      </div>

      {!participantsOnly && <div className="p-2.5 rounded-xl bg-glass-panel border border-glass-border">
        <label className="flex items-center gap-2 text-[11px] text-ink">
          Puntuación total de este clip
          <input
            type="number"
            min="0"
            max={participants.length * 10}
            step="0.1"
            value={displayedTotal}
            onChange={(event) => onRatingChange?.({
              total: event.target.value === ''
                ? ''
                : String(clampCollaborativeTotal(event.target.value, participants.length)),
            })}
            onBlur={() => {
              if (rating?.total === '') {
                onRatingChange?.({ total: null });
              } else if (hasManualTotal) {
                onRatingChange?.({
                  total: formatCollaborativeTotal(participants, rating?.scores, rating?.total),
                });
              }
            }}
            className="ml-auto w-20 px-2 py-1.5 rounded-md text-right font-mono text-[11px]"
          />
        </label>
        <div className="mt-1 flex items-center justify-end gap-2 text-[10px] text-ink-muted">
          <span>Suma automática: {automaticTotal}</span>
          {hasManualTotal && (
            <button
              type="button"
              onClick={() => onRatingChange?.({ total: null })}
              className="text-signal hover:text-ink transition-colors focus-ring rounded px-1"
            >
              Usar suma
            </button>
          )}
        </div>
        <label className="toggle-row mt-2">
          <input
            type="checkbox"
            checked={rating?.enabled !== false}
            onChange={(event) => onRatingChange?.({ enabled: event.target.checked })}
            className="rounded"
          />
          Mostrar calificaciones en este clip
        </label>
      </div>}

      {error && <p className="text-[10px] text-flare-soft">{error}</p>}
    </div>
  );
}
