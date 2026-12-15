import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom';
import * as api from '../api';
import Dashboard from '../components/Dashboard';
import Health from '../components/Health';
import Wizard from '../components/Wizard';
import Impact from '../components/Impact';
import Layers from '../components/Layers';
import Charts from '../components/Charts';
import Compare, { findGaps, inUse, totals } from '../components/Compare';
import Settings from '../components/Settings';
import History, { groupRows } from '../components/History';
import Inspector from '../components/Inspector';
import Rules from '../components/Rules';
import Scheduled from '../components/Scheduled';
import Portability from '../components/Portability';
import CachePanel from '../editor/CachePanel';
import CloudflareTools from '../components/CloudflareTools';

jest.mock( '../api' );

afterEach( () => jest.resetAllMocks() );

/** Settings is split into sections; open one by the name on its button. */
const section = async ( name ) => userEvent.click( await screen.findByRole( 'button', { name: new RegExp( `^${ name }`, 'i' ) } ) );

const STATUS = {
	pending: 3, mode: 'notify', schedule: 'daily', layers_active: 2, layers_failing: 0, last_run: null, onboarded: true, delayed: 0,
	stats: { day: { ok: 2, failed: 1 }, week: [ { date: '2026-11-19', total: 0, problems: 0 }, { date: '2026-11-25', total: 3, problems: 1 } ] },
	recent: [], storm: null, paused: null,
};

test( 'Dashboard shows the tiles, and Flush now asks for a confirmation that lists the layers before purging', async () => {
	api.getStatus.mockResolvedValue( { ...STATUS, last_run: { id: 1, status: 'ok', source: 'manual', created_at: '2026-11-25 10:00:00' } } );
	api.getLayers.mockResolvedValue( [] );
	api.previewFlush.mockResolvedValue( { pending: 0, empty: false, all: true, jobs: [ { rules: [], all: true, urls: [], urls_total: 0, layers: [ { id: 'cloudflare', label: 'Cloudflare', skipped: null }, { id: 'varnish', label: 'Varnish', skipped: 'Switched off in the layer map.' } ] } ], skipped: [] } );
	api.flush.mockResolvedValue( { status: 'ok', all: true, urls: [], deferred: 0, results: [ { layer: 'cloudflare', status: 'ok', message: '', ms: 12 } ], verification: { status: 'verified', message: 'Verified 1 of 1 pages.' } } );
	render( <Dashboard /> );
	expect( await screen.findByText( /pending changes/i ) ).toBeInTheDocument();
	expect( screen.getByText( /manual flush/i ) ).toBeInTheDocument();
	await userEvent.click( screen.getByRole( 'button', { name: /flush now/i } ) );
	expect( api.flush ).not.toHaveBeenCalled(); // Only the confirmation is open.
	expect( api.previewFlush ).toHaveBeenCalledWith( true );
	expect( await screen.findByText( /switched off in the layer map/i ) ).toBeInTheDocument();
	await userEvent.click( screen.getByRole( 'button', { name: /^purge everything$/i } ) );
	expect( api.flush ).toHaveBeenCalledTimes( 1 );
	expect( await screen.findByText( /verified 1 of 1 pages/i ) ).toBeInTheDocument();
	expect( screen.getByText( 'Fresh' ) ).toBeInTheDocument();
} );

test( 'Dashboard: cancelling the confirmation purges nothing', async () => {
	api.getStatus.mockResolvedValue( STATUS );
	api.getLayers.mockResolvedValue( [] );
	api.previewFlush.mockResolvedValue( { pending: 0, empty: false, all: true, jobs: [ { rules: [], all: true, urls: [], urls_total: 0, layers: [ { id: 'a', label: 'A', skipped: null } ] } ], skipped: [] } );
	render( <Dashboard /> );
	await userEvent.click( await screen.findByRole( 'button', { name: /flush now/i } ) );
	await userEvent.click( await screen.findByRole( 'button', { name: /^cancel$/i } ) );
	expect( api.flush ).not.toHaveBeenCalled();
} );

test( 'Dashboard: a failed layer can be retried on its own, for the same URLs', async () => {
	api.getStatus.mockResolvedValue( STATUS );
	api.getLayers.mockResolvedValue( [ { id: 'cloudflare', label: 'Cloudflare', tier: 50, tier_label: 'CDN / edge', detected: true, order: 1 } ] );
	api.previewFlush.mockResolvedValue( { pending: 0, empty: false, all: true, jobs: [ { rules: [], all: true, urls: [], urls_total: 0, layers: [ { id: 'cloudflare', label: 'Cloudflare', skipped: null } ] } ], skipped: [] } );
	api.flush.mockResolvedValue( { status: 'partial', all: true, urls: [], deferred: 0, results: [ { layer: 'object-cache', status: 'ok', message: '', ms: 1 }, { layer: 'cloudflare', status: 'failed', message: 'Rate limited', ms: 9 } ] } );
	api.retryFlush.mockResolvedValue( { status: 'ok', all: true, urls: [], deferred: 0, results: [ { layer: 'cloudflare', status: 'ok', message: '', ms: 9 } ] } );
	render( <Dashboard /> );
	await userEvent.click( await screen.findByRole( 'button', { name: /flush now/i } ) );
	await userEvent.click( await screen.findByRole( 'button', { name: /^purge everything$/i } ) );
	expect( await screen.findByText( /rate limited/i ) ).toBeInTheDocument();
	await userEvent.click( screen.getByRole( 'button', { name: /retry 1 failed layer/i } ) );
	expect( api.retryFlush ).toHaveBeenCalledWith( [ 'cloudflare' ], [] );
	await waitFor( () => expect( screen.queryByRole( 'button', { name: /retry/i } ) ).not.toBeInTheDocument() );
} );

test( 'Dashboard: a flush storm is shown and can be resumed', async () => {
	api.getStatus.mockResolvedValue( { ...STATUS, storm: { at: 1, count: 5, window: 600, source: 'auto', paused: true } } );
	api.getLayers.mockResolvedValue( [] );
	api.resetStorm.mockResolvedValue( { storm: null } );
	render( <Dashboard /> );
	expect( await screen.findByText( /5 full flushes in 10 minutes/i ) ).toBeInTheDocument();
	await userEvent.click( screen.getByRole( 'button', { name: /resume automatic flushing/i } ) );
	expect( api.resetStorm ).toHaveBeenCalled();
} );

test( 'Dashboard shows an error when the status cannot be loaded, and who started recent flushes', async () => {
	api.getStatus.mockRejectedValueOnce( { message: 'Sorry, you are not allowed' } );
	api.getLayers.mockResolvedValue( [] );
	const { unmount } = render( <Dashboard /> );
	expect( ( await screen.findAllByText( /not allowed/i ) ).length ).toBeGreaterThan( 0 );
	unmount();
	api.getStatus.mockResolvedValue( { ...STATUS, recent: [ { id: 4, status: 'ok', source: 'manual', created_at: '2026-11-25 10:00:00', trigger: { user: { id: 1, name: 'anna' }, rules: [ 'Plugin first' ] } } ] } );
	api.getLayers.mockResolvedValue( [] );
	render( <Dashboard /> );
	expect( await screen.findByText( /by anna · rule: Plugin first/ ) ).toBeInTheDocument();
} );

test( 'Layers: detected layers are listed, the others are folded away', async () => {
	api.getLayers.mockResolvedValue( [
		{ id: 'object-cache', label: 'Object cache', tier: 10, tier_label: 'Object cache', detected: true, order: 1 },
		{ id: 'cloudflare', label: 'Cloudflare', tier: 50, tier_label: 'CDN / edge', detected: false },
	] );
	render( <Layers /> );
	const list = ( await screen.findAllByRole( 'list' ) )[ 0 ]; // The first list holds the detected layers.
	expect( within( list ).getByText( 'Object cache' ) ).toBeInTheDocument();
	expect( screen.getByText( /not detected \(1\)/i ) ).toBeInTheDocument();
	expect( within( list ).queryByText( 'Cloudflare' ) ).not.toBeInTheDocument();
} );

test( 'Settings never renders a stored token and omits it when blank', async () => {
	api.getSettings.mockResolvedValue( {
		mode: 'notify', schedule: 'daily', skip_if_unchanged: true, warm_enabled: true,
		cloudflare_zone: 'z1', varnish_enabled: false, cloudflare_token_set: true, webhook_key_set: true,
	} );
	api.saveSettings.mockResolvedValue( {} );
	render( <Settings /> );
	await section( 'connections' );
	expect( await screen.findByText( /token set/i ) ).toBeInTheDocument();
	expect( screen.getByLabelText( /cloudflare api token/i ) ).toHaveValue( '' );
	await userEvent.click( screen.getByRole( 'button', { name: /save/i } ) );
	await waitFor( () => expect( api.saveSettings ).toHaveBeenCalled() );
	expect( api.saveSettings.mock.calls[ 0 ][ 0 ] ).not.toHaveProperty( 'cloudflare_token' );
} );

test( 'Settings sends a newly typed token', async () => {
	api.getSettings.mockResolvedValue( {
		mode: 'notify', schedule: 'daily', skip_if_unchanged: true, warm_enabled: true,
		cloudflare_zone: '', varnish_enabled: false, cloudflare_token_set: false, webhook_key_set: false,
	} );
	api.saveSettings.mockResolvedValue( {} );
	render( <Settings /> );
	await section( 'connections' );
	await userEvent.type( await screen.findByLabelText( /cloudflare api token/i ), 'abc' );
	await userEvent.click( screen.getByRole( 'button', { name: /save/i } ) );
	await waitFor( () => expect( api.saveSettings.mock.calls[ 0 ][ 0 ].cloudflare_token ).toBe( 'abc' ) );
} );

test( 'History renders statuses and layer results', async () => {
	api.getHistory.mockResolvedValue( {
		total: 2,
		items: [
			{ id: 2, created_at: '2026-11-24 10:00:00', source: 'webhook', status: 'partial', results: [ { layer: 'cloudflare', status: 'failed', message: 'bad zone' } ], urls: [], all: true, duration_ms: 12 },
			{ id: 1, created_at: '2026-11-24 09:00:00', source: 'manual', status: 'ok', results: [], urls: [], all: true, duration_ms: 3 },
		],
	} );
	render( <History /> );
	const list = await screen.findByRole( 'list' );
	expect( within( list ).getByText( 'Partial' ) ).toBeInTheDocument();
	expect( within( list ).getByText( 'OK' ) ).toBeInTheDocument();
	expect( screen.getByText( /bad zone/ ) ).toBeInTheDocument();
} );

