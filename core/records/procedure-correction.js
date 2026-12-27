// The existing multi-selector can correct an unambiguous performed service.
// Never infer how several historical recipes or receipts should be paired.
export function selectedProcedureCorrection(original = [], selected = []) {
  const identity = item => String(item?.id || '');
  const old = new Set(original.map(identity).filter(Boolean));
  const next = new Set(selected.map(identity).filter(Boolean));
  if (old.size !== original.length || next.size !== selected.length) return null;
  const removed = [...old].filter(id => !next.has(id));
  const added = [...next].filter(id => !old.has(id));
  return removed.length === 1 && added.length === 1
    ? { fromProcedureId: removed[0], toProcedureId: added[0] } : null;
}
