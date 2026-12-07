export const initiativeOrder = (a, b) =>
    (b.initiative ?? -Infinity) - (a.initiative ?? -Infinity) || (b.modifier ?? 0) - (a.modifier ?? 0);

export const remainingMembers = group => (group ?? []).filter(member => !member.removed);

export function conditionLabels(group = []) {
    return group.flatMap((member, index) => member.removed ? [] :
        Array.from(member.conditions.keys(), name => group.length > 1 ? '#' + (index + 1) + ' ' + name : name));
}

export function nextSlot(order, activeId, round, eligible) {
    const current = order.findIndex(entry => entry.id === activeId);
    for (let offset = 1; offset <= order.length; offset += 1) {
        const position = current + offset;
        const entry = order[position % order.length];
        const nextRound = round + (position >= order.length ? 1 : 0);
        if ((entry.firstTurnRound ?? 1) <= nextRound && eligible(entry)) return {entry, round: nextRound};
    }
    return null;
}