test( 'History shows an empty state', async () => {
	api.getHistory.mockResolvedValue( { total: 0, items: [] } );
	render( <History /> );
	expect( await screen.findByText( /no flushes yet/i ) ).toBeInTheDocument();
} );

test( 'Layers: Test connection only for detected layers and shows the result', async () => {
	api.getLayers.mockResolvedValue( [
		{ id: 'cloudflare', label: 'Cloudflare', tier: 50, tier_label: 'CDN / edge', detected: true, order: 1 },
		{ id: 'varnish', label: 'Varnish', tier: 40, tier_label: 'Reverse proxy', detected: false },
	] );
	api.testLayer.mockResolvedValue( { layer: 'cloudflare', status: 'failed', message: 'Invalid token', at: 1900000000 } );
	render( <Layers /> );
	const buttons = await screen.findAllByRole( 'button', { name: /test connection/i } );
	expect( buttons ).toHaveLength( 1 );
	await userEvent.click( buttons[ 0 ] );
	expect( api.testLayer ).toHaveBeenCalledWith( 'cloudflare' );
	expect( await screen.findByText( /invalid token/i ) ).toBeInTheDocument();
} );

test( 'Settings shows the webhook URL, and the key with a curl example after rotating', async () => {
	api.getSettings.mockResolvedValue( {
		mode: 'notify', schedule: 'daily', skip_if_unchanged: true, warm_enabled: true,
		cloudflare_zone: '', varnish_enabled: false, cloudflare_token_set: false,
		webhook_key_set: true, webhook_url: 'https://a.test/wp-json/purgekit/v1/webhook/flush',
	} );
	api.rotateWebhookKey.mockResolvedValue( { key: 'KEY123', url: 'https://a.test/wp-json/purgekit/v1/webhook/flush' } );
	render( <Settings /> );
	await section( 'connections' );
	expect( await screen.findByText( 'https://a.test/wp-json/purgekit/v1/webhook/flush' ) ).toBeInTheDocument();
	expect( screen.queryByText( /KEY123/ ) ).not.toBeInTheDocument();
	await userEvent.click( screen.getByRole( 'button', { name: /rotate deploy webhook key/i } ) );
	expect( await screen.findByText( 'KEY123' ) ).toBeInTheDocument();
	expect( screen.getByText( /curl -X POST/ ) ).toBeInTheDocument();
} );

test( 'Settings can look up the Cloudflare zone and fills it in without saving', async () => {
	api.getSettings.mockResolvedValue( {
		mode: 'notify', schedule: 'daily', skip_if_unchanged: true, warm_enabled: true,
		cloudflare_zone: '', varnish_enabled: false, cloudflare_token_set: true, webhook_key_set: false,
	} );
	api.findCloudflareZone.mockResolvedValue( { zone: 'zone999', message: '' } );
	render( <Settings /> );
	await section( 'connections' );
	await userEvent.click( await screen.findByRole( 'button', { name: /find zone id/i } ) );
	expect( await screen.findByDisplayValue( 'zone999' ) ).toBeInTheDocument();
	expect( api.saveSettings ).not.toHaveBeenCalled();
} );

test( 'Inspector reports the stale layer and offers a per-layer purge', async () => {
	api.inspectUrl.mockResolvedValue( {
		verdict: 'stale',
		url: 'https://a.test/x',
		message: 'Cloudflare is serving an out-of-date copy. Purge it.',
		layer: 'cloudflare',
		served_by: [ { layer: 'cloudflare', label: 'Cloudflare', evidence: 'Cloudflare edge cache (cf-cache-status: HIT)', tier: 50 } ],
		visitor: { status: 200, headers: { 'cf-cache-status': 'HIT' } },
		fresh: { status: 200, headers: {} },
	} );
	api.purgeLayerUrl.mockResolvedValue( { layer: 'cloudflare', status: 'ok', message: '' } );
	render( <Inspector /> );
	const inspect = screen.getByRole( 'button', { name: /^inspect$/i } );
	expect( inspect ).toBeDisabled();
	await userEvent.type( screen.getByLabelText( /page url/i ), 'https://a.test/x' );
	await userEvent.click( inspect );
	expect( ( await screen.findAllByText( /out-of-date copy/i ) ).length ).toBeGreaterThan( 0 );
	await userEvent.click( screen.getByRole( 'button', { name: /purge this layer/i } ) );
	expect( api.purgeLayerUrl ).toHaveBeenCalledWith( 'cloudflare', 'https://a.test/x' );
	expect( await screen.findByText( /purged/i ) ).toBeInTheDocument();
} );

test( 'Inspector shows an API error', async () => {
	api.inspectUrl.mockRejectedValue( new Error( 'Enter a URL on this site.' ) );
	render( <Inspector /> );
	await userEvent.type( screen.getByLabelText( /page url/i ), 'https://evil.test/' );
	await userEvent.click( screen.getByRole( 'button', { name: /^inspect$/i } ) );
	expect( ( await screen.findAllByText( /enter a url on this site/i ) ).length ).toBeGreaterThan( 0 );
} );

test( 'Settings only sends the keys that changed, so inherited network defaults stay inherited', async () => {
	api.getSettings.mockResolvedValue( {
		mode: 'auto', schedule: 'daily', skip_if_unchanged: true, warm_enabled: true,
		cloudflare_zone: '', varnish_enabled: false, cloudflare_token_set: false, webhook_key_set: false,
	} );
	api.saveSettings.mockResolvedValue( {} );
	render( <Settings /> );
	await section( 'connections' );
	await userEvent.type( await screen.findByLabelText( /cloudflare zone id/i ), 'zone1' );
	await userEvent.click( screen.getByRole( 'button', { name: /^save$/i } ) );
	await waitFor( () => expect( api.saveSettings ).toHaveBeenCalled() );
	expect( api.saveSettings.mock.calls[ 0 ][ 0 ] ).toEqual( { cloudflare_zone: 'zone1' } );
} );

test( 'Settings: Slack webhook is never rendered, only sent when typed, and the test button reports per channel', async () => {
	api.getSettings.mockResolvedValue( {
		mode: 'notify', schedule: 'daily', skip_if_unchanged: true, warm_enabled: true,
		cloudflare_zone: '', varnish_enabled: false, cloudflare_token_set: false, webhook_key_set: false,
		alert_email: '', alert_on: 'problems', slack_webhook_set: true,
	} );
	api.saveSettings.mockResolvedValue( {} );
	api.testAlerts.mockResolvedValue( { channels: [ 'slack' ], results: { slack: 'ok', email: 'The mail was not accepted for delivery.' } } );
	render( <Settings /> );
	await section( 'alerts' );
	expect( await screen.findByText( /webhook set/i ) ).toBeInTheDocument();
	expect( screen.getByLabelText( /slack incoming webhook url/i ) ).toHaveValue( '' );
	await userEvent.click( screen.getByRole( 'button', { name: /send test alert/i } ) );
	expect( await screen.findByText( /slack: ok/i ) ).toBeInTheDocument();
	await userEvent.click( screen.getByRole( 'button', { name: /^save$/i } ) );
	await waitFor( () => expect( api.saveSettings ).toHaveBeenCalled() );
	expect( api.saveSettings.mock.calls[ 0 ][ 0 ] ).not.toHaveProperty( 'slack_webhook_url' );
	await userEvent.type( screen.getByLabelText( /slack incoming webhook url/i ), 'https://hooks.slack.com/services/T/B/X' );
	await userEvent.click( screen.getByRole( 'button', { name: /^save$/i } ) );
	await waitFor( () => expect( api.saveSettings ).toHaveBeenCalledTimes( 2 ) );
	expect( api.saveSettings.mock.calls[ 1 ][ 0 ].slack_webhook_url ).toBe( 'https://hooks.slack.com/services/T/B/X' );
} );

test( 'History: status filter reloads and the CSV link carries the filter', async () => {
	window.purgekitData = { csvUrl: 'https://a.test/wp-admin/admin-post.php?action=purgekit_history_csv&_wpnonce=abc' };
	api.getHistory.mockResolvedValue( { total: 0, items: [] } );
	render( <History /> );
	const link = await screen.findByRole( 'link', { name: /export csv/i } );
	expect( link ).toHaveAttribute( 'href', expect.stringContaining( '_wpnonce=abc' ) );
	await userEvent.selectOptions( screen.getByLabelText( /show/i ), 'failed' );
	await waitFor( () => expect( api.getHistory ).toHaveBeenLastCalledWith( 1, 'failed', '' ) );
	expect( screen.getByRole( 'link', { name: /export csv/i } ) ).toHaveAttribute( 'href', expect.stringContaining( '&status=failed' ) );
	delete window.purgekitData;
} );

test( 'Settings: provider secrets are never shown, only changed fields are sent', async () => {
	api.getSettings.mockResolvedValue( {
		mode: 'notify', schedule: 'daily', skip_if_unchanged: true, warm_enabled: true,
		cloudflare_zone: '', varnish_enabled: false, cloudflare_token_set: false, webhook_key_set: false,
		alert_email: '', alert_on: 'problems',
		providers: [
			{ id: 'bunny', label: 'Bunny CDN', detected: false, fields: [
				{ key: 'bunny_pullzone_id', kind: 'setting', label: 'Bunny pull zone ID', value: '42' },
				{ key: 'BUNNY_ACCESS_KEY', kind: 'secret', label: 'Bunny account API key', set: true },
			] },
		],
	} );
	api.saveSettings.mockResolvedValue( {} );
	render( <Settings /> );
	await section( 'connections' );
	await userEvent.click( await screen.findByText( 'Bunny CDN' ) );
	expect( await screen.findByLabelText( /bunny pull zone id/i ) ).toHaveValue( '42' );
	expect( screen.getByLabelText( /bunny account api key/i ) ).toHaveValue( '' );
	await userEvent.click( screen.getByRole( 'button', { name: /^save$/i } ) );
	await waitFor( () => expect( api.saveSettings ).toHaveBeenCalled() );
	expect( api.saveSettings.mock.calls[ 0 ][ 0 ] ).not.toHaveProperty( 'providers' );
	await userEvent.type( screen.getByLabelText( /bunny account api key/i ), 'K1' );
	await userEvent.click( screen.getByRole( 'button', { name: /^save$/i } ) );
	await waitFor( () => expect( api.saveSettings ).toHaveBeenCalledTimes( 2 ) );
	expect( api.saveSettings.mock.calls[ 1 ][ 0 ].providers ).toEqual( { BUNNY_ACCESS_KEY: 'K1' } );
} );

