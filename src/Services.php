<?php
namespace PurgeKit;

use PurgeKit\Alerts\Notifier;
use PurgeKit\Core\EnvironmentGuard;
use PurgeKit\Core\DeferredJobs;
use PurgeKit\Core\Executor;
use PurgeKit\Core\FailureStreaks;
use PurgeKit\Core\Digest;
use PurgeKit\Core\Impact;
use PurgeKit\Core\LayerStats;
use PurgeKit\Core\MetricSampler;
use PurgeKit\Core\Monitor;
use PurgeKit\Inspector\SiteProbe;
use PurgeKit\Wp\ProbeTargets;
use PurgeKit\Core\Health;
use PurgeKit\Core\Flusher;
use PurgeKit\Core\Planner;
use PurgeKit\Core\PurgePlan;
use PurgeKit\Core\Run;
use PurgeKit\Core\Queue;
use PurgeKit\Core\Store;
use PurgeKit\Core\ScheduledPurges;
use PurgeKit\Core\StormGuard;
use PurgeKit\Core\RuleStore;
use PurgeKit\Detect\FileScanner;
use PurgeKit\Detect\PostUrlExpander;
use PurgeKit\History\Repository;
use PurgeKit\Inspector\Cacheability;
use PurgeKit\Inspector\Inspector;
use PurgeKit\Inspector\Verifier;
use PurgeKit\Layers\ApiLayer;
use PurgeKit\Layers\Catalog;
use PurgeKit\Layers\CloudflareLayer;
use PurgeKit\Layers\ApcuLayer;
use PurgeKit\Layers\NginxFastcgiLayer;
use PurgeKit\Layers\PhpApcu;
use PurgeKit\Layers\TransientsLayer;
use PurgeKit\Layers\WpTransients;
use PurgeKit\Layers\OpcacheLayer;
use PurgeKit\Layers\PhpOpcache;
use PurgeKit\Layers\ObjectCacheLayer;
use PurgeKit\Layers\ProviderSpecs;
use PurgeKit\Layers\Registry;
use PurgeKit\Layers\VarnishLayer;
use PurgeKit\Network\InheritingStore;
use PurgeKit\Network\NetworkDefaults;
use PurgeKit\Secrets\Secrets;
use PurgeKit\Settings\ConfigOverrides;
use PurgeKit\Settings\Settings;
use PurgeKit\Settings\SettingsPorter;
use PurgeKit\Warm\SitemapReader;
use PurgeKit\Warm\Warmer;
use PurgeKit\Wp\Cron;
use PurgeKit\Wp\DeferredRunner;
use PurgeKit\Wp\WpClock;
use PurgeKit\Wp\WpHttp;
use PurgeKit\Wp\WpMailer;
use PurgeKit\Wp\WpLock;
use PurgeKit\Wp\NetworkStore;
use PurgeKit\Wp\ScheduledRunner;
use PurgeKit\Wp\WpStore;

/** The object graph. Built once per request by Plugin; tests build their own. */
final class Services {
	public Store $store;
	public ConfigOverrides $config;
	public SettingsPorter $porter;
	public WpHttp $http;
	public WpLock $lock;
	public Secrets $secrets;
	public Settings $settings;
	public Queue $queue;
	public RuleStore $rules;
	public Registry $registry;
	public Repository $history;
	public FileScanner $scanner;
	public Flusher $flusher;
	public Cron $cron;
	public MetricSampler $sampler;
	public SiteProbe $probe;
	public Monitor $monitor;
	public Warmer $warmer;
	public Inspector $inspector;
	public Cacheability $cacheability;
	public Verifier $verifier;
	public Notifier $notifier;
	public EnvironmentGuard $guard;
	public ScheduledPurges $scheduled;
	public ScheduledRunner $scheduler;
	public StormGuard $storm;
	public DeferredJobs $deferred;
	public DeferredRunner $deferrer;
	public PostUrlExpander $expander;

	/** @return string[] Every secret the plugin can store. */
	public function secretNames(): array {
		$names = array( 'CLOUDFLARE_TOKEN', 'WEBHOOK_KEY' );
		foreach ( Notifier::CHANNELS as $channel ) {
			$names[] = $channel['secret'];
		}
		foreach ( ProviderSpecs::all() as $spec ) {
			array_push( $names, ...array_map( 'strval', (array) ( $spec['secrets'] ?? array() ) ) );
		}
		return array_values( array_unique( array_filter( $names ) ) );
	}

