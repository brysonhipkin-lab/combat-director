import { RECOVERY_KEY, decodeCombat, encodeCombat } from './combat-recovery.mjs';
import { conditionLabels, initiativeOrder, nextSlot, remainingMembers } from './combat-roster.mjs';
import { createProjection } from './combat-projection.mjs';
import { captureEncounter, restoreEncounter } from './encounters.mjs';
import { connectGmBroadcast, connectGmCollection } from './combat-sync.mjs';

const party = ['Dave','Gawain','Fiddledink Cockspit','Kit Kyro'].map((name, index) => ({
    id: 'crawler-' + index, name, kind: 'Crawler', initiative: null, hp: 100,
}));
const templates = { 'Rust Mite': 2, 'Shale Brute': 0 };
let enemies = [];
const included = new Set(party.map(crawler => crawler.id));
let selected = party[0].id;
let nextId = 1;
let order = [];
let active = null;
let round = 1;
let memberIndex = 0;
const activeMembers = new Map();
const turnHistory = [];
const changeHistory = [];
let turnNavigation = 0;
const conditionNames = ['Blinded', 'Grappled', 'Poisoned', 'Prone', 'Restrained', 'Stunned'];
const get = id => document.getElementById(id);
const tabs = [get('encounters-tab'), get('combat-tab'), get('bestiary-tab')];
function selectTab(next) {
    for (const tab of tabs) {
        const selected = tab === next;
        tab.setAttribute('aria-selected', String(selected));
        tab.tabIndex = selected ? 0 : -1;
        get(tab.getAttribute('aria-controls')).hidden = !selected;
    }
}
for (const [index, tab] of tabs.entries()) {
    tab.addEventListener('click', () => selectTab(tab));
    tab.addEventListener('keydown', event => {
        const target = {
            ArrowLeft: (index + tabs.length - 1) % tabs.length,
            ArrowRight: (index + 1) % tabs.length,
            Home: 0,
            End: tabs.length - 1,
        }[event.key];
        if (typeof target !== 'number') return;
        event.preventDefault();
        selectTab(tabs[target]);
        tabs[target].focus();
    });
}

get('back-to-combat').addEventListener('click', () => {
    selectTab(get('combat-tab'));
    get('combat-tab').focus();
});
get('open-encounters').addEventListener('click', () => {
    selectTab(get('encounters-tab'));
    get('encounters-tab').focus();
});
const recoveryStatus = message => { get('recovery-status').textContent = message; };
let recovery = null;
try {
    recovery = decodeCombat(localStorage.getItem(RECOVERY_KEY));
} catch {
    recoveryStatus('The saved fight could not be opened on this browser.');
}
const publish = connectGmBroadcast(get('broadcast-status'));
const visible = () => [...party.filter(c => included.has(c.id)), ...enemies];
const initiative = entry => entry.initiative;
let savedEncounters = {};
let savedReady = false;
let savingEncounter = false;
let deletingEncounter = false;
const encounterSelect = get('saved-encounters');
const encounterName = get('encounter-name');
const encounterStatus = message => { get('encounter-status').textContent = message; };
const writeEncounter = connectGmCollection('encounters', (list, ready) => {
    const selection = encounterSelect.value;
    savedEncounters = Object.fromEntries(Object.entries(list).filter(([, item]) => item?.version === 1));
    savedReady = ready;
    const options = Object.entries(savedEncounters).reverse().map(([id, item]) => {
        const option = element('option', item.name);
        option.value = id;
        return option;
    });
    const placeholder = element('option', options.length ? 'Choose an encounter' : 'No saved encounters');
    placeholder.value = '';
    encounterSelect.replaceChildren(placeholder, ...options);
    if (Object.hasOwn(savedEncounters, selection)) encounterSelect.value = selection;
    updateEncounterButtons();
}, encounterStatus);

const element = (tag, text, className) => {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (className) node.className = className;
    return node;
};
const bestiarySelect = get('bestiary-entry');
const bestiaryOptions = get('bestiary-enemies');
const bestiaryStatus = message => { get('bestiary-status').textContent = message; };
const bestiaryFields = ['name', 'modifier', 'attacks', 'abilities', 'notes'];
let bestiary = {};
let bestiaryReady = false;
let savingEnemy = false;

