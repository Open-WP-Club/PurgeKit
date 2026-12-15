<?php
namespace PurgeKit\Tests\Unit\Inspector;

use PHPUnit\Framework\TestCase;
use PurgeKit\Core\HttpResponse;
use PurgeKit\Inspector\Cacheability;
use PurgeKit\Inspector\SiteProbe;
use PurgeKit\Layers\Registry;
use PurgeKit\Tests\Fakes\FakeHttp;
use PurgeKit\Tests\Fakes\FakeStore;

final class UnreachableTest extends TestCase {
	private function denied( int $status = 403 ): HttpResponse {
		return new HttpResponse( $status, 'Forbidden', array( 'cache-control' => 'no-store' ) );
	}

	public function test_a_firewall_answer_is_unreachable_not_uncached(): void {
		foreach ( array( 401, 403, 429 ) as $status ) {
			$http = new FakeHttp();
			$http->queue( $this->denied( $status ), $this->denied( $status ) );
			$r = ( new Cacheability( $http, new Registry( array() ) ) )->check( 'https://a.test/' );
			$this->assertSame( Cacheability::UNREACHABLE, $r['verdict'], "HTTP $status" );
			$this->assertSame( array(), $r['findings'], 'The no-store of an error page says nothing about the real page.' );
		}
	}

	public function test_blocked_pages_are_counted_apart_and_left_out_of_the_percentage(): void {
		$http = new FakeHttp();
		$http->queue( $this->denied(), $this->denied(), new HttpResponse( 200, '', array( 'age' => '5' ) ), new HttpResponse( 200, '', array( 'age' => '5' ) ) );
		// Second page: first request 200 without age, second with age.
		$probe = new SiteProbe( new Cacheability( $http, new Registry( array() ) ), new FakeStore() );
		$r     = $probe->run( array( 'https://a.test/', 'https://a.test/b/' ), 100 );
		$this->assertSame( 1, $r['blocked'] );
		$this->assertSame( 1, $r['total'] );
		$this->assertSame( 'unreachable', $r['pages'][0]['verdict'] );
		$this->assertSame( 'server', $r['source'] );
	}

	public function test_what_the_browser_saw_is_analysed_and_kept_when_the_server_is_blocked_later(): void {
		$http  = new FakeHttp();
		$store = new FakeStore();
		$probe = new SiteProbe( new Cacheability( $http, new Registry( array() ) ), $store );
		$ok    = new HttpResponse( 200, '', array( 'cache-control' => 'public, max-age=60' ) );
		$hit   = new HttpResponse( 200, '', array( 'age' => '9' ) );
		$r     = $probe->runFromBrowser(
			array(
				array(
					'url'    => 'https://a.test/',
					'first'  => $ok,
					'second' => $hit,
				),
			),
			1000
		);
		$this->assertSame( 'browser', $r['source'] );
		$this->assertSame( 100.0, $r['percent'] );
		$http->queue( $this->denied(), $this->denied() );
		$probe->run( array( 'https://a.test/' ), 9000, true );
		$this->assertSame( 'browser', $probe->latest()['source'], 'A blocked server check does not replace what the browser saw.' );
	}
}