test( 'Rules lists saved rules and saves an added one', async () => {
	api.getScheduled.mockResolvedValue( [] );
	api.getRules.mockResolvedValue( {
		rules: [ { id: 'abcd1234', name: 'Shop', enabled: true, on: [ 'stock' ], post_types: [], action: 'home', layers: [] } ],
		triggers: { stock: 'WooCommerce stock changes', post: 'A post changes' },
		actions: [ 'default', 'all', 'home', 'skip' ],
		max: 50,
	} );
	api.getLayers.mockResolvedValue( [ { id: 'cloudflare', label: 'Cloudflare', tier: 50, detected: true } ] );
	api.saveRules.mockImplementation( async ( rules ) => ( { rules, triggers: {}, actions: [], max: 50 } ) );
	render( <Rules /> );
	expect( await screen.findByText( 'Shop' ) ).toBeInTheDocument();
	await userEvent.click( screen.getByRole( 'button', { name: /add rule/i } ) );
	await userEvent.click( screen.getByRole( 'button', { name: /save rules/i } ) );
	await waitFor( () => expect( api.saveRules ).toHaveBeenCalledTimes( 1 ) );
	expect( api.saveRules.mock.calls[ 0 ][ 0 ] ).toHaveLength( 2 );
	expect( ( await screen.findAllByText( /rules saved/i ) ).length ).toBeGreaterThan( 0 );
} );

const PREVIEW = {
	pending: 3,
	empty: false,
	all: false,
	urls: [ 'https://a.test/x/' ],
	urls_total: 1,
	routed: true,
	jobs: [
		{ rules: [ 'Posts to the CDN' ], all: false, urls: [ 'https://a.test/x/' ], urls_total: 1, layers: [ { id: 'cloudflare', label: 'Cloudflare' } ] },
		{ rules: [], all: true, urls: [], urls_total: 0, layers: [ { id: 'object-cache', label: 'Object cache' } ] },
	],
	skipped: [ { type: 'comment', rule: 'Quiet comments', urls: [] } ],
};

test( 'Dashboard: Preview shows the plan, rule names, layers and skipped changes without flushing', async () => {
	api.getStatus.mockResolvedValue( STATUS );
	api.getLayers.mockResolvedValue( [] );
	api.previewFlush.mockResolvedValue( PREVIEW );
	render( <Dashboard /> );
	await userEvent.click( await screen.findByRole( 'button', { name: /^preview$/i } ) );
	expect( await screen.findByText( /by rule: Posts to the CDN/ ) ).toBeInTheDocument();
	expect( screen.getAllByText( /Cloudflare/ ).length ).toBeGreaterThan( 0 );
	expect( screen.getByText( 'https://a.test/x/' ) ).toBeInTheDocument();
	expect( screen.getByText( /by default \(no rule\)/ ) ).toBeInTheDocument();
	expect( screen.getByText( /comment \(rule: Quiet comments\)/ ) ).toBeInTheDocument();
	expect( api.flush ).not.toHaveBeenCalled();
} );

test( 'Preview says so when nothing would be purged, and shows errors', async () => {
	api.getStatus.mockResolvedValue( STATUS );
	api.getLayers.mockResolvedValue( [] );
	api.previewFlush.mockResolvedValueOnce( { ...PREVIEW, pending: 0, empty: true, jobs: [], skipped: [] } );
	render( <Dashboard /> );
	await userEvent.click( await screen.findByRole( 'button', { name: /^preview$/i } ) );
	expect( await screen.findByText( /nothing would be purged/i ) ).toBeInTheDocument();
	api.previewFlush.mockRejectedValueOnce( new Error( 'Sorry, you are not allowed' ) );
	await userEvent.click( screen.getByRole( 'button', { name: /^preview$/i } ) );
	expect( ( await screen.findAllByText( /not allowed/i ) ).length ).toBeGreaterThan( 0 );
} );

test( 'Rules tab has a Preview button too', async () => {
	api.getScheduled.mockResolvedValue( [] );
	api.getRules.mockResolvedValue( { rules: [], triggers: {}, actions: [], max: 50 } );
	api.getLayers.mockResolvedValue( [] );
	api.previewFlush.mockResolvedValue( PREVIEW );
	render( <Rules /> );
	await userEvent.click( await screen.findByRole( 'button', { name: /^preview$/i } ) );
	expect( await screen.findByText( /by rule: Posts to the CDN/ ) ).toBeInTheDocument();
} );

test( 'History shows the verification result per flush', async () => {
	api.getHistory.mockResolvedValue( {
		total: 3,
		items: [
			{ id: 3, created_at: 'a', source: 'manual', status: 'ok', results: [], urls: [], all: true, duration_ms: 1, verification: { status: 'stale', message: 'Cloudflare still serves a stale copy of https://a.test/.' } },
			{ id: 2, created_at: 'b', source: 'manual', status: 'ok', results: [], urls: [], all: true, duration_ms: 1, verification: { status: 'verified', message: 'Verified 1 of 1 pages.' } },
			{ id: 1, created_at: 'c', source: 'manual', status: 'ok', results: [], urls: [], all: true, duration_ms: 1, verification: null },
		],
	} );
	render( <History /> );
	expect( await screen.findByText( 'Stale copy' ) ).toBeInTheDocument();
	expect( screen.getByText( /Cloudflare still serves a stale copy/ ) ).toBeInTheDocument();
	expect( screen.getByText( 'Verified' ) ).toBeInTheDocument();
} );

test( 'Settings: verification toggle and sitemap limit are sent when changed', async () => {
	api.getSettings.mockResolvedValue( {
		mode: 'notify', schedule: 'daily', skip_if_unchanged: true, warm_enabled: true, warm_sitemap_limit: 20, verify_after_flush: false,
		cloudflare_zone: '', varnish_enabled: false, cloudflare_token_set: false, webhook_key_set: false,
	} );
	api.saveSettings.mockResolvedValue( {} );
	render( <Settings /> );
	await userEvent.click( await screen.findByLabelText( /check the home page and purged pages/i ) );
	const limit = screen.getByLabelText( /warm this many sitemap pages/i );
	expect( limit ).toHaveValue( 20 );
	await userEvent.clear( limit );
	await userEvent.type( limit, '35' );
	await userEvent.click( screen.getByRole( 'button', { name: /^save$/i } ) );
	await waitFor( () => expect( api.saveSettings ).toHaveBeenCalled() );
	expect( api.saveSettings.mock.calls[ 0 ][ 0 ] ).toEqual( { warm_sitemap_limit: 35, verify_after_flush: true } );
} );

test( 'Settings: reset buttons appear only on multisite for overridden keys and send the key', async () => {
	const base = {
		mode: 'scheduled', schedule: 'daily', skip_if_unchanged: true, warm_enabled: true,
		cloudflare_zone: '', varnish_enabled: false, cloudflare_token_set: false, webhook_key_set: false,
	};
	api.getSettings.mockResolvedValueOnce( { ...base, multisite: true, overridden: [ 'mode', 'schedule' ] } );
	api.getSettings.mockResolvedValue( { ...base, multisite: true, overridden: [ 'schedule' ] } );
	api.saveSettings.mockResolvedValue( {} );
	render( <Settings /> );
	const buttons = await screen.findAllByRole( 'button', { name: /reset to network default/i } );
	expect( buttons ).toHaveLength( 2 );
	await userEvent.click( buttons[ 0 ] );
	await waitFor( () => expect( api.saveSettings ).toHaveBeenCalledWith( { reset: [ 'mode' ] } ) );
	await waitFor( () => expect( screen.getAllByRole( 'button', { name: /reset to network default/i } ) ).toHaveLength( 1 ) );
} );

test( 'Settings: no reset buttons on a single site', async () => {
	api.getSettings.mockResolvedValue( {
		mode: 'auto', schedule: 'daily', skip_if_unchanged: true, warm_enabled: true,
		cloudflare_zone: '', varnish_enabled: false, cloudflare_token_set: false, webhook_key_set: false,
		multisite: false, overridden: [],
	} );
	render( <Settings /> );
	await screen.findByRole( 'radio', { name: /flush automatically/i } );
	expect( screen.queryByRole( 'button', { name: /reset to network default/i } ) ).not.toBeInTheDocument();
} );

test( 'Layer map: groups run from the visitor inwards, show the last purge and check, and purge one layer', async () => {
	api.getLayers.mockResolvedValue( [
		{ id: 'object-cache', label: 'Object cache', tier: 10, tier_label: 'Object cache', detected: true, order: 1, last: null, checked: null },
		{
			id: 'cloudflare', label: 'Cloudflare', tier: 50, tier_label: 'CDN / edge', detected: true, order: 2,
			last: { status: 'failed', message: 'Invalid token', ms: 5, at: '2026-11-24 10:00:00', source: 'cron' },
			checked: { status: 'ok', message: 'Zone reachable', ms: 5, at: 1900000000 },
		},
	] );
	api.purgeLayer.mockResolvedValue( { status: 'ok', results: [ { layer: 'cloudflare', status: 'ok', message: '' } ] } );
	render( <Layers /> );
	expect( await screen.findByText( /invalid token/i ) ).toBeInTheDocument();
	expect( screen.getByText( /zone reachable/i ) ).toBeInTheDocument();
	expect( screen.getByText( /no purge recorded yet/i ) ).toBeInTheDocument();
	expect( screen.getByText( /not checked yet/i ) ).toBeInTheDocument();
	const headings = screen.getAllByRole( 'heading', { level: 3 } ).map( ( h ) => h.textContent );
	expect( headings ).toEqual( [ 'CDN / edge', 'Object cache' ] ); // Closest to the visitor first.
	const cf = screen.getByText( 'Cloudflare' ).closest( 'li' );
	expect( cf ).toHaveTextContent( '2' );
	await userEvent.click( within( cf ).getByRole( 'button', { name: /purge this layer/i } ) );
	expect( api.purgeLayer ).toHaveBeenCalledWith( 'cloudflare' );
	await waitFor( () => expect( api.getLayers ).toHaveBeenCalledTimes( 2 ) ); // Reloaded so the last-purge line is fresh.
} );

