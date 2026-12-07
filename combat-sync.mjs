import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js';
import { getAuth, onAuthStateChanged } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js';
import { get, getDatabase, onValue, push, ref, set } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-database.js';

const app = initializeApp({
    apiKey: 'AIzaSyBqXUy3Xqr4V7UUfHEeaZqrLCrwD6_Z97Q',
    authDomain: 'combat-director.firebaseapp.com',
    databaseURL: 'https://combat-director-default-rtdb.firebaseio.com',
    projectId: 'combat-director',
    appId: '1:559367869362:web:3c69de8fa455106ca14aab',
});
const auth = getAuth(app);
const db = getDatabase(app);
const path = leaf => ref(db, 'sessionTest/' + leaf);
const broadcast = path('public/combat');
const gmUid = 'ZOA0ZogJW3Tbyce0MAIvDH6t8W43';

export function connectGmBroadcast(status) {
    let approvedUid = null;
    let last = null;
    let pending = null;
    function publish(value) {
        pending = value;
        if (auth.currentUser?.uid !== approvedUid || !approvedUid) return;
        const serialized = JSON.stringify(value);
        if (serialized === last) return;
        last = serialized;
        set(broadcast, value).catch(() => {
            if (last === serialized) last = null;
            status.textContent = 'Display update failed. Check GM sign-in.';
        });
    }
    onAuthStateChanged(auth, async user => {
        approvedUid = null;
        last = null;
        status.textContent = 'Sign in as GM to send turns to the iPad.';
        if (!user || user.uid !== gmUid || !user.providerData.some(provider => provider.providerId === 'google.com')) return;
        try {
            await get(path('campaign'));
            if (auth.currentUser?.uid !== user.uid) return;
            approvedUid = user.uid;
            status.textContent = 'GM connected · Combat display ready';
            if (pending) publish(pending);
        } catch {
            status.textContent = 'Could not verify GM access.';
        }
    });
    return publish;
}

export function connectDisplay(render, showStatus) {
    let stopMember = () => {};
    let stopOpen = () => {};
    let stopBroadcast = () => {};
    let open = false;
    let connected = false;
    let approved = false;

    function watchBroadcast() {
        stopBroadcast();
        stopBroadcast = () => {};
        render(null);
        if (!approved) return;
        if (!open || !connected) {
            showStatus(connected ? 'Session closed' : 'Connecting…');
            return;
        }
        stopBroadcast = onValue(broadcast, value => {
            showStatus('Display connected');
            render(value.val());
        }, () => showStatus('Waiting for access'));
    }

    onValue(ref(db, '.info/connected'), value => {
        connected = value.val() === true;
        watchBroadcast();
    });
    onAuthStateChanged(auth, user => {
        stopMember();
        stopOpen();
        approved = open = false;
        watchBroadcast();
        showStatus('Connect as a display on the Session Manager first.');
        if (!user?.isAnonymous) return;
        stopMember = onValue(path('members/' + user.uid), snapshot => {
            stopOpen();
            open = false;
            const member = snapshot.val();
            approved = member?.approved === true && member.role === 'display';
            watchBroadcast();
            if (!approved) {
                showStatus('Waiting for GM approval');
                return;
            }
            stopOpen = onValue(path('campaign/open'), value => {
                open = value.val() === true;
                watchBroadcast();
            }, () => {
                open = false;
                watchBroadcast();
            });
        }, () => {
            approved = open = false;
            watchBroadcast();
            showStatus('Waiting for access');
        });
    });
}

export function connectGmCollection(collection, onList, onError) {
    const list = path(collection);
    let stop = () => {};
    let ready = false;
    onAuthStateChanged(auth, user => {
        stop();
        ready = false;
        onList({}, false);
        if (user?.uid !== gmUid || !user.providerData.some(provider => provider.providerId === 'google.com')) return;

        stop = onValue(list, snapshot => {
            ready = true;
            onList(snapshot.val() ?? {}, true);
        }, () => {
            ready = false;
            onList({}, false);
            onError('Could not load this list. Check GM sign-in.');
        });
    });
    return async (item, id) => {
        if (!ready) throw new Error('Sign in as GM before saving.');
        if (!id) return (await push(list, item)).key;
        await set(path(collection + '/' + id), item);
        return id;
    };
}