	public static function build(): self {
		$s = new self();
		// Settings fixed in wp-config.php (PURGEKIT_CONFIG) win over what is stored.
		$s->config  = new ConfigOverrides( new WpStore(), defined( 'PURGEKIT_CONFIG' ) && is_array( PURGEKIT_CONFIG ) ? PURGEKIT_CONFIG : array() );
		$s->store   = $s->config;
		$s->http    = new WpHttp();
		$s->lock    = new WpLock();
		$s->secrets = new Secrets( $s->store, wp_salt( 'auth' ) );
		// On multisite, sites inherit network defaults for the non-secret behaviour settings.
		$s->settings = new Settings( is_multisite() ? new InheritingStore( $s->store, new NetworkDefaults( new NetworkStore() ) ) : $s->store );
		$s->queue    = new Queue( $s->store );
		$s->rules    = new RuleStore( $s->store );
		$s->porter   = new SettingsPorter( $s->settings, $s->store, $s->rules );
		$s->history  = new Repository();

		$layers          = array_merge(
			array(
				new OpcacheLayer( $s->store, new PhpOpcache() ),
				new ApcuLayer( $s->store, new PhpApcu() ),
				new TransientsLayer( $s->store, new WpTransients() ),
				new ObjectCacheLayer(),
			),
			Catalog::callbackLayers(),
			Catalog::assetLayers( static fn() => (bool) $s->store->get( 'builder_assets_enabled', false ) ),
			array(
				new VarnishLayer( $s->http, $s->store, home_url() ),
				new NginxFastcgiLayer( $s->store ),
				new CloudflareLayer( $s->http, $s->secrets, $s->store ),
			),
			array_map( static fn( array $spec ) => new ApiLayer( $spec, $s->http, $s->secrets, $s->store ), array_values( ProviderSpecs::all() ) )
		);
		$layers          = apply_filters( 'purgekit_layers', $layers );
		$s->registry     = new Registry( is_array( $layers ) ? $layers : array() );
		$s->inspector    = new Inspector( $s->http, $s->registry, new WpClock() );
		$s->cacheability = new Cacheability( $s->http, $s->registry );
		$s->verifier     = new Verifier( new Inspector( $s->http, $s->registry, new WpClock(), 5 ), home_url( '/' ) );

		$s->warmer   = new Warmer( $s->http, $s->store, home_url( '/' ), 5, static fn() => (array) apply_filters( 'purgekit_preload_urls', array() ), new SitemapReader( $s->http, home_url( '/' ), (array) apply_filters( 'purgekit_sitemap_paths', SitemapReader::PATHS ) ), new WpClock(), $s->lock );
		$s->notifier = new Notifier( $s->http, new WpMailer(), $s->settings, $s->secrets, $s->store, new WpClock(), wp_specialchars_decode( get_bloginfo( 'name' ), ENT_QUOTES ), home_url( '/' ) );
		$host        = strtolower( (string) wp_parse_url( home_url(), PHP_URL_HOST ) );
		$s->guard    = new EnvironmentGuard( wp_get_environment_type(), $host, $s->settings->homeHost(), $s->settings->allowExternal() );
		$s->storm    = new StormGuard( $s->store );
		$s->deferred = new DeferredJobs( $s->store );
		$s->expander = new PostUrlExpander();
		$s->flusher  = new Flusher(
			$s->queue,
			new Planner( $s->expander, home_url(), $s->settings->excludePaths(), $s->settings->cacheTags() ? array( $s->expander, 'tags' ) : null, max( 1, (int) apply_filters( 'purgekit_max_targeted_urls', Planner::MAX_TARGETED_URLS ) ) ),
			new Executor(
				$s->registry,
				new WpClock(),
				static fn( $layer ) => in_array( $layer->id(), $s->settings->disabledLayers(), true ) ? 'Switched off in the layer map.' : $s->guard->reasonFor( $layer->tier() )
			),
			$s->lock,
			$s->history,
			static function ( PurgePlan $plan ) use ( $s ) {
				if ( ! $s->settings->warmEnabled() ) {
					return;
				}
				// Nothing to warm when no page cache (plugin, host, proxy or CDN) is running: pages are built on every visit anyway.
				$has_page_cache = false;
				foreach ( $s->registry->active() as $layer ) {
					$has_page_cache = $has_page_cache || $layer->tier() >= \PurgeKit\Layers\Tier::PLUGIN;
				}
				if ( ! $has_page_cache ) {
					return;
				}
				$s->warmer->enqueue( $plan, $s->settings->warmSitemapLimit() );
				// Warm once a run of edits or an import is over: 30 seconds after the last purge, and never more than 5 minutes after the first.
				$now   = time();
				$first = (int) $s->store->get( 'warm_first_at', 0 );
				if ( $first <= 0 || $first + 5 * MINUTE_IN_SECONDS < $now ) {
					$first = $now;
					$s->store->set( 'warm_first_at', $first );
				}
				$delay = max( 5, (int) apply_filters( 'purgekit_preload_delay', 30 ) );
				$at    = max( $now + 5, min( $now + $delay, $first + 5 * MINUTE_IN_SECONDS ) );
				wp_clear_scheduled_hook( 'purgekit_warm' );
				wp_schedule_single_event( $at, 'purgekit_warm' );
			},
			static function ( string $source, Run $run ) use ( $s ) {
				if ( in_array( $run->status, array( Run::OK, Run::PARTIAL, Run::FAILED ), true ) ) {
					$s->store->set( 'last_run', Health::summarise( $run, $source, time() ) );
				}
				$s->notifier->notify( $source, $run );
				$streak = FailureStreaks::advance( (array) $s->store->get( 'layer_streaks', array() ), $run->results );
				$s->store->set( 'layer_streaks', $streak['streaks'] );
				$named = array();
				foreach ( $streak['crossed'] as $id => $c ) {
					$named[ $id ] = array( 'label' => $s->registry->find( $id )?->label() ?? $id ) + $c;
				}
				$s->notifier->notifyLayerStreak( $named );
				$now = time();
				if ( $s->storm->record( $source, $run, $now ) ) {
					$trip = $s->storm->tripped( $now );
					$s->notifier->notifyStorm( (int) ( $trip['count'] ?? 0 ), (int) ( $trip['window'] ?? 600 ), $s->settings->stormPause() );
				}
			},
			$s->rules,
			static fn( Run $run ) => $s->settings->verifyAfterFlush() ? $s->verifier->verify( $run ) : null,
			static fn( PurgePlan $plan, ?array $layers, array $rules, int $delay ) => $s->deferrer->defer( $plan, $layers, $rules, $delay )
		);
		$s->deferrer = new DeferredRunner( $s->deferred, $s->flusher );

		$s->scheduled = new ScheduledPurges( $s->store, home_url() );
		$s->scheduler = new ScheduledRunner( $s->scheduled, $s->flusher );

		$dirs       = apply_filters( 'purgekit_fingerprint_dirs', array( get_theme_root(), WP_PLUGIN_DIR, WPMU_PLUGIN_DIR ) );
		$exts       = apply_filters( 'purgekit_fingerprint_extensions', array( 'php', 'js', 'css', 'json', 'html' ) );
		$s->scanner = new FileScanner( $s->store, (array) $dirs, (array) $exts );
		$s->sampler = new MetricSampler( $s->registry, $s->store );
		$s->probe   = new SiteProbe( $s->cacheability, $s->store );
		$s->monitor = new Monitor( $s->sampler, $s->store, $s->probe, static fn( array $issues ) => $s->notifier->notifyCacheHealth( $issues ), array( ProbeTargets::class, 'urls' ) );
		$s->cron    = new Cron(
			$s->settings,
			$s->flusher,
			$s->queue,
			$s->scanner,
			$s->history,
			static function ( int $now ) use ( $s ) {
				$s->store->set( 'cron_last_run', $now ); // Proof that scheduled work runs, whoever triggers WP-Cron.
				$s->monitor->tick( $now, $s->settings->alertCacheHealth(), $s->settings->siteProbe() );
			},
			static function () use ( $s ) {
				$days   = 7;
				$rows   = $s->history->since( gmdate( 'Y-m-d 00:00:00', time() - ( $days - 1 ) * DAY_IN_SECONDS ) );
				$labels = array();
				foreach ( $s->registry->all() as $l ) {
					$labels[ $l->id() ] = $l->label();
				}
				$d = Digest::build( wp_specialchars_decode( get_bloginfo( 'name' ), ENT_QUOTES ), home_url( '/' ), Impact::summarise( $rows, time(), $days ), LayerStats::summarise( $rows ), $labels, $s->probe->latest(), $days );
				$s->notifier->notifyDigest( $d['subject'], $d['body'], $d['event'] );
			}
		);
		return $s;
	}
}