test( 'Layer map: Check all tests every detected layer, Refresh reloads the detection', async () => {
	api.getLayers.mockResolvedValue( [
		{ id: 'cloudflare', label: 'Cloudflare', tier: 50, tier_label: 'CDN / edge', detected: true, order: 1 },
		{ id: 'fastly', label: 'Fastly', tier: 50, tier_label: 'CDN / edge', detected: true, order: 2 },
		{ id: 'varnish', label: 'Varnish', tier: 40, tier_label: 'Reverse proxy', detected: false },
	] );
	api.testLayer.mockImplementation( async ( id ) => ( { layer: id, status: id === 'fastly' ? 'failed' : 'ok', message: id === 'fastly' ? 'Bad key' : 'Reachable', at: 1900000000 } ) );
	render( <Layers /> );
	await userEvent.click( await screen.findByRole( 'button', { name: /check all connections/i } ) );
	await waitFor( () => expect( api.testLayer ).toHaveBeenCalledTimes( 2 ) );
	expect( api.testLayer ).not.toHaveBeenCalledWith( 'varnish' );
	expect( await screen.findByText( /bad key/i ) ).toBeInTheDocument();
	expect( screen.getByText( /reachable/i ) ).toBeInTheDocument();

	await userEvent.click( screen.getByRole( 'button', { name: /^refresh$/i } ) );
	await waitFor( () => expect( api.getLayers ).toHaveBeenCalledTimes( 2 ) );
} );

test( 'Layer map: a layer can be switched off and shows as paused when the environment guard applies', async () => {
	api.getLayers.mockResolvedValue( [
		{ id: 'cloudflare', label: 'Cloudflare', tier: 50, tier_label: 'CDN / edge', detected: true, enabled: true, paused: 'Paused: staging', order: 1, last: null },
	] );
	api.setLayerEnabled.mockResolvedValue( [
		{ id: 'cloudflare', label: 'Cloudflare', tier: 50, tier_label: 'CDN / edge', detected: true, enabled: false, paused: null, order: 1, last: null },
	] );
	render( <Layers /> );
	expect( await screen.findByText( /paused \(see settings\)/i ) ).toBeInTheDocument();
	await userEvent.click( screen.getByRole( 'button', { name: /switch off/i } ) );
	expect( api.setLayerEnabled ).toHaveBeenCalledWith( 'cloudflare', false );
	expect( await screen.findByText( /^switched off$/i ) ).toBeInTheDocument();
	expect( screen.getByRole( 'button', { name: /purge this layer/i } ) ).toBeDisabled();
	expect( screen.getByRole( 'button', { name: /switch on/i } ) ).toBeInTheDocument();
} );

test( 'Settings: safety section shows the pause, adopts the new address, and sends only the changed exclusions', async () => {
	const base = {
		mode: 'notify', schedule: 'daily', skip_if_unchanged: true, warm_enabled: true, cloudflare_zone: '', varnish_enabled: false,
		webhook_key_set: true, webhook_url: 'https://a.test/hook', allow_external: false, exclude_paths: '', providers: [],
		guard: { paused: "this site runs in the 'staging' environment", environment: 'staging', recorded_host: 'a.test', host: 'b.test' },
	};
	api.getSettings.mockResolvedValue( base );
	api.saveSettings.mockResolvedValue( {} );
	render( <Settings /> );
	await section( 'protection' );
	expect( await screen.findByText( /purges to cdns and firewalls are paused/i ) ).toBeInTheDocument();
	await userEvent.click( screen.getByRole( 'button', { name: /this is the real site now/i } ) );
	expect( api.saveSettings ).toHaveBeenCalledWith( { adopt_home: true } );

	await userEvent.type( screen.getByLabelText( /never purge these paths/i ), '/cart/*' );
	await userEvent.click( screen.getByRole( 'button', { name: /^save/i } ) );
	const patch = api.saveSettings.mock.calls.at( -1 )[ 0 ];
	expect( patch ).toEqual( { exclude_paths: '/cart/*' } );
} );

test( 'Scheduled purges: lists, adds with a unix time, and cancels', async () => {
	api.getScheduled.mockResolvedValue( [ { id: 'abcd1234', at: 1900000000, urls: [], note: 'Launch' } ] );
	api.addScheduled.mockResolvedValue( [] );
	api.cancelScheduled.mockResolvedValue( [] );
	render( <Scheduled /> );
	expect( await screen.findByText( /launch/i ) ).toBeInTheDocument();
	await userEvent.click( screen.getByRole( 'button', { name: /cancel/i } ) );
	expect( api.cancelScheduled ).toHaveBeenCalledWith( 'abcd1234' );

	await userEvent.type( screen.getByLabelText( /^when$/i ), '2030-01-02T09:00' );
	await userEvent.type( screen.getByLabelText( /addresses on this site/i ), 'https://a.test/sale/' );
	await userEvent.click( screen.getByRole( 'button', { name: /schedule purge/i } ) );
	await waitFor( () => expect( api.addScheduled ).toHaveBeenCalledTimes( 1 ) );
	const [ at, urls ] = api.addScheduled.mock.calls[ 0 ];
	expect( Number.isInteger( at ) && at > 1800000000 ).toBe( true );
	expect( urls ).toEqual( [ 'https://a.test/sale/' ] );
} );

test( 'Settings: the OPcache switch is sent only when changed', async () => {
	api.getSettings.mockResolvedValue( {
		mode: 'notify', schedule: 'daily', skip_if_unchanged: true, warm_enabled: true, cloudflare_zone: '', varnish_enabled: false,
		opcache_enabled: false, webhook_key_set: true, webhook_url: 'https://a.test/hook', providers: [], guard: { paused: null },
	} );
	api.saveSettings.mockResolvedValue( {} );
	render( <Settings /> );
	await section( 'caches' );
	await userEvent.click( await screen.findByLabelText( /include php opcache/i ) );
	await userEvent.click( screen.getByRole( 'button', { name: /^save/i } ) );
	expect( api.saveSettings.mock.calls.at( -1 )[ 0 ] ).toEqual( { opcache_enabled: true } );
} );

test( 'Settings: the APCu, transients and builder-file switches are sent only when changed', async () => {
	api.getSettings.mockResolvedValue( {
		mode: 'notify', schedule: 'daily', skip_if_unchanged: true, warm_enabled: true, cloudflare_zone: '', varnish_enabled: false,
		apcu_enabled: false, transients_enabled: false, builder_assets_enabled: false,
		webhook_key_set: true, webhook_url: 'https://a.test/hook', providers: [], guard: { paused: null },
	} );
	api.saveSettings.mockResolvedValue( {} );
	render( <Settings /> );
	await section( 'caches' );
	await userEvent.click( await screen.findByLabelText( /include apcu/i ) );
	await userEvent.click( screen.getByLabelText( /include database transients/i ) );
	await userEvent.click( screen.getByLabelText( /include page-builder and minifier files/i ) );
	await userEvent.click( screen.getByRole( 'button', { name: /^save/i } ) );
	expect( api.saveSettings.mock.calls.at( -1 )[ 0 ] ).toEqual( { apcu_enabled: true, transients_enabled: true, builder_assets_enabled: true } );
} );

test( 'Settings: settings fixed in wp-config.php are listed and cannot be edited', async () => {
	api.getSettings.mockResolvedValue( {
		mode: 'auto', schedule: 'daily', skip_if_unchanged: true, warm_enabled: true, cloudflare_zone: '', varnish_enabled: false,
		webhook_key_set: true, webhook_url: 'https://a.test/hook', providers: [], guard: { paused: null }, locked: [ 'mode', 'warm_enabled' ],
	} );
	render( <Settings /> );
	expect( await screen.findByText( /set in wp-config\.php and not editable here/i ) ).toBeInTheDocument();
	expect( screen.getByRole( 'radio', { name: /flush automatically/i } ) ).toBeDisabled();
	expect( screen.getByLabelText( /warm the cache after a purge/i ) ).toBeDisabled();
	expect( screen.getByLabelText( /check the home page and purged pages/i ) ).not.toBeDisabled();
} );

test( 'Export and import: imports a file, reports what was applied and refuses invalid JSON', async () => {
	const onImported = jest.fn();
	api.importSettings.mockResolvedValue( { applied: [ 'mode', 'schedule' ], ignored: [ 'allow_external' ], rules: 3 } );
	const { container } = render( <Portability onImported={ onImported } /> );
	const input = container.querySelector( 'input[type="file"]' );

	const good = new File( [ JSON.stringify( { purgekit: 1, settings: { mode: 'auto' } } ) ], 'purgekit-settings.json', { type: 'application/json' } );
	good.text = () => Promise.resolve( JSON.stringify( { purgekit: 1, settings: { mode: 'auto' } } ) );
	await userEvent.upload( input, good );
	expect( ( await screen.findAllByText( /2 settings applied\. 3 rules imported\. Not applied: allow_external\./i ) ).length ).toBeGreaterThan( 0 );
	expect( api.importSettings ).toHaveBeenCalledWith( { purgekit: 1, settings: { mode: 'auto' } } );
	expect( onImported ).toHaveBeenCalled();

	const bad = new File( [ 'not json' ], 'x.json', { type: 'application/json' } );
	bad.text = () => Promise.resolve( 'not json' );
	await userEvent.upload( input, bad );
	expect( ( await screen.findAllByText( /not valid json/i ) ).length ).toBeGreaterThan( 0 );
	expect( api.importSettings ).toHaveBeenCalledTimes( 1 );
} );

test( 'Export and import: the download asks the server for the export', async () => {
	api.getSettingsExport.mockResolvedValue( { purgekit: 1, settings: {}, providers: {}, rules: [] } );
	global.URL.createObjectURL = jest.fn( () => 'blob:x' );
	global.URL.revokeObjectURL = jest.fn();
	const click = jest.spyOn( HTMLAnchorElement.prototype, 'click' ).mockImplementation( () => {} );
	render( <Portability /> );
	await userEvent.click( screen.getByRole( 'button', { name: /download settings/i } ) );
	await waitFor( () => expect( api.getSettingsExport ).toHaveBeenCalledTimes( 1 ) );
	expect( global.URL.createObjectURL ).toHaveBeenCalled();
	expect( click ).toHaveBeenCalled();
	click.mockRestore();
} );

