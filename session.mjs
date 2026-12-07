import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js';
import {
    connectAuthEmulator, getAuth, GoogleAuthProvider, onAuthStateChanged,
    signInAnonymously, signInWithPopup, signOut,
} from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js';
import {
    connectDatabaseEmulator, get, getDatabase, onValue, ref, runTransaction, set, update,
} from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-database.js';
import { approveDevice, canApproveDevice, revokeDevice } from './device-authorization.mjs';

const emulator = ['127.0.0.1', 'localhost'].includes(location.hostname) &&
    new URLSearchParams(location.search).has('emulator');
const app = initializeApp(emulator ? {
    apiKey: 'demo-key',
    authDomain: 'demo-combat-director.firebaseapp.com',
    projectId: 'demo-combat-director',
    databaseURL: 'https://demo-combat-director-default-rtdb.firebaseio.com',
} : {
    apiKey: 'AIzaSyBqXUy3Xqr4V7UUfHEeaZqrLCrwD6_Z97Q',
    authDomain: 'combat-director.firebaseapp.com',
    databaseURL: 'https://combat-director-default-rtdb.firebaseio.com',
    projectId: 'combat-director',
    appId: '1:559367869362:web:3c69de8fa455106ca14aab',
});
const auth = getAuth(app);
const db = getDatabase(app);
if (emulator) {
    connectAuthEmulator(auth, 'http://127.0.0.1:9099');
    connectDatabaseEmulator(db, '127.0.0.1', 9000);
}
const gmUid = 'ZOA0ZogJW3Tbyce0MAIvDH6t8W43';
const databasePath = (path = '') => ref(db, path ? 'sessionTest/' + path : 'sessionTest');
const element = id => document.getElementById(id);
const status = message => { element('status').textContent = message; };

let campaign, requests, members, generations;
let stopWatching = () => {};
const gmSubscriptions = [];

function listen(path, callback) {
    gmSubscriptions.push(onValue(databasePath(path), snapshot => callback(snapshot.val()),
        error => status(error.message)));
}

function campaignCode() {
    const sample = new Uint32Array(1);
    do {
        crypto.getRandomValues(sample);
    } while (sample[0] >= 4294800000);
    return String(100000 + sample[0] % 900000);
}

function handle(element, callback) {
    element.onclick = async () => {
        try {
            await callback();
        } catch (error) {
            status(error.message);
        }
    };
}

function renderDevices() {
    const list = element('devices');
    list.replaceChildren();
    for (const uid of new Set([...Object.keys(requests), ...Object.keys(members)])) {
        const request = requests[uid];
        const member = members[uid];
        const row = document.createElement('article');
        row.textContent = `${request?.name || member?.name || uid} · ${request?.role || member?.role} · ${member?.approved ? 'Approved' : 'Not approved'}`;
        const approve = document.createElement('button');
        approve.textContent = 'Approve';
        approve.disabled = !canApproveDevice({ campaign, requests, members, generations }, uid, request);
        handle(approve, async () => {
            const result = await runTransaction(databasePath(),
                state => approveDevice(state, uid, request), { applyLocally: false });
            if (!result.committed || !result.snapshot.child('members/' + uid).exists()) {
                throw new Error('Request is no longer current.');
            }
        });
        const revoke = document.createElement('button');
        revoke.textContent = 'Revoke';
        revoke.disabled = !member;
        handle(revoke, async () => {
            const result = await runTransaction(databasePath(),
                state => revokeDevice(state, uid, member?.requestId), { applyLocally: false });
            if (!result.committed || !result.snapshot.child('generations/' + uid).exists()) {
                throw new Error('Device approval is no longer current.');
            }
        });
        row.append(approve, revoke);
        list.append(row);
    }
}

function watchDevice(uid) {
    let stopOpen = () => {};
    let stopMessage = () => {};
    function clearMessage() {
        stopMessage();
        stopMessage = () => {};
        element('public').textContent = '';
    }
    const stopMember = onValue(databasePath('members/' + uid), snapshot => {
        stopOpen();
        clearMessage();
        const member = snapshot.val();
        const approved = member?.approved === true && member.role === 'display' && member.requestId;
        element('approval').textContent = approved ? 'Approved as display' : 'Awaiting approval';
        if (!approved) return;

        stopOpen = onValue(databasePath('campaign/open'), open => {
            clearMessage();
            if (open.val() !== true) return;
            stopMessage = onValue(databasePath('public/message'), message => {
                element('public').textContent = message.val() || 'Standby';
            }, clearMessage);
        }, clearMessage);
    });
    const stopConnection = onValue(ref(db, '.info/connected'), snapshot => {
        if (!snapshot.val()) element('public').textContent = '';
    });
    return () => {
        stopConnection();
        stopMember();
        stopOpen();
        clearMessage();
    };
}

handle(element('gm'), () => signInWithPopup(auth, new GoogleAuthProvider()));
handle(element('guest'), async () => {
    if (auth.currentUser?.isAnonymous) return;
    if (auth.currentUser) await signOut(auth);
    await signInAnonymously(auth);
});
handle(element('out'), () => signOut(auth));
handle(element('create'), async () => {
    if ((await get(databasePath('campaign'))).exists()) throw new Error('Campaign already exists.');
    await update(databasePath(), {
        campaign: { code: campaignCode(), open: true },
        public: { message: 'The Psychos — standby' },
    });
});
handle(element('rotate'), () => update(databasePath('campaign'), { code: campaignCode() }));
handle(element('toggle'), () => runTransaction(databasePath('campaign/open'), open =>
    typeof open === 'boolean' ? !open : undefined));
handle(element('request'), async () => {
    const code = element('pin').value.trim();
    const name = element('name').value.trim();
    if (!/^\d{6}$/.test(code) || !name) throw new Error('Enter a six-digit code and device name.');
    const uid = auth.currentUser.uid;
    const generation = (await get(databasePath('generations/' + uid))).val() ?? 0;
    await set(databasePath('requests/' + uid), {
        code, name, role: element('role').value, requestId: crypto.randomUUID(), generation,
    });
    element('pin').value = '';
    status('Request submitted. Await GM approval.');
});

onAuthStateChanged(auth, user => {
    gmSubscriptions.splice(0).forEach(stop => stop());
    stopWatching();
    campaign = null;
    requests = {};
    members = {};
    generations = {};
    element('admin').hidden = true;
    element('join').hidden = true;
    element('approval').textContent = '';
    if (!user) return status('Signed out');

    if (user.uid === gmUid && user.providerData.some(provider => provider.providerId === 'google.com')) {
        status('GM signed in');
        element('admin').hidden = false;
        renderDevices();
        listen('campaign', value => {
            campaign = value;
            element('code').textContent = value?.code || '—';
            element('open').textContent = value ? (value.open ? 'Session open' : 'Session closed') : 'Not created';
            element('create').disabled = Boolean(value);
            element('rotate').disabled = element('toggle').disabled = !value;
            renderDevices();
        });
        listen('requests', value => { requests = value || {}; renderDevices(); });
        listen('members', value => { members = value || {}; renderDevices(); });
        listen('generations', value => { generations = value || {}; renderDevices(); });
    } else if (user.isAnonymous) {
        status('Device signed in');
        element('join').hidden = false;
        stopWatching = watchDevice(user.uid);
    } else {
        status('This account is not authorized as GM');
    }
});
