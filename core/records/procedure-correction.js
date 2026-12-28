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

// Existing gear selection saves every genuinely changed, nonempty set.
// Preserve the original order of retained lines; append new choices once.
export function selectedProcedureChange(original = [], selected = []) {
  const identity = item => String(item?.id || '');
  const expectedProcedureIds = original.map(identity), chosen = selected.map(identity);
  const old = new Set(expectedProcedureIds), next = new Set(chosen);
  if (!old.size || !next.size || old.has('') || next.has('') ||
      old.size !== expectedProcedureIds.length || next.size !== chosen.length) return null;
  const removedIds = expectedProcedureIds.filter(id => !next.has(id));
  const addedIds = chosen.filter(id => !old.has(id));
  if (!removedIds.length && !addedIds.length) return null;
  // A true pair stays in the old line's position, like the prior contract.
  const procedureIds = removedIds.length === 1 && addedIds.length === 1
    ? expectedProcedureIds.map(id => id === removedIds[0] ? addedIds[0] : id)
    : [...expectedProcedureIds.filter(id => next.has(id)), ...addedIds];
  return { expectedProcedureIds, procedureIds, addedIds, removedIds };
}
