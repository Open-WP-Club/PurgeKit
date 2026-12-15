<?php
namespace PurgeKit\Tests\Unit\Core;

use PHPUnit\Framework\TestCase;
use PurgeKit\Core\Change;
use PurgeKit\Core\Planner;
use PurgeKit\Core\UrlExpander;

final class PlannerBulkTest extends TestCase {
	private function planner( int $max ): Planner {
		$none = new class() implements UrlExpander {
			public function expand( Change $change ): array {
				return array();
			}
		};
		return new Planner( $none, 'https://site.test', array(), null, $max );
	}

	private function change( int $count ): Change {
		return Change::forUrls( 'post', array_map( static fn( $i ) => "https://site.test/p$i/", range( 1, $count ) ) );
	}

	public function test_up_to_the_limit_stays_targeted(): void {
		$plan = $this->planner( 100 )->plan( array( $this->change( 100 ) ) );
		$this->assertFalse( $plan->all );
		$this->assertCount( 100, $plan->urls );
	}

	public function test_past_the_limit_becomes_one_full_purge(): void {
		$plan = $this->planner( 100 )->plan( array( $this->change( 101 ) ) );
		$this->assertTrue( $plan->all );
	}
}