const writeEnemy = connectGmCollection('bestiary', (list, ready) => {
    const selectedEntry = bestiarySelect.value;
    const selectedTemplate = get('template').value;
    bestiary = Object.fromEntries(Object.entries(list).filter(([, item]) => item?.version === 1));
    bestiaryReady = ready;
    const entries = Object.entries(bestiary).sort(([,a], [,b]) => a.name.localeCompare(b.name));
    const option = (value, label) => {
        const node = element('option', label);
        node.value = value;
        return node;
    };
    bestiarySelect.replaceChildren(option('', 'New enemy'), ...entries.map(([id, enemy]) => option(id, enemy.name)));
    bestiaryOptions.replaceChildren(...entries.map(([id, enemy]) => option('bestiary:' + id, enemy.name)));
    bestiaryOptions.hidden = !entries.length;
    if (Object.hasOwn(bestiary, selectedEntry)) bestiarySelect.value = selectedEntry;
    if (Array.from(get('template').options).some(item => item.value === selectedTemplate)) {
        get('template').value = selectedTemplate;
    }
    get('custom-label').hidden = get('template').value !== 'custom';
    updateBestiaryControls();
}, bestiaryStatus);

function updateBestiaryControls() {
    get('bestiary-save').disabled = !bestiaryReady || savingEnemy;
}
bestiarySelect.addEventListener('change', () => {
    const entry = bestiary[bestiarySelect.value];
    for (const field of bestiaryFields) {
        get('bestiary-' + field).value = entry?.[field] ?? (field === 'modifier' ? 0 : '');
    }
    bestiaryStatus('');
});
get('bestiary-form').addEventListener('submit', async event => {
    event.preventDefault();
    if (!bestiaryReady || savingEnemy) return;
    const entry = {version: 1};
    for (const field of bestiaryFields) entry[field] = get('bestiary-' + field).value.trim();
    if (!entry.name) { get('bestiary-name').focus(); return; }
    entry.modifier = get('bestiary-modifier').valueAsNumber;
    savingEnemy = true;
    updateBestiaryControls();
    try {
        const id = await writeEnemy(entry, bestiarySelect.value);
        if (Object.hasOwn(bestiary, id)) bestiarySelect.value = id;
        bestiaryStatus('Saved “' + entry.name + '”.');
    } catch {
        bestiaryStatus('Could not save this enemy. Check GM sign-in and try again.');
    } finally {
        savingEnemy = false;
        updateBestiaryControls();
    }
});

function updateEncounterButtons() {
    const setup = active === null;
    get('encounters').hidden = !setup;
    get('save-encounter-button').disabled = !setup || !savedReady || savingEncounter || !visible().length;
    encounterSelect.disabled = !setup || !savedReady || deletingEncounter || !Object.keys(savedEncounters).length;
    get('load-encounter').disabled = get('delete-encounter').disabled = encounterSelect.disabled || !encounterSelect.value;
}
get('save-encounter').addEventListener('submit', async event => {
    event.preventDefault();
    const name = encounterName.value.trim();
    if (!name || active !== null || savingEncounter || !visible().length) return;
    savingEncounter = true;
    updateEncounterButtons();
    try {
        const id = await writeEncounter(captureEncounter(name, party, included, enemies));
        if (Object.hasOwn(savedEncounters, id)) encounterSelect.value = id;
        encounterStatus('Saved “' + name + '”.');
    } catch {
        encounterStatus('Could not save the encounter. Check your GM connection and try again.');
    } finally {
        savingEncounter = false;
        updateEncounterButtons();
    }
});
encounterSelect.addEventListener('change', updateEncounterButtons);
get('load-encounter').addEventListener('click', () => {
    const snapshot = savedEncounters[encounterSelect.value];
    if (active !== null || !snapshot) return;
    const loaded = restoreEncounter(snapshot, party);
    included.clear();
    loaded.included.forEach(id => included.add(id));
    enemies = loaded.enemies;
    nextId = enemies.length + 1;
    selected = visible()[0]?.id;
    encounterName.value = snapshot.name;
    encounterStatus('Loaded “' + snapshot.name + '”.');
    render();
});

get('delete-encounter').addEventListener('click', async () => {
    const id = encounterSelect.value;
    const encounter = savedEncounters[id];
    if (active !== null || !savedReady || deletingEncounter || !encounter) return;
    if (!window.confirm('Permanently delete the saved encounter “' + encounter.name + '”?')) return;

    deletingEncounter = true;
    updateEncounterButtons();
    try {
        await writeEncounter(null, id);
        encounterStatus('Deleted “' + encounter.name + '”.');
    } catch {
        encounterStatus('Could not delete this encounter. Check your GM connection and try again.');
    } finally {
        deletingEncounter = false;
        updateEncounterButtons();
    }
});

