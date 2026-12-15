import { useEffect, useState } from '@wordpress/element';
import { Button, SelectControl } from '@wordpress/components';
import { __, sprintf } from '@wordpress/i18n';
import { getCompare, getLayers, getLayerStats } from '../api';
import { Badge, Group } from '../ui';
import { Meter } from './Layers';

const RANGES = [
	{ value: '7', label: __( 'Last 7 days', 'purgekit' ) },
	{ value: '30', label: __( 'Last 30 days', 'purgekit' ) },
	{ value: '90', label: __( 'Last 90 days', 'purgekit' ) },
];

const W = 520;
const H = 150;
const PAD = { left: 44, right: 10, top: 10, bottom: 22 };

const round = ( n ) => Math.round( n * 10 ) / 10;
const compact = ( n ) => new Intl.NumberFormat( undefined, { notation: 'compact', maximumFractionDigits: 1 } ).format( n );
const day = ( t ) => new Date( t * 1000 ).toLocaleDateString( undefined, { month: 'short', day: 'numeric' } );

/** A line chart with a scale on both axes. A percent keeps a fixed 0-100 scale so a flat line looks flat. */
export function LineChart( { points, label, percent } ) {
	if ( ! points || points.length < 2 ) {
		return <p className="purgekit-layer__when">{ __( 'Collecting data. The chart appears once there are two readings, about an hour apart.', 'purgekit' ) }</p>;
	}
	const vals = points.map( ( p ) => p[ 1 ] );
	const lo = percent ? 0 : Math.min( ...vals );
	const hi = percent ? 100 : Math.max( ...vals );
	const span = hi - lo || 1;
	const t0 = points[ 0 ][ 0 ];
	const t1 = points[ points.length - 1 ][ 0 ];
	const tSpan = t1 - t0 || 1;
	const x = ( t ) => PAD.left + ( ( t - t0 ) / tSpan ) * ( W - PAD.left - PAD.right );
	const y = ( v ) => PAD.top + ( 1 - ( v - lo ) / span ) * ( H - PAD.top - PAD.bottom );
	const d = points.map( ( [ t, v ], i ) => `${ i ? 'L' : 'M' }${ x( t ).toFixed( 1 ) },${ y( v ).toFixed( 1 ) }` ).join( ' ' );
	const ticks = [ lo, lo + span / 2, hi ];
	const days = Math.max( 1, Math.round( tSpan / 86400 ) );
	const fmt = ( v ) => ( percent ? `${ Math.round( v ) }%` : compact( v ) );
	const last = points[ points.length - 1 ];
	return (
		<svg className="purgekit-chart" viewBox={ `0 0 ${ W } ${ H }` } role="img" aria-label={ sprintf( /* translators: 1: figure name, 2: number of days, 3: first value, 4: last value */ __( '%1$s over the last %2$d days: from %3$s to %4$s', 'purgekit' ), label, days, round( vals[ 0 ] ), round( vals[ vals.length - 1 ] ) ) }>
			{ ticks.map( ( v ) => (
				<g key={ v }>
					<line className="purgekit-chart__grid" x1={ PAD.left } x2={ W - PAD.right } y1={ y( v ) } y2={ y( v ) } />
					<text className="purgekit-chart__tick" x={ PAD.left - 6 } y={ y( v ) + 3 } textAnchor="end">{ fmt( v ) }</text>
				</g>
			) ) }
			<text className="purgekit-chart__tick" x={ PAD.left } y={ H - 5 } textAnchor="start">{ day( t0 ) }</text>
			<text className="purgekit-chart__tick" x={ W - PAD.right } y={ H - 5 } textAnchor="end">{ day( t1 ) }</text>
			<path className="purgekit-chart__line" d={ d } fill="none" strokeWidth="2" strokeLinejoin="round" />
			<circle className="purgekit-chart__dot" cx={ x( last[ 0 ] ) } cy={ y( last[ 1 ] ) } r="3.5" />
		</svg>
	);
}

/** How much the figure moved between the first and the last reading, with a word for it. */
function Change( { points, percent } ) {
	if ( ! points || points.length < 2 ) {
		return null;
	}
	const diff = points[ points.length - 1 ][ 1 ] - points[ 0 ][ 1 ];
	if ( Math.abs( diff ) < 0.05 ) {
		return <span className="purgekit-layer__when">{ __( 'No change', 'purgekit' ) }</span>;
	}
	const sign = diff > 0 ? '+' : '−';
	const amount = percent ? `${ round( Math.abs( diff ) ) } ${ __( 'points', 'purgekit' ) }` : compact( Math.abs( diff ) );
	return <span className="purgekit-layer__when">{ `${ sign }${ amount }` }</span>;
}

