import { useEffect, useState } from 'react';
import { useApiURL } from './useApiURL';
import { ImageSize } from '../utils/refmodCrop';
import { kindOf } from '../utils/mediaFields';
import { ensureUploadStoreReady, lookupUpload } from '../utils/uploadStore';

// Resolves the natural pixel size of a media file the form names, the same way
// useRefSize does for reference rows — an image via img.naturalWidth, a video
// via video.videoWidth after loadedmetadata — but reads the local upload copy
// first: the server input dir is not durable, and the store keeps the bytes the
// form references. Returns null while loading, for audio, and for files the
// browser cannot decode (formats ComfyUI accepts but the browser does not),
// so callers can simply hide whatever the size drives.
export const useFileResolution = (filename?: string): ImageSize | null => {
    const apiUrl = useApiURL();
    const [size, setSize] = useState<ImageSize | null>(null);

    useEffect(() => {
        let cancelled = false;
        let objectUrl: string | null = null;
        setSize(null);
        if (!filename || !apiUrl) {
            return;
        }
        const kind = kindOf(filename);
        if (kind === 'audio') {
            return;
        }
        const decode = async (): Promise<ImageSize | null> => {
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
            let decoded: ImageSize | null = null;
            if (kind === 'video') {
                decoded = await new Promise<ImageSize | null>((resolve) => {
                    const video = document.createElement('video');
                    video.muted = true;
                    video.preload = 'metadata';
                    video.onloadedmetadata = () =>
                        resolve({
                            width: video.videoWidth,
                            height: video.videoHeight,
                        });
                    video.onerror = () => resolve(null);
                    video.src = url;
                });
            } else {
                decoded = await new Promise<ImageSize | null>((resolve) => {
                    const img = new Image();
                    img.onload = () =>
                        resolve({
                            width: img.naturalWidth,
                            height: img.naturalHeight,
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
                setSize(decoded);
            }
        });
        return () => {
            cancelled = true;
            if (objectUrl) {
                URL.revokeObjectURL(objectUrl);
            }
        };
    }, [filename, apiUrl]);

    return size;
};