function field(label, input) {
    const wrapper = element('label', label);
    wrapper.append(input);
    return wrapper;
}
function numeric(value, min, max, label, change, live = false) {
    const input = element('input');
    input.type = 'number';
    input.min = min;
    input.max = max;
    input.value = value ?? '';
    input.setAttribute('aria-label', label);
    input.addEventListener(live ? 'input' : 'change', () => {
        if (!input.checkValidity()) {
            if (!live) input.value = value ?? '';
            else change(null);
            return;
        }
        change(input.value === '' ? null : input.valueAsNumber);
    });
    return input;
}
function addEnemies(name, quantity, template) {
    const enemy = {
        id: 'enemy-' + nextId++, name, quantity, kind: 'Enemy',
        modifier: template?.modifier ?? (Object.hasOwn(templates, name) ? templates[name] : 0),
        initiative: null, hp: 100, visibility: 'Full', roll: null,
        reference: template ? {
            attacks: template.attacks, abilities: template.abilities, notes: template.notes,
        } : null,
    };
    enemies.push(enemy);
    return enemy;
}
function rollD20() {
    const sample = new Uint8Array(1);
    do { crypto.getRandomValues(sample); } while (sample[0] >= 240);
    return sample[0] % 20 + 1;
}
function updateReady() {
    const fighters = visible();
    const fighting = active !== null;
    const missing = fighters.filter(c => initiative(c) === null).length;
    get('start').disabled = Boolean(recovery) || !fighters.length || missing > 0;
    get('feedback').textContent = fighting ? 'Round ' + round + ' · ' + (hasTurn(active) ? fighters.find(c => c.id === active).name : 'No active turn') :
        recovery ? 'Resume or discard the saved fight before starting another.' :
        !fighters.length ? 'Add combatants to begin.' :
        missing ? missing + (missing === 1 ? ' initiative value needed.' : ' initiative values needed.') :
        'Ready to start.';
}

const hasTurn = id => remainingMembers(activeMembers.get(id)).length > 0;
function combatOrder() {
    const fighters = new Map(visible().map(entry => [entry.id, entry]));
    return order.map(id => fighters.get(id));
}
function nextTurn() {
    return nextSlot(combatOrder(), active, round, entry => hasTurn(entry.id));
}
function movePastRemoved() {
    if (hasTurn(active)) return;
    const next = nextTurn();
    if (!next) return;
    active = next.entry.id;
    round = next.round;
}
function rememberChange(label, undo) {
    changeHistory.push({ label, undo });
    if (changeHistory.length > 20) changeHistory.shift();
    get('undo-status').textContent = '';
}
get('undo-change').addEventListener('click', () => {
    const change = changeHistory.pop();
    if (active === null || !change) return;
    change.undo();
    get('undo-status').textContent = 'Undid ' + change.label + '.';
    render();
});
function startMembers(entry) {
    activeMembers.set(entry.id, Array.from({length: entry.quantity ?? 1}, () => ({
        hp: entry.hp, conditions: new Map(),
    })));
}

function choose(options, value) {
    const select = element('select');
    for (const [key, label] of options) {
        const option = element('option', label);
        option.value = key;
        select.append(option);
    }
    if (value !== undefined) select.value = value;
    return select;
}