test( 'Editor panel: asks nothing until the button is pressed, then shows the cache layers with a purge button each', async () => {
	api.inspectUrl.mockResolvedValue( {
		verdict: 'stale', url: 'https://a.test/hello/', message: 'Cloudflare is serving an out-of-date copy. Purge it.', layer: 'cloudflare',
		served_by: [ { layer: 'cloudflare', label: 'Cloudflare', evidence: 'Cloudflare (cf-cache-status: HIT)', tier: 50 } ],
		visitor: { status: 200, headers: {} }, fresh: { status: 200, headers: {} },
	} );
	api.purgeLayerUrl.mockResolvedValue( { layer: 'cloudflare', status: 'ok', message: '' } );
	render( <CachePanel url="https://a.test/hello/" published /> );
	expect( api.inspectUrl ).not.toHaveBeenCalled();

	await userEvent.click( screen.getByRole( 'button', { name: /check caches/i } ) );
	expect( api.inspectUrl ).toHaveBeenCalledWith( 'https://a.test/hello/' );
	expect( ( await screen.findAllByText( /out-of-date copy/i ) ).length ).toBeGreaterThan( 0 );
	expect( screen.getByText( /cf-cache-status: HIT/ ) ).toBeInTheDocument();

	await userEvent.click( screen.getByRole( 'button', { name: /^purge$/i } ) );
	expect( api.purgeLayerUrl ).toHaveBeenCalledWith( 'cloudflare', 'https://a.test/hello/' );
	expect( ( await screen.findAllByText( /purged\. check again/i ) ).length ).toBeGreaterThan( 0 );
	expect( screen.getByRole( 'button', { name: /check again/i } ) ).toBeInTheDocument();
} );

test( 'Editor panel: purges the page on every layer, and an unpublished page is not checked', async () => {
	api.flush.mockResolvedValue( { status: 'ok', results: [] } );
	const { unmount } = render( <CachePanel url="https://a.test/hello/" published /> );
	await userEvent.click( screen.getByRole( 'button', { name: /purge this page/i } ) );
	expect( api.flush ).toHaveBeenCalledWith( [ 'https://a.test/hello/' ] );
	unmount();

	render( <CachePanel url="https://a.test/?p=1" published={ false } /> );
	expect( screen.getByText( /publish this page to check/i ) ).toBeInTheDocument();
	expect( screen.queryByRole( 'button' ) ).not.toBeInTheDocument();
} );

test( 'Editor panel: shows an API error', async () => {
	api.inspectUrl.mockRejectedValue( { message: 'Only pages on this site can be checked.' } );
	render( <CachePanel url="https://a.test/hello/" published /> );
	await userEvent.click( screen.getByRole( 'button', { name: /check caches/i } ) );
	expect( ( await screen.findAllByText( /only pages on this site/i ) ).length ).toBeGreaterThan( 0 );
} );

test( 'Cloudflare tools: nothing is requested until a button is pressed; shows development mode and APO', async () => {
	api.getCloudflareStatus.mockResolvedValue( {
		development_mode: { ok: true, on: true, seconds_left: 5400, message: '' },
		apo: { ok: true, enabled: true, wp_plugin: false, hostnames: [ 'a.test' ], message: '' },
	} );
	api.setCloudflareDevMode.mockResolvedValue( { ok: true, on: false, seconds_left: 0, message: '' } );
	render( <CloudflareTools /> );
	expect( api.getCloudflareStatus ).not.toHaveBeenCalled();

	await userEvent.click( screen.getByRole( 'button', { name: /check cloudflare status/i } ) );
	expect( await screen.findByText( /on, 1h 30m left/i ) ).toBeInTheDocument();
	expect( screen.getByText( /plugin for wordpress is not installed/i ) ).toBeInTheDocument();

	await userEvent.click( screen.getByRole( 'button', { name: /turn off/i } ) );
	expect( api.setCloudflareDevMode ).toHaveBeenCalledWith( false );
	expect( await screen.findByRole( 'button', { name: /turn on for 3 hours/i } ) ).toBeInTheDocument();
} );

test( 'Cloudflare tools: purges by prefix and tag, one entry per line, and shows a failure', async () => {
	api.cloudflarePurge.mockResolvedValueOnce( { status: 'ok', results: [ { layer: 'cloudflare', status: 'ok', message: 'Purged 2 prefixes.' } ] } );
	api.cloudflarePurge.mockResolvedValueOnce( { status: 'failed', results: [ { layer: 'cloudflare', status: 'failed', message: 'Rate limited' } ] } );
	render( <CloudflareTools /> );
	const button = screen.getByRole( 'button', { name: /^purge$/i } );
	expect( button ).toBeDisabled();

	await userEvent.type( screen.getByLabelText( /url prefixes/i ), 'example.com/blog/{enter}example.com/shop/' );
	await userEvent.type( screen.getByLabelText( /cache tags/i ), 'post-1' );
	await userEvent.click( button );
	expect( api.cloudflarePurge ).toHaveBeenCalledWith( [ 'example.com/blog/', 'example.com/shop/' ], [ 'post-1' ] );
	expect( ( await screen.findAllByText( /^purged\.$/i ) ).length ).toBeGreaterThan( 0 );

	await userEvent.click( screen.getByRole( 'button', { name: /^purge$/i } ) );
	expect( ( await screen.findAllByText( /rate limited/i ) ).length ).toBeGreaterThan( 0 );
} );

test( 'Cloudflare tools: an unavailable setting shows the reason', async () => {
	api.getCloudflareStatus.mockResolvedValue( {
		development_mode: { ok: false, on: false, seconds_left: 0, message: 'Authentication error (needs Zone Settings)' },
		apo: { ok: false, enabled: false, wp_plugin: false, hostnames: [], message: 'Authentication error (needs Zone Settings)' },
	} );
	render( <CloudflareTools /> );
	await userEvent.click( screen.getByRole( 'button', { name: /check cloudflare status/i } ) );
	expect( ( await screen.findAllByText( /needs zone settings/i ) ).length ).toBe( 2 );
	expect( screen.queryByRole( 'button', { name: /turn on for 3 hours/i } ) ).not.toBeInTheDocument();
} );

test( 'Inspector: "Why isn\u2019t it cached?" lists the blockers first, then the rest, and never needs the other button', async () => {
	api.checkCacheability.mockResolvedValue( {
		verdict: 'blocked', url: 'https://a.test/', message: 'No cache is likely to store this page. See the reasons below.',
		findings: [
			{ severity: 'info', code: 'cache-control', message: 'There is no Cache-Control header.' },
			{ severity: 'blocker', code: 'cookie', message: 'Cookie PHPSESSID: a PHP session was started.' },
			{ severity: 'warning', code: 'vary', message: 'Vary: Cookie makes a separate copy.' },
		],
		evidence: [], cookies: [ 'PHPSESSID' ],
		first: { status: 200, headers: { vary: 'Cookie' } }, second: { status: 200, headers: { vary: 'Cookie' } },
	} );
	render( <Inspector /> );
	const button = screen.getByRole( 'button', { name: /why isn.t it cached/i } );
	expect( button ).toBeDisabled();
	await userEvent.type( screen.getByLabelText( /page url/i ), 'https://a.test/' );
	await userEvent.click( button );
	expect( api.checkCacheability ).toHaveBeenCalledWith( 'https://a.test/' );
	expect( api.inspectUrl ).not.toHaveBeenCalled();

	expect( await screen.findByText( /php session was started/i ) ).toBeInTheDocument();
	const items = screen.getAllByRole( 'listitem' ).map( ( li ) => li.textContent );
	expect( items[ 0 ] ).toMatch( /stops caching.*php session/i );
	expect( items[ 1 ] ).toMatch( /may hurt caching.*vary: cookie/i );
	expect( items[ 2 ] ).toMatch( /note.*no cache-control/i );
	expect( screen.getByText( 'First visit', { exact: false } ) ).toBeInTheDocument();
} );

test( 'Inspector: the cacheability check shows an API error', async () => {
	api.checkCacheability.mockRejectedValue( { message: 'Enter a URL on this site.' } );
	render( <Inspector /> );
	await userEvent.type( screen.getByLabelText( /page url/i ), 'https://elsewhere.test/' );
	await userEvent.click( screen.getByRole( 'button', { name: /why isn.t it cached/i } ) );
	expect( ( await screen.findAllByText( /enter a url on this site/i ) ).length ).toBeGreaterThan( 0 );
} );

test( 'Health lists the checks worst first and asks Cloudflare and Slack only when told to', async () => {
	const local = { networked: false, worst: 'recommended', checks: [
		{ id: 'alerts', status: 'recommended', label: 'Nobody is told when a purge fails', description: 'Add an alert email.', tab: 'settings:alerts' },
		{ id: 'webhook_key', status: 'critical', label: 'The deploy webhook key is weak', description: 'It has only 12 characters.', tab: 'settings' },
		{ id: 'cron', status: 'good', label: 'Cron fine', description: 'ok' },
	] };
	api.getHealth.mockResolvedValue( local );
	api.runHealth.mockResolvedValue( { ...local, networked: true, checks: [ { id: 'cloudflare', status: 'critical', label: 'The Cloudflare token has expired', description: 'Create a new token.', tab: 'settings' } ] } );
	const goTo = jest.fn();
	render( <Health goTo={ goTo } /> );
	const headings = ( await screen.findAllByRole( 'heading', { level: 3 } ) ).map( ( h ) => h.textContent );
	expect( headings ).toEqual( [ 'Needs fixing', 'Should fix', 'Good' ] );
	expect( api.runHealth ).not.toHaveBeenCalled();
	expect( screen.getByText( /cloudflare and slack have not been asked yet/i ) ).toBeInTheDocument();
	await userEvent.click( screen.getAllByRole( 'button', { name: /open settings/i } )[ 1 ] );
	expect( goTo ).toHaveBeenCalledWith( 'settings:alerts' );
	await userEvent.click( screen.getByRole( 'button', { name: /run all checks/i } ) );
	expect( await screen.findByText( /cloudflare token has expired/i ) ).toBeInTheDocument();
	expect( api.runHealth ).toHaveBeenCalledTimes( 1 );
} );

