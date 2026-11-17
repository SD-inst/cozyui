import { useEffect } from 'react';
import toast from 'react-hot-toast';
import { buildObjectInfoUrl } from './api/buildObjectInfoUrl';
import { useApiURL } from './hooks/useApiURL';
import { useGet } from './hooks/useGet';
import { setConfig, mergeConfig, setLoaded } from './redux/config';
import { useAppDispatch, useAppSelector } from './redux/hooks';
import { useTranslate, useTranslateReady } from './i18n/I18nContext';

export const ConfigLoader = () => {
    const tr = useTranslate();
    const tr_ready = useTranslateReady();
    const {
        data: dataConfig,
        error: errorConfig,
        isError: isErrorConfig,
        isSuccess: isSuccessConfig,
    } = useGet({ url: 'conf/config.json', staleTime: Infinity });
    const {
        data: dataLocalConfig,
        error: errorLocalConfig,
        failureCount: failureCountLocalConfig,
        isError: isErrorLocalConfig,
        isSuccess: isSuccessLocalConfig,
    } = useGet({
        url: 'conf/config.local.json',
        staleTime: Infinity,
    });
    const apiUrl = useApiURL();
    // Fetched once per page load and never again on its own. A finite
    // `staleTime` hands the query to react-query's automatic refreshers —
    // window focus and network reconnect both refetch a stale query — and
    // every one of those requests is what wakes a ComfyUI that starts on
    // demand. `ObjectReloadButton` is the only way to refresh it.
    const {
        data: dataObj,
        error: errorObj,
        isError: isErrorObj,
        isSuccess: isSuccessObj,
    } = useGet({
        url: buildObjectInfoUrl(apiUrl + '/api/object_info'),
        enabled: isSuccessConfig && !!apiUrl,
        staleTime: Infinity,
        cache: true,
    });
    const dispatch = useAppDispatch();
    const main_config_applied = useAppSelector((s) => s.config.loaded[0]);
    useEffect(() => {
        if (isErrorConfig) {
            toast.error(
                tr('toasts.error_getting_config', { err: errorConfig })
            );
        }
        if (!isSuccessConfig || !tr_ready) {
            return;
        }
        dispatch(setConfig(dataConfig));
        dispatch(setLoaded(0));
    }, [
        isErrorConfig,
        errorConfig,
        isSuccessConfig,
        dataConfig,
        dispatch,
        tr,
        tr_ready,
    ]);
    useEffect(() => {
        if (failureCountLocalConfig > 0) {
            dispatch(setLoaded(1)); // mark as loaded early on error
        }
        if (isErrorLocalConfig) {
            console.error('Error getting local config: ' + errorLocalConfig);
        }
        if (
            !isSuccessConfig ||
            !isSuccessLocalConfig ||
            !main_config_applied ||
            !tr_ready
        ) {
            return;
        }
        dispatch(mergeConfig({ config: dataLocalConfig, concatArrays: true }));
        dispatch(setLoaded(1));
    }, [
        isErrorLocalConfig,
        errorLocalConfig,
        isSuccessLocalConfig,
        dataLocalConfig,
        dispatch,
        tr_ready,
        failureCountLocalConfig,
        isSuccessConfig,
        main_config_applied,
    ]);
    useEffect(() => {
        if (isErrorObj) {
            toast.error(tr('toasts.error_obj_info', { err: errorObj }));
        }
        if (!isSuccessObj || !tr_ready) {
            return;
        }
        toast.success(tr('toasts.objects_updated'));
        dispatch(
            mergeConfig({
                config: { object_info: dataObj },
                concatArrays: false,
            })
        );
    }, [isErrorObj, errorObj, isSuccessObj, dataObj, dispatch, tr, tr_ready]);
    return null;
};