function combatDetails(fields, entry) {
    const members = activeMembers.get(entry.id);
    if (members[memberIndex]?.removed) memberIndex = members.findIndex(member => !member.removed);
    if (members.length > 1) {
        const options = members.flatMap((member, index) =>
            member.removed ? [] : [[index, entry.name + ' ' + (index + 1) + ' · ' + member.hp + '%']]);
        const picker = choose(options, memberIndex);
        picker.addEventListener('change', () => {
            memberIndex = Number(picker.value);
            render();
        });
        fields.append(field('Group member', picker));
    }

    const member = members[memberIndex];
    const title = element('div', undefined, 'health-title');
    title.append(element('strong', 'Health'), element('strong', member.hp + '%'));
    const bar = element('progress');
    bar.max = 100;
    bar.value = member.hp;
    bar.setAttribute('aria-label', 'Current health');
    const actions = element('div', undefined, 'health-actions');
    const changeHealth = value => {
        const previous = member.hp;
        const next = Math.max(0, Math.min(100, value));
        if (previous !== next) {
            rememberChange('health change for ' + entry.name, () => { member.hp = previous; });
            member.hp = next;
        }
        render();
    };
    for (const amount of [-20, -10, 10, 20]) {
        const button = element('button', (amount > 0 ? '+' : '−') + Math.abs(amount), 'secondary');
        button.setAttribute('aria-label', (amount > 0 ? 'Heal ' : 'Damage ') + Math.abs(amount) + ' percentage points');
        button.disabled = amount > 0 ? member.hp === 100 : member.hp === 0;
        button.onclick = () => changeHealth(member.hp + amount);
        actions.append(button);
    }
    const health = numeric(member.hp, 0, 100, 'Set health percentage',
        value => changeHealth(value ?? member.hp));
    fields.append(title, bar, actions, field('Set health (%)', health));

    const conditions = element('section', undefined, 'conditions');
    conditions.append(element('h3', 'Conditions'));
    if (!member.conditions.size) conditions.append(element('p', 'No active conditions.', 'muted'));
    for (const [name, { remaining }] of member.conditions) {
        const row = element('div', undefined, 'condition-chip');
        const label = remaining === null ? name : name + ' · ' + remaining + (remaining === 1 ? ' turn' : ' turns');
        const remove = element('button', '×');
        remove.setAttribute('aria-label', 'Remove ' + name);
        remove.onclick = () => {
            const previous = member.conditions.get(name);
            rememberChange('removal of ' + name, () => { member.conditions.set(name, previous); });
            member.conditions.delete(name);
            render();
        };
        row.append(element('span', label), remove);
        conditions.append(row);
    }
    const names = choose(conditionNames.filter(name => !member.conditions.has(name)).map(name => [name, name]));
    const duration = choose([['manual', 'Until removed'], ...[1, 2, 3, 5].map(n => [n, n + (n === 1 ? ' turn' : ' turns')])]);
    const add = element('button', 'Add condition', 'secondary');
    add.disabled = names.options.length === 0;
    add.onclick = () => {
        const name = names.value;
        rememberChange('addition of ' + name, () => { member.conditions.delete(name); });
        member.conditions.set(name, { remaining: duration.value === 'manual' ? null : Number(duration.value) });
        render();
    };
    conditions.append(field('Condition', names), field('Duration', duration), add);
    fields.append(conditions);
    if (entry.kind === 'Enemy') {
        const remove = element('button', 'Remove from fight', 'secondary');
        remove.onclick = () => {
            const beforeRemoval = { active, round, navigation: turnNavigation };
            const index = memberIndex;
            member.removed = true;
            if (!hasTurn(entry.id)) {
                movePastRemoved();
                selected = hasTurn(active) ? active : combatOrder().find(item => hasTurn(item.id))?.id;
            }
            const movedTurn = active !== beforeRemoval.active || round !== beforeRemoval.round;
            rememberChange('removal of ' + entry.name, () => {
                member.removed = false;
                if (movedTurn && turnNavigation === beforeRemoval.navigation) {
                    active = beforeRemoval.active;
                    round = beforeRemoval.round;
                }
                selected = entry.id;
                memberIndex = index;
            });
            memberIndex = 0;
            render();
        };
        fields.append(remove);
    }
}

function writeRecovery() {
    try {
        localStorage.setItem(RECOVERY_KEY, encodeCombat({
            party: party.map(({id, hp, initiative}) => ({id, hp, initiative})),
            included: [...included], enemies, selected, nextId, order, active, round, memberIndex,
        }, activeMembers, turnHistory));
    } catch {
        recoveryStatus('This browser could not save the fight for recovery.');
    }
}

function clearRecovery() {
    try {
        localStorage.removeItem(RECOVERY_KEY);
        recoveryStatus('');
    } catch {
        recoveryStatus('This browser could not clear the saved fight.');
    }
}

