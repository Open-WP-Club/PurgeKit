<?php
namespace PurgeKit\Tests\Unit\Core;

use PHPUnit\Framework\TestCase;
use PurgeKit\Core\Executor;
use PurgeKit\Core\LayerResult;
use PurgeKit\Core\PurgePlan;
use PurgeKit\Core\Run;
use PurgeKit\Layers\Registry;
use PurgeKit\Tests\Fakes\FakeClock;
use PurgeKit\Tests\Fakes\FakeLayer;

final class ExecutorTest extends TestCase {
	public function test_runs_layers_inside_to_outside(): void {
		$log = new \ArrayObject();
		$reg = new Registry( array( new FakeLayer( 'cdn', 50, true, null, 'ok', $log ), new FakeLayer( 'obj', 10, true, null, 'ok', $log ), new FakeLayer( 'host', 30, true, null, 'ok', $log ) ) );
		( new Executor( $reg, new FakeClock() ) )->run( PurgePlan::everything() );
		$this->assertSame( array( 10, 30, 50 ), $log->getArrayCopy() );
	}

	public function test_opt_in_layers_join_a_full_purge_only_when_included_but_can_always_be_chosen(): void {
		$opt = new class() implements \PurgeKit\Layers\LayerInterface, \PurgeKit\Layers\OptInPurge {
			public bool $included = false;
			public int $purged    = 0;
			public function id(): string {
				return 'opcache';
			}
			public function label(): string {
				return 'OPcache';
			}
			public function tier(): int {
				return 5;
			}
			public function detect(): bool {
				return true;
			}
			public function inFullPurge(): bool {
				return $this->included;
			}
			public function purgeUrls( array $urls ): LayerResult {
				return new LayerResult( 'opcache', LayerResult::SKIPPED );
			}
			public function purgeAll(): LayerResult {
				++$this->purged;
				return new LayerResult( 'opcache', LayerResult::OK );
			}
			public function test(): LayerResult {
				return new LayerResult( 'opcache', LayerResult::OK );
			}
		};
		$ex  = new Executor( new Registry( array( $opt, new FakeLayer( 'cdn', 50 ) ) ), new FakeClock() );
		$ex->run( PurgePlan::everything() );
		$this->assertSame( 0, $opt->purged, 'Left out of a purge of everything while it is not included.' );
		$ex->run( PurgePlan::everything(), array( 'opcache' ) );
		$this->assertSame( 1, $opt->purged, 'Purged when it is chosen on its own.' );
		$opt->included = true;
		$ex->run( PurgePlan::everything() );
		$this->assertSame( 2, $opt->purged );
	}

	public function test_throwing_layer_is_failed_and_run_continues_partial(): void {
		$log = new \ArrayObject();
		$reg = new Registry( array( new FakeLayer( 'a', 10, true, new \RuntimeException( 'boom' ), 'ok', $log ), new FakeLayer( 'b', 20, true, null, 'ok', $log ) ) );
		$run = ( new Executor( $reg, new FakeClock() ) )->run( PurgePlan::everything() );
		$this->assertSame( Run::PARTIAL, $run->status );
		$this->assertSame( LayerResult::FAILED, $run->results[0]->status );
		$this->assertSame( 'boom', $run->results[0]->message );
		$this->assertSame( 'a', $run->results[0]->layer );
		$this->assertSame( array( 10, 20 ), $log->getArrayCopy() );
	}

	public function test_empty_plan_calls_no_layer(): void {
		$layer = new FakeLayer( 'a', 10 );
		$run   = ( new Executor( new Registry( array( $layer ) ), new FakeClock() ) )->run( PurgePlan::forUrls( array() ) );
		$this->assertSame( Run::SKIPPED, $run->status );
		$this->assertSame( array(), $layer->calls );
	}

	public function test_no_active_layers_is_skipped(): void {
		$run = ( new Executor( new Registry( array( new FakeLayer( 'a', 10, false ) ) ), new FakeClock() ) )->run( PurgePlan::everything() );
		$this->assertSame( Run::SKIPPED, $run->status );
	}

	public function test_url_plan_calls_purge_urls_not_purge_all(): void {
		$layer = new FakeLayer( 'a', 10 );
		( new Executor( new Registry( array( $layer ) ), new FakeClock() ) )->run( PurgePlan::forUrls( array( 'https://a.test/x' ) ) );
		$this->assertSame( array( array( 'urls', array( 'https://a.test/x' ) ) ), $layer->calls );
	}

	public function test_records_duration_from_clock(): void {
		$run = ( new Executor( new Registry( array( new FakeLayer( 'a', 10 ) ) ), new FakeClock() ) )->run( PurgePlan::everything() );
		$this->assertSame( 5, $run->results[0]->ms );
	}

	/** A site that switched OPcache, APCu and transients on in 0.4.0 keeps purging them with everything, and nothing else changes. */
	public function test_settings_saved_before_opt_in_layers_were_always_listed_keep_their_behaviour(): void {
		$store = new \PurgeKit\Tests\Fakes\FakeStore();
		$store->set( 'opcache_enabled', true );
		$opcache = new class() implements \PurgeKit\Layers\Opcache {
			public int $resets = 0;
			public function status(): ?array {
				return array( 'opcache_enabled' => true );
			}
			public function config(): array {
				return array();
			}
			public function reset(): bool {
				++$this->resets;
				return true;
			}
		};
		$layer = new \PurgeKit\Layers\OpcacheLayer( $store, $opcache, false );
		$ex    = new Executor( new Registry( array( $layer, new FakeLayer( 'cdn', 50 ) ) ), new FakeClock() );
		$run   = $ex->run( PurgePlan::everything() );
		$this->assertSame( 1, $opcache->resets, 'Saved "on" still joins a purge of everything.' );
		$this->assertCount( 2, $run->results );

		$store->delete( 'opcache_enabled' );
		$ex->run( PurgePlan::everything() );
		$this->assertSame( 1, $opcache->resets, 'Never switched on: left out, as before.' );
		$this->assertSame( array( 'cdn' ), array_column( $ex->layersFor(), 'id' ) );
	}
}
