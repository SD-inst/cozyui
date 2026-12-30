import { useEffect, useState } from 'react';
import { useApiURL } from './useApiURL';
import { ImageSize } from '../utils/refmodCrop';
import { kindOf } from '../utils/mediaFields';
import { ensureUploadStoreReady, lookupUpload } from '../utils/uploadStore';

export type FileMedia = ImageSize & {
    /** The clip's length in seconds, or null when the browser will not say
     *  (images, and the streams that report an infinite duration). */
    seconds: number | null;
};

// Resolves the natural size — and, for a clip, the length — of a media file the
// form names, the same way useRefSize does for reference rows: an image via
// img.naturalWidth, a video via video.videoWidth after loadedmetadata. Reads
// the local upload copy first: the server input dir is not durable, and the
// store keeps the bytes the form references. Returns null while loading, for
// audio, and for files the browser cannot decode (formats ComfyUI accepts but
// the browser does not), so callers can simply hide whatever the size drives.
export const useFileMedia = (filename?: string): FileMedia | null => {
    const apiUrl = useApiURL();
    const [media, setMedia] = useState<FileMedia | null>(null);

    useEffect(() => {
        let cancelled = false;
        let objectUrl: string | null = null;
        setMedia(null);
        if (!filename || !apiUrl) {
            return;
        }
        const kind = kindOf(filename);
        if (kind === 'audio') {
            return;
        }
        const decode = async (): Promise<FileMedia | null> => {
            await ensureUploadStoreReady();
            if (cancelled) {
                return null;
            }
            const file = await lookupUpload(filename);
            if (cancelled) {
                return null;
            }
            let url: string;
            if (file) {
                objectUrl = URL.createObjectURL(file);
                url = objectUrl;
            } else {
                url =
                    apiUrl +
                    '/api/view?subfolder=&type=input&filename=' +
                    encodeURIComponent(filename);
            }
            let decoded: FileMedia | null = null;
            if (kind === 'video') {
                decoded = await new Promise<FileMedia | null>((resolve) => {
                    const video = document.createElement('video');
                    video.muted = true;
                    video.preload = 'metadata';
                    video.onloadedmetadata = () =>
                        resolve({
                            width: video.videoWidth,
                            height: video.videoHeight,
                            // A duration of Infinity is what Chrome reports for
                            // some webm streams; such a clip has no length the
                            // caller could plan with.
                            seconds: Number.isFinite(video.duration)
                                ? video.duration
                                : null,
                        });
                    video.onerror = () => resolve(null);
                    video.src = url;
                });
            } else {
                decoded = await new Promise<FileMedia | null>((resolve) => {
                    const img = new Image();
                    img.onload = () =>
                        resolve({
                            width: img.naturalWidth,
                            height: img.naturalHeight,
                            seconds: null,
                        });
                    img.onerror = () => resolve(null);
                    img.src = url;
                });
            }
            if (objectUrl) {
                URL.revokeObjectURL(objectUrl);
                objectUrl = null;
            }
            return decoded;
        };
        decode().then((decoded) => {
            if (!cancelled) {
                setMedia(decoded);
            }
        });
        return () => {
            cancelled = true;
            if (objectUrl) {
                URL.revokeObjectURL(objectUrl);
            }
        };
    }, [filename, apiUrl]);

    return media;
};

export const useFileResolution = (filename?: string): ImageSize | null => {
    const media = useFileMedia(filename);
    return media ? { width: media.width, height: media.height } : null;
};

/** The length of a video file the form names, in seconds, or null while it is
 *  unknown — see `useFileMedia` for what makes it unknown. */
export const useFileSeconds = (filename?: string): number | null =>
    useFileMedia(filename)?.seconds ?? null;