function render() {
    const fighters = visible();
    const fighting = active !== null;
    const current = fighters.find(c => c.id === selected && (!fighting || hasTurn(c.id)));
    const workspace = get('fight-workspace');
    const panel = get(fighting ? 'combat-panel' : 'encounters-panel');
    if (workspace.parentElement !== panel) panel.append(workspace);
    get('encounters-idle').hidden = !fighting;
    get('combat-idle').hidden = fighting || Boolean(recovery);
    get('recovery-panel').hidden = !recovery;
    if (recovery) {
        const state = recovery.state;
        const fighter = [...party, ...state.enemies].find(entry => entry.id === state.active);
        get('recovery-summary').textContent = 'Round ' + state.round + ' · ' + (fighter?.name ?? 'Turn in progress');
    }
    const byId = new Map(fighters.map(c => [c.id, c]));
    const sorted = fighting ? combatOrder() : fighters.slice().sort(initiativeOrder);
    const listed = fighting ? sorted.filter(entry => hasTurn(entry.id)) : sorted;
    const upcoming = fighting ? nextTurn() : null;
    const currentName = fighting && hasTurn(active) ? byId.get(active).name : '—';
    get('context').textContent = fighting ? 'ROUND ' + round : 'ENCOUNTER SETUP';
    get('title').textContent = fighting ? 'Active Combat' : 'Set Up Fight';
    get('subtitle').textContent = fighting ? (hasTurn(active) ? 'Turn in progress: ' + currentName : 'No combatants left in the turn order.') :
        'Choose combatants and set initiative before starting the fight.';
    get('initiative-title').textContent = fighting ? 'Initiative order' : 'Combatants & initiative';
    get('turn-strip').hidden = !fighting;
    if (fighting) {
        get('current-turn').textContent = currentName;
        get('up-next').textContent = upcoming?.entry.name ?? '—';
        get('round').textContent = round;
    }
    get('summary').textContent = listed.reduce((n,c) =>
        n + (fighting ? remainingMembers(activeMembers.get(c.id)).length : (c.quantity ?? 1)), 0) + ' combatants';
    get('add-enemy-title').textContent = fighting ? 'Reinforcements' : 'Add enemies';
    get('add').textContent = fighting ? 'Add Reinforcements' : 'Add';
    get('reinforcement-fields').hidden = !fighting;
    get('next').disabled = fighting && !upcoming;
    get('start').hidden = fighting;
    get('previous').hidden = get('next').hidden = get('end').hidden = !fighting;
    get('previous').disabled = !turnHistory.some(turn => hasTurn(turn.active));
    const undo = get('undo-change');
    undo.hidden = !fighting;
    undo.disabled = !changeHistory.length;
    undo.title = changeHistory.length ? 'Undo ' + changeHistory.at(-1).label : '';
    get('roll').disabled = fighting || enemies.length === 0;

    get('party').replaceChildren(...party.map(crawler => {
        const checkbox = element('input');
        checkbox.type = 'checkbox';
        checkbox.checked = included.has(crawler.id);
        checkbox.disabled = fighting;
        checkbox.addEventListener('change', () => {
            if (checkbox.checked) included.add(crawler.id);
            else included.delete(crawler.id);
            if (!visible().some(c => c.id === selected)) selected = visible()[0]?.id;
            render();
        });
        const label = element('label', undefined, 'person');
        label.append(checkbox, crawler.name);
        return label;
    }));

    const rows = get('rows');
    rows.replaceChildren();
    for (const entry of listed) {
        const row = element('tr');
        if (entry.id === selected) row.classList.add('selected');
        if (entry.id === active) row.classList.add('active');
        const label = element('td');
        const group = activeMembers.get(entry.id);
        const members = remainingMembers(group);
        const quantity = fighting ? members.length : entry.quantity;
        const button = element('button', entry.name + (quantity > 1 ? ' ×' + quantity : ''), 'row-name');
        button.setAttribute('aria-pressed', String(entry.id === selected));
        button.addEventListener('click', () => { selected = entry.id; memberIndex = 0; render(); });
        const note = entry.kind === 'Enemy'
            ? entry.visibility + (entry.roll === null ? '' : ' · d20 ' + entry.roll + ' ' + (entry.modifier >= 0 ? '+' : '−') + ' ' + Math.abs(entry.modifier))
            : 'Crawler';
        const healthNote = !fighting ? '' : members.length === 1 ? ' · ' + members[0].hp + '% health' :
            ' · ' + members.filter(member => member.hp > 0).length + '/' + members.length + ' above 0%';
        button.append(element('span', note + healthNote, 'row-meta'));
        const labels = conditionLabels(group);
        if (labels.length) {
            const chips = element('span', undefined, 'roster-conditions');
            for (const name of labels) chips.append(element('span', name));
            button.append(chips);
        }
        label.append(button);
        if (entry.id === active) label.append(element('span', 'Current turn', 'turn'));
        const score = element('td');
        if (fighting) score.textContent = String(initiative(entry));
        else {
            const input = numeric(initiative(entry), -99, 999, 'Initiative for ' + entry.name, value => {
                entry.initiative = value;
                if (entry.kind === 'Enemy') {
                    entry.roll = null;
                    button.querySelector('.row-meta').textContent = entry.visibility;
                }
                updateReady();
            }, true);
            input.className = 'initiative-input';
            input.placeholder = '—';
            score.append(input);
        }
        row.append(label, score);
        rows.append(row);
    }
    if (!listed.length) {
        const cell = element('td', fighting ? 'No combatants remain.' : 'Choose a crawler or add an enemy to begin.', 'empty');
        cell.colSpan = 2;
        const row = element('tr');
        row.append(cell);
        rows.append(row);
    }

    const detail = get('detail');
    const heading = element('h2', current?.name ?? 'Combatant details');
    heading.id = 'detail-title';
    detail.replaceChildren(heading);
    if (!current) {
        detail.append(element('p', 'Select a combatant to see their details.', 'muted'));
    } else {
        detail.prepend(element('p', current.kind, 'detail-type'));
        detail.append(element('p', current.kind === 'Crawler' ? 'Sample health for this preview.' :
            current.quantity + (current.quantity === 1 ? ' enemy' : ' enemies sharing initiative'), 'muted'));
        const fields = element('div', undefined, 'detail-fields');
        if (fighting) combatDetails(fields, current);
        else fields.append(field('Starting health (%)',
            numeric(current.hp, 0, 100, 'Health for ' + current.name, value => {
                if (value !== null) current.hp = value;
                render();
            })));
        if (current.kind === 'Enemy') {
            const visibility = element('select');
            for (const level of ['Full','Limited','Hidden','Concealed']) visibility.append(element('option', level));
            visibility.value = current.visibility;
            visibility.addEventListener('change', () => {
                const previous = current.visibility;
                if (fighting && previous !== visibility.value) {
                    rememberChange('visibility change for ' + current.name, () => { current.visibility = previous; });
                }
                current.visibility = visibility.value;
                render();
            });
            fields.append(field('Display visibility', visibility));
            if (current.reference) {
                const reference = element('section', undefined, 'enemy-reference');
                reference.append(element('h3', 'Bestiary reference'));
                const modifier = current.modifier >= 0 ? '+' + current.modifier : String(current.modifier);
                reference.append(element('p', 'Initiative modifier ' + modifier, 'muted'));
                for (const [key, label] of [['attacks', 'Attacks'], ['abilities', 'Abilities'], ['notes', 'GM notes']]) {
                    const text = current.reference[key];
                    if (!text) continue;
                    reference.append(element('h4', label), element('p', text, 'reference-text'));
                }
                fields.append(reference);
            }
            if (!fighting) {
                const remove = element('button', 'Remove enemy', 'secondary');
                remove.addEventListener('click', () => {
                    enemies = enemies.filter(enemy => enemy.id !== current.id);
                    selected = visible()[0]?.id;
                    render();
                });
                fields.append(remove);
            }
        }
        detail.append(fields);
    }

    updateReady();
    updateEncounterButtons();
    updateBestiaryControls();
    if (fighting) {
        writeRecovery();
        publish(createProjection(sorted, active, round, activeMembers));
    }
}

