import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { axe, toHaveNoViolations } from 'jest-axe';
import * as api from '../api';
import Dashboard from '../components/Dashboard';
import Health from '../components/Health';
import Charts from '../components/Charts';

expect.extend( toHaveNoViolations );
jest.mock( '../api' );
afterEach( () => jest.resetAllMocks() );

const STATUS = {
	pending: 3, pending_events: 9, mode: 'auto', schedule: 'daily', layers_active: 2, layers_failing: 1,
	failing_layers: [ { id: 'varnish', label: 'Varnish', message: 'refused' } ],
	last_run: { id: 1, status: 'partial', source: 'auto', created_at: '2026-11-25 10:00:00', verification: { status: 'stale', message: 'Varnish still serves a stale copy of https://a.test/.' } },
	onboarded: true, delayed: 0, recent: [], storm: null, paused: null,
	warming: { pending: 4, successful: 10, failed: 1, retries: 0, next_at: 1800000000 },
	stats: { day: { ok: 2, failed: 1 }, week: [ { date: '2026-11-25', total: 3, problems: 1 } ] },
};

test( 'Dashboard has no detectable accessibility violations and announces warming progress', async () => {
	api.getStatus.mockResolvedValue( STATUS );
	api.getLayers.mockResolvedValue( [] );
	const { container } = render( <Dashboard /> );
	expect( await screen.findByRole( 'progressbar', { name: /cache warming progress/i } ) ).toHaveAttribute( 'max', '15' );
	expect( container.querySelector( '[aria-live="polite"]' ) ).toBeInTheDocument();
	expect( await axe( container ) ).toHaveNoViolations();
} );

test( 'Health has no detectable accessibility violations', async () => {
	api.getHealth.mockResolvedValue( { worst: 'critical', networked: false, checks: [ { id: 'secrets_unreadable', status: 'critical', label: 'Saved API keys cannot be read', description: 'Enter them again.', tab: 'settings' }, { id: 'cron', status: 'good', label: 'WP-Cron runs', description: 'Fine.' } ] } );
	const { container } = render( <Health goTo={ () => {} } /> );
	expect( await screen.findByText( /Saved API keys cannot be read/i ) ).toBeInTheDocument();
	expect( await axe( container ) ).toHaveNoViolations();
} );

test( 'Charts have no detectable accessibility violations', async () => {
	api.getLayers.mockResolvedValue( [ { id: 'redis', label: 'Redis', tier: 10, tier_label: 'Object cache', detected: true } ] );
	api.getLayerStats.mockResolvedValue( {
		days: 30,
		layers: { redis: { purges: 5, failed: 1, avg_ms: 20, slowest_ms: 40, success_rate: 83 } },
		metrics: { redis: [ { label: 'Hit rate', value: '90%', percent: 90, meter: 'quality' }, { label: 'Keys', value: '1,200' } ] },
		series: { redis: { 'Hit rate': [ [ 1000, 80 ], [ 90000, 90 ] ], Keys: [ [ 1000, 900 ], [ 90000, 1200 ] ] } },
	} );
	api.getCompare.mockResolvedValue( { probe: { total: 4, cached: 3, percent: 75, pages: [] }, probe_series: [ [ 1000, 50 ], [ 90000, 75 ] ] } );
	const { container } = render( <Charts goTo={ () => {} } /> );
	expect( await screen.findByRole( 'img', { name: /hit rate over the last/i } ) ).toBeInTheDocument();
	expect( await axe( container ) ).toHaveNoViolations();
} );
