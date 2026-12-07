import { connectDisplay } from './combat-sync.mjs';

const get = id => document.getElementById(id);
function element(tag, className, text) {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (text !== undefined) el.textContent = text;
    return el;
}

function renderRow(row) {
    const item = element('li', 'display-row');
    if (row.active) item.setAttribute('aria-current', 'step');
    const name = element('div', 'display-row-name');
    name.append(element('strong', '', row.name));
    if (row.active) name.append(element('span', 'display-row-turn', 'Current turn'));
    const labels = Object.values(row.conditions ?? {});
    if (labels.length) {
        const chips = element('div', 'roster-conditions');
        for (const label of labels) chips.append(element('span', '', label));
        name.append(chips);
    }
    const health = element('div', 'display-health');
    const percentages = Object.values(row.health ?? {});
    percentages.forEach((value, index) => {
        const meter = element('div', 'health-segments');
        meter.setAttribute('role', 'meter');
        meter.setAttribute('aria-label', percentages.length === 1 ? 'Health' : 'Member ' + (index + 1) + ' health');
        meter.setAttribute('aria-valuemin', '0');
        meter.setAttribute('aria-valuemax', '100');
        meter.setAttribute('aria-valuenow', String(value));
        meter.setAttribute('aria-valuetext', value + '%');
        for (let n = 0; n < 10; n += 1) {
            const segment = element('span', 'health-segment');
            const fill = Math.max(0, Math.min(100, (value - n * 10) * 10));
            segment.style.setProperty('--fill', fill + '%');
            meter.append(segment);
        }
        const total = element('span', 'health-total', value + '%');
        total.setAttribute('aria-hidden', 'true');
        const bar = element('div', 'display-health-bar');
        bar.append(meter, total);
        health.append(bar);
    });
    const score = element('span', 'display-initiative', Number.isFinite(row.initiative) ? String(row.initiative) : '—');
    if (Number.isFinite(row.initiative)) score.setAttribute('aria-label', 'Initiative ' + row.initiative);
    item.append(name, health, score);
    return item;
}

connectDisplay(payload => {
    const active = payload?.mode === 'combat';
    const order = active ? Object.values(payload.order ?? {}) : [];
    get('display-combat').hidden = !active;
    get('display-standby').hidden = active;
    get('display-round').textContent = active ? 'ROUND ' + payload.round : '';
    get('display-current').textContent = active ? payload.current : '';
    get('display-next').textContent = active ? payload.next : '';
    get('display-order').replaceChildren(...order.map(renderRow));
    get('display-empty').hidden = order.length > 0;
}, message => { get('display-status').textContent = message; });

const fullscreen = get('fullscreen');
const fullscreenStatus = get('fullscreen-status');
if (document.fullscreenEnabled && typeof document.documentElement.requestFullscreen === 'function') {
    fullscreen.hidden = false;
    document.addEventListener('fullscreenchange', () => {
        fullscreen.textContent = document.fullscreenElement ? 'Exit Full Screen' : 'Full Screen';
    });
    fullscreen.addEventListener('click', async () => {
        fullscreenStatus.hidden = true;
        try {
            if (document.fullscreenElement) await document.exitFullscreen();
            else await document.documentElement.requestFullscreen();
        } catch {
            fullscreenStatus.textContent = 'Full screen is unavailable in this browser.';
            fullscreenStatus.hidden = false;
        }
    });
}
