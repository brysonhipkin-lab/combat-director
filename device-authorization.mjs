export function canApproveDevice(state, uid, expectedRequest) {
    const request = state?.requests?.[uid];
    return Boolean(
        expectedRequest?.requestId && request?.requestId === expectedRequest.requestId &&
        request.generation === expectedRequest.generation &&
        request.code === state.campaign?.code && state.campaign.open === true &&
        request.role === 'display' && !state.members?.[uid] &&
        request.generation === (state.generations?.[uid] ?? 0)
    );
}

export function approveDevice(state, uid, expectedRequest) {
    if (state === null) return null; // Let the server retry with its state if the client cache is empty.
    if (!canApproveDevice(state, uid, expectedRequest)) return undefined;

    const request = state.requests[uid];
    const requests = { ...state.requests };
    delete requests[uid];
    return {
        ...state,
        requests,
        members: {
            ...state.members,
            [uid]: {
                name: request.name,
                role: request.role,
                approved: true,
                requestId: request.requestId,
            },
        },
    };
}

export function revokeDevice(state, uid, requestId) {
    if (state === null) return null;
    const member = state.members?.[uid];
    if (!member || member.requestId !== requestId) return undefined;

    const members = { ...state.members };
    const requests = { ...state.requests };
    delete members[uid];
    delete requests[uid];
    return {
        ...state,
        members,
        requests,
        generations: {
            ...state.generations,
            [uid]: (state.generations?.[uid] ?? 0) + 1,
        },
    };
}
