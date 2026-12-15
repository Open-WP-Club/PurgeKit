<?php
namespace PurgeKit\Tests\Unit\Core;

use PHPUnit\Framework\TestCase;
use PurgeKit\Core\Change;
use PurgeKit\Core\Executor;
use PurgeKit\Core\PurgePlan;
use PurgeKit\Core\Planner;
use PurgeKit\Core\Queue;
use PurgeKit\Core\UrlExpander;
use PurgeKit\Layers\Registry;
use PurgeKit\Layers\Tier;
use PurgeKit\Tests\Fakes\FakeClock;
use PurgeKit\Tests\Fakes\FakeLayer;
use PurgeKit\Tests\Fakes\FakeStore;

final class LightFlushTest extends TestCase {
	private function planner(): Planner {
		return new Planner(
			new class() implements UrlExpander {
				public function expand( Change $change ): array {
					return array();
				}
			},
			'https://site.test'
		);
	}

	public function test_a_light_full_purge_leaves_the_object_cache_alone(): void {
		$object = new FakeLayer( 'object', Tier::OBJECT );
		$page   = new FakeLayer( 'page', Tier::PLUGIN );
		$cdn    = new FakeLayer( 'cdn', Tier::CDN );
		( new Executor( new Registry( array( $object, $page, $cdn ) ), new FakeClock() ) )->run( PurgePlan::everything( false ) );
		$this->assertSame( array(), $object->calls );
		$this->assertCount( 1, $page->calls );
		$this->assertCount( 1, $cdn->calls );
	}

	public function test_a_deep_full_purge_and_a_chosen_layer_still_reach_the_object_cache(): void {
		$object = new FakeLayer( 'object', Tier::OBJECT );
		$ex     = new Executor( new Registry( array( $object ) ), new FakeClock() );
		$ex->run( PurgePlan::everything() );
		$ex->run( PurgePlan::everything( false ), array( 'object' ) );
		$this->assertCount( 2, $object->calls );
	}

	public function test_the_plan_is_deep_when_any_site_wide_change_is_deep(): void {
		$p = $this->planner();
		$this->assertFalse( $p->plan( array( Change::siteWide( 'menu', array(), false ) ) )->deep );
		$this->assertTrue( $p->plan( array( Change::siteWide( 'menu', array(), false ), Change::siteWide( 'switch_theme' ) ) )->deep );
	}

	public function test_the_queue_keeps_depth_when_it_escalates(): void {
		$q = new Queue( new FakeStore() );
		$q->add( Change::siteWide( 'menu', array(), false ) );
		$this->assertFalse( $q->peek()[0]->deep );
		$q->add( Change::siteWide( 'switch_theme' ) );
		$this->assertTrue( $q->peek()[0]->deep );
	}
}