test( 'Wizard: shows what was found, recommends automatic flushing, and saves the choice', async () => {
	api.getLayers.mockResolvedValue( [
		{ id: 'wp-rocket', label: 'WP Rocket', tier: 20, tier_label: 'Cache plugin', detected: true, order: 1 },
		{ id: 'cloudflare', label: 'Cloudflare', tier: 50, tier_label: 'CDN / edge', detected: false },
	] );
	api.testLayer.mockResolvedValue( { layer: 'wp-rocket', status: 'ok', message: 'Reachable' } );
	api.saveSettings.mockResolvedValue( {} );
	const onDone = jest.fn();
	render( <Wizard onDone={ onDone } /> );
	expect( await screen.findByText( 'WP Rocket' ) ).toBeInTheDocument();
	expect( screen.queryByText( 'Cloudflare' ) ).not.toBeInTheDocument();
	await userEvent.click( screen.getByRole( 'button', { name: /^next$/i } ) );
	expect( screen.getByRole( 'radio', { name: /flush automatically/i } ) ).toBeChecked();
	expect( screen.getByText( 'Recommended' ) ).toBeInTheDocument();
	await userEvent.click( screen.getByRole( 'radio', { name: /notify me/i } ) );
	await userEvent.click( screen.getByRole( 'button', { name: /^next$/i } ) );
	await userEvent.click( screen.getByRole( 'button', { name: /check connections/i } ) );
	expect( await screen.findByText( 'Reachable' ) ).toBeInTheDocument();
	await userEvent.click( screen.getByRole( 'button', { name: /^finish/i } ) );
	await waitFor( () => expect( api.saveSettings ).toHaveBeenCalledWith( { mode: 'notify', onboarded: true } ) );
	expect( onDone ).toHaveBeenCalledWith( 'notify' );
} );

test( 'Wizard: skipping only marks the setup as done and leaves the mode alone', async () => {
	api.getLayers.mockResolvedValue( [] );
	api.saveSettings.mockResolvedValue( {} );
	const onDone = jest.fn();
	render( <Wizard onDone={ onDone } /> );
	expect( await screen.findByText( /no cache layer was detected/i ) ).toBeInTheDocument();
	await userEvent.click( screen.getByRole( 'button', { name: /skip setup/i } ) );
	await waitFor( () => expect( api.saveSettings ).toHaveBeenCalledWith( { onboarded: true } ) );
} );

test( 'History says who or what started a flush', async () => {
	api.getHistory.mockResolvedValue( {
		total: 1,
		items: [ { id: 9, created_at: '2026-11-25 08:00:00', source: 'auto', status: 'ok', results: [], urls: [], all: false, urls_total: 4, duration_ms: 20, trigger: { user: { id: 2, name: 'anna' }, rules: [ 'CDN later' ], changes: [ 'post' ] } } ],
	} );
	render( <History /> );
	expect( await screen.findByText( 'Automatic flush' ) ).toBeInTheDocument();
	expect( screen.getByText( 'by anna · rule: CDN later · after: post' ) ).toBeInTheDocument();
	expect( screen.getByText( '4 URLs' ) ).toBeInTheDocument();
} );

test( 'Rules: the delay and the fallback condition are saved with the rule', async () => {
	api.getScheduled.mockResolvedValue( [] );
	api.getRules.mockResolvedValue( {
		rules: [ { id: 'abcd1234', name: 'CDN later', enabled: true, on: [ 'post' ], post_types: [], action: 'default', layers: [ 'cloudflare' ], delay: 0, when: 'always' } ],
		triggers: { post: 'A post changes' }, actions: [ 'default', 'all', 'home', 'skip' ], max: 50,
	} );
	api.getLayers.mockResolvedValue( [ { id: 'cloudflare', label: 'Cloudflare', tier: 50, detected: true } ] );
	api.saveRules.mockImplementation( async ( rules ) => ( { rules, triggers: {}, actions: [], max: 50 } ) );
	render( <Rules /> );
	await userEvent.click( await screen.findByText( 'CDN later' ) );
	const wait = screen.getByLabelText( /wait this many seconds/i );
	await userEvent.clear( wait );
	await userEvent.type( wait, '45' );
	await userEvent.selectOptions( screen.getByLabelText( /^run$/i ), 'on_failure' );
	await userEvent.click( screen.getByRole( 'button', { name: /save rules/i } ) );
	await waitFor( () => expect( api.saveRules ).toHaveBeenCalled() );
	expect( api.saveRules.mock.calls[ 0 ][ 0 ][ 0 ] ).toMatchObject( { delay: 45, when: 'on_failure' } );
} );

test( 'Settings: unsaved changes are announced, can be discarded, and the cache tag switches are sent when changed', async () => {
	api.getSettings.mockResolvedValue( {
		mode: 'notify', schedule: 'daily', skip_if_unchanged: true, warm_enabled: true, cloudflare_zone: '', varnish_enabled: false,
		cache_tags: false, soft_purge: false, webhook_key_set: true, webhook_url: 'https://a.test/hook', providers: [], guard: { paused: null },
	} );
	api.saveSettings.mockResolvedValue( {} );
	render( <Settings /> );
	await screen.findByText( /all changes are saved/i );
	await section( 'caches' );
	await userEvent.click( screen.getByLabelText( /^cache tags$/i ) );
	expect( screen.getByText( /you have unsaved changes/i ) ).toBeInTheDocument();
	await userEvent.click( screen.getByRole( 'button', { name: /discard/i } ) );
	expect( screen.getByLabelText( /^cache tags$/i ) ).not.toBeChecked();
	await userEvent.click( screen.getByLabelText( /^cache tags$/i ) );
	await userEvent.click( screen.getByLabelText( /^soft purge$/i ) );
	await userEvent.click( screen.getByRole( 'button', { name: /^save/i } ) );
	await waitFor( () => expect( api.saveSettings ).toHaveBeenCalled() );
	expect( api.saveSettings.mock.calls[ 0 ][ 0 ] ).toEqual( { cache_tags: true, soft_purge: true } );
} );

test( 'Impact shows the numbers, the share of targeted flushes, and reloads for another period', async () => {
	const base = {
		days: 30, flushes: 10, full: 2, targeted: 8, targeted_share: 80, urls: 42, problems: 1, skipped: 0, layer_purges: 30, avg_ms: 120,
		by_source: { auto: 7, manual: 3 }, by_change: { post: 6, term: 2 },
		per_day: [ { date: '2026-11-24', full: 1, targeted: 3, problems: 0 }, { date: '2026-11-25', full: 1, targeted: 5, problems: 1 } ],
	};
	api.getImpact.mockResolvedValue( base );
	render( <Impact /> );
	expect( await screen.findByText( '80%' ) ).toBeInTheDocument();
	expect( screen.getByText( '42' ) ).toBeInTheDocument();
	expect( screen.getByText( /8 of them purged only some pages, 2 purged everything/i ) ).toBeInTheDocument();
	expect( screen.getByText( 'Automatic flush' ) ).toBeInTheDocument();
	expect( api.getImpact ).toHaveBeenCalledWith( 30 );
	api.getImpact.mockResolvedValue( { ...base, days: 7 } );
	await userEvent.selectOptions( screen.getByLabelText( /period/i ), '7' );
	await waitFor( () => expect( api.getImpact ).toHaveBeenLastCalledWith( 7 ) );
} );

test( 'Impact has an empty state and shows an error', async () => {
	api.getImpact.mockResolvedValueOnce( { days: 30, flushes: 0, per_day: [], by_source: {}, by_change: {} } );
	const { unmount } = render( <Impact /> );
	expect( await screen.findByText( /nothing was purged in this time/i ) ).toBeInTheDocument();
	unmount();
	api.getImpact.mockRejectedValueOnce( { message: 'Sorry, you are not allowed' } );
	render( <Impact /> );
	expect( ( await screen.findAllByText( /not allowed/i ) ).length ).toBeGreaterThan( 0 );
} );

test( 'History: a flush can be run again, and only its failed layers can be retried', async () => {
	api.getHistory.mockResolvedValue( {
		total: 3,
		items: [
			{ id: 5, created_at: '2026-11-25 08:00:00', source: 'auto', status: 'partial', all: false, urls: [ 'https://a.test/x/' ], urls_total: 1, duration_ms: 5, results: [ { layer: 'cloudflare', status: 'failed', message: 'Rate limited' } ] },
			{ id: 4, created_at: '2026-11-25 07:00:00', source: 'manual', status: 'ok', all: true, urls: [], urls_total: 0, duration_ms: 5, results: [] },
			{ id: 3, created_at: '2026-11-25 06:00:00', source: 'auto', status: 'ok', all: false, urls: [ 'https://a.test/1/' ], urls_total: 300, duration_ms: 5, results: [] },
		],
	} );
	api.retryFlush.mockResolvedValue( { status: 'ok' } );
	api.replayFlush.mockResolvedValue( { status: 'ok' } );
	render( <History /> );
	await userEvent.click( await screen.findByRole( 'button', { name: /retry failed layers/i } ) );
	expect( api.retryFlush ).toHaveBeenCalledWith( [ 'cloudflare' ], [ 'https://a.test/x/' ] );
	expect( ( await screen.findAllByText( /flush ok/i ) ).length ).toBeGreaterThan( 0 );
	const again = screen.getAllByRole( 'button', { name: /run again/i } );
	expect( again ).toHaveLength( 3 );
	expect( again[ 2 ] ).toBeDisabled(); // The history kept only part of that URL list.
	await userEvent.click( again[ 1 ] );
	expect( api.replayFlush ).toHaveBeenCalledWith( 4 );
} );

test( 'History: a replay that is refused shows the reason, and skipped flushes cannot be repeated', async () => {
	api.getHistory.mockResolvedValue( {
		total: 2,
		items: [
			{ id: 2, created_at: '2026-11-25 08:00:00', source: 'auto', status: 'skipped', all: true, urls: [], urls_total: 0, duration_ms: 0, results: [] },
			{ id: 1, created_at: '2026-11-25 07:00:00', source: 'manual', status: 'ok', all: true, urls: [], urls_total: 0, duration_ms: 5, results: [] },
		],
	} );
	api.replayFlush.mockRejectedValue( { message: 'Another flush is running' } );
	render( <History /> );
	const buttons = await screen.findAllByRole( 'button', { name: /run again/i } );
	expect( buttons ).toHaveLength( 1 );
	await userEvent.click( buttons[ 0 ] );
	expect( ( await screen.findAllByText( /another flush is running/i ) ).length ).toBeGreaterThan( 0 );
} );

