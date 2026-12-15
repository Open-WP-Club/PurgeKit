<?php
namespace PurgeKit\Tests\Unit\Inspector;

use PHPUnit\Framework\TestCase;
use PurgeKit\Core\HttpResponse;
use PurgeKit\Inspector\AssetMarkers;
use PurgeKit\Inspector\Cacheability;
use PurgeKit\Inspector\SiteProbe;
use PurgeKit\Layers\Registry;
use PurgeKit\Tests\Fakes\FakeHttp;
use PurgeKit\Tests\Fakes\FakeStore;

final class AssetMarkersTest extends TestCase {
	public function test_the_files_a_page_loads_name_the_plugins_that_made_them(): void {
		$html = '<link rel="stylesheet" href="https://a.test/wp-content/cache/perfmatters/a.test/css/home.used.css">'
			. '<link href="https://a.test/wp-content/uploads/elementor/css/post-7.css">'
			. '<script src="/wp-content/cache/autoptimize/js/autoptimize_abc.js"></script>'
			. '<link href="/wp-content/uploads/uag-plugin/uag-style-7.css"><link href="/wp-content/cache/fvm/min/x.css">';
		$this->assertSame( array( 'perfmatters', 'autoptimize', 'fast-velocity-minify', 'elementor-files', 'spectra' ), AssetMarkers::scan( $html ) );
		$this->assertSame( array(), AssetMarkers::scan( '<html><body>plain</body></html>' ) );
	}

	public function test_every_marker_has_a_file_layer(): void {
		$ids = array_map( static fn( $l ) => $l->id(), \PurgeKit\Layers\Catalog::assetLayers( static fn() => true ) );
		foreach ( AssetMarkers::ids() as $id ) {
			$this->assertContains( $id, $ids );
		}
	}

	public function test_the_site_check_keeps_the_plugins_seen_on_each_page(): void {
		$http  = new FakeHttp();
		$html  = '<link href="/wp-content/cache/perfmatters/a.test/css/x.css">';
		$http->queue( new HttpResponse( 200, $html ), new HttpResponse( 200, $html ) );
		$probe = new SiteProbe( new Cacheability( $http, new Registry( array() ) ), new FakeStore() );
		$r     = $probe->run( array( 'https://a.test/' ), 10 );
		$this->assertSame( array( 'perfmatters' ), $r['pages'][0]['assets'] );
	}
}
