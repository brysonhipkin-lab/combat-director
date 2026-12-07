export function captureEncounter(name, party, included, enemies) {
    return {
        version: 1,
        name,
        crawlers: party.filter(crawler => included.has(crawler.id)).map(({id, hp, initiative}) => ({
            id, hp, initiative,
        })),
        enemies: enemies.map(({name, quantity, modifier, hp, visibility, initiative, roll, reference}) => ({
            name, quantity, modifier, hp, visibility, initiative, roll, reference: reference ?? null,
        })),
    };
}

export function restoreEncounter(snapshot, party) {
    // Firebase drops null properties and empty arrays. Restore explicit defaults.
    const crawlers = new Map(Object.values(snapshot.crawlers ?? {}).map(crawler => [crawler.id, crawler]));
    for (const crawler of party) {
        const saved = crawlers.get(crawler.id);
        crawler.hp = saved?.hp ?? 100;
        crawler.initiative = saved?.initiative ?? null;
    }
    return {
        included: party.filter(crawler => crawlers.has(crawler.id)).map(crawler => crawler.id),
        enemies: Object.values(snapshot.enemies ?? {}).map((enemy, index) => ({
            ...enemy, kind: 'Enemy', id: 'enemy-' + (index + 1),
            initiative: enemy.initiative ?? null, roll: enemy.roll ?? null,
        })),
    };
}
