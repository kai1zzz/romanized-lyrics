// Decisions that don't need Tidal, kept apart so they can be tested: `pnpm run test`

/**
 * How many songs auto mode should add at the end of the queue.
 * None unless music is playing: a short queue left over when Tidal opens isn't one running out while you listen.
 * None when the queue is empty either: the index can be left over from the previous session there (e.g. 9 of 0),
 * which used to ask for `ahead + 10` songs.
 */
export const autoFillCount = (queueLength: number, currentIndex: number, ahead: number, playing: boolean): number => {
	if (!playing || queueLength === 0) return 0;
	const upcoming = Math.max(0, queueLength - currentIndex - 1);
	return Math.max(0, Math.min(ahead, ahead - upcoming));
};

type QueueItem = { mediaItemId: unknown; priority: string };

/** Last song of "Tu cola de reproducción" (priority_keep) still to play, or -1 */
const lastUserQueueIndex = (elements: QueueItem[], currentIndex: number): number => {
	for (let i = elements.length - 1; i > currentIndex; i--) if (elements[i].priority === "priority_keep") return i;
	return -1;
};

/**
 * Where the DJ's next songs go: after the current track, after "Tu cola de reproducción" if it has songs, and after the
 * DJ songs already lined up there. They can't go before your queue: Tidal would make them part of it, and it deletes
 * those once played instead of keeping them in the history.
 */
export const djSlot = (elements: QueueItem[], currentIndex: number, isPick: (id: string) => boolean) => {
	const pickAt = (i: number) => isPick(String(elements[i].mediaItemId));
	const queueEnd = Math.max(currentIndex, lastUserQueueIndex(elements, currentIndex));
	/** DJ songs still to play */
	let ahead = 0;
	/** Songs you queued yourself, which play first */
	let userQueued = 0;
	for (let i = currentIndex + 1; i <= queueEnd; i++) {
		if (pickAt(i)) ahead++;
		else if (elements[i].priority === "priority_keep") userQueued++;
	}
	let afterIndex = queueEnd;
	while (afterIndex + 1 < elements.length && pickAt(afterIndex + 1)) {
		afterIndex++;
		ahead++;
	}
	return { afterIndex, ahead, userQueued };
};

/**
 * Moves that take `count` songs just appended to the end of the queue to the place after `afterIndex`.
 * `elements` is the queue before appending. Tidal turns a song moved right behind "Tu cola" into part of it, so in that
 * case they're placed one further on, and the song left in between is moved behind them.
 */
export const planMoves = (elements: QueueItem[], currentIndex: number, afterIndex: number, count: number) => {
	const moves: { fromIndex: number; toIndex: number }[] = [];
	const length = elements.length;
	if (afterIndex >= length - 1) return moves; // already in place
	const behindUserQueue = afterIndex === lastUserQueueIndex(elements, currentIndex);
	const target = afterIndex + (behindUserQueue ? 2 : 1);
	for (let k = 0; k < count; k++) if (length + k !== target + k) moves.push({ fromIndex: length + k, toIndex: target + k });
	if (behindUserQueue) moves.push({ fromIndex: afterIndex + 1, toIndex: target + count });
	return moves;
};

const STALL_SECONDS = 12;
const MAX_SKIPS_IN_A_ROW = 2;

/**
 * Decides when a track is stuck and should be skipped. Call `tick` once per second.
 * If the next tracks don't play either, the problem is the player and not the song: it gives up after a couple of
 * skips instead of running through the whole queue, until playback moves again.
 */
export const createWatchdog = () => {
	let stalled = 0;
	let lastPos = -1;
	let skips = 0;
	let gaveUp = false;
	return {
		tick(pos: number, playing: boolean, hasNext: boolean): "skip" | "give-up" | undefined {
			const moved = pos - lastPos;
			lastPos = pos;
			if (!playing) {
				stalled = 0;
				return undefined;
			}
			if (Math.abs(moved) >= 0.05) {
				stalled = 0;
				// Real playback (about a second per tick), not the jump from one track to the next
				if (moved > 0 && moved < 3) {
					skips = 0;
					gaveUp = false;
				}
				return undefined;
			}
			if (++stalled < STALL_SECONDS || !hasNext) return undefined;
			stalled = 0;
			if (skips < MAX_SKIPS_IN_A_ROW) {
				skips++;
				return "skip";
			}
			if (gaveUp) return undefined;
			gaveUp = true;
			return "give-up";
		},
		/** A new track started: give it its own time to load */
		newTrack() {
			stalled = 0;
		},
	};
};