get('template').addEventListener('change', () => {
    get('custom-label').hidden = get('template').value !== 'custom';
});
get('add').addEventListener('click', () => {
    const template = get('template').value;
    const saved = template.startsWith('bestiary:') ? bestiary[template.slice(9)] : null;
    const name = template === 'custom' ? get('custom').value.trim() : saved?.name ?? template;
    const quantity = get('quantity').valueAsNumber;
    if (!name) { get('custom').focus(); return; }
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 30) {
        get('quantity').reportValidity();
        return;
    }
    const score = get('reinforcement-initiative');
    if (active !== null && !score.checkValidity()) { score.reportValidity(); return; }
    const enemy = addEnemies(name, quantity, saved);
    if (active !== null) {
        enemy.visibility = get('reinforcement-visibility').value;
        enemy.roll = score.value ? null : rollD20();
        enemy.initiative = score.value ? score.valueAsNumber : enemy.roll + enemy.modifier;
        const sorted = [...combatOrder(), enemy].sort(initiativeOrder);
        enemy.firstTurnRound = round + (sorted.indexOf(enemy) < sorted.findIndex(item => item.id === active) ? 1 : 0);
        order = sorted.map(item => item.id);
        startMembers(enemy);
        get('reinforcement-status').textContent = enemy.name + ' joins in round ' + enemy.firstTurnRound + '.';
        score.value = '';
        movePastRemoved();
        rememberChange('arrival of ' + enemy.name, () => {
            for (const member of activeMembers.get(enemy.id)) member.removed = true;
            movePastRemoved();
            if (selected === enemy.id) {
                selected = active;
                memberIndex = 0;
            }
            get('reinforcement-status').textContent = '';
        });
    }
    selected = enemy.id;
    memberIndex = 0;
    render();
});
get('roll').addEventListener('click', () => {
    for (const enemy of enemies) {
        enemy.roll = rollD20();
        enemy.initiative = enemy.roll + enemy.modifier;
    }
    render();
});
get('start').addEventListener('click', () => {
    const fighters = visible();
    if (recovery || !fighters.length || fighters.some(c => initiative(c) === null)) return;
    order = fighters.slice().sort(initiativeOrder).map(c => c.id);
    fighters.forEach(startMembers);
    memberIndex = 0;
    active = selected = order[0];
    round = 1;
    selectTab(get('combat-tab'));
    render();
    get('next').focus();
});
get('next').addEventListener('click', () => {
    const next = nextTurn();
    if (!next) return;
    const conditionChanges = [];
    for (const member of remainingMembers(activeMembers.get(active))) {
        for (const [name, before] of member.conditions) {
            if (before.remaining === null) continue;
            const after = before.remaining > 1 ? { remaining: before.remaining - 1 } : undefined;
            conditionChanges.push({ member, name, before, after });
            if (after) member.conditions.set(name, after);
            else member.conditions.delete(name);
        }
    }
    turnHistory.push({ active, round, conditionChanges });
    turnNavigation += 1;
    round = next.round;
    memberIndex = 0;
    active = selected = next.entry.id;
    render();
});
get('previous').addEventListener('click', () => {
    const index = turnHistory.findLastIndex(turn => hasTurn(turn.active));
    if (index < 0) return;
    const removedTurns = turnHistory.splice(index);
    const prior = removedTurns[0];
    turnNavigation += 1;

    for (const { member, name, before, after } of removedTurns.reverse().flatMap(turn => turn.conditionChanges)) {
        // Keep any condition the GM edited since advancing the turn.
        if (member.conditions.get(name) === after) member.conditions.set(name, before);
    }
    round = prior.round;
    active = selected = prior.active;
    memberIndex = 0;
    render();
});
get('resume-combat').addEventListener('click', () => {
    if (!recovery || active !== null) return;
    const {state, activeMembers: resumedMembers, history} = recovery;
    for (const crawler of party) {
        const saved = state.party.find(entry => entry.id === crawler.id);
        if (!saved) continue;
        crawler.hp = saved.hp;
        crawler.initiative = saved.initiative;
    }
    included.clear();
    state.included.forEach(id => included.add(id));
    enemies = state.enemies;
    nextId = state.nextId;
    order = state.order;
    active = state.active;
    round = state.round;
    selected = order.includes(state.selected) ? state.selected : active;
    activeMembers.clear();
    for (const [id, group] of resumedMembers) activeMembers.set(id, group);
    memberIndex = Math.min(state.memberIndex, activeMembers.get(selected).length - 1);
    turnHistory.splice(0, turnHistory.length, ...history);
    recovery = null;
    selectTab(get('combat-tab'));
    render();
    get('next').focus();
});
get('discard-combat').addEventListener('click', () => {
    if (!recovery || !window.confirm('Discard this saved fight?')) return;
    recovery = null;
    clearRecovery();
    publish({ mode: 'standby' });
    render();
});
get('end').addEventListener('click', () => {
    active = null;
    order = [];
    enemies = enemies.filter(enemy => enemy.firstTurnRound === undefined);
    selected = visible()[0]?.id;
    get('reinforcement-status').textContent = '';
    activeMembers.clear();
    clearRecovery();
    publish({ mode: 'standby' });
    turnHistory.length = 0;
    changeHistory.length = 0;
    selectTab(get('encounters-tab'));
    get('encounters-tab').focus();
    turnNavigation = 0;
    get('undo-status').textContent = '';
    render();
});
addEnemies('Rust Mite', 2);
if (recovery) selectTab(get('combat-tab'));
render();