test( 'Settings: Discord, Teams and the JSON webhook are sent only when typed, and can be removed', async () => {
	api.getSettings.mockResolvedValue( {
		mode: 'notify', schedule: 'daily', skip_if_unchanged: true, warm_enabled: true, cloudflare_zone: '', varnish_enabled: false,
		alert_email: '', alert_on: 'problems', slack_webhook_set: false, discord_webhook_set: true, teams_webhook_set: false, alert_webhook_set: false,
		webhook_key_set: true, providers: [], guard: { paused: null },
	} );
	api.saveSettings.mockResolvedValue( {} );
	render( <Settings /> );
	await section( 'alerts' );
	expect( await screen.findByLabelText( /discord webhook url/i ) ).toHaveValue( '' );
	expect( screen.getByText( /webhook set\. leave blank to keep it/i ) ).toBeInTheDocument();
	await userEvent.type( screen.getByLabelText( /microsoft teams webhook url/i ), 'https://x.logic.azure.com/workflows/a' );
	await userEvent.type( screen.getByLabelText( /webhook url \(json\)/i ), 'https://hooks.example.com/a' );
	await userEvent.click( screen.getByRole( 'button', { name: /^save/i } ) );
	await waitFor( () => expect( api.saveSettings ).toHaveBeenCalled() );
	expect( api.saveSettings.mock.calls[ 0 ][ 0 ] ).toEqual( { teams_webhook_url: 'https://x.logic.azure.com/workflows/a', alert_webhook_url: 'https://hooks.example.com/a' } );
	await userEvent.click( screen.getByRole( 'button', { name: /remove discord webhook/i } ) );
	expect( api.saveSettings ).toHaveBeenLastCalledWith( { clear_alert_channel: 'discord' } );
} );

test( 'Settings: reloading assets asks first, then bumps the version and says what happened', async () => {
	api.getSettings.mockResolvedValue( {
		mode: 'notify', schedule: 'daily', skip_if_unchanged: true, warm_enabled: true, cloudflare_zone: '', varnish_enabled: false,
		asset_version: 0, providers: [], guard: { paused: null },
	} );
	api.bumpAssets.mockResolvedValue( { status: 'ok', version: 1900000000 } );
	render( <Settings /> );
	await section( 'caches' );
	await userEvent.click( await screen.findByRole( 'button', { name: /reload assets/i } ) );
	expect( api.bumpAssets ).not.toHaveBeenCalled();
	await userEvent.click( screen.getByRole( 'button', { name: /^cancel$/i } ) );
	expect( api.bumpAssets ).not.toHaveBeenCalled();
	await userEvent.click( screen.getByRole( 'button', { name: /reload assets/i } ) );
	await userEvent.click( screen.getByRole( 'button', { name: /reload and purge everything/i } ) );
	expect( api.bumpAssets ).toHaveBeenCalledTimes( 1 );
	expect( ( await screen.findAllByText( /browsers fetch the css and javascript files again/i ) ).length ).toBeGreaterThan( 0 );
} );


test( 'Dashboard names the failing layer, can retry it, and lists a switched-off layer apart', async () => {
	api.getStatus.mockResolvedValue( {
		...STATUS,
		layers_failing: 1,
		failing_layers: [ { id: 'cloudflare', label: 'Cloudflare', message: 'Rate limited' } ],
		off_failing: [ { id: 'apcu', label: 'APCu', message: 'x' } ],
		warning_layers: [ { id: 'opcache', label: 'PHP OPcache', message: 'The cache is full.' } ],
	} );
	api.getLayers.mockResolvedValue( [] );
	api.purgeLayer.mockResolvedValue( { status: 'ok', results: [] } );
	render( <Dashboard /> );
	expect( await screen.findByText( /1 failed their last purge: Cloudflare/ ) ).toBeInTheDocument();
	expect( screen.getByText( /switched off; its last purge failed/i ) ).toBeInTheDocument();
	expect( screen.getByText( /the cache is full/i ) ).toBeInTheDocument();
	await userEvent.click( screen.getByRole( 'button', { name: /^retry$/i } ) );
	expect( api.purgeLayer ).toHaveBeenCalledWith( 'cloudflare' );
} );

test( 'History folds repeated identical failures and filters by layer', async () => {
	const fail = ( id ) => ( { id, status: 'failed', source: 'cron', created_at: '2026-11-25 10:00:00', all: true, urls: [], urls_total: 0, results: [ { layer: 'cloudflare', status: 'failed', message: 'Rate limited', ms: 1 } ] } );
	const rows = [ fail( 5 ), fail( 4 ), fail( 3 ), { ...fail( 2 ), source: 'manual' } ];
	const groups = groupRows( rows );
	expect( groups.map( ( g ) => g.count ) ).toEqual( [ 3, 1 ] );
	api.getLayers.mockResolvedValue( [ { id: 'cloudflare', label: 'Cloudflare', detected: true } ] );
	api.getHistory.mockResolvedValue( { items: rows, total: 4 } );
	render( <History /> );
	expect( await screen.findByText( '×3' ) ).toBeInTheDocument();
	await userEvent.selectOptions( await screen.findByLabelText( /^layer$/i ), 'cloudflare' );
	await waitFor( () => expect( api.getHistory ).toHaveBeenLastCalledWith( 1, '', 'cloudflare' ) );
} );

test( 'Layers: a warning check and an old check are marked', async () => {
	const old = Math.floor( Date.now() / 1000 ) - 20 * 86400;
	api.getLayers.mockResolvedValue( [ { id: 'opcache', label: 'PHP OPcache', tier: 20, tier_label: 'PHP', detected: true, enabled: true, order: 1, last: null, checked: { status: 'ok', warn: true, message: 'The cache is full.', at: old } } ] );
	render( <Layers /> );
	expect( await screen.findByText( 'Warning' ) ).toBeInTheDocument();
	expect( screen.getByText( /old, check again/i ) ).toBeInTheDocument();
} );


test( 'Layers show the purge statistics of each layer, and the live figures are on the Charts page', async () => {
	api.getLayers.mockResolvedValue( [ { id: 'opcache', label: 'PHP OPcache', tier: 20, tier_label: 'PHP', detected: true, enabled: true, order: 1, last: null, checked: null } ] );
	api.getLayerStats.mockResolvedValue( { days: 30, layers: { opcache: { purges: 12, failed: 2, avg_ms: 340, slowest_ms: 900, success_rate: 86, full: 12, urls: 0 } }, metrics: { opcache: [ { label: 'Hit rate', value: '93.3%' } ] } } );
	render( <Layers /> );
	expect( await screen.findByText( '12' ) ).toBeInTheDocument();
	expect( screen.queryByText( '93.3%' ) ).not.toBeInTheDocument();
	expect( screen.getByText( '340 ms' ) ).toBeInTheDocument();
	expect( screen.getByText( /purges, 30 days/i ) ).toBeInTheDocument();
} );

test( 'Charts draw a meter that turns red when the memory is nearly full', async () => {
	api.getLayers.mockResolvedValue( [ { id: 'opcache', label: 'PHP OPcache', tier: 5, tier_label: 'PHP code cache', detected: true, enabled: true, order: 1, last: null, checked: null } ] );
	api.getLayerStats.mockResolvedValue( { days: 30, layers: {}, metrics: { opcache: [ { label: 'Memory', value: '120 MB of 128 MB used (94%)', percent: 94, meter: 'usage' }, { label: 'Hit rate', value: '99.0%', percent: 99, meter: 'quality' } ] } } );
	api.getCompare.mockResolvedValue( { probe: null, probe_series: [] } );
	render( <Charts /> );
	const memory = await screen.findByRole( 'meter', { name: 'Memory' } );
	expect( memory ).toHaveClass( 'is-bad' );
	expect( memory ).toHaveAttribute( 'aria-valuenow', '94' );
	expect( screen.getByRole( 'meter', { name: 'Hit rate' } ) ).toHaveClass( 'is-ok' );
} );

test( 'Impact lists the numbers of every cache layer', async () => {
	api.getImpact.mockResolvedValue( { flushes: 3, full: 1, targeted: 2, targeted_share: 67, urls: 5, problems: 0, skipped: 0, layer_purges: 4, avg_ms: 20, per_day: [ { date: '2026-11-25', full: 1, targeted: 2, problems: 0 } ], by_source: { manual: 3 }, by_change: {} } );
	api.getLayers.mockResolvedValue( [ { id: 'cloudflare', label: 'Cloudflare' } ] );
	api.getLayerStats.mockResolvedValue( { days: 30, layers: { cloudflare: { purges: 9, failed: 1, skipped: 0, full: 3, urls: 40, avg_ms: 120, slowest_ms: 800, success_rate: 90, last_at: null } }, metrics: {} } );
	render( <Impact /> );
	const row = ( await screen.findByRole( 'cell', { name: 'Cloudflare' } ) ).closest( 'tr' );
	expect( within( row ).getByText( '90%' ) ).toBeInTheDocument();
	expect( within( row ).getByText( '800 ms' ) ).toBeInTheDocument();
	expect( within( row ).getByText( '40' ) ).toBeInTheDocument();
	expect( screen.getByRole( 'img', { name: '9 ok, 1 failed' } ) ).toBeInTheDocument();
} );


test( 'Charts draw how a figure moved when there are saved points, and ask for patience with a single point', async () => {
	api.getLayers.mockResolvedValue( [ { id: 'object-cache', label: 'Object cache', tier: 10, tier_label: 'Object cache', detected: true, enabled: true, order: 1, last: null, checked: null } ] );
	api.getLayerStats.mockResolvedValue( {
		days: 30,
		layers: { 'object-cache': { purges: 4, failed: 1, avg_ms: 12, slowest_ms: 30, success_rate: 80 } },
		metrics: { 'object-cache': [ { label: 'Keys', value: '1,200', number: 1200 }, { label: 'Hit rate', value: '90.0%', percent: 90, meter: 'quality' } ] },
		series: { 'object-cache': { Keys: [ [ 1000, 900 ], [ 90000, 1200 ] ], 'Hit rate': [ [ 1000, 90 ] ] } },
	} );
	api.getCompare.mockResolvedValue( { probe: { total: 4, cached: 3, percent: 75, pages: [] }, probe_series: [ [ 1000, 50 ], [ 90000, 75 ] ] } );
	render( <Charts /> );
	expect( await screen.findByRole( 'img', { name: /keys over the last 1 days: from 900 to 1200/i } ) ).toBeInTheDocument();
	expect( screen.getByRole( 'img', { name: /pages answered from a cache over the last 1 days: from 50 to 75/i } ) ).toBeInTheDocument();
	expect( screen.queryByRole( 'img', { name: /hit rate over/i } ) ).not.toBeInTheDocument();
	expect( screen.getByText( /collecting data/i ) ).toBeInTheDocument();
	expect( screen.getByText( '4 purges' ) ).toBeInTheDocument();
	expect( screen.getByText( '1 failed' ) ).toBeInTheDocument();
} );

