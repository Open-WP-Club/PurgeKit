import { useEffect, useState } from '@wordpress/element';
import { TabPanel } from '@wordpress/components';
import { __ } from '@wordpress/i18n';
import { getStatus } from './api';
import Dashboard from './components/Dashboard';
import History from './components/History';
import Compare from './components/Compare';
import Charts from './components/Charts';
import Impact from './components/Impact';
import Health from './components/Health';
import Inspector from './components/Inspector';
import Rules from './components/Rules';
import Settings from './components/Settings';
import Wizard from './components/Wizard';

const hashTarget = () => {
	const [ tab, section ] = window.location.hash.replace( '#', '' ).split( ':' );
	return { tab: tab || 'dashboard', section: section || '' };
};

export default function App() {
	const [ target, setTarget ] = useState( hashTarget );
	const [ wizard, setWizard ] = useState( null ); // null until the status says whether setup is still due, so the tabs do not flash first.
	const [ epoch, setEpoch ] = useState( 0 );
	// Bumped only when the address changes from outside (a link to another tab), never when a tab is chosen: remounting the tabs would drop keyboard focus.
	const [ nav, setNav ] = useState( 0 );

	useEffect( () => {
		const onHash = () => {
			setTarget( hashTarget() );
			setNav( ( n ) => n + 1 );
		};
		window.addEventListener( 'hashchange', onHash );
		return () => window.removeEventListener( 'hashchange', onHash );
	}, [] );

	// First run: show the short setup until it was finished or skipped.
	useEffect( () => {
		getStatus().then( ( s ) => setWizard( !! s && s.onboarded === false ) ).catch( () => setWizard( false ) );
	}, [] );

	/** "settings:alerts" opens the Settings tab on its Alerts section. */
	const goTo = ( to ) => {
		window.location.hash = to;
		window.scrollTo?.( 0, 0 );
	};

	const TABS = [
		{ name: 'dashboard', title: __( 'Dashboard', 'purgekit' ) },
		{ name: 'inspector', title: __( 'Inspector', 'purgekit' ) },
		{ name: 'rules', title: __( 'Rules', 'purgekit' ) },
		{ name: 'history', title: __( 'History', 'purgekit' ) },
		{ name: 'impact', title: __( 'Impact', 'purgekit' ) },
		{ name: 'charts', title: __( 'Charts', 'purgekit' ) },
		{ name: 'compare', title: __( 'Compare', 'purgekit' ) },
		{ name: 'health', title: __( 'Health', 'purgekit' ) },
		{ name: 'settings', title: __( 'Settings', 'purgekit' ) },
	];
	const known = TABS.some( ( t ) => t.name === target.tab ) ? target.tab : 'dashboard';

	return (
		<div className="wrap purgekit">
			<h1 className="purgekit__title">
				PurgeKit <small>{ __( 'Cache purging across every layer', 'purgekit' ) }</small>
			</h1>
			{ wizard && <Wizard
					onDone={ () => {
						setWizard( false );
						setEpoch( ( e ) => e + 1 );
					} }
				/> }
			{ false === wizard && (
			<TabPanel
				key={ `${ nav }-${ epoch }` }
				tabs={ TABS }
				initialTabName={ known }
				onSelect={ ( name ) => {
					if ( name !== known ) {
						window.history.replaceState( null, '', `#${ name }` );
						setTarget( { tab: name, section: '' } );
					}
				} }
			>
				{ ( tab ) => {
					switch ( tab.name ) {
						case 'dashboard':
							return <Dashboard goTo={ goTo } />;
						case 'settings':
							return (
								<section className="purgekit-card">
									<Settings section={ target.section } onSection={ ( s ) => window.history.replaceState( null, '', `#settings:${ s }` ) } />
								</section>
							);
						case 'charts':
							return (
								<section className="purgekit-card">
									<Charts goTo={ goTo } />
								</section>
							);
						case 'compare':
							return (
								<section className="purgekit-card">
									<Compare goTo={ goTo } />
								</section>
							);
						case 'health':
							return (
								<section className="purgekit-card">
									<Health goTo={ goTo } />
								</section>
							);
						default: {
							const Component = { inspector: Inspector, rules: Rules, history: History, impact: Impact }[ tab.name ];
							return (
								<section className="purgekit-card">
									<Component />
								</section>
							);
						}
					}
				} }
			</TabPanel>
			) }
		</div>
	);
}
