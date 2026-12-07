import { conditionLabels, nextSlot, remainingMembers } from './combat-roster.mjs';

export function createProjection(order, activeId, round, activeMembers = new Map()) {
    const rows = new Map();
    for (const combatant of order) {
        const enemy = combatant.kind === 'Enemy';
        if (enemy && combatant.visibility === 'Concealed') continue;
        const group = activeMembers.get(combatant.id);
        const members = remainingMembers(group);
        if (group && members.length === 0) continue;
        const active = combatant.id === activeId;
        if (enemy && combatant.visibility === 'Hidden') {
            rows.set(combatant.id, { name: 'Unknown enemy', active });
            continue;
        }
        const quantity = group ? members.length : combatant.quantity;
        const name = combatant.name + (quantity > 1 ? ' ×' + quantity : '');
        const row = { name, active, initiative: combatant.initiative };
        if ((!enemy || combatant.visibility === 'Full') && members.length) {
            row.health = members.map(member => member.hp);
        }
        const conditions = conditionLabels(group);
        if (conditions.length) row.conditions = conditions;
        rows.set(combatant.id, row);
    }
    const next = nextSlot(order, activeId, round, entry => entry.id !== activeId && rows.has(entry.id));
    return {
        mode: 'combat',
        round,
        current: rows.get(activeId)?.name ?? 'GM turn',
        next: rows.get(next?.entry.id)?.name ?? '—',
        order: [...rows.values()],
    };
}