test( 'Charts say so when there is nothing to chart yet', async () => {
	api.getLayers.mockResolvedValue( [] );
	api.getLayerStats.mockResolvedValue( { days: 30, layers: {}, metrics: {}, series: {} } );
	api.getCompare.mockResolvedValue( { probe: null, probe_series: [] } );
	render( <Charts /> );
	expect( await screen.findByText( /nothing to chart yet/i ) ).toBeInTheDocument();
} );

const COMPARE = {
	days: 30,
	probe_enabled: true,
	probe_series: [ [ 1000, 50 ], [ 90000, 75 ] ],
	probe: {
		at: Math.floor( Date.now() / 1000 ) - 600,
		total: 4,
		cached: 3,
		percent: 75,
		pages: [
			{ url: 'https://a.test/', verdict: 'cached', evidence: [ 'Age: 30' ], reasons: [], message: '' },
			{ url: 'https://a.test/cart/', verdict: 'blocked', evidence: [], reasons: [ 'Cookie woocommerce_items_in_cart: a cart cookie.' ], message: '' },
		],
	},
	layers: [
		{ id: 'object-cache', label: 'Object cache', tier: 10, tier_label: 'Object cache', state: 'active', purges: 9, failed: 1, success_rate: 90, avg_ms: 5, slowest_ms: 9, full: 9, urls: 0, hit_rate: null, memory: null, figures: [ { label: 'Kind', value: 'Per request only (nothing is kept between requests)' } ] },
		{ id: 'opcache', label: 'PHP OPcache', tier: 5, tier_label: 'PHP code cache', state: 'active', purges: 3, failed: 0, success_rate: 100, avg_ms: 40, slowest_ms: 90, full: 3, urls: 0, hit_rate: 99, memory: 94, figures: [] },
		{ id: 'varnish', label: 'Varnish', tier: 40, tier_label: 'Reverse proxy', state: 'not-detected', purges: 0, failed: 0, success_rate: null, avg_ms: 0, slowest_ms: 0, full: 0, urls: 0, hit_rate: null, memory: null, figures: [] },
	],
};

test( 'Compare finds the gaps in the stack', () => {
	const gaps = findGaps( COMPARE.layers ).map( ( g ) => g.text );
	expect( gaps.some( ( t ) => /no cdn or edge cache/i.test( t ) ) ).toBe( true );
	expect( gaps.some( ( t ) => /no page cache was detected/i.test( t ) ) ).toBe( true );
	expect( gaps.some( ( t ) => /only lasts for one page load/i.test( t ) ) ).toBe( true );
	const failing = findGaps( [ { ...COMPARE.layers[ 0 ], tier_label: 'CDN / edge', failed: 5, success_rate: 50, figures: [] } ] ).map( ( g ) => g.text );
	expect( failing.some( ( t ) => /only 50% of its purges worked/.test( t ) ) ).toBe( true );
} );

test( 'Compare shows the layers side by side, the pages with their reasons, and can check again', async () => {
	api.getCompare.mockResolvedValue( COMPARE );
	api.runProbe.mockResolvedValue( { probe: { ...COMPARE.probe, total: 5, cached: 5, percent: 100 }, probe_series: [] } );
	window.purgekitData = { statsCsvUrl: 'http://x/admin-post.php?action=purgekit_stats_csv&_wpnonce=n' };
	render( <Compare /> );
	const row = ( await screen.findByRole( 'cell', { name: /PHP OPcache/ } ) ).closest( 'tr' );
	expect( screen.queryByRole( 'cell', { name: /Varnish/ } ) ).not.toBeInTheDocument(); // Not detected: left out.
	expect( within( row ).getByText( '99%' ) ).toBeInTheDocument();
	expect( within( row ).getByRole( 'meter', { name: /memory/i } ) ).toHaveClass( 'is-bad' );
	expect( screen.getByText( /3 of 4 pages answered by a cache/i ) ).toBeInTheDocument();
	expect( screen.getByText( /woocommerce_items_in_cart/ ) ).toBeInTheDocument();
	expect( screen.getByRole( 'link', { name: /export csv/i } ) ).toHaveAttribute( 'href', expect.stringContaining( '&days=30' ) );
	await userEvent.click( screen.getByRole( 'button', { name: /check now/i } ) );
	expect( await screen.findByText( /5 of 5 pages answered by a cache/i ) ).toBeInTheDocument();
	delete window.purgekitData;
} );

test( 'Compare points at the setting when the hourly check is off', async () => {
	api.getCompare.mockResolvedValue( { ...COMPARE, probe: null, probe_enabled: false } );
	const goTo = jest.fn();
	render( <Compare goTo={ goTo } /> );
	await userEvent.click( await screen.findByRole( 'button', { name: /switch it on/i } ) );
	expect( goTo ).toHaveBeenCalledWith( 'settings:alerts' );
	expect( screen.getByText( /nothing was checked yet/i ) ).toBeInTheDocument();
} );


test( 'Compare lists only layers that run and have something to show, and totals them', () => {
	const rows = [
		...COMPARE.layers,
		{ id: 'apcu', label: 'APCu', tier: 6, tier_label: 'PHP code cache', state: 'off', purges: 4, failed: 1, success_rate: 80, avg_ms: 10, slowest_ms: 20, full: 4, urls: 0, hit_rate: null, memory: null, figures: [] },
		{ id: 'transients', label: 'Transients', tier: 9, tier_label: 'Object cache', state: 'active', purges: 0, failed: 0, success_rate: null, avg_ms: 0, slowest_ms: 0, full: 0, urls: 0, hit_rate: null, memory: null, figures: [] },
	];
	expect( rows.filter( inUse ).map( ( r ) => r.id ) ).toEqual( [ 'object-cache', 'opcache' ] );
	const t = totals( rows.filter( inUse ) );
	expect( t ).toMatchObject( { purges: 12, failed: 1, success: 92 } );
	expect( t.avg_ms ).toBe( 13 ); // (5 ms x 10 + 40 ms x 3) / 13 purges
	expect( totals( [] ).success ).toBeNull();
} );

test( 'Compare shows the tiles at the top and a message when there is nothing to list', async () => {
	api.getCompare.mockResolvedValue( { ...COMPARE, layers: [ COMPARE.layers[ 2 ] ] } );
	render( <Compare /> );
	expect( await screen.findByText( /no layer has any purges or figures/i ) ).toBeInTheDocument();
	expect( screen.getByText( 'Layers in use' ) ).toBeInTheDocument();
	expect( screen.getByText( /3 of 4 pages checked/ ) ).toBeInTheDocument();
} );

test( 'Compare explains a blocked server check and can check with the visitor’s browser instead', async () => {
	const blocked = { total: 0, cached: 0, percent: 0, blocked: 1, source: 'server', at: 1000, pages: [ { url: 'https://a.test/', verdict: 'unreachable', evidence: [], reasons: [], message: 'The page answered HTTP 403' } ] };
	api.getCompare.mockResolvedValue( { ...COMPARE, probe: blocked, probe_urls: [ 'https://a.test/' ] } );
	api.sendBrowserProbe.mockResolvedValue( { probe: { total: 1, cached: 1, percent: 100, blocked: 0, source: 'browser', at: 2000, pages: [ { url: 'https://a.test/', verdict: 'cached', evidence: [ 'Age: 9' ], reasons: [], message: '' } ] }, probe_series: [] } );
	global.fetch = jest.fn().mockResolvedValue( { status: 200, headers: new Headers( { age: '9' } ), text: () => Promise.resolve( '<html></html>' ) } );
	render( <Compare /> );
	expect( await screen.findByText( /firewall or bot protection/ ) ).toBeInTheDocument();
	expect( screen.getByText( 'Blocked, could not check' ) ).toBeInTheDocument();
	await userEvent.click( screen.getByRole( 'button', { name: 'Check with this browser' } ) );
	await waitFor( () => expect( api.sendBrowserProbe ).toHaveBeenCalled() );
	const sent = api.sendBrowserProbe.mock.calls[ 0 ][ 0 ];
	expect( sent ).toHaveLength( 1 );
	expect( sent[ 0 ].url ).toBe( 'https://a.test/' );
	expect( sent[ 0 ].second.headers.age ).toBe( '9' );
	expect( global.fetch ).toHaveBeenCalledWith( 'https://a.test/', expect.objectContaining( { credentials: 'omit', cache: 'no-store' } ) );
	expect( await screen.findByText( /by your browser/ ) ).toBeInTheDocument();
} );

test( 'Compare lists every file-making plugin and whether the pages load its files', async () => {
	api.getCompare.mockResolvedValue( { ...COMPARE, assets: [
		{ id: 'perfmatters', label: 'Perfmatters', installed: true, seen: 5, total: 6 },
		{ id: 'autoptimize', label: 'Autoptimize', installed: true, seen: 0, total: 6 },
		{ id: 'spectra', label: 'Spectra', installed: false, seen: 0, total: 6 },
		{ id: 'divi-static', label: 'Divi', installed: true, seen: null, total: 0 },
	] } );
	render( <Compare /> );
	const perf = ( await screen.findByRole( 'rowheader', { name: 'Perfmatters' } ) ).closest( 'tr' );
	expect( within( perf ).getByText( 'In use' ) ).toBeInTheDocument();
	expect( within( perf ).getByText( 'files loaded by 5 of 6 pages' ) ).toBeInTheDocument();
	expect( within( screen.getByRole( 'rowheader', { name: 'Autoptimize' } ).closest( 'tr' ) ).getByText( 'Not seen' ) ).toBeInTheDocument();
	expect( within( screen.getByRole( 'rowheader', { name: 'Spectra' } ).closest( 'tr' ) ).getByText( 'Not installed' ) ).toBeInTheDocument();
	expect( within( screen.getByRole( 'rowheader', { name: 'Divi' } ).closest( 'tr' ) ).getByText( 'No page could be read' ) ).toBeInTheDocument();
} );
