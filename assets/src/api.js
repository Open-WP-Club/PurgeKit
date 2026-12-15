import apiFetch from '@wordpress/api-fetch';

const NS = '/purgekit/v1';

export const getStatus = () => apiFetch( { path: `${ NS }/status` } );
export const flush = ( urls ) =>
	apiFetch( { path: `${ NS }/flush`, method: 'POST', data: urls ? { urls } : {} } );
export const previewFlush = ( force = false ) =>
	apiFetch( { path: `${ NS }/flush/preview`, method: 'POST', data: force ? { force: true } : {} } );
export const getLayers = () => apiFetch( { path: `${ NS }/layers` } );
export const testLayer = ( id ) =>
	apiFetch( { path: `${ NS }/layers/${ encodeURIComponent( id ) }/test`, method: 'POST' } );
export const getHistory = ( page = 1, status = '', layer = '' ) =>
	apiFetch( { path: `${ NS }/history?per_page=20&page=${ page }${ status ? `&status=${ status }` : '' }${ layer ? `&layer=${ encodeURIComponent( layer ) }` : '' }` } );
export const testAlerts = () => apiFetch( { path: `${ NS }/alerts/test`, method: 'POST' } );
export const getSettings = () => apiFetch( { path: `${ NS }/settings` } );
export const saveSettings = ( patch ) =>
	apiFetch( { path: `${ NS }/settings`, method: 'POST', data: patch } );
export const findCloudflareZone = ( token ) =>
	apiFetch( { path: `${ NS }/settings/cloudflare/find-zone`, method: 'POST', data: token ? { token } : {} } );
export const rotateWebhookKey = () =>
	apiFetch( { path: `${ NS }/settings/webhook-key/rotate`, method: 'POST' } );
export const inspectUrl = ( url ) =>
	apiFetch( { path: `${ NS }/inspect`, method: 'POST', data: { url } } );
export const purgeLayerUrl = ( id, url ) =>
	apiFetch( { path: `${ NS }/layers/${ encodeURIComponent( id ) }/purge`, method: 'POST', data: { url } } );
export const getRules = () => apiFetch( { path: `${ NS }/rules` } );
export const saveRules = ( rules ) =>
	apiFetch( { path: `${ NS }/rules`, method: 'PUT', data: { rules } } );
export const purgeLayer = ( id ) =>
	apiFetch( { path: `${ NS }/layers/${ encodeURIComponent( id ) }/purge-all`, method: 'POST' } );
export const setLayerEnabled = ( id, enabled ) =>
	apiFetch( { path: `${ NS }/layers/${ encodeURIComponent( id ) }/enabled`, method: 'POST', data: { enabled } } );
export const getScheduled = () => apiFetch( { path: `${ NS }/scheduled` } );
export const addScheduled = ( at, urls, note ) =>
	apiFetch( { path: `${ NS }/scheduled`, method: 'POST', data: { at, urls, note } } );
export const cancelScheduled = ( id ) =>
	apiFetch( { path: `${ NS }/scheduled/${ id }`, method: 'DELETE' } );
export const getSettingsExport = () => apiFetch( { path: `${ NS }/settings/export` } );
export const importSettings = ( data ) =>
	apiFetch( { path: `${ NS }/settings/import`, method: 'POST', data } );
export const getCloudflareStatus = () => apiFetch( { path: `${ NS }/cloudflare/status` } );
export const setCloudflareDevMode = ( enabled ) =>
	apiFetch( { path: `${ NS }/cloudflare/development-mode`, method: 'POST', data: { enabled } } );
export const cloudflarePurge = ( prefixes, tags ) =>
	apiFetch( { path: `${ NS }/cloudflare/purge`, method: 'POST', data: { prefixes, tags } } );
export const checkCacheability = ( url ) =>
	apiFetch( { path: `${ NS }/inspect/cacheability`, method: 'POST', data: { url } } );
export const retryFlush = ( layers, urls ) =>
	apiFetch( { path: `${ NS }/flush/retry`, method: 'POST', data: { layers, urls: urls || [] } } );
export const resetStorm = () => apiFetch( { path: `${ NS }/storm/reset`, method: 'POST' } );
export const getHealth = () => apiFetch( { path: `${ NS }/health` } );
export const runHealth = () => apiFetch( { path: `${ NS }/health`, method: 'POST' } );
export const getCompare = ( days = 30 ) => apiFetch( { path: `${ NS }/compare?days=${ days }` } );
export const runProbe = () => apiFetch( { path: `${ NS }/compare/probe`, method: 'POST' } );
export const sendBrowserProbe = ( reports ) => apiFetch( { path: `${ NS }/compare/probe/browser`, method: 'POST', data: { reports } } );
export const getLayerStats = ( days = 30 ) => apiFetch( { path: `${ NS }/layers/stats?days=${ days }` } );
export const getImpact = ( days = 30 ) => apiFetch( { path: `${ NS }/impact?days=${ days }` } );
export const replayFlush = ( id ) => apiFetch( { path: `${ NS }/history/${ id }/replay`, method: 'POST' } );
export const bumpAssets = () => apiFetch( { path: `${ NS }/assets/bump`, method: 'POST' } );

export const inspectVariants = ( variants ) => apiFetch( { path: `${ NS }/inspect/variants`, method: 'POST', data: { variants } } );