function Stat( { title, value, hint, tone } ) {
	return (
		<div className={ `purgekit-tile${ tone === 'bad' ? ' is-bad' : '' }` }>
			<span className="purgekit-tile__title">{ title }</span>
			<div className="purgekit-tile__value">
				<strong className="purgekit-tile__number">{ value }</strong>
			</div>
			{ hint && <span className="purgekit-tile__hint">{ hint }</span> }
		</div>
	);
}

function Figure( { metric, points } ) {
	const percent = typeof metric.percent === 'number';
	return (
		<div className="purgekit-figure">
			<div className="purgekit-figure__head">
				<h4>{ metric.label }</h4>
				<strong>{ metric.value }</strong>
				<Change points={ points } percent={ percent } />
			</div>
			{ percent && <Meter percent={ metric.percent } kind={ metric.meter } label={ metric.label } /> }
			<LineChart points={ points } label={ metric.label } percent={ percent } />
		</div>
	);
}

function PurgeLine( { stats, days } ) {
	if ( ! stats || stats.purges + stats.failed === 0 ) {
		return <p className="purgekit-layer__when">{ sprintf( /* translators: %d: days */ __( 'No purges in the last %d days.', 'purgekit' ), days ) }</p>;
	}
	return (
		<p className="purgekit-figure__purges">
			<span>{ sprintf( /* translators: %d: number of purges */ __( '%d purges', 'purgekit' ), stats.purges ) }</span>
			{ stats.failed > 0 && <Badge tone="bad">{ sprintf( /* translators: %d: number of failed purges */ __( '%d failed', 'purgekit' ), stats.failed ) }</Badge> }
			{ stats.success_rate !== undefined && stats.success_rate !== null && <span>{ sprintf( /* translators: %d: percent */ __( '%d%% worked', 'purgekit' ), stats.success_rate ) }</span> }
			{ stats.avg_ms > 0 && <span>{ sprintf( /* translators: %d: milliseconds */ __( '%d ms on average', 'purgekit' ), stats.avg_ms ) }</span> }
			{ stats.slowest_ms > 0 && <span>{ sprintf( /* translators: %d: milliseconds */ __( 'slowest %d ms', 'purgekit' ), stats.slowest_ms ) }</span> }
		</p>
	);
}

/** Purges per layer side by side, the busiest first, with the failed share marked. */
function PurgeBars( { rows, days } ) {
	const max = Math.max( 1, ...rows.map( ( r ) => r.purges + r.failed ) );
	return (
		<Group title={ sprintf( /* translators: %d: days */ __( 'Purges per layer, last %d days', 'purgekit' ), days ) }>
			<ul className="purgekit-impact__list">
				{ rows.map( ( r ) => (
					<li key={ r.id }>
						<span className="purgekit-impact__name">{ r.label }</span>
						<span className="purgekit-impact__stack" role="img" aria-label={ sprintf( /* translators: 1: ok purges, 2: failed purges */ __( '%1$d ok, %2$d failed', 'purgekit' ), r.purges, r.failed ) }>
							<span className="is-ok" style={ { width: `${ ( r.purges / max ) * 100 }%` } } />
							<span className="is-bad" style={ { width: `${ ( r.failed / max ) * 100 }%` } } />
						</span>
						<span className="purgekit-layer__when">{ r.avg_ms > 0 ? `${ r.purges + r.failed } · ${ r.avg_ms } ms` : r.purges + r.failed }</span>
					</li>
				) ) }
			</ul>
		</Group>
	);
}

