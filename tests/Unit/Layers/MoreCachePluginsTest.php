<?php
namespace PurgeKit\Tests\Unit\Layers;

use Brain\Monkey;
use Brain\Monkey\Actions;
use Mockery\Adapter\Phpunit\MockeryPHPUnitIntegration;
use PHPUnit\Framework\TestCase;
use PurgeKit\Layers\Catalog;

require_once __DIR__ . '/../../Fakes/MoreCachePluginStubs.php';

final class MoreCachePluginsTest extends TestCase {
	use MockeryPHPUnitIntegration;

	protected function setUp(): void {
		parent::setUp();
		Monkey\setUp();
		\SPC\Modules\Cache_Controller::$calls = array();
		\SPC\Modules\Cache_Controller::$ok    = true;
		\SpeedyCache\Delete::$calls           = array();
		\RunCache\Core\Purger::$calls         = array();
		\Cachify::$calls                      = array();
		\UAGB_Admin_Helper::$calls            = array();
		$GLOBALS['purgekit_pc_calls']         = array();
		$GLOBALS['purgekit_sb_calls']         = array();
	}

	protected function tearDown(): void {
		Monkey\tearDown();
		parent::tearDown();
	}

	private function find( string $id ) {
		foreach ( array_merge( Catalog::callbackLayers(), Catalog::assetLayers( static fn() => true ) ) as $layer ) {
			if ( $layer->id() === $id ) {
				return $layer;
			}
		}
		$this->fail( "No layer $id" );
	}

	public function test_super_page_cache_purges_now_without_its_preloader_and_reports_failure(): void {
		$layer = $this->find( 'super-page-cache' );
		$this->assertTrue( $layer->detect() );
		$layer->purgeAll();
		$layer->purgeUrls( array( 'https://a.test/a/' ) );
		$this->assertSame( array( 'all', true, false, true ), \SPC\Modules\Cache_Controller::$calls[0] );
		$this->assertSame( array( 'urls', array( 'https://a.test/a/' ), false ), \SPC\Modules\Cache_Controller::$calls[1] );
		\SPC\Modules\Cache_Controller::$ok = false;
		$this->expectException( \RuntimeException::class ); // The Executor turns this into a failed layer.
		$layer->purgeAll();
	}

	public function test_jetpack_boost_uses_its_two_public_actions(): void {
		$layer = $this->find( 'jetpack-boost' );
		$this->assertFalse( $layer->detect(), 'The Page Cache module has not registered its action.' );
		add_action( 'jetpack_boost_clear_page_cache_all', static function () {} );
		$this->assertTrue( $layer->detect() );
		Actions\expectDone( 'jetpack_boost_clear_page_cache_all' )->once();
		Actions\expectDone( 'jetpack_boost_clear_page_cache_url' )->twice();
		$layer->purgeAll();
		$layer->purgeUrls( array( 'https://a.test/a/', 'https://a.test/b/' ) );
		$this->assertNotNull( $layer->servedFrom( array( 'x-jetpack-boost-cache' => 'hit' ) ) );
	}

	public function test_speedycache_powered_cache_cachify_and_runcache_call_their_own_apis(): void {
		$this->find( 'speedycache' )->purgeAll();
		$this->find( 'speedycache' )->purgeUrls( array( 'https://a.test/a/' ) );
		$this->assertSame( array( array( 'run', array() ), array( 'url', array( 'https://a.test/a/' ) ) ), \SpeedyCache\Delete::$calls );

		$this->find( 'powered-cache' )->purgeAll();
		$this->find( 'powered-cache' )->purgeUrls( array( 'https://a.test/a/' ) );
		$this->assertSame( array( array( 'site' ), array( 'url', 'https://a.test/a/' ) ), $GLOBALS['purgekit_pc_calls'] );

		$this->find( 'cachify' )->purgeAll();
		$this->find( 'cachify' )->purgeUrls( array( 'https://a.test/a/' ) );
		$this->assertSame( array( array( 'all' ), array( 'url', 'https://a.test/a/' ) ), \Cachify::$calls );
		$this->assertNotNull( $this->find( 'cachify' )->servedFrom( array(), '<!-- Cachify | https://cachify.pluginkollektiv.org -->' ) );

		$this->find( 'runcache' )->purgeAll();
		$this->find( 'runcache' )->purgeUrls( array( 'https://a.test/a/' ) );
		$this->assertSame( array( array( 'all' ), array( 'url', 'https://a.test/a/' ) ), \RunCache\Core\Purger::$calls );
	}

	public function test_hyper_cache_uses_the_plugins_instance_and_clears_everything_for_a_url(): void {
		\HyperCache::$instance = new \HyperCache();
		$layer                 = $this->find( 'hyper-cache' );
		$layer->purgeAll();
		$layer->purgeUrls( array( 'https://a.test/a/' ) );
		$this->assertSame( 2, \HyperCache::$instance->cleaned );
		$this->assertNotNull( $layer->servedFrom( array( 'x-hyper-cache' => 'hit - gzip' ) ) );
		$this->assertNull( $layer->servedFrom( array( 'x-hyper-cache' => 'continue - no file' ) ) );
	}

	public function test_servebolt_falls_back_to_a_full_purge_when_a_url_cannot_be_purged(): void {
		$layer = $this->find( 'servebolt' );
		$layer->purgeUrls( array( 'https://a.test/ok/', 'https://a.test/other/' ) );
		$this->assertSame( array( array( 'url', 'https://a.test/ok/' ), array( 'url', 'https://a.test/other/' ), array( 'all' ) ), $GLOBALS['purgekit_sb_calls'] );
	}

	public function test_endurance_page_cache_skips_its_own_throttle_and_restores_it(): void {
		$GLOBALS['epc'] = new \Endurance_Page_Cache();
		$layer          = $this->find( 'endurance-page-cache' );
		$layer->purgeAll();
		$layer->purgeUrls( array( 'https://a.test/a/' ) );
		$this->assertSame( array( array( 'all', true ), array( 'single', 'https://a.test/a/', true ) ), $GLOBALS['epc']->calls );
		$this->assertFalse( $GLOBALS['epc']->force_purge );
		unset( $GLOBALS['epc'] );
		$this->expectException( \RuntimeException::class );
		$layer->purgeAll();
	}

	public function test_spectra_and_fast_velocity_minify_are_opt_in_asset_layers(): void {
		$spectra = $this->find( 'spectra' );
		$spectra->purgeAll();
		$this->assertSame( array( 'stylesheet', '__uagb_asset_version' ), \UAGB_Admin_Helper::$calls );
		$this->assertSame( 'skipped', $spectra->purgeUrls( array( 'https://a.test/' ) )->status );
		$this->find( 'fast-velocity-minify' )->purgeAll();
		$this->assertSame( 1, $GLOBALS['purgekit_fvm_calls'] );
	}
}
