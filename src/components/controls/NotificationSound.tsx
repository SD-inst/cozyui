import { useEffect, useRef } from 'react';
import { settings } from '../../hooks/settings';
import { useAppSelector } from '../../redux/hooks';
import { statusEnum } from '../../redux/progress';
import { useStringSetting } from '../../hooks/useSetting';

export const NotificationSound = () => {
    const sound = useStringSetting(settings.notification_sound, 'None');
    const status = useAppSelector((s) => s.progress.status);
    const audio = useRef<HTMLAudioElement>(null);
    useEffect(() => {
        if (sound === 'None') {
            return;
        }
        if (
            audio.current &&
            (status === statusEnum.FINISHED || status === statusEnum.ERROR)
        ) {
            audio.current.src = `audio/${sound}`;
            audio.current.play();
        }
    }, [sound, status]);

    // A blip is not media playback: it must not take the page away from the
    // file that is playing, and must not be stopped by one either.
    return <audio ref={audio} data-playback-ignore />;
};
