<?php
// phpcs:ignoreFile -- stand-ins for third-party classes that live in their own (often global) namespaces.

namespace SPC\Modules {
	class Cache_Controller {
		public static array $calls = array();
		public static bool $ok     = true;
		public static function purge_all( bool $disable_preloader = false, bool $queue_mode = true, bool $force = false, string &$error = '' ) {
			self::$calls[] = array( 'all', $disable_preloader, $queue_mode, $force );
			return self::$ok;
		}
		public static function purge_urls( $urls, bool $queue_mode = true ) {
			self::$calls[] = array( 'urls', $urls, $queue_mode );
			return self::$ok;
		}
	}
}

namespace SpeedyCache {
	class Delete {
		public static array $calls = array();
		public static function run( $actions ): void {
			self::$calls[] = array( 'run', $actions );
		}
		public static function url( $urls ): void {
			self::$calls[] = array( 'url', $urls );
		}
	}
}

namespace PoweredCache\Utils {
	function clean_site_cache_dir() {
		$GLOBALS['purgekit_pc_calls'][] = array( 'site' );
	}
	function delete_page_cache( $url, $sub = false ) {
		$GLOBALS['purgekit_pc_calls'][] = array( 'url', $url );
		return true;
	}
}

namespace RunCache\Core {
	class Purger {
		public static array $calls = array();
		public function purge_all(): bool {
			self::$calls[] = array( 'all' );
			return true;
		}
		public function purge_by_url( string $url ): int {
			self::$calls[] = array( 'url', $url );
			return 1;
		}
	}
}

namespace {
	if ( ! defined( 'JETPACK_BOOST_VERSION' ) ) {
		define( 'JETPACK_BOOST_VERSION', '4.0' );
	}
	if ( ! defined( 'SPEEDYCACHE_VERSION' ) ) {
		define( 'SPEEDYCACHE_VERSION', '1.0' );
	}
	if ( ! defined( 'POWERED_CACHE_VERSION' ) ) {
		define( 'POWERED_CACHE_VERSION', '4.0' );
	}
	if ( ! defined( 'CACHIFY_FILE' ) ) {
		define( 'CACHIFY_FILE', __FILE__ );
	}
	if ( ! defined( 'RUNCACHE_VERSION' ) ) {
		define( 'RUNCACHE_VERSION', '1.0' );
	}

	class Cachify {
		public static array $calls = array();
		public static function flush_total_cache( $all = false ): void {
			self::$calls[] = array( 'all' );
		}
		public static function remove_page_cache_by_url( $url ): void {
			self::$calls[] = array( 'url', $url );
		}
	}

	class HyperCache {
		public static $instance;
		public int $cleaned = 0;
		public function clean(): void {
			++$this->cleaned;
		}
	}

	class Endurance_Page_Cache {
		public bool $force_purge = false;
		public array $calls      = array();
		public function purge_all(): void {
			$this->calls[] = array( 'all', $this->force_purge );
		}
		public function purge_single( $uri ): void {
			$this->calls[] = array( 'single', $uri, $this->force_purge );
		}
	}

	if ( ! function_exists( 'sb_purge_all' ) ) {
		function sb_purge_all() {
			$GLOBALS['purgekit_sb_calls'][] = array( 'all' );
			return true;
		}
		function sb_purge_url( $url ) {
			$GLOBALS['purgekit_sb_calls'][] = array( 'url', $url );
			return false !== strpos( $url, 'ok' );
		}
	}

	class UAGB_Admin_Helper {
		public static array $calls = array();
		public static function create_specific_stylesheet(): void {
			self::$calls[] = 'stylesheet';
		}
		public static function update_admin_settings_option( $key, $value, $network = false ): void {
			self::$calls[] = $key;
		}
	}

	if ( ! function_exists( 'fvm_purge_static_files' ) ) {
		function fvm_purge_static_files() {
			$GLOBALS['purgekit_fvm_calls'] = ( $GLOBALS['purgekit_fvm_calls'] ?? 0 ) + 1;
			return true;
		}
	}
}
