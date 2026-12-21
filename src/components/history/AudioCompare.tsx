import { VolumeOff, VolumeUp } from '@mui/icons-material';
import { Box, IconButton, Tooltip, Typography } from '@mui/material';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslate } from '../../i18n/I18nContext';
import { isPausedByGuard } from '../../utils/playbackGuard';

type AudioIndex = 0 | 1;
type MutedState = [boolean, boolean];

const play = (audio?: HTMLAudioElement | null) => {
    if (!audio) return;
    // Autoplay can be rejected until the user interacts with the page. A
    // rejected attempt must not become an unhandled promise rejection; the
    // native play button remains available in that case.
    audio.play().catch(() => {});
};

/**
 * Two audio candidates with one playback clock.
 *
 * Tab is deliberately reserved for choosing the audible candidate while this
 * comparison is open. The speaker buttons are independent: unlike Tab, they
 * do not force the other candidate to mute, so both can be heard together.
 */
export const AudioCompare = ({
    urls,
}: {
    urls: (string | undefined)[];
}) => {
    const tr = useTranslate();
    const rootRef = useRef<HTMLDivElement>(null);
    const refs = useRef<(HTMLAudioElement | null)[]>([null, null]);
    const seekBreaker = useRef([false, false]);
    const [loaded, setLoaded] = useState([false, false]);
    const [muted, setMuted] = useState<MutedState>([false, true]);
    // The track most recently made audible by Tab or by a speaker button.
    // Tab switches away from it, including after both tracks were unmuted by
    // hand.
    const lastAudible = useRef<AudioIndex>(0);

    const switchAudible = useCallback(() => {
        const next: AudioIndex = lastAudible.current === 0 ? 1 : 0;
        lastAudible.current = next;
        setMuted(next === 0 ? [false, true] : [true, false]);
    }, []);

    // Listen on the dialog when there is one, rather than only on an audio
    // element: after choosing the Media tab, focus can still be on the Tabs
    // themselves. In a standalone use, the root is the event boundary.
    useEffect(() => {
        const root = rootRef.current;
        const boundary =
            root?.closest<HTMLElement>('[role="dialog"]') ?? root;
        if (!boundary) return;
        const onKeyDown = (event: globalThis.KeyboardEvent) => {
            if (event.key !== 'Tab' || event.defaultPrevented) return;
            event.preventDefault();
            switchAudible();
        };
        boundary.addEventListener('keydown', onKeyDown);
        return () => boundary.removeEventListener('keydown', onKeyDown);
    }, [switchAudible]);

    useEffect(() => {
        if (!loaded.every((value) => value)) return;
        refs.current.forEach(play);
    }, [loaded]);

    const toggleMuted = (index: AudioIndex) => {
        const next: MutedState = [muted[0], muted[1]];
        next[index] = !next[index];
        if (!next[index]) {
            lastAudible.current = index;
        } else if (!next[1 - index]) {
            // If muting one track leaves the other audible, Tab should switch
            // away from that remaining track on the next press.
            lastAudible.current = (1 - index) as AudioIndex;
        }
        setMuted(next);
    };

    const syncSeek = (index: number) => {
        if (seekBreaker.current[index]) {
            seekBreaker.current[index] = false;
            return;
        }
        const self = refs.current[index];
        const other = refs.current[1 - index];
        if (!self || !other || other.currentTime === self.currentTime) return;
        seekBreaker.current[1 - index] = true;
        other.currentTime = self.currentTime;
    };

    const syncDrift = (index: number) => {
        const self = refs.current[index];
        const other = refs.current[1 - index];
        if (!self || !other || self.paused || other.paused) return;
        // timeupdate is coarse; correct only a real drift, not normal clock
        // jitter. The seek breaker prevents the correction from bouncing back.
        if (Math.abs(self.currentTime - other.currentTime) < 0.15) return;
        seekBreaker.current[1 - index] = true;
        other.currentTime = self.currentTime;
    };

    return (
        <Box ref={rootRef} sx={{ width: '100%', py: 1 }}>
            <Typography variant='body2' color='text.secondary' sx={{ mb: 1 }}>
                {tr('controls.audio_compare_hint')}
            </Typography>
            <Box
                display='flex'
                flexDirection='row'
                flexWrap='wrap'
                gap={2}
                justifyContent='center'
            >
                {[0, 1].map((value) => {
                    const index = value as AudioIndex;
                    const label = index === 0 ? 'A' : 'B';
                    const muteLabel = `${
                        muted[index]
                            ? tr('controls.unmute')
                            : tr('controls.mute')
                    } ${label}`;
                    return (
                        <Box
                            key={index}
                            sx={{ flex: '1 1 280px', minWidth: 0 }}
                        >
                            <Typography variant='body2' sx={{ mb: 0.5 }}>
                                {label}
                            </Typography>
                            <Box display='flex' alignItems='center' gap={1}>
                                <audio
                                    ref={(element) => {
                                        refs.current[index] = element;
                                    }}
                                    src={urls[index]}
                                    controls
                                    loop
                                    preload='auto'
                                    muted={muted[index]}
                                    data-playback-group='compare-audio'
                                    aria-label={`${tr('controls.audio')} ${label}`}
                                    style={{ width: '100%' }}
                                    onCanPlay={() => {
                                        setLoaded((current) => {
                                            if (current[index]) return current;
                                            const next = [...current];
                                            next[index] = true;
                                            return next;
                                        });
                                    }}
                                    onPlay={() => play(refs.current[1 - index])}
                                    onPause={() => {
                                        const self = refs.current[index];
                                        // Do not turn a guard-initiated pause
                                        // into a request to restart the pair.
                                        if (!self || isPausedByGuard(self)) return;
                                        refs.current[1 - index]?.pause();
                                    }}
                                    onSeeking={() => syncSeek(index)}
                                    onTimeUpdate={() => syncDrift(index)}
                                />
                                <Tooltip title={muteLabel}>
                                    <IconButton
                                        aria-label={muteLabel}
                                        color={
                                            muted[index] ? 'default' : 'primary'
                                        }
                                        onClick={() => toggleMuted(index)}
                                    >
                                        {muted[index] ? (
                                            <VolumeOff />
                                        ) : (
                                            <VolumeUp />
                                        )}
                                    </IconButton>
                                </Tooltip>
                            </Box>
                        </Box>
                    );
                })}
            </Box>
        </Box>
    );
};
