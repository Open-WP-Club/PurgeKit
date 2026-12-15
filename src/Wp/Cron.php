<?php
namespace PurgeKit\Wp;

use PurgeKit\Core\Change;
use PurgeKit\Core\Flusher;
use PurgeKit\Core\Queue;
use PurgeKit\Detect\FileScanner;
use PurgeKit\History\Repository;
use PurgeKit\Settings\Settings;

final class Cron {
	public const FLUSH  = 'purgekit_scheduled_flush';
	public const SCAN   = 'purgekit_scan';
	public const PRUNE  = 'purgekit_prune';
	public const SAMPLE = 'purgekit_sample';
	public const DIGEST = 'purgekit_digest';

	private const RECURRENCE = array(
		'hourly' => 'hourly',
		'3h'     => 'purgekit_3h',
		'6h'     => 'purgekit_6h',
		'12h'    => 'purgekit_12h',
		'daily'  => 'daily',
		'weekly' => 'purgekit_weekly',
	);

	/**
	 * @param (callable(int): mixed)|null $monitor The hourly job, given the time.
	 * @param (callable(): mixed)|null    $digest  The weekly summary.
	 */
	public function __construct(
		private Settings $settings,
		private Flusher $flusher,
		private Queue $queue,
		private FileScanner $scanner,
		private Repository $history,
		private mixed $monitor = null,
		private mixed $digest = null
	) {}

	private bool $rebaseline_queued = false;

	public function register(): void {
		add_filter( 'cron_schedules', array( $this, 'schedules' ) ); // phpcs:ignore WordPress.WP.CronInterval.ChangeDetected
		add_action( self::FLUSH, array( $this, 'run_flush' ) );
		add_action( self::SCAN, array( $this, 'run_scan' ) );
		add_action( self::PRUNE, array( $this, 'run_prune' ) );
		add_action( self::SAMPLE, array( $this, 'run_sample' ) );
		add_action( self::DIGEST, array( $this, 'run_digest' ) );
		// File changes are seen without waiting for the hourly scan: a plugin or theme added, updated or deleted in wp-admin
		// (the scan afterwards records the new files so the hourly job does not report them a second time), a save in the
		// file editors, and a scan every few minutes while somebody is in wp-admin (FTP, git and deploys).
		foreach ( array( 'switch_theme', 'activated_plugin', 'deactivated_plugin', 'deleted_plugin', 'deleted_theme', 'upgrader_process_complete' ) as $hook ) {
			add_action( $hook, array( $this, 'rebaseline' ) );
		}
		add_action( 'shutdown', array( $this, 'scan_after_editor_save' ), 5 );
		add_action( 'admin_init', array( $this, 'scan_in_admin' ) );
		// Pick up mode/schedule changes made outside the settings UI (WP-CLI, direct option writes).
		foreach ( array( 'mode', 'schedule' ) as $key ) {
			$option = WpStore::PREFIX . $key;
			add_action( "update_option_$option", array( $this, 'sync' ) );
			add_action( "add_option_$option", array( $this, 'sync' ) );
		}
	}

	public function schedules( array $schedules ): array {
		$schedules['purgekit_3h']     = array(
			'interval' => 3 * HOUR_IN_SECONDS,
			'display'  => 'Every 3 hours',
		);
		$schedules['purgekit_6h']     = array(
			'interval' => 6 * HOUR_IN_SECONDS,
			'display'  => 'Every 6 hours',
		);
		$schedules['purgekit_12h']    = array(
			'interval' => 12 * HOUR_IN_SECONDS,
			'display'  => 'Every 12 hours',
		);
		$schedules['purgekit_weekly'] = array(
			'interval' => WEEK_IN_SECONDS,
			'display'  => 'Once weekly',
		);
		return $schedules;
	}

	/** Make scheduled events match current settings. Safe to call repeatedly. */
	public function sync(): void {
		// Sync can run before register() (activation, other sites in a network loop); the custom intervals must exist.
		add_filter( 'cron_schedules', array( $this, 'schedules' ) ); // phpcs:ignore WordPress.WP.CronInterval.ChangeDetected
		$this->ensure( self::SCAN, 'hourly' );
		$this->ensure( self::PRUNE, 'daily' );
		$this->ensure( self::SAMPLE, 'hourly' );
		if ( $this->settings->alertDigest() ) {
			$this->ensure( self::DIGEST, 'purgekit_weekly' );
		} else {
			wp_clear_scheduled_hook( self::DIGEST );
		}
		if ( 'scheduled' === $this->settings->mode() ) {
			$this->ensure( self::FLUSH, self::RECURRENCE[ $this->settings->schedule() ] );
		} else {
			wp_clear_scheduled_hook( self::FLUSH );
		}
	}

	public function run_flush(): void {
		$this->flusher->flush( 'schedule', ! $this->settings->skipIfUnchanged() );
	}

	public function run_scan(): void {
		if ( $this->scanner->scan() ) {
			$this->queue->add( Change::siteWide( 'files' ) );
		}
	}

	/** Records the files as they are at the end of this request, after WordPress has finished writing them. */
	public function rebaseline(): void {
		if ( ! $this->rebaseline_queued ) {
			$this->rebaseline_queued = true;
			add_action(
				'shutdown',
				function (): void {
					$this->scanner->scan();
				},
				5
			);
		}
	}

	/** The Theme File Editor and Plugin File Editor save through admin-ajax and fire no hook of their own. */
	public function scan_after_editor_save(): void {
		// phpcs:ignore WordPress.Security.NonceVerification.Missing -- Only decides whether to look at the files; WordPress checks the nonce and capability before it writes.
		$action = isset( $_POST['action'] ) ? sanitize_key( wp_unslash( (string) $_POST['action'] ) ) : '';
		if ( ! wp_doing_ajax() || 'edit-theme-plugin-file' !== $action || ! ( current_user_can( 'edit_plugins' ) || current_user_can( 'edit_themes' ) ) ) {
			return;
		}
		$this->run_scan();
	}

	public function scan_in_admin(): void {
		if ( wp_doing_ajax() || wp_doing_cron() || ! current_user_can( apply_filters( 'purgekit_capability', 'manage_options' ) ) ) {
			return;
		}
		if ( false !== get_transient( 'purgekit_admin_scan' ) ) {
			return;
		}
		set_transient( 'purgekit_admin_scan', 1, max( 60, (int) apply_filters( 'purgekit_admin_scan_interval', 5 * MINUTE_IN_SECONDS ) ) );
		$this->run_scan();
	}

	public function run_sample(): void {
		if ( $this->monitor ) {
			( $this->monitor )( time() );
		}
	}

	public function run_digest(): void {
		if ( $this->digest && $this->settings->alertDigest() ) {
			( $this->digest )();
		}
	}

	public function run_prune(): void {
		$this->history->prune( (int) apply_filters( 'purgekit_history_days', 90 ) );
	}

	private function ensure( string $hook, string $recurrence ): void {
		$event = wp_get_scheduled_event( $hook );
		if ( $event && $event->schedule === $recurrence ) {
			return;
		}
		if ( $event ) {
			wp_clear_scheduled_hook( $hook );
		}
		wp_schedule_event( time() + MINUTE_IN_SECONDS, $recurrence, $hook );
	}
}
