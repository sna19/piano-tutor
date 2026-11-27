/**
 * iPhone sound (owner 27.11.2026: «пользуюсь звуком в других приложениях, возвращаюсь — звук больше не играет»).
 * When another app takes the audio, iOS stops this page's audio context («interrupted» / «suspended») and drops the
 * «playback» session; it comes back only from a user gesture — the end of a touch or a click, not a pointerdown — and
 * an interrupted context sometimes never runs again. So: on every return the unlock is armed again; the first touch
 * re-asserts the session (a silent <audio> + audioSession «playback») and resumes the context; if it still does not
 * run, a new context replaces it and the pages that hold sound reload it. While the sound is off a bar offers a tap.
 */
export const sound = $state<{ off: boolean }>({ off: false });

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let abcjs: any = null;
const reloaders = new Set<() => Promise<void> | void>();
let armed = false;
/** the sound has played at least once: before that a stopped context is normal, not «lost» */
let everRan = false;

// 0.1 s of silence, WAV 8 kHz mono
const SILENCE = (() => {
	if (typeof btoa === 'undefined') return '';
	const n = 800;
	const b = new Uint8Array(44 + n);
	const v = new DataView(b.buffer);
	const w = (o: number, t: string) => [...t].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
	w(0, 'RIFF'); v.setUint32(4, 36 + n, true); w(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
	v.setUint32(24, 8000, true); v.setUint32(28, 8000, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true); w(36, 'data'); v.setUint32(40, n, true);
	b.fill(128, 44);
	let s = '';
	for (const x of b) s += String.fromCharCode(x);
	return 'data:audio/wav;base64,' + btoa(s);
})();

const ctx = (): AudioContext | null => abcjs?.synth?.activeAudioContext?.() ?? null;
const running = () => ctx()?.state === 'running';

function session() {
	try {
		const s = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
		if (s) s.type = 'playback';
	} catch {
		/* not supported */
	}
	try {
		const a = new Audio(SILENCE);
		a.setAttribute('playsinline', '');
		a.play().catch(() => {});
	} catch {
		/* ignore */
	}
}

/** a context that will not run any more: a new one, and the pages reload their sound into it */
async function replace() {
	if (!abcjs) return;
	try {
		const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
		const old = ctx();
		abcjs.synth.registerAudioContext(new Ctx());
		old?.close?.().catch(() => {});
		watch();
		for (const f of reloaders) await f();
	} catch {
		/* ignore */
	}
}

/** inside a gesture: the session, resume, and if that does not help — a new context */
async function unlock() {
	disarm();
	session();
	const c = ctx();
	if (!c) return void (sound.off = false);
	if (c.state !== 'running') {
		try {
			await Promise.race([c.resume(), new Promise((r) => setTimeout(r, 400))]);
		} catch {
			/* ignore */
		}
	}
	if (!running() && everRan) await replace();
	if (running()) everRan = true;
	sound.off = everRan && !running();
	if (sound.off) arm();
}
const onGesture = () => void unlock();
function arm() {
	if (armed || typeof window === 'undefined') return;
	armed = true;
	window.addEventListener('touchend', onGesture, true);
	window.addEventListener('click', onGesture, true);
}
function disarm() {
	armed = false;
	window.removeEventListener('touchend', onGesture, true);
	window.removeEventListener('click', onGesture, true);
}

/** the context stopped while the page is open (a call, another app's sound): the next touch brings it back */
let watched: AudioContext | null = null;
function watch() {
	const c = ctx();
	if (!c || c === watched) return;
	watched = c;
	c.addEventListener('statechange', () => {
		if (c !== ctx()) return;
		if (c.state !== 'running') {
			if (everRan) sound.off = true;
			arm();
		} else ((everRan = true), (sound.off = false));
	});
}

function onBack() {
	if (document.visibilityState !== 'visible') return;
	const c = ctx();
	// iOS may let it resume without a gesture; if not, the next touch does it
	c?.resume?.().catch(() => {});
	setTimeout(() => {
		if (!running() && ctx() && everRan) sound.off = true;
	}, 500);
	arm();
}

let started = false;
/** once per app: the abcjs module, the first unlock, the return handlers */
export function startSound(lib: unknown) {
	abcjs = lib;
	watch();
	if (started) return;
	started = true;
	session();
	arm();
	document.addEventListener('visibilitychange', onBack);
	window.addEventListener('pageshow', onBack);
	window.addEventListener('focus', onBack);
}

/** a page holding sound: how to reload it into a new context; returns the unregister */
export function onSoundReload(f: () => Promise<void> | void) {
	reloaders.add(f);
	return () => reloaders.delete(f);
}

/** before a play — in the gesture of the play button */
export const wakeSound = () => void unlock();