export default function Charts( { goTo = () => {} } ) {
	const [ days, setDays ] = useState( '30' );
	const [ layers, setLayers ] = useState( null );
	const [ numbers, setNumbers ] = useState( null );
	const [ probe, setProbe ] = useState( null );
	const [ error, setError ] = useState( '' );
	const [ loading, setLoading ] = useState( false );

	const load = () => {
		setError( '' );
		setLoading( true );
		return Promise.all( [
			getLayers(),
			getLayerStats( Number( days ) ),
			Promise.resolve( getCompare( Number( days ) ) ).catch( () => null ),
		] )
			.then( ( [ l, n, c ] ) => {
				setLayers( l );
				setNumbers( n );
				setProbe( c );
			} )
			.catch( ( e ) => setError( e.message ) )
			.finally( () => setLoading( false ) );
	};
	useEffect( () => {
		load();
	}, [ days ] ); // eslint-disable-line react-hooks/exhaustive-deps

	if ( error && ! numbers ) {
		return <p className="purgekit-note is-bad" role="alert">{ error }</p>;
	}
	if ( ! numbers || ! layers ) {
		return <p className="purgekit-layer__when" role="status">{ __( 'Loading…', 'purgekit' ) }</p>;
	}

	const detected = layers.filter( ( l ) => l.detected ).sort( ( a, b ) => a.tier - b.tier );
	const stats = numbers.layers || {};
	const metrics = numbers.metrics || {};
	const series = numbers.series || {};
	const withFigures = detected.filter( ( l ) => ( metrics[ l.id ] || [] ).length > 0 );
	const rows = detected
		.filter( ( l ) => stats[ l.id ] && stats[ l.id ].purges + stats[ l.id ].failed > 0 )
		.map( ( l ) => ( { id: l.id, label: l.label, ...stats[ l.id ] } ) )
		.sort( ( a, b ) => b.purges + b.failed - ( a.purges + a.failed ) );
	const purges = rows.reduce( ( n, r ) => n + r.purges, 0 );
	const failed = rows.reduce( ( n, r ) => n + r.failed, 0 );
	const timed = rows.filter( ( r ) => r.avg_ms > 0 );
	const slowest = timed.length ? timed.reduce( ( a, b ) => ( b.avg_ms > a.avg_ms ? b : a ) ) : null;
	const pages = probe?.probe;

	return (
		<div className="purgekit-charts">
			{ error && <p className="purgekit-note is-bad" role="alert">{ error }</p> }
			<p>
				{ __( 'How each cache layer behaves over time: live figures from the cache itself, how they moved, and what PurgeKit’s purges did. Figures are noted about once an hour and kept for two weeks; the purge numbers cover the period you choose.', 'purgekit' ) }
			</p>
			<div className="purgekit-layers__bar">
				<SelectControl __nextHasNoMarginBottom __next40pxDefaultSize label={ __( 'Period', 'purgekit' ) } value={ days } options={ RANGES } onChange={ setDays } />
				<Button variant="tertiary" isBusy={ loading } disabled={ loading } onClick={ load }>{ __( 'Refresh', 'purgekit' ) }</Button>
				<Button variant="link" onClick={ () => goTo( 'compare' ) }>{ __( 'Compare layers', 'purgekit' ) }</Button>
			</div>

			<div className="purgekit-tiles">
				<Stat title={ __( 'Layers with figures', 'purgekit' ) } value={ withFigures.length } hint={ sprintf( /* translators: %d: number of detected layers */ __( 'of %d layers running', 'purgekit' ), detected.length ) } />
				<Stat title={ __( 'Purges', 'purgekit' ) } value={ purges } hint={ sprintf( /* translators: %d: days */ __( 'in the last %d days', 'purgekit' ), Number( days ) ) } />
				<Stat title={ __( 'Failed', 'purgekit' ) } value={ failed } tone={ failed > 0 ? 'bad' : undefined } hint={ slowest ? sprintf( /* translators: 1: layer name, 2: milliseconds */ __( 'Slowest on average: %1$s, %2$d ms', 'purgekit' ), slowest.label, slowest.avg_ms ) : undefined } />
				<Stat title={ __( 'Pages cached', 'purgekit' ) } value={ pages && pages.total ? `${ pages.percent }%` : '–' } hint={ pages && pages.total ? sprintf( /* translators: 1: cached pages, 2: checked pages */ __( '%1$d of %2$d pages checked', 'purgekit' ), pages.cached, pages.total ) : __( 'Not checked yet', 'purgekit' ) } />
			</div>

			<Group title={ __( 'Pages answered from a cache', 'purgekit' ) }>
				<p className="purgekit-setting__help">
					{ __( 'Once an hour PurgeKit fetches a few of your pages like a visitor and notes whether a cache answered. A drop after a purge is normal; a line that stays low means pages are not being cached.', 'purgekit' ) }
				</p>
				<LineChart points={ probe?.probe_series } label={ __( 'Pages answered from a cache', 'purgekit' ) } percent />
			</Group>

			{ withFigures.map( ( l ) => (
				<Group key={ l.id } title={ l.label }>
					<p className="purgekit-figure__tier">
						<Badge tone="muted">{ l.tier_label }</Badge>
					</p>
					<PurgeLine stats={ stats[ l.id ] } days={ numbers.days } />
					<div className="purgekit-figures">
						{ metrics[ l.id ].map( ( m ) => (
							<Figure key={ m.label } metric={ m } points={ series[ l.id ]?.[ m.label ] } />
						) ) }
					</div>
				</Group>
			) ) }

			{ rows.length > 0 && <PurgeBars rows={ rows } days={ numbers.days } /> }

			{ withFigures.length === 0 && rows.length === 0 && (
				<p>{ __( 'Nothing to chart yet. Redis, Memcached, OPcache and APCu report live figures, and every layer shows its purges here once there are some. Edit a post, or press Flush now on the Dashboard.', 'purgekit' ) }</p>
			) }
		</div>
	);
}
