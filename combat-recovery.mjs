export const RECOVERY_KEY = 'combat-director.live.active-combat.v1';

export function encodeCombat(state, activeMembers, history) {
    const conditions = [];
    const conditionIds = new Map();
    const memberIds = new Map();
    function conditionId(condition) {
        if (condition === undefined) return null;
        if (!conditionIds.has(condition)) {
            conditionIds.set(condition, conditions.length);
            conditions.push(condition);
        }
        return conditionIds.get(condition);
    }
    const members = Array.from(activeMembers, ([combatantId, group]) => [
        combatantId,
        group.map((member, index) => {
            memberIds.set(member, [combatantId, index]);
            return {
                hp: member.hp,
                removed: member.removed === true,
                conditions: Array.from(member.conditions, ([name, condition]) => [name, conditionId(condition)]),
            };
        }),
    ]);
    const turnHistory = history.map(({active, round, conditionChanges}) => ({
        active, round,
        conditionChanges: conditionChanges.map(({member, name, before, after}) => ({
            member: memberIds.get(member), name, before: conditionId(before), after: conditionId(after),
        })),
    }));
    return JSON.stringify({version: 1, state, members, conditions, turnHistory});
}

export function decodeCombat(serialized) {
    if (!serialized) return null;
    const data = JSON.parse(serialized);
    const {state, conditions} = data;
    if (data.version !== 1 || !state?.order?.includes(state.active) ||
        !Number.isInteger(state.round) || state.round < 1) {
        throw new Error('Invalid combat save.');
    }
    const conditionAt = index => index === null ? undefined : conditions[index];
    const activeMembers = new Map(data.members.map(([id, group]) => [id, group.map(member => ({
        hp: member.hp,
        removed: member.removed === true,
        conditions: new Map(member.conditions.map(([name, index]) => [name, conditionAt(index)])),
    }))]));
    if (!state.order.every(id => activeMembers.get(id)?.length)) throw new Error('Incomplete combat save.');
    const validIds = new Set([...state.included, ...state.enemies.map(enemy => enemy.id)]);
    if (!state.order.every(id => validIds.has(id))) throw new Error('Missing combatants.');
    const history = data.turnHistory.map(entry => ({
        ...entry,
        conditionChanges: entry.conditionChanges.map(({member: [id, index], name, before, after}) => ({
            member: activeMembers.get(id)[index], name, before: conditionAt(before), after: conditionAt(after),
        })),
    }));
    return {state, activeMembers, history};
}
