const text = value => String(value ?? '').trim();
const fold = value => String(value ?? '').toLocaleLowerCase('ru-RU');
const checkedName = value => {
  const name = text(value);
  if (!name || name.length > 120) throw Error('Название группы: 1–120 символов.');
  return name;
};
function path(groups, groupId) {
  const byId = new Map(groups.filter(row => !row.archivedAt).map(row => [row.groupId,row]));
  const visited = new Set();
  for (let id = groupId; id;) {
    if (visited.has(id) || visited.size > 64) throw Error('Повреждена вложенность групп.');
    visited.add(id);
    const group = byId.get(id);
    if (!group) throw Error('Группа не найдена или исключена.');
    id = group.parentGroupId || '';
  }
  return visited;
}
export function planClassificationGroup({operation,input,prior,groups,newIds=[],groupId,member}) {
  const actions = [];
  const find = (name, parent, exclude) => groups.find(row =>
    row.groupId !== exclude && row.parentGroupId === parent && fold(row.name) === fold(name));
  if (operation === 'resolve') {
    if ('classificationGroupId' in input) {
      const id = text(input.classificationGroupId);
      if (id) path(groups,id);
      return { actions, groupId: id || null };
    }
    const parts = ['manufacturer','category','productType'].map(key =>
      text(key in input ? input[key] : prior?.[key])).filter(Boolean);
    let parentGroupId = '';
    for (const name of parts) {
      const selected = find(name,parentGroupId);
      if (selected) {
        if (selected.archivedAt) actions.push({ action:'restore', groupId:selected.groupId });
        parentGroupId = selected.groupId;
      } else {
        const created = newIds.shift();
        if (!created) throw Error('Не удалось создать группу.');
        actions.push({ action:'create', groupId:created, parentGroupId, name });
        parentGroupId = created;
      }
    }
    return { actions, groupId: parentGroupId || null };
  }
  if (operation === 'create') {
    const name = checkedName(input.name), parentGroupId = text(input.parentGroupId);
    if (parentGroupId) path(groups,parentGroupId);
    const current = find(name,parentGroupId);
    if (current && !current.archivedAt) throw Error('Такая группа уже существует.');
    return { actions: [current ? { action:'restore', groupId:current.groupId }
      : { action:'create', groupId:newIds[0], parentGroupId, name }] };
  }
  if (operation !== 'update') throw Error('Некорректное действие с группой.');
  const current = groups.find(row => row.groupId === groupId && !row.archivedAt);
  if (!current) throw Error('Группа не найдена.');
  const parentGroupId = 'parentGroupId' in input ? text(input.parentGroupId) : current.parentGroupId;
  const name = 'name' in input ? checkedName(input.name) : current.name;
  if (parentGroupId && path(groups,parentGroupId).has(groupId)) throw Error('Нельзя переместить группу внутрь себя.');
  if (input.archived === true) {
    if (member || groups.some(row => !row.archivedAt && row.parentGroupId === groupId))
      throw Error('Группа содержит подгруппы или товары.');
    return { actions:[{ action:'archive', groupId }] };
  }
  if (find(name,parentGroupId,groupId)) throw Error('Такая группа уже существует.');
  const position = 'position' in input ? Number(input.position) : current.position;
  if (!Number.isSafeInteger(position) || position < 0) throw Error('Неверный порядок группы.');
  return { actions:[{ action:'update', groupId, name, parentGroupId, position }] };
}
