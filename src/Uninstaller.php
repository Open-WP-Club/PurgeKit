<?php
namespace PurgeKit;

use PurgeKit\Wp\Cron;

/** Removes everything PurgeKit stored. Runs per site on multisite. */
final class Uninstaller {
	public function run(): void {
		if ( is_multisite() ) {
			foreach ( get_sites(
				array(
					'fields' => 'ids',
					'number' => 0,
				)
			) as $blog_id ) {
				switch_to_blog( (int) $blog_id );
				try {
					$this->clean_site();
				} finally {
					restore_current_blog();
				}
			}
			// The network settings follow the main site's choice.
			if ( ! $this->keeps_main_site() ) {
				delete_site_option( Wp\NetworkStore::OPTION );
			}
			return;
		}
		$this->clean_site();
	}

	private function keeps_main_site(): bool {
		switch_to_blog( get_main_site_id() );
		try {
			return ! empty( get_option( Wp\WpStore::PREFIX . 'keep_data' )['v'] );
		} finally {
			restore_current_blog();
		}
	}

	private function clean_site(): void {
		global $wpdb;
		// The site owner chose to keep the data ("Keep data when the plugin is deleted").
		if ( ! empty( get_option( Wp\WpStore::PREFIX . 'keep_data' )['v'] ) ) {
			return;
		}
		// phpcs:disable WordPress.DB.DirectDatabaseQuery, WordPress.DB.PreparedSQL.InterpolatedNotPrepared
		$wpdb->query( "DROP TABLE IF EXISTS {$wpdb->prefix}purgekit_history" );
		$wpdb->query( $wpdb->prepare( "DELETE FROM {$wpdb->options} WHERE option_name LIKE %s", $wpdb->esc_like( 'purgekit_' ) . '%' ) );
		// phpcs:enable
		foreach ( array( Cron::FLUSH, Cron::SCAN, Cron::PRUNE, Cron::SAMPLE, Cron::DIGEST, Wp\AutoRunner::HOOK, 'purgekit_warm', 'purgekit_scheduled_purge', 'purgekit_deferred_job' ) as $hook ) {
			wp_unschedule_hook( $hook );
		}
	}
}
